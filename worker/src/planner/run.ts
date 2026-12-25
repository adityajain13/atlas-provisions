import {
  LIST_VERSION,
  DAYS,
  DAY_LONG,
  ESTIMATE_PRIORITY,
  INGREDIENT_BY_ID,
  SLOTS,
  assignCravingDinners,
  batchPlans,
  batchedSlots,
  blockedFormIds,
  leftoverLink,
  leftoversFor,
  withBatchSafety,
  featuredIdsOf,
  prepRefIssues,
  regularCandidates,
  typicalOffers,
  typicalPriceFactor,
  regionOf,
  buildList,
  costFixedMeals,
  pinsOf,
  expandWeek,
  expiringSoon,
  nameHasWord,
  repairFor,
  round2,
  swapClosure,
  toPlannedMeals,
  torontoDate,
  usableItems,
  validate,
  type AttemptTiming,
  type BatchPlan,
  type BuildListOptions,
  type Day,
  type Deal,
  type EstimateBasis,
  type FeedbackSignals,
  type Offer,
  type FixedCost,
  type FixedPlacement,
  type Household,
  type MatchedItem,
  type MealPlan,
  type PantryItem,
  type PlanTimings,
  type PlannedMeal,
  type PlanRequest,
  prepTimingIssues,
  type PrepPlan,
  type RatingSignals,
  type RawPlan,
  type Repair,
  type SlotCell,
  type ValidationIssue,
  type ValidateContext,
} from '@provisions/shared';
import {
  DETAILED_STEP_LIMIT,
  buildAvailable,
  buildPayload,
  leftoverChainsOf,
  plannerSystem,
  swapPrompt,
  type AvailableItem,
  type KeptMealPayload,
  type PlannerPayload,
} from './prompt';
import type { PlannerClient, SystemText } from './claude';
import { generatePrep, normalisePrep, type PrepClient } from './prep';

/** Forms of each ingredient craving the planner is always offered, when nothing else already offers them. */
export const CRAVING_FORMS = 2;

/** Most regular-priced items the planner is offered at once. */
export const REGULAR_LIMIT = 40;

/** No new attempt starts once this much time has passed since the first one. The best attempt so far is kept. */
export const ATTEMPT_TIME_LIMIT_MS = 150_000;

export const PREP_MISSING: ValidationIssue = {
  check: 'prep',
  severity: 'warning',
  message: "Prep plan wasn't included; tap Regenerate prep.",
};

/** The prep list from one call's output, checked against that call's meals. Undefined when missing or invalid. */
export function prepFrom(raw: RawPlan, meals: PlannedMeal[], prepDay: Day): PrepPlan | undefined {
  try {
    return normalisePrep(raw.prep, prepDay, new Set(meals.map((m) => m.id)));
  } catch {
    return undefined;
  }
}

export interface RunInput {
  household: Household;
  request: PlanRequest;
  deals: Deal[];
  matched: MatchedItem[];
  client: PlannerClient;
  prepClient?: PrepClient; // the prep call, used once when the meals' prep is missing or covers none of them
  recentDinnerNames: string[];
  neverBuy: string[]; // ingredient ids from never-buy item rules
  pantry?: PantryItem[]; // all pantry items; expired ones are ignored
  ratings?: RatingSignals; // favourites, avoid and never from meal ratings
  feedback?: FeedbackSignals; // ingredients skipped often, and swaps the household makes
  estimates?: Offer[]; // site and receipt prices, used where no flyer prices a store
  guests?: Record<string, { allergies: string[] }>; // guests who joined swapped meals, with their allergies
  today?: string; // YYYY-MM-DD on the Toronto calendar; defaults to today
  maxAttempts?: number;
  onProgress?: (p: PlanProgress) => void;
  now?: () => number; // clock for the timings; defaults to Date.now
}

