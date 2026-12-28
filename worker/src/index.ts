import { Hono, type Context } from 'hono';
import {
  CheckBulkSchema,
  LIST_VERSION,
  CheckPutSchema,
  HouseholdSchema,
  INGREDIENT_BY_ID,
  MealStatusInputSchema,
  PantryCreateSchema,
  PantryFromPlanSchema,
  PantryPatchSchema,
  normalizeAllergies,
  nextGuestIds,
  PlanRequestSchema,
  type PlanRequest,
  RatingInputSchema,
  SwapRequestSchema,
  readStoredPlan,
  ReceiptCommitSchema,
  defaultExpiry,
  defaultHousehold,
  PLAN_WINDOW_MESSAGE,
  isPlannableWeek,
  fixedMealIdOf,
  fixedPlacementNeeds,
  isSundayIso,
  newId,
  planReceiptCommit,
  planWeekOf,
  ratingSignals,
  recentDinnerNames,
  addDaysIso,
  torontoDate,
  usageCapsFrom,
  usageMonth,
  type FlyerItem,
  type Household,
  type MealPlan,
  type PantryItem,
  type Rating,
  type UsageKind,
  SITE_BANNER_IDS,
  isSiteBanner,
  isRealIsoDate,
  sundayOnOrBefore,
  widgetPrepDate,
  widgetView,
  planStats,
  STATS_WEEKS,
  plannerOf,
  PlannerMethodSchema,
  type PlannerMethod,
  type SwapRequest,
} from '@provisions/shared';
import type { ZodError } from 'zod';
import flyerFixture from '../fixtures/flyer-sample.json';
import historyFixture from '../fixtures/history-sample.json';
import {
  commitReceiptRows,
  insertMissingChecks,
  deletePantryItem,
  flyerCountsForDate,
  insertFlyerItems,
  insertPantryItem,
  insertPriceHistory,
  clearWeekStatuses,
  deleteMealStatus,
  loadStatusesBetween,
  loadWeekStatuses,
  upsertMealStatus,
  latestIngestRun,
  loadChecks,
  loadHousehold,
  loadPantry,
  loadPantryItem,
  loadPlan,
  loadPlanData,
  mergePantryQty,
  RATING_WINDOW_DAYS,
  loadRatings,
  plansBetween,
  saveHouseholdDocument,
  savePlan,
  setCheck,
  undoPlan,
  updatePantryItem,
  upsertRating,
  type HistoryInsert,
} from './db';
import { anthropicClient, anthropicPrepClient } from './planner/claude';
import { enabledStores, notRunSummary, refreshWaitMinutes, runIngest, runScheduledIngest } from './ingest';
import { attachPrep } from './planner/prep';
import { runPlanner, weekFrame, type PlanProgress } from './planner/run';
import { estimatedPricesIssue, flyerPostal, loadDeals, planInputs } from './planner/inputs';
import { runSwap } from './planner/swap';
import { planLibraryWeek } from './library/week';
import { runLibrarySwap } from './library/swap';
import { recipesById, withLibraryPrep } from './library/prep';
import { loadRecipes } from './recipes';
import { rebuildList, type RelistContext } from './planner/relist';
import { MAX_RECEIPT_IMAGE_CHARS, parseReceiptImage } from './receipts';
import { authRoutes, type AuthEnv } from './auth';
import { requireSession, type SessionVars } from './authMiddleware';
import { householdRoutes } from './householdRoutes';
import { accessRoutes } from './accessRoutes';
import { recipeRoutes } from './recipeRoutes';
import { feedbackRoutes, planFeedback } from './feedbackRoutes';
import { tntSyncRoutes } from './tntSyncRoutes';
import { CANADA_ONLY_MESSAGE, isUsHousehold } from './canadaOnly';
import { capMessage, recordUsage } from './usage';
import { householdHasAdmin } from './access';
import { storeSyncReadings } from './storeSync';
import { SITE_BUDGET, SCHEDULED_SUBREQUEST_LIMIT, cachedLocations, runScheduledSite, runSitePrices, siteStatus, siteTargets, siteWaitMinutes } from './sitePrices';
import { rankStores, originPoint, type Candidate } from './locationSearch';

type Env = AuthEnv & {
  ASSETS: Fetcher;
  ANTHROPIC_API_KEY?: string;
  PLANNER_MODEL?: string;
  PREP_MODEL?: string;
  RECEIPT_MODEL?: string;
  EXTRACT_MODEL?: string;
  PLAN_CAP_MONTHLY?: string;
  RECEIPT_CAP_MONTHLY?: string;
  PREP_CAP_MONTHLY?: string;
  SWAP_CAP_MONTHLY?: string;
};

const API = '/provisions/api';
const DEFAULT_PLANNER_MODEL = 'claude-sonnet-5-5';
const DEFAULT_PREP_MODEL = 'claude-haiku-5-5';
export const app = new Hono<{ Bindings: Env; Variables: SessionVars }>();

// Sign-in is required for every API route except health and /auth/* (checked in the middleware).
app.use(`${API}/*`, requireSession);
app.route(`${API}/auth`, authRoutes);
app.route(API, householdRoutes);
app.route(API, accessRoutes);
app.route(API, feedbackRoutes);
app.route(API, tntSyncRoutes);
app.route(API, recipeRoutes);

function formatZod(error: ZodError): string {
  return error.issues
    .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
    .join('; ');
}

/** A 429 for a household that has used up a monthly cap, or null when it may go ahead. */
async function overCap(env: Env, householdId: string, kind: UsageKind): Promise<Response | null> {
  // An admin's household is never refused. Its calls are still counted in recordUsage.
  if (await householdHasAdmin(env.DB, env, householdId)) return null;
  const today = torontoDate();
  const message = await capMessage(env.DB, householdId, kind, usageCapsFrom(env), usageMonth(today));
  // The caps count Claude calls only: the recipe library plans, preps and swaps without them.
  return message ? new Response(`Claude credits: ${message}`, { status: 429 }) : null;
}

