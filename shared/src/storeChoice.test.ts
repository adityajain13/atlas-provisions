// Store choice beyond the cheapest total: the ranked 'prefer' mode, pins to a store, and receipt estimates.
import { describe, expect, it } from 'vitest';
import { HouseholdSchema, ItemRuleSchema, defaultHousehold, type Household } from './index';
import { DEFAULT_STORE_PREFERENCE } from './stores';
import { estimateOffers, collectOffers, type Offer } from './offers';
import { assignStores, buildList, pickOffer, pinsOf, subsetsCached, subsetsUpTo, validate, type ValidateContext } from './validate';
import { INGREDIENTS } from './catalog';
import type { FixedCost } from './fixed';
import type { ItemRule } from './index';
import type { ListItem, MealPlan, PlannedMeal } from './plan';
import type { Deal } from './scoring';

const NO_FIXED: FixedCost = { cost: 0, listItems: [], macrosByPerson: {}, leftovers: [], needs: [], issues: [] };

function deal(ingredientId: string, store: string, pricePerUnit: number, packQty = 1): Deal {
  return { ingredientId, store, pricePerUnit, packQty, packPrice: pricePerUnit * packQty, discountPct: 0, baseline: pricePerUnit, validTo: '2026-11-18', score: 0 };
}

/** One meal that needs the given ingredients, in kg. */
function meal(ingredients: { id: string; qty: number }[]): PlannedMeal[] {
  return [
    {
      id: 'm1',
      day: 'mon',
      slot: 'dinner',
      name: 'Test dinner',
      eaters: ['ann'],
      ingredients: ingredients.map((i) => ({ ingredientId: i.id, qty: i.qty, unit: 'kg' as const })),
      activeMinutes: 10,
      steps: [],
      tags: [],
    },
  ];
}

const totalOf = (list: ListItem[]) => list.reduce((s, i) => s + i.total, 0);
const storeOf = (list: ListItem[], id: string) => list.find((i) => i.ingredientId === id)?.store;

describe('buildList: prefer mode (ranked stores)', () => {
  // broccoli: A $5, B $3. spinach: A $1, B $4. One kg each. A is ranked first.
  const deals = [deal('broccoli', 'A', 5), deal('broccoli', 'B', 3), deal('spinach', 'A', 1), deal('spinach', 'B', 4)];
  const both = meal([{ id: 'broccoli', qty: 1 }, { id: 'spinach', qty: 1 }]);

  it('keeps the top-ranked store when the cheaper one saves less than minSaving', () => {
    // Cheapest split is broccoli at B and spinach at A: $4. Switching broccoli to B saves $2 across the list, under $3.
    const cheapest = buildList(both, NO_FIXED, deals, [], ['A', 'B'], 2);
    expect(totalOf(cheapest)).toBe(4);
    const prefer = buildList(both, NO_FIXED, deals, [], ['A', 'B'], 2, [], [], {
      preference: { mode: 'prefer', minSaving: 3 },
    });
    expect(new Set(prefer.map((i) => i.store))).toEqual(new Set(['A']));
    expect(totalOf(prefer)).toBe(6);
  });

  it('switches to a lower-ranked store when it saves at least minSaving, exactly at the boundary included', () => {
    const exact = [deal('broccoli', 'A', 7), deal('broccoli', 'B', 4)];
    const list = buildList(meal([{ id: 'broccoli', qty: 1 }]), NO_FIXED, exact, [], ['A', 'B'], 2, [], [], {
      preference: { mode: 'prefer', minSaving: 3 },
    });
    expect(list[0]).toMatchObject({ store: 'B', total: 4 });
  });

  it('does not switch a dear item when the saving is just under minSaving', () => {
    // $20 item: the threshold is min($3, 25% of $20 = $5) = $3, and the saving is $2.99.
    const under = [deal('broccoli', 'A', 20), deal('broccoli', 'B', 17.01)];
    const list = buildList(meal([{ id: 'broccoli', qty: 1 }]), NO_FIXED, under, [], ['A', 'B'], 2, [], [], {
      preference: { mode: 'prefer', minSaving: 3 },
    });
    expect(list[0]!.store).toBe('A');
  });

  it('with minSaving 0 is the same as the cheapest mode on this list', () => {
    const cheapest = buildList(both, NO_FIXED, deals, [], ['A', 'B'], 2);
    const prefer = buildList(both, NO_FIXED, deals, [], ['A', 'B'], 2, [], [], { preference: { mode: 'prefer', minSaving: 0 } });
    expect(prefer.map((i) => [i.ingredientId, i.store])).toEqual(cheapest.map((i) => [i.ingredientId, i.store]));
  });

  it('gives a near tie to the store ranked first, whichever order the stores are in', () => {
    const ab = buildList(both, NO_FIXED, deals, [], ['A', 'B'], 1, [], [], { preference: { mode: 'prefer', minSaving: 3 } });
    const ba = buildList(both, NO_FIXED, deals, [], ['B', 'A'], 1, [], [], { preference: { mode: 'prefer', minSaving: 3 } });
    expect(new Set(ab.map((i) => i.store))).toEqual(new Set(['A']));
    expect(new Set(ba.map((i) => i.store))).toEqual(new Set(['B']));
  });

  it('keeps the cheapest mode for the same list, so the store order does not matter there', () => {
    const list = buildList(both, NO_FIXED, deals, [], ['B', 'A'], 2, [], [], { preference: { mode: 'cheapest', minSaving: 3 } });
    expect(totalOf(list)).toBe(4);
  });

  it('takes a saving on one item when it is large enough, and keeps the rest at the preferred store', () => {
    const d = [deal('broccoli', 'A', 5), deal('broccoli', 'B', 1), deal('spinach', 'A', 1), deal('spinach', 'B', 1.5)];
    const list = buildList(both, NO_FIXED, d, [], ['A', 'B'], 2, [], [], { preference: { mode: 'prefer', minSaving: 3 } });
    expect(storeOf(list, 'broccoli')).toBe('B');
    expect(storeOf(list, 'spinach')).toBe('A');
  });
});

