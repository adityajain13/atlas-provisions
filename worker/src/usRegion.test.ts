// US ZIP households: flyers read with the US locale, the Canada-only routes answer 400, and the scheduled regular-price
// batch skips them. The flyers are a fixture in Flipp's shape; the fetch is faked. No network.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultHousehold, presetsForRegion, type Household, type Store } from '@provisions/shared';
import flyerUs from '../fixtures/flyer-us-sample.json';
import { enabledStores, postalTargets, runIngest } from './ingest';
import { FLIPP_FLYERS_URL, FLIPP_SEARCH_URL } from './flipp';
import { nextSiteHousehold } from './sitePrices';
import { API, OWNER, call, householdWith, rows, setup, withCookie } from './testing/app';

const noSleep = async () => {};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const VONS: Store = { id: 'us-vons', name: 'Vons', enabled: true, priceMatches: false, group: 'Albertsons' };
const TARGET: Store = { id: 'us-target', name: 'Target', enabled: true, priceMatches: false, group: 'Other' };

function usHousehold(over: Partial<Household> = {}): Household {
  return { ...defaultHousehold(), postalCode: '90210-1234', stores: [VONS, TARGET], ...over };
}

/** Answers the fixture's flyer list and items, and the search endpoint with nothing. */
function fakeFlippUs() {
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith(`${FLIPP_FLYERS_URL}?`)) return json({ flyers: flyerUs.flyers });
    const m = /\/flyers\/(\d+)\/flyer_items\?/.exec(url);
    if (m) return json({ items: (flyerUs.items as Record<string, unknown[]>)[m[1]!] ?? [] });
    if (url.startsWith(FLIPP_SEARCH_URL)) return json({ items: [] });
    return new Response('unexpected', { status: 500 });
  });
}

describe('flyer import for a US ZIP code', () => {
  it('asks Flipp for the US locale, keys the flyers by the 5-digit ZIP and matches US merchants to their stores', async () => {
    const { DB, raw } = await setup([]);
    const fetchMock = fakeFlippUs();
    const result = await runIngest(
      { DB },
      '90210',
      enabledStores(usHousehold()),
      fetchMock as unknown as typeof fetch,
      { sleep: noSleep, spacingMs: 0, retryDelayMs: 0 },
    );

    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual([
      `${FLIPP_FLYERS_URL}?locale=en-us&postal_code=90210`,
      `${FLIPP_FLYERS_URL}/501/flyer_items?locale=en-us`,
      `${FLIPP_FLYERS_URL}/502/flyer_items?locale=en-us`,
    ]);
    expect(result).toMatchObject({ ok: true, mode: 'flyers', items: 4, kept: 4, storeCounts: expect.arrayContaining([{ store: 'Vons', count: 3 }, { store: 'Target', count: 1 }]) });
    const stored = rows<{ postal_code: string; store: string }>(raw, 'SELECT DISTINCT postal_code, store FROM flyer_items ORDER BY store');
    expect(stored).toEqual([
      { postal_code: '90210', store: 'Target' },
      { postal_code: '90210', store: 'Vons' },
    ]);
    expect(rows<{ postal_code: string }>(raw, 'SELECT postal_code FROM ingest_runs')).toEqual([{ postal_code: '90210' }]);
  });

  it('includes a US household in the Sunday refresh targets under its ZIP, and skips a household with no stores on', async () => {
    const { DB, raw } = await setup([]);
    const doc = (over: Partial<Household>) => JSON.stringify(usHousehold(over));
    raw.prepare("INSERT INTO households (id, name, data, created_at, updated_at) VALUES ('h-us', 'Home', ?, 'x', 'x')").run(doc({}));
    raw.prepare("INSERT INTO households (id, name, data, created_at, updated_at) VALUES ('h-off', 'Home', ?, 'x', 'x')").run(doc({ stores: [{ ...VONS, enabled: false }] }));
    const targets = await postalTargets(DB);
    expect(targets).toEqual([{ postal: '90210', stores: [{ name: 'Vons' }, { name: 'Target' }] }]);
  });

  it('reads a US household\'s flyers from the manual refresh with the US locale', async () => {
    const fetchMock = fakeFlippUs();
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { raw, env, cookies } = await setup();
      const cookie = cookies[OWNER]!;
      await householdWith(raw, env, cookie, OWNER, usHousehold());
      const res = await call(`${API}/flyers/refresh`, { method: 'POST', headers: { cookie } }, env);
      expect(res.status).toBe(200);
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${FLIPP_FLYERS_URL}?locale=en-us&postal_code=90210`);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Canada-only features for a US household', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('answers the branch finder, regular price refresh and T&T status with a 400', async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal('fetch', fetchMock);
    const { raw, env, cookies } = await setup();
    const cookie = cookies[OWNER]!;
    await householdWith(raw, env, cookie, OWNER, usHousehold());

    for (const path of ['/site-stores/search?q=Vons', '/site-stores/nofrills/locations?q=Dixie']) {
      const res = await call(`${API}${path}`, withCookie(cookie), env);
      expect(res.status).toBe(400);
      expect(await res.text()).toBe('Only available for Canadian stores');
    }
    const refresh = await call(`${API}/site-prices/refresh`, withCookie(cookie, { method: 'POST' }), env);
    expect(refresh.status).toBe(400);
    expect(await refresh.text()).toBe('Only available for Canadian stores');
    const tnt = await call(`${API}/tnt-sync/status`, withCookie(cookie), env);
    expect(tnt.status).toBe(400);
    expect(await tnt.text()).toBe('Only available for Canadian stores');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaves the regular-price batch with no US household, so the Sunday job reads only Canadian ones', async () => {
    const { DB, raw } = await setup([]);
    const loblaw: Store = {
      id: 'no-frills',
      name: 'No Frills',
      enabled: true,
      priceMatches: true,
      group: 'Loblaw',
      siteStore: { banner: 'nofrills', storeId: '1234', label: 'No Frills · 1000 Dixie Rd' },
    };
    raw.prepare("INSERT INTO households (id, name, data, created_at, updated_at) VALUES ('h-us', 'Home', ?, 'x', 'x')").run(JSON.stringify(usHousehold({ stores: [loblaw] })));
    expect(await nextSiteHousehold(DB)).toBeNull();
    raw.prepare("INSERT INTO households (id, name, data, created_at, updated_at) VALUES ('h-ca', 'Home', ?, 'x', 'x')").run(JSON.stringify({ ...defaultHousehold(), postalCode: 'L5L 3T4', stores: [loblaw] }));
    expect(await nextSiteHousehold(DB)).toBe('h-ca');
  });
});

describe('US store presets offered to a US household', () => {
  it('has the US chains and no Canadian-only ones', () => {
    expect(presetsForRegion('US').map((p) => p.id)).toContain('us-vons');
    expect(presetsForRegion('US').map((p) => p.id)).not.toContain('loblaws');
  });
});
