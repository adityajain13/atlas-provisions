// The estimated-prices note on a plan: only for prices from the current flyer, and only for a week after this one.
import { describe, expect, it } from 'vitest';
import { estimatedPricesIssue } from './inputs';

const NOW = new Date('2026-12-27T15:00:00Z'); // the plan week of 2026-12-27 (a Sunday, Toronto time)

describe('estimatedPricesIssue', () => {
  it('warns when next week is planned from the current flyer', () => {
    expect(estimatedPricesIssue('current', '2027-01-03', NOW)).toMatchObject({ check: 'prices', severity: 'warning' });
  });

  it('is silent for this week, for a week priced from its own flyers, and for a past week', () => {
    expect(estimatedPricesIssue('current', '2026-12-27', NOW)).toBeUndefined();
    expect(estimatedPricesIssue('week', '2027-01-03', NOW)).toBeUndefined();
    expect(estimatedPricesIssue('overlap', '2027-01-03', NOW)).toBeUndefined();
  });
});
