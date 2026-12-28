// The recipe library planner, on the seed set: the hard rules hold in the plan itself, the same input gives the same
// plan, a cook-once batch has the shape the validator accepts, a cell nothing fits is a warning, and a typical week is
// planned well inside two seconds. No network.
import { describe, expect, it } from 'vitest';
import { CUISINES, INGREDIENT_BY_ID, defaultHousehold, validate, type Household, type MealPlan, type PlanRequest, type PlannedMeal, type Recipe } from '@provisions/shared';
import { SEED_RECIPES } from '@provisions/shared/src/recipes/seed';
import { validationContext, weekFrame, type WeekFrame } from '../planner/run';
import { WEIGHTS, planFromLibrary } from './optimize';

const OWNED = ['Oven', 'Stovetop', 'Microwave', 'Blender', 'Air fryer', 'Instant Pot', 'Rice cooker', 'Food processor', 'Slow cooker'];
const REQUEST: PlanRequest = { weekOf: '2027-01-03', budget: 150, cravings: [], overrides: [], useItUp: false };

/** A two-person household that owns the common equipment and buys at one enabled store. */
function household(over: Partial<Household> = {}): Household {
  const base = defaultHousehold();
  return {
    ...base,
    people: [
      { id: 'ana', name: 'Ana', dietTags: [], allergies: [] },
      { id: 'ben', name: 'Ben', dietTags: [], allergies: [] },
    ],
    equipment: base.equipment.map((e) => ({ ...e, owned: OWNED.includes(e.name) })),
    stores: base.stores.map((s, i) => (i === 0 ? { ...s, enabled: true } : s)),
    postalCode: 'M5V 2T6',
    ...over,
  };
}

function frameFor(h: Household, request: PlanRequest = REQUEST, extra: { neverBuy?: string[]; recentDinnerNames?: string[] } = {}): WeekFrame {
  return weekFrame({
    household: h,
    request,
    deals: [],
    matched: [],
    neverBuy: extra.neverBuy ?? [],
    recentDinnerNames: extra.recentDinnerNames ?? [],
    today: '2026-12-27',
  });
}

const recipeNamed = (name: string): Recipe => {
  const found = SEED_RECIPES.find((r) => r.name === name);
  if (!found) throw new Error(`no seed recipe named ${name}`);
  return found;
};

const errorsOf = (plan: MealPlan) => plan.issues.filter((i) => i.severity === 'error');

