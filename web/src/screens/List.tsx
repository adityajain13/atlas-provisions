import { useEffect, useState, type ReactNode } from 'react';
import { Tip } from '../components/Tip';
import { type MealPlan } from '@provisions/shared';
import { errorMessage, getPlan, relistPlan } from '../api';
import { Header } from '../components/Header';
import { NoPlan } from '../components/NoPlan';
import { Page } from '../components/Page';
import { CountUp, dollars } from '../components/motion';
import { SaveStatus, useSaveScope, useSaveStatus } from '../components/SaveStatus';
import WeekSwitcher from '../components/WeekSwitcher';
import { useViewedWeek, viewWindow } from '../lib/week';
import { eyebrow } from '../components/ui';
import { useChecks } from '../lib/useChecks';
import { LIST_CATEGORY_ORDER, estimateCaption, planToList, priceLabel, type ViewItem } from '../lib/planView';

type View = { weekOf: string; stores: string[]; items: ViewItem[] };

/**
 * The list view of a plan. Custom fixed-meal items show the quantity as typed ("750 g"), since the
 * catalogue unit that planToList would use does not apply to them.
 */
function listView(plan: MealPlan): View {
  const view = planToList(plan);
  const typed = new Map(plan.list.filter((i) => i.custom && i.qtyText).map((i) => [i.ingredientId, i.qtyText!]));
  return {
    ...view,
    items: view.items.map((item) => (typed.has(item.id) ? { ...item, qty: typed.get(item.id)! } : item)),
  };
}

type State =
  | { status: 'loading' }
  | { status: 'plan'; view: View }
  | { status: 'none' }
  | { status: 'error'; error: string };

export default function List() {
  const { weekOf, current, go } = useViewedWeek();
  // Keyed by week: switching weeks starts a fresh load and fresh ticks.
  return <ListScreen key={weekOf} weekOf={weekOf} current={current} go={go} />;
}

function ListScreen({ weekOf, current, go }: { weekOf: string; current: string; go: (weekOf: string) => void }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  // Bumped after the list is recalculated, so the plan is read again. The page stays up while it loads.
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let alive = true;
    getPlan(weekOf)
      .then((plan: MealPlan | null) => {
        if (!alive) return;
        setState(plan ? { status: 'plan', view: listView(plan) } : { status: 'none' });
      })
      .catch((e: unknown) => {
        if (alive) setState({ status: 'error', error: errorMessage(e) });
      });
    return () => {
      alive = false;
    };
  }, [weekOf, reloads]);

  const switcher = (
    <div className="mt-6">
      <WeekSwitcher weekOf={weekOf} current={current} first={viewWindow(current).first} last={viewWindow(current).last} onChange={go} />
    </div>
  );

  if (state.status === 'loading') {
    return (
      <Page drift>
        <Header title="Shopping list" />
        {switcher}
        <p className="mt-10 text-sm text-muted">Loading&hellip;</p>
      </Page>
    );
  }

  if (state.status === 'none') {
    return (
      <Page drift>
        <Header title="Shopping list" />
        {switcher}
        <NoPlan weekOf={weekOf} current={current} />
      </Page>
    );
  }

  if (state.status === 'error') {
    return (
      <Page drift>
        <Header title="Shopping list" />
        {switcher}
        <p className="mt-10 text-sm text-muted">Could not load this week&apos;s plan: {state.error}</p>
      </Page>
    );
  }

  // Mounted only once the view is known, so the checked state comes from this week's key.
  return (
    <ListBody
      view={state.view}
      switcher={switcher}
      canRecalculate={weekOf >= current}
      onRecalculated={() => setReloads((n) => n + 1)}
    />
  );
}