/** Everything a week is priced and checked against. A new plan and a swap of part of a plan use the same frame. */
export interface WeekFrame {
  household: Household;
  request: PlanRequest;
  deals: Deal[];
  matched: MatchedItem[];
  stores: string[];
  priceMatchStores: string[];
  neverBuy: string[];
  neverWords: string[];
  recentDinnerNames: string[];
  pantry: PantryItem[]; // usable stock only
  dueSoon: PantryItem[];
  ratings: RatingSignals;
  feedback: FeedbackSignals;
  cells: SlotCell[]; // every cell of the week
  placements: FixedPlacement[];
  fixedCost: FixedCost;
  fixedMeals: MealPlan['fixedMeals'];
  available: AvailableItem[];
  formBlocked: ReadonlySet<string>; // ingredient ids in a form the household does not keep: not planned, not bought
  listOptions: BuildListOptions; // store preference, pins and estimates, for buildList
  guests: Record<string, { allergies: string[] }>; // every guest on the plan, kept with the plan and checked for allergies
  notes: ValidationIssue[]; // warnings about the request itself, such as a craving the household never buys
}

type FrameInput = Omit<RunInput, 'client' | 'maxAttempts' | 'onProgress' | 'now'>;

/** Enabled store names, or every store in the flyer data when none is enabled. */
function storeNames(household: Household, deals: Deal[], matched: MatchedItem[]): string[] {
  const enabled = household.stores.filter((s) => s.enabled).map((s) => s.name);
  if (enabled.length > 0) return enabled;
  return [...new Set([...deals.map((d) => d.store), ...matched.map((m) => m.store)])];
}

/** The week's cells, fixed placements, costs and what the planner may use, for the request as saved. */
export function weekFrame(input: FrameInput): WeekFrame {
  const { household } = input;
  const today = input.today ?? torontoDate();
  const pantry = usableItems(input.pantry ?? [], today);
  const ratings = input.ratings ?? { favourites: [], avoid: [], never: [] };
  // Never-buy names as typed. The planner must not build a meal around one, listed ingredient or not.
  const neverWords = household.itemRules.filter((r) => r.rule === 'never').map((r) => r.name);
  // Forms the household does not keep are taken out of the prices and the planner's choices, so they are neither planned nor bought.
  const formBlocked = blockedFormIds(household.forms);
  const neverSet = new Set(input.neverBuy);
  // A craving the household never buys cannot be planned: it is dropped, with a warning, before anything is built from it.
  const cravingBlocked = (craving: string) => {
    const ids = [...featuredIdsOf(craving)];
    const allBlocked = ids.length > 0 && ids.every((id) => neverSet.has(id) || formBlocked.has(id));
    return allBlocked || neverWords.some((w) => nameHasWord(craving, w));
  };
  const notes: ValidationIssue[] = input.request.cravings.filter(cravingBlocked).map((c) => ({
    check: 'cravings',
    severity: 'warning',
    message: `Craving "${c}" is on your never-buy list, so it is not planned.`,
  }));
  const request: PlanRequest = { ...input.request, cravings: input.request.cravings.filter((c) => !cravingBlocked(c)) };
  const kept = <T extends { ingredientId: string }>(items: T[]) => items.filter((i) => !formBlocked.has(i.ingredientId));
  const deals = kept(input.deals);
  const matched = kept(input.matched);
  const { cells, fixed: placements } = expandWeek(household, request);
  // Typical prices are the last estimate for every ingredient, at the household's top-ranked enabled store.
  const topStore = household.stores.find((s) => s.enabled)?.name;
  const estimates = [...kept(input.estimates ?? []), ...typicalOffers(topStore, typicalPriceFactor(household.postalCode))];
  // Kept staples: free, never listed. A staple the household may not eat (never-buy, an allergen, a form it does not keep) is left out.
  const allergens = new Set(household.people.flatMap((p) => p.allergies));
  const onHand = household.onHand.filter((id) => {
    const ing = INGREDIENT_BY_ID[id];
    return ing !== undefined && !formBlocked.has(id) && !neverSet.has(id) && !ing.allergens.some((a) => allergens.has(a));
  });
  const onHandSet = new Set(onHand);
  const fixedCost = costFixedMeals(placements, household, deals, matched, estimates, onHandSet);
  const names = new Map(household.fixedMeals.map((m) => [m.id, m.name]));
  return {
    household,
    request,
    deals,
    matched,
    formBlocked,
    stores: storeNames(household, input.deals, input.matched),
    priceMatchStores: household.stores.filter((s) => s.enabled && s.priceMatches).map((s) => s.name),
    neverBuy: input.neverBuy,
    neverWords,
    recentDinnerNames: input.recentDinnerNames,
    pantry,
    dueSoon: request.useItUp ? expiringSoon(pantry, today) : [],
    ratings,
    feedback: input.feedback ?? { oftenSkipped: [], preferredSwaps: [] },
    cells,
    placements,
    fixedCost,
    fixedMeals: placements.map((p) => ({
      id: p.id,
      name: names.get(p.fixedMealId) ?? p.fixedMealId,
      day: p.day,
      slot: p.slot,
      eaters: p.eaters,
    })),
    // Never-buy and blocked-form ids are left out of everything the planner may use, pantry stock and leftovers included.
    available: buildAvailable(deals, fixedCost, pantry, {
      onHand,
      regular: regularItems(household, {
        neverBuy: neverSet,
        blocked: formBlocked,
        allergens,
        deals,
        pantry,
        matched,
        estimates,
        onHand,
        fixedLeftovers: fixedCost.leftovers.map((l) => l.ingredientId),
        cravings: request.cravings,
      }),
    }).filter((a) => !formBlocked.has(a.id) && !neverSet.has(a.id)),
    listOptions: { preference: household.storePreference, pins: pinsOf(household.itemRules), estimates, onHand },
    guests: input.guests ?? {},
    notes,
  };
}

