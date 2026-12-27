// The recipe import on the Household screen: reads a JSON file of recipes, splits it into batches for the worker, and
// sums up what came back. Pure, so the screen and its tests share one rule for each step.
import type { RecipeImportOutcome } from '../api';

/** Recipes sent per request. The worker takes at most 500 in one import; a smaller batch keeps each request short. */
export const IMPORT_BATCH = 200;

/** Rejected recipes listed in the summary. The rest are counted, not listed. */
export const REJECTED_SHOWN = 50;

export type ParsedRecipeFile = { ok: true; recipes: unknown[] } | { ok: false; error: string };

/** The recipes in a file's text: a JSON array with at least one entry. Anything else is an error to show in red. */
export function parseRecipeFile(text: string): ParsedRecipeFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
  if (!Array.isArray(raw)) return { ok: false, error: 'The file must hold a JSON array of recipes.' };
  if (raw.length === 0) return { ok: false, error: 'The file holds no recipes.' };
  return { ok: true, recipes: raw };
}

/** The items in order, split into slices of at most `size`. */
export function batches<T>(items: T[], size: number = IMPORT_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export interface RejectedRecipe {
  /** The recipe's place in the whole file, counting from 1. */
  position: number;
  id: string | null;
  problems: string[];
}

/**
 * The rejected outcomes of one batch. `offset` is how many recipes came before the batch, so each position counts
 * through the file rather than the batch.
 */
export function rejectedFrom(results: RecipeImportOutcome[], offset: number): RejectedRecipe[] {
  return results
    .filter((r) => !r.ok)
    .map((r) => ({ position: offset + r.index + 1, id: r.id, problems: r.problems }));
}

/** The rejected recipes to list, and how many more there are past the limit. */
export function listedRejected(rejected: RejectedRecipe[], shown: number = REJECTED_SHOWN): { listed: RejectedRecipe[]; more: number } {
  return { listed: rejected.slice(0, shown), more: Math.max(0, rejected.length - shown) };
}

/** A count with a thousands separator, as the screen shows it: 1240 reads 1,240. */
export function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}