describe('buildList: pins', () => {
  // broccoli: A $5, B $3. spinach: A $4, B $1.
  const deals = [deal('broccoli', 'A', 5), deal('broccoli', 'B', 3), deal('spinach', 'A', 4), deal('spinach', 'B', 1)];
  const both = meal([{ id: 'broccoli', qty: 1 }, { id: 'spinach', qty: 1 }]);

  it('buys a pinned item at its store, even when another enabled store is cheaper for it', () => {
    const list = buildList(both, NO_FIXED, deals, [], ['A', 'B'], 2, [], [], { pins: [{ ingredientId: 'broccoli', store: 'A' }] });
    expect(storeOf(list, 'broccoli')).toBe('A');
    expect(list.find((i) => i.ingredientId === 'broccoli')).toMatchObject({ pinned: true, total: 5 });
    expect(storeOf(list, 'spinach')).toBe('B');
  });

  it('counts the pinned store toward the store limit', () => {
    const list = buildList(both, NO_FIXED, deals, [], ['A', 'B'], 1, [], [], { pins: [{ ingredientId: 'broccoli', store: 'A' }] });
    expect(new Set(list.map((i) => i.store))).toEqual(new Set(['A']));
    expect(totalOf(list)).toBe(9);
  });

  it('lists a pinned item with no known price under its store, with the quantity and priceUnknown', () => {
    const list = buildList(meal([{ id: 'eggs-large', qty: 0.7 }]), NO_FIXED, [], [], ['A', 'B'], 2, [], [], {
      pins: [{ ingredientId: 'eggs-large', store: 'B' }],
    });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ store: 'B', pinned: true, priceUnknown: true, total: 0, needed: 0.7 });
  });

  it('prices a pinned item from a receipt estimate when no flyer prices its store', () => {
    const est: Offer[] = [{ ingredientId: 'broccoli', store: 'A', pricePerUnit: 5, packQty: 1, packPrice: 5, estimate: { basis: 'receipt', date: '2026-10-28' } }];
    const list = buildList(meal([{ id: 'broccoli', qty: 1 }]), NO_FIXED, [deal('broccoli', 'B', 3)], [], ['A', 'B'], 2, [], [], {
      pins: [{ ingredientId: 'broccoli', store: 'A' }],
      estimates: est,
    });
    expect(list[0]).toMatchObject({ store: 'A', total: 5, estimate: { basis: 'receipt', date: '2026-10-28' } });
  });

  it('is ignored for a store that is not enabled, and validate reports it', () => {
    const list = buildList(both, NO_FIXED, deals, [], ['A', 'B'], 2, [], [], { pins: [{ ingredientId: 'broccoli', store: 'C' }] });
    expect(storeOf(list, 'broccoli')).toBe('B');
    expect(list.find((i) => i.ingredientId === 'broccoli')!.pinned).toBeUndefined();
  });

  it('does nothing for an ingredient that is not on the list', () => {
    const list = buildList(both, NO_FIXED, deals, [], ['A', 'B'], 2, [], [], { pins: [{ ingredientId: 'eggs-large', store: 'A' }] });
    expect(list.some((i) => i.ingredientId === 'eggs-large')).toBe(false);
  });
});

