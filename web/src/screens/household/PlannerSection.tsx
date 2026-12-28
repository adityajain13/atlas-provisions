import { plannerOf, type Household } from '@provisions/shared';
import { PlannerControl } from '../../components/PlannerControl';
import { Section } from '../../components/Section';

import { type Update } from './ui';

// ---------- Meal planner ----------

/** Which planner writes each week: the recipe library (the default) or Claude, which uses Claude credits. */
export function PlannerSection({ h, update }: { h: Household; update: Update }) {
  return (
    <Section title="Meal planner" caption="Which planner writes each week's meals. You can switch it for one plan or swap on the Plan screen.">
      <PlannerControl value={plannerOf(h)} onChange={(next) => update((prev) => ({ ...prev, planner: next }))} />
    </Section>
  );
}
