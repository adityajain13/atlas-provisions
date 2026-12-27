import { useState } from 'react';
import { dismissTip, isTipDismissed } from '../lib/tips';

/** A one-time tip: a single muted line in a thin card, with a dismiss button. Hidden for good once dismissed. */
export function Tip({ id, children }: { id: string; children: string }) {
  const [hidden, setHidden] = useState(() => isTipDismissed(id));
  if (hidden) return null;
  return (
    <div data-glow="" className="mt-6 flex items-center gap-3 rounded-2xl border border-line bg-surface py-1 pl-4 pr-1">
      <p className="min-w-0 flex-1 py-2.5 text-sm leading-normal text-muted">{children}</p>
      <button
        type="button"
        aria-label="Dismiss tip"
        onClick={() => {
          dismissTip(id);
          setHidden(true);
        }}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg text-muted outline-none hover:text-paper focus-visible:ring-2 focus-visible:ring-herb"
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}
