// US store presets, merchant matching for US chains, and US typical prices.
import { describe, expect, it } from 'vitest';
import { INGREDIENTS } from './catalog';
import { matchStoreName } from './flipp';
import { STORE_GROUPS, STORE_PRESETS, presetsForRegion } from './stores';
import { StoreSchema } from './index';
import { typicalOffer, typicalOffers } from './offers';

const usNames = () => presetsForRegion('US').map((p) => p.name);
const usInputs = () => presetsForRegion('US').map((p) => ({ name: p.name, flippNames: p.flippNames }));

describe('presetsForRegion', () => {
  it('offers the US chains in the US, grouped as Albertsons, Kroger and Other', () => {
    const us = presetsForRegion('US');
    expect(us.map((p) => p.group)).toEqual(expect.arrayContaining(['Albertsons', 'Kroger', 'Other']));
    expect(us.filter((p) => p.group === 'Albertsons').map((p) => p.name)).toEqual(['Safeway', 'Vons', 'Albertsons', 'Lucky']);
    expect(us.filter((p) => p.group === 'Kroger').map((p) => p.name)).toEqual([
      'Kroger',
      'Ralphs',
      'Food 4 Less',
      'Fred Meyer',
      'King Soopers',
      'Harris Teeter',
    ]);
  });

  it('lists every merchant the US presets name, once each', () => {
    const expected = [
      'Vons', 'Ralphs', 'Safeway', 'Target', 'Walmart', 'Smart & Final', 'Food 4 Less', 'Stater Bros. Markets',
      'Sprouts Farmers Market', 'Albertsons', 'Lucky', 'Save Mart', 'Grocery Outlet', 'WinCo Foods', '99 Ranch Market',
      'H Mart', 'Whole Foods Market', 'Costco', 'Aldi', 'Kroger', 'Publix', 'H-E-B', 'Food Lion', 'Meijer', 'Wegmans',
      'Stop & Shop', 'Giant', 'ShopRite', 'Hy-Vee', 'Fred Meyer', 'King Soopers', 'Harris Teeter', "Trader Joe's",
    ];
    expect(usNames().sort()).toEqual([...expected].sort());
  });

  it('keeps the Canadian list free of US-only chains, and shares the chains both countries have', () => {
    const ca = presetsForRegion('CA').map((p) => p.name);
    expect(ca).toContain('Loblaws');
    expect(ca).not.toContain('Vons');
    expect(ca).toContain('Walmart');
    expect(usNames()).toContain('Walmart');
    expect(usNames()).toContain('Whole Foods Market');
  });

  it('uses only known groups, and the US presets have no price-match default', () => {
    for (const p of presetsForRegion('US')) {
      expect(STORE_GROUPS).toContain(p.group);
      if (!p.regions?.includes('CA')) expect(p.priceMatches).toBe(false);
    }
    expect(STORE_PRESETS.every((p) => (p.regions ?? ['CA']).every((r) => r === 'CA' || r === 'US'))).toBe(true);
  });

  it('accepts a US chain in a household store', () => {
    const parsed = StoreSchema.safeParse({ id: 'us-vons', name: 'Vons', enabled: true, priceMatches: false, group: 'Albertsons' });
    expect(parsed.success).toBe(true);
  });
});

describe('merchant names from US flyers', () => {
  const cases: [string, string][] = [
    ['Vons', 'Vons'],
    ['VONS', 'Vons'],
    ['Ralphs', 'Ralphs'],
    ['Safeway', 'Safeway'],
    ['Albertsons Market', 'Albertsons'],
    ['Lucky', 'Lucky'],
    ['Food 4 Less', 'Food 4 Less'],
    ['Fred Meyer', 'Fred Meyer'],
    ['King Soopers', 'King Soopers'],
    ['Harris Teeter', 'Harris Teeter'],
    ['Kroger', 'Kroger'],
    ['Target', 'Target'],
    ['Walmart Supercenter', 'Walmart'],
    ['Smart & Final', 'Smart & Final'],
    ['Stater Bros.', 'Stater Bros. Markets'],
    ['Sprouts', 'Sprouts Farmers Market'],
    ['Trader Joe\'s', 'Trader Joe\'s'],
    ['WinCo', 'WinCo Foods'],
    ['99 Ranch Market', '99 Ranch Market'],
    ['H Mart', 'H Mart'],
    ['Whole Foods', 'Whole Foods Market'],
    ['Costco', 'Costco'],
    ['ALDI', 'Aldi'],
    ['H-E-B', 'H-E-B'],
    ['Hy-Vee', 'Hy-Vee'],
  ];

  it.each(cases)('matches the flyer merchant "%s" to %s', (merchant, store) => {
    expect(matchStoreName(merchant, usInputs())).toBe(store);
  });

  it('does not let a short merchant name claim a longer store', () => {
    expect(matchStoreName('Food', usInputs())).toBeNull();
    expect(matchStoreName('Giant', usInputs())).toBe('Giant');
  });
});

describe('US typical prices', () => {
  const rice = INGREDIENTS.find((i) => i.typicalPrice)!;

  it('scales each typical price by the factor, and gives the Canadian price with no factor', () => {
    const plain = typicalOffer(rice, 'Vons')!;
    const scaled = typicalOffer(rice, 'Vons', 0.8)!;
    expect(scaled.packPrice).toBeCloseTo(plain.packPrice * 0.8, 10);
    expect(scaled.pricePerUnit).toBeCloseTo(plain.pricePerUnit * 0.8, 10);
    expect(typicalOffer(rice, 'Vons', 1)).toEqual(plain);
  });

  it('scales every typical offer at a store, and keeps them all with the factor', () => {
    const plain = typicalOffers('Vons');
    const scaled = typicalOffers('Vons', 0.8);
    expect(scaled).toHaveLength(plain.length);
    expect(typicalOffers('Vons', 1)).toEqual(plain);
    expect(typicalOffers(undefined, 0.8)).toEqual([]);
  });
});