/**
 * Regular-priced items for the planner. First, the cheapest forms of each ingredient craving that nothing already offers
 * (CRAVING_FORMS of them, when the craving has that many): a craving is always in reach, and these do not count toward
 * REGULAR_LIMIT. Then the fresh and pantry staples of the household's cuisines, up to the limit, skipping anything already
 * on offer (a deal, pantry stock, a flyer price, a kept staple), never-buy and blocked-form ids and allergens. Each is
 * priced from the first estimate it has (site, receipt, then typical), so it always has a pack size.
 */
function regularItems(
  household: Household,
  f: {
    neverBuy: ReadonlySet<string>;
    blocked: ReadonlySet<string>;
    allergens: ReadonlySet<string>;
    deals: Deal[];
    pantry: PantryItem[];
    matched: MatchedItem[];
    estimates: Offer[];
    onHand: string[];
    fixedLeftovers: string[];
    cravings: string[];
  },
): { id: string; packQty: number; packPrice: number; basis: EstimateBasis }[] {
  const usable = (id: string) => {
    const ing = INGREDIENT_BY_ID[id];
    return ing !== undefined && !f.neverBuy.has(id) && !f.blocked.has(id) && !ing.allergens.some((a) => f.allergens.has(a));
  };
  const priced = (id: string): { id: string; packQty: number; packPrice: number; basis: EstimateBasis } | undefined => {
    for (const basis of ESTIMATE_PRIORITY) {
      const offer = f.estimates.find((e) => e.ingredientId === id && e.estimate?.basis === basis);
      if (offer) return { id, packQty: offer.packQty, packPrice: offer.packPrice, basis };
    }
    return undefined;
  };
  const out: { id: string; packQty: number; packPrice: number; basis: EstimateBasis }[] = [];
  const taken = new Set<string>();

  const offered = new Set<string>([
    ...f.deals.map((d) => d.ingredientId),
    ...f.pantry.map((p) => p.ingredientId),
    ...f.onHand,
    ...f.fixedLeftovers,
  ]);
  for (const craving of f.cravings) {
    const forms = [...featuredIdsOf(craving)].filter(usable);
    const have = forms.filter((id) => offered.has(id)).length;
    const cheapest = forms
      .filter((id) => !offered.has(id) && !taken.has(id))
      .map(priced)
      .filter((o): o is NonNullable<typeof o> => o !== undefined)
      .sort((a, b) => a.packPrice / a.packQty - b.packPrice / b.packQty);
    for (const o of cheapest.slice(0, Math.max(0, CRAVING_FORMS - have))) {
      out.push(o);
      taken.add(o.id);
    }
  }

  const exclude = new Set<string>([
    ...f.deals.map((d) => d.ingredientId),
    ...f.pantry.map((p) => p.ingredientId),
    ...f.matched.map((m) => m.ingredientId),
    ...f.onHand,
  ]);
  for (const id of regularCandidates(household.cuisines, exclude, REGULAR_LIMIT)) {
    if (taken.has(id) || !usable(id)) continue;
    const o = priced(id);
    if (o) out.push(o);
  }
  return out;
}

