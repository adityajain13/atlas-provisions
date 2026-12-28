// Swapping meals in a saved week with the recipe library. The chosen meals and the meals linked to them by leftovers are
// replaced, and the rest of the week is kept as it was. The selection, the frame and the guests are the same as the Claude
// swap's (runSwap). The library fills only the freed cells, and a note cannot steer it, so none is read.
import {
  PrepPlanSchema,
  DAYS,
  prepTimingIssues,
  swapTargets,
  type Day,
  type Deal,
  type FeedbackSignals,
  type Household,
  type MatchedItem,
  type MealPlan,
  type Offer,
  type PantryItem,
  type PrepPlan,
  type PrepStep,
  type Recipe,
  type RatingSignals,
  type Slot,
  type SlotCell,
} from '@provisions/shared';
import { keptPrep, withFixedSkipped } from '../planner/swap';
import { weekFrame, type WeekFrame } from '../planner/run';
import { planFromLibrary } from './optimize';
import { libraryPrep, recipesById } from './prep';

export interface LibrarySwapInput {
  household: Household;
  plan: MealPlan; // the saved plan being changed
  mealIds: string[]; // the meals chosen, or fixed placement ids; linked meals come in too
  guests?: { ids: string[]; allergies: string[] };
  deals: Deal[];
  matched: MatchedItem[];
  neverBuy: string[];
  recentDinnerNames: string[];
  pantry?: PantryItem[];
  ratings?: RatingSignals;
  feedback?: FeedbackSignals;
  estimates?: Offer[];
  today?: string;
  recipes: Recipe[];
}

export interface LibrarySwapOutcome {
  plan: MealPlan; // the whole week after the swap
  swapped: string[]; // ids of the meals replaced, then the fixed placements replaced
  added: string[]; // ids of the new meals in their place
}

/** The meal ids of a cell, as the swap's freed cells are keyed. */
const cellKey = (c: { day: Day; slot: Slot }) => `${c.day}-${c.slot}`;

/** Runs a swap with the recipe library. Pure: the caller loads the week, the deals and the recipes, and saves the result. */
export function runLibrarySwap(input: LibrarySwapInput): LibrarySwapOutcome {
  const { household, plan: saved } = input;
  // Guests on the plan stay on it. The ones joining now are added, with the allergies they came with.
  const joining = input.guests && input.guests.ids.length > 0 ? input.guests : undefined;
  const guests = {
    ...(saved.guests ?? {}),
    ...Object.fromEntries((joining?.ids ?? []).map((id) => [id, { allergies: joining!.allergies }])),
  };
  // A fixed placement's cell becomes a normal cell, as it does for the Claude swap.
  const targets = swapTargets(saved.meals, saved.fixedMeals, input.mealIds);
  const request = withFixedSkipped(saved.request, targets.cells);
  const frame = weekFrame({
    household,
    request,
    deals: input.deals,
    matched: input.matched,
    neverBuy: input.neverBuy,
    recentDinnerNames: input.recentDinnerNames,
    pantry: input.pantry,
    ratings: input.ratings,
    feedback: input.feedback,
    estimates: input.estimates,
    today: input.today,
    guests,
  });

  const replacedIds = new Set(targets.mealIds);
  const replaced = saved.meals.filter((m) => replacedIds.has(m.id));
  const kept = saved.meals.filter((m) => !replacedIds.has(m.id));
  const keptIds = new Set(kept.map((m) => m.id));
  // The freed cells: the cells of the replaced meals, and the cells of the fixed meals taken out. Joining guests take a
  // seat in each, so the meals written for them carry them and their allergies are checked.
  const freedKeys = new Set([...replaced.map(cellKey), ...targets.cells.map(cellKey)]);
  const swapFrame: WeekFrame = joining
    ? { ...frame, cells: frame.cells.map((c) => (freedKeys.has(cellKey(c)) ? { ...c, eaters: [...c.eaters, ...joining.ids] } : c)) }
    : frame;
  const refill: SlotCell[] = swapFrame.cells.filter((c) => freedKeys.has(cellKey(c)));

  const { plan: picked } = planFromLibrary(swapFrame, input.recipes, { kept, fill: refill, replacing: replaced });
  const added = picked.meals.filter((m) => !keptIds.has(m.id)).map((m) => m.id);

  // Prep: the saved steps that serve only kept meals stay, and the new meals get theirs from their recipes.
  const prepDay = household.prepDay;
  const prep = prepDay ? swapPrep(picked, saved, keptIds, prepDay, household, recipesById(input.recipes)) : undefined;
  const plan: MealPlan = {
    ...picked,
    issues: [
      ...picked.issues.filter((i) => i.check !== 'prep' && i.check !== 'prep-timing'),
      ...(prep ? prepTimingIssues(prep, picked.meals) : []),
      ...saved.issues.filter((i) => i.check === 'prices'),
    ],
    generatedAt: new Date().toISOString(),
    ...(prep ? { prep } : {}),
    ...(saved.priceSource ? { priceSource: saved.priceSource } : {}),
  };
  return {
    plan,
    swapped: [...targets.mealIds, ...targets.fixedIds],
    added,
  };
}

/** The prep for the swapped week: the kept steps, then the new meals' steps, in day order. Undefined without a prep day. */
function swapPrep(
  picked: MealPlan,
  saved: MealPlan,
  keptIds: ReadonlySet<string>,
  prepDay: Day,
  household: Household,
  recipes: ReadonlyMap<string, Recipe>,
): PrepPlan {
  const fresh = libraryPrep(
    picked.meals.filter((m) => !keptIds.has(m.id)),
    recipes,
    prepDay,
    household.storage,
  );
  const steps: PrepStep[] = [...(keptPrep(saved.prep, keptIds, prepDay)?.steps ?? []), ...fresh.steps]
    .map((s, i) => ({ s, i }))
    .sort((a, b) => DAYS.indexOf(a.s.day) - DAYS.indexOf(b.s.day) || a.i - b.i)
    .map(({ s }, i) => ({ ...s, id: `prep-${i + 1}` }));
  return PrepPlanSchema.parse({
    day: prepDay,
    steps,
    totalMinutes: steps.reduce((sum, s) => sum + s.minutes, 0),
  });
}
