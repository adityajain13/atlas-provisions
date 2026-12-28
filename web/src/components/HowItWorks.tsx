import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type TouchEvent } from 'react';
import { primaryBtn, secondaryBtn } from './ui';
import { useScrollLock } from './scrollLock';

// "How Provisions works": five cards, one at a time. Each card draws the real screen with plain divs, using the
// design tokens. Nothing here is a screenshot, and nothing in the drawing can be pressed.

const SWIPE_MIN_PX = 48;

const chip = 'inline-flex h-7 items-center rounded-full border border-edge px-3 text-xs text-herbLight';
const tag = 'inline-flex h-7 items-center rounded-full border border-line px-3 text-xs text-muted';
const eyebrow = 'text-xs uppercase tracking-wider text-muted';

function ArtPlan() {
  return (
    <div className="w-full max-w-xs space-y-3 text-left">
      <div className="flex items-baseline justify-between gap-3">
        <span className={eyebrow}>This week</span>
        <span className="text-sm tabular-nums text-paper">$96 of $120</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <span className={chip}>Ramen</span>
        <span className={chip}>Lentil soup</span>
        <span className={chip}>Tacos</span>
      </div>
      <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-muted">
        <span className="text-paper">Chicken thighs</span> · $3.49/lb at Store A
      </div>
      <div className="flex h-11 items-center justify-center rounded-lg bg-herb text-sm font-medium text-ink">
        Plan this week
      </div>
    </div>
  );
}

function ArtWeek() {
  return (
    <div className="w-full max-w-xs space-y-2">
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3">
        <span className={eyebrow}>Breakfast</span>
        <div className="rounded-lg bg-surface px-3 py-2">
          <p className="text-sm text-paper">Oats and berries</p>
        </div>
      </div>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3">
        <span className={eyebrow}>Lunch</span>
        <div className="rounded-lg bg-surface px-3 py-2">
          <p className="text-sm text-paper">Chana masala</p>
          <p className="text-xs text-muted">Cook once, makes dinner</p>
        </div>
      </div>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3">
        <span className={eyebrow}>Dinner</span>
        <div className="rounded-lg border border-edge px-3 py-2">
          <p className="text-sm text-paper">Chana masala</p>
          <p className="text-xs text-herbLight">Leftover from lunch</p>
        </div>
      </div>
    </div>
  );
}

function ArtChanges() {
  return (
    <div className="w-full max-w-xs space-y-3">
      <div className="rounded-lg border border-line px-3 py-2">
        <p className="text-xs text-herbLight">Made: Pasta</p>
        <p className="text-sm text-muted line-through">Sausage and peppers</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <span className={tag}>Skipped</span>
        <span className={tag}>Eaten out</span>
        <span className={tag}>Swapped</span>
      </div>
      <div className="flex gap-2">
        <div className="flex h-11 flex-1 items-center justify-center rounded-lg border border-edge px-2 text-sm text-paper">
          {"Didn't go to plan?"}
        </div>
        <div className="flex h-11 items-center justify-center rounded-lg bg-herb px-4 text-sm font-medium text-ink">
          Swap
        </div>
      </div>
    </div>
  );
}

