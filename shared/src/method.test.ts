// The planner setting: a household without one plans from the library, and the request schemas take an optional method.
import { describe, expect, it } from 'vitest';
import { HouseholdSchema, PlanRequestSchema, SwapRequestSchema, defaultHousehold, plannerOf } from './index';

describe('plannerOf', () => {
  it('is the recipe library when the household has no setting', () => {
    expect(plannerOf({})).toBe('library');
    expect(plannerOf(defaultHousehold())).toBe('library');
  });

  it('is the household setting when it has one', () => {
    expect(plannerOf({ planner: 'claude' })).toBe('claude');
    expect(plannerOf({ planner: 'library' })).toBe('library');
  });

  it('is the request method over the household setting', () => {
    expect(plannerOf({ planner: 'library' }, 'claude')).toBe('claude');
    expect(plannerOf({ planner: 'claude' }, 'library')).toBe('library');
    expect(plannerOf({}, 'claude')).toBe('claude');
  });
});

describe('the household planner setting', () => {
  it('parses a household stored before the setting existed, and leaves it unset', () => {
    const stored = { ...defaultHousehold() } as Record<string, unknown>;
    delete stored.planner;
    const parsed = HouseholdSchema.parse(stored);
    expect(parsed.planner).toBeUndefined();
    expect(parsed).toEqual(stored);
  });

  it('keeps a chosen planner and rejects any other value', () => {
    expect(HouseholdSchema.parse({ ...defaultHousehold(), planner: 'claude' }).planner).toBe('claude');
    expect(HouseholdSchema.safeParse({ ...defaultHousehold(), planner: 'gpt' }).success).toBe(false);
  });
});

describe('request methods', () => {
  const plan = { weekOf: '2027-01-03', budget: 150, cravings: [], overrides: [], useItUp: false };

  it('takes an optional method on a plan request, and rejects an unknown one', () => {
    expect(PlanRequestSchema.parse(plan).method).toBeUndefined();
    expect(PlanRequestSchema.parse({ ...plan, method: 'claude' }).method).toBe('claude');
    expect(PlanRequestSchema.safeParse({ ...plan, method: 'pasta' }).success).toBe(false);
  });

  it('takes an optional method on a swap request', () => {
    expect(SwapRequestSchema.parse({ mealIds: ['mon-dinner'] }).method).toBeUndefined();
    expect(SwapRequestSchema.parse({ mealIds: ['mon-dinner'], method: 'library' }).method).toBe('library');
  });
});
