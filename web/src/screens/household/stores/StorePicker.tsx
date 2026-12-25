import { useEffect, useRef, useState } from 'react';
import { presetsForRegion, regionOf, type Store, type StorePreset } from '@provisions/shared';
import { addBtn, eyebrow, fieldCls, linkBtn } from '../../../components/ui';
import { takesBranch, groupPresets, presetsNotInList, storeFromPreset } from '../../../lib/stores';

import { type StoresUpdate } from '../ui';
import { useScrollLock } from '../../../components/scrollLock';
import { AddCustomStore } from './AddCustomStore';
import { FindBranch } from './FindBranch';

/** Native dialog: a bottom sheet on a phone, a centred card on desktop. Find a branch by address, presets to add, and a custom store. */
export function StorePicker({
  open,
  onClose,
  stores,
  change,
  postalCode,
}: {
  open: boolean;
  onClose: () => void;
  stores: Store[];
  change: StoresUpdate;
  postalCode?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useScrollLock(open);
  const [query, setQuery] = useState('');
  const [added, setAdded] = useState<string | null>(null);
  const [addressFor, setAddressFor] = useState<string | null>(null);
  const [addressText, setAddressText] = useState('');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
    } else if (!open && d.open) {
      d.close();
      setQuery('');
      setAdded(null);
      setAddressFor(null);
      setAddressText('');
    }
  }, [open]);

  // The "Added" line is brief.
  useEffect(() => {
    if (!added) return;
    const t = window.setTimeout(() => setAdded(null), 2500);
    return () => window.clearTimeout(t);
  }, [added]);

  // The chains offered follow the postal or ZIP code: US stores for a ZIP, Canadian ones otherwise (and with no code yet).
  const region = regionOf(postalCode);
  const notListed = presetsNotInList(stores, presetsForRegion(region === 'US' ? 'US' : 'CA'));
  const q = query.trim().toLowerCase();
  const groups = groupPresets(q ? notListed.filter((p) => p.name.toLowerCase().includes(q)) : notListed);

  function addPreset(p: StorePreset, address?: string) {
    change((list) => (list.some((x) => x.id === p.id) ? list : [...list, storeFromPreset(p, address)]));
    setAddressFor(null);
    setAddressText('');
    setAdded(`Added ${p.name}`);
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="store-picker-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="sheet [&_input:not([type=checkbox])]:bg-field"
    >
      {/* Fixed height on a phone, so the sheet opens at full size before its rows are shown. The list scrolls inside. */}
      <div className="flex min-h-[75dvh] max-h-[75dvh] flex-col rounded-t-2xl border border-b-0 border-line bg-surface lg:min-h-0 lg:max-h-[92vh] lg:rounded-2xl lg:border-b">
        <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-edge lg:hidden" />
        <div className="flex shrink-0 items-center justify-between gap-4 px-5 pt-3 lg:pt-5">
          <h2 id="store-picker-title" className="font-display text-xl font-semibold tracking-tight text-paper">
            Add a store
          </h2>
          <button type="button" onClick={onClose} className={linkBtn}>
            Close
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
          <p role="status" aria-live="polite" className="h-5 pt-2 text-sm text-herbLight">
            {added ?? ''}
          </p>

          {/* Mounted only while open, so a search from an earlier visit does not show again. */}
          {region === 'US' ? (
            <p className="mt-4 text-sm text-muted">
              Finding a branch by address is for Canadian stores. Add a US store by name below.
            </p>
          ) : (
            open && <FindBranch stores={stores} change={change} postalCode={postalCode} onAdded={setAdded} />
          )}

          <div className="mt-6 border-t border-line pt-4">
            <p className={eyebrow}>Chains</p>
            {region === null && (
              <p className="mt-2 text-sm text-muted">Canadian stores are listed. Enter a US ZIP code under Stores to see US stores.</p>
            )}
            <input
              type="text"
              className={`${fieldCls} mt-3`}
              placeholder="Filter stores by name"
              aria-label="Filter stores by name"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {groups.length === 0 && (
            <p className="mt-4 text-sm text-muted">
              {notListed.length === 0 ? 'Every store we know about is already in your list.' : `No stores match "${query.trim()}".`}
            </p>
          )}
          {groups.map((g) => (
            <div key={g.group} className="mt-5 first:mt-0">
              <p className={eyebrow}>{g.group}</p>
              <ul className="mt-2">
                {g.presets.map((p) => {
                  const needsAddress = !takesBranch(p.id);
                  const typing = addressFor === p.id;
                  return (
                    <li key={p.id} className="border-b border-line">
                      <div className="flex min-h-12 items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-base text-paper">{p.name}</span>
                        <span className="flex shrink-0 items-center gap-2">
                          {needsAddress && (
                            <button
                              type="button"
                              aria-expanded={typing}
                              aria-label={`Add ${p.name} with an address`}
                              onClick={() => {
                                setAddressFor(typing ? null : p.id);
                                setAddressText('');
                              }}
                              className={`${linkBtn} text-sm`}
                            >
                              With address
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Add ${p.name}`}
                            onClick={() => addPreset(p)}
                            className="h-11 shrink-0 rounded-lg border border-edge px-4 text-sm text-herbLight"
                          >
                            Add
                          </button>
                        </span>
                      </div>
                      {typing && (
                        <form
                          className="flex gap-2 pb-3"
                          onSubmit={(e) => {
                            e.preventDefault();
                            addPreset(p, addressText);
                          }}
                        >
                          <input
                            className={fieldCls}
                            placeholder="Address (optional)"
                            aria-label={`Address for ${p.name} (optional)`}
                            value={addressText}
                            maxLength={160}
                            onChange={(e) => setAddressText(e.target.value)}
                          />
                          <button type="submit" aria-label={`Add ${p.name} at this address`} className={addBtn}>
                            Add
                          </button>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <div className="mt-6 border-t border-line pt-4">
            <p className={eyebrow}>Not listed?</p>
            <AddCustomStore stores={stores} change={change} onAdded={setAdded} />
          </div>
        </div>
      </div>
    </dialog>
  );
}
