// The planner's text and payload for US and Canadian households. The Canadian prompt is pinned by hash, so any change to
// its bytes fails here.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { defaultHousehold, expandWeek, type Deal, type FixedCost, type Household, type PlanRequest } from '@provisions/shared';
import { buildAvailable, buildPayload, plannerSystem, swapPrompt } from './prompt';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

// The Canadian prompts as they were before US support (hashes of the text, taken from the previous commit).
const CANADA = {
  'prep+leftovers': ['5dbdfe27f28b0f0c1f8af07cf7a823817cfc4dd2465a4bf79d2f08b6e0c44563', 6493],
  'prep': ['2ce2bc77e0f1386e6400d3d7f42ea0ad19eeab2780d976c8fba109fe26c91c67', 6365],
  'leftovers': ['6e277ebe2469f7025887142358c24e99cec97ef1e60cdfa6ad537d74cccc8b6c', 4707],
  'neither': ['ab11b49ce35c23845dbd6bfd3e077192edd6f7ae42bedf25b049f824a89e0360', 4579],
} as const;

describe('the Canadian planner prompt', () => {
  it('is byte-identical to before US support, for every variant', () => {
    const variants: [keyof typeof CANADA, { prep: boolean; leftovers: boolean }][] = [
      ['prep+leftovers', { prep: true, leftovers: true }],
      ['prep', { prep: true, leftovers: false }],
      ['leftovers', { prep: false, leftovers: true }],
      ['neither', { prep: false, leftovers: false }],
    ];
    for (const [name, opts] of variants) {
      const text = plannerSystem(opts);
      expect([name, sha(text), text.length]).toEqual([name, ...CANADA[name]]);
      expect(plannerSystem({ ...opts, region: 'CA' })).toBe(text);
    }
    expect(sha(swapPrompt(true))).toBe('fb1c834984d73e0f7e67715ca72ad5c5e5c5d72546ab97118a03829df2422a90');
  });
});

describe('the US planner prompt', () => {
  const us = plannerSystem({ prep: true, leftovers: true, region: 'US' });
  const canada = plannerSystem({ prep: true, leftovers: true });

  it('adds one ingredient-names line and says the household is in the United States', () => {
    expect(us).toContain('Ingredient names: use US grocery names (cilantro, scallions, zucchini).');
    expect(us).toContain('a budget-conscious household in the United States.');
    expect(us).not.toContain('Ontario');
    expect(us.split('\n')).toHaveLength(canada.split('\n').length + 1);
    expect(canada).not.toContain('Ingredient names');
  });
});

describe('season flags by region', () => {
  const request: PlanRequest = { weekOf: '2026-11-15', budget: 150, cravings: [], overrides: [], useItUp: false };
  const noFixed: FixedCost = { cost: 0, listItems: [], macrosByPerson: {}, leftovers: [], needs: [], issues: [] };
  const deal = (ingredientId: string): Deal => ({ ingredientId, store: 'Vons', score: 1, packQty: 1, packPrice: 3, pricePerUnit: 3, flyer: true } as unknown as Deal);
  const available = () => buildAvailable([deal('zucchini'), deal('mangoes')], noFixed);

  function payloadFor(over: Partial<Household>) {
    const household: Household = { ...defaultHousehold(), ...over };
    const { cells, fixed } = expandWeek(household, request);
    return buildPayload({ household, request, cells, fixed, fixedCost: noFixed, available: available(), recentDinnerNames: [] });
  }

  it('flags nothing by season or origin for a US ZIP code, and sends the preference as off', () => {
    const p = payloadFor({ postalCode: '90210', preferSeasonal: true });
    expect(p.preferSeasonal).toBe(false);
    for (const item of p.available) expect(item).not.toHaveProperty('outOfSeason');
    for (const item of p.available) expect(item).not.toHaveProperty('imported');
  });

  it('keeps the Ontario flags for a Canadian postal code', () => {
    const p = payloadFor({ postalCode: 'M5V 2T6', preferSeasonal: true });
    expect(p.preferSeasonal).toBe(true);
    expect(p.available.find((a) => a.id === 'zucchini')).toMatchObject({ outOfSeason: true });
    expect(p.available.find((a) => a.id === 'mangoes')).toMatchObject({ imported: true });
  });
});
