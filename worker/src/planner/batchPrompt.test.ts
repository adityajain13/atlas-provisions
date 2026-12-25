import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { defaultHousehold, expandWeek, type BatchPlan, type PlanRequest, type SlotCell } from '@provisions/shared';
import {
  buildAvailable,
  buildPayload,
  leftoverChainsOf,
  plannerSystem,
  submitPlanTool,
  swapPrompt,
  type PayloadInput,
} from './prompt';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * The planner's prompt variants and the submit_plan tool, as they were before cook once. A household without batch meals
 * must be sent exactly these bytes, so each hash is pinned. A change here changes what every household is asked.
 */
const PINNED: Record<string, string> = {
  "sys:true:true:true:undefined": 'a915cdd94380268e20ca893d8631cf17b096cae10394fcb146da739299b3aefb',
  "sys:true:true:true:CA": 'a915cdd94380268e20ca893d8631cf17b096cae10394fcb146da739299b3aefb',
  "sys:true:true:true:US": '372ed7c52faf1fc197d0e27201672ce9e009326379fd36562de18a8824eab8ce',
  "sys:true:true:false:undefined": '5dbdfe27f28b0f0c1f8af07cf7a823817cfc4dd2465a4bf79d2f08b6e0c44563',
  "sys:true:true:false:CA": '5dbdfe27f28b0f0c1f8af07cf7a823817cfc4dd2465a4bf79d2f08b6e0c44563',
  "sys:true:true:false:US": 'd52fd321d5dd9dc14b6be86d010a2ed9f3447a647877e7094839b64615ef8423',
  "sys:true:false:true:undefined": 'e7aca8d21141478104894425918dbd33e9994526b3d25a7db3862a6ad35125fe',
  "sys:true:false:true:CA": 'e7aca8d21141478104894425918dbd33e9994526b3d25a7db3862a6ad35125fe',
  "sys:true:false:true:US": '0e664acfbda4c3f46c9507d671889c0c82d0b29a33c34d716c46b693b2b0cdaa',
  "sys:true:false:false:undefined": '2ce2bc77e0f1386e6400d3d7f42ea0ad19eeab2780d976c8fba109fe26c91c67',
  "sys:true:false:false:CA": '2ce2bc77e0f1386e6400d3d7f42ea0ad19eeab2780d976c8fba109fe26c91c67',
  "sys:true:false:false:US": '32c7a431ef5883eb3e984ae813226bfd9953daa75a7aa138fc1ad5ae99a3fe01',
  "sys:false:true:true:undefined": 'adc4538d96fdba32c8621e60ef3ed286afcddfb58b43467cdcbead5055af5ead',
  "sys:false:true:true:CA": 'adc4538d96fdba32c8621e60ef3ed286afcddfb58b43467cdcbead5055af5ead',
  "sys:false:true:true:US": '91fd03610a3c5ab45a65c6c130b8256ca6273d195a0f89803ee82e2ab2d0be5f',
  "sys:false:true:false:undefined": '6e277ebe2469f7025887142358c24e99cec97ef1e60cdfa6ad537d74cccc8b6c',
  "sys:false:true:false:CA": '6e277ebe2469f7025887142358c24e99cec97ef1e60cdfa6ad537d74cccc8b6c',
  "sys:false:true:false:US": 'ad5fc513b173a11c7a8f2f34322b16ebe2cdaefd4eb35ba5096297ca2fbde4a8',
  "sys:false:false:true:undefined": '5647c725ef933ddeba377434c26d693e1de071624d948b8841b0d6a59f6479b6',
  "sys:false:false:true:CA": '5647c725ef933ddeba377434c26d693e1de071624d948b8841b0d6a59f6479b6',
  "sys:false:false:true:US": '18dfe630e18a8e377d5229c0e0c5029fae485d07bc8744d72d1a12b2e7ab1dfa',
  "sys:false:false:false:undefined": 'ab11b49ce35c23845dbd6bfd3e077192edd6f7ae42bedf25b049f824a89e0360',
  "sys:false:false:false:CA": 'ab11b49ce35c23845dbd6bfd3e077192edd6f7ae42bedf25b049f824a89e0360',
  "sys:false:false:false:US": '14eeb0a961a09af0a71993eb628388aae5e8660686ef400e918d270668cc2d4a',
  "swap1": 'fb1c834984d73e0f7e67715ca72ad5c5e5c5d72546ab97118a03829df2422a90',
  "swap0": '3c0d9f995fb7684d149e95befb33f5ae78e16eed9e367e038107a9b7405b435d',
  "tool1": 'ed4497278b527eeb42ac5bffde446f1ced7d602cf67e4fd5e480e7fd6b7c72e2',
  "tool0": '4883a3d1dc79ab2dcb1d9c9679a503e1b98efac7c2920416786b03b46bbb7c76',
  "toolD1": '564fbbf4dedd7d669628462d44d2c04e23016574466184251f90f2209d39e4f2',
  "toolD0": '2c2f4bc0df2e8eb1cce7361e4cb8656e1d22985fdbcc02085b5175fb2b6fca94',
};

