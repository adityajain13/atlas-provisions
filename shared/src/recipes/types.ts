// A recipe as the planner and the recipe library store it. Quantities are per serving, in the catalogue's base units
// (kg, l or each). An 'each' item that is a pack (eachCount in catalog.ts) is counted in packs: two eggs are 2 / 12.
// Ingredient ids must exist in the catalogue; checkRecipe (check.ts) reports the rest of the rules.
import { z } from 'zod';
import { SLOTS } from '../calendar';

export const RECIPE_ROLES = ['main', 'side', 'garnish', 'optional'] as const;
export type RecipeRole = (typeof RECIPE_ROLES)[number];

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const RecipeIngredientSchema = z.object({
  ingredientId: z.string().min(1),
  qtyPerServing: z.number().positive('Quantity per serving must be more than zero'),
  role: z.enum(RECIPE_ROLES),
  substitutes: z.array(z.string().min(1)).optional(),
});
export type RecipeIngredient = z.infer<typeof RecipeIngredientSchema>;

export const RecipePrepSchema = z.object({
  text: z.string().trim().min(1).max(300),
  minutes: z.number().int().min(0),
  aheadDays: z.number().int().min(0),
});
export type RecipePrep = z.infer<typeof RecipePrepSchema>;

export const RecipeSchema = z.object({
  id: z.string().regex(SLUG, 'Recipe id must be a lowercase slug, such as dal-tadka'),
  version: z.number().int().min(1),
  name: z.string().max(120),
  // A cuisine key from cuisines.ts, or 'basic' for everyday food that no cuisine claims.
  cuisine: z.string().min(1),
  slots: z.array(z.enum(SLOTS)).min(1, 'A recipe needs at least one meal slot'),
  servings: z.number().int().min(1).max(12),
  ingredients: z.array(RecipeIngredientSchema).min(1, 'A recipe needs ingredients'),
  activeMinutes: z.number().int().min(0),
  totalMinutes: z.number().int().min(1),
  // Equipment names as the household's equipment list spells them.
  equipment: z.array(z.string().min(1)),
  stepsShort: z.array(z.string().min(1)),
  stepsDetailed: z.array(z.string().min(1)),
  keepsDays: z.number().int().min(0),
  freezes: z.boolean(),
  cookOnce: z.boolean(),
  prep: z.array(RecipePrepSchema),
  tags: z.array(z.string().min(1).max(30)),
  source: z
    .object({
      kind: z.enum(['original', 'imported']),
      ref: z.string().max(300).optional(),
    })
    .optional(),
});
export type Recipe = z.infer<typeof RecipeSchema>;

export const RECIPE_STATUSES = ['approved', 'pending', 'rejected'] as const;
export type RecipeStatus = (typeof RECIPE_STATUSES)[number];
