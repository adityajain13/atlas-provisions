import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Spinner } from './Spinner';
import { Svg } from './Icons';

/*
 * Small motion pieces shared by the screens: a save button that shows a spinner and then a tick, a shake for a field
 * that failed, numbers that roll to their new value, a bounce when a switch is flipped, and a soft glow that follows
 * the cursor on desktop. Every piece is still when the device asks for reduced motion. The CSS for the keyframes is in
 * web/src/index.css (the "Motion" section).
 */

/** How long the tick stays after a save finishes, before the button goes back to its label. */
export const SAVE_DONE_MS = 1200;

/** The device asks for less motion. Read at the moment of use, so a change in settings takes effect. */
export function reduceMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ---------- shake ----------

/** Shakes a field once, with a red outline for the length of the shake. Used where a form shows a validation error. */
export function shake(el: Element | null | undefined): void {
  if (!el || reduceMotion()) return;
  const node = el as HTMLElement;
  node.classList.remove('motion-shake');
  void node.offsetWidth; // restart the animation if it is already running
  node.classList.add('motion-shake');
  window.setTimeout(() => node.classList.remove('motion-shake'), 500);
}

// ---------- save button ----------

export type SaveState = 'idle' | 'busy' | 'done';
export type SaveEvent = 'start' | 'ok' | 'fail' | 'rest';

/**
 * The save cycle as a pure step: idle, then busy while the save runs, then done (the tick), then idle again. A save
 * that fails goes back to idle, so the form can show why. Events that do not apply in the current state change nothing.
 */
export function nextSaveState(state: SaveState, event: SaveEvent): SaveState {
  switch (event) {
    case 'start':
      return state === 'idle' ? 'busy' : state;
    case 'ok':
      return state === 'busy' ? 'done' : state;
    case 'fail':
      return state === 'busy' ? 'idle' : state;
    case 'rest':
      return state === 'done' ? 'idle' : state;
  }
}

/**
 * Runs a save with feedback. While `work` runs the button shows a spinner; when it succeeds it shows a tick for
 * SAVE_DONE_MS, then goes back to idle. A failure goes straight back to idle and is rethrown, so the caller can show it.
 * A second save while one is still running is ignored. One that comes during the tick starts at once.
 */
export function useSaveState() {
  const [state, setState] = useState<SaveState>('idle');
  const current = useRef<SaveState>('idle');
  const alive = useRef(true);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);

  const move = (event: SaveEvent) => {
    current.current = nextSaveState(current.current, event);
    if (alive.current) setState(current.current);
  };

  const run = async <T,>(work: () => T | Promise<T>): Promise<T | undefined> => {
    if (current.current === 'busy') return undefined;
    if (current.current === 'done') {
      window.clearTimeout(timer.current);
      move('rest');
    }
    move('start');
    let result: T;
    try {
      result = await work();
    } catch (e) {
      move('fail');
      throw e;
    }
    move('ok');
    timer.current = window.setTimeout(() => move('rest'), SAVE_DONE_MS);
    return result;
  };

  return { state, busy: state === 'busy', run };
}

/**
 * The label of a save button: the label itself while idle, a spinner while busy, a tick once done. The label and the
 * icon share one grid cell, so the button keeps its width.
 */
export function SaveLabel({ state, children }: { state: SaveState; children: ReactNode }) {
  return (
    <span className="relative inline-grid place-items-center" aria-live="polite">
      <span className={`col-start-1 row-start-1 ${state === 'idle' ? '' : 'invisible'}`}>{children}</span>
      {state === 'busy' && (
        <span className="col-start-1 row-start-1" aria-label="Saving">
          <Spinner size={16} />
        </span>
      )}
      {state === 'done' && (
        <span className="motion-pop col-start-1 row-start-1 inline-flex" aria-label="Saved">
          <Svg size={18}>
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </Svg>
        </span>
      )}
    </span>
  );
}

// ---------- rolling numbers ----------

/** Dollars with two decimals, as the rolling totals show them. */
export const dollars = (n: number): string => `$${n.toFixed(2)}`;

/** Position of a count between `from` and `to` after a fraction `k` of its time (0 to 1), easing out. */
export function countUpAt(from: number, to: number, k: number): number {
  const t = Math.min(1, Math.max(0, k));
  const eased = 1 - Math.pow(1 - t, 3);
  return from + (to - from) * eased;
}

/**
 * A number that rolls to its new value. `format` turns the number into the text shown, so money keeps its two
 * decimals while it rolls. Reduced motion jumps straight to the value.
 */
export function CountUp({ value, format, duration = 600 }: { value: number; format: (n: number) => string; duration?: number }) {
  const [shown, setShown] = useState(value);
  const shownRef = useRef(value);

  useEffect(() => {
    const from = shownRef.current;
    if (from === value) return;
    if (reduceMotion()) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const k = (now - start) / duration;
      const n = k >= 1 ? value : countUpAt(from, value, k);
      shownRef.current = n;
      setShown(n);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return <span className="tabular-nums">{format(shown)}</span>;
}

// ---------- app-wide listeners ----------

const GLOW_OFF = '-400px';

/**
 * Wires the motion that needs one listener for the whole app. Call once at start-up.
 * - Switches bounce when flipped (native checkboxes with role switch, and role switch buttons).
 * - On a desktop with a fine pointer, a card marked data-glow gets a soft herb glow under the cursor. Phones never run it.
 */
export function installMotion(): void {
  if (typeof window === 'undefined' || reduceMotion()) return;

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.getAttribute('role') === 'switch') bounce(t);
  });
  document.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target.closest<HTMLElement>('button[role="switch"]') : null;
    const track = t?.querySelector<HTMLElement>(':scope > span[aria-hidden="true"]');
    if (track) bounce(track);
  });

  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  let glowing: HTMLElement | null = null;
  document.addEventListener(
    'pointermove',
    (e) => {
      const card = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-glow]') : null;
      if (glowing && glowing !== card) {
        glowing.style.setProperty('--glow-x', GLOW_OFF);
        glowing.style.setProperty('--glow-y', GLOW_OFF);
      }
      glowing = card;
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--glow-x', `${e.clientX - r.left}px`);
      card.style.setProperty('--glow-y', `${e.clientY - r.top}px`);
    },
    { passive: true },
  );
}

function bounce(el: HTMLElement): void {
  el.classList.remove('motion-flip');
  void el.offsetWidth;
  el.classList.add('motion-flip');
  el.addEventListener('animationend', () => el.classList.remove('motion-flip'), { once: true });
}