/** Prices and checks one set of planned meals for the week. Shape issues from toPlannedMeals come in as well. */
export function evaluateWeek(frame: WeekFrame, mealsIn: PlannedMeal[], shapeIssues: ValidationIssue[], notes: string): MealPlan {
  let meals = mealsIn;
  const { household, request, deals, matched, fixedCost, stores, priceMatchStores, pantry } = frame;
  // Cook-once meals carry their safety steps (freezing, thawing), added once; a week without batches is unchanged.
  meals = withBatchSafety(meals, frame.cells, household.batchMeals);
  const list = buildList(meals, fixedCost, deals, matched, stores, household.maxStores, priceMatchStores, pantry, frame.listOptions);
  const totalCost = round2(list.reduce((sum, i) => sum + i.total, 0));
  const plan: MealPlan = {
    weekOf: request.weekOf,
    request,
    meals,
    fixedMeals: frame.fixedMeals,
    list,
    stores: [...new Set(list.filter((i) => i.store !== 'Unpriced').map((i) => i.store))],
    totalCost,
    fixedCost: fixedCost.cost,
    issues: [],
    attempts: 0,
    generatedAt: new Date().toISOString(),
    notes,
    listVersion: LIST_VERSION,
    ...(Object.keys(frame.guests).length > 0 ? { guests: frame.guests } : {}),
  };
  plan.issues = [
    ...frame.notes,
    ...fixedCost.issues,
    ...shapeIssues,
    ...validate(plan, validationContext(frame)),
  ];
  return plan;
}

/**
 * What a week is checked against. Repair attribution reads the same context as validate. `cravingDinners` is the new
 * plan's assignment of ingredient cravings to dinners, when there is one.
 */
export function validationContext(frame: WeekFrame, cravingDinners?: Partial<Record<Day, string>>): ValidateContext {
  return {
    ...(cravingDinners ? { cravingDinners } : {}),
    household: frame.household,
    cells: frame.cells,
    fixed: frame.fixedCost,
    available: new Set(frame.available.map((a) => a.id)),
    neverBuy: new Set(frame.neverBuy),
    neverWords: frame.neverWords,
    recentDinnerNames: frame.recentDinnerNames,
    useFirst: frame.dueSoon.map((i) => ({ ingredientId: i.ingredientId, expiresOn: i.expiresOn })),
    neverMeals: frame.ratings.never,
    formBlocked: frame.formBlocked,
    avoidDishes: frame.household.avoidDishes,
    onDeal: new Set(frame.available.filter((a) => a.source === 'deal').map((a) => a.id)),
  };
}

/** One attempt: the plan it priced and checked, and the prep list that came with it. */
export interface Attempt {
  plan: MealPlan;
  prep?: PrepPlan;
}

const errorCount = (issues: ValidationIssue[]) => issues.filter((i) => i.severity === 'error').length;

/** What the planner is doing, for the status line while a week is being planned. */
export type PlanProgress =
  | { stage: 'writing'; attempt: number }
  | { stage: 'checking'; attempt: number }
  | { stage: 'fixing'; attempt: number; meals: number; reason: string }
  | { stage: 'saving' };

/** Plan order: by day, then by slot. */
export const weekOrder = (a: PlannedMeal, b: PlannedMeal) =>
  DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot);

/**
 * The model's new meals, with ids that do not collide with the kept meals or each other. A link is kept only when it
 * points at another new meal: a new meal never shares leftovers with a kept one.
 */
export function renameFresh(fresh: PlannedMeal[], keptIds: ReadonlySet<string>): PlannedMeal[] {
  const taken = new Set(keptIds);
  const assigned = fresh.map((m) => {
    let id = m.id;
    for (let n = 2; taken.has(id); n++) id = `${m.id}-${n}`;
    taken.add(id);
    return id;
  });
  const byRaw = new Map<string, string>();
  fresh.forEach((m, i) => {
    if (!byRaw.has(m.id)) byRaw.set(m.id, assigned[i]!);
  });
  return fresh.map((m, i) => {
    const { usesLeftoversFrom, makesLeftoversFor: _makes, ...rest } = m;
    const id = assigned[i]!;
    const uses = usesLeftoversFrom !== undefined ? byRaw.get(usesLeftoversFrom) : undefined;
    const makes = leftoverLink(leftoversFor(m).map((raw) => byRaw.get(raw)).filter((x): x is string => x !== undefined && x !== id));
    return {
      ...rest,
      id,
      ...(uses && uses !== id ? { usesLeftoversFrom: uses } : {}),
      ...(makes ? { makesLeftoversFor: makes } : {}),
    };
  });
}

