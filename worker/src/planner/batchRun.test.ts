import { describe, expect, it, vi } from 'vitest';
import {
  INGREDIENT_BY_ID,
  defaultHousehold,
  expandWeek,
  matchFlyerItem,
  scoreDeals,
  type Deal,
  type FlyerItem,
  type Household,
  type MatchedItem,
  type PlanRequest,
  type RawMeal,
  type RawPlan,
  type SlotCell,
} from '@provisions/shared';
import flyer from '../../fixtures/flyer-sample.json';
import type { PlannerClient } from './claude';
import { runPlanner } from './run';

const matched: MatchedItem[] = (flyer as FlyerItem[]).map(matchFlyerItem).filter((m): m is MatchedItem => m !== null);
const deals: Deal[] = scoreDeals(matched, {
  history: [],
  neverBuy: [],
  alwaysBuy: [],
  allergens: [],
  shoppingDate: '2026-11-15',
  householdSize: 2,
});
const SPREAD_IDS = [...new Set(deals.map((d) => d.ingredientId))]
  .filter((id) => INGREDIENT_BY_ID[id]!.baseUnit === 'kg')
  .slice(0, 8);
/** A different cheap ingredient for each group of three cells, so no non-staple is in more than three meals. */
const spreadId = (i: number) => SPREAD_IDS[Math.floor(i / 3) % SPREAD_IDS.length]!;
const QTY = 0.1;

function household(over: Partial<Household> = {}): Household {
  const h = defaultHousehold();
  return {
    ...h,
    stores: h.stores.map((s) => ({ ...s, enabled: ['No Frills', 'FreshCo', 'Walmart'].includes(s.name) })),
    people: [
      { id: 'ann', name: 'Ann', dietTags: [], allergies: [] },
      { id: 'ben', name: 'Ben', dietTags: [], allergies: [] },
    ],
    ...over,
  };
}

const request = (over: Partial<PlanRequest> = {}): PlanRequest => ({
  weekOf: '2026-12-27',
  budget: 150,
  cravings: [],
  overrides: [],
  useItUp: false,
  ...over,
});

/** The week's cells in plan order, so the fake model can index them the same way every call. */
const cellsOf = (h: Household, req: PlanRequest): SlotCell[] => expandWeek(h, req).cells;

/**
 * A week answer: every cell gets a plain meal, except the lunches on `batchDays`, which are one cooked meal on the first of
 * them (with its leftovers on the others). `leftoverIngredients` gives a leftover day an ingredient of its own, which is wrong.
 */
function batchAnswer(all: SlotCell[], batchDays: string[], opts: { leftoverIngredients?: boolean } = {}) {
  return (payload: { slots: { id: string; day: string; slot: string }[] }): RawPlan => {
    const meals: RawMeal[] = [];
    const batch = payload.slots.filter((s) => s.slot === 'lunch' && batchDays.includes(s.day));
    const cook = batch[0];
    const cookId = cook ? `b-${cook.day}-lunch` : '';
    for (const s of payload.slots) {
      const i = all.findIndex((c) => `${c.day}-${c.slot}` === s.id);
      if (cook && s.id === cook.id) {
        meals.push({
          id: cookId,
          slotId: s.id,
          name: 'Chili',
          ingredients: [{ id: spreadId(i), qty: QTY }],
          activeMinutes: 40,
          steps: ['Simmer the beans'],
          tags: [],
          makesLeftoversFor: batch.slice(1).map((b) => `b-${b.day}-lunch`),
        } as RawMeal);
      } else if (cook && batch.some((b) => b.id === s.id)) {
        meals.push({
          id: `b-${s.day}-lunch`,
          slotId: s.id,
          name: 'Chili',
          ingredients: opts.leftoverIngredients ? [{ id: spreadId(i), qty: QTY }] : [],
          activeMinutes: 5,
          usesLeftoversFrom: cookId,
          steps: [],
          tags: [],
        } as RawMeal);
      } else {
        meals.push({
          id: `p-${s.id}`,
          slotId: s.id,
          name: `Meal ${s.id}`,
          ingredients: [{ id: spreadId(i), qty: QTY }],
          activeMinutes: 20,
          steps: ['Cook'],
          tags: [],
        });
      }
    }
    return { meals, notes: 'fake' };
  };
}

