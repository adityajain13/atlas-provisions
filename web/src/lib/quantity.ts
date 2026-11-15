// How a shopping-list line says how much to buy. "2 cans · $1.50 each" for items sold each, "2 × 700 g · $5.49 each"
// for weight and volume packs, "700 g" for one pack. The line total is shown separately, so the price here is per pack.
import type { BaseUnit, CatalogIngredient } from '@provisions/shared';

/** A size in base units as a person reads it: "700 g", "1.5 kg", "250 mL", "2 L", "3 each". */
export function formatSize(qty: number, unit: BaseUnit): string {
  if (unit === 'kg') return qty < 1 ? `${Math.round(qty * 1000)} g` : `${Number(qty.toFixed(2))} kg`;
  if (unit === 'l') return qty < 1 ? `${Math.round(qty * 1000)} mL` : `${Number(qty.toFixed(2))} L`;
  return qty === 1 ? '1 each' : `${Number(qty.toFixed(2))} ct`;
}

/**
 * The noun for one 'each' item, from its catalogue label: "one can" is "can", "one dozen carton" is "carton",
 * "one pack of tortillas" is "pack". Undefined when the item has no label.
 */
export function eachNoun(eachLabel: string | undefined): string | undefined {
  if (!eachLabel) return undefined;
  const head = eachLabel.trim().toLowerCase().replace(/^one\s+/, '').split(/\s+of\s+/)[0] ?? '';
  const words = head.split(/\s+/).filter(Boolean);
  return words.at(-1);
}

/** The plural of a noun for a count: "can" and "cans", "loaf" and "loaves", "bunch" and "bunches". */
export function pluralize(noun: string, n: number): string {
  if (n === 1) return noun;
  if (/(s|x|ch|sh)$/.test(noun)) return `${noun}es`;
  if (noun.endsWith('f')) return `${noun.slice(0, -1)}ves`;
  if (/[^aeiou]y$/.test(noun)) return `${noun.slice(0, -1)}ies`;
  return `${noun}s`;
}

/**
 * The pieces inside each 'each' item of an ingredient with an eachCount (12 eggs in a carton): how many, and the noun.
 * Undefined for ingredients with no eachCount.
 */
export interface PieceCount {
  perEach: number;
  singular: string;
  plural?: string;
}

export function pieceCountOf(ing: Pick<CatalogIngredient, 'eachCount' | 'cook'> | undefined): PieceCount | undefined {
  if (!ing?.eachCount) return undefined;
  return { perEach: ing.eachCount, singular: ing.cook?.singular ?? 'piece', plural: ing.cook?.plural };
}

/** The noun for a count: the singular for one, the catalogue's plural when it has one, else the plain plural. */
export function countNoun(n: number, singular: string, plural?: string): string {
  if (n === 1) return singular;
  return plural ?? pluralize(singular, n);
}

/** " · 24 eggs" for a count of eachs holding pieces, or '' without a piece count. */
function pieceSuffix(count: number, pieces: PieceCount | undefined): string {
  if (!pieces) return '';
  const total = Number((count * pieces.perEach).toFixed(2));
  return ` · ${total} ${countNoun(total, pieces.singular, pieces.plural)}`;
}

/**
 * The quantity text for a line bought by need, with no pack price: "2 cartons" for 'each' items with a label, else the
 * size of the amount ("700 g"). With a piece count, the pieces follow: "1.75 cartons · 21 eggs".
 * Unpriced lines and lines with no price known use this.
 */
export function neededQuantity(needed: number, unit: BaseUnit, eachLabel?: string, pieces?: PieceCount): string {
  const noun = unit === 'each' ? eachNoun(eachLabel) : undefined;
  if (noun) {
    const n = Number(needed.toFixed(2));
    return `${n} ${pluralize(noun, n)}${pieceSuffix(n, pieces)}`;
  }
  return formatSize(needed, unit);
}

export interface PackLine {
  unit: BaseUnit;
  packs: number; // packs bought
  packQty: number; // base units in one pack
  packPrice: number; // what one pack costs
  eachLabel?: string; // catalogue label for 'each' items, e.g. "one can"
  pieces?: PieceCount; // pieces in each item, e.g. 12 eggs in a carton
}

/**
 * The quantity text for a priced line.
 * - each: the count of items and their noun, then the pieces inside them, then the price of one item. One item is just
 *   "1 can", and eggs read "2 cartons · 24 eggs · $5.49 each". Without a label, "2 × $1.50 each" (or "1 each").
 * - kg and l: one pack is its size ("700 g"). More packs are "2 × 700 g · $5.49 each".
 */
export function packLineQuantity(line: PackLine): string {
  if (line.unit === 'each') {
    const count = line.packs * (line.packQty > 0 ? line.packQty : 1);
    const n = Number(count.toFixed(2));
    const noun = eachNoun(line.eachLabel);
    const pieces = pieceSuffix(n, line.pieces);
    if (n === 1) return `${noun ? `1 ${noun}` : '1 each'}${pieces}`;
    const each = line.packQty > 0 ? line.packPrice / line.packQty : line.packPrice;
    if (!noun) return `${n} × $${each.toFixed(2)} each`;
    return `${n} ${pluralize(noun, n)}${pieces} · $${each.toFixed(2)} each`;
  }
  const size = formatSize(line.packQty, line.unit);
  if (line.packs > 1) return `${line.packs} × ${size} · $${line.packPrice.toFixed(2)} each`;
  return size;
}
