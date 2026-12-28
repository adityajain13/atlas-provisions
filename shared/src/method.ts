// Which planner makes a week: the recipe library (no model, no Claude credits) or Claude (writes new meals each time and
// uses Claude credits). A household stores its choice as optional; a household stored without one plans from the library.
import { z } from 'zod';

export const PLANNER_METHODS = ['library', 'claude'] as const;
export type PlannerMethod = (typeof PLANNER_METHODS)[number];
export const PlannerMethodSchema = z.enum(PLANNER_METHODS);

/** The planner a request uses: the one it names, else the household's setting, else the recipe library. */
export function plannerOf(household: { planner?: PlannerMethod }, override?: PlannerMethod): PlannerMethod {
  return override ?? household.planner ?? 'library';
}