function MockCheck({ checked = false, children }: { checked?: boolean; children: string }) {
  return (
    <li className="flex items-center gap-3 text-paper">
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
          checked ? 'border-herb bg-herb text-ink' : 'border-edge'
        }`}
      >
        {checked && (
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 7.5l3 3 6-7" />
          </svg>
        )}
      </span>
      <span className={checked ? 'text-muted line-through' : undefined}>{children}</span>
    </li>
  );
}

function ArtList() {
  return (
    <div className="w-full max-w-xs rounded-lg border border-line bg-surface p-3 text-sm">
      <p className={eyebrow}>Store A · Produce</p>
      <ul className="mt-2 space-y-2">
        <MockCheck checked>Spinach</MockCheck>
        <MockCheck>Limes</MockCheck>
      </ul>
      <p className={`${eyebrow} mt-3`}>Store A · Dairy</p>
      <ul className="mt-2 space-y-2">
        <MockCheck>Greek yogurt</MockCheck>
      </ul>
    </div>
  );
}

function ArtPantry() {
  return (
    <div className="w-full max-w-xs space-y-3">
      <div className="rounded-lg border border-edge bg-field px-3 py-2 text-xs">
        <div className="flex justify-between text-muted">
          <span>Rice, 2 kg</span>
          <span className="tabular-nums text-paper">$7.99</span>
        </div>
        <div className="flex justify-between text-muted">
          <span>Milk, 2 L</span>
          <span className="tabular-nums text-paper">$4.29</span>
        </div>
        <div className="mt-2 flex justify-between border-t border-line pt-2 text-sm text-paper">
          <span>Receipt total</span>
          <span className="tabular-nums">$12.28</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <span className="inline-flex h-7 items-center rounded-full border border-herbEdge bg-herbDeep px-3 text-xs text-herbLight">
          Eggs, use first
        </span>
        <span className={tag}>Rice</span>
      </div>
    </div>
  );
}

const CARDS: { title: string; body: string; Art: () => React.ReactElement }[] = [
  {
    title: "Plan around this week's deals",
    body: 'Pick a week and add a few cravings. The recipe library builds the meals from local flyers, your stores and your budget. Claude can write them instead.',
    Art: ArtPlan,
  },
  {
    title: 'Your week at a glance',
    body: 'Tap any meal for its ingredients and steps. Leftovers and cook-once batches are linked to the meal they come from.',
    Art: ArtWeek,
  },
  {
    title: 'When plans change',
    body: "Didn't go to plan? logs a skipped, eaten-out or swapped meal. Swap rerolls the meals you pick, and their leftovers with them.",
    Art: ArtChanges,
  },
  {
    title: 'Shop with one list',
    body: 'The list is grouped by store and aisle, and shared with your household. Tick items off as you go.',
    Art: ArtList,
  },
  {
    title: 'Pantry and receipts',
    body: 'Scan a receipt to log what you paid. The planner uses up what is in your pantry first.',
    Art: ArtPantry,
  },
];

/** The five cards with Back, Next and position dots. Arrow keys and swipes move between cards. */
export function HowItWorks({ onDone }: { onDone?: () => void }) {
  const [index, setIndex] = useState(0);
  // The direction of the last move, so the card slides in from the side it came from.
  const [dir, setDir] = useState<1 | -1>(1);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const total = CARDS.length;
  const last = index === total - 1;
  const card = CARDS[index]!;
  const { Art } = card;

  function go(to: number) {
    const next = Math.min(total - 1, Math.max(0, to));
    if (next === index) return;
    setDir(next > index ? 1 : -1);
    setIndex(next);
  }

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      go(index + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      go(index - 1);
    }
  }

  function onTouchStart(e: TouchEvent<HTMLElement>) {
    const t = e.touches[0];
    touch.current = t ? { x: t.clientX, y: t.clientY } : null;
  }

  function onTouchEnd(e: TouchEvent<HTMLElement>) {
    const start = touch.current;
    touch.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // Only a mostly sideways swipe counts, so scrolling the page does not turn the card.
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    go(dx < 0 ? index + 1 : index - 1);
  }

  return (
    <section
      aria-roledescription="carousel"
      aria-label="How Provisions works"
      tabIndex={0}
      onKeyDown={onKeyDown}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      className="rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-herb focus-visible:ring-offset-2 focus-visible:ring-offset-ink"
    >
      <div aria-live="polite">
        <div key={index} className="walkthrough-card" style={{ '--walkthrough-dir': dir } as CSSProperties}>
          <div
            aria-hidden="true"
            className="flex h-48 items-center justify-center rounded-lg border border-line bg-ink p-3"
          >
            <Art />
          </div>
          <h3 className="mt-5 font-display text-xl font-semibold leading-tight tracking-tight text-paper">{card.title}</h3>
          <p className="mt-2 text-sm leading-normal text-muted lg:text-base">{card.body}</p>
        </div>
      </div>

      <div className="mt-5 flex items-center justify-center" role="group" aria-label="Card position">
        {CARDS.map((c, i) => (
          <button
            key={c.title}
            type="button"
            aria-label={`Card ${i + 1} of ${total}`}
            aria-current={i === index ? 'step' : undefined}
            onClick={() => go(i)}
            className="flex h-11 w-11 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-herb"
          >
            <span
              aria-hidden="true"
              className={`block h-2 rounded-full bg-edge motion-safe:transition-[width] motion-safe:duration-200 ${
                i === index ? 'w-6 bg-herb' : 'w-2'
              }`}
            />
          </button>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => go(index - 1)}
          className={`${secondaryBtn} w-24 disabled:opacity-40`}
        >
          Back
        </button>
        <button
          type="button"
          onClick={() => (last ? (onDone ? onDone() : go(0)) : go(index + 1))}
          className={`${primaryBtn} w-24`}
        >
          {last ? 'Done' : 'Next'}
        </button>
      </div>
    </section>
  );
}

/** The walkthrough in a pop-up, as the other sheets are: a native dialog, scroll-locked, Escape or a backdrop click closes it. */
export function HowItWorksDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // The control that opened the pop-up; focus goes back there on close.
  const trigger = useRef<Element | null>(typeof document !== 'undefined' ? document.activeElement : null);
  useScrollLock();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    dialog?.querySelector<HTMLElement>('button')?.focus();
    return () => {
      if (dialog?.open) dialog.close();
      const el = trigger.current as HTMLElement | null;
      if (el && typeof el.focus === 'function' && el.isConnected) el.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="how-it-works-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="sheet"
    >
      <div className="sheet-panel">
        <div className="flex items-center justify-between gap-4">
          <h2 id="how-it-works-title" className="font-display text-xl font-semibold leading-tight tracking-tight text-paper">
            How Provisions works
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg text-muted outline-none hover:text-paper focus-visible:ring-2 focus-visible:ring-herb"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="mt-4 pb-2">
          <HowItWorks onDone={onClose} />
        </div>
      </div>
    </dialog>
  );
}
