// The Week screen's stats strip: meals cooked and cuisines this month, and spending against budget over the last few
// planned weeks. Pure, so the Worker's GET /stats and its tests share one set of rules.
import { DAYS, type Day, type Slot } from './calendar';
import type { MealPlan } from './plan';
import { addDaysIso } from './plan';
import { isMealUpcoming, type WeekStatuses } from './mealStatus';
import { CUISINES } from './cuisines';

/** How many planned weeks (before this one) the spending average covers. */
export const STATS_WEEKS = 4;

export interface PlanStats {
  today: string; // YYYY-MM-DD, Toronto
  month: {
    start: string; // the first day of this month
    cooked: number; // meals cooked from the 1st to today: a past meal with no status, not a leftover
    cuisines: { key: string; count: number }[]; // cuisines of those meals, most cooked first, ties in list order
  };
  weeks: { weekOf: string; spent: number; budget: number }[]; // the last planned weeks before this one, newest first
  average: { spent: number; budget: number } | null; // null when no earlier week has a plan
}

type StatsPlan = Pick<MealPlan, 'weekOf' | 'totalCost' | 'request' | 'meals' | 'fixedMeals'>;

const money = (n: number) => Math.round(n * 100) / 100;

/** A leftover meal, as the Week screen reads it: it reuses another meal, or is tagged as leftovers. */
const isLeftover = (m: MealPlan['meals'][number]) => Boolean(m.usesLeftoversFrom) || m.tags.some((t) => /^leftovers?$/i.test(t.trim()));

/**
 * The stats for `today`, from saved plans and their statuses. `current` is this plan week's Sunday. Plans may cover more
 * weeks than the stats use: only the month and the weeks before `current` are read.
 */
export function planStats(
  plans: readonly StatsPlan[],
  statuses: WeekStatuses,
  today: string,
  current: string,
  now: Date,
): PlanStats {
  const monthStart = `${today.slice(0, 8)}01`;
  const cookedCuisines = new Map<string, number>();
  let cooked = 0;

  for (const plan of plans) {
    const mine = statuses[plan.weekOf] ?? {};
    const countMeal = (day: Day, slot: Slot, id: string, cuisine?: string, leftover = false) => {
      const date = addDaysIso(plan.weekOf, DAYS.indexOf(day));
      if (date < monthStart || date > today) return;
      if (isMealUpcoming(plan.weekOf, day, slot, now)) return;
      if (mine[id] || leftover) return;
      cooked += 1;
      if (cuisine) cookedCuisines.set(cuisine, (cookedCuisines.get(cuisine) ?? 0) + 1);
    };
    for (const m of plan.meals) countMeal(m.day, m.slot, m.id, m.cuisine, isLeftover(m));
    for (const f of plan.fixedMeals) countMeal(f.day, f.slot, f.id);
  }

  const listOrder = new Map(CUISINES.map((c, i) => [c.key, i]));
  const cuisines = [...cookedCuisines.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || (listOrder.get(a.key) ?? 0) - (listOrder.get(b.key) ?? 0));

  const weeks = plans
    .filter((p) => p.weekOf < current)
    .sort((a, b) => (a.weekOf < b.weekOf ? 1 : a.weekOf > b.weekOf ? -1 : 0))
    .slice(0, STATS_WEEKS)
    .map((p) => ({ weekOf: p.weekOf, spent: money(p.totalCost), budget: p.request.budget }));

  const average =
    weeks.length === 0
      ? null
      : {
          spent: money(weeks.reduce((sum, w) => sum + w.spent, 0) / weeks.length),
          budget: money(weeks.reduce((sum, w) => sum + w.budget, 0) / weeks.length),
        };

  return { today, month: { start: monthStart, cooked, cuisines }, weeks, average };
}
