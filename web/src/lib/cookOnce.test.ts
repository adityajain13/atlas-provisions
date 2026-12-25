import { describe, expect, it } from 'vitest';
import { defaultHousehold, type Household } from '@provisions/shared';
import { DEFAULT_BATCH_DAYS, batchDaysOf, canTakeOffDay, cookOnceSummaryParts, withBatchDays } from './cookOnce';

const house = (batchMeals: Household['batchMeals']): Household => ({ ...defaultHousehold(), batchMeals });

describe('cook once helpers', () => {
  it('starts a new slot on the weekdays', () => {
    expect(DEFAULT_BATCH_DAYS).toEqual(['mon', 'tue', 'wed', 'thu', 'fri']);
  });

  it('reads a slot as its days in week order, or null when it is not cooked once', () => {
    const h = house([{ slot: 'lunch', days: ['fri', 'mon', 'wed'] }]);
    expect(batchDaysOf(h, 'lunch')).toEqual(['mon', 'wed', 'fri']);
    expect(batchDaysOf(h, 'dinner')).toBeNull();
  });

  it('sets and clears a slot, keeping one entry per slot in slot order', () => {
    let h = house([]);
    h = withBatchDays(h, 'dinner', ['sat', 'sun']);
    h = withBatchDays(h, 'breakfast', ['mon', 'tue']);
    expect(h.batchMeals).toEqual([
      { slot: 'breakfast', days: ['mon', 'tue'] },
      { slot: 'dinner', days: ['sun', 'sat'] },
    ]);
    h = withBatchDays(h, 'breakfast', null);
    expect(h.batchMeals.map((b) => b.slot)).toEqual(['dinner']);
  });

  it('will not take a slot below two days', () => {
    expect(canTakeOffDay(['mon', 'tue'])).toBe(false);
    expect(canTakeOffDay(['mon', 'tue', 'wed'])).toBe(true);
  });

  it('summarises weekday batches, and counts other days', () => {
    expect(cookOnceSummaryParts(house([{ slot: 'lunch', days: DEFAULT_BATCH_DAYS }]))).toEqual(['weekday lunches cooked once']);
    expect(
      cookOnceSummaryParts(
        house([
          { slot: 'dinner', days: ['sun', 'mon', 'tue'] },
          { slot: 'breakfast', days: DEFAULT_BATCH_DAYS },
        ]),
      ),
    ).toEqual(['weekday breakfasts cooked once', '3 dinners cooked once']);
    expect(cookOnceSummaryParts(house([]))).toEqual([]);
  });
});
