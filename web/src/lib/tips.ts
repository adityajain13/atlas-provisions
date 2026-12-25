// One-time tips. Each tip has an id; dismissing it is remembered in localStorage under TIPS_KEY as { [id]: true }.
// Storage can be blocked (private browsing, a full quota), so a dismissal is also kept in memory for the session.

export const TIPS_KEY = 'ap.tips';

/** The part of Storage the tips use. Tests pass a fake. */
export interface TipStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// Dismissals made this session, kept even when storage refuses to save them.
const sessionDismissed = new Set<string>();

/** The browser's localStorage, or undefined when the browser blocks access to it. */
function browserStore(): TipStore | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

function readAll(store: TipStore | undefined): Record<string, unknown> {
  try {
    const raw = store?.getItem(TIPS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Whether the tip with this id has been dismissed, here or in an earlier visit. */
export function isTipDismissed(id: string, store: TipStore | undefined = browserStore()): boolean {
  if (sessionDismissed.has(id)) return true;
  return readAll(store)[id] === true;
}

/** Remembers that the tip was dismissed. If storage fails, the dismissal still holds for this session. */
export function dismissTip(id: string, store: TipStore | undefined = browserStore()): void {
  sessionDismissed.add(id);
  try {
    if (!store) return;
    const all = readAll(store);
    all[id] = true;
    store.setItem(TIPS_KEY, JSON.stringify(all));
  } catch {
    // The session set above still hides the tip until the page is closed.
  }
}
