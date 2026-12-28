import { describe, expect, it } from 'vitest';
import { CLAUDE_CREDITS_NOTE, PLANNER_OPTIONS, SWAP_NOTES_NEED_CLAUDE, SWAP_USE_CLAUDE, otherPlanner, plannerLine, switchPlannerLabel } from './planner';

describe('planner copy', () => {
  it('offers the recipe library first, and Claude as the one that uses credits', () => {
    expect(PLANNER_OPTIONS.map((o) => o.value)).toEqual(['library', 'claude']);
    expect(PLANNER_OPTIONS[0]!.note).toBe("Plans from the app's recipes. Instant, no Claude credits.");
    expect(PLANNER_OPTIONS[1]!.note).toBe('Writes new meals for your week each time. Uses Claude credits.');
  });

  it('says which planner a week is planned with, and names Claude credits only for Claude', () => {
    expect(plannerLine('library')).toBe('Planning from the recipe library');
    expect(plannerLine('claude')).toBe('Planning with Claude (uses Claude credits)');
  });

  it('switches to the other planner, with the link saying what that costs', () => {
    expect(otherPlanner('library')).toBe('claude');
    expect(otherPlanner('claude')).toBe('library');
    expect(switchPlannerLabel('library')).toBe('Use Claude instead (uses Claude credits)');
    expect(switchPlannerLabel('claude')).toBe('Use the recipe library instead');
  });

  it('tells a swap that its notes need Claude, and what switching costs', () => {
    expect(`${SWAP_NOTES_NEED_CLAUDE} ${SWAP_USE_CLAUDE}`).toBe('Notes need Claude. Use Claude for this swap (uses Claude credits)');
    expect(CLAUDE_CREDITS_NOTE).toContain('Claude credits');
  });

  it('has no em dashes in any of it', () => {
    const all = [...PLANNER_OPTIONS.flatMap((o) => [o.label, o.note]), SWAP_NOTES_NEED_CLAUDE, SWAP_USE_CLAUDE, CLAUDE_CREDITS_NOTE, plannerLine('claude'), switchPlannerLabel('library')];
    for (const text of all) expect(text).not.toContain('\u2014');
  });
});
