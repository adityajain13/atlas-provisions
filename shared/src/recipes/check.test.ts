import { describe, expect, it } from 'vitest';
import { checkRecipe, isVegetarian, recipeAllergens, recipeForms, recipeProteins } from './check';
import type { Recipe } from './types';

/** A recipe that passes every rule. Each test changes one thing. */
function base(over: Partial<Recipe> = {}): Recipe {
  return {
    id: 'test-dish',
    version: 1,
    name: 'Test dish',
    cuisine: 'indian',
    slots: ['dinner'],
    servings: 4,
    ingredients: [
      { ingredientId: 'chicken-thigh-boneless', qtyPerServing: 0.15, role: 'main' },
      { ingredientId: 'yellow-onion', qtyPerServing: 0.1, role: 'side' },
      { ingredientId: 'eggs-large', qtyPerServing: 0.1667, role: 'optional' },
    ],
    activeMinutes: 20,
    totalMinutes: 40,
    equipment: ['Stovetop'],
    stepsShort: ['Cook the onion.', 'Add the chicken.', 'Simmer until done.'],
    stepsDetailed: ['One.', 'Two.', 'Three.', 'Four.', 'Five.'],
    keepsDays: 3,
    freezes: false,
    cookOnce: true,
    prep: [],
    tags: ['high-protein'],
    source: { kind: 'original' },
    ...over,
  };
}

describe('checkRecipe', () => {
  it('passes a recipe that meets every rule', () => {
    expect(checkRecipe(base())).toEqual([]);
  });

  it('reports an unknown ingredient id and an unknown substitute', () => {
    const problems = checkRecipe(
      base({
        ingredients: [
          { ingredientId: 'made-up-thing', qtyPerServing: 0.1, role: 'main' },
          { ingredientId: 'yellow-onion', qtyPerServing: 0.1, role: 'side', substitutes: ['also-made-up'] },
        ],
      }),
    );
    expect(problems).toContain('unknown ingredient "made-up-thing"');
    expect(problems).toContain('unknown substitute "also-made-up" for yellow-onion');
  });

  it('keeps a quantity inside the range for its base unit', () => {
    const tooMuchMeat = checkRecipe(
      base({ ingredients: [{ ingredientId: 'chicken-thigh-boneless', qtyPerServing: 0.9, role: 'main' }] }),
    );
    expect(tooMuchMeat.join(' ')).toMatch(/chicken-thigh-boneless: 0\.9 kg per serving is outside/);

    // A teaspoon of ground cumin for four is about 0.5 g a serving: a spice, which the lower kg bound allows.
    const cumin = checkRecipe(
      base({
        ingredients: [
          { ingredientId: 'chicken-thigh-boneless', qtyPerServing: 0.15, role: 'main' },
          { ingredientId: 'ground-cumin', qtyPerServing: 0.0005, role: 'side' },
        ],
      }),
    );
    expect(cumin).toEqual([]);
  });

  it('counts eggs in cartons: two eggs a serving is 0.1667, and a dozen a serving is out of range', () => {
    const withEggs = (qty: number) =>
      base({
        ingredients: [
          { ingredientId: 'chicken-thigh-boneless', qtyPerServing: 0.15, role: 'main' },
          { ingredientId: 'eggs-large', qtyPerServing: qty, role: 'side' },
        ],
      });
    expect(checkRecipe(withEggs(0.1667))).toEqual([]);
    expect(checkRecipe(withEggs(12)).join(' ')).toMatch(/eggs-large: 12 each per serving is outside 0.02 to 2/);
  });

  it('needs a main ingredient', () => {
    const problems = checkRecipe(
      base({ ingredients: [{ ingredientId: 'yellow-onion', qtyPerServing: 0.1, role: 'side' }] }),
    );
    expect(problems).toContain('no main ingredient');
  });

  it('rejects an ingredient listed twice', () => {
    const problems = checkRecipe(
      base({
        ingredients: [
          { ingredientId: 'yellow-onion', qtyPerServing: 0.1, role: 'main' },
          { ingredientId: 'yellow-onion', qtyPerServing: 0.05, role: 'side' },
        ],
      }),
    );
    expect(problems).toContain('yellow-onion is listed twice');
  });

  it('rejects active minutes more than total minutes', () => {
    expect(checkRecipe(base({ activeMinutes: 50, totalMinutes: 40 }))).toContain(
      'active minutes are more than total minutes',
    );
  });

  it('keeps the short steps at 3 to 6 and the detailed steps at 5 to 10', () => {
    expect(checkRecipe(base({ stepsShort: ['One.', 'Two.'] }))).toContain('short steps: 2, must be 3 to 6');
    expect(checkRecipe(base({ stepsShort: ['1', '2', '3', '4', '5', '6', '7'] }))).toContain(
      'short steps: 7, must be 3 to 6',
    );
    expect(checkRecipe(base({ stepsDetailed: ['1', '2', '3', '4'] }))).toContain('detailed steps: 4, must be 5 to 10');
    expect(checkRecipe(base({ stepsDetailed: Array.from({ length: 11 }, (_, i) => `${i}`) }))).toContain(
      'detailed steps: 11, must be 5 to 10',
    );
  });

  it('needs a Fahrenheit and a Celsius reading together in a detailed step', () => {
    const problems = checkRecipe(
      base({ stepsDetailed: ['Bake at 400°F.', '2', '3', '4', '5'] }),
    );
    expect(problems).toContain('detailed step 1 gives a temperature in °F and °C unequally');
    expect(checkRecipe(base({ stepsDetailed: ['Bake at 400°F (200°C).', '2', '3', '4', '5'] }))).toEqual([]);
  });

  it('rejects an unknown cuisine but accepts basic', () => {
    expect(checkRecipe(base({ cuisine: 'martian' }))).toContain('unknown cuisine "martian"');
    expect(checkRecipe(base({ cuisine: 'basic' }))).toEqual([]);
  });

  it('rejects equipment the household equipment list does not have', () => {
    expect(checkRecipe(base({ equipment: ['Wok burner'] }))).toContain('unknown equipment "Wok burner"');
    expect(checkRecipe(base({ equipment: ['Air fryer', 'Grill / BBQ'] }))).toEqual([]);
  });

  it('rejects an empty name', () => {
    expect(checkRecipe(base({ name: '   ' }))).toContain('name is empty');
  });

  it('rejects an em dash in any text', () => {
    expect(checkRecipe(base({ name: 'Dal \u2014 tadka' }))).toContain('name has an em dash');
    expect(checkRecipe(base({ stepsShort: ['One.', 'Two \u2014 three.', 'Four.'] }))).toContain(
      'short step 2 has an em dash',
    );
  });

  it('keeps a cook once dish only if it keeps two days or freezes', () => {
    expect(checkRecipe(base({ cookOnce: true, keepsDays: 1, freezes: false }))).toContain(
      'a cook once dish must keep at least 2 days in the fridge or freeze',
    );
    expect(checkRecipe(base({ cookOnce: true, keepsDays: 0, freezes: true }))).toEqual([]);
  });

  it('rejects a vegetarian tag on a recipe with meat or fish', () => {
    expect(checkRecipe(base({ tags: ['vegetarian'] }))).toContain(
      'tagged vegetarian but has a meat or fish ingredient',
    );
    const veg = base({
      tags: ['vegetarian'],
      ingredients: [{ ingredientId: 'tofu-firm', qtyPerServing: 0.15, role: 'main' }],
    });
    expect(checkRecipe(veg)).toEqual([]);
  });

  it('reports a schema failure with the field name', () => {
    const problems = checkRecipe(base({ id: 'Not A Slug' }));
    expect(problems.join(' ')).toMatch(/^id: Recipe id must be a lowercase slug/);
  });
});