/** The planner a request uses: the method it names, else the household's setting. */
async function methodFor(env: Env, householdId: string, requested: PlannerMethod | undefined): Promise<PlannerMethod> {
  if (requested) return requested;
  return plannerOf(await loadHousehold(env.DB, householdId));
}

/** Why a week's plan cannot be changed, or null when it can: a Sunday this week or up to WEEKS_AHEAD weeks ahead. */
function planWeekError(weekOf: string, now: Date): string | null {
  if (!isSundayIso(weekOf)) return 'weekOf must be a Sunday (YYYY-MM-DD)';
  return isPlannableWeek(weekOf, now) ? null : PLAN_WINDOW_MESSAGE;
}

/** A progress or result event, written to the response as one JSON line. */
type Emit = (event: object) => void;
const noEmit: Emit = () => {};

/** The client asked for progress lines (`Accept: application/x-ndjson`). Otherwise the response is one JSON document. */
function wantsNdjson(c: Context): boolean {
  return (c.req.header('accept') ?? '').includes('application/x-ndjson');
}

/**
 * A streamed response of JSON lines. `work` emits progress as it goes and returns the final event, which is written
 * last. A failure is written as an error event with status 500, since the HTTP status is already sent.
 */
function ndjson(c: Context, work: (emit: Emit) => Promise<object>): Response {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const emit: Emit = (event) => {
    void writer.write(encoder.encode(`${JSON.stringify(event)}\n`)).catch(() => {});
  };
  const finished = work(emit)
    .then((last) => emit(last))
    .catch((e: unknown) => emit({ stage: 'error', status: 500, message: e instanceof Error ? e.message : 'Planner failed' }))
    .finally(() => {
      void writer.close().catch(() => {});
    });
  // Keeps the Worker alive until the stream has finished. Outside a Worker there is no execution context.
  try {
    c.executionCtx.waitUntil(finished);
  } catch {
    // Not running in a Worker (tests call the app directly).
  }
  return new Response(readable, {
    headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/**
 * Plans a week and saves it. Progress goes to `emit` as the planner works, and the saved plan is returned. Shared by
 * the JSON and the streamed responses of POST /plan.
 */
async function planWeek(env: Env, apiKey: string, householdId: string, request: PlanRequest, emit: Emit): Promise<MealPlan> {
  const today = torontoDate();
  // The week's deals, prices, pantry, ratings and recent dinners, loaded together (see planInputs).
  const { priceSource, ...inputs } = await planInputs(env.DB, householdId, request, today);
  // One Claude call makes the meals and, when a prep day is set, the prep list.
  const plan = await runPlanner({
    ...inputs,
    client: anthropicClient(apiKey, env.PLANNER_MODEL ?? DEFAULT_PLANNER_MODEL),
    prepClient: anthropicPrepClient(apiKey, env.PREP_MODEL ?? DEFAULT_PREP_MODEL),
    onProgress: (p: PlanProgress) => emit(p),
  });
  plan.priceSource = priceSource;
  // Next week's flyers are often not out yet; the plan says its prices are estimates.
  const pricesNote = estimatedPricesIssue(priceSource, request.weekOf);
  if (pricesNote) plan.issues.push(pricesNote);
  // A new plan that replaces one keeps the old one, so the change can be undone.
  emit({ stage: 'saving' });
  await savePlan(env.DB, householdId, plan, await loadPlanData(env.DB, householdId, request.weekOf));
  // The meals are new, so what was marked on the old ones (skipped, made instead, guests) no longer applies.
  await clearWeekStatuses(env.DB, householdId, request.weekOf);
  await recordUsage(env.DB, householdId, 'plan', usageMonth(today));
  return plan;
}

/**
 * Plans a week from the recipe library and saves it, the same way planWeek saves a Claude plan. No model is called and
 * no usage is counted. Progress goes to `emit` as the planner works.
 */
async function planWeekFromLibrary(env: Env, householdId: string, request: PlanRequest, emit: Emit): Promise<MealPlan> {
  const today = torontoDate();
  const { priceSource, ...inputs } = await planInputs(env.DB, householdId, request, today);
  const recipes = await loadRecipes(env.DB);
  emit({ stage: 'writing', attempt: 1 });
  const plan = planLibraryWeek(weekFrame(inputs), recipes);
  plan.priceSource = priceSource;
  const pricesNote = estimatedPricesIssue(priceSource, request.weekOf);
  if (pricesNote) plan.issues.push(pricesNote);
  emit({ stage: 'saving' });
  await savePlan(env.DB, householdId, plan, await loadPlanData(env.DB, householdId, request.weekOf));
  await clearWeekStatuses(env.DB, householdId, request.weekOf);
  return plan;
}

/** What a saved week is priced and checked against now: the loads a swap makes, for the week's Sunday. */
async function relistContext(env: Env, householdId: string, weekOf: string): Promise<RelistContext> {
  const today = torontoDate();
  const [deal, earlier, earlierStatuses, pantry, ratingRows, feedback] = await Promise.all([
    loadDeals(env, householdId, weekOf),
    plansBetween(env.DB, householdId, addDaysIso(weekOf, -21), weekOf),
    loadStatusesBetween(env.DB, householdId, addDaysIso(weekOf, -21), weekOf),
    loadPantry(env.DB, householdId),
    loadRatings(env.DB, householdId, addDaysIso(today, -RATING_WINDOW_DAYS)),
    planFeedback(env.DB, householdId, today),
  ]);
  return {
    household: deal.household,
    deals: deal.deals,
    matched: deal.matched,
    estimates: deal.estimates,
    neverBuy: deal.neverBuy,
    recentDinnerNames: recentDinnerNames(earlier, weekOf, 14, earlierStatuses),
    pantry,
    ratings: ratingSignals(ratingRows, deal.household.people, today),
    feedback,
    today,
  };
}

/** Rebuilds a saved plan's list from its meals and saves it. The undo snapshot (previous) is left as it is. */
async function relistSaved(env: Env, householdId: string, plan: MealPlan): Promise<MealPlan> {
  const rebuilt = rebuildList(plan, await relistContext(env, householdId, plan.weekOf));
  await savePlan(env.DB, householdId, rebuilt);
  return rebuilt;
}

/**
 * A saved plan whose list predates LIST_VERSION, for the current week or a later one, is rebuilt when it is read. Past
 * weeks keep the list they were made with. A failed rebuild returns the stored plan, unchanged.
 */
async function healStoredList(env: Env, householdId: string, plan: MealPlan, now: Date): Promise<MealPlan> {
  if ((plan.listVersion ?? 1) >= LIST_VERSION || plan.weekOf < planWeekOf(now)) return plan;
  try {
    return await relistSaved(env, householdId, plan);
  } catch (e) {
    // The error's name only: its message can carry the household's own item names.
    console.error('List rebuild failed', e instanceof Error ? e.name : 'unknown error');
    return plan;
  }
}

type AppContext = Context<{ Bindings: Env; Variables: SessionVars }>;

/** The method a prep or swap body names, when it names a valid one. A body that is empty or not JSON names none. */
async function optionalMethod(req: Request): Promise<PlannerMethod | undefined> {
  const body: unknown = await req.json().catch(() => null);
  const raw = body && typeof body === 'object' ? (body as { method?: unknown }).method : undefined;
  const parsed = PlannerMethodSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

/** Regenerates a saved week's prep from its recipes. No model is called and no usage is counted. */
async function libraryPrepRoute(c: AppContext, weekOf: string, householdId: string): Promise<Response> {
  try {
    const plan = await loadPlan(c.env.DB, householdId, weekOf);
    if (!plan) return c.text('No plan for this week', 404);
    const household = await loadHousehold(c.env.DB, householdId);
    if (!household.prepDay) return c.text('Set a prep day in Household first', 400);
    // A week planned with Claude has no library recipes to build prep from.
    if (plan.meals.length > 0 && !plan.meals.some((m) => m.recipeId)) {
      return c.text('This week has no recipe library meals, so there is no library prep for it. Plan the week again to get it.', 400);
    }
    const recipes = await loadRecipes(c.env.DB);
    const updated = withLibraryPrep(plan, household.prepDay, household.storage, recipesById(recipes));
    await savePlan(c.env.DB, householdId, updated);
    return c.json(updated);
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Prep failed', 500);
  }
}

/**
 * Swaps the chosen meals of a saved week with the recipe library. No model and no usage cap. The selection, the guests and
 * the saving are the Claude swap's. A note is not read here.
 */
async function librarySwapRoute(c: AppContext, weekOf: string, householdId: string, body: SwapRequest): Promise<Response> {
  let stored: string;
  let saved: MealPlan;
  try {
    const found = await loadPlanData(c.env.DB, householdId, weekOf);
    if (found === null) return c.text('No plan for this week', 404);
    stored = found;
    saved = readStoredPlan(JSON.parse(stored) as MealPlan) as MealPlan;
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Swap failed', 500);
  }
  const known = new Set([...saved.meals.map((m) => m.id), ...saved.fixedMeals.map((f) => f.id)]);
  const unknown = body.mealIds.find((id) => !known.has(id));
  if (unknown !== undefined) return c.text(`Unknown meal: ${unknown}`, 400);
  const guests = body.guests
    ? { ids: nextGuestIds(saved, body.guests.count), allergies: normalizeAllergies(body.guests.allergies) }
    : undefined;

  const swapWeek = async (emit: Emit) => {
    const { priceSource: _priceSource, ...inputs } = await planInputs(c.env.DB, householdId, saved.request, torontoDate());
    const recipes = await loadRecipes(c.env.DB);
    emit({ stage: 'writing', attempt: 1 });
    const result = runLibrarySwap({ ...inputs, plan: saved, mealIds: body.mealIds, guests, recipes });
    emit({ stage: 'saving' });
    await savePlan(c.env.DB, householdId, result.plan, stored);
    // Swapped meals are new: their marks go, as they do for a Claude swap.
    await clearWeekStatuses(c.env.DB, householdId, weekOf, result.swapped);
    return result;
  };

  if (wantsNdjson(c)) {
    return ndjson(c, async (emit) => {
      const result = await swapWeek(emit);
      return { stage: 'done', plan: result.plan, swapped: result.swapped, added: result.added };
    });
  }
  try {
    const result = await swapWeek(noEmit);
    return c.json({ ...result.plan, swapped: result.swapped, added: result.added });
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Swap failed', 500);
  }
}

app.get(`${API}/health`, (c) => c.json({ ok: true }));

app.get(`${API}/household`, async (c) => {
  let household: Household;
  try {
    household = await loadHousehold(c.env.DB, c.get('householdId'));
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Stored household is invalid', 500);
  }
  return c.json(household);
});

app.put(`${API}/household`, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }

  const parsed = HouseholdSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);

  const saved = await saveHouseholdDocument(c.env.DB, c.get('householdId'), parsed.data, new Date().toISOString());
  if (!saved) return c.text('Household not found', 404);
  return c.json(parsed.data);
});

// Dev only: load the flyer and price-history fixtures. Needs DEV=1 (see .dev.vars.example).
app.post(`${API}/dev/load-fixtures`, async (c) => {
  if (c.env.DEV !== '1') return c.json({ error: 'Not found' }, 404);

  const household = await loadHousehold(c.env.DB, c.get('householdId'));
  const flyerCount = await insertFlyerItems(c.env.DB, flyerPostal(household) ?? '', flyerFixture as FlyerItem[]);
  const historyCount = await insertPriceHistory(c.env.DB, historyFixture as HistoryInsert[]);
  return c.json({ flyerItems: flyerCount, priceHistory: historyCount });
});

// Ranked deals for a shopping date: flyer items matched, scored against history and household rules.
app.get(`${API}/deals`, async (c) => {
  const date = c.req.query('date');
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return c.text('date must be YYYY-MM-DD', 400);

  const { matched, unmatched, deals } = await loadDeals(c.env, c.get('householdId'), date);
  return c.json({ matched: matched.length, unmatched, deals });
});

// Plans the week with the household's planner, or the one this request names. The recipe library needs no key and is not
// capped; Claude needs ANTHROPIC_API_KEY and counts toward the plan cap.
app.post(`${API}/plan`, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = PlanRequestSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);
  // The method is not part of the saved request: the plan records the week, not which planner made it.
  const { method: requested, ...request } = parsed.data;
  if (!isPlannableWeek(request.weekOf, new Date())) return c.text(PLAN_WINDOW_MESSAGE, 400);

  const householdId = c.get('householdId');
  const method = await methodFor(c.env, householdId, requested);
  if (method === 'library') {
    if (wantsNdjson(c)) {
      return ndjson(c, async (emit) => ({ stage: 'done', plan: await planWeekFromLibrary(c.env, householdId, request, emit) }));
    }
    try {
      return c.json(await planWeekFromLibrary(c.env, householdId, request, noEmit));
    } catch (e) {
      return c.text(e instanceof Error ? e.message : 'Planner failed', 500);
    }
  }

  const apiKey = c.env.ANTHROPIC_API_KEY;
  if (!apiKey) return c.text('Planner not configured: add the ANTHROPIC_API_KEY secret.', 503);
  const capped = await overCap(c.env, householdId, 'plan');
  if (capped) return capped;

  if (wantsNdjson(c)) {
    return ndjson(c, async (emit) => ({ stage: 'done', plan: await planWeek(c.env, apiKey, householdId, request, emit) }));
  }
  try {
    return c.json(await planWeek(c.env, apiKey, householdId, request, noEmit));
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Planner failed', 500);
  }
});

