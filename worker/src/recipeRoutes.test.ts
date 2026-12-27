// The recipe library: admins import and list recipes; everyone else is refused. Invalid recipes come back with their
// problems and are not stored. Approved rows in D1 override the seed set, and the library is cached for ten minutes.
// The real Worker app on a real in-memory database. No network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { DAYS, PLAN_WINDOW_MESSAGE, SLOTS, defaultHousehold, type Household, type Recipe } from '@provisions/shared';
import { SEED_RECIPES } from '@provisions/shared/src/recipes/seed';
import { clearRecipeCache, loadRecipes } from './recipes';
import { API, call, count, householdWith, json, setup } from './testing/app';

const ADMIN = 'admin@example.com';
const MEMBER = 'member@example.com';
const ENV = { ADMIN_EMAILS: ADMIN, ALLOWED_EMAILS: '' };

const dal = SEED_RECIPES.find((r) => r.id === 'dal-tadka')!;

/** A recipe that passes every rule, with its own id. */
const fresh = (id: string, over: Partial<Recipe> = {}): Recipe => ({
  ...dal,
  id,
  name: `Recipe ${id}`,
  ...over,
});

const allow = (raw: DatabaseSync, email: string) =>
  raw.prepare('INSERT INTO allowed_emails (email, added_by, added_at, note) VALUES (?, ?, ?, NULL)').run(email, ADMIN, '2026-11-01T09:00:00.000Z');

const importRecipes = (cookie: string, env: unknown, body: unknown) =>
  call(`${API}/recipes/import`, json('POST', body, cookie), env);

const listRecipes = (cookie: string, env: unknown, status: string) =>
  call(`${API}/recipes?status=${status}`, { headers: { cookie } }, env);

beforeEach(() => {
  clearRecipeCache();
});

describe('importing and listing recipes, admins only', () => {
  it('lets an admin import a recipe as pending and list it', async () => {
    const { env, cookies } = await setup([ADMIN, MEMBER], ENV);
    const res = await importRecipes(cookies[ADMIN]!, env, { status: 'pending', recipes: [fresh('pending-one')] });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { saved: number; results: { ok: boolean; problems: string[] }[] };
    expect(body.saved).toBe(1);
    expect(body.results[0]).toMatchObject({ ok: true, problems: [] });

    const list = await listRecipes(cookies[ADMIN]!, env, 'pending');
    const listed = (await list.json()) as { status: string; recipes: { id: string; status: string; source: string | null }[] };
    expect(listed.status).toBe('pending');
    expect(listed.recipes.map((r) => [r.id, r.status])).toEqual([['pending-one', 'pending']]);
  });

  it('refuses a signed-in member who is not an admin, for import and for the list', async () => {
    const { raw, env, cookies } = await setup([ADMIN, MEMBER], ENV);
    allow(raw, MEMBER);
    const imported = await importRecipes(cookies[MEMBER]!, env, { status: 'approved', recipes: [fresh('sneaky')] });
    expect(imported.status).toBe(403);
    const listed = await listRecipes(cookies[MEMBER]!, env, 'approved');
    expect(listed.status).toBe(403);
    expect(count(raw, 'recipes')).toBe(0);
  });

  it('reports a recipe that breaks the rules with its problems, and stores nothing for it', async () => {
    const { raw, env, cookies } = await setup([ADMIN], ENV);
    const broken = fresh('bad-unit', {
      ingredients: [{ ingredientId: 'not-in-catalogue', qtyPerServing: 0.1, role: 'main' }],
    });
    const res = await importRecipes(cookies[ADMIN]!, env, { status: 'approved', recipes: [broken, fresh('good-one')] });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      saved: number;
      results: { id: string; ok: boolean; problems: string[] }[];
    };
    expect(body.saved).toBe(1);
    expect(body.results[0]).toMatchObject({ id: 'bad-unit', ok: false });
    expect(body.results[0]!.problems).toContain('unknown ingredient "not-in-catalogue"');
    expect(body.results[1]).toMatchObject({ id: 'good-one', ok: true });
    expect(count(raw, 'recipes', 'id = ?', 'bad-unit')).toBe(0);
    expect(count(raw, 'recipes', 'id = ?', 'good-one')).toBe(1);
  });

  it('reports a body that is not a recipe, with the field that failed', async () => {
    const { env, cookies } = await setup([ADMIN], ENV);
    const res = await importRecipes(cookies[ADMIN]!, env, { status: 'pending', recipes: [{ id: 'Bad Id' }] });
    const body = (await res.json()) as { saved: number; results: { ok: boolean; problems: string[] }[] };
    expect(body.saved).toBe(0);
    expect(body.results[0]!.ok).toBe(false);
    expect(body.results[0]!.problems.join(' ')).toMatch(/id: Recipe id must be a lowercase slug/);
  });

  it('refuses a status other than pending or approved on import, and a list with an unknown status', async () => {
    const { env, cookies } = await setup([ADMIN], ENV);
    const rejectedImport = await importRecipes(cookies[ADMIN]!, env, { status: 'rejected', recipes: [] });
    expect(rejectedImport.status).toBe(400);
    const badList = await listRecipes(cookies[ADMIN]!, env, 'maybe');
    expect(badList.status).toBe(400);
  });

  it('refuses an import of more than 500 recipes', async () => {
    const { raw, env, cookies } = await setup([ADMIN], ENV);
    const many = Array.from({ length: 501 }, (_, i) => fresh(`bulk-${i}`));
    const res = await importRecipes(cookies[ADMIN]!, env, { status: 'pending', recipes: many });
    expect(res.status).toBe(400);
    expect(count(raw, 'recipes')).toBe(0);
  });
});

