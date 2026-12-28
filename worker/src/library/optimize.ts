// The recipe library planner: fills a week from stored recipes, with no model call. Each cell (or a cook-once batch) is a
// unit that can take any recipe passing the hard rules. A beam search picks a week in week order, local swaps improve
// it, and the best few weeks are checked with the same validator the Claude plan uses. Deterministic: the only tie-break
// is a hash of the week's Sunday.
import {
  DAYS,
  DAY_LONG,
  INGREDIENT_BY_ID,
  avoidedDish,
  batchPlans,
  cuisineByKey,
  MAX_MEALS_PER_INGREDIENT,
  REPEAT_STAPLE_IDS,
  cravingExemptIds,
  cravingQuotas,
  cuisineLevel,
  estimateBasisFor,
  isSubstantialProtein,
  monthOfWeek,
  MAX_DINNERS_PER_CUISINE,
  featuredIdsOf,
  isVegetarian,
  leftoverLink,
  nameHasWord,
  recipeAllergens,
  seasonStatus,
  seasonsApply,
  type BatchPlan,
  type CuisineLevel,
  type Day,
  type Household,
  type MealPlan,
  type Offer,
  type PlannedMeal,
  type Recipe,
  type Slot,
  type SlotCell,
  type ValidationIssue,
} from '@provisions/shared';
import { eachMeansFor, type AvailableItem } from '../planner/prompt';
import { evaluateWeek, weekOrder, type WeekFrame } from '../planner/run';

/** Score weights, lower is better. Cost is in dollars; each penalty or bonus is in dollars too, so they trade off with it. */
export const WEIGHTS = {
  cravingShortfall: 40, // each dinner an ingredient craving is short of its minimum (the beam also prunes these weeks)
  repeat: 12, // each extra use of one recipe in the week
  ingredientRepeat: 50, // each meal past the validator's limit for one non-staple ingredient (an error there)
  overBudget: 6, // each dollar of planned meals above the budget left after the fixed meals (raised from 3 so the mix cannot push a week over)
  proteinNextDay: 3, // two cooked meals on consecutive days share a main protein (once per pair)
  dinnerProteinNextDay: 80, // two dinners on consecutive days share a main protein while the household's variety rule forbids it (an error there)
  cuisineMix: 15, // each dinner off the week's cuisine mix (see cuisineMixFor)
  cuisineOverflow: 4, // each dinner of one cuisine past MAX_DINNERS_PER_CUISINE, the validator's warning
  cuisineNextDay: 2, // two dinners of one cuisine on consecutive days (once per pair)
  craving: 4, // a meal that matches a craving (a bonus, so subtracted)
  favourite: 2, // a meal the household rated as a favourite (a bonus, so subtracted)
  avoid: 8, // a meal the household recently disliked
  useItUp: 1.5, // each due-soon pantry item a plan uses (a bonus, so subtracted)
  offSeason: 4, // each meal that the validator's season warning would name: out-of-season or imported produce, not on a deal (only when the household prefers in-season food)
  lowProtein: 8, // each cooked lunch or dinner with no substantial protein: the validator's balance warning (an error-level rule is weighted above this)
} as const;

/** Active minutes of a leftover meal, as the planner prompt asks for. */
export const LEFTOVER_MINUTES = 5;
const DEFAULT_BEAM_WIDTH = 8;
const DEFAULT_SWAP_ROUNDS = 200;
/** The best beam weeks that get swap rounds, and the candidates that are checked with the validator. */
const CANDIDATES = 5;

export interface LibraryPlanOptions {
  beamWidth?: number;
  swapRounds?: number;
  /**
   * A swap: the meals that stay as they are. They are scored with the week (budget, variety, proteins, cuisines, cravings)
   * and checked with it, but their cells are not written. A cook-once dish comes with its leftover meals.
   */
  kept?: PlannedMeal[];
  /** A swap: the cells to write. Cells not listed (and not kept) are left alone. Default: every cell not kept. */
  fill?: SlotCell[];
  /** A swap: the meals being replaced. The dishes they had are not picked again. */
  replacing?: PlannedMeal[];
}

export interface LibraryPlanResult {
  plan: MealPlan;
  considered: number; // distinct library recipes that pass the hard rules for at least one cell
  ms: number;
}

// ---- Hard rules ----

interface Price {
  unit: number; // price per base unit, paid beyond any free stock
  free: number; // base units already paid for (pantry stock, a fixed meal's leftover)
  onHand: boolean; // a staple the household keeps: free and never bought
}

