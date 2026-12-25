// Rebuilding a saved week's shopping list from its meals. The meals, the request and the notes are kept as they are.
// The list, the stores, the costs and the checks are priced again with the same frame and evaluation a swap uses, so a
// rebuilt plan reads the same as one a swap would have left.
import {
  LIST_VERSION,
  type Deal,
  type FeedbackSignals,
  type Household,
  type MatchedItem,
  type MealPlan,
  type Offer,
  type PantryItem,
  type RatingSignals,
  type ValidationIssue,
} from '@provisions/shared';
import { evaluateWeek, weekFrame } from './run';

/** What a saved week is priced and checked against now: the same loads a swap makes, for the week's Sunday. */
export interface RelistContext {
  household: Household;
  deals: Deal[];
  matched: MatchedItem[];
  estimates: Offer[];
  neverBuy: string[];
  recentDinnerNames: string[];
  pantry: PantryItem[];
  ratings: RatingSignals;
  feedback: FeedbackSignals;
  today: string; // YYYY-MM-DD on the Toronto calendar
}

// Checks a rebuild does not re-derive: the prep list and its timing, and the note that prices are estimates. These are
// kept from the saved plan as they were.
const KEPT_CHECKS: ReadonlySet<ValidationIssue['check']> = new Set(['prep', 'prep-timing', 'prep-ref', 'prices']);

// Checks a rebuild leaves out of the fresh run: "not in the available list" judges the planner's ingredient picks against
// that run's available list, which a rebuild never had, so every regular-priced ingredient would be flagged. The saved
// plan's own copies of these (from when it was planned) are kept as they were.
const SKIPPED_FRESH: ReadonlySet<ValidationIssue['check']> = new Set(['unknown-ingredient']);

/** The issues without repeats, first occurrence kept. */
function uniqueIssues(issues: ValidationIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  return issues.filter((i) => {
    const key = JSON.stringify(i);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The saved plan with its list rebuilt from its meals: the list, the stores, the totals and the fixed-meal costs are
 * priced again, and the checks are run again. Meals, request, notes, prep, guests and the price source are kept.
 * Item ids are the ingredient ids (or the typed name for a custom item), so ticks for items still on the list still apply.
 */
export function rebuildList(plan: MealPlan, ctx: RelistContext): MealPlan {
  const frame = weekFrame({
    household: ctx.household,
    request: plan.request,
    deals: ctx.deals,
    matched: ctx.matched,
    neverBuy: ctx.neverBuy,
    recentDinnerNames: ctx.recentDinnerNames,
    pantry: ctx.pantry,
    ratings: ctx.ratings,
    feedback: ctx.feedback,
    estimates: ctx.estimates,
    today: ctx.today,
    guests: plan.guests ?? {},
  });
  const fresh = evaluateWeek(frame, plan.meals, [], plan.notes);
  const kept = plan.issues.filter((i) => KEPT_CHECKS.has(i.check) || SKIPPED_FRESH.has(i.check));
  const freshIssues = fresh.issues.filter((i) => !SKIPPED_FRESH.has(i.check));
  return {
    ...plan,
    list: fresh.list,
    stores: fresh.stores,
    totalCost: fresh.totalCost,
    fixedCost: fresh.fixedCost,
    fixedMeals: fresh.fixedMeals,
    issues: uniqueIssues([...freshIssues, ...kept]),
    listVersion: LIST_VERSION,
  };
}
