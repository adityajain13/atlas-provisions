// The day view the home-screen widget reads: today's meals, the shopping list's ticks, the prep for the household's
// prep day and the week's budget. Pure: the Worker loads the plan, the household, the ticks and the marks, and this
// builds the JSON from them.
import { DAYS, SLOTS, type Day, type Slot } from './calendar';
import { addDaysIso, type MealPlan } from './plan';
import { placementId } from './grid';
import type { MealStatus } from './mealStatus';
import type { Checks } from './checks';
import type { Household } from './index';

const SHORT_DAY: Record<Day, string> = { sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat' };

/** "Both", the one person's name, "Guest", or "3 people": who eats a meal, as the Week screen words it. */
export function eatersLabel(eaters: string[], people: Map<string, string>): string {
  if (eaters.length === 0) return '';
  if (eaters.length === 1) return people.get(eaters[0]!) ?? 'Guest';
  const allHousehold = eaters.every((id) => people.has(id));
  if (eaters.length === 2 && allHousehold) return 'Both';
  return `${eaters.length} people`;
}

/** The Sunday on or before a YYYY-MM-DD date: the plan week it belongs to. */
export function sundayOnOrBefore(date: string): string {
  return addDaysIso(date, -new Date(`${date}T00:00:00Z`).getUTCDay());
}

/** The day of the week (sun to sat) of a YYYY-MM-DD date. */
export function dayOfIso(date: string): Day {
  return DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
}

/**
 * The prep day the widget shows: today when it is the household's prep day, else the next one after today. Null when
 * the household has no prep day.
 */
export function widgetPrepDate(date: string, prepDay: Day | null): { isPrepDay: boolean; date: string } | null {
  if (!prepDay) return null;
  const today = dayOfIso(date);
  if (today === prepDay) return { isPrepDay: true, date };
  const ahead = (DAYS.indexOf(prepDay) - DAYS.indexOf(today) + 7) % 7;
  return { isPrepDay: false, date: addDaysIso(date, ahead) };
}

/** "planned" when a meal has no mark. A skip keeps its reason ("ate-out", "not-eating") when it has one. */
export type WidgetMealStatus = 'planned' | 'skipped' | 'ate-out' | 'not-eating' | 'replaced';

export interface WidgetMeal {
  id: string;
  slot: Slot;
  name: string;
  who: string;
  leftoverFrom: string | null; // "Mon dinner" when this meal reuses that meal's leftovers
  fixed: boolean;
  status: WidgetMealStatus;
  note: string | null; // the name of the meal made instead, when there is one
}

export interface WidgetStore {
  name: string;
  left: number;
  total: number;
  cents: number;
}

export interface WidgetList {
  itemsLeft: number;
  itemsTotal: number;
  totalCents: number;
  stores: WidgetStore[];
}

export interface WidgetPrep {
  isPrepDay: boolean;
  day: Day;
  date: string;
  minutes: number;
  steps: { text: string; minutes: number; done: boolean }[];
}

export interface WidgetBudget {
  spentCents: number;
  budgetCents: number;
  over: boolean;
}

export interface WidgetView {
  date: string;
  weekOf: string;
  hasPlan: boolean;
  meals: WidgetMeal[];
  list: WidgetList | null;
  prep: WidgetPrep | null;
  budget: WidgetBudget;
}

export interface WidgetInput {
  date: string;
  household: Household;
  plan: MealPlan | null; // the week's saved plan, its list already rebuilt if it was out of date
  checks: Checks; // the week's ticks
  statuses: Record<string, MealStatus>; // the week's marks, by meal id
  prepPlan: MealPlan | null; // the plan of the week the prep day falls in: the same as plan, or another week's
}

const cents = (dollars: number) => Math.round(dollars * 100);
const SLOT_RANK: Record<Slot, number> = Object.fromEntries(SLOTS.map((s, i) => [s, i])) as Record<Slot, number>;

function statusOf(mark: MealStatus | undefined): WidgetMealStatus {
  if (!mark) return 'planned';
  if (mark.status === 'replaced') return 'replaced';
  return mark.reason ?? 'skipped';
}

function leftoverFrom(plan: MealPlan, meal: MealPlan['meals'][number]): string | null {
  if (!meal.usesLeftoversFrom) return null;
  const from = plan.meals.find((m) => m.id === meal.usesLeftoversFrom);
  return from ? `${SHORT_DAY[from.day]} ${from.slot}` : null;
}

function mealsOn(input: WidgetInput, day: Day): WidgetMeal[] {
  const { plan, statuses, household } = input;
  const people = new Map(household.people.map((p) => [p.id, p.name]));
  const meals: WidgetMeal[] = [];
  if (plan) {
    for (const m of plan.meals) {
      if (m.day !== day) continue;
      const mark = statuses[m.id];
      meals.push({
        id: m.id,
        slot: m.slot,
        name: m.name,
        who: eatersLabel(m.eaters, people),
        leftoverFrom: leftoverFrom(plan, m),
        fixed: false,
        status: statusOf(mark),
        note: mark?.madeName ?? null,
      });
    }
    for (const f of plan.fixedMeals) {
      if (f.day !== day) continue;
      meals.push({ id: f.id, slot: f.slot, name: f.name, who: eatersLabel(f.eaters, people), leftoverFrom: null, fixed: true, status: 'planned', note: null });
    }
  } else {
    // No plan: the household's fixed meals still show on their days.
    for (const f of household.fixedMeals) {
      if (!f.active || !f.days.includes(day)) continue;
      meals.push({
        id: placementId(f.id, day, f.slot),
        slot: f.slot,
        name: f.name,
        who: eatersLabel(f.personIds, people),
        leftoverFrom: null,
        fixed: true,
        status: 'planned',
        note: null,
      });
    }
  }
  return meals.sort((a, b) => SLOT_RANK[a.slot] - SLOT_RANK[b.slot]);
}

function listOf(plan: MealPlan, checks: Checks): WidgetList {
  const ticked = (ingredientId: string) => checks.list[ingredientId] === true;
  const stores = plan.stores
    .filter((s) => s !== 'Unpriced')
    .map((name) => {
      const items = plan.list.filter((i) => i.store === name);
      return {
        name,
        left: items.filter((i) => !ticked(i.ingredientId)).length,
        total: items.length,
        cents: cents(items.reduce((sum, i) => sum + i.total, 0)),
      };
    });
  return {
    itemsLeft: plan.list.filter((i) => !ticked(i.ingredientId)).length,
    itemsTotal: plan.list.length,
    totalCents: cents(plan.list.reduce((sum, i) => sum + i.total, 0)),
    stores,
  };
}

function prepOf(input: WidgetInput): WidgetPrep | null {
  const next = widgetPrepDate(input.date, input.household.prepDay);
  if (!next) return null;
  const day = input.household.prepDay!;
  // The steps on the prep day. Steps are only listed on the prep day itself; the minutes are shown for the next one too.
  const steps = (input.prepPlan?.prep?.steps ?? []).filter((s) => s.day === day);
  const minutes = steps.reduce((sum, s) => sum + s.minutes, 0);
  return {
    isPrepDay: next.isPrepDay,
    day,
    date: next.date,
    minutes,
    steps: next.isPrepDay ? steps.map((s) => ({ text: s.task, minutes: s.minutes, done: input.checks.prep[s.id] === true })) : [],
  };
}

/** The widget's JSON for one day. `date` must be a real YYYY-MM-DD date. */
export function widgetView(input: WidgetInput): WidgetView {
  const { date, household, plan, checks } = input;
  const spentCents = plan ? cents(plan.totalCost) : 0;
  const budgetCents = cents(plan?.request.budget ?? household.defaultBudget);
  return {
    date,
    weekOf: sundayOnOrBefore(date),
    hasPlan: plan !== null,
    meals: mealsOn(input, dayOfIso(date)),
    list: plan ? listOf(plan, checks) : null,
    prep: prepOf(input),
    budget: { spentCents, budgetCents, over: spentCents > budgetCents },
  };
}
