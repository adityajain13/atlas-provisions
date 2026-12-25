// A saved list from before LIST_VERSION is rebuilt on read for the current week, and POST /plan/:weekOf/relist rebuilds
// it on demand. Against the real Worker app with an in-memory database. No network, no Claude call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAYS, LIST_VERSION, SLOTS, defaultHousehold, expandWeek, type Household, type ListItem, type MealPlan, type PlanRequest } from '@provisions/shared';
import { API, OWNER, PARTNER, call, householdOf, householdWith, json, rows, setup } from './testing/app';
import type { DatabaseSync } from 'node:sqlite';

const H = API;
const SUNDAY = '2026-11-01'; // the current plan week while the clock is on 2026-11-05
const PAST = '2026-10-25';
const REQUEST: PlanRequest = { weekOf: SUNDAY, budget: 150, cravings: [], overrides: [], useItUp: false };
const PAST_REQUEST: PlanRequest = { ...REQUEST, weekOf: PAST };

function household(over: Partial<Household> = {}): Household {
  const people = [
    { id: 'ann', name: 'Ann', dietTags: [], allergies: [] },
    { id: 'ben', name: 'Ben', dietTags: [], allergies: [] },
  ];
  const schedule = Object.fromEntries(
    people.map((p) => [p.id, Object.fromEntries(DAYS.map((d) => [d, Object.fromEntries(SLOTS.map((s) => [s, true]))]))]),
  );
  const base = defaultHousehold();
  return {
    ...base,
    people,
    schedule,
    prepDay: null,
    postalCode: 'M5V 2T6',
    // One enabled store, so the flyer row below is the only price for eggs.
    stores: base.stores.map((s) => ({ ...s, enabled: s.name === 'No Frills' })),
    // A typed fixed meal: "Mystery sauce" is not in the catalogue, so it goes on the list as typed.
    fixedMeals: [
      { id: 'fm-sauce', name: 'Sauce night', personIds: ['ann'], days: ['wed'], slot: 'dinner', ingredients: [{ name: 'Mystery sauce', qty: 750, unit: 'g' }], active: true },
    ],
    ...over,
  };
}

/** A week stored the way a plan is: one meal per cell that no fixed meal takes. Mon dinner needs 21 eggs (1.75 cartons). */
function storedPlan(doc: Household, weekOf: string, over: Partial<MealPlan> = {}): MealPlan {
  const request = { ...REQUEST, weekOf };
  const meals = expandWeek(doc, request)
    .cells.filter((c) => c.fixedMealId === undefined)
    .map((c) => {
      const id = `${c.day}-${c.slot}`;
      const ingredients =
        id === 'mon-dinner'
          ? [{ ingredientId: 'eggs-large', qty: 21 / 12, unit: 'each' as const }]
          : id === 'tue-dinner'
            ? [{ ingredientId: 'milk-2-percent', qty: 1, unit: 'l' as const }]
            : [];
      return { id, day: c.day, slot: c.slot, name: `Meal ${id}`, eaters: [...c.eaters], ingredients, activeMinutes: 10, steps: ['Cook'], tags: [] };
    });
  // The list as the bug left it: 14 cartons of eggs for 21 eggs, and milk as it was.
  const staleList: ListItem[] = [
    { ingredientId: 'eggs-large', name: 'Large eggs', category: 'dairy', store: 'No Frills', packs: 14, packQty: 12, packPrice: 4.99, total: 69.86, usedIn: ['mon-dinner'] },
    { ingredientId: 'milk-2-percent', name: 'Milk 2%', category: 'dairy', store: 'Unpriced', packs: 0, packQty: 0, packPrice: 0, total: 0, usedIn: ['tue-dinner'], needed: 1 },
  ];
  return {
    weekOf,
    request,
    meals,
    fixedMeals: [],
    list: staleList,
    stores: ['No Frills'],
    totalCost: 69.86,
    fixedCost: 0,
    issues: [],
    attempts: 1,
    generatedAt: '2026-11-01T10:00:00.000Z',
    notes: 'saved',
    ...over,
  };
}

/** The plan as the Worker stored it before LIST_VERSION: no listVersion. Returns the stored JSON. */
function insertPlan(raw: DatabaseSync, hh: string, plan: MealPlan): string {
  const data = JSON.stringify(plan);
  raw.prepare('INSERT INTO meal_plans (household_id, week_of, data, created_at) VALUES (?, ?, ?, ?)').run(hh, plan.weekOf, data, plan.generatedAt);
  return data;
}

/** A flyer row for the household's postal code and store: a dozen of eggs at $4.99, valid for the week. */
function flyerEggs(raw: DatabaseSync) {
  raw
    .prepare(
      `INSERT INTO flyer_items (postal_code, id, store, raw_name, price_text, size_text, valid_from, valid_to, source, fetched_at)
       VALUES ('M5V2T6', 'eggs-1', 'No Frills', 'Large Eggs', '$4.99', '12 pk', '2026-10-29', '2026-11-04', 'flipp', 'now')`,
    )
    .run();
}