interface Ctx {
  frame: WeekFrame;
  household: Household;
  owned: Set<string>; // equipment names the household owns
  eligible: Set<string>; // ingredient ids a recipe may use: priced, catalogue, not never-buy, not a blocked form
  dueSoon: Set<string>;
  neverNames: Set<string>; // lowercase
  favouriteNames: Set<string>;
  avoidNames: Set<string>;
  recentNames: Set<string>;
  price: (id: string) => Price;
  ingredientCravings: { name: string; ids: Set<string> }[]; // cravings that name an ingredient, with the ids they feature
  pack: (id: string) => { packQty: number; packPrice: number } | undefined; // a priced pack, for pack-rounded costs
  replacedIds: Set<string>; // library recipe ids the meals being swapped out had: not picked again
  replacedNames: Set<string>; // lowercase names of those meals
  onDeal: Set<string>; // ingredient ids on a flyer deal this week: exempt from the season warning, as the validator exempts them
  weekOf: string;
}

const LOWER = (s: string) => s.trim().toLowerCase();

/** The first reason a recipe cannot fill the cells (one cell, or a cook-once batch's days), or undefined when it can. */
function rejection(recipe: Recipe, cells: SlotCell[], ctx: Ctx, batch: boolean): string | undefined {
  const { frame, household } = ctx;
  if (batch && !recipe.cookOnce) return 'it is not a cook-once dish';
  const slot = cells[0]!.slot;
  if (!recipe.slots.includes(slot)) return `it is not a ${slot} dish`;
  if (ctx.replacedIds.has(recipe.id) || ctx.replacedNames.has(LOWER(recipe.name))) return 'it is the dish this meal had before the swap';

  if (frame.neverWords.some((w) => nameHasWord(recipe.name, w))) return 'its name is on the never-buy list';
  if (avoidedDish(recipe.name, household.avoidDishes) !== undefined) return 'it is a dish the household avoids';
  if (ctx.neverNames.has(LOWER(recipe.name))) return 'it was marked never again';
  if (recipe.cuisine !== 'basic') {
    if (!cuisineByKey(recipe.cuisine) || cuisineLevel(household.cuisines, recipe.cuisine) === 'never') {
      return 'its cuisine is one the household never eats';
    }
  }

  for (const line of recipe.ingredients) {
    if (line.role === 'optional') continue;
    if (!INGREDIENT_BY_ID[line.ingredientId]) return 'an ingredient is not in the catalogue';
    if (frame.neverBuy.includes(line.ingredientId)) return 'it uses an ingredient on the never-buy list';
    if (frame.formBlocked.has(line.ingredientId)) return 'it uses a form of food the household does not keep';
    if (!ctx.eligible.has(line.ingredientId)) return "an ingredient has no price at the household's stores";
  }

  if (recipe.equipment.some((e) => !ctx.owned.has(e))) return 'it needs equipment the household does not own';

  const allergens = recipeAllergens(recipe);
  const vegetarian = isVegetarian(recipe);
  for (const cell of cells) {
    if (cell.maxMinutes !== undefined && recipe.activeMinutes > cell.maxMinutes) return 'it takes more active minutes than the time cap';
    if (cell.slot === 'dinner' && ctx.recentNames.has(LOWER(recipe.name))) return 'it was served in the last two weeks';
    for (const eaterId of cell.eaters) {
      const person = household.people.find((p) => p.id === eaterId);
      const allergies = person ? person.allergies : (frame.guests[eaterId]?.allergies ?? []);
      if (allergens.some((a) => allergies.includes(a))) return 'an eater is allergic to one of its ingredients';
      if (person && !vegetarian && person.dietTags.some((t) => /vegetarian|vegan/i.test(t))) {
        return 'an eater is vegetarian and it contains meat or fish';
      }
    }
  }
  return undefined;
}

// ---- Prices and the available list ----

/** The cheapest unit price for an ingredient: a flyer or deal price, or the estimate basis the list would use. */
function bestUnitPrice(id: string, deals: WeekFrame['deals'], estimates: Offer[]): number | undefined {
  const basis = estimateBasisFor(id, estimates);
  const candidates = [
    ...deals.filter((d) => d.ingredientId === id && d.packPrice > 0).map((d) => d.packPrice / d.packQty),
    ...estimates
      .filter((e) => e.ingredientId === id && e.estimate?.basis === basis && e.packPrice > 0)
      .map((e) => e.packPrice / e.packQty),
  ];
  return candidates.length > 0 ? Math.min(...candidates) : undefined;
}

/**
 * The frame's available list, plus a regular entry for every catalogue ingredient that has an estimate but no entry yet.
 * A stored recipe may use any catalogue food that has a price, not only the planner's shortlist, so the validator must see
 * those foods too.
 */
