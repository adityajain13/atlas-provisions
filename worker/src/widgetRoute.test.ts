// GET /widget: the home-screen widget's day, against the real Worker app and an in-memory database. No network.
import { describe, expect, it } from 'vitest';
import { DAYS, LIST_VERSION, SLOTS, defaultHousehold, expandWeek, type Household, type ListItem, type MealPlan, type PlanRequest } from '@provisions/shared';
import { API, OWNER, PARTNER, call, householdWith, json, setup, withCookie } from './testing/app';

const WEEK = '2026-11-08'; // a Sunday
const TUESDAY = '2026-11-10';
const REQUEST: PlanRequest = { weekOf: WEEK, budget: 150, cravings: [], overrides: [], useItUp: false };
const widgetPath = (date: string | null) => `${API}/widget${date === null ? '' : `?date=${date}`}`;

function household(prepDay: Household['prepDay'] = 'sun'): Household {
  const people = [
    { id: 'ann', name: 'Ann', dietTags: [], allergies: [] },
    { id: 'ben', name: 'Ben', dietTags: [], allergies: [] },
  ];
  const schedule = Object.fromEntries(
    people.map((p) => [p.id, Object.fromEntries(DAYS.map((d) => [d, Object.fromEntries(SLOTS.map((s) => [s, true]))]))]),
  );
  return {
    ...defaultHousehold(),
    people,
    schedule,
    prepDay,
    fixedMeals: [{ id: 'yogurt', name: 'Yogurt', personIds: ['ann'], days: ['tue'], slot: 'breakfast', ingredients: [], active: true }],
  };
}

const item = (ingredientId: string, store: string, total: number, extra: Partial<ListItem> = {}): ListItem => ({
  ingredientId,
  name: ingredientId,
  category: 'produce',
  store,
  packs: 1,
  packQty: 1,
  packPrice: total,
  total,
  usedIn: [],
  ...extra,
});

/** A saved week. Tuesday has a breakfast, a lunch that reuses Monday's dinner, and a dinner; plus a fixed meal. */
function storedPlan(doc: Household, budget = 150): MealPlan {
  const cells = expandWeek(doc, { ...REQUEST, budget }).cells;
  const meals = cells.map((c) => {
    const id = `${c.day}-${c.slot}`;
    const base = { id, day: c.day, slot: c.slot, name: `Meal ${id}`, eaters: [...c.eaters], ingredients: [], activeMinutes: 20, steps: ['Cook'], tags: [] };
    if (id === 'tue-breakfast') return { ...base, name: 'Toast', eaters: ['ben'] };
    if (id === 'tue-lunch') return { ...base, name: 'Soup', eaters: ['ann', 'ben'], usesLeftoversFrom: 'mon-dinner' };
    if (id === 'tue-dinner') return { ...base, name: 'Chana masala', eaters: ['ann'] };
    if (id === 'mon-dinner') return { ...base, name: 'Pasta', eaters: ['ann', 'ben'] };
    return base;
  });
  return {
    weekOf: WEEK,
    listVersion: LIST_VERSION,
    request: { ...REQUEST, budget },
    meals,
    fixedMeals: [{ id: 'yogurt@tue', name: 'Yogurt', day: 'tue', slot: 'breakfast', eaters: ['ann'] }],
    list: [
      item('spinach', 'No Frills', 2),
      item('milk', 'No Frills', 4.5),
      item('rice', 'FreshCo', 10),
      item('custom-1', 'Unpriced', 0, { custom: true }),
    ],
    stores: ['No Frills', 'FreshCo', 'Unpriced'],
    totalCost: 16.5,
    fixedCost: 0,
    issues: [],
    attempts: 1,
    generatedAt: '2026-11-01T10:00:00.000Z',
    notes: 'saved',
    prep: {
      day: 'sun',
      totalMinutes: 35,
      steps: [
        { id: 's-rice', task: 'Cook rice', minutes: 20, forMeals: ['tue-dinner'], day: 'tue' },
        { id: 's-chop', task: 'Chop onions', minutes: 15, forMeals: ['tue-lunch'], day: 'thu' },
      ],
    },
  } as MealPlan;
}