describe('counting the library by status, admins only', () => {
  it('counts each status for an admin, with rejected rows counted too', async () => {
    const { raw, env, cookies } = await setup([ADMIN], ENV);
    await importRecipes(cookies[ADMIN]!, env, { status: 'approved', recipes: [fresh('count-a'), fresh('count-b')] });
    await importRecipes(cookies[ADMIN]!, env, { status: 'pending', recipes: [fresh('count-c')] });
    raw
      .prepare('INSERT INTO recipes (id, version, data, status, source, updated_at) VALUES (?, ?, ?, ?, NULL, ?)')
      .run('count-d', 1, JSON.stringify(fresh('count-d')), 'rejected', '2026-11-01T09:00:00.000Z');

    const res = await call(`${API}/recipes/counts`, { headers: { cookie: cookies[ADMIN]! } }, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ approved: 2, pending: 1, rejected: 1 });
  });

  it('reports zero for every status on an empty library', async () => {
    const { env, cookies } = await setup([ADMIN], ENV);
    const res = await call(`${API}/recipes/counts`, { headers: { cookie: cookies[ADMIN]! } }, env);
    expect(await res.json()).toEqual({ approved: 0, pending: 0, rejected: 0 });
  });

  it('refuses a signed-in member who is not an admin', async () => {
    const { raw, env, cookies } = await setup([ADMIN, MEMBER], ENV);
    allow(raw, MEMBER);
    const res = await call(`${API}/recipes/counts`, { headers: { cookie: cookies[MEMBER]! } }, env);
    expect(res.status).toBe(403);
  });
});

describe('the library the planner reads', () => {
  it('is the seed set when D1 holds no recipes', async () => {
    const { DB } = await setup([ADMIN], ENV);
    const recipes = await loadRecipes(DB);
    expect(recipes).toHaveLength(SEED_RECIPES.length);
  });

  it('lets an approved D1 version override the seed recipe with the same id', async () => {
    const { DB, env, cookies } = await setup([ADMIN], ENV);
    const house = { ...dal, version: 2, name: 'Our dal' };
    await importRecipes(cookies[ADMIN]!, env, { status: 'approved', recipes: [house] });

    const recipes = await loadRecipes(DB);
    expect(recipes.find((r) => r.id === 'dal-tadka')?.name).toBe('Our dal');
    expect(recipes).toHaveLength(SEED_RECIPES.length);
  });

  it('keeps pending and rejected versions out, and serves the newest approved version', async () => {
    const { DB, env, cookies } = await setup([ADMIN], ENV);
    await importRecipes(cookies[ADMIN]!, env, { status: 'approved', recipes: [{ ...dal, version: 2, name: 'Approved two' }] });
    await importRecipes(cookies[ADMIN]!, env, { status: 'pending', recipes: [{ ...dal, version: 3, name: 'Pending three' }] });

    const recipes = await loadRecipes(DB);
    expect(recipes.find((r) => r.id === 'dal-tadka')?.name).toBe('Approved two');
  });

  it('adds an approved recipe with a new id to the seed set', async () => {
    const { DB, env, cookies } = await setup([ADMIN], ENV);
    await importRecipes(cookies[ADMIN]!, env, { status: 'approved', recipes: [fresh('family-curry')] });
    const recipes = await loadRecipes(DB);
    expect(recipes).toHaveLength(SEED_RECIPES.length + 1);
    expect(recipes.some((r) => r.id === 'family-curry')).toBe(true);
  });

  it('keeps the library for ten minutes, then reads D1 again', async () => {
    const { raw, DB } = await setup([ADMIN], ENV);
    const t0 = 1_000_000;
    const before = await loadRecipes(DB, t0);
    expect(before).toHaveLength(SEED_RECIPES.length);

    raw
      .prepare(`INSERT INTO recipes (id, version, data, status, source, updated_at) VALUES (?, 1, ?, 'approved', 'original', 'x')`)
      .run('late-add', JSON.stringify(fresh('late-add')));

    expect((await loadRecipes(DB, t0 + 5 * 60_000)).some((r) => r.id === 'late-add')).toBe(false);
    expect((await loadRecipes(DB, t0 + 11 * 60_000)).some((r) => r.id === 'late-add')).toBe(true);
  });
});