function libraryAvailable(frame: WeekFrame): AvailableItem[] {
  const have = new Set(frame.available.map((a) => a.id));
  const estimates = frame.listOptions.estimates ?? [];
  const extra: AvailableItem[] = [];
  const ids = [...new Set(estimates.map((e) => e.ingredientId))].sort();
  for (const id of ids) {
    if (have.has(id) || frame.neverBuy.includes(id) || frame.formBlocked.has(id)) continue;
    const ing = INGREDIENT_BY_ID[id];
    if (!ing) continue;
    const basis = estimateBasisFor(id, estimates);
    const offer = estimates
      .filter((e) => e.ingredientId === id && e.estimate?.basis === basis && e.packPrice > 0)
      .sort((a, b) => a.packPrice / a.packQty - b.packPrice / b.packQty)[0];
    if (!offer || basis === undefined) continue;
    const eachMeans = eachMeansFor(ing);
    extra.push({
      id,
      name: ing.name,
      unit: ing.baseUnit,
      packQty: offer.packQty,
      packPrice: offer.packPrice,
      score: 0,
      source: 'regular',
      estimate: { basis },
      allergens: ing.allergens,
      vegetarian: ing.vegetarian,
      shelfLifeDays: ing.shelfLifeDays,
      ...(eachMeans ? { eachMeans } : {}),
    });
  }
  return [...frame.available, ...extra];
}

function priceTable(frame: WeekFrame, available: AvailableItem[]): (id: string) => Price {
  const byId = new Map(available.map((a) => [a.id, a]));
  const estimates = frame.listOptions.estimates ?? [];
  // Scored many times a search, so each ingredient is priced once.
  const memo = new Map<string, Price>();
  return (id) => {
    const hit = memo.get(id);
    if (hit) return hit;
    const entry = byId.get(id);
    const onHand = entry?.source === 'on-hand';
    const free = entry && (entry.source === 'pantry' || entry.source === 'fixed-leftover') ? entry.packQty : 0;
    const paid = entry && entry.packPrice > 0 ? entry.packPrice / entry.packQty : bestUnitPrice(id, frame.deals, estimates);
    const price: Price = { unit: paid ?? 0, free, onHand };
    memo.set(id, price);
    return price;
  };
}

// ---- Options and units ----

interface Option {
  recipe: Pick<Recipe, 'id' | 'name'>;
  cookDay: Day;
  slot: Slot;
  cells: SlotCell[]; // every cell the option covers: one, or a cook-once batch's days
  meals: PlannedMeal[];
  ingredientIds: string[]; // the non-optional ingredients it uses, each once (for the variety rule)
  mainProteins: string[];
  firstProtein?: string; // the protein the validator reads for this meal: the first ingredient with a protein tag
  cuisine?: string; // a dinner's cuisine, when it has one (not 'basic')
  craving: boolean;
  featured: string[]; // ingredient cravings this dinner features (the validator's craving minimum counts these)
  favourite: boolean;
  avoided: boolean;
  dueUsed: string[]; // due-soon ingredients it uses
  offSeason: number; // meals it writes that the validator's season warning would name (see warningMeals)
  lowProtein: number; // lunches and dinners it writes with no substantial protein (see warningMeals)
  tie: number; // hash of the week, the cells and the recipe: the only tie-break
}

interface Unit {
  label: string;
  cells: SlotCell[];
  options: Option[];
}

/** FNV-1a, so the tie-break depends on the week and the recipe, not on the order the library lists them in. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const sig = (n: number) => Number(n.toPrecision(6));

function cravingMatch(recipe: Recipe, cravings: string[]): boolean {
  return cravings.some((c) => {
    const featured = featuredIdsOf(c);
    if (featured.size > 0) return recipe.ingredients.some((l) => l.role !== 'optional' && featured.has(l.ingredientId));
    return nameHasWord(recipe.name, c) || recipe.tags.some((t) => LOWER(t) === LOWER(c));
  });
}

/**
 * The validator's season and protein warnings for the meals an option writes, counted per meal. A meal is offSeason when
 * the season warning would name one of its ingredients: produce out of season or imported, not on a deal this week, and
 * only when the household prefers in-season food (seasonsApply). A meal is lowProtein when it is a cooked lunch or
 * dinner with no substantial protein: the same scope as the validator's balance check (leftovers and breakfasts are out).
 */
function warningMeals(meals: readonly PlannedMeal[], ctx: Ctx): { offSeason: number; lowProtein: number } {
  const seasons = seasonsApply(ctx.household);
  const month = monthOfWeek(ctx.weekOf);
  let offSeason = 0;
  let lowProtein = 0;
  for (const meal of meals) {
    if (seasons && meal.ingredients.some((i) => seasonStatus(i.ingredientId, month) !== undefined && !ctx.onDeal.has(i.ingredientId))) offSeason++;
    const cooked = meal.slot !== 'breakfast' && meal.usesLeftoversFrom === undefined && meal.ingredients.length > 0;
    if (cooked && !meal.ingredients.some((i) => isSubstantialProtein(i.ingredientId))) lowProtein++;
  }
  return { offSeason, lowProtein };
}

