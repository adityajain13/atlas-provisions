import { useCallback, useEffect, useRef, useState } from 'react';
import { Tip } from '../components/Tip';
import { useSearchParams } from 'react-router-dom';
import {
  CATEGORY_ORDER,
  INGREDIENT_BY_ID,
  expiringSoon,
  formatUseBy,
  torontoDate,
  type CatalogIngredient,
  type Category,
  type PantryItem,
} from '@provisions/shared';
import { addPantryItem, errorMessage, getPantry, removePantryItem, updatePantryItem } from '../api';
import { Header } from '../components/Header';
import { SaveStatus, useSaveScope, useSaveStatus } from '../components/SaveStatus';
import { Page } from '../components/Page';
import { IngredientPicker } from '../components/IngredientPicker';
import { ReceiptFlow } from '../components/ReceiptFlow';
import { bridge, sharedReceiptFile } from '../lib/androidApp';
import { Section } from '../components/Section';
import { addBtn, fieldCls, linkBtn, removeIconBtn } from '../components/ui';
import { formatPantryQty, inputStep, inputUnitLabel, steppedQty, storedQtyFromInput } from '../lib/pantryQty';

const ERROR_TEXT = 'text-warnLight';
const MAX_QTY = 10000;

const categoryOf = (item: PantryItem): Category => INGREDIENT_BY_ID[item.ingredientId]?.category ?? 'pantry';
const nameOf = (item: PantryItem) => INGREDIENT_BY_ID[item.ingredientId]?.name ?? item.ingredientId;
const categoryLabel = (c: Category) => c.charAt(0).toUpperCase() + c.slice(1);
const byExpiry = (a: PantryItem, b: PantryItem) =>
  a.expiresOn.localeCompare(b.expiresOn) || nameOf(a).localeCompare(nameOf(b));

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function Pantry() {
  const [items, setItems] = useState<PantryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { track } = useSaveStatus();
  useSaveScope('sync', items !== null);

  const reload = useCallback(() => {
    getPantry()
      .then(setItems)
      .catch((e: unknown) => setError(errorMessage(e)));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  // Shared to the Android app: the receipt photo comes once, through the app's bridge. The param is then removed.
  const [params, setParams] = useSearchParams();
  const [sharedReceipt, setSharedReceipt] = useState<File | null>(null);
  const sharedAsked = useRef(false);
  useEffect(() => {
    if (params.get('receipt') !== 'shared' || sharedAsked.current) return;
    sharedAsked.current = true;
    setSharedReceipt(sharedReceiptFile(bridge()?.takeSharedReceipt?.()));
    setParams(
      (prev) => {
        prev.delete('receipt');
        return prev;
      },
      { replace: true },
    );
  }, [params, setParams]);

  const today = torontoDate();
  const soon = items ? expiringSoon(items, today) : [];
  const sorted = items ? [...items].sort(byExpiry) : [];

  async function changeQty(item: PantryItem, qty: number) {
    setError(null);
    try {
      const updated = await track(updatePantryItem(item.id, { qty }), () => updatePantryItem(item.id, { qty }));
      setItems((prev) => prev && prev.map((i) => (i.id === updated.id ? updated : i)));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function remove(item: PantryItem) {
    setError(null);
    try {
      await track(removePantryItem(item.id), () => removePantryItem(item.id));
      setItems((prev) => prev && prev.filter((i) => i.id !== item.id));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  // `highlight` marks the use-by text in the Expiring soon section only.
  function row(item: PantryItem, highlight: boolean) {
    const name = nameOf(item);
    const ing = INGREDIENT_BY_ID[item.ingredientId];
    const lower = steppedQty(item.qty, -1, ing, item.unit);
    const higher = steppedQty(item.qty, 1, ing, item.unit);
    const expired = item.expiresOn < today;
    return (
      <li
        key={`${highlight ? 'soon' : 'all'}-${item.id}`}
        className={`flex items-center gap-2 border-b border-line py-2.5${
          highlight ? ' lg:rounded-lg lg:border lg:border-line lg:bg-surface lg:px-3' : ''
        }`}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-base text-paper">{name}</p>
          <p className="text-sm text-muted">
            {formatPantryQty(item.qty, item.unit, ing)} ·{' '}
            <span className={highlight ? 'text-herbLight' : undefined}>
              {expired ? `Expired ${formatUseBy(item.expiresOn)}` : `Use by ${formatUseBy(item.expiresOn)}`}
            </span>
          </p>
        </div>
        <button
          type="button"
          aria-label={`Use less ${name}`}
          disabled={lower <= 0}
          onClick={() => changeQty(item, lower)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-edge text-lg text-paper disabled:opacity-30"
        >
          &minus;
        </button>
        <button
          type="button"
          aria-label={`Add more ${name}`}
          disabled={higher > MAX_QTY}
          onClick={() => changeQty(item, higher)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-edge text-lg text-paper disabled:opacity-30"
        >
          +
        </button>
        <button type="button" aria-label={`Remove ${name}`} onClick={() => remove(item)} className={removeIconBtn}>
          &times;
        </button>
      </li>
    );
  }

  const subtitle = items
    ? `${plural(items.length, 'item', 'items')} · ${soon.length} expiring soon`
    : 'Loading…';

  return (
    <Page drift>
      <div className="lg:flex lg:items-start lg:justify-between lg:gap-10">
        <div className="min-w-0 lg:flex-1">
          <Header title="Pantry" subtitle={subtitle} status={<SaveStatus />} />
        </div>
        <div className="mt-6 lg:mt-0 lg:w-[380px] lg:shrink-0">
          <ReceiptFlow onSaved={reload} sharedFile={sharedReceipt} />
        </div>
      </div>

      <Tip id="pantry">Scan a receipt to log prices, or add what you already have so plans use it up.</Tip>
      {error && <p className={`mt-4 text-sm ${ERROR_TEXT}`}>Could not update the pantry: {error}</p>}
      {items === null && !error && <p className="mt-10 text-sm text-muted">Loading&hellip;</p>}

      <div className="lg:mt-10 lg:flex lg:flex-col lg:gap-12 xl:grid xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start xl:gap-12">
        <div className="min-w-0 lg:flex lg:flex-col lg:gap-12">
          {items && soon.length > 0 && (
            <Section title="Expiring soon" caption="Within three days, or already past its date.">
              <ul className="lg:grid lg:grid-cols-2 lg:gap-3">{soon.map((i) => row(i, true))}</ul>
            </Section>
          )}

          {items &&
            CATEGORY_ORDER.map((cat) => {
              const rows = sorted.filter((i) => categoryOf(i) === cat);
              if (rows.length === 0) return null;
              return (
                <Section key={cat} title={categoryLabel(cat)}>
                  <ul className="lg:grid lg:grid-cols-2 lg:gap-x-8">{rows.map((i) => row(i, false))}</ul>
                </Section>
              );
            })}

          {items && items.length === 0 && (
            <p className="mt-10 text-sm text-muted lg:mt-0">Nothing in the pantry yet. Add what you have below.</p>
          )}
        </div>

        {items && (
          <div className="min-w-0 xl:sticky xl:top-10">
            <AddForm
              onAdded={(item) => setItems((prev) => [...(prev ?? []), item])}
            />
          </div>
        )}
      </div>
    </Page>
  );
}

function AddForm({ onAdded }: { onAdded: (item: PantryItem) => void }) {
  const { track } = useSaveStatus();
  const [picked, setPicked] = useState<CatalogIngredient | null>(null);
  const [qty, setQty] = useState('1');
  const [saving, setSaving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // The box reads in the form the item is counted in (eggs, packs, kg or L). The stored qty is in base units.
  const amount = Number(qty);
  const stored = picked && Number.isFinite(amount) ? storedQtyFromInput(amount, picked) : NaN;
  const valid = picked !== null && Number.isFinite(stored) && stored > 0 && stored <= MAX_QTY;

  async function add() {
    if (!picked || !valid) return;
    setSaving(true);
    setAddError(null);
    try {
      const input = { ingredientId: picked.id, qty: stored };
      const item = await track(addPantryItem(input), () => addPantryItem(input));
      onAdded(item);
      setPicked(null);
      setQty('1');
    } catch (e) {
      setAddError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="Add to pantry" caption="Use-by dates are set from how long each food usually keeps.">
      {picked ? (
        <div>
          <div className="flex items-center justify-between">
            <p className="text-base text-paper">{picked.name}</p>
            <button type="button" onClick={() => setPicked(null)} className={linkBtn}>
              Change
            </button>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step={inputStep(picked)}
              aria-label="Quantity"
              className={`${fieldCls} w-28`}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
            <span className="text-sm text-muted">{inputUnitLabel(picked)}</span>
            <button type="button" disabled={!valid || saving} onClick={add} className={addBtn}>
              Add
            </button>
          </div>
        </div>
      ) : (
        <IngredientPicker onPick={setPicked} />
      )}
      {addError && <p className={`mt-3 text-sm ${ERROR_TEXT}`}>Could not add: {addError}</p>}
    </Section>
  );
}