/** A meal that stays in the week while others are written. The planner must not change it. */
export function keptPayload(m: PlannedMeal): KeptMealPayload {
  return {
    id: m.id,
    day: m.day,
    slot: m.slot,
    name: m.name,
    ingredients: m.ingredients.map((i) => ({ id: i.ingredientId, qty: i.qty, unit: i.unit })),
    ...(m.usesLeftoversFrom ? { usesLeftoversFrom: m.usesLeftoversFrom } : {}),
    ...(leftoversFor(m).length > 0 ? { makesLeftoversFor: m.makesLeftoversFor } : {}),
  };
}

/** What the kept meals cost on their own, for the budget left for the cells being written. Fixed meals are not counted. */
export function keptCostOf(frame: WeekFrame, kept: PlannedMeal[]): number {
  if (kept.length === 0) return 0;
  const list = buildList(
    kept,
    { ...frame.fixedCost, needs: [] },
    frame.deals,
    frame.matched,
    frame.stores,
    frame.household.maxStores,
    frame.priceMatchStores,
    frame.pantry,
    frame.listOptions,
  );
  return round2(list.reduce((sum, i) => sum + i.total, 0));
}

/**
 * Where a week's attempts start: the cells the model writes first, the meals kept as they are, and what they cost.
 * A new plan starts with every cell and nothing kept. A swap starts with the freed cells and the meals that stay.
 */
export interface WeekStart {
  cells: SlotCell[];
  kept: PlannedMeal[];
  replacing: string[]; // names being replaced: the model must not reuse them
  keptCost: number;
  swap: boolean; // true for a swap, so the payload carries keptMeals even when none are kept
  note?: string; // the household's note for a swap
  notes?: string; // the notes to keep when nothing is written
  cravingDinners?: Partial<Record<Day, string>>; // a new plan's ingredient cravings by dinner day; none for a swap
}

export interface WeekJob {
  frame: WeekFrame;
  start: WeekStart;
  client: PlannerClient;
  maxAttempts: number;
  prepDay: Day | null;
  onProgress?: (p: PlanProgress) => void;
  now: () => number;
}

export interface WeekResult {
  best: Attempt;
  attempts: number;
  timings: PlanTimings;
  latestPrep?: PrepPlan; // the most recent attempt's prep that had steps: kept when the best attempt has none
}

/** One attempt to write: the cells to fill, the meals kept, and what the last check said. */
interface Step {
  mode: 'full' | 'repair';
  cells: SlotCell[];
  kept: PlannedMeal[];
  replacing: string[];
  keptCost: number;
  swap: boolean;
  note?: string;
  notes: string;
  feedback: ValidationIssue[] | null;
  cravingDinners?: Partial<Record<Day, string>>; // the assignments for the dinners this step writes
}

