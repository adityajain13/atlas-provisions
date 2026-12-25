// The region a household's postal code places it in: Canada (a postal code) or the US (a ZIP code). Pure: no network.
// Everything region-specific derives from this, so no region is stored on the household.
import { formatPostalCode, normalizePostalCode } from './flipp';

export type Region = 'CA' | 'US';

/** A US ZIP code, with its +4 or without: "90210" or "90210-1234". A space also parses, as in "90210 1234". */
const ZIP = /^(\d{5})(?:[\s-]?(\d{4}))?$/;

/** The stored form of a US ZIP code: "90210", or "90210-1234" with its +4. Null when the input is not one. */
export function normalizeZipCode(input: string): string | null {
  const m = ZIP.exec(input.trim());
  if (!m) return null;
  return m[2] ? `${m[1]}-${m[2]}` : m[1]!;
}

/** A Canadian postal code ("M5V 2T6") or a US ZIP code ("90210") in the form stored on a household. Null for neither. */
export function canonicalPostalCode(input: string): string | null {
  return formatPostalCode(input) ?? normalizeZipCode(input);
}

/** The region a postal or ZIP code is in. Null when it is neither, or there is none. */
export function regionOf(postalCode: string | null | undefined): Region | null {
  if (!postalCode) return null;
  if (normalizePostalCode(postalCode) !== null) return 'CA';
  return normalizeZipCode(postalCode) !== null ? 'US' : null;
}

/**
 * The key flyer rows, Flipp searches and refresh limits use for an area: "M5V2T6" for Canada, the 5-digit ZIP for the
 * US (its +4 is not needed to find the flyers). Null when there is no postal or ZIP code.
 */
export function postalKeyOf(postalCode: string | null | undefined): string | null {
  if (!postalCode) return null;
  const ca = normalizePostalCode(postalCode);
  if (ca !== null) return ca;
  const zip = normalizeZipCode(postalCode);
  return zip === null ? null : zip.slice(0, 5);
}

/** The Flipp locale for an area key from postalKeyOf: en-us for a US ZIP, en-ca otherwise. */
export function flippLocaleOf(postalKey: string): 'en-us' | 'en-ca' {
  return regionOf(postalKey) === 'US' ? 'en-us' : 'en-ca';
}

// Rough CAD to USD, with US grocery prices: a US household's typical prices are the catalogue's CAD estimates times this.
export const US_TYPICAL_FACTOR = 0.8;

/** The factor catalogue typical prices are multiplied by for a postal code: US_TYPICAL_FACTOR for a US ZIP, else 1. */
export function typicalPriceFactor(postalCode: string | null | undefined): number {
  return regionOf(postalCode) === 'US' ? US_TYPICAL_FACTOR : 1;
}

/**
 * Whether the in-season preference applies. Catalogue seasons are Ontario's growing calendar, so they are off for a
 * US household whatever the preference is set to (the setting itself is kept).
 */
export function seasonsApply(household: { preferSeasonal: boolean; postalCode?: string }): boolean {
  return household.preferSeasonal && regionOf(household.postalCode) !== 'US';
}