// Regenerates only the batch prep for a saved plan, for the household's current prep day (one Haiku call).
app.post(`${API}/plan/:weekOf/prep`, async (c) => {
  const weekOf = c.req.param('weekOf');
  if (!isSundayIso(weekOf)) return c.text('weekOf must be a Sunday (YYYY-MM-DD)', 400);
  const householdId = c.get('householdId');
  const requested = await optionalMethod(c.req.raw);
  const method = await methodFor(c.env, householdId, requested);
  if (method === 'library') return libraryPrepRoute(c, weekOf, householdId);

  const apiKey = c.env.ANTHROPIC_API_KEY;
  if (!apiKey) return c.text('Planner not configured: add the ANTHROPIC_API_KEY secret.', 503);
  const capped = await overCap(c.env, householdId, 'prep');
  if (capped) return capped;

  try {
    const plan = await loadPlan(c.env.DB, householdId, weekOf);
    if (!plan) return c.text('No plan for this week', 404);
    const household = await loadHousehold(c.env.DB, householdId);
    if (!household.prepDay) return c.text('Set a prep day in Household first', 400);

    const updated = await attachPrep(
      plan,
      household.prepDay,
      anthropicPrepClient(apiKey, c.env.PREP_MODEL ?? DEFAULT_PREP_MODEL),
      household.storage,
    );
    await savePlan(c.env.DB, householdId, updated);
    await recordUsage(c.env.DB, householdId, 'prep', usageMonth(torontoDate()));
    return c.json(updated);
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Prep failed', 500);
  }
});

