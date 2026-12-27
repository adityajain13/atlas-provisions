// What a week is planned from, loaded from the household's saved data. POST /plan and the recipe library preview both
// load it here, so they read the same deals, pantry, ratings and recent dinners. Reads only: no model is called.
import {
  addDaysIso,
  alwaysBuyId,
  blockedIds,
  estimateOffers,
  matchFlyerItem,
  planWeekOf,
  postalKeyOf,
  ratingSignals,
  recentDinnerNames,
  scoreDeals,
  siteOffers,
  torontoDate,
  type Deal,
  type FlyerItem,
  type Household,
  type MatchedItem,
  type Offer,
  type PlanRequest,
  type PriceSource,
  type ValidationIssue,
} from '@provisions/shared';
import {
  currentFlyerItems,
  householdReceiptPrices,
  loadHousehold,
  loadPantry,
  loadRatings,
  loadStatusesBetween,
  overlappingFlyerItems,
  plansBetween,
  priceHistory,
  RATING_WINDOW_DAYS,
  sitePriceRows,
} from '../db';
import { SITE_PRICE_DAYS, siteTargets } from '../sitePrices';
import { tntLocations } from '../tntSync';
import { planFeedback } from '../feedbackRoutes';
import type { RunInput } from './run';

// Receipt prices this many days old or newer can stand in for a flyer price the household's stores do not run.
const RECEIPT_ESTIMATE_DAYS = 90;

/** The household's area as flyer rows and Flipp searches key it: a postal code without the space, or a US ZIP's 5 digits. Undefined when there is none. */
export const flyerPostal = (household: Household): string | undefined => postalKeyOf(household.postalCode) ?? undefined;

/**
 * The flyer items that price a week starting on `weekOf`, for a postal code. The flyers valid that Sunday come
 * first. When none are out yet, the flyers that overlap the week are used, and then the flyers valid today.
 * A household with no postal code has no flyers.
 */
async function flyerItemsFor(
  db: D1Database,
  postalCode: string | undefined,
  weekOf: string,
  today: string,
): Promise<{ items: FlyerItem[]; source: PriceSource }> {
  if (!postalCode) return { items: [], source: 'current' };
  const onDay = await currentFlyerItems(db, postalCode, weekOf);
  if (onDay.length > 0) return { items: onDay, source: 'week' };
  const overlap = await overlappingFlyerItems(db, postalCode, weekOf, addDaysIso(weekOf, 6));
  if (overlap.length > 0) return { items: overlap, source: 'overlap' };
  return { items: await currentFlyerItems(db, postalCode, today), source: 'current' };
}

/**
 * Matched and scored flyer items for a shopping date, from the household's enabled stores. Used by /deals and
 * the planner. Also returns the household and the never-buy ingredient ids. The planner passes the plan week's
 * Sunday, so the week is priced from the flyers valid that day.
 */