describe('the library preview plan, admins only', () => {
  const PREVIEW = `${API}/plan/library-preview`;
  // The plan window is judged against today, so the clock is set inside it (the current week is 2026-11-01).
  const WEEK = '2026-11-15';

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-05T17:00:00Z'));
    clearRecipeCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** A two-person household that owns the common equipment, buys at one store and eats every slot. */
  function household(): Household {
    const base = defaultHousehold();
    const people = [
      { id: 'ann', name: 'Ann', dietTags: [], allergies: [] },
      { id: 'ben', name: 'Ben', dietTags: [], allergies: [] },
    ];
    const schedule = Object.fromEntries(
      people.map((p) => [p.id, Object.fromEntries(DAYS.map((d) => [d, Object.fromEntries(SLOTS.map((s) => [s, true]))]))]),
    );
    const owned = ['Oven', 'Stovetop', 'Microwave', 'Blender'];
    return {
      ...base,
      people,
      schedule,
      equipment: base.equipment.map((e) => ({ ...e, owned: owned.includes(e.name) })),
      stores: base.stores.map((s, i) => (i === 0 ? { ...s, enabled: true } : s)),
      postalCode: 'M5V 2T6',
    };
  }

  const request = { weekOf: WEEK, budget: 150, cravings: [], overrides: [], useItUp: false };

  it('refuses a signed-in member who is not an admin, and plans nothing', async () => {
    const { raw, env, cookies } = await setup([ADMIN, MEMBER], ENV);
    allow(raw, MEMBER);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await call(PREVIEW, json('POST', request, cookies[MEMBER]), env);
    expect(res.status).toBe(403);
    expect(await res.text()).toBe('Only admins can preview the recipe library plan.');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(count(raw, 'meal_plans')).toBe(0);
  });

  it('plans the week from the library for an admin, without calling a model or saving the plan', async () => {
    const { raw, env, cookies } = await setup([ADMIN], ENV);
    await householdWith(raw, env, cookies[ADMIN]!, ADMIN, household());
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await call(PREVIEW, json('POST', request, cookies[ADMIN]), env);

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      plan: { weekOf: string; meals: { day: string; slot: string; name: string }[]; issues: { severity: string }[] };
      considered: number;
      ms: number;
      recipeCount: number;
    };
    expect(body.plan.weekOf).toBe(WEEK);
    expect(body.plan.meals).toHaveLength(DAYS.length * SLOTS.length);
    expect(body.plan.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(body.recipeCount).toBe(SEED_RECIPES.length);
    expect(body.considered).toBeGreaterThan(0);
    expect(typeof body.ms).toBe('number');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(count(raw, 'meal_plans')).toBe(0);
  });

  it('refuses a week that cannot be planned, and a body that is not a plan request', async () => {
    const { raw, env, cookies } = await setup([ADMIN], ENV);
    await householdWith(raw, env, cookies[ADMIN]!, ADMIN, household());

    const past = await call(PREVIEW, json('POST', { ...request, weekOf: '2026-10-25' }, cookies[ADMIN]), env);
    expect(past.status).toBe(400);
    expect(await past.text()).toBe(PLAN_WINDOW_MESSAGE);

    const bad = await call(PREVIEW, json('POST', { ...request, budget: 0 }, cookies[ADMIN]), env);
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain('budget');
  });
});