// Swaps the chosen meals of a saved week, and the meals linked to them by leftovers. The rest of the week is kept
// as it is. Counted as a swap; the plan it replaces is kept for undo.
app.post(`${API}/plan/:weekOf/swap`, async (c) => {
  const weekOf = c.req.param('weekOf');

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = SwapRequestSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);
  const weekError = planWeekError(weekOf, new Date());
  if (weekError) return c.text(weekError, 400);

  const householdId = c.get('householdId');
  const method = await methodFor(c.env, householdId, parsed.data.method);
  if (method === 'library') return librarySwapRoute(c, weekOf, householdId, parsed.data);

  const apiKey = c.env.ANTHROPIC_API_KEY;
  if (!apiKey) return c.text('Planner not configured: add the ANTHROPIC_API_KEY secret.', 503);
  const capped = await overCap(c.env, householdId, 'swap');
  if (capped) return capped;

  let stored: string;
  let saved: MealPlan;
  try {
    const found = await loadPlanData(c.env.DB, householdId, weekOf);
    if (found === null) return c.text('No plan for this week', 404);
    stored = found;
    saved = readStoredPlan(JSON.parse(stored) as MealPlan) as MealPlan;
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Swap failed', 500);
  }
  // A chosen id is a planned meal or a fixed placement of the week (its id is "<fixed meal>@<day>-<slot>").
  const known = new Set([...saved.meals.map((m) => m.id), ...saved.fixedMeals.map((f) => f.id)]);
  const unknown = parsed.data.mealIds.find((id) => !known.has(id));
  if (unknown !== undefined) return c.text(`Unknown meal: ${unknown}`, 400);

  // Guests joining the swapped slots get the next free guest ids. Their allergies come with them.
  const guests = parsed.data.guests
    ? { ids: nextGuestIds(saved, parsed.data.guests.count), allergies: normalizeAllergies(parsed.data.guests.allergies) }
    : undefined;

  const swapWeek = async (emit: Emit) => {
    const today = torontoDate();
    const [household, deal, earlier, earlierStatuses, pantry, ratingRows, feedback] = await Promise.all([
      loadHousehold(c.env.DB, householdId),
      loadDeals(c.env, householdId, weekOf),
      plansBetween(c.env.DB, householdId, addDaysIso(weekOf, -21), weekOf),
      loadStatusesBetween(c.env.DB, householdId, addDaysIso(weekOf, -21), weekOf),
      loadPantry(c.env.DB, householdId),
      loadRatings(c.env.DB, householdId, addDaysIso(today, -RATING_WINDOW_DAYS)),
      planFeedback(c.env.DB, householdId, today),
    ]);
    const { matched, deals, neverBuy, estimates } = deal;
    const result = await runSwap({
      household,
      plan: saved,
      mealIds: parsed.data.mealIds,
      note: parsed.data.note,
      guests,
      deals,
      matched,
      neverBuy,
      estimates,
      recentDinnerNames: recentDinnerNames(earlier, weekOf, 14, earlierStatuses),
      pantry,
      ratings: ratingSignals(ratingRows, household.people, today),
      feedback,
      today,
      client: anthropicClient(apiKey, c.env.PLANNER_MODEL ?? DEFAULT_PLANNER_MODEL),
      onProgress: (p: PlanProgress) => emit(p),
    });
    emit({ stage: 'saving' });
    await savePlan(c.env.DB, householdId, result.plan, stored);
    // Swapped meals are new: their marks go. Their ids may be reused by the new meals, so they must not carry over.
    // A swapped fixed placement's mark goes with it: its cell is a normal cell from now on.
    await clearWeekStatuses(c.env.DB, householdId, weekOf, result.swapped);
    await recordUsage(c.env.DB, householdId, 'swap', usageMonth(today));
    return result;
  };

  if (wantsNdjson(c)) {
    return ndjson(c, async (emit) => {
      const result = await swapWeek(emit);
      return { stage: 'done', plan: result.plan, swapped: result.swapped, added: result.added };
    });
  }
  try {
    const result = await swapWeek(noEmit);
    return c.json({ ...result.plan, swapped: result.swapped, added: result.added });
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Swap failed', 500);
  }
});

