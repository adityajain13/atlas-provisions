// Cook once: the household's batch meals as the Household and Setup screens edit them, and as the summary reads them.
// Pure: no DOM, no requests. The list is kept in slot order, one entry per slot, and never holds fewer than two days.
import { DAYS, SLOTS, type BatchMeal, type Day, type Household, type Slot } from '@provisions/shared';

/** The days a new cook-once slot starts on: the weekdays. */
export const DEFAULT_BATCH_DAYS: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

/** The days a slot is cooked once for, in week order, or null when the slot is not cooked once. */
export function batchDaysOf(h: Pick<Household, 'batchMeals'>, slot: Slot): Day[] | null {
  const entry = h.batchMeals.find((b) => b.slot === slot);
  return entry ? DAYS.filter((d) => entry.days.includes(d)) : null;
}

/** The household with a slot set to cook once on `days`, or not at all when `days` is null. Slots keep their order. */
export function withBatchDays<H extends Pick<Household, 'batchMeals'>>(h: H, slot: Slot, days: Day[] | null): H {
  const others = h.batchMeals.filter((b) => b.slot !== slot);
  const next: BatchMeal[] = days === null ? others : [...others, { slot, days: DAYS.filter((d) => days.includes(d)) }];
  return { ...h, batchMeals: SLOTS.flatMap((s) => next.filter((b) => b.slot === s)) };
}

/** A cook-once slot needs two days or more: the last day cannot be taken off. */
export function canTakeOffDay(days: Day[]): boolean {
  return days.length > 2;
}

const PLURAL: Record<Slot, string> = { breakfast: 'breakfasts', lunch: 'lunches', dinner: 'dinners' };

/** "weekday lunches cooked once", or "3 dinners cooked once" for any other days. One per cook-once slot, in slot order. */
export function cookOnceSummaryParts(h: Pick<Household, 'batchMeals'>): string[] {
  return SLOTS.flatMap((slot) => {
    const days = batchDaysOf(h, slot);
    if (!days) return [];
    const plural = PLURAL[slot];
    const weekdays = days.length === DEFAULT_BATCH_DAYS.length && DEFAULT_BATCH_DAYS.every((d) => days.includes(d));
    return [weekdays ? `weekday ${plural} cooked once` : `${days.length} ${plural} cooked once`];
  });
}
