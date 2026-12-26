// Wording and selection for meal swapping. Pure: no DOM, no requests.
import { DAYS, SLOTS, SWAP_NOTE_MAX, leftoversFor, swapTargets, type CellRef, type Day, type MealPlan, type Slot } from '@provisions/shared';
import { DAY_SHORT } from './labels';

/** The note chips. Each adds its phrase to the note. */
export const NOTE_CHIPS = ['Quicker', 'Cheaper', 'Vegetarian', 'Different protein'] as const;

export interface SwapEntry {
  id: string;
  label: string; // "Mon dinner"
  name: string;
  // For a linked meal: what links it to the swap, e.g. "leftovers of Mon dinner".
  reason?: string;
}

export interface SwapPreview {
  closure: string[]; // every meal and fixed placement the swap replaces, in week order
  chosen: SwapEntry[]; // the meals picked, in plan order
  linked: SwapEntry[]; // the meals the leftover links bring in, in plan order
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Swap 3 meals?" or "Swap 1 meal?". */
export const swapTitle = (count: number) => `Swap ${plural(count, 'meal', 'meals')}?`;

/** The toast after a swap: "Swapped 3 meals". */
export const swappedMessage = (count: number) => `Swapped ${plural(count, 'meal', 'meals')}`;

/** "1 selected", "3 selected". */
export const selectedMessage = (count: number) => `${count} selected`;

const labelOf = (m: { day: Day; slot: Slot }) => `${DAY_SHORT[m.day]} ${m.slot}`;

/**
 * What a selection replaces: the chosen meals and fixed meals, and the meals the leftover links bring in with them, and
 * the other fixed meals and planned meals of a fixed meal's cell. A linked meal says what links it: the meal whose
 * leftovers it eats, the meal that eats its leftovers, or the slot it shares with a fixed meal being swapped.
 */
export function swapPreview(plan: Pick<MealPlan, 'meals'> & Partial<Pick<MealPlan, 'fixedMeals'>>, selectedIds: readonly string[]): SwapPreview {
  const fixedMeals = plan.fixedMeals ?? [];
  const targets = swapTargets(plan.meals, fixedMeals, selectedIds);
  const byId = new Map(plan.meals.map((m) => [m.id, m]));
  const fixedById = new Map(fixedMeals.map((f) => [f.id, f]));
  const weekOrder = (id: string): number => {
    const cell = byId.get(id) ?? fixedById.get(id);
    return cell ? DAYS.indexOf(cell.day) * SLOTS.length + SLOTS.indexOf(cell.slot) : 0;
  };
  const closure = [...targets.mealIds, ...targets.fixedIds].sort((a, b) => weekOrder(a) - weekOrder(b));
  const inClosure = new Set(closure);
  const chosenIds = new Set(selectedIds);
  const sameSlot = new Set(targets.cells.map((c) => cellKey(c)));

  const entry = (id: string, reason?: string): SwapEntry => {
    const m = byId.get(id) ?? fixedById.get(id)!;
    return { id, label: labelOf(m), name: m.name, ...(reason ? { reason } : {}) };
  };
  const reasonFor = (id: string): string | undefined => {
    const m = byId.get(id);
    if (!m) return 'same slot as the fixed meal';
    if (m.usesLeftoversFrom && inClosure.has(m.usesLeftoversFrom)) {
      return `leftovers of ${labelOf(byId.get(m.usesLeftoversFrom)!)}`;
    }
    const eater = plan.meals.find((x) => inClosure.has(x.id) && x.usesLeftoversFrom === id);
    if (eater) return `makes leftovers for ${labelOf(eater)}`;
    const feeds = leftoversFor(m).filter((id) => inClosure.has(id));
    if (feeds.length > 0) return `makes leftovers for ${feeds.map((id) => labelOf(byId.get(id)!)).join(', ')}`;
    if (sameSlot.has(cellKey(m))) return 'same slot as the fixed meal';
    return undefined;
  };

  return {
    closure,
    chosen: closure.filter((id) => chosenIds.has(id)).map((id) => entry(id)),
    linked: closure.filter((id) => !chosenIds.has(id)).map((id) => entry(id, reasonFor(id))),
  };
}

const cellKey = (c: CellRef) => `${c.day}-${c.slot}`;

/** The line for a linked meal in the dialog: "Also swaps Tue lunch (leftovers of Mon dinner)". */
export function linkedLine(e: SwapEntry): string {
  return e.reason ? `Also swaps ${e.label} (${e.reason})` : `Also swaps ${e.label}`;
}

/** The note with a chip's phrase added: "quicker", or "quicker, vegetarian". Never longer than the note limit. */
export function withChip(note: string, chip: string): string {
  const phrase = chip.toLowerCase();
  const base = note.trim();
  if (base.toLowerCase().includes(phrase)) return note.slice(0, SWAP_NOTE_MAX);
  const joined = base === '' ? phrase : `${base.replace(/[,;.\s]+$/, '')}, ${phrase}`;
  return joined.slice(0, SWAP_NOTE_MAX);
}
