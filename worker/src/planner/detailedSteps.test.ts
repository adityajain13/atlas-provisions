// Recipe steps: a short household's planner text and tool are the same bytes as before the setting; a detailed one
// gets its own rule, longer steps, and room for them in the reply.
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { defaultHousehold, expandWeek, type FixedCost, type Household, type PlanRequest } from '@provisions/shared';
import { anthropicClient } from './claude';
import { buildAvailable, buildPayload, DETAILED_STEP_LIMIT, plannerSystem, submitPlanTool, swapPrompt } from './prompt';
import { toolReply } from '../testing/sse';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const noFixed: FixedCost = { cost: 0, listItems: [], macrosByPerson: {}, leftovers: [], needs: [], issues: [] };
const PLAN_INPUT = { meals: [{ id: 'thu-dinner', slotId: 'thu-dinner', name: 'Chili', ingredients: [], activeMinutes: 30, steps: [], tags: [] }], notes: 'ok' };

const DETAILED_RULE_START = 'Steps are detailed: 5–10 steps per cooked meal;';

describe('a short household keeps the planner text and tool it had before', () => {
  it('pins the short submit_plan tool and swap text by hash', () => {
    expect(sha(JSON.stringify(submitPlanTool(true)))).toBe('ed4497278b527eeb42ac5bffde446f1ced7d602cf67e4fd5e480e7fd6b7c72e2');
    expect(sha(JSON.stringify(submitPlanTool(false)))).toBe('4883a3d1dc79ab2dcb1d9c9679a503e1b98efac7c2920416786b03b46bbb7c76');
    expect(submitPlanTool(true, false)).toBe(submitPlanTool(true));
    expect(submitPlanTool(false, false)).toBe(submitPlanTool(false));
    expect(sha(swapPrompt(true))).toBe('fb1c834984d73e0f7e67715ca72ad5c5e5c5d72546ab97118a03829df2422a90');
  });

  it('pins the short system prompt for every variant, Canada and US', () => {
    const pinned: [{ prep: boolean; leftovers: boolean; region?: 'US' }, string][] = [
      [{ prep: true, leftovers: true }, '5dbdfe27f28b0f0c1f8af07cf7a823817cfc4dd2465a4bf79d2f08b6e0c44563'],
      [{ prep: true, leftovers: true, region: 'US' }, 'd52fd321d5dd9dc14b6be86d010a2ed9f3447a647877e7094839b64615ef8423'],
      [{ prep: true, leftovers: false }, '2ce2bc77e0f1386e6400d3d7f42ea0ad19eeab2780d976c8fba109fe26c91c67'],
      [{ prep: false, leftovers: true }, '6e277ebe2469f7025887142358c24e99cec97ef1e60cdfa6ad537d74cccc8b6c'],
      [{ prep: false, leftovers: false }, 'ab11b49ce35c23845dbd6bfd3e077192edd6f7ae42bedf25b049f824a89e0360'],
    ];
    for (const [opts, hash] of pinned) {
      expect(sha(plannerSystem(opts))).toBe(hash);
      expect(plannerSystem({ ...opts, detailed: false })).toBe(plannerSystem(opts));
    }
  });
});

describe('a detailed household', () => {
  it('adds the detailed rule and drops the four-step limit, in every variant', () => {
    for (const opts of [{ prep: true, leftovers: true }, { prep: false, leftovers: false }, { prep: true, leftovers: false, region: 'US' as const }]) {
      const text = plannerSystem({ ...opts, detailed: true });
      expect(text).not.toBe(plannerSystem(opts));
      expect(text).toContain(DETAILED_RULE_START);
      expect(text).toContain('(°F and °C)');
      expect(text).toContain("'until golden and the onions are soft, about 8 minutes'");
      expect(text).toContain('Mention resting, seasoning to taste and how to hold leftovers where it matters.');
      expect(text).toContain('Keep output short: steps as the next rule sets, 2 tags');
      expect(text).not.toContain('at most 4 steps per meal');
    }
  });

  it('keeps the rest of the prompt as it is, so only the step lines differ', () => {
    const short = plannerSystem({ prep: true, leftovers: true }).split('\n');
    const detailed = plannerSystem({ prep: true, leftovers: true, detailed: true }).split('\n');
    expect(detailed.filter((line) => !short.includes(line))).toHaveLength(2);
    expect(short.filter((line) => !detailed.includes(line))).toHaveLength(1);
  });

  it('is cached like the other variants: the same bytes on every call', () => {
    expect(plannerSystem({ prep: true, leftovers: true, detailed: true })).toBe(plannerSystem({ prep: true, leftovers: true, detailed: true }));
  });

  it('gets a submit_plan tool that allows up to ten steps, with the prep property kept when there is a prep day', () => {
    const tool = submitPlanTool(true, true).input_schema as { properties: { meals: { items: { properties: { steps: { maxItems: number } } } } } };
    expect(tool.properties.meals.items.properties.steps.maxItems).toBe(DETAILED_STEP_LIMIT);
    expect(DETAILED_STEP_LIMIT).toBe(10);
    expect(submitPlanTool(true, true).input_schema).toHaveProperty('properties.prep');
    expect(submitPlanTool(false, true).input_schema).not.toHaveProperty('properties.prep');
    expect(submitPlanTool(true, true)).toBe(submitPlanTool(true, true));
  });

  it('sends the detailed flag in the payload, and only then', () => {
    const household: Household = defaultHousehold();
    const request: PlanRequest = { weekOf: '2026-11-15', budget: 150, cravings: [], overrides: [], useItUp: true };
    const cells = expandWeek(household, request).cells;
    const build = (h: Household) => buildPayload({ household: h, request, cells, fixed: [], fixedCost: noFixed, available: buildAvailable([], noFixed), recentDinnerNames: [] });
    expect(build(household)).not.toHaveProperty('recipeDetail');
    expect(build({ ...household, recipeDetail: 'short' })).not.toHaveProperty('recipeDetail');
    expect(build({ ...household, recipeDetail: 'detailed' }).recipeDetail).toBe('detailed');
  });
});

describe('the plan call for a detailed household', () => {
  const bodyOf = (call: unknown[]) => JSON.parse((call[1] as RequestInit).body as string);

  it('asks for 25% more output and the ten-step tool', async () => {
    const fetchImpl = vi.fn(async () => toolReply(PLAN_INPUT)) as unknown as typeof fetch;
    await anthropicClient('k', 'm', fetchImpl).submitPlan('s', { weekOf: '2026-11-15', recipeDetail: 'detailed' });
    const body = bodyOf((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as unknown[]);
    expect(body.max_tokens).toBe(20000);
    expect(body.tools[0]).toEqual(submitPlanTool(false, true));
  });

  it('keeps 16000 output tokens and the short tool for a short household', async () => {
    const fetchImpl = vi.fn(async () => toolReply(PLAN_INPUT)) as unknown as typeof fetch;
    await anthropicClient('k', 'm', fetchImpl).submitPlan('s', { weekOf: '2026-11-15' });
    const body = bodyOf((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as unknown[]);
    expect(body.max_tokens).toBe(16000);
    expect(body.tools[0]).toEqual(submitPlanTool(false));
  });
});
