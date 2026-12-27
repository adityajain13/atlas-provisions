// The motion helpers that are pure: the save cycle, the count-up easing and the money text. The hooks and components
// need a DOM, which this test setup (node) does not have, so they are checked in the browser instead.
import { describe, expect, it } from 'vitest';
import { SAVE_DONE_MS, countUpAt, dollars, nextSaveState, type SaveEvent, type SaveState } from './motion';

describe('save cycle', () => {
  it('runs idle, busy, done, idle', () => {
    let s: SaveState = 'idle';
    s = nextSaveState(s, 'start');
    expect(s).toBe('busy');
    s = nextSaveState(s, 'ok');
    expect(s).toBe('done');
    s = nextSaveState(s, 'rest');
    expect(s).toBe('idle');
  });

  it('goes back to idle when a save fails, so the form can show why', () => {
    expect(nextSaveState('busy', 'fail')).toBe('idle');
  });

  it('ignores events that do not apply in the current state', () => {
    const cases: [SaveState, SaveEvent, SaveState][] = [
      ['idle', 'ok', 'idle'],
      ['idle', 'fail', 'idle'],
      ['idle', 'rest', 'idle'],
      ['busy', 'start', 'busy'],
      ['busy', 'rest', 'busy'],
      ['done', 'start', 'done'],
      ['done', 'fail', 'done'],
    ];
    for (const [from, event, to] of cases) expect(nextSaveState(from, event)).toBe(to);
  });

  it('keeps the tick for about 1.2 seconds', () => {
    expect(SAVE_DONE_MS).toBe(1200);
  });
});

describe('count up', () => {
  it('starts at the old value and ends on the new one', () => {
    expect(countUpAt(10, 50, 0)).toBe(10);
    expect(countUpAt(10, 50, 1)).toBe(50);
  });

  it('holds the end value past the end of its time, and the start before it', () => {
    expect(countUpAt(10, 50, 2)).toBe(50);
    expect(countUpAt(10, 50, -1)).toBe(10);
  });

  it('eases out, so it moves faster at first than a straight line would', () => {
    const middle = countUpAt(0, 100, 0.5);
    expect(middle).toBeGreaterThan(50);
    expect(middle).toBeLessThan(100);
  });

  it('moves in one direction when the total goes down', () => {
    const steps = [0, 0.2, 0.4, 0.6, 0.8, 1].map((k) => countUpAt(80, 20, k));
    for (let i = 1; i < steps.length; i += 1) expect(steps[i]).toBeLessThanOrEqual(steps[i - 1]);
    expect(steps[steps.length - 1]).toBe(20);
  });
});

describe('dollars', () => {
  it('keeps two decimals, so a rolling total never shows a partial cent', () => {
    expect(dollars(0)).toBe('$0.00');
    expect(dollars(12)).toBe('$12.00');
    expect(dollars(87.456)).toBe('$87.46');
  });

  it('rounds a mid-roll value to the cent', () => {
    expect(dollars(41.3333)).toBe('$41.33');
  });
});
