// The library's batch prep: items go on the prep day when the meal keeps until then, else close to cooking. Built from
// the recipes alone, in the shape the model's prep list has. No network.
import { describe, expect, it } from 'vitest';
import { PrepPlanSchema, type Day, type MealPlan, type PlannedMeal, type Recipe, type Storage } from '@provisions/shared';
import { SEED_RECIPES } from '@provisions/shared/src/recipes/seed';
import { libraryPrep, withLibraryPrep } from './prep';

const STORAGE: Storage = { containers: 'plenty', freezer: true, zipBags: true, freezerBags: true };
const base = SEED_RECIPES[0]!;

const recipe = (over: Partial<Recipe>): Recipe => ({ ...base, id: 'test-dish', name: 'Test dish', prep: [], keepsDays: 3, freezes: false, ...over });

const meal = (id: string, day: Day, recipeId: string | undefined, over: Partial<PlannedMeal> = {}): PlannedMeal => ({
  id,
  day,
  slot: 'dinner',
  name: 'Test dish',
  eaters: ['ann'],
  ingredients: [],
  activeMinutes: 10,
  steps: [],
  tags: [],
  ...(recipeId ? { recipeId } : {}),
  ...over,
});

const libraryOf = (...recipes: Recipe[]) => new Map(recipes.map((r) => [r.id, r] as const));

describe('libraryPrep', () => {
  it('does an item once on the prep day for every meal it keeps until, and says where the rest goes', () => {
    const dish = recipe({ prep: [{ text: 'Chop onions', minutes: 6, aheadDays: 0 }], keepsDays: 3 });
    const prep = libraryPrep([meal('mon-dinner', 'mon', dish.id), meal('tue-dinner', 'tue', dish.id)], libraryOf(dish), 'sun', STORAGE);

    expect(prep.day).toBe('sun');
    expect(prep.steps).toHaveLength(1);
    expect(prep.steps[0]).toMatchObject({ id: 'prep-1', task: 'Chop onions', minutes: 6, day: 'sun', forMeals: ['mon-dinner', 'tue-dinner'] });
    expect(prep.steps[0]!.useNote).toContain('Monday');
    expect(prep.steps[0]!.useNote).toContain('Tuesday');
    expect(prep.totalMinutes).toBe(6);
  });

  it('puts an item close to cooking when the meal is too far from the prep day to keep', () => {
    const dish = recipe({ prep: [{ text: 'Marinate the chicken', minutes: 5, aheadDays: 1 }], keepsDays: 3 });
    const prep = libraryPrep([meal('sat-dinner', 'sat', dish.id)], libraryOf(dish), 'sun', STORAGE);

    expect(prep.steps[0]).toMatchObject({ day: 'fri', forMeals: ['sat-dinner'] });
    expect(prep.steps[0]!.useNote).toBeUndefined();
  });

  it('does a far item on its cooking day when it has no days ahead', () => {
    const dish = recipe({ prep: [{ text: 'Soak the beans', minutes: 3, aheadDays: 0 }], keepsDays: 2 });
    const prep = libraryPrep([meal('sat-dinner', 'sat', dish.id)], libraryOf(dish), 'sun', STORAGE);
    expect(prep.steps[0]!.day).toBe('sat');
  });

  it('never puts an item before the week or after its meal', () => {
    const dish = recipe({ prep: [{ text: 'Grate the ginger', minutes: 2, aheadDays: 3 }], keepsDays: 3 });
    // A meal on Monday with the prep day on Wednesday: the meal comes before the prep day, so the item is done on Sunday.
    const prep = libraryPrep([meal('mon-dinner', 'mon', dish.id)], libraryOf(dish), 'wed', STORAGE);
    expect(prep.steps[0]).toMatchObject({ day: 'sun', forMeals: ['mon-dinner'] });
    const order = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    for (const s of prep.steps) expect(order.indexOf(s.day)).toBeLessThanOrEqual(order.indexOf('mon'));
  });

  it('keeps a frozen item in the freezer when its last meal is more than three days away', () => {
    const dish = recipe({ prep: [{ text: 'Cook a tray of meatballs', minutes: 20, aheadDays: 0 }], keepsDays: 10, freezes: true });
    const prep = libraryPrep([meal('sat-dinner', 'sat', dish.id)], libraryOf(dish), 'sun', STORAGE);

    expect(prep.steps[0]!.storage).toEqual({ method: 'freezer', how: 'freezer bag', keepsDays: null });
  });

  it('stores a fridge item in the household\'s containers, and gives how long it keeps', () => {
    const dish = recipe({ prep: [{ text: 'Cook the rice', minutes: 15, aheadDays: 0 }], keepsDays: 4 });
    const plenty = libraryPrep([meal('mon-dinner', 'mon', dish.id)], libraryOf(dish), 'sun', STORAGE);
    expect(plenty.steps[0]!.storage).toEqual({ method: 'fridge', how: 'airtight container', keepsDays: 4 });

    const none = libraryPrep([meal('mon-dinner', 'mon', dish.id)], libraryOf(dish), 'sun', { ...STORAGE, containers: 'none' });
    expect(none.steps[0]!.storage).toEqual({ method: 'fridge', how: 'covered bowl or original packaging', keepsDays: 4 });
  });

  it('gives no steps for a leftover meal, a meal planned by Claude, or a recipe that is not in the library', () => {
    const dish = recipe({ prep: [{ text: 'Chop onions', minutes: 6, aheadDays: 0 }] });
    const prep = libraryPrep(
      [
        meal('mon-dinner', 'mon', dish.id),
        meal('tue-dinner', 'tue', dish.id, { usesLeftoversFrom: 'mon-dinner' }),
        meal('wed-dinner', 'wed', undefined),
        meal('thu-dinner', 'thu', 'removed-dish'),
      ],
      libraryOf(dish),
      'sun',
      STORAGE,
    );
    expect(prep.steps.flatMap((s) => s.forMeals)).toEqual(['mon-dinner']);
  });

  it('has the shape the model\'s prep list has: numbered steps, a total, and the prep day', () => {
    const a = recipe({ id: 'a', prep: [{ text: 'Chop onions', minutes: 6, aheadDays: 0 }, { text: 'Wash rice', minutes: 4, aheadDays: 0 }] });
    const b = recipe({ id: 'b', prep: [{ text: 'Cook lentils', minutes: 25, aheadDays: 0 }] });
    const prep = libraryPrep([meal('mon-dinner', 'mon', 'a'), meal('tue-dinner', 'tue', 'b')], libraryOf(a, b), 'sun', STORAGE);

    expect(() => PrepPlanSchema.parse(prep)).not.toThrow();
    expect(prep.steps.map((s) => s.id)).toEqual(['prep-1', 'prep-2', 'prep-3']);
    expect(prep.totalMinutes).toBe(35);
  });

  it('is built with no model: the same meals always give the same list', () => {
    const dish = recipe({ prep: [{ text: 'Chop onions', minutes: 6, aheadDays: 0 }] });
    const meals = [meal('mon-dinner', 'mon', dish.id), meal('thu-dinner', 'thu', dish.id)];
    expect(libraryPrep(meals, libraryOf(dish), 'sun', STORAGE)).toEqual(libraryPrep(meals, libraryOf(dish), 'sun', STORAGE));
  });
});