/** The craving assignments for the dinners among `cells`, or undefined when none of them has one. */
function cravingDinnersFor(assigned: Partial<Record<Day, string>> | undefined, cells: SlotCell[]): Partial<Record<Day, string>> | undefined {
  if (!assigned) return undefined;
  const out: Partial<Record<Day, string>> = {};
  for (const c of cells) {
    const craving = assigned[c.day];
    if (c.slot === 'dinner' && craving) out[c.day] = craving;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** A prep list with at least one step, or undefined. A list with no steps is no prep: it reads "Nothing to prep ahead". */
export function usablePrep(prep: PrepPlan | undefined): PrepPlan | undefined {
  return prep && prep.steps.length > 0 ? prep : undefined;
}

/**
 * A prep list cut down to the meals a plan has: steps that serve only meals that are gone are dropped, and the steps keep
 * their order and get fresh ids. Undefined when no step is left.
 */
export function prepForMeals(prep: PrepPlan | undefined, meals: PlannedMeal[]): PrepPlan | undefined {
  const usable = usablePrep(prep);
  if (!usable) return undefined;
  const ids = new Set(meals.map((m) => m.id));
  const steps = usable.steps
    .filter((s) => s.forMeals.length === 0 || s.forMeals.some((id) => ids.has(id)))
    .map((s, i) => ({ ...s, id: `prep-${i + 1}`, forMeals: s.forMeals.filter((id) => ids.has(id)) }));
  if (steps.length === 0) return undefined;
  return { ...usable, steps, totalMinutes: steps.reduce((sum, s) => sum + s.minutes, 0) };
}

/** The prep call is needed when the plan has no prep step that serves one of its meals, and it has a meal to cook. */
function needsPrepCall(prep: PrepPlan | undefined, meals: PlannedMeal[]): boolean {
  const covers = prep?.steps.some((s) => s.forMeals.length > 0) ?? false;
  return !covers && meals.some((m) => m.ingredients.length > 0);
}

function payloadFor(frame: WeekFrame, step: Step): PlannerPayload {
  return buildPayload({
    household: frame.household,
    request: frame.request,
    cells: step.cells,
    batchMeals: stepBatches(frame, step.cells),
    fixed: frame.placements,
    fixedCost: frame.fixedCost,
    available: frame.available,
    neverBuyWords: frame.neverWords,
    recentDinnerNames: frame.recentDinnerNames,
    pantryUseFirst: frame.dueSoon.map((i) => i.ingredientId),
    favourites: frame.ratings.favourites,
    avoid: [...frame.ratings.avoid, ...frame.ratings.never],
    issues: step.feedback ?? undefined,
    feedback: frame.feedback,
    guests: frame.guests,
    cravingDinners: step.cravingDinners,
    ...(swapStyle(step)
      ? {
          keptMeals: step.kept.map(keptPayload),
          keptCost: step.keptCost,
          replacing: step.replacing,
          ...(step.note ? { swapNote: step.note } : {}),
        }
      : {}),
  });
}

/** Repairs and swaps keep meals, so they use the swap prompt. A new plan's first attempt does not. */
const swapStyle = (step: Step) => step.swap || step.mode === 'repair';

/**
 * The system prompt for a step: the variant for this week's prep day and leftover chains (cached), and the swap block
 * for a swap or repair (sent after it, uncached). A new plan with nothing to chain drops the leftover sentence.
 */
function systemFor(step: Step, prepDay: Day | null, household: Household, batches: BatchPlan[]): SystemText {
  const prep = prepDay !== null;
  const swap = swapStyle(step);
  const leftovers = !swap && leftoverChainsOf(step.cells, batchedSlots(batches)) > 0;
  const region = regionOf(household.postalCode) ?? undefined;
  const detailed = household.recipeDetail === 'detailed';
  const batch = batches.length > 0;
  return { cached: plannerSystem({ prep, leftovers, region, detailed, batch }), ...(swap ? { uncached: swapPrompt(prep) } : {}) };
}

/** One model call for a step, checked against the whole week. A step with nothing to write is checked without a call. */
async function attemptStep(job: WeekJob, step: Step): Promise<Attempt> {
  const { frame } = job;
  if (step.cells.length === 0) return { plan: evaluateWeek(frame, step.kept, [], step.notes) };

  const payload = payloadFor(frame, step);
  const raw = await job.client.submitPlan(systemFor(step, job.prepDay, frame.household, stepBatches(frame, step.cells)), payload);
  const { meals: everyNew, issues: shapeIssues } = toPlannedMeals(
    raw.meals,
    frame.cells,
    frame.household.recipeDetail === 'detailed' ? DETAILED_STEP_LIMIT : undefined,
  );

  let merged: PlannedMeal[] = everyNew;
  const strays: ValidationIssue[] = [];
  if (swapStyle(step)) {
    const refillKeys = new Set(step.cells.map(cellKey));
    const fresh = everyNew.filter((m) => refillKeys.has(cellKey(m)));
    for (const m of everyNew) {
      if (refillKeys.has(cellKey(m))) continue;
      strays.push({
        check: 'slot-coverage',
        severity: 'error',
        message: `"${m.name}" is for ${DAY_LONG[m.day]} ${m.slot}, which is not being swapped. Plan only the slots listed.`,
      });
    }
    const keptIds = new Set(step.kept.map((m) => m.id));
    merged = [...step.kept, ...renameFresh(fresh, keptIds)].sort(weekOrder);
  }
  return {
    plan: evaluateWeek(frame, merged, [...shapeIssues, ...strays], raw.notes),
    prep: job.prepDay ? prepFrom(raw, merged, job.prepDay) : undefined,
  };
}

const cellKey = (c: { day: string; slot: string }) => `${c.day}-${c.slot}`;

/** The cook-once batches a step writes: those whose cooking day is one of the step's cells. Their days come from the whole week. */
export function stepBatches(frame: WeekFrame, cells: SlotCell[]): BatchPlan[] {
  const written = new Set(cells.map(cellKey));
  return batchPlans(frame.cells, frame.household.batchMeals).filter((b) => written.has(`${b.firstDay}-${b.slot}`));
}

/**
 * The next step after a checked attempt. When every error names meals (or an empty cell), only those meals and the
 * cells they leave are written again, and the rest is kept. Otherwise the whole job is asked again with the errors.
 */
function nextStep(job: WeekJob, tried: Attempt): { step: Step; repaired: Repair | null } {
  const { start } = job;
  const errors = tried.plan.issues.filter((i) => i.severity === 'error');
  const rep = repairFor(tried.plan, validationContext(job.frame, start.cravingDinners), tried.plan.issues);
  if (rep) {
    const replaced = new Set(rep.replaceIds);
    const kept = tried.plan.meals.filter((m) => !replaced.has(m.id));
    const replacing = [...new Set(tried.plan.meals.filter((m) => replaced.has(m.id)).map((m) => m.name))];
    return {
      repaired: rep,
      step: {
        mode: 'repair',
        cells: rep.refill,
        kept,
        replacing,
        keptCost: keptCostOf(job.frame, kept),
        swap: start.swap,
        note: start.note,
        notes: tried.plan.notes,
        feedback: errors,
        cravingDinners: cravingDinnersFor(start.cravingDinners, rep.refill),
      },
    };
  }
  return {
    repaired: null,
    step: {
      mode: 'full',
      cells: start.cells,
      kept: start.kept,
      replacing: start.replacing,
      keptCost: start.keptCost,
      swap: start.swap,
      note: start.note,
      notes: start.notes ?? '',
      feedback: tried.plan.issues,
      cravingDinners: cravingDinnersFor(start.cravingDinners, start.cells),
    },
  };
}

/**
 * Asks for the week until it has no errors or the attempts run out. The first attempt writes the job's cells. After
 * that, errors that name meals are repaired by writing only those meals again; other errors ask for the whole job
 * again, with the issues as feedback. The attempt with the fewest errors, then the lowest cost, is kept, with its
 * own prep. Each attempt is timed and reported through onProgress.
 */
export async function runWeek(job: WeekJob): Promise<WeekResult> {
  const started = job.now();
  const records: AttemptTiming[] = [];
  let best: Attempt | null = null;
  let latestPrep: PrepPlan | undefined;
  let attempts = 0;
  let step: Step = {
    mode: 'full',
    cells: job.start.cells,
    kept: job.start.kept,
    replacing: job.start.replacing,
    keptCost: job.start.keptCost,
    swap: job.start.swap,
    note: job.start.note,
    notes: job.start.notes ?? '',
    feedback: null,
    cravingDinners: cravingDinnersFor(job.start.cravingDinners, job.start.cells),
  };

  for (;;) {
    attempts++;
    const t0 = job.now();
    if (step.mode === 'full' && step.cells.length > 0) job.onProgress?.({ stage: 'writing', attempt: attempts });
    const tried = await attemptStep(job, step);
    if (usablePrep(tried.prep)) latestPrep = tried.prep;
    if (step.cells.length > 0) job.onProgress?.({ stage: 'checking', attempt: attempts });
    const errors = errorCount(tried.plan.issues);
    records.push({ ms: job.now() - t0, mode: step.mode, replaced: step.cells.length, errors });
    if (
      best === null ||
      errors < errorCount(best.plan.issues) ||
      (errors === errorCount(best.plan.issues) && tried.plan.totalCost < best.plan.totalCost)
    ) {
      best = tried;
    }
    if (errors === 0 || attempts >= job.maxAttempts) break;
    // Out of time: the best attempt so far is kept, with its issues, rather than starting another call.
    if (job.now() - started > ATTEMPT_TIME_LIMIT_MS) break;

    const next = nextStep(job, tried);
    if (next.repaired) {
      job.onProgress?.({
        stage: 'fixing',
        attempt: attempts + 1,
        meals: next.repaired.replaceIds.length,
        reason: next.repaired.reason,
      });
    }
    step = next.step;
  }
  return { best: best!, attempts, timings: { totalMs: job.now() - started, attempts: records }, latestPrep };
}

/**
 * Puts the kept attempt's prep on its plan, with the timing warnings for it. Without prep, the plan gets the
 * "tap Regenerate prep" warning. A household with no prep day gets no prep at all.
 */
export function attachWeekPrep(plan: MealPlan, prep: PrepPlan | undefined, prepDay: Day | null): MealPlan {
  const usable = usablePrep(prep);
  // A meal whose steps say "prepped" needs a prep step for it, with or without a prep day.
  const refs = prepRefIssues(plan.meals, usable);
  const withRefs = refs.length > 0 ? { ...plan, issues: [...plan.issues, ...refs] } : plan;
  if (!prepDay) return withRefs;
  // Timing breaches are warnings on the prep, never errors: they do not trigger a retry.
  if (usable) return { ...withRefs, prep: usable, issues: [...withRefs.issues, ...prepTimingIssues(usable, plan.meals)] };
  return { ...withRefs, issues: [...withRefs.issues, PREP_MISSING] };
}

/** A fresh prep list for the final meals from the prep call. Undefined when the call fails or its list has no steps. */
async function freshPrep(plan: MealPlan, prepDay: Day, client: PrepClient, storage: Household['storage']): Promise<PrepPlan | undefined> {
  try {
    return prepForMeals(await generatePrep(plan, prepDay, client, storage), plan.meals);
  } catch {
    return undefined;
  }
}

/**
 * Plan one week. Expand the grid, cost the fixed meals, ask the model for meals (and, when the
 * household has a prep day, the prep list in the same call), then price and check the result. Errors
 * that name meals are repaired by writing only those meals again; other errors ask for the whole week
 * again with the issues as feedback. The attempt with the fewest errors, then the lowest cost, is kept,
 * with its own prep. Prep never counts as an error and never triggers a retry: missing or invalid prep
 * is a warning. With no plannable cells the model is not called.
 */
export async function runPlanner(input: RunInput): Promise<MealPlan> {
  const { household, client } = input;
  const now = input.now ?? Date.now;
  const started = now();
  const maxAttempts = Math.max(1, input.maxAttempts ?? 3);
  const frame = weekFrame(input);
  const { cells } = frame;

  if (cells.length === 0) return { ...evaluateWeek(frame, [], [], ''), timings: { totalMs: 0, attempts: [] } };

  const cravingDinners = assignCravingDinners(frame.request.cravings, cells, household.batchMeals);
  const { best, attempts, timings, latestPrep } = await runWeek({
    frame,
    start: { cells, kept: [], replacing: [], keptCost: 0, swap: false, notes: '', cravingDinners },
    client,
    maxAttempts,
    prepDay: household.prepDay,
    onProgress: input.onProgress,
    now,
  });
  const plan: MealPlan = { ...best.plan, attempts, timings };
  const prepDay = household.prepDay;
  if (!prepDay) return attachWeekPrep(plan, undefined, null);

  // The best attempt's own prep, else the most recent prep with steps. Either is cut down to the final meals.
  let prep = prepForMeals(best.prep, plan.meals) ?? prepForMeals(latestPrep, plan.meals);
  // The prep covers none of the final meals (or is missing): one prep call for them, unless the time limit has run out.
  if (input.prepClient && needsPrepCall(prep, plan.meals) && now() - started <= ATTEMPT_TIME_LIMIT_MS) {
    prep = (await freshPrep(plan, prepDay, input.prepClient, household.storage)) ?? prep;
  }
  return attachWeekPrep(plan, prep, prepDay);
}