describe('planner variants without cook once', () => {
  it('keep their bytes for every prep, leftover, detail and region combination', () => {
    const got: Record<string, string> = {};
    for (const prep of [true, false])
      for (const leftovers of [true, false])
        for (const detailed of [true, false])
          for (const region of [undefined, 'CA', 'US'] as const) {
            got[`sys:${prep}:${leftovers}:${detailed}:${region}`] = sha(plannerSystem({ prep, leftovers, detailed, region }));
          }
    got.swap1 = sha(swapPrompt(true));
    got.swap0 = sha(swapPrompt(false));
    got.tool1 = sha(JSON.stringify(submitPlanTool(true)));
    got.tool0 = sha(JSON.stringify(submitPlanTool(false)));
    got.toolD1 = sha(JSON.stringify(submitPlanTool(true, true)));
    got.toolD0 = sha(JSON.stringify(submitPlanTool(false, true)));
    expect(got).toEqual(PINNED);
  });

  it('are the same when the batch flag is off, or the list is empty', () => {
    expect(plannerSystem({ prep: true, leftovers: true, batch: false })).toBe(plannerSystem({ prep: true, leftovers: true }));
    expect(JSON.stringify(submitPlanTool(true, false, false))).toBe(JSON.stringify(submitPlanTool(true)));
  });

  it('send no batchMeals key in the payload when the household has none', () => {
    const payload = buildPayload(input({ batchMeals: [] }));
    expect('batchMeals' in payload).toBe(false);
    expect('batchMeals' in buildPayload(input({}))).toBe(false);
  });
});

describe('cook once prompt variant', () => {
  it('adds the batch rule, and its variant is a separate cached text', () => {
    const on = plannerSystem({ prep: true, leftovers: true, batch: true });
    expect(on).toContain('batchMeals: for each, plan ONE meal on `firstDay`');
    expect(on).toContain('These leftovers don\'t count against variety.');
    expect(on).not.toBe(plannerSystem({ prep: true, leftovers: true }));
    expect(on.replace(/batchMeals: for each[^\n]*\n/, '')).toBe(plannerSystem({ prep: true, leftovers: true }));
  });

  it('keeps one variant per combination, so attempts send the same bytes', () => {
    expect(plannerSystem({ prep: false, leftovers: false, batch: true })).toBe(plannerSystem({ prep: false, leftovers: false, batch: true }));
  });

  it('lets a cook-once meal list the meals it feeds, and leaves the rest of the tool alone', () => {
    const links = (submitPlanTool(true, false, true).input_schema as { properties: { meals: { items: { properties: Record<string, unknown> } } } }).properties.meals.items.properties.makesLeftoversFor;
    expect(links).toEqual({ anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], description: expect.any(String) });
    expect(JSON.stringify(submitPlanTool(true, false, true).input_schema)).not.toBe(JSON.stringify(submitPlanTool(true).input_schema));
  });

  it('passes the batches in the payload, as the planner reads them', () => {
    const batchMeals: BatchPlan[] = [{ slot: 'lunch', days: ['mon', 'tue', 'wed'], firstDay: 'mon', portions: 6 }];
    const payload = buildPayload(input({ batchMeals }));
    expect(payload.batchMeals).toEqual(batchMeals);
  });

  it('makes no leftover chains into a cook-once slot', () => {
    const cells: SlotCell[] = [
      { day: 'mon', slot: 'dinner', eaters: ['ann'] },
      { day: 'tue', slot: 'lunch', eaters: ['ann'] },
      { day: 'wed', slot: 'dinner', eaters: ['ann'] },
      { day: 'thu', slot: 'lunch', eaters: ['ann'] },
    ];
    expect(leftoverChainsOf(cells)).toBe(2);
    expect(leftoverChainsOf(cells, new Set(['lunch']))).toBe(0);
    // Both dinners feed a lunch, so cooking dinner once leaves no pair to chain.
    expect(leftoverChainsOf(cells, new Set(['dinner']))).toBe(0);
    expect(leftoverChainsOf(cells, new Set(['breakfast']))).toBe(2);
  });
});

function input(over: Partial<PayloadInput>): PayloadInput {
  const household = { ...defaultHousehold(), people: [{ id: 'ann', name: 'Ann', dietTags: [], allergies: [] }] };
  const request: PlanRequest = { weekOf: '2026-12-27', budget: 150, cravings: [], overrides: [], useItUp: false };
  const cells = expandWeek(household, request).cells;
  return {
    household,
    request,
    cells,
    fixed: [],
    fixedCost: { cost: 0, listItems: [], macrosByPerson: {}, leftovers: [], needs: [], issues: [] },
    available: buildAvailable([], { cost: 0, listItems: [], macrosByPerson: {}, leftovers: [], needs: [], issues: [] }),
    recentDinnerNames: [],
    ...over,
  };
}