function scripted(answer: (payload: { slots: { id: string; day: string; slot: string }[] }) => RawPlan) {
  const seen: { system: { cached: string } | string; payload: Record<string, unknown> }[] = [];
  const submitPlan = vi.fn(async (system: unknown, payload: unknown) => {
    seen.push({ system: system as { cached: string }, payload: structuredClone(payload) as Record<string, unknown> });
    return answer(payload as { slots: { id: string; day: string; slot: string }[] });
  });
  const client: PlannerClient = { submitPlan };
  return { client, seen };
}

const BATCH_RULE = 'batchMeals: for each, plan ONE meal';
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'];

describe('runPlanner with a cook-once lunch', () => {
  it('sends the batch with its portions, and the rule in the system text', async () => {
    const h = household({ batchMeals: [{ slot: 'lunch', days: ['mon', 'tue', 'wed', 'thu', 'fri'] }] });
    const req = request();
    const all = cellsOf(h, req);
    const { client, seen } = scripted(batchAnswer(all, WEEKDAYS));
    await runPlanner({ household: h, request: req, deals, matched, client, recentDinnerNames: [], neverBuy: [], maxAttempts: 1 });

    const payload = seen[0]!.payload as { batchMeals?: unknown };
    expect(payload.batchMeals).toEqual([{ slot: 'lunch', days: ['mon', 'tue', 'wed', 'thu', 'fri'], firstDay: 'mon', portions: 10 }]);
    expect((seen[0]!.system as { cached: string }).cached).toContain(BATCH_RULE);
  });

  it('plans one cooked lunch with the others as its leftovers, and adds the freezing and thawing steps', async () => {
    const h = household({ batchMeals: [{ slot: 'lunch', days: ['mon', 'tue', 'wed', 'thu', 'fri'] }] });
    const req = request();
    const all = cellsOf(h, req);
    const { client } = scripted(batchAnswer(all, WEEKDAYS));
    const plan = await runPlanner({ household: h, request: req, deals, matched, client, recentDinnerNames: [], neverBuy: [], maxAttempts: 1 });

    expect(plan.issues.filter((i) => i.severity === 'error')).toEqual([]);
    const cooked = plan.meals.find((m) => m.id === 'b-mon-lunch')!;
    expect(cooked.makesLeftoversFor).toEqual(['b-tue-lunch', 'b-wed-lunch', 'b-thu-lunch', 'b-fri-lunch']);
    expect(cooked.eaters).toEqual(['ann', 'ben']);
    expect(plan.meals.find((m) => m.id === 'b-wed-lunch')!.usesLeftoversFrom).toBe('b-mon-lunch');
    // Friday is a frozen day: the cooking day freezes it, and Thursday (the night before) carries the thaw step.
    expect(cooked.steps).toContain('Freeze the Friday portions of Chili after it cools.');
    expect(plan.meals.find((m) => m.id === 'b-thu-lunch')!.steps).toEqual(["Move Friday's Chili from the freezer to the fridge the night before."]);
  });

  it('reports a leftover day that has ingredients of its own as a batch error', async () => {
    const h = household({ batchMeals: [{ slot: 'lunch', days: ['mon', 'tue', 'wed'] }] });
    const req = request();
    const all = cellsOf(h, req);
    const { client } = scripted(batchAnswer(all, ['mon', 'tue', 'wed'], { leftoverIngredients: true }));
    const plan = await runPlanner({ household: h, request: req, deals, matched, client, recentDinnerNames: [], neverBuy: [], maxAttempts: 1 });
    expect(plan.issues.map((i) => i.check)).toContain('batch');
  });

  it('sends no batch to a household that has none', async () => {
    const h = household();
    const req = request();
    const all = cellsOf(h, req);
    const { client, seen } = scripted(batchAnswer(all, []));
    await runPlanner({ household: h, request: req, deals, matched, client, recentDinnerNames: [], neverBuy: [], maxAttempts: 1 });
    expect('batchMeals' in seen[0]!.payload).toBe(false);
    expect((seen[0]!.system as { cached: string }).cached).not.toContain(BATCH_RULE);
  });
});