async function setupWidget(doc: Household = household(), budget = 150) {
  const ctx = await setup([OWNER, PARTNER], { ALLOWED_EMAILS: `${OWNER},${PARTNER}` });
  const cookie = ctx.cookies[OWNER]!;
  const hh = await householdWith(ctx.raw, ctx.env, cookie, OWNER, doc);
  ctx.raw
    .prepare('INSERT INTO meal_plans (household_id, week_of, data, created_at) VALUES (?, ?, ?, ?)')
    .run(hh, WEEK, JSON.stringify(storedPlan(doc, budget)), '2026-11-01T10:00:00.000Z');
  // The partner signs in and gets a household of their own, with no plan.
  await call(`${API}/household`, { headers: { cookie: ctx.cookies[PARTNER]! } }, ctx.env);
  return { ...ctx, cookie, partner: ctx.cookies[PARTNER]! };
}

const putStatus = (mealId: string, body: unknown, cookie: string, env: never) =>
  call(`${API}/plan/${WEEK}/meals/${mealId}/status`, json('PUT', body, cookie), env);
const putTick = (kind: 'list' | 'prep', itemId: string, cookie: string, env: never) =>
  call(`${API}/checks/${WEEK}`, json('PUT', { kind, itemId, checked: true }, cookie), env);
/** A signed-in read of the widget, which must answer 200. */
async function read(date: string | null, cookie: string, env: never): Promise<Record<string, any>> {
  const res = await call(widgetPath(date), withCookie(cookie), env);
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, any>;
}

