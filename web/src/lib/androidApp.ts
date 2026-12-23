// The Android app's bridge. The app's WebView adds "AtlasProvisionsApp/" to the User-Agent and sets `window.AtlasAndroid`.
// Outside the app neither exists, and every helper here does nothing, so the web app behaves as before.
import { DAYS } from '@provisions/shared';

/** The methods the app provides. Each is optional: an older app may lack some of them. */
export interface AtlasAndroidBridge {
  takeSharedReceipt?(): string | null; // JSON {name, mime, base64} of a receipt photo shared to the app, or null
  getShoppingReminder?(): string; // JSON {enabled, day (0 = Sunday), time "HH:MM"}
  setShoppingReminder?(json: string): boolean;
  notificationsAllowed?(): boolean;
  requestNotifications?(): void;
  refreshWidgets?(): void;
}

const USER_AGENT_MARKER = 'AtlasProvisionsApp/';

/** True when a User-Agent string comes from the Android app's WebView. */
export function isAndroidAppUA(userAgent: string): boolean {
  return userAgent.includes(USER_AGENT_MARKER);
}

/** True inside the Android app. */
export function isAndroidApp(): boolean {
  return typeof navigator !== 'undefined' && isAndroidAppUA(navigator.userAgent);
}

/** The app's bridge, or undefined outside the app. */
export function bridge(): AtlasAndroidBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as Window & { AtlasAndroid?: AtlasAndroidBridge }).AtlasAndroid;
}

/** The bytes of a base64 string as a File with the given name and type. Throws when the base64 is not valid. */
export function base64ToFile(base64: string, name: string, mime: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}

/**
 * The receipt photo the app was given by a share, as a File, or null when there is none or it cannot be read. The
 * JSON is {name, mime, base64}.
 */
export function sharedReceiptFile(raw: string | null | undefined): File | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const { name, mime, base64 } = parsed as Record<string, unknown>;
  if (typeof name !== 'string' || typeof mime !== 'string' || !mime.startsWith('image/')) return null;
  if (typeof base64 !== 'string' || base64 === '') return null;
  try {
    return base64ToFile(base64, name, mime);
  } catch {
    return null;
  }
}

/** The phone's shopping reminder. Day 0 is Sunday. */
export interface ShoppingReminder {
  enabled: boolean;
  day: number;
  time: string; // "HH:MM", 24-hour
}

export const DEFAULT_SHOPPING_REMINDER: ShoppingReminder = { enabled: false, day: 0, time: '09:00' };

const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The reminder the app stored, read field by field: a field that is missing or out of range takes its default.
 * Never throws.
 */
export function parseShoppingReminder(raw: string | null | undefined): ShoppingReminder {
  let parsed: Record<string, unknown> = {};
  try {
    const value: unknown = raw ? JSON.parse(raw) : {};
    if (value && typeof value === 'object') parsed = value as Record<string, unknown>;
  } catch {
    // Unreadable: every field takes its default.
  }
  const { enabled, day, time } = parsed;
  return {
    enabled: typeof enabled === 'boolean' ? enabled : DEFAULT_SHOPPING_REMINDER.enabled,
    day: Number.isInteger(day) && (day as number) >= 0 && (day as number) < DAYS.length ? (day as number) : DEFAULT_SHOPPING_REMINDER.day,
    time: typeof time === 'string' && TIME_OF_DAY.test(time) ? time : DEFAULT_SHOPPING_REMINDER.time,
  };
}

/** Asks the app to redraw its home-screen widgets after a change. A no-op outside the app. */
export function refreshWidgets(): void {
  bridge()?.refreshWidgets?.();
}