export async function loadDeals(
  env: { DB: D1Database },
  householdId: string,
  date: string,
): Promise<{
  household: Household;
  matched: MatchedItem[];
  unmatched: string[];
  deals: Deal[];
  neverBuy: string[];
  priceSource: PriceSource;
  estimates: Offer[]; // site prices from the last 14 days, then receipt prices from the last 90 days, where no flyer prices a store
}> {
  const household = await loadHousehold(env.DB, householdId);
  // What the household last paid at each store, from its receipts. Estimates only where no flyer prices that store.
  const today = torontoDate();
  const estimateFrom = addDaysIso(today, -RECEIPT_ESTIMATE_DAYS);
  // The flyers, the price history and the store prices depend only on the household and the date, so they load together.
  // A store's regular site price (its location picked in Household) comes before a receipt price for the same store.
  const [{ items: flyerItems, source: priceSource }, history, sitePrices, receipts] = await Promise.all([
    flyerItemsFor(env.DB, flyerPostal(household), date, today),
    priceHistory(env.DB, householdId, addDaysIso(date, -56)),
    sitePriceRows(
      env.DB,
      [...siteTargets(household).map((t) => ({ store: t.store.name, storeId: t.storeId })), ...tntLocations(household)],
      addDaysIso(today, -SITE_PRICE_DAYS),
    ),
    householdReceiptPrices(env.DB, householdId, estimateFrom, today),
  ]);

  // Only enabled stores count. If none are enabled, every store in the flyer is used.
  const enabled = new Set(household.stores.filter((s) => s.enabled).map((s) => s.name));
  const inScope = enabled.size > 0 ? flyerItems.filter((i) => enabled.has(i.store)) : flyerItems;

  const matched: MatchedItem[] = [];
  const unmatched: string[] = [];
  for (const item of inScope) {
    const m = matchFlyerItem(item);
    if (m) matched.push(m);
    else unmatched.push(item.rawName);
  }

  const estimates = [
    ...siteOffers(sitePrices, addDaysIso(today, -SITE_PRICE_DAYS), today),
    ...estimateOffers(receipts, estimateFrom, today),
  ];

  // Item rules name foods in free text. A never-buy name blocks every ingredient it covers, less the ones the
  // household un-ticked. An always-buy name keeps its single best match.
  const itemRules = (rule: 'always' | 'never') => household.itemRules.filter((r) => r.rule === rule);
  const neverBuy = [...new Set(itemRules('never').flatMap(blockedIds))];
  const alwaysBuy = itemRules('always')
    .map((r) => alwaysBuyId(r.name))
    .filter((id): id is string => id !== undefined);

  const allergens = [...new Set(household.people.flatMap((p) => p.allergies))];

  const deals = scoreDeals(matched, {
    history,
    neverBuy,
    alwaysBuy,
    allergens,
    shoppingDate: date,
    householdSize: Math.max(1, household.people.length),
  });

  return { household, matched, unmatched, deals, neverBuy, priceSource, estimates };
}

/** The warning a plan carries when its prices are estimates from the current flyer: next week's flyers are often not out yet. */
export function estimatedPricesIssue(priceSource: PriceSource, weekOf: string, now: Date = new Date()): ValidationIssue | undefined {
  if (priceSource !== 'current' || weekOf <= planWeekOf(now)) return undefined;
  return { check: 'prices', severity: 'warning', message: "Prices are estimates from the current flyer; next week's flyers aren't out yet." };
}

/** Everything the planner reads for one week, without the model, the progress callback and the clock. */
export type PlanInputs = Omit<RunInput, 'client' | 'prepClient' | 'maxAttempts' | 'onProgress' | 'now'> & { priceSource: PriceSource };

/**
 * The inputs for planning `request` for a household: its deals and prices for the week, the pantry, the ratings, the
 * feedback and the dinners of the 14 days before the week. The same loads POST /plan has always made.
 */
export async function planInputs(db: D1Database, householdId: string, request: PlanRequest, today: string = torontoDate()): Promise<PlanInputs> {
  const [deal, earlier, earlierStatuses, pantry, ratingRows, feedback] = await Promise.all([
    loadDeals({ DB: db }, householdId, request.weekOf),
    plansBetween(db, householdId, addDaysIso(request.weekOf, -21), request.weekOf),
    loadStatusesBetween(db, householdId, addDaysIso(request.weekOf, -21), request.weekOf),
    loadPantry(db, householdId),
    loadRatings(db, householdId, addDaysIso(today, -RATING_WINDOW_DAYS)),
    planFeedback(db, householdId, today),
  ]);
  const { household, matched, deals, neverBuy, priceSource, estimates } = deal;
  return {
    household,
    request,
    deals,
    matched,
    neverBuy,
    recentDinnerNames: recentDinnerNames(earlier, request.weekOf, 14, earlierStatuses),
    pantry,
    ratings: ratingSignals(ratingRows, household.people, today),
    feedback,
    today,
    estimates,
    priceSource,
  };
}