describe('pinsOf', () => {
  it('takes always-buy rules with a store, and pin rules, once per ingredient', () => {
    const rules: ItemRule[] = [
      { id: '1', name: 'eggs', rule: 'always', store: 'Costco' },
      { id: '2', name: 'eggs', rule: 'pin', store: 'Walmart', ingredientId: 'eggs-large' },
      { id: '3', name: 'milk', rule: 'always' },
      { id: '4', name: 'bananas', rule: 'pin', store: 'Costco', ingredientId: 'bananas' },
      { id: '5', name: 'beef', rule: 'never', store: 'Costco' },
    ];
    expect(pinsOf(rules)).toEqual([
      { ingredientId: 'eggs-large', store: 'Costco' },
      { ingredientId: 'bananas', store: 'Costco' },
    ]);
  });

  it('leaves out a rule that names no catalogue ingredient', () => {
    expect(pinsOf([{ id: '1', name: 'zzz unknown thing', rule: 'pin', store: 'A' }])).toEqual([]);
  });
});

describe('estimateOffers and collectOffers', () => {
  it('keeps the most recent receipt price per ingredient and store, inside the window', () => {
    const offers = estimateOffers(
      [
        { ingredientId: 'canned-tuna', store: 'Loblaws', date: '2026-10-01', pricePerUnit: 2.1 },
        { ingredientId: 'canned-tuna', store: 'Loblaws', date: '2026-10-28', pricePerUnit: 2.39 },
        { ingredientId: 'canned-tuna', store: 'Loblaws', date: '2026-07-01', pricePerUnit: 9 },
        { ingredientId: 'canned-tuna', store: 'Metro', date: '2026-10-30', pricePerUnit: 2.5, packQty: 1 },
      ],
      '2026-08-01',
      '2026-11-05',
    );
    const loblaws = offers.find((o) => o.store === 'Loblaws')!;
    expect(loblaws).toMatchObject({ pricePerUnit: 2.39, packQty: 1, packPrice: 2.39, estimate: { basis: 'receipt', date: '2026-10-28' } });
    expect(offers.find((o) => o.store === 'Metro')).toBeDefined();
    expect(offers).toHaveLength(2);
  });

  it('prices a weight pack as bought: the pack size times the price per base unit', () => {
    const [o] = estimateOffers([{ ingredientId: 'chicken-breast-boneless', store: 'Loblaws', date: '2026-10-28', pricePerUnit: 6.5833, packQty: 0.84 }], '2026-08-01', '2026-11-05');
    expect(o).toMatchObject({ packQty: 0.84 });
    expect(o!.packPrice).toBeCloseTo(5.53, 2);
  });

  it('drops a row with a price of zero or less, and one outside the window', () => {
    expect(
      estimateOffers([{ ingredientId: 'canned-tuna', store: 'Loblaws', date: '2026-10-28', pricePerUnit: 0 }], '2026-08-01', '2026-11-05'),
    ).toEqual([]);
  });

  it('uses a receipt estimate only where no flyer prices that store, even when the flyer is dearer', () => {
    const est: Offer[] = [
      { ingredientId: 'broccoli', store: 'A', pricePerUnit: 1, packQty: 1, packPrice: 1, estimate: { basis: 'receipt', date: '2026-10-28' } },
      { ingredientId: 'broccoli', store: 'B', pricePerUnit: 1, packQty: 1, packPrice: 1, estimate: { basis: 'receipt', date: '2026-10-28' } },
    ];
    const offers = collectOffers([deal('broccoli', 'A', 5)], [], () => true, est).get('broccoli')!;
    expect(offers.find((o) => o.store === 'A')).toMatchObject({ pricePerUnit: 5 });
    expect(offers.find((o) => o.store === 'A')!.estimate).toBeUndefined();
    expect(offers.find((o) => o.store === 'B')!.estimate).toEqual({ basis: 'receipt', date: '2026-10-28' });
  });

  it('lets an estimate win the store choice when it is the cheapest', () => {
    const est: Offer[] = [{ ingredientId: 'broccoli', store: 'B', pricePerUnit: 2, packQty: 1, packPrice: 2, estimate: { basis: 'receipt', date: '2026-10-28' } }];
    const list = buildList(meal([{ id: 'broccoli', qty: 1 }]), NO_FIXED, [deal('broccoli', 'A', 5)], [], ['A', 'B'], 1, [], [], { estimates: est });
    expect(list[0]).toMatchObject({ store: 'B', total: 2, estimate: { basis: 'receipt', date: '2026-10-28' } });
  });
});

