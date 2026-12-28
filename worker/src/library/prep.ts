// Batch prep for a library plan, built without a model. Each recipe lists its prep items with how many days ahead of
// cooking each can be done. An item goes on the prep day when the meal it serves keeps until then, and otherwise on the
// cooking day minus its aheadDays. The result has the same PrepPlan shape the model's list has.
import {
  BATCH_FRIDGE_DAYS,
  DAYS,
  DAY_LONG,
  PrepPlanSchema,
  SLOTS,
  prepTimingIssues,
  type Day,
  type MealPlan,
  type PlannedMeal,
  type PrepPlan,
  type PrepStep,
  type Recipe,
  type Storage,
  type ValidationIssue,
} from '@provisions/shared';

/** The longest task text a prep step may carry (the shared schema's limit). */
const TASK_MAX = 200;
/** The most minutes one prep step may carry (the shared schema's limit). */
const MINUTES_MAX = 480;

/** The library recipes by id, for the prep and swap readers. */
export function recipesById(recipes: readonly Recipe[]): Map<string, Recipe> {
  return new Map(recipes.map((r) => [r.id, r] as const));
}

/** The container or wrapping a prepped item goes in, from the household's storage. */
function howToStore(method: 'fridge' | 'freezer', storage: Storage): string {
  if (storage.containers === 'none') return method === 'freezer' ? 'wrapped in its packaging' : 'covered bowl or original packaging';
  if (method === 'freezer') return storage.freezerBags ? 'freezer bag' : 'airtight container';
  return 'airtight container';
}

interface Group {
  key: string;
  day: Day;
  dayIndex: number;
  task: string;
  minutes: number;
  recipe: Recipe;
  forMeals: string[];
  mealDays: number[]; // the day index of each meal served, for the storage and the note
  firstMeal: number; // the meal's place in week order, for the step order
}

/**
 * The prep list for the meals, from their recipes. Meals whose recipe is not in `recipes` (a meal planned by Claude, or a
 * recipe since removed) get no steps. Leftover meals get none either: the meal that cooked them has the prep.
 */
export function libraryPrep(meals: readonly PlannedMeal[], recipes: ReadonlyMap<string, Recipe>, prepDay: Day, storage: Storage): PrepPlan {
  const prepIndex = DAYS.indexOf(prepDay);
  const ordered = [...meals].sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
  const groups = new Map<string, Group>();

  ordered.forEach((meal, mealPlace) => {
    if (meal.usesLeftoversFrom) return;
    const recipe = meal.recipeId ? recipes.get(meal.recipeId) : undefined;
    if (!recipe) return;
    const mealDay = DAYS.indexOf(meal.day);
    for (const item of recipe.prep) {
      // On the prep day only when the meal is not before it and keeps until it: otherwise close to cooking.
      const onPrepDay = mealDay >= prepIndex && mealDay - prepIndex <= recipe.keepsDays;
      const dayIndex = onPrepDay ? prepIndex : Math.max(0, mealDay - item.aheadDays);
      const task = item.text.slice(0, TASK_MAX);
      const key = `${dayIndex}|${recipe.id}|${item.text}`;
      const group = groups.get(key);
      if (group) {
        group.forMeals.push(meal.id);
        group.mealDays.push(mealDay);
      } else {
        groups.set(key, {
          key,
          day: DAYS[dayIndex]!,
          dayIndex,
          task,
          minutes: Math.min(MINUTES_MAX, Math.max(0, Math.round(item.minutes))),
          recipe,
          forMeals: [meal.id],
          mealDays: [mealDay],
          firstMeal: mealPlace,
        });
      }
    }
  });

  const steps: PrepStep[] = [...groups.values()]
    .sort((a, b) => a.dayIndex - b.dayIndex || a.firstMeal - b.firstMeal || (a.task < b.task ? -1 : a.task > b.task ? 1 : 0))
    .map((g, i) => {
      // The last meal served decides how long the item must keep from the step's day.
      const lastDay = Math.max(...g.mealDays);
      const freezer = g.recipe.freezes && storage.freezer && lastDay - g.dayIndex > BATCH_FRIDGE_DAYS;
      const method = freezer ? 'freezer' : 'fridge';
      const spansDays = new Set(g.mealDays).size > 1;
      const servedDays = [...new Set(g.mealDays)].sort((a, b) => a - b).map((d) => DAY_LONG[DAYS[d]!]);
      return {
        id: `prep-${i + 1}`,
        task: g.task,
        minutes: g.minutes,
        forMeals: g.forMeals,
        day: g.day,
        storage: {
          method,
          how: howToStore(method, storage),
          keepsDays: freezer ? null : g.recipe.keepsDays,
        },
        ...(spansDays
          ? { useNote: `Covers ${servedDays.join(' and ')}; keep the rest ${freezer ? 'frozen' : 'chilled'} until then.` }
          : {}),
      };
    });
  const totalMinutes = steps.reduce((sum, s) => sum + s.minutes, 0);
  return PrepPlanSchema.parse({ day: prepDay, steps, totalMinutes });
}

/**
 * The plan with its batch prep rebuilt from its recipes. With no prep day the plan comes back without prep. Earlier prep
 * warnings are replaced by the ones for this list.
 */
export function withLibraryPrep(plan: MealPlan, prepDay: Day | null, storage: Storage, recipes: ReadonlyMap<string, Recipe>): MealPlan {
  const { prep: _stale, ...rest } = plan;
  const issues = plan.issues.filter((i: ValidationIssue) => i.check !== 'prep' && i.check !== 'prep-timing');
  if (!prepDay) return { ...rest, issues };
  const prep = libraryPrep(plan.meals, recipes, prepDay, storage);
  return { ...rest, prep, issues: [...issues, ...prepTimingIssues(prep, plan.meals)] };
}
