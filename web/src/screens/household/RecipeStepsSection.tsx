import { type Household } from '@provisions/shared';
import { RecipeDetailControl } from '../../components/RecipeDetailControl';
import { Section } from '../../components/Section';

import { type Update } from './ui';

// ---------- Recipe steps ----------

export function RecipeStepsSection({ h, update }: { h: Household; update: Update }) {
  return (
    <Section title="Recipe steps" caption="How much detail each cooking step gives.">
      <RecipeDetailControl value={h.recipeDetail} onChange={(next) => update((prev) => ({ ...prev, recipeDetail: next }))} />
    </Section>
  );
}