describe('validate: pins', () => {
  const broccoli = INGREDIENTS.find((i) => i.id === 'broccoli')!;

  function planWith(list: ListItem[]): MealPlan {
    return {
      weekOf: '2026-11-08',
      request: { weekOf: '2026-11-08', budget: 150, cravings: [], overrides: [], useItUp: false },
      meals: [],
      fixedMeals: [],
      list,
      stores: [],
      totalCost: 0,
      fixedCost: 0,
      issues: [],
      attempts: 0,
      generatedAt: '2026-11-05T00:00:00Z',
      notes: '',
    };
  }

  function ctxWith(household: Household): ValidateContext {
    return {
      household,
      cells: [],
      fixed: NO_FIXED,
      available: new Set(),
      neverBuy: new Set(),
      recentDinnerNames: [],
    };
  }

  function householdWith(stores: { name: string; enabled: boolean }[], rules: ItemRule[], maxStores = 2): Household {
    const h = defaultHousehold();
    return {
      ...h,
      maxStores,
      stores: stores.map((s) => ({ id: s.name.toLowerCase(), name: s.name, enabled: s.enabled, priceMatches: false })),
      itemRules: rules,
    };
  }

  const item = (ingredientId: string, store: string, name: string): ListItem => ({
    ingredientId,
    name,
    category: 'produce',
    store,
    packs: 1,
    packQty: 1,
    packPrice: 5,
    total: 5,
    usedIn: ['m1'],
    pinned: true,
  });

  it('warns when a pinned store is turned off', () => {
    const h = householdWith([{ name: 'Costco', enabled: false }, { name: 'Walmart', enabled: true }], [
      { id: 'r1', name: 'broccoli', rule: 'pin', store: 'Costco', ingredientId: broccoli.id },
    ]);
    const issues = validate(planWith([item(broccoli.id, 'Walmart', 'Broccoli')]), ctxWith(h)).filter((i) => i.check === 'pin');
    expect(issues).toEqual([
      expect.objectContaining({ severity: 'warning', message: 'Broccoli is pinned to Costco, which is turned off. Turn Costco on, or remove the pin.' }),
    ]);
  });

  it('warns when the pins name more stores than the household allows', () => {
    const h = householdWith(
      [{ name: 'A', enabled: true }, { name: 'B', enabled: true }, { name: 'C', enabled: true }],
      [
        { id: 'r1', name: 'x', rule: 'pin', store: 'A', ingredientId: broccoli.id },
        { id: 'r2', name: 'y', rule: 'pin', store: 'B', ingredientId: 'spinach' },
        { id: 'r3', name: 'z', rule: 'pin', store: 'C', ingredientId: 'eggs-large' },
      ],
      2,
    );
    const list = [item(broccoli.id, 'A', 'Broccoli'), item('spinach', 'B', 'Spinach'), item('eggs-large', 'C', 'Eggs')];
    const issues = validate(planWith(list), ctxWith(h)).filter((i) => i.check === 'pin');
    expect(issues.map((i) => i.message)).toEqual(['Pins use 3 stores, more than your limit of 2. Remove a pin, or raise the limit.']);
  });

  it('says nothing when every pin is followed', () => {
    const h = householdWith([{ name: 'Costco', enabled: true }], [{ id: 'r1', name: 'broccoli', rule: 'pin', store: 'Costco', ingredientId: broccoli.id }]);
    expect(validate(planWith([item(broccoli.id, 'Costco', 'Broccoli')]), ctxWith(h)).filter((i) => i.check === 'pin')).toEqual([]);
  });
});