// Undoes the last change to a week's plan (a swap or a new plan): the plan and the one it replaced trade places.
app.post(`${API}/plan/:weekOf/undo`, async (c) => {
  const weekOf = c.req.param('weekOf');
  const weekError = planWeekError(weekOf, new Date());
  if (weekError) return c.text(weekError, 400);
  const householdId = c.get('householdId');
  if (!(await undoPlan(c.env.DB, householdId, weekOf))) return c.text('Nothing to undo for this week', 404);
  const plan = await loadPlan(c.env.DB, householdId, weekOf);
  return plan ? c.json(plan) : c.text('No plan for this week', 404);
});

// Rebuilds a saved week's shopping list from its meals now, with the current prices. No Claude call, no usage cap.
// Only the current week and later: a past week keeps the prices it was made with.
app.post(`${API}/plan/:weekOf/relist`, async (c) => {
  const weekOf = c.req.param('weekOf');
  if (!isSundayIso(weekOf)) return c.text('weekOf must be a Sunday (YYYY-MM-DD)', 400);
  if (weekOf < planWeekOf(new Date())) return c.text('Past weeks keep their list', 400);
  const householdId = c.get('householdId');
  try {
    const plan = await loadPlan(c.env.DB, householdId, weekOf);
    if (!plan) return c.text('No plan for this week', 404);
    return c.json(await relistSaved(c.env, householdId, plan));
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Recalculating the list failed', 500);
  }
});

// ---- Flyer import (milestone 4) ----

// Searches Flipp for the household's postal code now. Takes up to a minute or so. Limited to once per 10
// minutes per postal code, since the flyers for a postal code do not change that often.
app.post(`${API}/flyers/refresh`, async (c) => {
  const household = await loadHousehold(c.env.DB, c.get('householdId'));
  const postal = flyerPostal(household);
  if (!postal) return c.json(notRunSummary('Add a postal code in Household first.'));
  const stores = enabledStores(household);
  if (stores.length === 0) return c.json(notRunSummary('Turn on at least one store in Household first.'));

  const wait = await refreshWaitMinutes(c.env.DB, postal, new Date());
  if (wait > 0) {
    return c.text(
      `Flyers for this postal code were refreshed a few minutes ago. Try again in ${wait} minute${wait === 1 ? '' : 's'}.`,
      429,
    );
  }
  try {
    return c.json(await runIngest(c.env, postal, stores));
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Flyer refresh failed', 500);
  }
});

// The latest run and the prices valid today, for the household's postal code. ?debug=1 adds the run's sample and flyers.
app.get(`${API}/flyers/status`, async (c) => {
  const household = await loadHousehold(c.env.DB, c.get('householdId'));
  const postal = flyerPostal(household);
  if (!postal) return c.json({ lastRun: null, currentItems: [] });
  const lastRun = await latestIngestRun(c.env.DB, postal, { debug: c.req.query('debug') === '1' });
  const currentItems = await flyerCountsForDate(c.env.DB, postal, torontoDate());
  return c.json({ lastRun, currentItems });
});

// ---- Regular prices from the Loblaw-family sites (migration 0012) ----

const SITE_AUTH_MESSAGE = "Loblaw's site needs a PC id sign-in for store search, so store locations aren't available yet.";

// The store locations of a Loblaw-family banner (Canadian households only: a US household gets a 400): the ones that match the search text, or the nearest to a postal code.
// q is a street, city, name or postal code; near is the household's postal code (used for an empty search, and for
// distances on a text search). Cached for a week. When the site lists no locations for the banner (or refuses the
// listing), the answer is 200 with unsupported set, and the picker offers a store number instead. T&T is not a banner here.
app.get(`${API}/site-stores/:banner/locations`, async (c) => {
  const banner = c.req.param('banner');
  if (!isSiteBanner(banner)) return c.text('Unknown store chain', 400);
  if (isUsHousehold(await loadHousehold(c.env.DB, c.get('householdId')))) return c.text(CANADA_ONLY_MESSAGE, 400);
  const q = (c.req.query('q') ?? '').slice(0, 60);
  const near = (c.req.query('near') ?? '').slice(0, 12);
  if (q.trim() === '' && near.trim() === '') return c.json({ locations: [] });
  const now = new Date();
  const got = await cachedLocations(c.env.DB, banner, fetch, now);
  if (!got.ok) {
    if (got.error.kind === 'auth') return c.text(SITE_AUTH_MESSAGE, 409);
    return c.json({ locations: [], unsupported: true, status: got.error.status ?? null });
  }
  const origin = await originPoint(c.env.DB, fetch, now, q, near);
  const hits = rankStores(
    got.value.map((loc) => ({ banner, loc })),
    q,
    origin,
  );
  return c.json({
    locations: hits.map(({ storeId, label, postalCode, distanceKm }) => ({
      storeId,
      label,
      postalCode,
      ...(distanceKm !== undefined ? { distanceKm } : {}),
    })),
    ...(origin?.approx ? { approx: true } : {}),
  });
});

