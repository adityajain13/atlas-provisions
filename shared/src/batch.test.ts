import { describe, expect, it } from 'vitest';
import {
  BATCH_FRIDGE_DAYS,
  HouseholdSchema,
  assignCravingDinners,
  repairFor,
  batchIssues,
  batchLeftoverKeys,
  batchMealIds,
  batchPlans,
  batchSafetyNotes,
  defaultHousehold,
  leftoverBreaks,
  leftoverLink,
  leftoversFor,
  swapClosure,
  validate,
  withBatchSafety,
  type MealPlan,
  type PlannedMeal,
  type SlotCell,
  type ValidateContext,
} from './index';

const cell = (day: SlotCell['day'], slot: SlotCell['slot'], eaters: string[] = ['ann', 'ben']): SlotCell => ({ day, slot, eaters });

/** A full Sunday-to-Saturday lunch row, two eaters each day. */
const lunchWeek = (): SlotCell[] => (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const).map((d) => cell(d, 'lunch'));

const meal = (over: Partial<PlannedMeal> & Pick<PlannedMeal, 'id' | 'day' | 'slot'>): PlannedMeal => ({
  name: 'Chili',
  eaters: ['ann', 'ben'],
  ingredients: [],
  activeMinutes: 5,
  steps: [],
  tags: [],
  ...over,
});

/** A cooked Monday lunch and leftovers on the given days, linked the way the planner writes them. */
function batchMeals(days: PlannedMeal['day'][], cookedIngredients = true): PlannedMeal[] {
  const [first, ...rest] = days;
  const cooked = meal({
    id: `${first}-lunch`,
    day: first!,
    slot: 'lunch',
    name: 'Chili',
    eaters: ['ann', 'ben'],
    ingredients: cookedIngredients ? [{ ingredientId: 'yellow-onion', qty: 1, unit: 'each' }] : [],
    activeMinutes: 40,
    steps: ['Simmer the beans'],
    makesLeftoversFor: rest.map((d) => `${d}-lunch`),
  });
  const leftovers = rest.map((d) =>
    meal({ id: `${d}-lunch`, day: d, slot: 'lunch', name: 'Chili', usesLeftoversFrom: cooked.id }),
  );
  return [cooked, ...leftovers];
}

const ctxFor = (over: Partial<ValidateContext> = {}, batches = [{ slot: 'lunch' as const, days: ['mon', 'tue', 'wed', 'thu', 'fri'] as PlannedMeal['day'][] }]): ValidateContext => ({
  household: { ...defaultHousehold(), people: [], batchMeals: batches },
  cells: [],
  fixed: { cost: 0, listItems: [], macrosByPerson: {}, leftovers: [], needs: [], issues: [] },
  available: new Set(),
  neverBuy: new Set(),
  recentDinnerNames: [],
  ...over,
});

const planOf = (meals: PlannedMeal[]): MealPlan =>
  ({ meals, request: { weekOf: '2026-12-27', budget: 150, cravings: [], overrides: [], useItUp: false } }) as unknown as MealPlan;

describe('batchMeals schema', () => {
  it('defaults to no batches for a stored household without the field', () => {
    const { batchMeals: _omit, ...stored } = defaultHousehold();
    const parsed = HouseholdSchema.parse(stored);
    expect(parsed.batchMeals).toEqual([]);
  });

  it('keeps a valid batch with its days', () => {
    const parsed = HouseholdSchema.parse({ ...defaultHousehold(), batchMeals: [{ slot: 'lunch', days: ['mon', 'tue'] }] });
    expect(parsed.batchMeals).toEqual([{ slot: 'lunch', days: ['mon', 'tue'] }]);
  });

  it('rejects two entries for one slot', () => {
    const r = HouseholdSchema.safeParse({
      ...defaultHousehold(),
      batchMeals: [
        { slot: 'lunch', days: ['mon', 'tue'] },
        { slot: 'lunch', days: ['wed', 'thu'] },
      ],
    });
    expect(r.success).toBe(false);
  });

  it('rejects a batch of one day', () => {
    const r = HouseholdSchema.safeParse({ ...defaultHousehold(), batchMeals: [{ slot: 'dinner', days: ['mon'] }] });
    expect(r.success).toBe(false);
  });
});