describe('seed recipes', () => {
  it('have unique names, so a planned meal can be traced back to its recipe', () => {
    const names = SEED_RECIPES.map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('the hard rules hold in the plan', () => {
  it('never serves an eater a food they are allergic to', () => {
    const h = household();
    h.people = h.people.map((p) => ({ ...p, allergies: ['dairy', 'peanut', 'egg'] }));
    const { plan } = planFromLibrary(frameFor(h), SEED_RECIPES);
    expect(plan.meals.length).toBeGreaterThan(0);
    for (const meal of plan.meals) {
      for (const eater of meal.eaters) {
        const person = h.people.find((p) => p.id === eater)!;
        for (const ing of meal.ingredients) {
          const allergens = INGREDIENT_BY_ID[ing.ingredientId]!.allergens;
          expect(allergens.filter((a) => person.allergies.includes(a))).toEqual([]);
        }
      }
    }
    expect(errorsOf(plan).filter((i) => i.check === 'allergen')).toEqual([]);
  });

  it('serves a vegetarian eater only vegetarian ingredients', () => {
    const h = household();
    h.people = h.people.map((p) => (p.id === 'ana' ? { ...p, dietTags: ['vegetarian'] } : p));
    const { plan } = planFromLibrary(frameFor(h), SEED_RECIPES);
    for (const meal of plan.meals.filter((m) => m.eaters.includes('ana'))) {
      for (const ing of meal.ingredients) expect(INGREDIENT_BY_ID[ing.ingredientId]!.vegetarian).toBe(true);
    }
  });

  it('cooks only with equipment the household owns', () => {
    const h = household();
    h.equipment = h.equipment.map((e) => ({ ...e, owned: ['Stovetop', 'Microwave'].includes(e.name) }));
    const { plan } = planFromLibrary(frameFor(h), SEED_RECIPES);
    const owned = new Set(['Stovetop', 'Microwave']);
    for (const meal of plan.meals.filter((m) => m.ingredients.length > 0)) {
      for (const needed of recipeNamed(meal.name).equipment) expect(owned.has(needed)).toBe(true);
    }
  });

  it('keeps every planned meal within its time cap', () => {
    const h = household({ timeCaps: { mon: { dinner: 20 }, wed: { lunch: 15 } } });
    const frame = frameFor(h);
    const { plan } = planFromLibrary(frame, SEED_RECIPES);
    for (const meal of plan.meals) {
      const cell = frame.cells.find((c) => c.day === meal.day && c.slot === meal.slot);
      if (cell?.maxMinutes !== undefined) expect(meal.activeMinutes).toBeLessThanOrEqual(cell.maxMinutes);
    }
  });

  it('never buys a never-buy ingredient, and no meal is built around a never-buy word', () => {
    const h = household({ itemRules: [{ id: 'pork', name: 'pork', rule: 'never' }] });
    const { plan } = planFromLibrary(frameFor(h, REQUEST, { neverBuy: ['green-onions'] }), SEED_RECIPES);
    for (const meal of plan.meals) {
      expect(meal.ingredients.map((i) => i.ingredientId)).not.toContain('green-onions');
      expect(meal.name.toLowerCase()).not.toContain('pork');
    }
    expect(errorsOf(plan).filter((i) => i.check === 'never-buy')).toEqual([]);
  });

  it('does not plan a dinner that was served in the last two weeks', () => {
    const { plan } = planFromLibrary(frameFor(household(), REQUEST, { recentDinnerNames: ['Chana masala'] }), SEED_RECIPES);
    for (const meal of plan.meals.filter((m) => m.slot === 'dinner')) expect(meal.name).not.toBe('Chana masala');
  });
});

describe('determinism', () => {
  it('gives the same plan for the same input', () => {
    const a = planFromLibrary(frameFor(household()), SEED_RECIPES).plan;
    const b = planFromLibrary(frameFor(household()), SEED_RECIPES).plan;
    expect(b.meals).toEqual(a.meals);
    expect(b.totalCost).toBe(a.totalCost);
    expect(b.issues).toEqual(a.issues);
  });
});

describe('cook once', () => {
  const batched = () => household({ batchMeals: [{ slot: 'dinner', days: ['mon', 'tue', 'wed'] }] });

  it('plans one cooked dinner for the batch days and links its leftovers to it', () => {
    const { plan } = planFromLibrary(frameFor(batched()), SEED_RECIPES);
    const cooked = plan.meals.find((m) => m.day === 'mon' && m.slot === 'dinner')!;
    expect(cooked.ingredients.length).toBeGreaterThan(0);
    expect(cooked.makesLeftoversFor).toEqual(['tue-dinner', 'wed-dinner']);
    for (const day of ['tue', 'wed']) {
      const left = plan.meals.find((m) => m.day === day && m.slot === 'dinner')!;
      expect(left).toMatchObject({ name: cooked.name, usesLeftoversFrom: 'mon-dinner', ingredients: [], steps: [] });
    }
  });

  it('cooks for every portion across the batch days', () => {
    const { plan } = planFromLibrary(frameFor(batched()), SEED_RECIPES);
    const cooked = plan.meals.find((m) => m.day === 'mon' && m.slot === 'dinner')!;
    const recipe = recipeNamed(cooked.name);
    // Two eaters on each of three days: six portions.
    for (const line of recipe.ingredients.filter((l) => l.role !== 'optional')) {
      const planned = cooked.ingredients.find((i) => i.ingredientId === line.ingredientId)!;
      expect(planned.qty).toBeCloseTo(line.qtyPerServing * 6, 5);
    }
  });

  it('passes the validator with no batch error', () => {
    const frame = frameFor(batched());
    const { plan } = planFromLibrary(frame, SEED_RECIPES);
    const issues = validate(plan, validationContext(frame));
    expect(issues.filter((i) => i.check === 'batch' && i.severity === 'error')).toEqual([]);
  });
});

describe('a cell nothing fits', () => {
  it('is left unplanned, with a warning that says why', () => {
    // Five active minutes is not enough for any dinner in the library on Monday.
    const h = household({ timeCaps: { mon: { dinner: 5 } } });
    const frame = frameFor(h);
    const { plan } = planFromLibrary(frame, SEED_RECIPES);
    expect(plan.meals.find((m: PlannedMeal) => m.day === 'mon' && m.slot === 'dinner')).toBeUndefined();
    const gap = plan.issues.find((i) => i.message.includes('Monday dinner'));
    expect(gap).toMatchObject({ check: 'slot-coverage', severity: 'warning' });
    expect(gap!.message).toContain('time cap');
    expect(errorsOf(plan).filter((i) => i.check === 'slot-coverage')).toEqual([]);
  });
});

describe('the result', () => {
  it('plans a typical two-person week with no errors, under budget, in under two seconds', () => {
    const frame = frameFor(household());
    const started = Date.now();
    const result = planFromLibrary(frame, SEED_RECIPES);
    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(2000);
    expect(result.ms).toBeLessThan(2000);
    expect(result.plan.meals.length).toBe(frame.cells.length);
    expect(errorsOf(result.plan)).toEqual([]);
    expect(result.plan.totalCost).toBeLessThanOrEqual(REQUEST.budget);
    expect(result.considered).toBeGreaterThan(0);
    expect(result.considered).toBeLessThanOrEqual(SEED_RECIPES.length);
  });

  it('scales a meal to its headcount, guests included', () => {
    const request: PlanRequest = { ...REQUEST, overrides: [{ day: 'sat', slot: 'dinner', headcount: 4 }] };
    const { plan } = planFromLibrary(frameFor(household(), request), SEED_RECIPES);
    const dinner = plan.meals.find((m) => m.day === 'sat' && m.slot === 'dinner')!;
    expect(dinner.eaters).toHaveLength(4);
    const recipe = recipeNamed(dinner.name);
    for (const line of recipe.ingredients.filter((l) => l.role !== 'optional')) {
      const planned = dinner.ingredients.find((i) => i.ingredientId === line.ingredientId)!;
      expect(planned.qty).toBeCloseTo(line.qtyPerServing * 4, 5);
    }
  });
});

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'] as const;

describe('fixed meals', () => {
  // A fixed breakfast on weekdays, for the given people. Its cells are left to the fixed meal, as the Claude path does.
  const withFixed = (personIds: string[]) =>
    household({
      fixedMeals: [{ id: 'oats', name: 'Batch oats', personIds, days: [...WEEKDAYS], slot: 'breakfast', ingredients: [], active: true }],
    });

  it('plans no meal in a cell that its fixed meal covers for everyone eating it', () => {
    const { plan } = planFromLibrary(frameFor(withFixed(['ana', 'ben'])), SEED_RECIPES);
    const fixedCells = plan.meals.filter((m) => m.slot === 'breakfast' && (WEEKDAYS as readonly string[]).includes(m.day));
    expect(fixedCells).toEqual([]);
    expect(plan.fixedMeals.filter((f) => f.slot === 'breakfast')).toHaveLength(WEEKDAYS.length);
    expect(errorsOf(plan)).toEqual([]);
  });

  it('plans the cell for the people a fixed meal does not cover, as the Claude path does', () => {
    const frame = frameFor(withFixed(['ana']));
    const { plan } = planFromLibrary(frame, SEED_RECIPES);
    const monday = plan.meals.find((m) => m.day === 'mon' && m.slot === 'breakfast')!;
    expect(monday.eaters).toEqual(['ben']);
    expect(errorsOf(plan)).toEqual([]);
  });
});

describe('ingredient cravings', () => {
  // The validator's minimum: an ingredient craving must feature in a share of the week's dinners.
  const cravingErrors = (frame: WeekFrame, plan: MealPlan) =>
    validate(plan, validationContext(frame)).filter((i) => i.check === 'cravings' && i.severity === 'error');

  it('reaches the dinner minimum for two cravings in one week', () => {
    const frame = frameFor(household(), { ...REQUEST, cravings: ['chicken', 'pork'] });
    const { plan } = planFromLibrary(frame, SEED_RECIPES);
    expect(cravingErrors(frame, plan)).toEqual([]);
  });

  it('reaches the minimum when only three dinners are eaten', () => {
    const overrides = ['mon', 'tue', 'wed', 'thu'].map((day) => ({ day: day as 'mon', slot: 'dinner' as const, eatingOut: true }));
    const frame = frameFor(household(), { ...REQUEST, cravings: ['chicken'], overrides });
    const { plan } = planFromLibrary(frame, SEED_RECIPES);
    expect(plan.meals.filter((m) => m.slot === 'dinner')).toHaveLength(3);
    expect(cravingErrors(frame, plan)).toEqual([]);
  });
});

describe('cuisine levels', () => {
  // Indian and Indonesian are eaten often, Italian sometimes, and every other cuisine is never eaten.
  const levelled = () => {
    const levels = Object.fromEntries(CUISINES.map((c) => [c.key, 'never'])) as Record<string, 'often' | 'sometimes' | 'never'>;
    levels.indian = 'often';
    levels.indonesian = 'often';
    levels.italian = 'sometimes';
    return household({ cuisines: levels });
  };
  // The seed set, plus two plain breakfasts. Hiding the other cuisines leaves the breakfast slots few dishes, and these two
  // use other ingredients, so the week has a breakfast without a repeated ingredient.
  const plentiful = (): Recipe[] => {
    const yogurtBowl = recipeNamed('Yogurt and berry bowl');
    const plainBreakfasts: Recipe[] = [
      { ...yogurtBowl, id: 'yogurt-honey', name: 'Yogurt with honey', equipment: [], ingredients: [{ ingredientId: 'greek-yogurt', qtyPerServing: 0.15, role: 'main' }, { ingredientId: 'honey', qtyPerServing: 0.01, role: 'garnish' }] },
      { ...yogurtBowl, id: 'yogurt-banana', name: 'Yogurt with banana', equipment: [], ingredients: [{ ingredientId: 'greek-yogurt', qtyPerServing: 0.15, role: 'main' }, { ingredientId: 'bananas', qtyPerServing: 0.1, role: 'side' }] },
    ];
    return [...SEED_RECIPES, ...plainBreakfasts];
  };
  const dinnerCuisines = (plan: MealPlan) => {
    const counts: Record<string, number> = {};
    for (const m of plan.meals) if (m.slot === 'dinner' && m.cuisine) counts[m.cuisine] = (counts[m.cuisine] ?? 0) + 1;
    return counts;
  };

  it('plans more Indian and Indonesian dinners than Italian when those are eaten more often', () => {
    const { plan } = planFromLibrary(frameFor(levelled()), plentiful());
    const counts = dinnerCuisines(plan);
    const often = (counts.indian ?? 0) + (counts.indonesian ?? 0);
    expect(often).toBeGreaterThan(counts.italian ?? 0);
    expect(errorsOf(plan)).toEqual([]);
  });

  it('plans no dinner from a cuisine the household never eats', () => {
    const { plan } = planFromLibrary(frameFor(levelled()), plentiful());
    for (const key of Object.keys(dinnerCuisines(plan))) expect(['indian', 'indonesian', 'italian']).toContain(key);
  });

  it('gives the same plan for the same levels', () => {
    const a = planFromLibrary(frameFor(levelled()), plentiful()).plan;
    const b = planFromLibrary(frameFor(levelled()), plentiful()).plan;
    expect(b.meals).toEqual(a.meals);
    expect(b.issues).toEqual(a.issues);
  });
});

// ---- A swap: the kept meals stay, and the dishes being replaced are not picked again ----

/** A full library plan for the household, the way POST /plan makes it. */
function fullPlan(h: Household = household()): { frame: WeekFrame; plan: MealPlan } {
  const frame = frameFor(h);
  return { frame, plan: planFromLibrary(frame, SEED_RECIPES).plan };
}

const mealOf = (plan: MealPlan, id: string) => plan.meals.find((m) => m.id === id);

describe('a swap keeps the meals it does not change', () => {
  it('writes only the cells it is asked to fill, and the other meals come back as they were', () => {
    const { frame, plan } = fullPlan();
    const old = mealOf(plan, 'wed-dinner');
    expect(old).toBeDefined();
    const kept = plan.meals.filter((m) => m.id !== 'wed-dinner');
    const fill = frame.cells.filter((c) => c.day === 'wed' && c.slot === 'dinner');

    const result = planFromLibrary(frame, SEED_RECIPES, { kept, fill, replacing: [old!] }).plan;

    expect(result.meals).toHaveLength(plan.meals.length);
    for (const m of kept) expect(mealOf(result, m.id)).toEqual(m);
    const fresh = mealOf(result, 'wed-dinner');
    expect(fresh).toBeDefined();
    expect(fresh!.recipeId).toBeDefined();
    expect(fresh!.recipeId).not.toBe(old!.recipeId);
    expect(fresh!.name).not.toBe(old!.name);
  });

  it('never picks the dish a swapped meal had, even when the library would choose it again', () => {
    const { frame, plan } = fullPlan();
    const old = mealOf(plan, 'mon-lunch');
    expect(old).toBeDefined();
    const kept = plan.meals.filter((m) => m.id !== 'mon-lunch');
    const fill = frame.cells.filter((c) => c.day === 'mon' && c.slot === 'lunch');

    const result = planFromLibrary(frame, SEED_RECIPES, { kept, fill, replacing: [old!] }).plan;

    expect(mealOf(result, 'mon-lunch')?.recipeId).not.toBe(old!.recipeId);
  });

  it('with nothing to fill, returns the kept meals unchanged', () => {
    const { plan, frame } = fullPlan();
    const result = planFromLibrary(frame, SEED_RECIPES, { kept: plan.meals, fill: [] }).plan;
    expect(result.meals).toEqual(plan.meals);
  });

  it('holds a guest who joins a swapped seat to the allergies they came with', () => {
    const h = household();
    const base = frameFor(h);
    const withGuest = {
      ...base,
      guests: { 'guest-1': { allergies: ['peanut'] } },
      cells: base.cells.map((c) => (c.day === 'thu' && c.slot === 'dinner' ? { ...c, eaters: [...c.eaters, 'guest-1'] } : c)),
    };
    const { plan } = fullPlan(h);
    const old = mealOf(plan, 'thu-dinner');
    const kept = plan.meals.filter((m) => m.id !== 'thu-dinner');
    const fill = withGuest.cells.filter((c) => c.day === 'thu' && c.slot === 'dinner');

    const result = planFromLibrary(withGuest, SEED_RECIPES, { kept, fill, replacing: [old!] }).plan;

    const fresh = mealOf(result, 'thu-dinner')!;
    expect(fresh.eaters).toContain('guest-1');
    for (const line of fresh.ingredients) expect(INGREDIENT_BY_ID[line.ingredientId]?.allergens).not.toContain('peanut');
    expect(result.issues.filter((i) => i.check === 'allergen')).toEqual([]);
  });

  it('a cook-once dish that is swapped comes back with its leftover days, and a kept one with them', () => {
    const h = household({ batchMeals: [{ slot: 'dinner', days: ['mon', 'tue'] }] });
    const { plan } = fullPlan(h);
    const frame = frameFor(h);
    const cookOnce = plan.meals.filter((m) => m.slot === 'dinner' && (m.id === 'mon-dinner' || m.id === 'tue-dinner'));
    expect(cookOnce.map((m) => m.id).sort()).toEqual(['mon-dinner', 'tue-dinner']);
    const kept = plan.meals.filter((m) => !cookOnce.includes(m));
    const fill = frame.cells.filter((c) => c.slot === 'dinner' && (c.day === 'mon' || c.day === 'tue'));

    const result = planFromLibrary(frame, SEED_RECIPES, { kept, fill, replacing: cookOnce }).plan;

    expect(mealOf(result, 'tue-dinner')?.usesLeftoversFrom).toBe('mon-dinner');
    expect(mealOf(result, 'mon-dinner')?.recipeId).not.toBe(cookOnce[0]!.recipeId);
    expect(errorsOf(result).filter((i) => i.check === 'batch' || i.check === 'leftovers')).toEqual([]);
  });
});

// ---- The validator's season and protein warnings are scored, so a week that would be warned about costs more ----

describe('the season and protein warnings are scored', () => {
  /** A one-dinner library recipe on a plain template, with the given ingredient lines and no equipment. */
  const dinner = (id: string, name: string, ingredients: Recipe['ingredients']): Recipe => ({
    ...recipeNamed('Yogurt and berry bowl'),
    id,
    name,
    cuisine: 'basic',
    slots: ['dinner'],
    ingredients,
    equipment: [],
    activeMinutes: 20,
    totalMinutes: 30,
    cookOnce: false,
    tags: [],
  });
  /** The frame with only Monday's dinner, so the planner's one choice is that dinner. */
  const oneDinner = (h: Household = household()): WeekFrame => {
    const frame = frameFor(h);
    return { ...frame, cells: frame.cells.filter((c) => c.slot === 'dinner' && c.day === 'mon') };
  };
  const planOf = (recipes: Recipe[], h?: Household) => planFromLibrary(oneDinner(h), recipes).plan;

  it('plans the dinner with substantial protein over one without, when they cost about the same', () => {
    // Rice and broccoli in both. Firm tofu is substantial protein; cheddar is dairy, which the protein rule does not count.
    const rice = { ingredientId: 'basmati-rice', qtyPerServing: 0.08, role: 'side' as const };
    const broccoli = { ingredientId: 'broccoli', qtyPerServing: 0.1, role: 'side' as const };
    const tofuRice = dinner('tofu-rice', 'Tofu and broccoli rice', [rice, { ingredientId: 'tofu-firm', qtyPerServing: 0.1, role: 'main' }, broccoli]);
    const cheeseRice = dinner('cheese-rice', 'Cheese and broccoli rice', [rice, { ingredientId: 'cheddar', qtyPerServing: 0.03, role: 'main' }, broccoli]);
    // The protein-poor dinner is no dearer, so only the penalty can make the protein-rich one win.
    expect(planOf([cheeseRice]).totalCost).toBeLessThanOrEqual(planOf([tofuRice]).totalCost);
    expect(planOf([tofuRice]).totalCost - planOf([cheeseRice]).totalCost).toBeLessThan(WEIGHTS.lowProtein);

    const { plan } = planFromLibrary(oneDinner(), [cheeseRice, tofuRice]);
    expect(plan.meals.map((m) => m.name)).toEqual(['Tofu and broccoli rice']);
  });

  it('plans the in-season vegetable over an out-of-season one, when the out-of-season one is the cheaper', () => {
    // Zucchini is out of season in January (season months 7-9) and cheaper per kilo than broccoli, which has no season.
    const chicken = { ingredientId: 'chicken-thigh-boneless', qtyPerServing: 0.15, role: 'main' as const };
    const zucchiniDinner = dinner('chicken-zucchini', 'Chicken and zucchini', [chicken, { ingredientId: 'zucchini', qtyPerServing: 0.15, role: 'side' }]);
    const broccoliDinner = dinner('chicken-broccoli', 'Chicken and broccoli', [chicken, { ingredientId: 'broccoli', qtyPerServing: 0.15, role: 'side' }]);
    expect(planOf([zucchiniDinner]).totalCost).toBeLessThanOrEqual(planOf([broccoliDinner]).totalCost);

    const { plan } = planFromLibrary(oneDinner(), [zucchiniDinner, broccoliDinner]);
    expect(plan.meals.map((m) => m.name)).toEqual(['Chicken and broccoli']);
  });

  it('does not penalise out-of-season produce when the household does not prefer in-season food', () => {
    const chicken = { ingredientId: 'chicken-thigh-boneless', qtyPerServing: 0.15, role: 'main' as const };
    const zucchiniDinner = dinner('chicken-zucchini', 'Chicken and zucchini', [chicken, { ingredientId: 'zucchini', qtyPerServing: 0.15, role: 'side' }]);
    const broccoliDinner = dinner('chicken-broccoli', 'Chicken and broccoli', [chicken, { ingredientId: 'broccoli', qtyPerServing: 0.15, role: 'side' }]);
    const { plan } = planFromLibrary(oneDinner(household({ preferSeasonal: false })), [zucchiniDinner, broccoliDinner]);
    expect(plan.meals.map((m) => m.name)).toEqual(['Chicken and zucchini']);
  });
});