function makeOption(recipe: Recipe, cells: SlotCell[], ctx: Ctx, batch: BatchPlan | undefined): Option {
  const cook = cells[0]!;
  const portions = cells.reduce((sum, c) => sum + c.eaters.length, 0);
  const lines = recipe.ingredients.filter((l) => l.role !== 'optional');
  const ingredients = lines.map((l) => ({
    ingredientId: l.ingredientId,
    qty: sig(l.qtyPerServing * portions),
    unit: INGREDIENT_BY_ID[l.ingredientId]!.baseUnit,
  }));
  const steps = ctx.household.recipeDetail === 'detailed' ? recipe.stepsDetailed : recipe.stepsShort;
  const craving = cravingMatch(recipe, ctx.frame.request.cravings);
  const featured = cook.slot === 'dinner' ? ctx.ingredientCravings.filter((c) => lines.some((l) => c.ids.has(l.ingredientId))).map((c) => c.name) : [];
  const tags = craving ? ['craving'] : [];
  const cuisine = cook.slot === 'dinner' && recipe.cuisine !== 'basic' && cuisineByKey(recipe.cuisine) ? recipe.cuisine : undefined;
  const cookId = `${cook.day}-${cook.slot}`;

  let meals: PlannedMeal[];
  if (!batch) {
    meals = [{ id: cookId, day: cook.day, slot: cook.slot, name: recipe.name, eaters: [...cook.eaters], ingredients, activeMinutes: recipe.activeMinutes, steps: [...steps], tags, ...(cuisine ? { cuisine } : {}), recipeId: recipe.id }];
  } else {
    const later = cells.slice(1);
    const linked = leftoverLink(later.map((c) => `${c.day}-${c.slot}`));
    meals = [
      { id: cookId, day: cook.day, slot: cook.slot, name: recipe.name, eaters: [...cook.eaters], ingredients, activeMinutes: recipe.activeMinutes, steps: [...steps], tags, ...(linked ? { makesLeftoversFor: linked } : {}), ...(cuisine ? { cuisine } : {}), recipeId: recipe.id },
      ...later.map<PlannedMeal>((c) => ({
        id: `${c.day}-${c.slot}`,
        day: c.day,
        slot: c.slot,
        name: recipe.name,
        eaters: [...c.eaters],
        ingredients: [],
        activeMinutes: LEFTOVER_MINUTES,
        usesLeftoversFrom: cookId,
        steps: [],
        tags: [],
        recipeId: recipe.id,
      })),
    ];
  }

  const due = lines.map((l) => l.ingredientId).filter((id) => ctx.dueSoon.has(id));
  const mainProteins = [
    ...new Set(
      lines.flatMap((l) => {
        const protein = l.role === 'main' ? INGREDIENT_BY_ID[l.ingredientId]?.protein : undefined;
        return protein ? [protein as string] : [];
      }),
    ),
  ];
  const firstProtein = lines.map((l) => INGREDIENT_BY_ID[l.ingredientId]?.protein).find((p) => p !== undefined) as string | undefined;
  const warn = warningMeals(meals, ctx);
  return {
    recipe,
    cookDay: cook.day,
    slot: cook.slot,
    cells,
    meals,
    ingredientIds: [...new Set(lines.map((l) => l.ingredientId))],
    mainProteins,
    ...(firstProtein ? { firstProtein } : {}),
    ...(cuisine ? { cuisine } : {}),
    craving,
    featured,
    favourite: ctx.favouriteNames.has(LOWER(recipe.name)),
    avoided: ctx.avoidNames.has(LOWER(recipe.name)),
    dueUsed: [...new Set(due)],
    offSeason: warn.offSeason,
    lowProtein: warn.lowProtein,
    tie: fnv1a(`${ctx.weekOf}|${cells.map((c) => `${c.day}-${c.slot}`).join(',')}|${recipe.id}`),
  };
}

// ---- Scoring ----

/** What the week's ingredients cost, in packs bought once for the whole week, after pantry stock. */
function weekCost(picks: readonly Option[], ctx: Ctx): number {
  const need = new Map<string, number>();
  for (const opt of picks) {
    for (const meal of opt.meals) {
      for (const i of meal.ingredients) need.set(i.ingredientId, (need.get(i.ingredientId) ?? 0) + i.qty);
    }
  }
  let total = 0;
  for (const [id, qty] of need) {
    const p = ctx.price(id);
    if (p.onHand) continue;
    const short = Math.max(0, qty - p.free);
    if (short <= 0) continue;
    const pack = ctx.pack(id);
    total += pack ? Math.ceil(short / pack.packQty - 1e-9) * pack.packPrice : short * p.unit;
  }
  return total;
}

/**
 * The score function for a week of picks, one per unit in week order. A partial week scores the picks so far. Cost is
 * the week's pack-rounded cost; the other terms are the penalties and bonuses in WEIGHTS.
 */
interface CravingPlan {
  quota: Map<string, number>; // dinners each ingredient craving needs, as the validator sets it
  capable: Map<string, number[]>; // per craving: how many dinner units from each unit onward could feature it (index = units.length gives 0)
}

/**
 * How many dinners the picks still lack for the ingredient cravings, counting only what the units after them could add.
 * `offset` is how many kept options come before the unit picks in `picks` (a swap), so `capable` is read from the unit index.
 */