// The locations of every banner the app searches, for one search. A text search lists the matches by name, street,
// city or postal code; a postal code or an empty search lists the nearest to that postal code (or, when empty, to the
// household's). Banners whose list cannot be read are named in unavailable. T&T is not searched (its site blocks lookups).
app.get(`${API}/site-stores/search`, async (c) => {
  if (isUsHousehold(await loadHousehold(c.env.DB, c.get('householdId')))) return c.text(CANADA_ONLY_MESSAGE, 400);
  const q = (c.req.query('q') ?? '').slice(0, 60);
  const near = (c.req.query('near') ?? '').slice(0, 12);
  if (q.trim() === '' && near.trim() === '') return c.json({ locations: [], unavailable: [] });
  const now = new Date();
  const origin = await originPoint(c.env.DB, fetch, now, q, near);
  if (q.trim() === '' && origin === null) return c.json({ locations: [], unavailable: [] });
  const candidates: Candidate[] = [];
  const unavailable: string[] = [];
  for (const banner of SITE_BANNER_IDS) {
    const got = await cachedLocations(c.env.DB, banner, fetch, now);
    if (!got.ok) {
      unavailable.push(banner);
      continue;
    }
    for (const loc of got.value) candidates.push({ banner, loc });
  }
  return c.json({
    locations: rankStores(candidates, q, origin),
    unavailable,
    ...(origin?.approx ? { approx: true } : {}),
  });
});

// Reads the regular prices of the household's stores now. Limited to once per 10 minutes per household.
app.post(`${API}/site-prices/refresh`, async (c) => {
  const householdId = c.get('householdId');
  const household = await loadHousehold(c.env.DB, householdId);
  if (isUsHousehold(household)) return c.text(CANADA_ONLY_MESSAGE, 400);
  if (siteTargets(household).length === 0) {
    return c.json({ ok: false, lookups: 0, matched: 0, errors: ['Pick a store location for regular prices first.'], authNeeded: false });
  }
  const wait = await siteWaitMinutes(c.env.DB, householdId, new Date());
  if (wait > 0) {
    return c.text(`Regular prices were refreshed a few minutes ago. Try again in ${wait} minute${wait === 1 ? '' : 's'}.`, 429);
  }
  try {
    return c.json(await runSitePrices(c.env, householdId, fetch, SITE_BUDGET, new Date()));
  } catch (e) {
    return c.text(e instanceof Error ? e.message : 'Regular price refresh failed', 500);
  }
});

// The latest run and the prices read in the last two weeks. ?debug=1 adds the run's sample of raw results.
app.get(`${API}/site-prices/status`, async (c) => {
  const householdId = c.get('householdId');
  const household = await loadHousehold(c.env.DB, householdId);
  return c.json(await siteStatus(c.env.DB, householdId, household, new Date(), c.req.query('debug') === '1'));
});

// When each price source last read each store (its flyers, regular prices and T&T prices). The app works out the state.
app.get(`${API}/stores/sync`, async (c) => {
  const householdId = c.get('householdId');
  const household = await loadHousehold(c.env.DB, householdId);
  return c.json({ stores: await storeSyncReadings(c.env.DB, householdId, household, new Date()) });
});

// ---- Pantry (milestone 3A) ----

app.get(`${API}/pantry`, async (c) => {
  return c.json(await loadPantry(c.env.DB, c.get('householdId')));
});

// The unit comes from the catalogue. Expiry defaults from the ingredient's shelf life.
app.post(`${API}/pantry`, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = PantryCreateSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);

  const { ingredientId, qty } = parsed.data;
  const catalog = INGREDIENT_BY_ID[ingredientId];
  if (!catalog) return c.text(`Unknown ingredient: ${ingredientId}`, 400);

  const householdId = c.get('householdId');
  if (parsed.data.merge) {
    const merged = await mergePantryQty(c.env.DB, householdId, { ingredientId, unit: catalog.baseUnit, today: torontoDate(), qty });
    if (merged) return c.json({ ...merged, merged: true }, 200);
  }

  const addedOn = parsed.data.addedOn ?? torontoDate();
  const item: PantryItem = {
    id: newId(),
    ingredientId,
    qty,
    unit: catalog.baseUnit,
    addedOn,
    expiresOn: parsed.data.expiresOn ?? defaultExpiry(ingredientId, addedOn),
    source: 'manual',
  };
  await insertPantryItem(c.env.DB, householdId, item);
  return c.json(item, 201);
});

app.patch(`${API}/pantry/:id`, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = PantryPatchSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);

  const householdId = c.get('householdId');
  const current = await loadPantryItem(c.env.DB, householdId, c.req.param('id'));
  if (!current) return c.text('No pantry item with that id', 404);

  const item: PantryItem = {
    ...current,
    qty: parsed.data.qty ?? current.qty,
    expiresOn: parsed.data.expiresOn ?? current.expiresOn,
  };
  await updatePantryItem(c.env.DB, householdId, item);
  return c.json(item);
});

app.delete(`${API}/pantry/:id`, async (c) => {
  const removed = await deletePantryItem(c.env.DB, c.get('householdId'), c.req.param('id'));
  if (!removed) return c.text('No pantry item with that id', 404);
  return c.json({ ok: true });
});

// ---- Meal ratings (milestone 3A) ----

app.get(`${API}/ratings`, async (c) => {
  return c.json(await loadRatings(c.env.DB, c.get('householdId')));
});

// Upserts by meal name and person. The date is today on the Toronto calendar.
app.post(`${API}/ratings`, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = RatingInputSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);

  const householdId = c.get('householdId');
  const household = await loadHousehold(c.env.DB, householdId);
  if (!household.people.some((p) => p.id === parsed.data.personId)) {
    return c.text(`Unknown person: ${parsed.data.personId}`, 400);
  }

  const rating: Rating = { id: newId(), date: torontoDate(), ...parsed.data };
  await upsertRating(c.env.DB, householdId, rating);
  return c.json(rating, 201);
});

