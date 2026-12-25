import { describe, expect, it } from 'vitest';
import { TIPS_KEY, dismissTip, isTipDismissed, type TipStore } from './tips';

function memoryStore(initial: Record<string, string> = {}): TipStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k]! : null),
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

const broken: TipStore = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('quota');
  },
};

describe('tips storage', () => {
  it('shows a tip until it is dismissed', () => {
    const s = memoryStore();
    expect(isTipDismissed('week', s)).toBe(false);
    dismissTip('week', s);
    expect(isTipDismissed('week', s)).toBe(true);
  });

  it('keeps each tip id apart and stores them under ap.tips', () => {
    const s = memoryStore();
    dismissTip('week', s);
    expect(isTipDismissed('list', s)).toBe(false);
    expect(JSON.parse(s.data[TIPS_KEY]!)).toEqual({ week: true });
    dismissTip('list', s);
    expect(JSON.parse(s.data[TIPS_KEY]!)).toEqual({ week: true, list: true });
  });

  it('reads a dismissal saved by an earlier visit', () => {
    expect(isTipDismissed('pantry', memoryStore({ [TIPS_KEY]: '{"pantry":true}' }))).toBe(true);
  });

  it('treats damaged or non-object saved values as nothing dismissed', () => {
    expect(isTipDismissed('plan-a', memoryStore({ [TIPS_KEY]: 'not json' }))).toBe(false);
    expect(isTipDismissed('plan-b', memoryStore({ [TIPS_KEY]: '["plan-b"]' }))).toBe(false);
    expect(isTipDismissed('plan-c', memoryStore({ [TIPS_KEY]: 'null' }))).toBe(false);
  });

  it('keeps a dismissal for the session when storage fails', () => {
    expect(isTipDismissed('blocked-week', broken)).toBe(false);
    dismissTip('blocked-week', broken);
    expect(isTipDismissed('blocked-week', broken)).toBe(true);
  });

  it('keeps a dismissal for the session when there is no storage at all', () => {
    dismissTip('no-store-list', undefined);
    expect(isTipDismissed('no-store-list', undefined)).toBe(true);
  });
});
