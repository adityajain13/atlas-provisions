import { describe, expect, it } from 'vitest';
import { INGREDIENT_BY_ID, INGREDIENTS } from './catalog';
import { ALLERGEN_PRESETS, HouseholdSchema, defaultHousehold } from './index';
import {
  CUISINES,
  CUISINE_COLORS,
  CUISINE_GROUPS,
  DEFAULT_ON_HAND,
  cuisineColor,
  cuisineKey,
  cuisineLevel,
  cuisineMixOf,
  defaultCuisines,
  regularCandidates,
  topDinnerCuisine,
} from './cuisines';

describe('cuisine list', () => {
  it('has the twenty cuisines, each once, with a group the Household screen knows', () => {
    expect(CUISINES).toHaveLength(20);
    expect(new Set(CUISINES.map((c) => c.key)).size).toBe(CUISINES.length);
    for (const c of CUISINES) expect(CUISINE_GROUPS).toContain(c.group);
  });

  it('names only catalogue ingredients in each cuisine\'s staples and fresh items', () => {
    for (const c of CUISINES) {
      for (const id of [...c.pantry, ...c.fresh]) expect(INGREDIENT_BY_ID[id], `${c.key}: ${id}`).toBeDefined();
      expect(c.pantry.length, `${c.key} pantry`).toBeGreaterThan(0);
      expect(c.fresh.length, `${c.key} fresh`).toBeGreaterThan(0);
    }
  });

  it('starts Indian, Indonesian, Hakka and Italian as often, and the rest as sometimes', () => {
    const levels = defaultCuisines();
    for (const c of CUISINES) {
      const expected = ['indian', 'indonesian', 'hakka', 'italian'].includes(c.key) ? 'often' : 'sometimes';
      expect(levels[c.key], c.key).toBe(expected);
    }
  });
});

describe('cuisine levels', () => {
  it('reads a missing cuisine as its default, and a stored one as stored', () => {
    expect(cuisineLevel({}, 'indian')).toBe('often');
    expect(cuisineLevel({}, 'thai')).toBe('sometimes');
    expect(cuisineLevel({ thai: 'never' }, 'thai')).toBe('never');
    expect(cuisineLevel(undefined, 'unknown-cuisine')).toBe('sometimes');
  });

  it('lists every cuisine once, at its level, in the planner\'s mix', () => {
    const mix = cuisineMixOf({ indian: 'never', thai: 'often' });
    expect(mix.never).toEqual(['indian']);
    expect(mix.often).toContain('thai');
    expect(mix.often).toContain('indonesian');
    const all = [...mix.often, ...mix.sometimes, ...mix.rarely, ...mix.never];
    expect(all.sort()).toEqual(CUISINES.map((c) => c.key).sort());
  });

  it('accepts a cuisine key or label, in any case, and nothing else', () => {
    expect(cuisineKey('indian')).toBe('indian');
    expect(cuisineKey('Hakka (Indo-Chinese)')).toBe('hakka');
    expect(cuisineKey('THAI')).toBe('thai');
    expect(cuisineKey('Klingon')).toBeUndefined();
    expect(cuisineKey(undefined)).toBeUndefined();
  });
});

describe('regularCandidates', () => {
  it('draws from the often cuisines first, fresh before pantry, and never from rarely or never cuisines', () => {
    const levels = { ...defaultCuisines(), thai: 'rarely' as const };
    const out = regularCandidates(levels, new Set(), 200);
    const indianFirst = INGREDIENT_BY_ID['paneer'] ? out.indexOf('paneer') : -1;
    expect(indianFirst).toBe(0);
    expect(out).not.toContain('curry-paste-green');
    expect(out).toContain('garam-masala');
  });

  it('caps at the limit and skips excluded ids', () => {
    const out = regularCandidates(defaultCuisines(), new Set(['paneer']), 40);
    expect(out).toHaveLength(40);
    expect(out).not.toContain('paneer');
    expect(new Set(out).size).toBe(out.length);
  });

  it('returns nothing when every cuisine is rarely or never', () => {
    const levels = Object.fromEntries(CUISINES.map((c) => [c.key, 'never' as const]));
    expect(regularCandidates(levels, new Set())).toEqual([]);
  });
});

describe('household fields', () => {
  it('defaults cuisines and on-hand staples, and parses a household stored before they existed', () => {
    const old: Record<string, unknown> = { ...defaultHousehold() };
    delete old.cuisines;
    delete old.onHand;
    const parsed = HouseholdSchema.parse(old);
    expect(parsed.cuisines).toEqual(defaultCuisines());
    expect(parsed.onHand).toEqual(DEFAULT_ON_HAND);
  });

  it('starts with a modest set of common spices and condiments, none of them salt', () => {
    expect(DEFAULT_ON_HAND.length).toBeGreaterThanOrEqual(8);
    expect(DEFAULT_ON_HAND.length).toBeLessThanOrEqual(12);
    for (const id of DEFAULT_ON_HAND) expect(INGREDIENT_BY_ID[id], id).toBeDefined();
    expect(DEFAULT_ON_HAND).not.toContain('salt');
  });
});