// The saved plan, and the statuses marked on its meals ("Didn't go to plan?"), by meal id.
app.get(`${API}/plan/:weekOf`, async (c) => {
  const weekOf = c.req.param('weekOf');
  if (!isSundayIso(weekOf)) return c.text('weekOf must be a Sunday (YYYY-MM-DD)', 400);
  const householdId = c.get('householdId');
  const stored = await loadPlan(c.env.DB, householdId, weekOf);
  if (!stored) return c.text('No plan for this week', 404);
  const plan = await healStoredList(c.env, householdId, stored, new Date());
  return c.json({ ...plan, statuses: await loadWeekStatuses(c.env.DB, householdId, weekOf) });
});

// The home-screen widget's day: today's meals, the list's ticks, the prep for the prep day and the week's budget.
// Read only, and no Claude call. The list is rebuilt the way GET /plan/:weekOf rebuilds it. `date` is the phone's
// local date; it defaults to today in Toronto.
app.get(`${API}/widget`, async (c) => {
  const noStore = { 'Cache-Control': 'no-store' };
  const date = c.req.query('date') || torontoDate();
  if (!isRealIsoDate(date)) return c.json({ error: 'date must be a real YYYY-MM-DD date' }, 400, noStore);

  const householdId = c.get('householdId');
  const weekOf = sundayOnOrBefore(date);
  const household = await loadHousehold(c.env.DB, householdId);
  const stored = await loadPlan(c.env.DB, householdId, weekOf);
  const plan = stored ? await healStoredList(c.env, householdId, stored, new Date()) : null;
  // The prep day can fall in the next week, whose plan holds its minutes.
  const prepWhen = widgetPrepDate(date, household.prepDay);
  const prepWeek = prepWhen ? sundayOnOrBefore(prepWhen.date) : weekOf;
  const prepPlan = prepWeek === weekOf ? plan : await loadPlan(c.env.DB, householdId, prepWeek);

  const view = widgetView({
    date,
    household,
    plan,
    checks: plan ? await loadChecks(c.env.DB, householdId, weekOf) : { list: {}, prep: {}, updatedAt: null },
    statuses: plan ? await loadWeekStatuses(c.env.DB, householdId, weekOf) : {},
    prepPlan,
  });
  return c.json(view, 200, noStore);
});

// The Week screen's stats strip: meals cooked and cuisines this month, and spending over the last planned weeks. Read
// only, and no Claude call. Plans are read from the household's own rows.
app.get(`${API}/stats`, async (c) => {
  const now = new Date();
  const today = torontoDate(now);
  const current = planWeekOf(now);
  const monthStart = `${today.slice(0, 8)}01`;
  // The month may start in the week before this one; the spending average looks back STATS_WEEKS weeks.
  const from = addDaysIso(monthStart, -6) < addDaysIso(current, -7 * STATS_WEEKS) ? addDaysIso(monthStart, -6) : addDaysIso(current, -7 * STATS_WEEKS);
  const before = addDaysIso(current, 7);
  const householdId = c.get('householdId');
  const [plans, statuses] = await Promise.all([
    plansBetween(c.env.DB, householdId, from, before),
    loadStatusesBetween(c.env.DB, householdId, from, before),
  ]);
  return c.json(planStats(plans, statuses, today, current, now), 200, { 'Cache-Control': 'no-store' });
});

// Marks a planned meal as skipped, or as made something else, or notes guests joining it. Replaces the meal's row.
// Any week with a saved plan, past weeks too: the record is what happened.
app.put(`${API}/plan/:weekOf/meals/:mealId/status`, async (c) => {
  const weekOf = c.req.param('weekOf');
  if (!isSundayIso(weekOf)) return c.text('weekOf must be a Sunday (YYYY-MM-DD)', 400);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = MealStatusInputSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);

  const householdId = c.get('householdId');
  const mealId = c.req.param('mealId');
  const plan = await loadPlan(c.env.DB, householdId, weekOf);
  if (!plan) return c.text('No plan for this week', 404);
  // A planned meal, or a fixed placement of the week (fixed meals are marked by their placement id).
  if (!plan.meals.some((m) => m.id === mealId) && !plan.fixedMeals.some((f) => f.id === mealId)) {
    return c.text('No such meal in this week', 404);
  }

  const status = parsed.data;
  await upsertMealStatus(c.env.DB, householdId, weekOf, mealId, status, new Date().toISOString());
  return c.json(status);
});

// Clears a meal's mark: it went to plan after all.
app.delete(`${API}/plan/:weekOf/meals/:mealId/status`, async (c) => {
  const weekOf = c.req.param('weekOf');
  if (!isSundayIso(weekOf)) return c.text('weekOf must be a Sunday (YYYY-MM-DD)', 400);
  const householdId = c.get('householdId');
  const plan = await loadPlan(c.env.DB, householdId, weekOf);
  if (!plan) return c.text('No plan for this week', 404);
  await deleteMealStatus(c.env.DB, householdId, weekOf, c.req.param('mealId'));
  return c.json({ ok: true });
});

