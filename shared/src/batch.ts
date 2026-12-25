// Cook once: one dish cooked for a slot's eaters on several days of the week, and eaten as leftovers on the others.
// Pure, so the planner payload, the validator, the swap closure and the Week grid read one rule.
import { z } from 'zod';
import { DAYS, DAY_LONG, SLOTS, type Day, type Slot } from './calendar';
import type { PlannedMeal, SlotCell, ValidationIssue } from './plan';

/** Leftovers this many days after the cooking day (or fewer) keep in the fridge. Later portions are frozen. */
export const BATCH_FRIDGE_DAYS = 3;

export const BatchMealSchema = z.object({
  slot: z.enum(SLOTS),
  days: z.array(z.enum(DAYS)).min(2, 'A cook-once slot needs at least two days'),
});
export type BatchMeal = z.infer<typeof BatchMealSchema>;

/** One slot to cook once: the days with eaters, the cooking day (the first of them) and the portions over those days. */
export interface BatchPlan {
  slot: Slot;
  days: Day[]; // week order, only days with at least one eater in the slot
  firstDay: Day;
  portions: number;
}

/** True when a household's batch list has at most one entry per slot. */
export function uniqueBatchSlots(batches: readonly BatchMeal[]): boolean {
  return new Set(batches.map((b) => b.slot)).size === batches.length;
}

/**
 * The batches a week can make: for each configured slot, the days that have eaters in it (cells), in week order. A slot
 * with fewer than two such days is left out: one day is just a meal. Portions are the eaters over those days.
 */
export function batchPlans(cells: readonly SlotCell[], batches: readonly BatchMeal[] | undefined): BatchPlan[] {
  const out: BatchPlan[] = [];
  for (const slot of SLOTS) {
    const cfg = batches?.find((b) => b.slot === slot);
    if (!cfg) continue;
    const eating = DAYS.filter((d) => cfg.days.includes(d)).flatMap((d) => {
      const cell = cells.find((c) => c.day === d && c.slot === slot);
      return cell ? [cell] : [];
    });
    if (eating.length < 2) continue;
    out.push({
      slot,
      days: eating.map((c) => c.day),
      firstDay: eating[0]!.day,
      portions: eating.reduce((sum, c) => sum + c.eaters.length, 0),
    });
  }
  return out;
}

/** The cell keys ("mon-lunch") of the leftover days of the batches: every batch day but the cooking day. */
export function batchLeftoverKeys(cells: readonly SlotCell[], batches: readonly BatchMeal[] | undefined): Set<string> {
  const keys = new Set<string>();
  for (const b of batchPlans(cells, batches)) {
    for (const d of b.days) if (d !== b.firstDay) keys.add(`${d}-${b.slot}`);
  }
  return keys;
}

/** The slots a household cooks once. Chains of leftovers skip them. */
export function batchedSlots(batches: readonly BatchMeal[] | undefined): Set<Slot> {
  return new Set((batches ?? []).map((b) => b.slot));
}

/**
 * The meal ids a meal makes leftovers for. Plans saved before cook once hold one id (a string); a batch cooked meal holds a
 * list. Every reader goes through here.
 */
export function leftoversFor(meal: { makesLeftoversFor?: string | string[] }): string[] {
  const v = meal.makesLeftoversFor;
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

/** The value a planned meal stores for its leftover targets: one id as a string (as before), more as a list. */
export function leftoverLink(ids: string[]): string | string[] | undefined {
  if (ids.length === 0) return undefined;
  return ids.length === 1 ? ids[0] : ids;
}

/**
 * The batch problems in a week: a configured slot whose cooking day has no cooked meal, or whose other days are not all
 * leftovers of it (linked from the cooked meal, with no ingredients of their own). One error per broken slot.
 */
export function batchIssues(meals: readonly PlannedMeal[], cells: readonly SlotCell[], batches: readonly BatchMeal[] | undefined): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const b of batchPlans(cells, batches)) {
    const at = (d: Day) => meals.find((m) => m.day === d && m.slot === b.slot);
    const cooked = at(b.firstDay);
    const label = b.days.map((d) => DAY_LONG[d]).join(', ');
    const broken = !cooked || cooked.ingredients.length === 0 || b.days.slice(1).some((d) => {
      const m = at(d);
      return !m || m.usesLeftoversFrom !== cooked.id || m.ingredients.length > 0 || !leftoversFor(cooked).includes(m.id);
    });
    if (!broken) continue;
    out.push({
      check: 'batch',
      severity: 'error',
      message: `${b.slot} is cooked once for ${label}: one ${b.slot} on ${DAY_LONG[b.firstDay]} cooks for all ${b.portions} portions, and each later day eats leftovers of it with no ingredients of its own. Rewrite that batch as one dish and its leftovers.`,
    });
  }
  return out;
}

/** The meals a batch's problems belong to: every meal of its slot on its days. */
export function batchMealIds(meals: readonly PlannedMeal[], cells: readonly SlotCell[], batches: readonly BatchMeal[] | undefined): string[] {
  const ids: string[] = [];
  for (const b of batchPlans(cells, batches)) {
    for (const m of meals) if (m.slot === b.slot && b.days.includes(m.day)) ids.push(m.id);
  }
  return ids;
}

/** Cook-once food safety, as step text: freezing after the cooking day, and thawing the night before a frozen day. */
export function batchSafetyNotes(
  meals: readonly PlannedMeal[],
  cells: readonly SlotCell[],
  batches: readonly BatchMeal[] | undefined,
): Map<string, string[]> {
  const notes = new Map<string, string[]>();
  const add = (id: string, text: string) => notes.set(id, [...(notes.get(id) ?? []), text]);
  for (const b of batchPlans(cells, batches)) {
    const cooked = meals.find((m) => m.day === b.firstDay && m.slot === b.slot);
    if (!cooked) continue;
    const start = DAYS.indexOf(b.firstDay);
    const frozen = b.days.filter((d) => DAYS.indexOf(d) - start > BATCH_FRIDGE_DAYS);
    if (frozen.length === 0) continue;
    const names = frozen.map((d) => DAY_LONG[d]);
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    add(cooked.id, `Freeze the ${list} portions of ${cooked.name} after it cools.`);
    for (const d of frozen) {
      const night = DAYS[DAYS.indexOf(d) - 1]!;
      const before = meals.find((m) => m.day === night && m.slot === b.slot && m.usesLeftoversFrom === cooked.id);
      const onFrozen = meals.find((m) => m.day === d && m.slot === b.slot);
      const text = `Move ${DAY_LONG[d]}'s ${cooked.name} from the freezer to the fridge the night before.`;
      // The night before is a leftover day of the batch when it has one; otherwise the frozen meal says it itself.
      const target = before ?? onFrozen;
      if (target) add(target.id, text);
    }
  }
  return notes;
}

/** The meals with the cook-once safety steps added. A step already there is not added again, so a swap can run it on a kept meal. */
export function withBatchSafety(meals: PlannedMeal[], cells: readonly SlotCell[], batches: readonly BatchMeal[] | undefined): PlannedMeal[] {
  const notes = batchSafetyNotes(meals, cells, batches);
  if (notes.size === 0) return meals;
  return meals.map((m) => {
    const extra = (notes.get(m.id) ?? []).filter((t) => !m.steps.includes(t));
    return extra.length > 0 ? { ...m, steps: [...m.steps, ...extra] } : m;
  });
}
