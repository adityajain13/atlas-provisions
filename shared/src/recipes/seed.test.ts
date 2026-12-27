import { describe, expect, it } from 'vitest';
import { CUISINES } from '../cuisines';
import { checkRecipe } from './check';
import { SEED_RECIPES } from './seed';
import { RecipeSchema } from './types';

/** How many seed recipes each cuisine has. Changing these means the library changed on purpose. */
const EXPECTED: Record<string, number> = {
  indian: 8,
  italian: 6,
  chinese: 5,
  indonesian: 4,
  hakka: 3,
  mexican: 5,
  thai: 4,
  korean: 4,
  japanese: 3,
  'middle-eastern': 4,
  basic: 14,
};

const countBy = (key: (r: (typeof SEED_RECIPES)[number]) => string) =>
  SEED_RECIPES.reduce<Record<string, number>>((acc, r) => {
    const k = key(r);
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});

describe('the seed recipes', () => {
  it('has every recipe with zero problems, each checked against the catalogue', () => {
    const failures = SEED_RECIPES.flatMap((r) => checkRecipe(r).map((p) => `${r.id}: ${p}`));
    expect(failures).toEqual([]);
  });

  it('parses against the recipe schema', () => {
    for (const r of SEED_RECIPES) {
      const parsed = RecipeSchema.safeParse(r);
      expect(parsed.success, r.id).toBe(true);
    }
  });

  it('has unique ids', () => {
    const ids = SEED_RECIPES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has the expected count for each cuisine, and 60 in all', () => {
    expect(countBy((r) => r.cuisine)).toEqual(EXPECTED);
    expect(SEED_RECIPES).toHaveLength(60);
  });

  it('uses only the household cuisine keys, or basic', () => {
    const keys = new Set(['basic', ...CUISINES.map((c) => c.key)]);
    for (const r of SEED_RECIPES) expect(keys.has(r.cuisine), r.id).toBe(true);
  });

  it('is version 1 and original work', () => {
    for (const r of SEED_RECIPES) {
      expect(r.version, r.id).toBe(1);
      expect(r.source, r.id).toEqual({ kind: 'original' });
    }
  });

  it('marks batch dishes that keep, and no fried or fresh dish as cook once', () => {
    const byId = Object.fromEntries(SEED_RECIPES.map((r) => [r.id, r]));
    expect(byId['dal-tadka']?.cookOnce).toBe(true);
    expect(byId['dal-tadka']?.freezes).toBe(true);
    expect(byId['beef-rendang']?.cookOnce).toBe(true);
    expect(byId['egg-fried-rice']?.cookOnce).toBe(false);
    expect(byId['veggie-omelette']?.cookOnce).toBe(false);
    expect(byId['gobi-manchurian']?.cookOnce).toBe(false);
  });
});