describe('batchPlans', () => {
  it('counts portions over the days with eaters, guests included', () => {
    const cells = lunchWeek().map((c) => (c.day === 'wed' ? { ...c, eaters: ['ann', 'ben', 'guest-1'] } : c));
    const [plan] = batchPlans(cells, [{ slot: 'lunch', days: ['mon', 'tue', 'wed'] }]);
    expect(plan).toEqual({ slot: 'lunch', days: ['mon', 'tue', 'wed'], firstDay: 'mon', portions: 7 });
  });

  it('leaves out days with nobody eating the slot', () => {
    const cells = [cell('mon', 'lunch'), cell('wed', 'lunch')];
    const [plan] = batchPlans(cells, [{ slot: 'lunch', days: ['sun', 'mon', 'wed', 'sat'] }]);
    expect(plan!.days).toEqual(['mon', 'wed']);
    expect(plan!.firstDay).toBe('mon');
  });

  it('makes nothing from a single eating day, or without a batch', () => {
    expect(batchPlans([cell('mon', 'lunch')], [{ slot: 'lunch', days: ['mon', 'tue'] }])).toEqual([]);
    expect(batchPlans(lunchWeek(), undefined)).toEqual([]);
    expect(batchPlans(lunchWeek(), [])).toEqual([]);
  });

  it('gives the leftover cells as keys, never the cooking day', () => {
    const keys = batchLeftoverKeys(lunchWeek(), [{ slot: 'lunch', days: ['mon', 'tue', 'thu'] }]);
    expect([...keys].sort()).toEqual(['thu-lunch', 'tue-lunch']);
  });
});

describe('leftoversFor and leftoverLink', () => {
  it('reads a single id, a list, and nothing', () => {
    expect(leftoversFor({ makesLeftoversFor: 'tue-lunch' })).toEqual(['tue-lunch']);
    expect(leftoversFor({ makesLeftoversFor: ['tue-lunch', 'wed-lunch'] })).toEqual(['tue-lunch', 'wed-lunch']);
    expect(leftoversFor({})).toEqual([]);
  });

  it('stores one id as a string, as plans always have, and more as a list', () => {
    expect(leftoverLink(['tue-lunch'])).toBe('tue-lunch');
    expect(leftoverLink(['tue-lunch', 'wed-lunch'])).toEqual(['tue-lunch', 'wed-lunch']);
    expect(leftoverLink([])).toBeUndefined();
  });
});

describe('leftover links for a batch', () => {
  it('accepts one cooked meal feeding several later meals', () => {
    const meals = batchMeals(['mon', 'tue', 'wed', 'thu', 'fri']);
    expect(leftoverBreaks(planOf(meals))).toEqual([]);
  });

  it('flags a leftover the cooked meal does not list', () => {
    const meals = batchMeals(['mon', 'tue', 'wed']).map((m) =>
      m.id === 'mon-lunch' ? { ...m, makesLeftoversFor: ['tue-lunch'] } : m,
    );
    expect(leftoverBreaks(planOf(meals)).map((b) => b.meal.id)).toEqual(['wed-lunch']);
  });

  it('still reads the single-id form of a chain', () => {
    const dinner = meal({ id: 'mon-dinner', day: 'mon', slot: 'dinner', makesLeftoversFor: 'tue-lunch', ingredients: [{ ingredientId: 'yellow-onion', qty: 1, unit: 'each' }] });
    const lunch = meal({ id: 'tue-lunch', day: 'tue', slot: 'lunch', usesLeftoversFrom: 'mon-dinner' });
    expect(leftoverBreaks(planOf([dinner, lunch]))).toEqual([]);
  });
});

describe('batchIssues', () => {
  it('has no error for one cooked meal with its leftovers', () => {
    const meals = batchMeals(['mon', 'tue', 'wed', 'thu', 'fri']);
    expect(batchIssues(meals, lunchWeek(), [{ slot: 'lunch', days: ['mon', 'tue', 'wed', 'thu', 'fri'] }])).toEqual([]);
  });

  it('is an error when a later day has its own ingredients', () => {
    const meals = batchMeals(['mon', 'tue', 'wed']).map((m) =>
      m.id === 'wed-lunch' ? { ...m, ingredients: [{ ingredientId: 'yellow-onion', qty: 1, unit: 'each' as const }] } : m,
    );
    const issues = batchIssues(meals, lunchWeek(), [{ slot: 'lunch', days: ['mon', 'tue', 'wed'] }]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ check: 'batch', severity: 'error' });
  });

  it('is an error when a batch day has no meal', () => {
    const meals = batchMeals(['mon', 'tue', 'wed']).filter((m) => m.id !== 'tue-lunch');
    const issues = batchIssues(meals, lunchWeek(), [{ slot: 'lunch', days: ['mon', 'tue', 'wed'] }]);
    expect(issues.map((i) => i.check)).toEqual(['batch']);
  });

  it('names every meal of the batch for repair', () => {
    const meals = batchMeals(['mon', 'tue', 'wed']);
    expect(batchMealIds(meals, lunchWeek(), [{ slot: 'lunch', days: ['mon', 'tue', 'wed'] }]).sort()).toEqual(['mon-lunch', 'tue-lunch', 'wed-lunch']);
  });
});

