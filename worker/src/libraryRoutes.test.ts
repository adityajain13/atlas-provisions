// The recipe library planner on the real Worker app: POST /plan, the prep and the swap with the library. No model key,
// no network, and no usage counted. Claude still needs its key and its cap, as before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultHousehold, type Household, type MealPlan, type PlanRequest } from '@provisions/shared';
import { API, OWNER, call, count, householdWith, json, rows, setup } from './testing/app';

const H = API;
const REQUEST: PlanRequest = { weekOf: '2026-11-15', budget: 150, cravings: [], overrides: [], useItUp: false };
const OWNED = ['Oven', 'Stovetop', 'Microwave', 'Blender', 'Air fryer', 'Instant Pot', 'Rice cooker', 'Food processor', 'Slow cooker'];

/** Two people who eat every meal, the common kitchen equipment, and one store on. The library can plan a full week. */
function household(over: Partial<Household> = {}): Household {
  const base = defaultHousehold();
  const people = [
    { id: 'ann', name: 'Ann', dietTags: [], allergies: [] },
    { id: 'ben', name: 'Ben', dietTags: [], allergies: [] },
  ];
  const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
  const slots = ['breakfast', 'lunch', 'dinner'] as const;
  const schedule = Object.fromEntries(
    people.map((p) => [p.id, Object.fromEntries(days.map((d) => [d, Object.fromEntries(slots.map((s) => [s, true]))]))]),
  );
  return {
    ...base,
    people,
    schedule,
    equipment: base.equipment.map((e) => ({ ...e, owned: OWNED.includes(e.name) })),
    stores: base.stores.map((s, i) => (i === 0 ? { ...s, enabled: true } : s)),
    postalCode: 'M5V 2T6',
    prepDay: 'sun',
    ...over,
  };
}

const send = (method: string, path: string, body: unknown, cookie: string, env: unknown) =>
  call(`${H}${path}`, json(method, body, cookie), env);
const bare = (method: string, path: string, cookie: string, env: unknown) => call(`${H}${path}`, { method, headers: { cookie } }, env);

