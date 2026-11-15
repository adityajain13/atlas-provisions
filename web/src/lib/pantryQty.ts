// Pantry amounts in readable units. The stored qty is always in the ingredient's base unit (kg, l or each); these
// helpers only change how an amount reads and how the stepper moves. Eggs are counted in eggs, not cartons.
import type { CatalogIngredient } from '@provisions/shared';
import { countNoun, eachNoun, formatSize, pieceCountOf, pluralize } from './quantity';

/** Eggs, onions and other 'each' foods a cook counts by piece: the piece count is the eachCount, or one piece each. */
function countsPieces(ing: CatalogIngredient | undefined): boolean {
  return ing?.baseUnit === 'each' && ing.cook?.unit === 'piece';
}

/** The noun a cook counts the pieces in, from the catalogue's cook measure: "egg", "green onion", "piece" when none. */
function pieceNoun(ing: CatalogIngredient | undefined): { singular: string; plural?: string } {
  return { singular: ing?.cook?.singular ?? 'piece', plural: ing?.cook?.plural };
}

/** How many pieces one stored unit holds, for pieces-counted items. 1 for everything else. */
export function piecesPerUnit(ing: CatalogIngredient | undefined): number {
  return countsPieces(ing) ? (pieceCountOf(ing)?.perEach ?? 1) : 1;
}

const roundTo = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** How far one press of the stepper moves: a kilogram or litre quarter, one each, or one piece. */
export function pantryStep(ing: CatalogIngredient | undefined, unit: CatalogIngredient['baseUnit']): number {
  if (unit === 'each') return countsPieces(ing) ? roundTo(1 / piecesPerUnit(ing), 6) : 1;
  return 0.25;
}

/** The stored amount after one stepper press. Piece items step by whole pieces, so eggs never land on a fraction. */
export function steppedQty(qty: number, direction: 1 | -1, ing: CatalogIngredient | undefined, unit: CatalogIngredient['baseUnit']): number {
  if (!countsPieces(ing)) return roundTo(qty + direction * pantryStep(ing, unit), 6);
  const per = piecesPerUnit(ing);
  return roundTo((Math.round(qty * per) + direction) / per, 6);
}

/** The stored amount for an amount typed in the pantry form: pieces for piece items, otherwise the amount itself. */
export function storedQtyFromInput(amount: number, ing: CatalogIngredient | undefined): number {
  return roundTo(amount / piecesPerUnit(ing), 6);
}

/** The unit word beside the pantry form's amount box: "eggs" for pieces, "cans" for an each with a label, else the base unit. */
export function inputUnitLabel(ing: CatalogIngredient): string {
  if (countsPieces(ing)) {
    const noun = pieceNoun(ing);
    return countNoun(2, noun.singular, noun.plural);
  }
  if (ing.baseUnit === 'each') {
    const noun = eachNoun(ing.eachLabel);
    return noun ? pluralize(noun, 2) : 'each';
  }
  return ing.baseUnit === 'l' ? 'L' : ing.baseUnit;
}

/** The amount box's step: one piece, one each, or a quarter of a kilogram or litre. */
export function inputStep(ing: CatalogIngredient): number {
  return pantryStep(ing, ing.baseUnit);
}

/**
 * The amount a pantry row reads: "8 eggs", "2 cans", "1 pack", "500 g", "1.5 kg", "250 mL". The number is rounded so
 * that eggs are whole and each items are at most two decimals. Without the catalogue entry, the base unit is used.
 */
export function formatPantryQty(qty: number, unit: CatalogIngredient['baseUnit'], ing: CatalogIngredient | undefined): string {
  if (unit === 'kg' || unit === 'l') return formatSize(qty, unit);
  if (countsPieces(ing)) {
    const pieces = Math.max(qty > 0 ? 1 : 0, Math.round(qty * piecesPerUnit(ing)));
    const noun = pieceNoun(ing);
    return `${pieces} ${countNoun(pieces, noun.singular, noun.plural)}`;
  }
  const n = Number(qty.toFixed(2));
  const noun = eachNoun(ing?.eachLabel);
  return noun ? `${n} ${pluralize(noun, n)}` : `${n} each`;
}