describe('validate with a batch', () => {
  const fullPlan = (meals: PlannedMeal[], cravings: string[] = []): MealPlan =>
    ({
      ...planOf(meals),
      list: [],
      stores: [],
      totalCost: 0,
      fixedCost: 0,
      fixedMeals: [],
      issues: [],
      attempts: 1,
      generatedAt: '2026-12-27T00:00:00Z',
      notes: '',
      request: { weekOf: '2026-12-27', budget: 150, cravings, overrides: [], useItUp: false },
    }) as unknown as MealPlan;

  it('reports one variety error for a cooked dinner served recently, not one per leftover day', () => {
    const cooked = meal({ id: 'mon-dinner', day: 'mon', slot: 'dinner', name: 'Chili', ingredients: [{ ingredientId: 'yellow-onion', qty: 1, unit: 'each' }], makesLeftoversFor: ['tue-dinner', 'wed-dinner'] });
    const leftovers = ['tue', 'wed'].map((d) => meal({ id: `${d}-dinner`, day: d as 'tue', slot: 'dinner', name: 'Chili', usesLeftoversFrom: 'mon-dinner' }));
    const cells = (['mon', 'tue', 'wed'] as const).map((d) => cell(d, 'dinner'));
    const ctx = ctxFor({
      cells,
      recentDinnerNames: ['Chili'],
      household: { ...defaultHousehold(), people: [], varietyRules: { ...defaultHousehold().varietyRules, noRepeatDinner14: true }, batchMeals: [{ slot: 'dinner', days: ['mon', 'tue', 'wed'] }] },
    });
    const variety = validate(fullPlan([cooked, ...leftovers]), ctx).filter((i) => i.check === 'variety');
    expect(variety).toHaveLength(1);
    expect(variety[0]!.message).toContain('"Chili"');
  });

  it('counts a cook-once dinner once when it checks the cravings', () => {
    const cooked = meal({ id: 'mon-dinner', day: 'mon', slot: 'dinner', name: 'Chili', ingredients: [{ ingredientId: 'yellow-onion', qty: 1, unit: 'each' }], makesLeftoversFor: ['tue-dinner', 'wed-dinner', 'thu-dinner'] });
    const leftovers = ['tue', 'wed', 'thu'].map((d) => meal({ id: `${d}-dinner`, day: d as 'tue', slot: 'dinner', name: 'Chili', usesLeftoversFrom: 'mon-dinner' }));
    const cells = (['mon', 'tue', 'wed', 'thu'] as const).map((d) => cell(d, 'dinner'));
    const ctx = ctxFor({ cells, household: { ...defaultHousehold(), people: [], batchMeals: [{ slot: 'dinner', days: ['mon', 'tue', 'wed', 'thu'] }] } });
    // Onion is in the one cooked dinner. As four dinners it would be one of four (below the minimum of two), so the check
    // passes only because the leftover days are not dinners to feature in.
    const issues = validate(fullPlan([cooked, ...leftovers], ['onion']), ctx).filter((i) => i.check === 'cravings');
    expect(issues).toEqual([]);
  });
});

