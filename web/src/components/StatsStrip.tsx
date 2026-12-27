// The Week screen's stats: meals cooked and cuisines this month, and the spending over the last planned weeks against
// budget. A row that scrolls on a phone and a row of three on a desktop. Figures roll to their values (CountUp).
import { useEffect, useState, type ReactNode } from 'react';
import { MONTH_NAMES, cuisineByKey, type PlanStats } from '@provisions/shared';
import { getStats } from '../api';
import { CountUp, dollars } from './motion';
import { CuisineDot } from './CuisineMark';

export type StatsState = { status: 'loading' } | { status: 'ready'; stats: PlanStats } | { status: 'error' };

/** The stats, fetched once when the Week screen mounts. */
export function useStats(): StatsState {
  const [state, setState] = useState<StatsState>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    getStats()
      .then((stats) => {
        if (alive) setState({ status: 'ready', stats });
      })
      .catch(() => {
        if (alive) setState({ status: 'error' });
      });
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

const whole = (n: number) => String(Math.round(n));

const cardClass = 'flex min-w-[10.5rem] shrink-0 flex-col rounded-2xl border border-line bg-surface p-4 lg:min-w-0';

function Card({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={cardClass}>
      <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
      {children}
    </div>
  );
}

export function StatsStrip({ state, className = '' }: { state: StatsState; className?: string }) {
  // A failed load shows nothing. A loading one keeps the row's height, so the grid below does not jump.
  if (state.status === 'error') return null;
  if (state.status === 'loading') {
    return <div aria-hidden="true" className={`skeleton h-[7.5rem] rounded-2xl lg:h-28 ${className}`} />;
  }

  const { stats } = state;
  const monthIndex = Number(stats.month.start.slice(5, 7)) - 1;
  const month = MONTH_NAMES[monthIndex] ?? '';
  const cuisines = stats.month.cuisines;
  const shown = cuisines.slice(0, 3);
  const more = cuisines.length - shown.length;
  const avg = stats.average;
  const gap = avg ? avg.budget - avg.spent : 0;

  return (
    <section aria-label="Stats" className={`flex snap-x gap-3 overflow-x-auto pb-1 lg:grid lg:grid-cols-3 lg:overflow-visible ${className}`}>
      <Card label={`Cooked in ${month}`}>
        <p className="mt-2 font-display text-2xl font-bold tabular-nums text-paper lg:text-3xl">
          <CountUp value={stats.month.cooked} format={whole} />
        </p>
        <p className="mt-1 text-sm text-muted">{stats.month.cooked === 1 ? 'meal so far' : 'meals so far'}</p>
      </Card>

      <Card label={`Cuisines in ${month}`}>
        <p className="mt-2 font-display text-2xl font-bold tabular-nums text-paper lg:text-3xl">
          <CountUp value={cuisines.length} format={whole} />
        </p>
        {shown.length > 0 ? (
          <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted">
            {shown.map((c) => (
              <li key={c.key} className="flex items-center gap-1.5 tabular-nums">
                <CuisineDot cuisine={c.key} />
                {cuisineByKey(c.key)?.label ?? c.key} {c.count}
              </li>
            ))}
            {more > 0 && <li>+{more} more</li>}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted">None yet</p>
        )}
      </Card>

      <Card label="Weekly spend, last 4 weeks">
        {avg ? (
          <>
            <p className={`mt-2 font-display text-2xl font-bold tabular-nums lg:text-3xl ${avg.spent > avg.budget ? 'text-warnLight' : 'text-paper'}`}>
              <CountUp value={avg.spent} format={dollars} />
            </p>
            <p className={`mt-1 text-sm tabular-nums ${gap < 0 ? 'text-warnLight' : 'text-herbLight'}`}>
              {gap < 0 ? (
                <>
                  Over by <CountUp value={-gap} format={dollars} />
                </>
              ) : (
                <>
                  Saved <CountUp value={gap} format={dollars} />
                </>
              )}
              <span className="text-muted"> of {dollars(avg.budget)}</span>
            </p>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">No earlier week planned</p>
        )}
      </Card>
    </section>
  );
}
