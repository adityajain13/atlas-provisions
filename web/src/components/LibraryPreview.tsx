// The admin's preview of a week planned from the recipe library, beside the saved plan. Only admins see the button, and
// only for a week that has a saved plan. The preview saves nothing: the sheet has no save action.
import { useEffect, useRef, useState } from 'react';
import { CUISINES, DAYS, DAY_LONG, SLOTS, type MealPlan, type PlannedMeal, type Slot } from '@provisions/shared';
import { CuisineDot } from './CuisineMark';
import { errorMessage, getMe, getPlan, previewLibraryPlan, type LibraryPreview } from '../api';
import { SLOT_LABEL } from '../lib/labels';
import { Spinner } from './Spinner';
import { eyebrow, secondaryBtn } from './ui';
import { useScrollLock } from './scrollLock';

const money = (n: number) => `$${n.toFixed(2)}`;

type Run =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'done'; preview: LibraryPreview; current: MealPlan };

export function LibraryPreviewButton({ weekOf, hasPlan }: { weekOf: string; hasPlan: boolean }) {
  const [isAdmin, setIsAdmin] = useState(false);
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState<Run>({ state: 'idle' });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  // Each open gets a number, so a late answer for an earlier open is not shown.
  const attempt = useRef(0);
  useScrollLock(open);

  useEffect(() => {
    let alive = true;
    getMe()
      .then((me) => {
        if (alive) setIsAdmin(me.isAdmin);
      })
      .catch(() => {
        if (alive) setIsAdmin(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (!isAdmin || !hasPlan) return null;

  const start = () => {
    const token = ++attempt.current;
    setRun({ state: 'loading' });
    setOpen(true);
    getPlan(weekOf)
      .then(async (current) => {
        if (!current) throw new Error('This week has no saved plan to compare with.');
        const preview = await previewLibraryPlan(current.request);
        return { preview, current };
      })
      .then((done) => {
        if (token === attempt.current) setRun({ state: 'done', ...done });
      })
      .catch((e: unknown) => {
        if (token === attempt.current) setRun({ state: 'error', message: errorMessage(e) });
      });
  };

  const closed = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <button ref={triggerRef} type="button" onClick={start} className={`${secondaryBtn} mt-3 w-full lg:w-auto`}>
        Try the recipe library
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="library-plan-title"
        onClose={closed}
        // A click on the backdrop targets the dialog itself, not the panel inside it.
        onClick={(e) => {
          if (e.target === dialogRef.current) dialogRef.current?.close();
        }}
        className="sheet"
      >
        <div className="sheet-panel pb-6">
          <h2 id="library-plan-title" className="font-display text-xl font-semibold leading-tight tracking-tight text-paper">
            Recipe library plan
          </h2>
          <p className="mt-1 text-sm text-muted">Planned from stored recipes, with no model call. Nothing is saved.</p>
          <div className="min-h-72">
            {open && <PreviewBody run={run} />}
          </div>
          <div className="mt-6 flex justify-end">
            <button type="button" onClick={() => dialogRef.current?.close()} className={secondaryBtn}>
              Close
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

function PreviewBody({ run }: { run: Run }) {
  if (run.state === 'loading' || run.state === 'idle') {
    return (
      <p role="status" aria-live="polite" className="mt-5 flex items-center gap-2 text-sm text-muted">
        <Spinner size={16} />
        Planning from the library…
      </p>
    );
  }
  if (run.state === 'error') {
    return (
      <p role="alert" className="mt-5 rounded-lg border border-warn px-4 py-3 text-sm text-warnLight">
        {run.message}
      </p>
    );
  }
  return <Result preview={run.preview} current={run.current} />;
}

function Result({ preview, current }: { preview: LibraryPreview; current: MealPlan }) {
  const { plan } = preview;
  const budget = plan.request.budget;
  const errors = plan.issues.filter((i) => i.severity === 'error').length;
  const diff = Math.round((plan.totalCost - current.totalCost) * 100) / 100;
  const comparison =
    diff === 0
      ? 'Same cost as the current plan.'
      : diff < 0
        ? `${money(-diff)} less than the current plan.`
        : `${money(diff)} more than the current plan.`;
  // A day's rows: its planned meals, and its fixed meals (which the library never plans over), in slot order.
  const byDay = DAYS.map((day) => {
    const rows: Row[] = [
      ...plan.meals.filter((m) => m.day === day).map((m): Row => ({ key: m.id, slot: m.slot, meal: m })),
      ...plan.fixedMeals.filter((f) => f.day === day).map((f): Row => ({ key: f.id, slot: f.slot, fixed: f.name })),
    ].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
    return { day, rows };
  }).filter((d) => d.rows.length > 0);

  return (
    <>
      <dl className="mt-5 divide-y divide-line border-y border-line">
        <Figure label="Library plan" value={money(plan.totalCost)} over={plan.totalCost > budget} />
        <Figure label="Current plan" value={money(current.totalCost)} over={current.totalCost > budget} />
        <Figure label="Budget" value={money(budget)} />
      </dl>
      <p className="mt-3 text-sm text-muted">{comparison}</p>

      <ul className="mt-4 space-y-1 text-sm text-muted">
        <li>Issues: {plan.issues.length}</li>
        <li className={errors > 0 ? 'text-warnLight' : undefined}>Errors: {errors}</li>
        <li>
          Recipes considered: {preview.considered} of {preview.recipeCount}
        </li>
        <li>Planned in {(preview.ms / 1000).toFixed(2)} s</li>
      </ul>

      {byDay.map(({ day, rows }) => (
        <section key={day} className="mt-6">
          <h3 className={eyebrow}>{DAY_LONG[day]}</h3>
          <ul className="mt-2 divide-y divide-line">
            {rows.map((row) =>
              row.meal ? <MealRow key={row.key} meal={row.meal} /> : <FixedRow key={row.key} slot={row.slot} name={row.fixed ?? ''} />,
            )}
          </ul>
        </section>
      ))}
    </>
  );
}

function Figure({ label, value, over = false }: { label: string; value: string; over?: boolean }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 py-2">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={`font-display text-2xl font-bold tabular-nums ${over ? 'text-warnLight' : 'text-paper'}`}>{value}</dd>
    </div>
  );
}

type Row = { key: string; slot: Slot; meal?: PlannedMeal; fixed?: string };

function FixedRow({ slot, name }: { slot: Slot; name: string }) {
  return (
    <li className="flex min-h-11 items-baseline justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-sm text-muted">{SLOT_LABEL[slot]}</p>
        <p className="break-words text-base text-paper">Fixed: {name}</p>
      </div>
    </li>
  );
}

function MealRow({ meal }: { meal: PlannedMeal }) {
  const leftovers = meal.usesLeftoversFrom !== undefined;
  const cuisine = meal.cuisine ? CUISINES.find((c) => c.key === meal.cuisine)?.label : undefined;
  const detail = leftovers ? 'Leftovers' : [cuisine, `${meal.activeMinutes} min`].filter(Boolean).join(', ');
  return (
    <li className="flex min-h-11 items-baseline justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-sm text-muted">{SLOT_LABEL[meal.slot]}</p>
        <p className="break-words text-base text-paper">{meal.name}</p>
      </div>
      <p className="flex shrink-0 items-center gap-2 text-right text-sm text-muted tabular-nums">
        {cuisine && <CuisineDot cuisine={meal.cuisine} />}
        {detail}
      </p>
    </li>
  );
}
