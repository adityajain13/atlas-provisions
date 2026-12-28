// The planner's words in the app: which planner a week uses, the choice on Household and Setup, and the swap sheet's
// hint. Pure, so the copy is tested without the DOM. Claude credits are named only where Claude is the planner.
import type { PlannerMethod } from '@provisions/shared';

export const PLANNER_OPTIONS: { value: PlannerMethod; label: string; note: string }[] = [
  { value: 'library', label: 'Recipe library', note: "Plans from the app's recipes. Instant, no Claude credits." },
  { value: 'claude', label: 'Claude', note: 'Writes new meals for your week each time. Uses Claude credits.' },
];

/** The planner a link on the Plan screen switches to: the other one. */
export function otherPlanner(method: PlannerMethod): PlannerMethod {
  return method === 'library' ? 'claude' : 'library';
}

/** The line above Generate: the planner this week is planned with. */
export function plannerLine(method: PlannerMethod): string {
  return method === 'library' ? 'Planning from the recipe library' : 'Planning with Claude (uses Claude credits)';
}

/** The link that switches the Plan screen's planner for this request. */
export function switchPlannerLabel(method: PlannerMethod): string {
  return method === 'library' ? 'Use Claude instead (uses Claude credits)' : 'Use the recipe library instead';
}

/** Shown in place of the note field when a swap is planned from the library, with the link that switches it to Claude. */
export const SWAP_NOTES_NEED_CLAUDE = 'Notes need Claude.';
export const SWAP_USE_CLAUDE = 'Use Claude for this swap (uses Claude credits)';

/** The swap sheet's link back to the library, when the swap is planned with Claude. */
export const SWAP_USE_LIBRARY = 'Use the recipe library for this swap';

/** Above the usage counts on Household: Claude's caps, which the recipe library does not use. */
export const CLAUDE_CREDITS_NOTE = 'Claude credits: plans, swaps, prep and receipt scans made with Claude. The recipe library uses none.';
