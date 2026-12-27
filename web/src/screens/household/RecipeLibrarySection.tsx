import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { type MeView } from '@provisions/shared';
import { errorMessage, getMe, getRecipeCounts, importRecipes, type RecipeCounts } from '../../api';
import { Section } from '../../components/Section';
import { secondaryBtn } from '../../components/ui';
import {
  batches,
  formatCount,
  listedRejected,
  parseRecipeFile,
  rejectedFrom,
  type RejectedRecipe,
} from '../../lib/recipeImport';

import { ERROR_TEXT } from './ui';

// ---------- recipe library (admins only) ----------

const LIBRARY_CAPTION = 'Approved recipes are the ones the planner uses. Pending recipes wait for review.';

type ImportSummary = {
  total: number;
  saved: number;
  rejected: RejectedRecipe[];
  /** Set when an import stopped on a request error: how many recipes had been sent before it. */
  stoppedAt?: number;
};

/**
 * The recipe library. Only admins see it. Shows how many recipes are approved and pending, and imports a JSON array of
 * recipes as approved, in batches. Recipes that break the rules are listed with their problems and not stored.
 */
export function RecipeLibrarySection() {
  const [me, setMe] = useState<MeView | null>(null);
  const [counts, setCounts] = useState<RecipeCounts | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getRecipeCounts()
      .then((c) => {
        setCounts(c);
        setLoadError(null);
      })
      .catch((e: unknown) => setLoadError(errorMessage(e)));
  }, []);

  useEffect(() => {
    let alive = true;
    getMe()
      .then((m) => {
        if (!alive) return;
        setMe(m);
        if (m.isAdmin) load();
      })
      .catch(() => {
        if (alive) setMe({ email: '', isAdmin: false });
      });
    return () => {
      alive = false;
    };
  }, [load]);

  if (!me?.isAdmin) return null;

  const busy = progress !== null;

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setSummary(null);

    let text: string;
    try {
      text = await file.text();
    } catch {
      setError('Could not read that file.');
      return;
    }
    const parsed = parseRecipeFile(text);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }

    const total = parsed.recipes.length;
    const rejected: RejectedRecipe[] = [];
    let saved = 0;
    let done = 0;
    setProgress({ done, total });
    try {
      for (const batch of batches(parsed.recipes)) {
        const res = await importRecipes('approved', batch);
        saved += res.saved;
        rejected.push(...rejectedFrom(res.results, done));
        done += batch.length;
        setProgress({ done, total });
      }
      setSummary({ total, saved, rejected });
    } catch (err) {
      setSummary({ total, saved, rejected, stoppedAt: done });
      setError(errorMessage(err));
    } finally {
      setProgress(null);
      load();
    }
  }

  return (
    <Section title="Recipe library" caption={LIBRARY_CAPTION}>
      {loadError && <p className={`text-sm ${ERROR_TEXT}`}>Could not load: {loadError}</p>}
      {!counts && !loadError && <p className="text-sm text-muted">Loading&hellip;</p>}
      {counts && (
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-sm text-muted">Approved</dt>
            <dd className="font-display text-2xl font-semibold tracking-tight text-paper">{formatCount(counts.approved)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Pending</dt>
            <dd className="font-display text-2xl font-semibold tracking-tight text-paper">{formatCount(counts.pending)}</dd>
          </div>
        </dl>
      )}

      <label
        className={`mt-6 flex cursor-pointer ${secondaryBtn} focus-within:ring-2 focus-within:ring-herb ${busy ? 'opacity-40' : ''}`}
      >
        Import recipes (.json)
        <input
          type="file"
          accept=".json,application/json"
          className="sr-only"
          disabled={busy}
          onChange={(e) => void importFile(e)}
        />
      </label>

      {progress && (
        <p role="status" className="mt-3 text-sm text-paper">
          Imported {formatCount(progress.done)} of {formatCount(progress.total)}
        </p>
      )}
      {error && <p className={`mt-3 text-sm ${ERROR_TEXT}`}>{error}</p>}

      {summary && <ImportResult summary={summary} />}
    </Section>
  );
}

function ImportResult({ summary }: { summary: ImportSummary }) {
  const { listed, more } = listedRejected(summary.rejected);
  return (
    <div className="mt-4">
      <p className="text-sm text-paper">
        {summary.stoppedAt !== undefined && `Stopped after ${formatCount(summary.stoppedAt)} of ${formatCount(summary.total)}. `}
        Saved {formatCount(summary.saved)} of {formatCount(summary.total)} recipes.
      </p>
      {summary.rejected.length > 0 && (
        <>
          <p className={`mt-3 text-sm ${ERROR_TEXT}`}>
            {formatCount(summary.rejected.length)} not stored:
          </p>
          <ul
            tabIndex={0}
            aria-label="Recipes not stored"
            className="mt-2 max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line"
          >
            {listed.map((r) => (
              <li key={r.position} className="px-3 py-2 text-sm">
                <span className="block text-paper">
                  Recipe {formatCount(r.position)}
                  {r.id ? `: ${r.id}` : ''}
                </span>
                <span className={`block ${ERROR_TEXT}`}>{r.problems.length > 0 ? r.problems.join('; ') : 'Not stored.'}</span>
              </li>
            ))}
          </ul>
          {more > 0 && <p className="mt-2 text-sm text-muted">and {formatCount(more)} more</p>}
        </>
      )}
    </div>
  );
}
