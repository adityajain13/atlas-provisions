import { VARIETY_RULES, regionOf, type Household } from '@provisions/shared';
import { Section } from '../../components/Section';

import { type Update } from './ui';

// ---------- Variety rules ----------

export function VarietySection({ h, update }: { h: Household; update: Update }) {
  // Catalogue seasons follow Ontario's calendar, so the preference is off for a US ZIP code (its setting is kept).
  const usSeasons = regionOf(h.postalCode) === 'US';
  return (
    <Section title="Variety rules" caption="All optional.">
      <ul>
        {VARIETY_RULES.map((r) => (
          <li key={r.key}>
            <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-4 border-b border-line">
              <span className="text-base text-paper">{r.label}</span>
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0"
                checked={h.varietyRules[r.key] === true}
                onChange={(e) =>
                  update((prev) => ({
                    ...prev,
                    varietyRules: { ...prev.varietyRules, [r.key]: e.target.checked },
                  }))
                }
              />
            </label>
          </li>
        ))}
        <li>
          <label
            className={`flex min-h-[48px] items-center justify-between gap-4 border-b border-line ${usSeasons ? '' : 'cursor-pointer'}`}
          >
            <span className="text-base text-paper">Prefer in-season produce</span>
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0"
              disabled={usSeasons}
              checked={h.preferSeasonal}
              onChange={(e) => update((prev) => ({ ...prev, preferSeasonal: e.target.checked }))}
            />
          </label>
          {usSeasons && (
            <p className="pb-3 pt-2 text-sm text-muted">Seasons follow Ontario&apos;s growing calendar, so they&apos;re off for US ZIP codes.</p>
          )}
        </li>
      </ul>
    </Section>
  );
}