function ListBody({
  view,
  switcher,
  canRecalculate,
  onRecalculated,
}: {
  view: View;
  switcher: ReactNode;
  canRecalculate: boolean; // the current week or a later one: a past week keeps the prices it was made with
  onRecalculated: () => void;
}) {
  const { checks, toggle, ready } = useChecks(view.weekOf);
  useSaveScope('sync', ready);
  const { track } = useSaveStatus();
  const [recalculating, setRecalculating] = useState(false);

  // Failures show in the save pill, with its retry. Nothing is raised here.
  async function recalculate() {
    setRecalculating(true);
    try {
      await track(relistPlan(view.weekOf), () => relistPlan(view.weekOf), { busy: 'Recalculating…' });
      onRecalculated();
    } catch {
      // The save pill shows the error.
    } finally {
      setRecalculating(false);
    }
  }

  const items = view.items;
  // Only real stores get a column. Items no store sells are listed separately, without a price.
  const stores = view.stores.filter((s) => s !== 'Unpriced');
  const unpriced = items.filter((i) => i.store === 'Unpriced');
  const total = items.reduce((sum, i) => sum + i.price, 0);

  return (
    <Page drift>
      <Header
        subtitle={
          <>
            {stores.length} stores · {items.length} items · <CountUp value={total} format={dollars} />
          </>
        }
        title="Shopping list"
        status={<SaveStatus />}
      />
      <Tip id="list">Tick items as you shop. Your household sees the same list.</Tip>
      {switcher}
      <div className="mt-2 flex items-center justify-between gap-4">
        <p className="text-xs text-muted">Shared with everyone in your household.</p>
        {canRecalculate && (
          <button
            type="button"
            onClick={() => void recalculate()}
            disabled={recalculating}
            className="-my-3 inline-flex min-h-11 shrink-0 items-center text-xs text-muted underline-offset-4 hover:text-paper hover:underline disabled:opacity-50"
          >
            {recalculating ? 'Recalculating…' : 'Recalculate list'}
          </button>
        )}
      </div>

      {items.length === 0 && <p className="mt-10 text-sm text-muted">Nothing to buy.</p>}

      {/* Stores stack full width. On a desktop the aisle groups inside a store flow into columns, so a long store does not leave a gap beside a short one. */}
      <div className="lg:mt-12">
      {stores.map((store) => {
        const storeItems = items.filter((i) => i.store === store);
        const subtotal = storeItems.reduce((sum, i) => sum + i.price, 0);
        return (
          <section key={store} className="mt-10 border-t border-line pt-4 lg:mt-14 lg:first:mt-0">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-display font-semibold tracking-tight text-paper text-2xl">{store}</h2>
              <span className="text-sm text-muted">
                <CountUp value={subtotal} format={dollars} />
              </span>
            </div>

            <div className="lg:columns-2 lg:gap-x-10 2xl:columns-3">
            {LIST_CATEGORY_ORDER.map((category) => {
              const rows = storeItems.filter((i) => i.category === category);
              if (rows.length === 0) return null;
              return (
                <div key={category} className="mt-6 break-inside-avoid">
                  <p className={eyebrow}>{category}</p>
                  <ul className="mt-2">
                    {rows.map((item) => (
                      <ListRow key={item.id} item={item} done={checks.list[item.id] === true} onToggle={() => toggle('list', item.id)} showPrice />
                    ))}
                  </ul>
                </div>
              );
            })}
            </div>
          </section>
        );
      })}
      </div>

      {unpriced.length > 0 && (
        <section className="mt-12 border-t border-line pt-4">
          <h2 className="font-display font-semibold tracking-tight text-paper text-xl">Not in this week&apos;s flyers</h2>
          <p className="mt-1 text-sm text-muted">{"Buy anywhere; prices weren't in this week's flyers."}</p>
          <ul className="mt-4">
            {unpriced.map((item) => (
              <ListRow key={item.id} item={item} done={checks.list[item.id] === true} onToggle={() => toggle('list', item.id)} showPrice={false} />
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

function ListRow({
  item,
  done,
  onToggle,
  showPrice,
}: {
  item: ViewItem;
  done: boolean;
  onToggle: () => void;
  showPrice: boolean;
}) {
  return (
    <li>
      <label className="flex min-h-[56px] items-center gap-3 border-b border-line py-2">
        <input type="checkbox" className="h-5 w-5 shrink-0" checked={done} onChange={onToggle} />
        <span className="min-w-0 flex-1">
          <span data-done={done} className={`motion-strike block w-fit max-w-full text-base ${done ? 'text-faint' : 'text-paper'}`}>
            {item.name}
            {item.qty && <span className="ml-2 text-sm text-muted">{item.qty}</span>}
          </span>
          {item.note && (
            <span className={`block text-xs ${item.note.kind === 'match' ? 'text-herbLight' : 'text-muted'}`}>
              {item.note.text}
            </span>
          )}
          {item.elsewhere && <span className="block text-xs text-muted">{item.elsewhere}</span>}
          {item.pinnedTo && <span className="block text-xs text-muted">Pinned to {item.pinnedTo}</span>}
        </span>
        {showPrice && (
          <span className="shrink-0 text-right">
            {item.priceUnknown ? (
              <span className="block text-sm text-muted">price unknown</span>
            ) : (
              <span className={`block text-sm ${done ? 'text-faint' : 'text-paper'}`}>{priceLabel(item.price, item.estimate)}</span>
            )}
            {estimateCaption(item.estimate, item.store) && (
              <span className="block text-xs text-muted">{estimateCaption(item.estimate, item.store)}</span>
            )}
          </span>
        )}
      </label>
    </li>
  );
}
