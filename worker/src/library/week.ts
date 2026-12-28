// Plans a whole week from the recipe library: the optimizer's meals, then the batch prep from their recipes. No model.
import type { MealPlan, Recipe } from '@provisions/shared';
import type { WeekFrame } from '../planner/run';
import { planFromLibrary } from './optimize';
import { recipesById, withLibraryPrep } from './prep';

/** A week planned from `recipes` and checked like a Claude plan, with its prep for the household's prep day (if any). */
export function planLibraryWeek(frame: WeekFrame, recipes: readonly Recipe[]): MealPlan {
  const { plan } = planFromLibrary(frame, [...recipes]);
  return withLibraryPrep(plan, frame.household.prepDay, frame.household.storage, recipesById(recipes));
}