function cravingShortfall(picks: readonly Option[], plan: CravingPlan, offset = 0): number {
  let total = 0;
  for (const [name, need] of plan.quota) {
    const satisfied = picks.filter((o) => o.featured.includes(name)).length;
    const left = plan.capable.get(name)![picks.length - offset] ?? 0;
    total += Math.max(0, need - satisfied - left);
  }
  return total;
}

/**
 * The week's cuisine mix, read the way the Claude planner's prompt reads the levels: roughly half the dinners from
 * 'often' cuisines (spread across them), most of the rest from 'sometimes', at most one from 'rarely', none from 'never'
 * (filtered out by the hard rules). A 'basic' dinner belongs to no cuisine, so it counts toward neither.
 */
interface CuisineMix {
  level: (cuisine: string) => CuisineLevel;
  oftenTarget: number; // dinners the 'often' cuisines should have together
  oftenEach: number; // the even share of one 'often' cuisine
  basicFree: number; // basic dinners allowed before they cost anything
}

function cuisineMixFor(household: Household, units: readonly Unit[], kept: readonly Option[]): CuisineMix {
  const often = new Set<string>();
  for (const unit of units) {
    if (unit.cells[0]!.slot !== 'dinner') continue;
    for (const opt of unit.options) if (opt.cuisine && cuisineLevel(household.cuisines, opt.cuisine) === 'often') often.add(opt.cuisine);
  }
  for (const opt of kept) if (opt.slot === 'dinner' && opt.cuisine && cuisineLevel(household.cuisines, opt.cuisine) === 'often') often.add(opt.cuisine);
  const dinners = units.filter((u) => u.cells[0]!.slot === 'dinner').length + kept.filter((o) => o.slot === 'dinner').length;
  const oftenTarget = often.size > 0 ? Math.round(dinners / 2) : 0;
  return {
    level: (c) => cuisineLevel(household.cuisines, c),
    oftenTarget,
    oftenEach: often.size > 0 ? oftenTarget / often.size : 0,
    basicFree: 1,
  };
}

function makeScorer(
  ctx: Ctx,
  craving: CravingPlan,
  mix: CuisineMix,
  kept: readonly Option[],
): { score: (unitPicks: readonly Option[]) => number; shortfall: (unitPicks: readonly Option[]) => number } {
  const exempt = cravingExemptIds(ctx.frame.request.cravings);
  const staples = new Set(REPEAT_STAPLE_IDS);
  const useItUp = ctx.frame.request.useItUp;
  const room = ctx.frame.request.budget - ctx.frame.fixedCost.cost;
  const strictProtein = Boolean(ctx.frame.household.varietyRules?.noRepeatProteinConsecutive);
  // Every term reads the whole week: the kept options, then the unit picks.
  const scoreWeek = (picks: readonly Option[]): number => {
    const cost = weekCost(picks, ctx);
    let total = cost + WEIGHTS.overBudget * Math.max(0, cost - room);
    const uses = new Map<string, number>();
    const dueUsed = new Set<string>();
    const byDay = new Map<number, Option[]>();
    const cuisineDinners = new Map<string, number>(); // dinners of each cuisine so far
    const dinnerCuisine = new Map<number, string>();
    for (const opt of picks) {
      if (opt.craving) total -= WEIGHTS.craving;
      if (opt.favourite) total -= WEIGHTS.favourite;
      if (opt.avoided) total += WEIGHTS.avoid;
      total += WEIGHTS.offSeason * opt.offSeason + WEIGHTS.lowProtein * opt.lowProtein;
      const n = uses.get(opt.recipe.id) ?? 0;
      if (n >= 1) total += WEIGHTS.repeat;
      uses.set(opt.recipe.id, n + 1);
      if (useItUp) for (const id of opt.dueUsed) dueUsed.add(id);
      const d = DAYS.indexOf(opt.cookDay);
      byDay.set(d, [...(byDay.get(d) ?? []), opt]);
      if (opt.slot === 'dinner' && opt.cuisine) {
        cuisineDinners.set(opt.cuisine, (cuisineDinners.get(opt.cuisine) ?? 0) + 1);
        dinnerCuisine.set(d, opt.cuisine);
      }
    }
    total -= WEIGHTS.useItUp * dueUsed.size;
    // The mix: dinners short of the 'often' share, 'rarely' dinners past one, basic dinners past basicFree, and each
    // 'often' cuisine more than one dinner away from its even share. A partial week is judged against the full week, so
    // an 'often' dinner always closes a gap.
    let oftenDinners = 0;
    let rarely = 0;
    let basic = 0;
    for (const opt of picks) {
      if (opt.slot !== 'dinner') continue;
      if (!opt.cuisine) basic++;
      else if (mix.level(opt.cuisine) === 'often') oftenDinners++;
      else if (mix.level(opt.cuisine) === 'rarely') rarely++;
    }
    let off = Math.max(0, mix.oftenTarget - oftenDinners) + Math.max(0, rarely - 1) + Math.max(0, basic - mix.basicFree);
    for (const [key, n] of cuisineDinners) if (mix.level(key) === 'often') off += Math.max(0, Math.abs(n - mix.oftenEach) - 1) / 2;
    total += WEIGHTS.cuisineMix * off;
    for (const n of cuisineDinners.values()) {
      if (n > MAX_DINNERS_PER_CUISINE) total += WEIGHTS.cuisineOverflow * (n - MAX_DINNERS_PER_CUISINE);
    }
    for (const [d, today] of byDay) {
      const tomorrow = byDay.get(d + 1);
      if (!tomorrow) continue;
      for (const a of today) {
        for (const b of tomorrow) {
          // Dinners under the household's rule are judged the way the validator judges them (consecutiveProteinRepeats).
          if (strictProtein && a.slot === 'dinner' && b.slot === 'dinner') {
            if (a.firstProtein && a.firstProtein === b.firstProtein) total += WEIGHTS.dinnerProteinNextDay;
            continue;
          }
          if (a.mainProteins.some((p) => b.mainProteins.includes(p))) total += WEIGHTS.proteinNextDay;
        }
      }
    }
    for (const [d, cuisine] of dinnerCuisine) {
      if (dinnerCuisine.get(d + 1) === cuisine) total += WEIGHTS.cuisineNextDay;
    }
    // The validator's variety rule: each meal past the limit for a non-staple ingredient.
    // The validator's rule, counted per ingredient: each use past MAX_MEALS_PER_INGREDIENT is a meal over the limit.
    const usesOf = new Map<string, number>();
    let over = 0;
    for (const opt of picks) {
      for (const id of opt.ingredientIds) {
        if (staples.has(id) || exempt.has(id)) continue;
        const n = (usesOf.get(id) ?? 0) + 1;
        usesOf.set(id, n);
        if (n > MAX_MEALS_PER_INGREDIENT) over++;
      }
    }
    total += WEIGHTS.ingredientRepeat * over;
    total += WEIGHTS.cravingShortfall * cravingShortfall(picks, craving, kept.length);
    return total;
  };
  const whole = (unitPicks: readonly Option[]) => (kept.length > 0 ? [...kept, ...unitPicks] : unitPicks);
  return {
    score: (unitPicks) => scoreWeek(whole(unitPicks)),
    shortfall: (unitPicks) => cravingShortfall(whole(unitPicks), craving, kept.length),
  };
}

