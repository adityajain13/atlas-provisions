import type { PlannerMethod } from '@provisions/shared';
import { PLANNER_OPTIONS } from '../lib/planner';

/** A two-option radio group for the planner a household uses, with the one-line note under each option. */
export function PlannerControl({ value, onChange }: { value: PlannerMethod; onChange: (next: PlannerMethod) => void }) {
  return (
    <div>
      <div role="radiogroup" aria-label="Meal planner" className="grid grid-cols-2 gap-1 rounded-lg border border-edge p-1">
        {PLANNER_OPTIONS.map((o) => {
          const on = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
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
        {PLANNER_OPTIONS.map((o) => (
          <p key={o.value} className="text-sm text-muted">
            {o.note}
          </p>
        ))}
      </div>
    </div>
  );
}
