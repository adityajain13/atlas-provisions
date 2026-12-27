import { describe, expect, it } from 'vitest';
import type { ViewMeal } from './planView';
import { cookedAsPlanned } from './cooked';

const WEEK = '2026-12-13';
// Wednesday 16 Dec 2026, 3pm in Toronto: lunch has been served, dinner has not.
const NOW = new Date('2026-12-16T20:00:00Z');
const meal = (over: Partial<ViewMeal> = {}): ViewMeal => ({ slot: 'lunch', who: 'Ann', name: 'Soup', detail: '', cost: null, tags: [], ...over });

describe('cookedAsPlanned', () => {
  it('is true for a past meal with no mark', () => {
    expect(cookedAsPlanned(WEEK, 'wed', meal(), NOW)).toBe(true);
  });

  it('is false for a meal still to come', () => {
    expect(cookedAsPlanned(WEEK, 'wed', meal({ slot: 'dinner' }), NOW)).toBe(false);
    expect(cookedAsPlanned(WEEK, 'thu', meal({ slot: 'lunch' }), NOW)).toBe(false);
  });

  it('is false for a meal with a mark, skipped or made instead', () => {
    expect(cookedAsPlanned(WEEK, 'wed', meal({ status: { status: 'skipped' } }), NOW)).toBe(false);
    expect(cookedAsPlanned(WEEK, 'wed', meal({ status: { status: 'replaced', madeName: 'Pizza' } }), NOW)).toBe(false);
  });

  it('is false for a leftover meal', () => {
    expect(cookedAsPlanned(WEEK, 'wed', meal({ leftover: { from: null } }), NOW)).toBe(false);
  });
});