describe('derived facts from the catalogue', () => {
  it('lists the allergens of the ingredients, not of substitutes', () => {
    const r = base({
      ingredients: [
        { ingredientId: 'milk-2-percent', qtyPerServing: 0.1, role: 'main' },
        { ingredientId: 'eggs-large', qtyPerServing: 0.1667, role: 'side' },
        { ingredientId: 'yellow-onion', qtyPerServing: 0.1, role: 'side', substitutes: ['soy-sauce'] },
      ],
    });
    expect(recipeAllergens(r)).toEqual(['dairy', 'egg']);
  });

  it('lists the protein families and the forms', () => {
    const r = base({
      ingredients: [
        { ingredientId: 'chicken-thigh-boneless', qtyPerServing: 0.15, role: 'main' },
        { ingredientId: 'chickpeas-canned', qtyPerServing: 0.5, role: 'side' },
        { ingredientId: 'salmon-fillet', qtyPerServing: 0.15, role: 'optional' },
      ],
    });
    expect(recipeProteins(r)).toEqual(['chicken', 'fish', 'legume']);
    expect(recipeForms(r)).toEqual(['canned', 'fresh']);
  });

  it('is vegetarian only when every ingredient is', () => {
    expect(isVegetarian(base())).toBe(false);
    expect(
      isVegetarian(base({ ingredients: [{ ingredientId: 'lentils-red-dry', qtyPerServing: 0.07, role: 'main' }] })),
    ).toBe(true);
    expect(
      isVegetarian(base({ ingredients: [{ ingredientId: 'not-a-food', qtyPerServing: 0.07, role: 'main' }] })),
    ).toBe(false);
  });
});