describe('withLibraryPrep', () => {
  const planWith = (meals: PlannedMeal[], issues: MealPlan['issues'] = []): MealPlan => ({
    weekOf: '2027-01-03',
    request: { weekOf: '2027-01-03', budget: 150, cravings: [], overrides: [], useItUp: false },
    meals,
    fixedMeals: [],
    list: [],
    stores: [],
    totalCost: 0,
    fixedCost: 0,
    issues,
    attempts: 0,
    generatedAt: '2027-01-01T00:00:00Z',
    notes: '',
  });

  it('attaches the prep for the prep day, and replaces the earlier prep warnings', () => {
    const dish = recipe({ prep: [{ text: 'Chop onions', minutes: 6, aheadDays: 0 }] });
    const plan = planWith(
      [meal('mon-dinner', 'mon', dish.id)],
      [{ check: 'prep', severity: 'warning', message: "Prep plan wasn't included; tap Regenerate prep." }],
    );
    const out = withLibraryPrep(plan, 'sun', STORAGE, libraryOf(dish));

    expect(out.prep?.steps).toHaveLength(1);
    expect(out.issues.some((i) => i.check === 'prep')).toBe(false);
  });

  it('has no prep when the household has no prep day', () => {
    const dish = recipe({ prep: [{ text: 'Chop onions', minutes: 6, aheadDays: 0 }] });
    const out = withLibraryPrep(planWith([meal('mon-dinner', 'mon', dish.id)]), null, STORAGE, libraryOf(dish));
    expect(out.prep).toBeUndefined();
  });
});
