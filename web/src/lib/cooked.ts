// Whether a meal on the Week screen was cooked as planned: a past meal with no mark. A leftover is not cooked, and a
// meal still to come is not either. Fixed meals count, as they do in the stats.
import { isMealUpcoming, type Day } from '@provisions/shared';
import type { ViewMeal } from './planView';

export function cookedAsPlanned(weekOf: string, day: Day, meal: ViewMeal, now: Date): boolean {
  if (meal.status || meal.leftover) return false;
  return !isMealUpcoming(weekOf, day, meal.slot, now);
}
