import { describe, expect, it } from 'vitest';
import { planStats, STATS_WEEKS } from './stats';
import type { MealPlan } from './plan';
import type { WeekStatuses } from './mealStatus';

type Stub = { id: string; day: string; slot: string; cuisine?: string; usesLeftoversFrom?: string; tags?: string[] };
function plan(weekOf: string, meals: Stub[], totalCost = 100, budget = 150, fixed: Stub[] = []): MealPlan {
  return {
    weekOf,
    totalCost,
    request: { budget },
    meals: meals.map((m) => ({ tags: [], ...m })),
    fixedMeals: fixed,
  } as unknown as MealPlan;
}

// Wednesday 16 Dec 2026, 3pm in Toronto: lunch has been served, dinner has not.
const NOW = new Date('2026-12-16T20:00:00Z');
const TODAY = '2026-12-16';
const CURRENT = '2026-12-13';

describe('planStats: meals cooked this month', () => {
  it('counts past meals with no status, not leftovers, not the future, and not last month', () => {
    const plans = [
      plan(CURRENT, [
        { id: 'a', day: 'sun', slot: 'lunch', cuisine: 'thai' },
        { id: 'b', day: 'mon', slot: 'dinner', cuisine: 'indian' },
        { id: 'c', day: 'tue', slot: 'dinner', cuisine: 'thai' },
        { id: 'd', day: 'wed', slot: 'lunch', cuisine: 'italian' },
        { id: 'e', day: 'wed', slot: 'dinner', cuisine: 'mexican' },
        { id: 'f', day: 'thu', slot: 'dinner', cuisine: 'mexican' },
        { id: 'g', day: 'tue', slot: 'lunch', cuisine: 'thai', usesLeftoversFrom: 'c' },
        { id: 'k', day: 'wed', slot: 'lunch', cuisine: 'thai', tags: ['Leftovers'] },
      ]),
      plan('2026-12-06', [{ id: 'h', day: 'sun', slot: 'dinner', cuisine: 'thai' }]),
      plan('2026-11-29', [
        { id: 'i', day: 'sun', slot: 'dinner', cuisine: 'korean' },
        { id: 'j', day: 'tue', slot: 'dinner', cuisine: 'korean' },
      ]),
    ];
    const statuses: WeekStatuses = { [CURRENT]: { b: { status: 'skipped' } } };
    const stats = planStats(plans, statuses, TODAY, CURRENT, NOW);
    expect(stats.month.start).toBe('2026-12-01');
    // a (sun lunch), c (tue dinner), d (wed lunch) and the Dec 6 dinner h. The Nov 29 week's Dec 1 dinner j counts, i does not.
    expect(stats.month.cooked).toBe(5);
    expect(stats.month.cuisines).toEqual([
      { key: 'thai', count: 3 },
      { key: 'italian', count: 1 },
      { key: 'korean', count: 1 },
    ]);
  });

  it('ties in the cuisine list go to the cuisine that comes first in the list', () => {
    const plans = [
      plan(CURRENT, [
        { id: 'a', day: 'sun', slot: 'lunch', cuisine: 'thai' },
        { id: 'b', day: 'mon', slot: 'lunch', cuisine: 'indian' },
      ]),
    ];
    const stats = planStats(plans, {}, TODAY, CURRENT, NOW);
    expect(stats.month.cuisines.map((c) => c.key)).toEqual(['indian', 'thai']);
  });

  it('counts a fixed meal that has passed, with no cuisine', () => {
    const plans = [plan(CURRENT, [], 100, 150, [{ id: 'fx@sun-dinner', day: 'sun', slot: 'dinner' } as never])];
    const stats = planStats(plans, {}, TODAY, CURRENT, NOW);
    expect(stats.month.cooked).toBe(1);
    expect(stats.month.cuisines).toEqual([]);
  });
});

describe('planStats: spending over the last planned weeks', () => {
  it('averages the spend and budget of up to four earlier planned weeks, newest first', () => {
    const plans = [
      plan(CURRENT, [], 999),
      plan('2026-12-06', [], 120),
      plan('2026-11-29', [], 170),
      plan('2026-11-22', [], 140),
      plan('2026-11-15', [], 100),
      plan('2026-11-08', [], 900),
    ];
    const stats = planStats(plans, {}, TODAY, CURRENT, NOW);
    expect(STATS_WEEKS).toBe(4);
    expect(stats.weeks.map((w) => w.weekOf)).toEqual(['2026-12-06', '2026-11-29', '2026-11-22', '2026-11-15']);
    expect(stats.average).toEqual({ spent: 132.5, budget: 150 });
  });

  it('has no average when no earlier week has a plan', () => {
    const stats = planStats([plan(CURRENT, [], 80)], {}, TODAY, CURRENT, NOW);
    expect(stats.weeks).toEqual([]);
    expect(stats.average).toBeNull();
  });

  it('rounds the average to cents', () => {
    const plans = [plan('2026-12-06', [], 100), plan('2026-11-29', [], 100), plan('2026-11-22', [], 101)];
    const stats = planStats(plans, {}, TODAY, CURRENT, NOW);
    expect(stats.average?.spent).toBe(100.33);
  });
});
