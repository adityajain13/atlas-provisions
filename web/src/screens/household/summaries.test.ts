import { describe, expect, it } from 'vitest';
import { CUISINES, defaultHousehold, type CuisineLevel, type Household } from '@provisions/shared';
import {
  foodSummary,
  groupSummaries,
  householdSummary,
  kitchenSummary,
  peopleSummary,
  shoppingSummary,
} from './summaries';

const person = (id: string, name: string) => ({ id, name, dietTags: [], allergies: [] });
const store = (id: string, name: string, enabled: boolean) => ({ id, name, enabled, priceMatches: true });

/** Every cuisine set, so the app's defaults do not fill in the ones a test leaves out. */
function cuisinesAt(level: CuisineLevel, overrides: Record<string, CuisineLevel> = {}): Record<string, CuisineLevel> {
  return Object.fromEntries(CUISINES.map((c) => [c.key, overrides[c.key] ?? level]));
}

function base(patch: Partial<Household>): Household {
  return { ...defaultHousehold(), ...patch };
}

describe('peopleSummary', () => {
  it('names two people, prep day included', () => {
    const h = base({ people: [person('a', 'Riley'), person('b', 'Sam')], prepDay: 'sun', fixedMeals: [] });
    expect(peopleSummary(h)).toBe('2 people · Riley, Sam · prep on Sundays');
  });

  it('omits the prep part when there is no prep day', () => {
    const h = base({ people: [person('a', 'Riley'), person('b', 'Sam')], prepDay: null });
    expect(peopleSummary(h)).toBe('2 people · Riley, Sam');
  });

  it('uses the singular for one person and counts the rest past two names', () => {
    const one = base({ people: [person('a', 'Riley')], prepDay: null });
    expect(peopleSummary(one)).toBe('1 person · Riley');
    const four = base({
      people: ['Riley', 'Sam', 'Ann', 'Joe'].map((n, i) => person(String(i), n)),
      prepDay: null,
    });
    expect(peopleSummary(four)).toBe('4 people · Riley, Sam +2');
  });

  it('adds the active fixed meal count only from three up', () => {
    const meal = (id: string, active: boolean) => ({
      id,
      name: id,
      personIds: [],
      days: [],
      slot: 'dinner' as const,
      ingredients: [],
      active,
    });
    const two = base({ people: [], prepDay: null, fixedMeals: [meal('a', true), meal('b', true)] });
    expect(peopleSummary(two)).not.toContain('fixed');
    const three = base({
      people: [],
      prepDay: null,
      fixedMeals: [meal('a', true), meal('b', true), meal('c', true), meal('d', false)],
    });
    expect(peopleSummary(three)).toBe('No people yet · 3 fixed meals');
  });
});

describe('shoppingSummary', () => {
  it('gives the store count, the first store and the budget', () => {
    const h = base({
      stores: [store('nf', 'No Frills', true), store('fc', 'FreshCo', true), store('w', 'Walmart', false)],
      defaultBudget: 180,
    });
    expect(shoppingSummary(h)).toBe('2 stores · No Frills first · $180 a week');
  });

  it('reads a missing store list and a missing budget plainly', () => {
    expect(shoppingSummary(base({ stores: [], defaultBudget: 180 }))).toBe('No stores yet');
    expect(shoppingSummary(base({ stores: [store('nf', 'No Frills', true)], defaultBudget: 0 }))).toBe(
      '1 store · No Frills first · No budget set',
    );
  });

  it('says when every store is off, and keeps cents out of whole budgets', () => {
    const h = base({ stores: [store('nf', 'No Frills', false)], defaultBudget: 99.5 });
    expect(shoppingSummary(h)).toBe('No stores on · $99.50 a week');
  });
});

describe('foodSummary', () => {
  it('names up to two cuisines eaten often and counts never-buy rules', () => {
    const h = base({
      cuisines: cuisinesAt('rarely', { indian: 'often', thai: 'often', italian: 'often' }),
      itemRules: [
        { id: '1', name: 'soda', rule: 'never' },
        { id: '2', name: 'milk', rule: 'always' },
        { id: '3', name: 'chips', rule: 'never' },
      ],
    });
    expect(foodSummary(h)).toBe('Indian, Italian often · 2 never-buy rules');
  });

  it('adds detailed steps only when the household wants them', () => {
    expect(foodSummary(base({ cuisines: cuisinesAt('sometimes'), recipeDetail: 'short' }))).toBe('No favourite cuisines · No never-buy rules');
    expect(foodSummary(base({ cuisines: cuisinesAt('sometimes'), recipeDetail: 'detailed' }))).toBe(
      'No favourite cuisines · No never-buy rules · detailed steps',
    );
  });

  it('handles no favourites and one rule', () => {
    const h = base({
      cuisines: cuisinesAt('sometimes'),
      itemRules: [{ id: '1', name: 'soda', rule: 'never' }],
    });
    expect(foodSummary(h)).toBe('No favourite cuisines · 1 never-buy rule');
  });
});

describe('kitchenSummary', () => {
  it('counts spices and owned tools', () => {
    const h = base({
      onHand: ['a', 'b', 'c'],
      onHandCustom: ['chili oil', 'miso', 'tahini', 'sumac', 'zaatar'],
      equipment: [
        { id: '1', name: 'Pot', owned: true, builtin: true },
        { id: '2', name: 'Wok', owned: false, builtin: false },
        { id: '3', name: 'Knife', owned: true, builtin: true },
      ],
    });
    expect(kitchenSummary(h)).toBe('8 spices · 2 tools');
  });

  it('uses singulars for one of each', () => {
    const h = base({ onHand: ['a'], onHandCustom: [], equipment: [{ id: '1', name: 'Pot', owned: true, builtin: true }] });
    expect(kitchenSummary(h)).toBe('1 spice · 1 tool');
  });
});

describe('householdSummary and groupSummaries', () => {
  it('shows members, and invites only when there are some', () => {
    const member = { email: 'a@x.ca', role: 'owner' as const, joinedAt: '2026-01-01' };
    expect(householdSummary({ members: [member, member], invites: [] })).toBe('2 members');
    expect(householdSummary({ members: [member], invites: [{ email: 'b@x.ca', createdAt: '2026-01-02' }] })).toBe(
      '1 member · 1 invite',
    );
    expect(householdSummary(null)).toBe('');
  });

  it('leaves a summary empty while its data is not loaded', () => {
    const all = groupSummaries(null, null);
    expect(all).toEqual({ people: '', shopping: '', food: '', kitchen: '', household: '' });
  });

  it('keys every group in the page order', () => {
    const h = base({ people: [person('a', 'Riley')], prepDay: null });
    expect(Object.keys(groupSummaries(h, null))).toEqual(['people', 'shopping', 'food', 'kitchen', 'household']);
  });
});

describe('peopleSummary with cook once', () => {
  it('appends the cook-once part to the one line', () => {
    const h = base({
      people: [person('a', 'Riley'), person('b', 'Sam')],
      prepDay: 'sun',
      fixedMeals: [],
      batchMeals: [{ slot: 'lunch', days: ['mon', 'tue', 'wed', 'thu', 'fri'] }],
    });
    expect(peopleSummary(h)).toBe('2 people · Riley, Sam · prep on Sundays · weekday lunches cooked once');
  });

  it('leaves the summary as it was when nothing is cooked once', () => {
    const h = base({ people: [person('a', 'Riley')], prepDay: null, fixedMeals: [], batchMeals: [] });
    expect(peopleSummary(h)).toBe('1 person · Riley');
  });
});