const fetchStub = () => vi.fn(async () => {
  throw new Error('no Claude call expected');
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-05T17:00:00Z'));
  vi.stubGlobal('fetch', fetchStub());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('GET /plan/:weekOf rebuilds a stale list for the current week', () => {
  it('rebuilds eggs to 2 cartons, stamps listVersion, keeps ticks and the typed item, and saves it', async () => {
    const { raw, env, cookies } = await setup([OWNER], { ANTHROPIC_API_KEY: 'test-key' });
    const doc = household();
    const hh = await householdWith(raw, env, cookies[OWNER]!, OWNER, doc);
    flyerEggs(raw);
    insertPlan(raw, hh, storedPlan(doc, SUNDAY));
    raw.prepare('INSERT INTO checks (household_id, week_of, kind, item_id, checked, updated_at, updated_by) VALUES (?, ?, ?, ?, 1, ?, ?)').run(hh, SUNDAY, 'list', 'eggs-large', 'now', OWNER);
    raw.prepare('INSERT INTO checks (household_id, week_of, kind, item_id, checked, updated_at, updated_by) VALUES (?, ?, ?, ?, 1, ?, ?)').run(hh, SUNDAY, 'list', 'milk-2-percent', 'now', OWNER);

    const res = await call(`${H}/plan/${SUNDAY}`, { headers: { cookie: cookies[OWNER]! } }, env);

    expect(res.status).toBe(200);
    const body = (await res.json()) as MealPlan & { statuses: unknown };
    expect(body.listVersion).toBe(LIST_VERSION);
    // 21 eggs is 1.75 cartons: two cartons, not fourteen.
    const eggs = body.list.find((i) => i.ingredientId === 'eggs-large');
    expect(eggs).toMatchObject({ store: 'No Frills', packs: 2, packQty: 1, total: 9.98 });
    // Meals are untouched.
    expect(body.meals).toHaveLength(storedPlan(doc, SUNDAY).meals.length);
    expect(body.meals.find((m) => m.id === 'mon-dinner')!.ingredients).toEqual([{ ingredientId: 'eggs-large', qty: 21 / 12, unit: 'each' }]);
    // The typed fixed-meal item is kept as typed.
    const custom = body.list.find((i) => i.custom);
    expect(custom).toMatchObject({ ingredientId: 'custom:mystery sauce|g', label: 'Mystery sauce', qtyText: '750 g', store: 'Unpriced' });
    // The rebuilt plan is saved, and the undo snapshot is not touched.
    const stored = rows<{ data: string; previous: string | null }>(raw, 'SELECT data, previous FROM meal_plans WHERE household_id = ? AND week_of = ?', hh, SUNDAY)[0]!;
    expect(JSON.parse(stored.data)).toMatchObject({ listVersion: LIST_VERSION });
    expect(stored.previous).toBeNull();
    // Ticks are keyed by ingredient id, so the ticks for items still on the list survive.
    const checks = await call(`${H}/checks/${SUNDAY}`, { headers: { cookie: cookies[OWNER]! } }, env);
    expect(await checks.json()).toMatchObject({ list: { 'eggs-large': true, 'milk-2-percent': true } });
  });

  it('keeps a stored plan as it is when the rebuild fails', async () => {
    const { raw, env, cookies } = await setup([OWNER], { ANTHROPIC_API_KEY: 'test-key' });
    const doc = household();
    const hh = await householdWith(raw, env, cookies[OWNER]!, OWNER, doc);
    const data = insertPlan(raw, hh, storedPlan(doc, SUNDAY));
    // A household document that does not parse, so the rebuild throws while it loads the household.
    raw.prepare('UPDATE households SET data = ? WHERE id = ?').run('{not json', hh);

    const res = await call(`${H}/plan/${SUNDAY}`, { headers: { cookie: cookies[OWNER]! } }, env);

    expect(res.status).toBe(200);
    const body = (await res.json()) as MealPlan;
    expect(body.listVersion).toBeUndefined();
    expect(body.list.find((i) => i.ingredientId === 'eggs-large')).toMatchObject({ packs: 14 });
    expect(rows<{ data: string }>(raw, 'SELECT data FROM meal_plans WHERE household_id = ?', hh)[0]!.data).toBe(data);
  });
});

describe('a rebuild does not add "not in the available list" issues', () => {
  it('re-prices without flagging ingredients the deals do not cover, and keeps ones the saved plan already had', async () => {
    const { raw, env, cookies } = await setup([OWNER], { ANTHROPIC_API_KEY: 'test-key' });
    const doc = household();
    const hh = await householdWith(raw, env, cookies[OWNER]!, OWNER, doc);
    flyerEggs(raw);
    const saved = { check: 'unknown-ingredient' as const, severity: 'error' as const, message: 'saved when planned' };
    insertPlan(raw, hh, storedPlan(doc, SUNDAY, { issues: [saved] as MealPlan['issues'] }));

    const res = await call(`${H}/plan/${SUNDAY}`, { headers: { cookie: cookies[OWNER]! } }, env);

    expect(res.status).toBe(200);
    const body = (await res.json()) as MealPlan;
    expect(body.listVersion).toBe(LIST_VERSION);
    // Milk is not on any deal: the rebuild prices it but adds no "not in the available list" issue for it.
    expect(body.issues.filter((i) => i.check === 'unknown-ingredient')).toEqual([saved]);
  });
});

describe('GET /plan/:weekOf leaves past weeks alone', () => {
  it('returns a stale past-week list unchanged and does not save it', async () => {
    const { raw, env, cookies } = await setup([OWNER], { ANTHROPIC_API_KEY: 'test-key' });
    const doc = household();
    const hh = await householdWith(raw, env, cookies[OWNER]!, OWNER, doc);
    flyerEggs(raw);
    const data = insertPlan(raw, hh, storedPlan(doc, PAST, { request: PAST_REQUEST }));

    const res = await call(`${H}/plan/${PAST}`, { headers: { cookie: cookies[OWNER]! } }, env);

    expect(res.status).toBe(200);
    const body = (await res.json()) as MealPlan;
    expect(body.listVersion).toBeUndefined();
    expect(body.list.find((i) => i.ingredientId === 'eggs-large')).toMatchObject({ packs: 14, packQty: 12 });
    expect(rows<{ data: string }>(raw, 'SELECT data FROM meal_plans WHERE household_id = ?', hh)[0]!.data).toBe(data);
  });
});

describe('POST /plan/:weekOf/relist', () => {
  it('rebuilds the list now, even when the stored list is already at LIST_VERSION, and makes no Claude call', async () => {
    const { raw, env, cookies } = await setup([OWNER], { ANTHROPIC_API_KEY: 'test-key' });
    const doc = household();
    const hh = await householdWith(raw, env, cookies[OWNER]!, OWNER, doc);
    flyerEggs(raw);
    insertPlan(raw, hh, storedPlan(doc, SUNDAY, { listVersion: LIST_VERSION }));

    const res = await call(`${H}/plan/${SUNDAY}/relist`, { method: 'POST', headers: { cookie: cookies[OWNER]! } }, env);

    expect(res.status).toBe(200);
    const body = (await res.json()) as MealPlan;
    expect(body.list.find((i) => i.ingredientId === 'eggs-large')).toMatchObject({ packs: 2, total: 9.98 });
    expect(body.listVersion).toBe(LIST_VERSION);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    const saved = JSON.parse(rows<{ data: string }>(raw, 'SELECT data FROM meal_plans WHERE household_id = ?', hh)[0]!.data) as MealPlan;
    expect(saved.list.find((i) => i.ingredientId === 'eggs-large')).toMatchObject({ packs: 2 });
  });

  it("is household-scoped: another household gets a 404 and its own plan is not changed", async () => {
    const emails = `${OWNER},${PARTNER}`;
    const { raw, env, cookies } = await setup([OWNER, PARTNER], { ANTHROPIC_API_KEY: 'test-key', ALLOWED_EMAILS: emails });
    const doc = household();
    const hh = await householdWith(raw, env, cookies[OWNER]!, OWNER, doc);
    flyerEggs(raw);
    const data = insertPlan(raw, hh, storedPlan(doc, SUNDAY));
    // The partner gets a household of their own, with no plan for this week.
    await call(`${H}/household`, { headers: { cookie: cookies[PARTNER]! } }, env);
    expect(householdOf(raw, PARTNER)).not.toBe(hh);

    const res = await call(`${H}/plan/${SUNDAY}/relist`, { method: 'POST', headers: { cookie: cookies[PARTNER]! } }, env);

    expect(res.status).toBe(404);
    expect(rows<{ data: string }>(raw, 'SELECT data FROM meal_plans WHERE household_id = ?', hh)[0]!.data).toBe(data);
  });

  it('refuses a past week, and needs a session', async () => {
    const { raw, env, cookies } = await setup([OWNER], { ANTHROPIC_API_KEY: 'test-key' });
    const doc = household();
    const hh = await householdWith(raw, env, cookies[OWNER]!, OWNER, doc);
    insertPlan(raw, hh, storedPlan(doc, PAST, { request: PAST_REQUEST }));

    const past = await call(`${H}/plan/${PAST}/relist`, { method: 'POST', headers: { cookie: cookies[OWNER]! } }, env);
    expect(past.status).toBe(400);

    const anon = await call(`${H}/plan/${SUNDAY}/relist`, { method: 'POST' }, env);
    expect(anon.status).toBe(401);
  });
});
