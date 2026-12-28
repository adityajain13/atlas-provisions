import { useEffect, useRef } from 'react';
import { SWAP_NOTE_MAX, type PlannerMethod } from '@provisions/shared';
import { linkedLine, NOTE_CHIPS, swapTitle, withChip, type SwapPreview } from '../lib/swap';
import { SWAP_NOTES_NEED_CLAUDE, SWAP_USE_CLAUDE, SWAP_USE_LIBRARY } from '../lib/planner';
import { linkBtn, primaryBtn, secondaryBtn } from './ui';
import { useScrollLock } from './scrollLock';

// The dialog that confirms a swap: which meals go, what else the leftover links bring in, and, with Claude, an optional
// note. The recipe library cannot read a note, so a library swap offers to switch to Claude instead.
export default function SwapDialog({
  preview,
  note,
  onNote,
  planner,
  onPlanner,
  onCancel,
  onConfirm,
}: {
  preview: SwapPreview;
  note: string;
  onNote: (note: string) => void;
  planner: PlannerMethod;
  onPlanner: (planner: PlannerMethod) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // The control that had focus before the dialog opened; focus returns there on close.
  const trigger = useRef<Element | null>(typeof document !== 'undefined' ? document.activeElement : null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    confirmRef.current?.focus();
    return () => {
      if (dialog?.open) dialog.close();
      const el = trigger.current as HTMLElement | null;
      if (el && typeof el.focus === 'function' && el.isConnected) el.focus();
    };
  }, []);

  useScrollLock();

  const count = preview.closure.length;
  return (
    <dialog
      ref={ref}
      aria-labelledby="swap-title"
      aria-describedby="swap-summary"
      // Escape closes the native dialog; we answer "no" and unmount it.
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      // Clicks on the backdrop target the dialog element itself, not the panel inside it.
      onClick={(e) => {
        if (e.target === ref.current) onCancel();
      }}
      className="sheet"
    >
      <div className="sheet-panel">
        <h2 id="swap-title" className="font-display font-semibold tracking-tight text-paper text-xl leading-tight">
          {swapTitle(count)}
        </h2>
        <p id="swap-summary" className="mt-2 text-sm leading-normal text-muted">
          The rest of the week stays as it is.
        </p>

        <ul className="mt-4 space-y-3 border-t border-line pt-4">
          {preview.chosen.map((e) => (
            <li key={e.id} className="text-sm">
              <span className="text-paper">{e.name}</span>
              <span className="ml-2 text-xs uppercase tracking-wider text-muted">{e.label}</span>
            </li>
          ))}
          {preview.linked.map((e) => (
            <li key={e.id} className="text-sm">
              <span className="block text-herbLight">{linkedLine(e)}</span>
              <span className="block text-muted">{e.name}</span>
            </li>
          ))}
        </ul>

        {planner === 'library' ? (
          <p className="mt-5 text-sm text-muted">
            {SWAP_NOTES_NEED_CLAUDE}{' '}
            <button type="button" onClick={() => onPlanner('claude')} className={`${linkBtn} text-left`}>
              {SWAP_USE_CLAUDE}
            </button>
          </p>
        ) : (
          <>
            <label htmlFor="swap-note" className="mt-5 block text-sm text-muted">
              Anything to change? Uses Claude credits.
            </label>
            <textarea
              id="swap-note"
              value={note}
              maxLength={SWAP_NOTE_MAX}
              rows={2}
              placeholder="e.g. quicker, no fish"
              onChange={(e) => onNote(e.target.value)}
              className="mt-2 w-full rounded-lg border border-edge bg-field p-3 text-base text-paper placeholder:text-faint focus:border-herb focus:outline-none"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              {NOTE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => onNote(withChip(note, chip))}
                  className="h-11 rounded-full border border-edge px-3.5 text-sm text-muted hover:text-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-herb"
                >
                  {chip}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => onPlanner('library')} className={`${linkBtn} mt-3 text-left`}>
              {SWAP_USE_LIBRARY}
            </button>
          </>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={secondaryBtn}>
            Cancel
          </button>
          <button ref={confirmRef} type="button" onClick={onConfirm} className={primaryBtn}>
            Swap
          </button>
        </div>
      </div>
    </dialog>
  );
}