/**
 * The kept meals of a swap as options: one per dish, a cook with the meals that eat its leftovers, or a meal on its own.
 * They are scored with the week. The library recipe is used for its main proteins when it is still in the library.
 */
function keptOptions(kept: readonly PlannedMeal[], ctx: Ctx, recipes: ReadonlyMap<string, Recipe>): Option[] {
  const cooks = kept.filter((m) => !m.usesLeftoversFrom);
  const placed = new Set<string>();
  const out: Option[] = [];
  for (const cook of cooks) {
    const group = [cook, ...kept.filter((m) => m.usesLeftoversFrom === cook.id)];
    for (const m of group) placed.add(m.id);
    out.push(keptOption(group, ctx, cook.recipeId ? recipes.get(cook.recipeId) : undefined));
  }
  for (const m of kept) if (!placed.has(m.id)) out.push(keptOption([m], ctx, undefined));
  return out;
}

function keptOption(group: readonly PlannedMeal[], ctx: Ctx, recipe: Recipe | undefined): Option {
  const cook = group[0]!;
  const ids = [...new Set(cook.ingredients.map((i) => i.ingredientId))];
  const proteinOf = (id: string) => INGREDIENT_BY_ID[id]?.protein as string | undefined;
  const mainIds = recipe ? recipe.ingredients.filter((l) => l.role === 'main').map((l) => l.ingredientId) : ids;
  const mainProteins = [...new Set(mainIds.flatMap((id) => (proteinOf(id) ? [proteinOf(id)!] : [])))];
  const firstProtein = ids.map(proteinOf).find((p) => p !== undefined);
  const featured = cook.slot === 'dinner' ? ctx.ingredientCravings.filter((c) => ids.some((id) => c.ids.has(id))).map((c) => c.name) : [];
  const warn = warningMeals(group, ctx);
  return {
    recipe: recipe ?? { id: cook.recipeId ?? `plan:${cook.name}`, name: cook.name },
    cookDay: cook.day,
    slot: cook.slot,
    cells: group.map((m) => ({ day: m.day, slot: m.slot, eaters: [...m.eaters] })),
    meals: [...group],
    ingredientIds: ids,
    mainProteins,
    ...(firstProtein ? { firstProtein } : {}),
    ...(cook.cuisine ? { cuisine: cook.cuisine } : {}),
    craving: cook.tags.includes('craving'),
    featured,
    favourite: ctx.favouriteNames.has(LOWER(cook.name)),
    avoided: ctx.avoidNames.has(LOWER(cook.name)),
    dueUsed: ids.filter((id) => ctx.dueSoon.has(id)),
    offSeason: warn.offSeason,
    lowProtein: warn.lowProtein,
    tie: 0,
  };
}