describe('catalogue additions for cuisines', () => {
  it('has the cuisine staples the planner needs', () => {
    for (const id of ['garam-masala', 'paneer', 'tempeh', 'lemongrass', 'kecap-manis', 'gochujang', 'tahini', 'masa-harina', 'bok-choy']) {
      expect(INGREDIENT_BY_ID[id], id).toBeDefined();
    }
    expect(INGREDIENTS.length).toBeGreaterThanOrEqual(280);
  });

  it('gives every ingredient a typical price, positive, with a pack size for packs', () => {
    for (const ing of INGREDIENTS) {
      const t = ing.typicalPrice;
      expect(t, ing.id).toBeDefined();
      expect(t!.price, ing.id).toBeGreaterThan(0);
      if (t!.per === 'pack') expect(t!.packQty ?? 0, ing.id).toBeGreaterThan(0);
    }
  });

  it('uses only allergens from the presets for the new items', () => {
    const allowed = new Set(ALLERGEN_PRESETS);
    for (const id of ['ghee', 'fish-sauce', 'oyster-sauce', 'kecap-manis', 'tempeh', 'kimchi', 'sesame-oil']) {
      for (const a of INGREDIENT_BY_ID[id]!.allergens) expect(allowed.has(a), `${id}: ${a}`).toBe(true);
    }
  });
});

// ---------- cuisine colours ----------

/** A hex colour as hue (0 to 360), saturation and lightness (0 to 1), by the standard RGB to HSL formula. */
function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

describe('cuisine colours', () => {
  it('has a colour for every cuisine and for basic, each a six-digit hex', () => {
    for (const c of CUISINES) expect(CUISINE_COLORS[c.key], c.key).toMatch(/^#[0-9a-f]{6}$/);
    expect(CUISINE_COLORS.basic).toMatch(/^#[0-9a-f]{6}$/);
    expect(Object.keys(CUISINE_COLORS).sort()).toEqual([...CUISINES.map((c) => c.key), 'basic'].sort());
  });

  it('gives every cuisine its own colour', () => {
    const values = Object.values(CUISINE_COLORS);
    expect(new Set(values).size).toBe(values.length);
  });

  it('keeps every colour out of the orange band (15 to 45 degrees) and off pure red', () => {
    for (const [key, hex] of Object.entries(CUISINE_COLORS)) {
      const { h, s } = hexToHsl(hex);
      expect(h >= 15 && h <= 45, `${key} ${hex} is orange at ${h.toFixed(0)}`).toBe(false);
      const redish = h >= 345 || h <= 15;
      expect(redish && s > 0.5, `${key} ${hex} is red`).toBe(false);
    }
  });

  it('keeps every colour light enough to read on the Dark and Black surfaces', () => {
    for (const [key, hex] of Object.entries(CUISINE_COLORS)) {
      if (key === 'basic') continue;
      expect(hexToHsl(hex).l, key).toBeGreaterThan(0.55);
    }
  });

  it('falls back to the neutral colour for a missing or unknown key', () => {
    expect(cuisineColor(undefined)).toBe(CUISINE_COLORS.basic);
    expect(cuisineColor('nowhere')).toBe(CUISINE_COLORS.basic);
    expect(cuisineColor('thai')).toBe(CUISINE_COLORS.thai);
  });
});

describe('topDinnerCuisine', () => {
  it('is the cuisine cooked most often at dinner', () => {
    const meals = [
      { slot: 'dinner', cuisine: 'thai' },
      { slot: 'dinner', cuisine: 'mexican' },
      { slot: 'dinner', cuisine: 'thai' },
      { slot: 'lunch', cuisine: 'italian' },
      { slot: 'lunch', cuisine: 'italian' },
    ];
    expect(topDinnerCuisine(meals)).toBe('thai');
  });

  it('breaks a tie by the order of the cuisine list', () => {
    const meals = [
      { slot: 'dinner', cuisine: 'thai' },
      { slot: 'dinner', cuisine: 'indian' },
    ];
    expect(topDinnerCuisine(meals)).toBe('indian');
  });

  it('is undefined when no dinner has a cuisine', () => {
    expect(topDinnerCuisine([{ slot: 'dinner' }, { slot: 'lunch', cuisine: 'thai' }])).toBeUndefined();
  });
});
