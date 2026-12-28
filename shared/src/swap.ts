// Meal swapping: which meals a swap takes in with the ones chosen (leftover chains), and the body a swap is sent with.
// Pure, so the Worker and the web app agree on what a selection replaces.
import { z } from 'zod';
import { GuestsSchema } from './mealStatus';
import { PlannerMethodSchema } from './method';
import { leftoversFor } from './batch';
import type { Day, Slot } from './calendar';

export const SWAP_MAX_MEALS = 21;
export const SWAP_NOTE_MAX = 200;

/** Body for POST /plan/:weekOf/swap. The meals chosen, or fixed placements (their ids); leftover links are added on the server. */
export const SwapRequestSchema = z.object({
  mealIds: z
    .array(z.string().min(1))
    .min(1, 'Choose at least one meal')
    .max(SWAP_MAX_MEALS, `Choose at most ${SWAP_MAX_MEALS} meals`),
  note: z.string().trim().max(SWAP_NOTE_MAX, `The note is at most ${SWAP_NOTE_MAX} characters`).optional(),
  // Guests joining the swapped slots. Each one eats the new meals there, and their allergies are kept out of them.
  guests: GuestsSchema.optional(),
  // This swap's planner; absent means the household's setting. The library cannot read a note, so a note needs Claude.
  method: PlannerMethodSchema.optional(),
});
export type SwapRequest = z.infer<typeof SwapRequestSchema>;

/** What a swap changed: the meal ids it replaced, and the ids of the new meals in their place. */
export interface SwapResult {
  swapped: string[];
  added: string[];
}

/** The leftover fields a swap reads from a planned meal. */
export interface LeftoverLinked {
  id: string;
  usesLeftoversFrom?: string;
  makesLeftoversFor?: string | string[];
}

/**
 * The meals a selection takes in. Each selected meal brings in the meals it links to by leftovers: the meals
 * that eat its leftovers, and the meal whose leftovers it eats. Those meals bring in their own links, so a chain
 * (A makes leftovers for B, B for C) comes in whole, and one source feeding several meals takes them all.
 * Ids that are not in `meals` (fixed meals, unknown ids) are ignored. Returns the ids in plan order.
 */
export function swapClosure(meals: readonly LeftoverLinked[], selectedIds: readonly string[]): string[] {
  const known = new Set(meals.map((m) => m.id));
  const links = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (a === b || !known.has(a) || !known.has(b)) return;
    links.set(a, (links.get(a) ?? new Set<string>()).add(b));
    links.set(b, (links.get(b) ?? new Set<string>()).add(a));
  };
  for (const m of meals) {
    for (const to of leftoversFor(m)) link(m.id, to);
    if (m.usesLeftoversFrom) link(m.id, m.usesLeftoversFrom);
  }

  const taken = new Set(selectedIds.filter((id) => known.has(id)));
  const queue = [...taken];
  while (queue.length > 0) {
    const id = queue.pop()!;
    for (const next of links.get(id) ?? []) {
      if (taken.has(next)) continue;
      taken.add(next);
      queue.push(next);
    }
  }
  return meals.map((m) => m.id).filter((id) => taken.has(id));
}

/** A meal or fixed placement's day and slot: the cell it sits in. */
export interface CellRef {
  day: Day;
  slot: Slot;
}

/** A fixed placement as a swap sees it: its id, and the cell it is served in. */
export interface FixedCellLike extends CellRef {
  id: string;
}

export interface SwapTargets {
  mealIds: string[]; // planned meals replaced, in plan order
  fixedIds: string[]; // fixed placements replaced, in plan order
  cells: CellRef[]; // the cells whose fixed meals become normal cells for the week
}

/**
 * What a selection replaces, fixed placements included. Selected ids may be planned meal ids or fixed placement ids;
 * anything else is ignored. A fixed placement is swapped by its cell: the cell's override takes out every fixed meal
 * in it, so the other fixed meals of that day and slot are replaced too, and so are the planned meals there, since the
 * cell's eaters change. The chosen meals bring in their leftover links as swapClosure does.
 */
export function swapTargets(
  meals: readonly (LeftoverLinked & CellRef)[],
  fixed: readonly FixedCellLike[],
  selectedIds: readonly string[],
): SwapTargets {
  const keyOf = (c: CellRef) => `${c.day}-${c.slot}`;
  const chosen = new Set(selectedIds);
  const cells = new Map<string, CellRef>();
  for (const f of fixed) if (chosen.has(f.id)) cells.set(keyOf(f), { day: f.day, slot: f.slot });
  const fixedIds = fixed.filter((f) => cells.has(keyOf(f))).map((f) => f.id);
  const cellMealIds = meals.filter((m) => cells.has(keyOf(m))).map((m) => m.id);
  return {
    mealIds: swapClosure(meals, [...selectedIds, ...cellMealIds]),
    fixedIds,
    cells: [...cells.values()],
  };
}

/**
 * The meals that eat this meal's leftovers, directly or through a chain (A makes leftovers for B, B for C): the
 * meals this one feeds, not the meals it eats from. Returns their ids in plan order, never the meal itself.
 */
export function leftoverDependents(meals: readonly LeftoverLinked[], mealId: string): string[] {
  const byId = new Map(meals.map((m) => [m.id, m]));
  const found = new Set<string>();
  const queue = [mealId];
  while (queue.length > 0) {
    const id = queue.pop()!;
    const meal = byId.get(id);
    if (!meal) continue;
    const next = [...leftoversFor(meal), ...meals.filter((m) => m.usesLeftoversFrom === id).map((m) => m.id)];
    for (const n of next) {
      if (n === mealId || !byId.has(n) || found.has(n)) continue;
      found.add(n);
      queue.push(n);
    }
  }
  return meals.map((m) => m.id).filter((id) => found.has(id));
}
