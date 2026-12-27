// GET /stats: the Week screen's stats strip, from the household's own saved plans. Against the real Worker app with an
// in-memory database and a fixed clock. No network.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultHousehold, type Household } from '@provisions/shared';
import { API, OWNER, PARTNER, call, householdWith, setup, withCookie } from './testing/app';

// Wednesday 16 Dec 2026, 3pm in Toronto. The plan week is Sunday 13 Dec.
const NOW = '2026-12-16T20:00:00Z';
const CURRENT = '2026-12-13';

afterEach(() => {
  vi.useRealTimers();
});

function plan(weekOf: string, totalCost: number, meals: { id: string; day: string; slot: string; cuisine?: string }[]) {
  return JSON.stringify({
    weekOf,
    request: { weekOf, budget: 150, cravings: [], overrides: [], useItUp: false },
    meals: meals.map((m) => ({ ...m, name: m.id, eaters: [], ingredients: [], activeMinutes: 10, steps: [], tags: [] })),
    fixedMeals: [],
    list: [],
    stores: [],
    totalCost,
    fixedCost: 0,
    issues: [],
    attempts: 1,
    generatedAt: '2026-12-01T10:00:00.000Z',
    notes: '',
  });
}

function save(raw: Parameters<typeof householdWith>[0], hh: string, weekOf: string, data: string) {
  raw.prepare('INSERT INTO meal_plans (household_id, week_of, data, created_at) VALUES (?, ?, ?, ?)').run(hh, weekOf, data, '2026-12-01T10:00:00.000Z');
}

describe('GET /stats', () => {
  it('returns 401 without a session', async () => {
    const { env } = await setup();
    const res = await call(`${API}/stats`, {}, env);
    expect(res.status).toBe(401);
  });

  it('counts this month and the earlier planned weeks, and never another household', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    const ctx = await setup([OWNER, PARTNER], { ALLOWED_EMAILS: `${OWNER},${PARTNER}` });
    const doc: Household = { ...defaultHousehold(), people: [{ id: 'ann', name: 'Ann', dietTags: [], allergies: [] }] };
    const hh = await householdWith(ctx.raw, ctx.env, ctx.cookies[OWNER]!, OWNER, doc);

    save(ctx.raw, hh, CURRENT, plan(CURRENT, 90, [
      { id: 'a', day: 'sun', slot: 'lunch', cuisine: 'thai' },
      { id: 'b', day: 'thu', slot: 'dinner', cuisine: 'mexican' },
    ]));
    save(ctx.raw, hh, '2026-12-06', plan('2026-12-06', 120, [{ id: 'c', day: 'sun', slot: 'dinner', cuisine: 'thai' }]));
    save(ctx.raw, hh, '2026-11-29', plan('2026-11-29', 180, []));

    // A plan of the partner's own household is not read.
    const other = await householdWith(ctx.raw, ctx.env, ctx.cookies[PARTNER]!, PARTNER, { ...defaultHousehold(), people: [] });
    expect(other).not.toBe(hh);
    save(ctx.raw, other, '2026-12-06', plan('2026-12-06', 900, [{ id: 'z', day: 'sun', slot: 'dinner', cuisine: 'thai' }]));

    const res = await call(`${API}/stats`, withCookie(ctx.cookies[OWNER]!), ctx.env);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = (await res.json()) as {
      today: string;
      month: { cooked: number; cuisines: { key: string; count: number }[] };
      weeks: { weekOf: string }[];
      average: { spent: number; budget: number } | null;
    };
    expect(body.today).toBe('2026-12-16');
    expect(body.month.cooked).toBe(2);
    // Thai twice: this week's Sunday lunch and the Dec 6 dinner. The Thursday dinner is still to come.
    expect(body.month.cuisines).toEqual([{ key: 'thai', count: 2 }]);
    expect(body.weeks.map((w) => w.weekOf)).toEqual(['2026-12-06', '2026-11-29']);
    expect(body.average).toEqual({ spent: 150, budget: 150 });
  });

  it('answers with empty stats for a household with no plans', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    const ctx = await setup([OWNER]);
    await householdWith(ctx.raw, ctx.env, ctx.cookies[OWNER]!, OWNER, defaultHousehold());
    const res = await call(`${API}/stats`, withCookie(ctx.cookies[OWNER]!), ctx.env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { month: { cooked: number; cuisines: unknown[] }; weeks: unknown[]; average: unknown };
    expect(body).toMatchObject({ month: { cooked: 0, cuisines: [] }, weeks: [], average: null });
  });
});