/** Each unit's picks, the choice that improves the score most in a pass, until no pass improves it or the rounds run out. */
function improve(start: readonly Option[], units: readonly Unit[], rounds: number, score: (picks: readonly Option[]) => number): Option[] {
  let picks = [...start];
  let best = score(picks);
  for (let pass = 0; pass < rounds; pass++) {
    let improved = false;
    for (let k = 0; k < units.length; k++) {
      let chosen = picks[k]!;
      let chosenScore = best;
      for (const opt of units[k]!.options) {
        if (opt === picks[k]) continue;
        const cand = [...picks];
        cand[k] = opt;
        const s = score(cand);
        if (s < chosenScore - 1e-9) {
          chosenScore = s;
          chosen = opt;
        }
      }
      if (chosen !== picks[k]) {
        picks = picks.map((p, i) => (i === k ? chosen : p));
        best = chosenScore;
        improved = true;
      }
    }
    if (!improved) break;
  }
  return picks;
}

// ---- The planner ----

/**
 * Fills the week from `recipes`. Returns the plan that the validator checks best: fewest errors, then under the budget,
 * then closest to it, then cheapest. Cells with no recipe that fits are left unplanned, with a warning each.
 * With `kept`, `fill` and `replacing` (a swap), only the cells to fill are written; the kept meals stay and count toward
 * the week, and the dishes being replaced are not picked again.
 */
