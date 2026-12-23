// POST /pantry with merge: an amount adds to the household's in-date item of that ingredient, instead of a new row.
// Against the real Worker app with an in-memory database. No network.
import { describe, expect, it } from 'vitest';
import { addDaysIso, torontoDate } from '@provisions/shared';
import { API, OWNER, PARTNER, call, count, householdOf, json, rows, setup } from './testing/app';

const EGGS = 'eggs-large';
const today = torontoDate();
const post = (body: unknown, cookie: string, env: never) => call(`${API}/pantry`, json('POST', body, cookie), env);

/** The first request creates the household, without adding a pantry row. */
const join = (cookie: string, env: never) => call(`${API}/pantry`, { headers: { cookie } }, env);

/** Puts a pantry row straight into the database, for the household. */
function insertRow(raw: Parameters<typeof rows>[0], hh: string, id: string, qty: number, expiresOn: string, ingredientId = EGGS, unit = 'each') {
  raw
    .prepare(
      'INSERT INTO pantry_items (household_id, id, ingredient_id, qty, unit, added_on, expires_on, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(hh, id, ingredientId, qty, unit, today, expiresOn, 'manual');
}

describe('POST /pantry with merge', () => {
  it('adds the qty to the existing in-date row: no new row, expiry and added date unchanged, 200 with merged true', async () => {
    const { env, cookies, raw } = await setup([OWNER]);
    const cookie = cookies[OWNER]!;
    const first = (await (await post({ ingredientId: EGGS, qty: 12 }, cookie, env as never)).json()) as { id: string; expiresOn: string; addedOn: string };

    const res = await post({ ingredientId: EGGS, qty: 6, merge: true }, cookie, env as never);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; qty: number; expiresOn: string; addedOn: string; merged: boolean };
    expect(body).toMatchObject({ id: first.id, qty: 18, expiresOn: first.expiresOn, addedOn: first.addedOn, merged: true });

    const hh = householdOf(raw, OWNER);
    expect(count(raw, 'pantry_items', 'household_id = ?', hh)).toBe(1);
  });

  it('merges into the soonest-expiring of two in-date rows and leaves the other alone', async () => {
    const { env, cookies, raw } = await setup([OWNER]);
    const cookie = cookies[OWNER]!;
    await join(cookie, env as never);
    const hh = householdOf(raw, OWNER);
    insertRow(raw, hh, 'later', 12, addDaysIso(today, 20));
    insertRow(raw, hh, 'sooner', 12, addDaysIso(today, 5));

    const body = (await (await post({ ingredientId: EGGS, qty: 3, merge: true }, cookie, env as never)).json()) as { id: string; qty: number };
    expect(body.id).not.toBe('later');
    const stored = rows<{ id: string; qty: number }>(raw, 'SELECT id, qty FROM pantry_items WHERE household_id = ? AND ingredient_id = ? AND id IN (?, ?) ORDER BY id', hh, EGGS, 'later', 'sooner');
    expect(stored).toEqual([
      { id: 'later', qty: 12 },
      { id: 'sooner', qty: 15 },
    ]);
  });

  it('inserts a new row when the only existing row has expired', async () => {
    const { env, cookies, raw } = await setup([OWNER]);
    const cookie = cookies[OWNER]!;
    await join(cookie, env as never);
    const hh = householdOf(raw, OWNER);
    insertRow(raw, hh, 'stale', 12, addDaysIso(today, -1));

    const res = await post({ ingredientId: EGGS, qty: 6, merge: true }, cookie, env as never);
    expect(res.status).toBe(201);
    expect(await res.json()).not.toHaveProperty('merged');
    expect(rows<{ qty: number }>(raw, 'SELECT qty FROM pantry_items WHERE id = ?', 'stale')).toEqual([{ qty: 12 }]);
    expect(count(raw, 'pantry_items', 'household_id = ? AND ingredient_id = ?', hh, EGGS)).toBe(2);
  });

  it('merges into a row that expires today, which is still in date', async () => {
    const { env, cookies, raw } = await setup([OWNER]);
    const cookie = cookies[OWNER]!;
    await join(cookie, env as never);
    const hh = householdOf(raw, OWNER);
    insertRow(raw, hh, 'today-row', 2, today);

    const body = (await (await post({ ingredientId: EGGS, qty: 1, merge: true }, cookie, env as never)).json()) as { id: string; qty: number };
    expect(body).toMatchObject({ id: 'today-row', qty: 3 });
  });

  it('does not merge a row of another unit or ingredient', async () => {
    const { env, cookies, raw } = await setup([OWNER]);
    const cookie = cookies[OWNER]!;
    await join(cookie, env as never);
    const hh = householdOf(raw, OWNER);
    insertRow(raw, hh, 'milk', 1, addDaysIso(today, 9), 'milk-2-percent', 'l');

    const res = await post({ ingredientId: EGGS, qty: 6, merge: true }, cookie, env as never);
    expect(res.status).toBe(201);
    expect(rows<{ qty: number }>(raw, 'SELECT qty FROM pantry_items WHERE id = ?', 'milk')).toEqual([{ qty: 1 }]);
  });

  it('inserts a new row when merge is false or absent, even with an in-date row there', async () => {
    const { env, cookies, raw } = await setup([OWNER]);
    const cookie = cookies[OWNER]!;
    const first = (await (await post({ ingredientId: EGGS, qty: 12 }, cookie, env as never)).json()) as { id: string };
    const hh = householdOf(raw, OWNER);

    const absent = await post({ ingredientId: EGGS, qty: 6 }, cookie, env as never);
    expect(absent.status).toBe(201);
    const off = await post({ ingredientId: EGGS, qty: 6, merge: false }, cookie, env as never);
    expect(off.status).toBe(201);

    expect(count(raw, 'pantry_items', 'household_id = ? AND ingredient_id = ?', hh, EGGS)).toBe(3);
    expect(rows<{ qty: number }>(raw, 'SELECT qty FROM pantry_items WHERE id = ?', first.id)).toEqual([{ qty: 12 }]);
  });

  it("never merges into another household's row", async () => {
    const { env, cookies, raw } = await setup([OWNER, PARTNER], { ALLOWED_EMAILS: `${OWNER},${PARTNER}` });
    await join(cookies[OWNER]!, env as never);
    await join(cookies[PARTNER]!, env as never);
    const ownerHh = householdOf(raw, OWNER);
    const partnerHh = householdOf(raw, PARTNER);
    expect(ownerHh).not.toBe(partnerHh);
    insertRow(raw, partnerHh, 'partner-eggs', 12, addDaysIso(today, 9));

    const res = await post({ ingredientId: EGGS, qty: 6, merge: true }, cookies[OWNER]!, env as never);
    expect(res.status).toBe(201);
    expect(rows<{ qty: number; household_id: string }>(raw, 'SELECT qty, household_id FROM pantry_items WHERE id = ?', 'partner-eggs')).toEqual([
      { qty: 12, household_id: partnerHh },
    ]);
    expect(count(raw, 'pantry_items', 'household_id = ?', ownerHh)).toBe(1);
  });
});