// Puts the unused amounts of a planned meal's ingredients into the pantry, from the catalogue's shelf life.
// Each item must be an ingredient of that meal. Added as plan leftovers.
app.post(`${API}/plan/:weekOf/meals/:mealId/to-pantry`, async (c) => {
  const weekOf = c.req.param('weekOf');
  if (!isSundayIso(weekOf)) return c.text('weekOf must be a Sunday (YYYY-MM-DD)', 400);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = PantryFromPlanSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);

  const householdId = c.get('householdId');
  const plan = await loadPlan(c.env.DB, householdId, weekOf);
  if (!plan) return c.text('No plan for this week', 404);
  const mealId = c.req.param('mealId');
  // A planned meal's ingredients, or a fixed placement's: the catalogue ingredients of its fixed meal, for its eaters.
  const planned = plan.meals.find((m) => m.id === mealId);
  const placement = planned ? undefined : plan.fixedMeals.find((f) => f.id === mealId);
  if (!planned && !placement) return c.text('No such meal in this week', 404);
  const ingredientsOf = async (): Promise<{ ingredientId: string }[]> => {
    if (planned) return planned.ingredients;
    const household = await loadHousehold(c.env.DB, householdId);
    const fixedMeal = household.fixedMeals.find((m) => m.id === fixedMealIdOf(mealId));
    return fixedMeal && placement ? fixedPlacementNeeds(fixedMeal, placement.eaters.length) : [];
  };
  const ingredients = await ingredientsOf();

  const today = torontoDate();
  const pending: PantryItem[] = [];
  for (const { ingredientId, qty } of parsed.data.items) {
    const catalog = INGREDIENT_BY_ID[ingredientId];
    if (!catalog) return c.text(`Unknown ingredient: ${ingredientId}`, 400);
    if (!ingredients.some((i) => i.ingredientId === ingredientId)) {
      return c.text(`${catalog.name} is not an ingredient of that meal`, 400);
    }
    pending.push({
      id: newId(),
      ingredientId,
      qty,
      unit: catalog.baseUnit,
      addedOn: today,
      expiresOn: defaultExpiry(ingredientId, today),
      source: 'plan-leftover',
    });
  }
  // With merge, an amount adds to the household's in-date item of that ingredient; the response lists the item as it now stands.
  const added: PantryItem[] = [];
  for (const item of pending) {
    const merged = parsed.data.merge
      ? await mergePantryQty(c.env.DB, householdId, { ingredientId: item.ingredientId, unit: item.unit, today, qty: item.qty })
      : null;
    if (merged) {
      added.push(merged);
    } else {
      await insertPantryItem(c.env.DB, householdId, item);
      added.push(item);
    }
  }
  return c.json({ added }, 201);
});

// ---- Shopping and prep ticks, shared across the household ----

// Every tick saved for the week.
app.get(`${API}/checks/:weekOf`, async (c) => {
  const weekOf = c.req.param('weekOf');
  if (!isSundayIso(weekOf)) return c.text('weekOf must be a Sunday (YYYY-MM-DD)', 400);
  return c.json(await loadChecks(c.env.DB, c.get('householdId'), weekOf));
});

// Sets one tick. Last write wins; the row records the signed-in address and the time.
app.put(`${API}/checks/:weekOf`, async (c) => {
  const weekOf = c.req.param('weekOf');
  if (!isSundayIso(weekOf)) return c.text('weekOf must be a Sunday (YYYY-MM-DD)', 400);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = CheckPutSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);

  const updatedAt = new Date().toISOString();
  await setCheck(
    c.env.DB,
    c.get('householdId'),
    weekOf,
    parsed.data.kind,
    parsed.data.itemId,
    parsed.data.checked,
    c.get('email'),
    updatedAt,
  );
  return c.json({ updatedAt });
});

// One-time move of ticks saved in a browser before they synced. Never overwrites a saved tick.
app.post(`${API}/checks/:weekOf/bulk`, async (c) => {
  const weekOf = c.req.param('weekOf');
  if (!isSundayIso(weekOf)) return c.text('weekOf must be a Sunday (YYYY-MM-DD)', 400);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = CheckBulkSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);

  const received = await insertMissingChecks(
    c.env.DB,
    c.get('householdId'),
    weekOf,
    parsed.data,
    c.get('email'),
    new Date().toISOString(),
  );
  return c.json({ received });
});

// ---- Receipts (milestone 3B) ----

// Reads a receipt photo (base64 JPEG) into structured lines. Nothing is saved until commit.
app.post(`${API}/receipts/parse`, async (c) => {
  if (!c.env.ANTHROPIC_API_KEY) {
    return c.text('Receipt reader not configured: add the ANTHROPIC_API_KEY secret.', 503);
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const image = (body as { image?: unknown } | null)?.image;
  if (typeof image !== 'string' || image.length === 0 || image.length > MAX_RECEIPT_IMAGE_CHARS) {
    return c.text('Missing or oversized image', 400);
  }

  const householdId = c.get('householdId');
  const capped = await overCap(c.env, householdId, 'receipt');
  if (capped) return capped;

  const result = await parseReceiptImage(image, c.env);
  if (!result.ok) return c.text(result.message, result.status);
  await recordUsage(c.env.DB, householdId, 'receipt', usageMonth(torontoDate()));
  return c.json(result.receipt);
});

// Saves a confirmed receipt: prices for each line, confirmed matches, and pantry items.
app.post(`${API}/receipts/commit`, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = ReceiptCommitSchema.safeParse(body);
  if (!parsed.success) return c.text(formatZod(parsed.error), 400);

  const unknown = parsed.data.lines.find((l) => !INGREDIENT_BY_ID[l.ingredientId]);
  if (unknown) return c.text(`Unknown ingredient: ${unknown.ingredientId}`, 400);

  const rows = planReceiptCommit(parsed.data, torontoDate(), newId);
  const counts = await commitReceiptRows(c.env.DB, c.get('householdId'), rows, new Date().toISOString());
  return c.json(counts, 201);
});

// Everything else: static assets, with SPA fallback for /provisions/* routes.
app.all('*', async (c) => {
  const url = new URL(c.req.url);
  if (url.pathname.startsWith(API)) return c.json({ error: 'Not found' }, 404);

  const res = await c.env.ASSETS.fetch(c.req.raw);
  if (
    res.status === 404 &&
    url.pathname.startsWith('/provisions') &&
    !/\.[^/]+$/.test(url.pathname)
  ) {
    return c.env.ASSETS.fetch(new Request(new URL('/provisions/', url), c.req.raw));
  }
  return res;
});

/**
 * The Sunday job (hourly on Sundays, see wrangler.jsonc). Refreshes the flyers for one postal code that is
 * stale this week, and deletes plans and ticks past the retention window in the last run of the day.
 */
export async function runSunday(env: Env, now: Date = new Date()) {
  const flyers = await runScheduledIngest(env, now);
  // The flyer run and the regular-price batch share one invocation, so the batch gets what the flyers left.
  const site = await runScheduledSite(env, now, fetch, Math.min(SITE_BUDGET, SCHEDULED_SUBREQUEST_LIMIT - (flyers.summary?.requests ?? 0)));
  return { ...flyers, site };
}

// The scheduled job refreshes the flyers. Fetch serves the Hono app as before.
export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => app.fetch(request, env, ctx),
  scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runSunday(env, new Date(event.scheduledTime)));
  },
};