describe('household schema: store preference and pins', () => {
  it('gives a household stored before store preferences the default', () => {
    const { storePreference: _unused, ...old } = defaultHousehold();
    const parsed = HouseholdSchema.parse(old);
    expect(parsed.storePreference).toEqual(DEFAULT_STORE_PREFERENCE);
  });

  it('keeps a saved preference, and refuses a saving outside 0 to 50', () => {
    const base = defaultHousehold();
    expect(HouseholdSchema.parse({ ...base, storePreference: { mode: 'cheapest', minSaving: 0 } }).storePreference).toEqual({ mode: 'cheapest', minSaving: 0 });
    expect(HouseholdSchema.safeParse({ ...base, storePreference: { mode: 'prefer', minSaving: 51 } }).success).toBe(false);
    expect(HouseholdSchema.safeParse({ ...base, storePreference: { mode: 'prefer', minSaving: -1 } }).success).toBe(false);
  });

  it('accepts a pin rule and an always-buy rule with a store, and older rules without them', () => {
    expect(ItemRuleSchema.safeParse({ id: '1', name: 'eggs', rule: 'pin', store: 'Costco', ingredientId: 'eggs-large' }).success).toBe(true);
    expect(ItemRuleSchema.safeParse({ id: '2', name: 'milk', rule: 'always', store: 'Costco' }).success).toBe(true);
    expect(ItemRuleSchema.safeParse({ id: '3', name: 'milk', rule: 'always' }).success).toBe(true);
    expect(ItemRuleSchema.safeParse({ id: '4', name: 'milk', rule: 'sometimes' }).success).toBe(false);
  });
});

