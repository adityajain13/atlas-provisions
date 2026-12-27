import { describe, expect, it } from 'vitest';
import type { RecipeImportOutcome } from '../api';
import { IMPORT_BATCH, REJECTED_SHOWN, batches, formatCount, listedRejected, parseRecipeFile, rejectedFrom } from './recipeImport';

const ok = (index: number, id: string): RecipeImportOutcome => ({ index, id, version: 1, ok: true, problems: [] });
const bad = (index: number, id: string | null, problems: string[]): RecipeImportOutcome => ({
  index,
  id,
  version: null,
  ok: false,
  problems,
});

describe('parseRecipeFile', () => {
  it('reads a JSON array of recipes', () => {
    const parsed = parseRecipeFile('[{"id":"a"},{"id":"b"}]');
    expect(parsed).toEqual({ ok: true, recipes: [{ id: 'a' }, { id: 'b' }] });
  });

  it('refuses text that is not JSON, with a message to show', () => {
    expect(parseRecipeFile('[{"id":')).toEqual({ ok: false, error: 'That file is not valid JSON.' });
  });

  it('refuses JSON that is not an array, such as one recipe as an object', () => {
    expect(parseRecipeFile('{"id":"a"}')).toEqual({ ok: false, error: 'The file must hold a JSON array of recipes.' });
  });

  it('refuses an empty array', () => {
    expect(parseRecipeFile('[]')).toEqual({ ok: false, error: 'The file holds no recipes.' });
  });
});

describe('batches', () => {
  it('splits 1,240 recipes into 200s with the rest last', () => {
    const items = Array.from({ length: 1240 }, (_, i) => i);
    const parts = batches(items);
    expect(IMPORT_BATCH).toBe(200);
    expect(parts.map((p) => p.length)).toEqual([200, 200, 200, 200, 200, 200, 40]);
    expect(parts.flat()).toEqual(items);
  });

  it('returns one batch for a short list and none for an empty one', () => {
    expect(batches([1, 2, 3], 200)).toEqual([[1, 2, 3]]);
    expect(batches([], 200)).toEqual([]);
  });
});

describe('rejectedFrom', () => {
  it('keeps only the rejected outcomes, with positions counted through the whole file', () => {
    const results = [ok(0, 'a'), bad(1, 'b', ['unknown ingredient "x"']), bad(2, null, ['id: Required'])];
    expect(rejectedFrom(results, 200)).toEqual([
      { position: 202, id: 'b', problems: ['unknown ingredient "x"'] },
      { position: 203, id: null, problems: ['id: Required'] },
    ]);
  });

  it('counts from the start of the file for the first batch', () => {
    expect(rejectedFrom([bad(0, 'a', ['p'])], 0)).toEqual([{ position: 1, id: 'a', problems: ['p'] }]);
  });
});

describe('listedRejected', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ position: i + 1, id: `r${i}`, problems: ['p'] }));

  it('lists at most 50 and counts the rest', () => {
    expect(REJECTED_SHOWN).toBe(50);
    const { listed, more } = listedRejected(many(120));
    expect(listed).toHaveLength(50);
    expect(listed[0]!.position).toBe(1);
    expect(more).toBe(70);
  });

  it('lists everything and counts none past the limit', () => {
    expect(listedRejected(many(3))).toEqual({ listed: many(3), more: 0 });
  });
});

describe('formatCount', () => {
  it('puts a thousands separator in', () => {
    expect(formatCount(1240)).toBe('1,240');
    expect(formatCount(200)).toBe('200');
    expect(formatCount(0)).toBe('0');
  });
});
