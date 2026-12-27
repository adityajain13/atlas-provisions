// Rules a recipe must meet before the library stores or shows it, and the facts the catalogue gives a recipe (its
// allergens, proteins, forms and whether it is vegetarian). Pure: the Worker and the tests call it the same way.
import { INGREDIENT_BY_ID, type BaseUnit } from '../catalog';
import { cuisineByKey } from '../cuisines';
import { DEFAULT_EQUIPMENT } from '../equipment';
import { RecipeSchema, type Recipe } from './types';

/**
 * The sane quantity per serving, by base unit. A kilogram or litre bound is low so a spice (two grams of cumin) fits.
 * An 'each' item is counted in pieces, or in packs when the catalogue gives it an eachCount.
 */
export const QTY_RANGE: Record<BaseUnit, { min: number; max: number }> = {
  kg: { min: 0.0002, max: 0.6 },
  l: { min: 0.0002, max: 0.5 },
  each: { min: 0.02, max: 2 },
};

export const SHORT_STEPS = { min: 3, max: 6 };
export const DETAILED_STEPS = { min: 5, max: 10 };

const EM_DASH = /\u2014/;

/** Every problem with the recipe, as a sentence. An empty list means the recipe is fine. */
export function checkRecipe(r: Recipe): string[] {
  const problems: string[] = [];

  const parsed = RecipeSchema.safeParse(r);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      problems.push(`${issue.path.join('.') || 'recipe'}: ${issue.message}`);
    }
    return problems;
  }

  if (r.name.trim() === '') problems.push('name is empty');
  if (r.cuisine !== 'basic' && !cuisineByKey(r.cuisine)) problems.push(`unknown cuisine "${r.cuisine}"`);

  const ids = new Set<string>();
  let hasMain = false;
  for (const line of r.ingredients) {
    const ing = INGREDIENT_BY_ID[line.ingredientId];
    if (!ing) {
      problems.push(`unknown ingredient "${line.ingredientId}"`);
    } else {
      const range = QTY_RANGE[ing.baseUnit];
      if (line.qtyPerServing < range.min || line.qtyPerServing > range.max) {
        problems.push(
          `${line.ingredientId}: ${line.qtyPerServing} ${ing.baseUnit} per serving is outside ${range.min} to ${range.max}`,
        );
      }
    }
    for (const sub of line.substitutes ?? []) {
      if (!INGREDIENT_BY_ID[sub]) problems.push(`unknown substitute "${sub}" for ${line.ingredientId}`);
    }
    if (ids.has(line.ingredientId)) problems.push(`${line.ingredientId} is listed twice`);
    ids.add(line.ingredientId);
    if (line.role === 'main') hasMain = true;
  }
  if (!hasMain) problems.push('no main ingredient');

  if (r.activeMinutes > r.totalMinutes) problems.push('active minutes are more than total minutes');

  if (r.stepsShort.length < SHORT_STEPS.min || r.stepsShort.length > SHORT_STEPS.max) {
    problems.push(`short steps: ${r.stepsShort.length}, must be ${SHORT_STEPS.min} to ${SHORT_STEPS.max}`);
  }
  if (r.stepsDetailed.length < DETAILED_STEPS.min || r.stepsDetailed.length > DETAILED_STEPS.max) {
    problems.push(`detailed steps: ${r.stepsDetailed.length}, must be ${DETAILED_STEPS.min} to ${DETAILED_STEPS.max}`);
  }
  r.stepsDetailed.forEach((step, i) => {
    const f = (step.match(/°F/g) ?? []).length;
    const c = (step.match(/°C/g) ?? []).length;
    if (f !== c) problems.push(`detailed step ${i + 1} gives a temperature in °F and °C unequally`);
  });

  for (const eq of r.equipment) {
    if (!DEFAULT_EQUIPMENT.includes(eq)) problems.push(`unknown equipment "${eq}"`);
  }

  if (r.cookOnce && !r.freezes && r.keepsDays < 2) {
    problems.push('a cook once dish must keep at least 2 days in the fridge or freeze');
  }

  if (r.tags.includes('vegetarian') && !isVegetarian(r)) problems.push('tagged vegetarian but has a meat or fish ingredient');

  const texts: [string, string][] = [
    ['name', r.name],
    ...r.stepsShort.map((s, i): [string, string] => [`short step ${i + 1}`, s]),
    ...r.stepsDetailed.map((s, i): [string, string] => [`detailed step ${i + 1}`, s]),
    ...r.prep.map((p, i): [string, string] => [`prep ${i + 1}`, p.text]),
  ];
  for (const [where, text] of texts) {
    if (EM_DASH.test(text)) problems.push(`${where} has an em dash`);
  }

  return problems;
}

function ingredientsOf(r: Recipe) {
  return r.ingredients.flatMap((line) => {
    const ing = INGREDIENT_BY_ID[line.ingredientId];
    return ing ? [ing] : [];
  });
}

/** The allergens in the recipe's ingredients, from the catalogue. Substitutes are not counted. */
export function recipeAllergens(r: Recipe): string[] {
  return [...new Set(ingredientsOf(r).flatMap((i) => i.allergens))].sort();
}

/** The protein families in the recipe, from the catalogue. Foods with no protein family are left out. */
export function recipeProteins(r: Recipe): string[] {
  return [...new Set(ingredientsOf(r).flatMap((i) => (i.protein ? [i.protein] : [])))].sort();
}

/** The forms the recipe's ingredients are sold in (fresh, frozen, canned, dry), from the catalogue. */
export function recipeForms(r: Recipe): string[] {
  return [...new Set(ingredientsOf(r).flatMap((i) => (i.form ? [i.form] : [])))].sort();
}

/** True when every ingredient is vegetarian in the catalogue. An unknown ingredient is not. */
export function isVegetarian(r: Recipe): boolean {
  return r.ingredients.every((line) => INGREDIENT_BY_ID[line.ingredientId]?.vegetarian === true);
}