describe('assignStores: memoised subsets match the walk', () => {
  // mulberry32, seeded, so the random cases are the same on every run.
  let state = 7;
  const rand = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const shuffle = <T,>(xs: T[]): T[] => {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  const STORES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const INGS = ['i1', 'i2', 'i3', 'i4'];
  const CHEAPEST_PREF = { mode: 'cheapest' as const, minSaving: 0 };
  const PREFER_PREF = { mode: 'prefer' as const, minSaving: 2 };

  /** A random store set in random order, offers that sometimes skip a store, and whole-dollar prices so ties happen. */
  function randomCase() {
    const stores = shuffle(STORES).slice(0, 2 + Math.floor(rand() * 5));
    const offers = new Map<string, Offer[]>();
    for (const id of INGS) {
      const list: Offer[] = [];
      for (const store of stores) {
        if (rand() < 0.3) continue;
        const packQty = 1 + Math.floor(rand() * 2);
        const pricePerUnit = 1 + Math.floor(rand() * 8);
        list.push({ ingredientId: id, store, pricePerUnit, packQty, packPrice: pricePerUnit * packQty });
      }
      if (list.length > 0) offers.set(id, list);
    }
    const ids = [...offers.keys()].filter(() => rand() < 0.8);
    const qty = new Map(ids.map((id) => [id, 1 + Math.floor(rand() * 3)] as const));
    const required = rand() < 0.5 ? [] : [stores[Math.floor(rand() * stores.length)]!];
    const maxStores = 1 + Math.floor(rand() * 3);
    return { ids, qty, offers, stores, maxStores, required };
  }

  it('gives the same picks as the un-memoised walk, with and without required stores', () => {
    for (let trial = 0; trial < 300; trial++) {
      const c = randomCase();
      for (const pref of [CHEAPEST_PREF, PREFER_PREF]) {
        const memo = assignStores(c.ids, c.qty, c.offers, c.stores, c.maxStores, pref, c.required);
        const walk = assignStores(c.ids, c.qty, c.offers, c.stores, c.maxStores, pref, c.required, subsetsUpTo);
        expect([...memo]).toEqual([...walk]);
      }
    }
  });

  it('lists the same subsets, in the same order, for any input order', () => {
    for (let trial = 0; trial < 60; trial++) {
      const items = shuffle(STORES).slice(0, 1 + Math.floor(rand() * STORES.length));
      for (const k of [1, 2, 3, 4]) expect(subsetsCached(items, k)).toEqual(subsetsUpTo(items, k));
    }
  });

  it('stays correct when the cache fills and is cleared', () => {
    // Every 3-store set of ten letters at two sizes: 240 keys, more than the cache holds.
    const letters = 'ABCDEFGHIJ'.split('');
    for (let i = 0; i < 10; i++)
      for (let j = i + 1; j < 10; j++)
        for (let k = j + 1; k < 10; k++)
          for (const size of [2, 3]) {
            const input = shuffle([letters[i]!, letters[j]!, letters[k]!]);
            expect(subsetsCached(input, size)).toEqual(subsetsUpTo(input, size));
          }
  });
});

describe('pickOffer: prefer mode saves the lesser of minSaving and a quarter of the item price', () => {
  // One pack of one unit each, so the pack price is the cost. T is ranked first.
  const offer = (store: string, price: number): Offer => ({ ingredientId: 'x', store, pricePerUnit: price, packQty: 1, packPrice: price });
  const pick = (t: number, w: number, minSaving = 3) =>
    pickOffer([offer('T', t), offer('W', w)], 1, ['T', 'W'], { mode: 'prefer', minSaving })?.store;

  it('switches a $5 item to a store $1.30 cheaper (a quarter of $5 is $1.25)', () => {
    expect(pick(5, 3.7)).toBe('W');
  });

  it('keeps a $5 item when the saving is $1, under a quarter of its price', () => {
    expect(pick(5, 4)).toBe('T');
  });

  it('keeps a $20 item when the cheaper store saves only $2', () => {
    expect(pick(20, 18)).toBe('T');
  });

  it('switches a $20 item when the cheaper store saves $3, the full minSaving', () => {
    expect(pick(20, 17)).toBe('W');
  });

  it('switches at exactly a quarter of a cheap item when minSaving is larger than that', () => {
    expect(pick(4, 3, 50)).toBe('W');
  });

  it('is unchanged in cheapest mode: the lowest cost wins, whatever the ranking', () => {
    expect(pickOffer([offer('T', 5), offer('W', 4)], 1, ['T', 'W'], { mode: 'cheapest', minSaving: 3 })?.store).toBe('W');
  });

  it('measures the saving on the packs bought, not per unit', () => {
    // Two units needed. T sells one unit at $2.50 ($5 for two). W sells a four-pack at $3.60, one pack covers both ($3.60).
    // Saving $1.40 against a $1.25 threshold (a quarter of $5): W.
    const t = offer('T', 2.5);
    const w = { ...offer('W', 3.6), packQty: 4 };
    expect(pickOffer([t, w], 2, ['T', 'W'], { mode: 'prefer', minSaving: 3 })?.store).toBe('W');
  });
});

describe('buildList: a cheap item moves to a cheaper store already on the trip', () => {
  it('sends a $5 item to the second store when that store is on the trip anyway and saves a quarter', () => {
    // Salmon is $10 cheaper at W, so W is on the trip. Broccoli is $5 at T and $3.70 at W: $1.30 saved, over a quarter.
    const deals = [deal('salmon-fillet', 'T', 30), deal('salmon-fillet', 'W', 20), deal('broccoli', 'T', 5), deal('broccoli', 'W', 3.7)];
    const list = buildList(meal([{ id: 'salmon-fillet', qty: 1 }, { id: 'broccoli', qty: 1 }]), NO_FIXED, deals, [], ['T', 'W'], 2, [], [], {
      preference: { mode: 'prefer', minSaving: 3 },
    });
    expect(storeOf(list, 'salmon-fillet')).toBe('W');
    expect(storeOf(list, 'broccoli')).toBe('W');
  });

  it('keeps the $5 item at the top store when the saving is under a quarter', () => {
    // Eggs are only sold at T, so both stores are on the trip.
    const deals = [deal('salmon-fillet', 'T', 30), deal('salmon-fillet', 'W', 20), deal('broccoli', 'T', 5), deal('broccoli', 'W', 4), deal('eggs-large', 'T', 4)];
    const list = buildList(meal([{ id: 'salmon-fillet', qty: 1 }, { id: 'broccoli', qty: 1 }, { id: 'eggs-large', qty: 1 }]), NO_FIXED, deals, [], ['T', 'W'], 2, [], [], {
      preference: { mode: 'prefer', minSaving: 3 },
    });
    expect(storeOf(list, 'broccoli')).toBe('T');
  });
});