export function planFromLibrary(frame: WeekFrame, recipes: Recipe[], opts: LibraryPlanOptions = {}): LibraryPlanResult {
  const started = Date.now();
  const beamWidth = Math.max(1, opts.beamWidth ?? DEFAULT_BEAM_WIDTH);
  const swapRounds = Math.max(0, opts.swapRounds ?? DEFAULT_SWAP_ROUNDS);
  const { household, request } = frame;
  const keptMeals = opts.kept ?? [];
  const keptKeys = new Set(keptMeals.map((m) => `${m.day}-${m.slot}`));
  const fillKeys = opts.fill ? new Set(opts.fill.map((c) => `${c.day}-${c.slot}`)) : undefined;
  // A cell is written when it is not kept and, for a swap, it is one of the cells to fill.
  const writable = (c: SlotCell) => !keptKeys.has(`${c.day}-${c.slot}`) && (fillKeys === undefined || fillKeys.has(`${c.day}-${c.slot}`));

  const available = libraryAvailable(frame);
  const eligible = new Set(available.map((a) => a.id));
  const price = priceTable(frame, available);
  const packOf = new Map<string, { packQty: number; packPrice: number }>();
  for (const a of available) if (a.packPrice > 0) packOf.set(a.id, { packQty: a.packQty, packPrice: a.packPrice });
  const ctx: Ctx = {
    frame,
    household,
    owned: new Set(household.equipment.filter((e) => e.owned).map((e) => e.name)),
    eligible,
    dueSoon: new Set(frame.dueSoon.map((i) => i.ingredientId)),
    neverNames: new Set(frame.ratings.never.map(LOWER)),
    favouriteNames: new Set(frame.ratings.favourites.map(LOWER)),
    avoidNames: new Set(frame.ratings.avoid.map(LOWER)),
    recentNames: new Set(frame.recentDinnerNames.map(LOWER)),
    price,
    ingredientCravings: request.cravings.flatMap((name) => {
      const ids = featuredIdsOf(name);
      return ids.size > 0 ? [{ name, ids }] : [];
    }),
    pack: (id) => packOf.get(id),
    replacedIds: new Set((opts.replacing ?? []).flatMap((m) => (m.recipeId ? [m.recipeId] : []))),
    replacedNames: new Set((opts.replacing ?? []).map((m) => LOWER(m.name))),
    onDeal: new Set(frame.available.filter((a) => a.source === 'deal').map((a) => a.id)),
    weekOf: request.weekOf,
  };
  const recipeById = new Map(recipes.map((r) => [r.id, r] as const));
  const kept = keptOptions(keptMeals, ctx, recipeById);

  // Cells in week order. A cook-once batch is one unit, placed on its cooking day, and its other days are its leftovers.
  const batchOf = new Map<string, BatchPlan>();
  for (const b of batchPlans(frame.cells, household.batchMeals)) {
    for (const d of b.days) batchOf.set(`${d}-${b.slot}`, b);
  }
  const considered = new Set<string>();
  const units: Unit[] = [];
  const impossible: { unit: Unit; reasons: Map<string, number>; total: number; batch: boolean }[] = [];
  const cellsPlanned: SlotCell[] = [];
  for (const cell of frame.cells) {
    if (!writable(cell)) continue;
    const key = `${cell.day}-${cell.slot}`;
    const batch = batchOf.get(key);
    if (batch && cell.day !== batch.firstDay) continue;
    const cells = batch ? frame.cells.filter((c) => c.slot === batch.slot && batch.days.includes(c.day) && writable(c)) : [cell];
    const label = batch ? `${batch.slot} cooked once for ${batch.days.map((d) => DAY_LONG[d]).join(', ')}` : `${DAY_LONG[cell.day]} ${cell.slot}`;
    const options: Option[] = [];
    const reasons = new Map<string, number>();
    for (const recipe of recipes) {
      const why = rejection(recipe, cells, ctx, !!batch);
      if (why) {
        reasons.set(why, (reasons.get(why) ?? 0) + 1);
        continue;
      }
      considered.add(recipe.id);
      options.push(makeOption(recipe, cells, ctx, batch));
    }
    const unit: Unit = { label, cells, options: options.sort((a, b) => a.tie - b.tie) };
    if (options.length === 0) {
      impossible.push({ unit, reasons, total: recipes.length, batch: !!batch });
      continue;
    }
    units.push(unit);
    cellsPlanned.push(...cells);
  }

  // The validator's craving minimum: each ingredient craving needs a share of the week's dinners.
  const dinnerCount = units.filter((u) => u.cells[0]!.slot === 'dinner').length + kept.filter((o) => o.slot === 'dinner').length;
  const quota = cravingQuotas(request.cravings, dinnerCount);
  const capable = new Map<string, number[]>();
  for (const name of quota.keys()) {
    const suffix = new Array<number>(units.length + 1).fill(0);
    for (let k = units.length - 1; k >= 0; k--) {
      const unit = units[k]!;
      const can = unit.cells[0]!.slot === 'dinner' && unit.options.some((o) => o.featured.includes(name));
      suffix[k] = suffix[k + 1]! + (can ? 1 : 0);
    }
    capable.set(name, suffix);
  }
  const scorer = makeScorer(ctx, { quota, capable }, cuisineMixFor(household, units, kept), kept);
  const score = scorer.score;

  // Beam search over the units, in week order. A partial week that can no longer reach a craving minimum is dropped,
  // unless every partial week is in that state.
  let beam: Option[][] = [[]];
  for (const unit of units) {
    const next: { picks: Option[]; score: number }[] = [];
    for (const picks of beam) {
      for (const opt of unit.options) {
        const grown = [...picks, opt];
        next.push({ picks: grown, score: score(grown) });
      }
    }
    const feasible = next.filter((n) => scorer.shortfall(n.picks) === 0);
    const pool = feasible.length > 0 ? feasible : next;
    pool.sort((a, b) => a.score - b.score || a.picks[a.picks.length - 1]!.tie - b.picks[b.picks.length - 1]!.tie);
    beam = pool.slice(0, beamWidth).map((n) => n.picks);
  }

  // Local swaps on the best few complete weeks, then the distinct results, best first.
  const seen = new Set<string>();
  const finals: Option[][] = [];
  for (const picks of beam.slice(0, CANDIDATES)) {
    const improved = units.length > 0 ? improve(picks, units, swapRounds, score) : picks;
    const key = improved.map((o) => `${o.cookDay}-${o.slot}:${o.recipe.id}`).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    finals.push(improved);
  }
  finals.sort((a, b) => score(a) - score(b));

  // Warnings for cells nothing in the library fits. Their cells are left out of the week the validator checks.
  const warnings: ValidationIssue[] = impossible.map(({ unit, reasons, total, batch }) => {
    const top = [...reasons.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    const why = total === 0 ? 'the recipe library is empty' : top ? `${top[0]} for ${top[1]} of ${total} recipes` : 'no recipe fits';
    return {
      check: batch ? 'batch' : 'slot-coverage',
      severity: 'warning',
      message: `Nothing in the recipe library fits ${unit.label}: ${why}. Left unplanned.`,
    };
  });
  const planCells = frame.cells.filter(
    (c) => keptKeys.has(`${c.day}-${c.slot}`) || cellsPlanned.some((p) => p.day === c.day && p.slot === c.slot),
  );
  const planFrame: WeekFrame = { ...frame, cells: planCells, available };

  const candidates = finals.length > 0 ? finals : [[]];
  const keptWeek = kept.flatMap((o) => o.meals);
  const evaluated = candidates.map((picks) => {
    const meals = [...keptWeek, ...picks.flatMap((o) => o.meals)].sort(weekOrder);
    return evaluateWeek(planFrame, meals, warnings, '');
  });
  const budget = request.budget;
  const rank = (plan: MealPlan) => ({
    errors: plan.issues.filter((i) => i.severity === 'error').length,
    over: plan.totalCost > budget ? 1 : 0,
    gap: Math.abs(budget - plan.totalCost),
    cost: plan.totalCost,
  });
  const best = evaluated.reduce((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (rb.errors !== ra.errors) return rb.errors < ra.errors ? b : a;
    if (rb.over !== ra.over) return rb.over < ra.over ? b : a;
    if (rb.gap !== ra.gap) return rb.gap < ra.gap ? b : a;
    return rb.cost < ra.cost ? b : a;
  });

  return { plan: best, considered: considered.size, ms: Date.now() - started };
}

