import type { RecipeDetail } from '@provisions/shared';

// The two recipe step levels, each with the one-line note that shows under it.
const OPTIONS: { value: RecipeDetail; label: string; note: string }[] = [
  { value: 'short', label: 'Short', note: 'A few quick steps per meal.' },
  {
    value: 'detailed',
    label: 'Detailed',
    note: "Temperatures, timings, amounts in each step and how to tell it's done. Plans take a little longer.",
  },
];

/** The label for a recipe step level, for the summary lines. */
export const recipeDetailLabel = (value: RecipeDetail): string => OPTIONS.find((o) => o.value === value)?.label ?? 'Short';

/** A two-option segmented control for how detailed recipe steps are, with a muted note under each option. */
export function RecipeDetailControl({ value, onChange }: { value: RecipeDetail; onChange: (next: RecipeDetail) => void }) {
  return (
    <div>
      <div role="group" aria-label="Recipe steps" className="grid grid-cols-2 gap-1 rounded-lg border border-edge p-1">
        {OPTIONS.map((o) => {
          const on = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(o.value)}
              className={`h-11 rounded-lg text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-herb ${
                on ? 'bg-herb font-medium text-ink' : 'text-muted'
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-3">
        {OPTIONS.map((o) => (
          <p key={o.value} className="text-sm text-muted">
            {o.note}
          </p>
        ))}
      </div>
    </div>
  );
}