describe('batchSafetyNotes', () => {
  it('freezes the portions after the third day, and thaws them the night before', () => {
    const meals = batchMeals(['mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
    const notes = batchSafetyNotes(meals, lunchWeek(), [{ slot: 'lunch', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] }]);
    expect(notes.get('mon-lunch')).toEqual(['Freeze the Friday and Saturday portions of Chili after it cools.']);
    // Thursday is the night before Friday, and it is a fridge day; Friday is the night before Saturday.
    expect(notes.get('thu-lunch')).toEqual(["Move Friday's Chili from the freezer to the fridge the night before."]);
    expect(notes.get('fri-lunch')).toEqual(["Move Saturday's Chili from the freezer to the fridge the night before."]);
    expect(notes.has('tue-lunch')).toBe(false);
    expect(notes.has('wed-lunch')).toBe(false);
  });

  it('counts from the cooking day, so a Sunday batch freezes Thursday on', () => {
    expect(BATCH_FRIDGE_DAYS).toBe(3);
    const sun = (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const).map((d, i) =>
      meal({ id: `${d}-lunch`, day: d, slot: 'lunch', name: 'Stew', ...(i === 0 ? { makesLeftoversFor: ['mon','tue','wed','thu','fri','sat'].map((x) => `${x}-lunch`) } : { usesLeftoversFrom: 'sun-lunch' }) }),
    );
    const notes = batchSafetyNotes(sun, lunchWeek(), [{ slot: 'lunch', days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] }]);
    expect(notes.get('sun-lunch')).toEqual(['Freeze the Thursday, Friday and Saturday portions of Stew after it cools.']);
    expect(notes.get('wed-lunch')).toEqual(["Move Thursday's Stew from the freezer to the fridge the night before."]);
  });

  it('puts the thaw step on the frozen meal when the night before is not a batch day', () => {
    const meals = batchMeals(['mon', 'fri']);
    const notes = batchSafetyNotes(meals, lunchWeek(), [{ slot: 'lunch', days: ['mon', 'fri'] }]);
    expect(notes.get('fri-lunch')).toEqual(["Move Friday's Chili from the freezer to the fridge the night before."]);
  });

  it('adds nothing when every portion is eaten within three days', () => {
    const meals = batchMeals(['mon', 'tue', 'wed', 'thu']);
    expect(batchSafetyNotes(meals, lunchWeek(), [{ slot: 'lunch', days: ['mon', 'tue', 'wed', 'thu'] }]).size).toBe(0);
  });

  it('adds the steps once, so running it again on a saved plan changes nothing', () => {
    const meals = batchMeals(['mon', 'tue', 'wed', 'thu', 'fri']);
    const batches = [{ slot: 'lunch' as const, days: ['mon', 'tue', 'wed', 'thu', 'fri'] as PlannedMeal['day'][] }];
    const once = withBatchSafety(meals, lunchWeek(), batches);
    const twice = withBatchSafety(once, lunchWeek(), batches);
    expect(twice).toEqual(once);
    expect(once.find((m) => m.id === 'mon-lunch')!.steps).toEqual(['Simmer the beans', 'Freeze the Friday portions of Chili after it cools.']);
  });

  it('leaves a week without batches untouched', () => {
    const meals = batchMeals(['mon', 'tue']);
    expect(withBatchSafety(meals, lunchWeek(), undefined)).toBe(meals);
  });
});

describe('swapClosure with a batch', () => {
  it('takes in every leftover day from any one of them', () => {
    const meals = batchMeals(['mon', 'tue', 'wed', 'thu']);
    expect(swapClosure(meals, ['thu-lunch'])).toEqual(['mon-lunch', 'tue-lunch', 'wed-lunch', 'thu-lunch']);
    expect(swapClosure(meals, ['tue-lunch'])).toEqual(['mon-lunch', 'tue-lunch', 'wed-lunch', 'thu-lunch']);
  });

  it('takes in the whole batch from the cooked meal', () => {
    const meals = batchMeals(['mon', 'tue', 'wed']);
    expect(swapClosure(meals, ['mon-lunch'])).toEqual(['mon-lunch', 'tue-lunch', 'wed-lunch']);
  });
});

describe('cravings and repair with a batch', () => {
  it('assigns an ingredient craving to the cooked dinner only, never to a leftover day', () => {
    const cells = (['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const).map((d) => cell(d, 'dinner'));
    const assigned = assignCravingDinners(['chicken'], cells, [{ slot: 'dinner', days: ['mon', 'tue', 'wed', 'thu'] }]);
    // Tuesday to Thursday eat Monday's cooked dinner, so the craving is assigned to Monday, Friday or Saturday only.
    expect(Object.keys(assigned).length).toBeGreaterThan(0);
    expect(Object.keys(assigned).every((d) => ['mon', 'fri', 'sat'].includes(d))).toBe(true);
  });

  it('repairs every meal of a broken batch, leftovers included', () => {
    const meals = batchMeals(['mon', 'tue', 'wed']).map((m) =>
      m.id === 'wed-lunch' ? { ...m, ingredients: [{ ingredientId: 'yellow-onion', qty: 1, unit: 'each' as const }] } : m,
    );
    const cells = lunchWeek();
    const batches = [{ slot: 'lunch' as const, days: ['mon', 'tue', 'wed'] as PlannedMeal['day'][] }];
    const plan = { ...planOf(meals), issues: [] } as unknown as MealPlan;
    const ctx = ctxFor({ cells, household: { ...defaultHousehold(), people: [], batchMeals: batches } });
    const rep = repairFor(plan, ctx, batchIssues(meals, cells, batches));
    expect(rep).not.toBeNull();
    expect(rep!.replaceIds).toEqual(['mon-lunch', 'tue-lunch', 'wed-lunch']);
    expect(rep!.refill.map((c) => `${c.day}-${c.slot}`)).toEqual(['mon-lunch', 'tue-lunch', 'wed-lunch']);
  });
});
