import { DAYS, SLOTS, type Day, type Household, type Slot } from '@provisions/shared';
import { Section } from '../../components/Section';
import { chipTone } from '../../components/ui';
import { DAY_SHORT, SLOT_LABEL } from '../../lib/labels';
import { DEFAULT_BATCH_DAYS, batchDaysOf, canTakeOffDay, withBatchDays } from '../../lib/cookOnce';

import { type Update } from './ui';

// ---------- Cook once ----------

/** One slot's row: a toggle, and when it is on, the days it covers. */
function SlotRow({ h, slot, update }: { h: Household; slot: Slot; update: Update }) {
  const days = batchDaysOf(h, slot);
  const on = days !== null;
  const label = SLOT_LABEL[slot];
  return (
    <li className="border-b border-line py-3">
      <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-4">
        <span className="text-base text-paper">{label}</span>
        <span className="flex items-center gap-3 text-sm text-muted">
          Cook once for the week
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0"
            checked={on}
            onChange={(e) => update((prev) => withBatchDays(prev, slot, e.target.checked ? DEFAULT_BATCH_DAYS : null))}
          />
        </span>
      </label>
      {days && (
        <div className="mt-2">
          <div role="group" aria-label={`${label} days`} className="flex gap-1">
            {DAYS.map((d: Day) => {
              const pressed = days.includes(d);
              const locked = pressed && !canTakeOffDay(days);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={pressed}
                  disabled={locked}
                  title={locked ? 'A cooked-once meal covers at least two days' : undefined}
                  onClick={() =>
                    update((prev) => {
                      const current = batchDaysOf(prev, slot) ?? [];
                      const next = current.includes(d) ? current.filter((x) => x !== d) : [...current, d];
                      return withBatchDays(prev, slot, next);
                    })
                  }
                  className={`h-9 min-w-0 flex-1 rounded-full border text-xs disabled:opacity-40 ${chipTone(pressed)}`}
                >
                  {DAY_SHORT[d]}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-sm text-muted">
            One dish, cooked once and eaten on these days. Portions after 3 days are frozen and thawed the night before.
          </p>
        </div>
      )}
    </li>
  );
}

export function CookOnceSection({ h, update }: { h: Household; update: Update }) {
  return (
    <Section title="Cook once" caption="Batch meals: one dish for the week's eaters in a slot.">
      {h.people.length === 0 && <p className="mb-2 text-sm text-muted">Add people first.</p>}
      <ul>
        {SLOTS.map((slot) => (
          <SlotRow key={slot} h={h} slot={slot} update={update} />
        ))}
      </ul>
    </Section>
  );
}
