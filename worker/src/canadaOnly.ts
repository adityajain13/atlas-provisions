// The features only Canadian households have: Loblaw-family shelf prices and the T&T browser sync. Their routes answer
// a US household with a 400, and the scheduled regular-price batch skips it.
import { regionOf, type Household } from '@provisions/shared';

export const CANADA_ONLY_MESSAGE = 'Only available for Canadian stores';

/** True when the household's postal code is a US ZIP code. */
export const isUsHousehold = (household: Household): boolean => regionOf(household.postalCode) === 'US';
