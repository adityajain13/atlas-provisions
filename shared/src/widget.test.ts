import { describe, expect, it } from 'vitest';
import { eatersLabel, sundayOnOrBefore, widgetPrepDate } from './widget';

describe('sundayOnOrBefore', () => {
  it('is the date itself on a Sunday, and the Sunday before on any other day', () => {
    expect(sundayOnOrBefore('2026-11-08')).toBe('2026-11-08');
    expect(sundayOnOrBefore('2026-11-10')).toBe('2026-11-08');
    expect(sundayOnOrBefore('2026-11-14')).toBe('2026-11-08');
    expect(sundayOnOrBefore('2027-01-02')).toBe('2026-12-27');
  });
});

describe('widgetPrepDate', () => {
  it('is today on the prep day, and the next prep day otherwise, rolling into the next week', () => {
    expect(widgetPrepDate('2026-11-10', 'tue')).toEqual({ isPrepDay: true, date: '2026-11-10' });
    expect(widgetPrepDate('2026-11-10', 'thu')).toEqual({ isPrepDay: false, date: '2026-11-12' });
    expect(widgetPrepDate('2026-11-10', 'sun')).toEqual({ isPrepDay: false, date: '2026-11-15' });
    expect(widgetPrepDate('2026-11-10', 'mon')).toEqual({ isPrepDay: false, date: '2026-11-16' });
  });

  it('is null when the household has no prep day', () => {
    expect(widgetPrepDate('2026-11-10', null)).toBeNull();
  });
});

describe('eatersLabel', () => {
  const people = new Map([
    ['ann', 'Ann'],
    ['ben', 'Ben'],
  ]);
  it('names the eaters the way the Week screen does', () => {
    expect(eatersLabel([], people)).toBe('');
    expect(eatersLabel(['ann'], people)).toBe('Ann');
    expect(eatersLabel(['ann', 'ben'], people)).toBe('Both');
    expect(eatersLabel(['ann', 'guest-1'], people)).toBe('2 people');
    expect(eatersLabel(['guest-1'], people)).toBe('Guest');
  });
});
