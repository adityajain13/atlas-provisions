import { describe, expect, it } from 'vitest';
import { HouseholdSchema, defaultHousehold } from './index';
import {
  cleanEmail,
  cleanHouseholdName,
  defaultHouseholdName,
  longDate,
  nextMonthStart,
  parseCap,
  usageCapsFrom,
  usageLimitMessage,
  usageLine,
  usageMonth,
} from './households';

describe('parseCap', () => {
  it('takes a whole number of zero or more, and keeps the fallback for anything else', () => {
    expect(parseCap('0', 30)).toBe(0);
    expect(parseCap(' 12 ', 30)).toBe(12);
    expect(parseCap(undefined, 30)).toBe(30);
    expect(parseCap('', 30)).toBe(30);
    expect(parseCap('-1', 30)).toBe(30);
    expect(parseCap('2.5', 30)).toBe(30);
    expect(parseCap('twenty', 30)).toBe(30);
  });
});

describe('usageCapsFrom', () => {
  it('reads the three env vars, with defaults of 20, 30 and 30', () => {
    expect(usageCapsFrom({})).toEqual({ plan: 20, receipt: 30, prep: 30, swap: 60 });
    expect(usageCapsFrom({ PLAN_CAP_MONTHLY: '5', RECEIPT_CAP_MONTHLY: '0', PREP_CAP_MONTHLY: 'x', SWAP_CAP_MONTHLY: '7' })).toEqual({
      plan: 5,
      receipt: 0,
      prep: 30,
      swap: 7,
    });
  });
});

describe('months', () => {
  it('takes the month of a Toronto day', () => {
    expect(usageMonth('2026-11-05')).toBe('2026-11');
  });

  it('gives the first day of the next month, across a year end', () => {
    expect(nextMonthStart('2026-11')).toBe('2026-12-01');
    expect(nextMonthStart('2026-12')).toBe('2027-01-01');
    expect(nextMonthStart('2026-02')).toBe('2026-03-01');
  });

  it('writes a date in words', () => {
    expect(longDate('2026-12-01')).toBe('December 1, 2026');
  });
});

describe('usage messages', () => {
  it('names the cap and the reset date', () => {
    expect(usageLimitMessage('plan', 20, '2026-11')).toBe(
      'This household has used its 20 plans for this month. Resets on December 1, 2026.',
    );
    expect(usageLimitMessage('plan', 1, '2026-11')).toBe(
      'This household has used its 1 plan for this month. Resets on December 1, 2026.',
    );
    expect(usageLimitMessage('receipt', 30, '2026-12')).toBe(
      'This household has used its 30 receipt scans for this month. Resets on January 1, 2027.',
    );
  });

  it('lists the month’s use against the caps', () => {
    expect(usageLine({ plan: 3, receipt: 2, prep: 0, swap: 0 }, { plan: 20, receipt: 30, prep: 30, swap: 60 })).toBe(
      'This month: 3 of 20 plans · 2 of 30 receipt scans · 0 of 30 prep refreshes · 0 of 60 swaps',
    );
    expect(usageLine({ plan: 1, receipt: 0, prep: 0, swap: 1 }, { plan: 1, receipt: 30, prep: 30, swap: 1 })).toBe(
      'This month: 1 of 1 plan · 0 of 30 receipt scans · 0 of 30 prep refreshes · 1 of 1 swap',
    );
  });

  it('says there are no limits for a household with no caps, with singular labels for one', () => {
    const caps = { plan: 20, receipt: 30, prep: 30, swap: 60 };
    expect(usageLine({ plan: 3, receipt: 2, prep: 0, swap: 4 }, caps, true)).toBe(
      'This month: 3 plans · 2 receipt scans · 0 prep refreshes · 4 swaps (no limits)',
    );
    expect(usageLine({ plan: 1, receipt: 1, prep: 0, swap: 1 }, caps, true)).toBe(
      'This month: 1 plan · 1 receipt scan · 0 prep refreshes · 1 swap (no limits)',
    );
  });
});

describe('addresses and names', () => {
  it('trims and lower-cases an address, and rejects anything that is not one', () => {
    expect(cleanEmail('  Owner@Example.COM ')).toBe('owner@example.com');
    expect(cleanEmail('no-at-sign')).toBeNull();
    expect(cleanEmail('a b@example.com')).toBeNull();
    expect(cleanEmail(42)).toBeNull();
    expect(cleanEmail(`${'a'.repeat(250)}@example.com`)).toBeNull();
  });

  it('trims a household name and keeps it to 60 characters', () => {
    expect(cleanHouseholdName('  The Smiths ')).toBe('The Smiths');
    expect(cleanHouseholdName('   ')).toBeNull();
    expect(cleanHouseholdName('x'.repeat(61))).toBeNull();
    expect(cleanHouseholdName('x'.repeat(60))).toHaveLength(60);
  });

  it('names a new household after the address', () => {
    expect(defaultHouseholdName('alex@example.com')).toBe("alex's household");
  });
});

describe('setupDone', () => {
  it('is optional: a household saved before setup existed parses without it, and so counts as done', () => {
    const { setupDone: _ignored, ...older } = { ...defaultHousehold(), setupDone: true };
    const parsed = HouseholdSchema.parse(older);
    expect(parsed.setupDone).toBeUndefined();
  });

  it('keeps true and false, and rejects anything that is not a boolean', () => {
    expect(HouseholdSchema.parse({ ...defaultHousehold(), setupDone: false }).setupDone).toBe(false);
    expect(HouseholdSchema.parse({ ...defaultHousehold(), setupDone: true }).setupDone).toBe(true);
    expect(HouseholdSchema.safeParse({ ...defaultHousehold(), setupDone: 'no' }).success).toBe(false);
  });
});

describe('seasonal preference and staples with no catalogue id', () => {
  it('defaults the season preference on and the custom staples to none, for a household saved before them', () => {
    const { preferSeasonal: _p, onHandCustom: _o, ...old } = defaultHousehold();
    const parsed = HouseholdSchema.parse(old);
    expect(parsed.preferSeasonal).toBe(true);
    expect(parsed.onHandCustom).toEqual([]);
  });

  it('keeps a turned-off preference and a custom staple', () => {
    const parsed = HouseholdSchema.parse({ ...defaultHousehold(), preferSeasonal: false, onHandCustom: ['Lao Gan Ma'] });
    expect(parsed.preferSeasonal).toBe(false);
    expect(parsed.onHandCustom).toEqual(['Lao Gan Ma']);
  });
});

describe('recipe step detail', () => {
  it('defaults to short for a household saved before it existed', () => {
    const { recipeDetail: _r, ...older } = defaultHousehold();
    expect(HouseholdSchema.parse(older).recipeDetail).toBe('short');
    expect(defaultHousehold().recipeDetail).toBe('short');
  });

  it('keeps detailed, and rejects any other value', () => {
    expect(HouseholdSchema.parse({ ...defaultHousehold(), recipeDetail: 'detailed' }).recipeDetail).toBe('detailed');
    expect(HouseholdSchema.safeParse({ ...defaultHousehold(), recipeDetail: 'long' }).success).toBe(false);
  });
});