describe('GET /widget', () => {
  it('returns 401 JSON without a session, and never caches it', async () => {
    const { env } = await setupWidget();
    const res = await call(widgetPath(TUESDAY), {}, env);
    expect(res.status).toBe(401);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ error: 'Sign in' });
  });

  it('returns no-store on a signed-in read', async () => {
    const { env, cookie } = await setupWidget();
    const res = await call(widgetPath(TUESDAY), withCookie(cookie), env);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('rejects a date that is not a real YYYY-MM-DD date', async () => {
    const { env, cookie } = await setupWidget();
    const res = await call(widgetPath('2026-02-30'), withCookie(cookie), env);
    expect(res.status).toBe(400);
  });

  it("defaults to today in Toronto when no date is given", async () => {
    const { env, cookie } = await setupWidget();
    const body = await read(null, cookie, env);
    expect(body!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body!.weekOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('gives the week of the date, its meals for that day in slot order, with the marks and leftover links', async () => {
    const { env, cookie } = await setupWidget();
    await putStatus('tue-breakfast', { status: 'replaced', madeName: 'Toast with banana' }, cookie, env);
    await putStatus('tue-lunch', { status: 'skipped', reason: 'ate-out' }, cookie, env);
    const body = await read(TUESDAY, cookie, env);

    expect(body).toMatchObject({ date: TUESDAY, weekOf: WEEK, hasPlan: true });
    expect(body!.meals).toEqual([
      { id: 'tue-breakfast', slot: 'breakfast', name: 'Toast', who: 'Ben', leftoverFrom: null, fixed: false, status: 'replaced', note: 'Toast with banana' },
      { id: 'yogurt@tue', slot: 'breakfast', name: 'Yogurt', who: 'Ann', leftoverFrom: null, fixed: true, status: 'planned', note: null },
      { id: 'tue-lunch', slot: 'lunch', name: 'Soup', who: 'Both', leftoverFrom: 'Mon dinner', fixed: false, status: 'ate-out', note: null },
      { id: 'tue-dinner', slot: 'dinner', name: 'Chana masala', who: 'Ann', leftoverFrom: null, fixed: false, status: 'planned', note: null },
    ]);
  });

  it('keeps a skip without a reason as "skipped" and a skip with one as its reason', async () => {
    const { env, cookie } = await setupWidget();
    await putStatus('tue-lunch', { status: 'skipped' }, cookie, env);
    await putStatus('tue-dinner', { status: 'skipped', reason: 'not-eating' }, cookie, env);
    const meals = (await read(TUESDAY, cookie, env))!.meals as { id: string; status: string }[];
    expect(meals.find((m) => m.id === 'tue-lunch')!.status).toBe('skipped');
    expect(meals.find((m) => m.id === 'tue-dinner')!.status).toBe('not-eating');
  });

  it('counts the list with its ticks, per store, custom items included and the unpriced ones in the total only', async () => {
    const { env, cookie } = await setupWidget();
    await putTick('list', 'spinach', cookie, env);
    await putTick('list', 'rice', cookie, env);
    const list = (await read(TUESDAY, cookie, env))!.list;

    expect(list).toEqual({
      itemsLeft: 2,
      itemsTotal: 4,
      totalCents: 1650,
      stores: [
        { name: 'No Frills', left: 1, total: 2, cents: 650 },
        { name: 'FreshCo', left: 0, total: 1, cents: 1000 },
      ],
    });
  });

  it('gives the prep for the prep day, with done flags from the prep ticks', async () => {
    const { env, cookie } = await setupWidget(household('tue'));
    await putTick('prep', 's-rice', cookie, env);
    const prep = (await read(TUESDAY, cookie, env))!.prep;
    expect(prep).toEqual({
      isPrepDay: true,
      day: 'tue',
      date: TUESDAY,
      minutes: 20,
      steps: [{ text: 'Cook rice', minutes: 20, done: true }],
    });
  });

  it('gives the next prep day and its minutes, with no steps, when today is not the prep day', async () => {
    const { env, cookie } = await setupWidget(household('thu'));
    const prep = (await read(TUESDAY, cookie, env))!.prep;
    expect(prep).toEqual({ isPrepDay: false, day: 'thu', date: '2026-11-12', minutes: 15, steps: [] });
  });

  it('reads the next prep day from the plan of the week it falls in', async () => {
    const { env, cookie } = await setupWidget(household('sun'));
    const prep = (await read(TUESDAY, cookie, env))!.prep;
    // Sunday the 15th is in the next week, which has no plan here.
    expect(prep).toEqual({ isPrepDay: false, day: 'sun', date: '2026-11-15', minutes: 0, steps: [] });
  });

  it('gives no prep when the household has no prep day', async () => {
    const { env, cookie } = await setupWidget(household(null));
    expect((await read(TUESDAY, cookie, env))!.prep).toBeNull();
  });

  it('flags a week over budget, in cents', async () => {
    const over = await setupWidget(household(), 15);
    expect((await read(TUESDAY, over.cookie, over.env))!.budget).toEqual({ spentCents: 1650, budgetCents: 1500, over: true });
  });

  it('does not flag a week within budget', async () => {
    const within = await setupWidget(household(), 150);
    expect((await read(TUESDAY, within.cookie, within.env))!.budget).toEqual({ spentCents: 1650, budgetCents: 15000, over: false });
  });

  it('with no plan for the week: no meals but the fixed meals of the day, no list, and zero spending', async () => {
    const { env, cookie } = await setupWidget();
    // The Tuesday of the following week has no saved plan.
    const body = await read('2026-11-17', cookie, env);
    expect(body).toMatchObject({ date: '2026-11-17', weekOf: '2026-11-15', hasPlan: false, list: null });
    expect(body!.meals).toEqual([{ id: 'yogurt@tue-breakfast', slot: 'breakfast', name: 'Yogurt', who: 'Ann', leftoverFrom: null, fixed: true, status: 'planned', note: null }]);
    expect(body!.budget).toEqual({ spentCents: 0, budgetCents: 15000, over: false });
  });

  it('shows another household nothing of this one', async () => {
    const { env, partner } = await setupWidget();
    const body = await read(TUESDAY, partner, env);
    expect(body).toMatchObject({ hasPlan: false, list: null, meals: [] });
    expect(JSON.stringify(body)).not.toContain('Chana masala');
  });
});