/** The fetch stub: the library never calls it, so any call is a failure the tests can count. */
function noFetch() {
  const fetchMock = vi.fn(async () => {
    throw new Error('the library must not call the network');
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-05T17:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('POST /plan with the recipe library', () => {
  it('plans a week with no key, saves it, calls no model and counts no usage', async () => {
    const { raw, env, cookies } = await setup([OWNER], {});
    await householdWith(raw, env, cookies[OWNER]!, OWNER, household());
    const fetchMock = noFetch();

    const res = await call(`${H}/plan`, json('POST', REQUEST, cookies[OWNER]), env);

    expect(res.status).toBe(200);
    const plan = (await res.json()) as MealPlan;
    expect(plan.meals.length).toBeGreaterThan(0);
    expect(plan.meals.every((m) => m.recipeId !== undefined)).toBe(true);
    expect(plan.prep?.day).toBe('sun');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(count(raw, 'usage')).toBe(0);
    expect(rows(raw, 'SELECT week_of FROM meal_plans WHERE week_of = ?', REQUEST.weekOf)).toHaveLength(1);
  });

  it('plans from the library for a household stored without a planner setting', async () => {
    const { raw, env, cookies } = await setup([OWNER], {});
    const stored = household();
    delete (stored as { planner?: unknown }).planner;
    await householdWith(raw, env, cookies[OWNER]!, OWNER, stored);

    const res = await call(`${H}/plan`, json('POST', REQUEST, cookies[OWNER]), env);

    expect(res.status).toBe(200);
    expect(((await res.json()) as MealPlan).meals.length).toBeGreaterThan(0);
  });

  it('streams writing and saving, then the saved plan', async () => {
    const { raw, env, cookies } = await setup([OWNER], {});
    await householdWith(raw, env, cookies[OWNER]!, OWNER, household());

    const res = await call(`${H}/plan`, { ...json('POST', REQUEST, cookies[OWNER]), headers: { 'content-type': 'application/json', cookie: cookies[OWNER]!, accept: 'application/x-ndjson' } }, env);

    expect(res.headers.get('content-type')).toContain('application/x-ndjson');
    const events = (await res.text()).trim().split('\n').map((l) => JSON.parse(l) as { stage: string; plan?: MealPlan });
    expect(events.map((e) => e.stage)).toEqual(['writing', 'saving', 'done']);
    expect(events[2]!.plan!.meals.length).toBeGreaterThan(0);
  });

  it('a Claude household asks for the key, and a request that names the library plans without it', async () => {
    const { raw, env, cookies } = await setup([OWNER], {});
    await householdWith(raw, env, cookies[OWNER]!, OWNER, household({ planner: 'claude' }));
    noFetch();

    const refused = await call(`${H}/plan`, json('POST', REQUEST, cookies[OWNER]), env);
    expect(refused.status).toBe(503);
    expect(rows(raw, 'SELECT week_of FROM meal_plans')).toHaveLength(0);

    const named = await call(`${H}/plan`, json('POST', { ...REQUEST, method: 'library' }, cookies[OWNER]), env);
    expect(named.status).toBe(200);
  });

  it('a request that names Claude needs the key, even from a library household, and counts no usage', async () => {
    const { raw, env, cookies } = await setup([OWNER], {});
    await householdWith(raw, env, cookies[OWNER]!, OWNER, household());

    const res = await call(`${H}/plan`, json('POST', { ...REQUEST, method: 'claude' }, cookies[OWNER]), env);

    expect(res.status).toBe(503);
    expect(count(raw, 'usage')).toBe(0);
  });

  it('does not store the method on the plan, which records the week only', async () => {
    const { raw, env, cookies } = await setup([OWNER], {});
    await householdWith(raw, env, cookies[OWNER]!, OWNER, household());

    const res = await call(`${H}/plan`, json('POST', { ...REQUEST, method: 'library' }, cookies[OWNER]), env);

    expect(res.status).toBe(200);
    const saved = JSON.parse(rows<{ data: string }>(raw, 'SELECT data FROM meal_plans WHERE week_of = ?', REQUEST.weekOf)[0]!.data) as MealPlan;
    expect(saved.request).not.toHaveProperty('method');
  });
});

describe('POST /plan/:weekOf/prep with the recipe library', () => {
  it('rebuilds the prep from the recipes with no key and no usage', async () => {
    const { raw, env, cookies } = await setup([OWNER], {});
    await householdWith(raw, env, cookies[OWNER]!, OWNER, household());
    await send('POST', '/plan', REQUEST, cookies[OWNER]!, env);
    noFetch();

    const res = await bare('POST', `/plan/${REQUEST.weekOf}/prep`, cookies[OWNER]!, env);

    expect(res.status).toBe(200);
    const plan = (await res.json()) as MealPlan;
    expect(plan.prep?.day).toBe('sun');
    expect(plan.prep!.steps.length).toBeGreaterThan(0);
    expect(count(raw, 'usage')).toBe(0);
  });

  it('answers 503 for a Claude prep without the key', async () => {
    const { raw, env, cookies } = await setup([OWNER], {});
    await householdWith(raw, env, cookies[OWNER]!, OWNER, household());
    await send('POST', '/plan', REQUEST, cookies[OWNER]!, env);

    const res = await send('POST', `/plan/${REQUEST.weekOf}/prep`, { method: 'claude' }, cookies[OWNER]!, env);

    expect(res.status).toBe(503);
  });

  it('explains when the week has no recipe library meals to build prep from', async () => {
    const { raw, env, cookies } = await setup([OWNER], {});
    await householdWith(raw, env, cookies[OWNER]!, OWNER, household());
    await send('POST', '/plan', REQUEST, cookies[OWNER]!, env);
    const row = rows<{ data: string }>(raw, 'SELECT data FROM meal_plans WHERE week_of = ?', REQUEST.weekOf)[0]!;
    const plan = JSON.parse(row.data) as MealPlan;
    const unlinked = { ...plan, meals: plan.meals.map(({ recipeId: _r, ...m }) => m) };
    raw.prepare('UPDATE meal_plans SET data = ? WHERE week_of = ?').run(JSON.stringify(unlinked), REQUEST.weekOf);

    const res = await bare('POST', `/plan/${REQUEST.weekOf}/prep`, cookies[OWNER]!, env);

    expect(res.status).toBe(400);
    expect(await res.text()).toContain('no recipe library meals');
  });
});

describe('POST /plan/:weekOf/swap with the recipe library', () => {
  async function plannedWeek() {
    const { raw, env, cookies } = await setup([OWNER], {});
    await householdWith(raw, env, cookies[OWNER]!, OWNER, household());
    const planned = await send('POST', '/plan', REQUEST, cookies[OWNER]!, env);
    return { raw, env, cookie: cookies[OWNER]!, plan: (await planned.json()) as MealPlan };
  }

  it('replaces the chosen meal with a different dish, keeps every other meal as it was, and counts no usage', async () => {
    const { raw, env, cookie, plan } = await plannedWeek();
    const fetchMock = noFetch();
    const old = plan.meals.find((m) => m.id === 'wed-lunch')!;
    expect(old).toBeDefined();

    const res = await send('POST', `/plan/${REQUEST.weekOf}/swap`, { mealIds: ['wed-lunch'] }, cookie, env);

    expect(res.status).toBe(200);
    const body = (await res.json()) as MealPlan & { swapped: string[]; added: string[] };
    expect(body.swapped).toEqual(['wed-lunch']);
    expect(body.added).toEqual(['wed-lunch']);
    const fresh = body.meals.find((m) => m.id === 'wed-lunch')!;
    expect(fresh.recipeId).not.toBe(old.recipeId);
    const others = (ms: { id: string }[]) => ms.filter((m) => m.id !== 'wed-lunch');
    expect(others(body.meals)).toEqual(others(plan.meals));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(count(raw, 'usage', "kind = 'swap'")).toBe(0);
  });

  it('seats a guest in the swapped slot and keeps the guest allergy out of the new meal', async () => {
    const { env, cookie } = await plannedWeek();

    const res = await send(
      'POST',
      `/plan/${REQUEST.weekOf}/swap`,
      { mealIds: ['thu-dinner'], guests: { count: 1, allergies: ['peanut'] } },
      cookie,
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as MealPlan;
    const guestId = Object.keys(body.guests ?? {})[0]!;
    expect(guestId).toBeDefined();
    const fresh = body.meals.find((m) => m.id === 'thu-dinner')!;
    expect(fresh.eaters).toContain(guestId);
    const { INGREDIENT_BY_ID } = await import('@provisions/shared');
    for (const line of fresh.ingredients) expect(INGREDIENT_BY_ID[line.ingredientId]?.allergens ?? []).not.toContain('peanut');
  });

  it('a request that names Claude for the swap needs the key', async () => {
    const { env, cookie } = await plannedWeek();

    const res = await send('POST', `/plan/${REQUEST.weekOf}/swap`, { mealIds: ['wed-lunch'], method: 'claude' }, cookie, env);

    expect(res.status).toBe(503);
  });

  it('swaps a fixed meal for a library dish in its cell, and drops only that placement', async () => {
    const { raw, env, cookies } = await setup([OWNER], {});
    const fixed = {
      id: 'pizza',
      name: 'Pizza night',
      personIds: ['ann', 'ben'],
      days: ['fri'] as const,
      slot: 'dinner' as const,
      ingredients: [],
      active: true,
    };
    await householdWith(raw, env, cookies[OWNER]!, OWNER, household({ fixedMeals: [{ ...fixed, days: [...fixed.days] }] }));
    const planned = (await (await send('POST', '/plan', REQUEST, cookies[OWNER]!, env)).json()) as MealPlan;
    const placement = planned.fixedMeals.find((f) => f.name === 'Pizza night');
    expect(placement).toBeDefined();

    const res = await send('POST', `/plan/${REQUEST.weekOf}/swap`, { mealIds: [placement!.id] }, cookies[OWNER]!, env);

    expect(res.status).toBe(200);
    const body = (await res.json()) as MealPlan & { swapped: string[]; added: string[] };
    expect(body.swapped).toContain(placement!.id);
    expect(body.fixedMeals.some((f) => f.name === 'Pizza night')).toBe(false);
    const cell = body.meals.find((m) => m.day === 'fri' && m.slot === 'dinner');
    expect(cell).toBeDefined();
    expect(cell!.recipeId).toBeDefined();
  });

  it('streams the stages and ends with the swapped week, its swapped and added meal ids', async () => {
    const { env, cookie } = await plannedWeek();

    const res = await call(
      `${H}/plan/${REQUEST.weekOf}/swap`,
      { ...json('POST', { mealIds: ['tue-lunch'] }, cookie), headers: { 'content-type': 'application/json', cookie, accept: 'application/x-ndjson' } },
      env,
    );

    const events = (await res.text()).trim().split('\n').map((l) => JSON.parse(l) as { stage: string; swapped?: string[]; added?: string[] });
    expect(events.map((e) => e.stage)).toEqual(['writing', 'saving', 'done']);
    expect(events[2]!.swapped).toEqual(['tue-lunch']);
    expect(events[2]!.added).toEqual(['tue-lunch']);
  });
});
