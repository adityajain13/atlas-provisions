// The recipe library for admins: list the stored recipes with one status, and import a batch as pending or approved.
// Mounted with the other API routes, behind sign-in. Every route checks the admin rule first.
import { Hono } from 'hono';
import type { ZodError } from 'zod';
import { PLAN_WINDOW_MESSAGE, PlanRequestSchema, RECIPE_STATUSES, isPlannableWeek, type RecipeStatus } from '@provisions/shared';
import { isAdmin } from './access';
import type { AuthMiddlewareEnv, SessionVars } from './authMiddleware';
import { estimatedPricesIssue, planInputs } from './planner/inputs';
import { weekFrame } from './planner/run';
import { planFromLibrary } from './library/optimize';
import { countRecipeRows, listRecipeRows, loadRecipes, upsertRecipes } from './recipes';

export const recipeRoutes = new Hono<{ Bindings: AuthMiddlewareEnv; Variables: SessionVars }>();

const NOT_ADMIN = 'Only admins can manage recipes.';
/** The most recipes one import may carry. */
export const MAX_IMPORT = 500;

const isStatus = (s: string): s is RecipeStatus => (RECIPE_STATUSES as readonly string[]).includes(s);

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

recipeRoutes.get('/recipes', async (c) => {
  if (!(await isAdmin(c.env.DB, c.env, c.get('email')))) return c.text(NOT_ADMIN, 403);
  const status = c.req.query('status') ?? 'approved';
  if (!isStatus(status)) return c.text(`status must be one of ${RECIPE_STATUSES.join(', ')}`, 400);
  return c.json({ status, recipes: await listRecipeRows(c.env.DB, status) });
});

/** The stored rows per status, without the rows themselves, so the count is not capped by the list limit. */
recipeRoutes.get('/recipes/counts', async (c) => {
  if (!(await isAdmin(c.env.DB, c.env, c.get('email')))) return c.text(NOT_ADMIN, 403);
  return c.json(await countRecipeRows(c.env.DB));
});

recipeRoutes.post('/recipes/import', async (c) => {
  if (!(await isAdmin(c.env.DB, c.env, c.get('email')))) return c.text(NOT_ADMIN, 403);
  const body = await readJson(c.req.raw);
  const status = body.status;
  if (status !== 'pending' && status !== 'approved') return c.text("status must be 'pending' or 'approved'", 400);
  if (!Array.isArray(body.recipes)) return c.text('recipes must be a list', 400);
  if (body.recipes.length > MAX_IMPORT) return c.text(`At most ${MAX_IMPORT} recipes per import`, 400);
  const results = await upsertRecipes(c.env.DB, body.recipes, status);
  return c.json({ status, saved: results.filter((r) => r.ok).length, results });
});

const NOT_ADMIN_PLAN = 'Only admins can preview the recipe library plan.';

/**
 * Admins only: plans a week from the stored recipe library, with no model call, and returns the plan without saving it.
 * The request is checked like POST /plan's. The household's data is loaded the same way (see planInputs).
 */
recipeRoutes.post('/plan/library-preview', async (c) => {
  if (!(await isAdmin(c.env.DB, c.env, c.get('email')))) return c.text(NOT_ADMIN_PLAN, 403);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text('Body must be JSON', 400);
  }
  const parsed = PlanRequestSchema.safeParse(body);
  if (!parsed.success) return c.text(formatIssues(parsed.error), 400);
  const request = parsed.data;
  if (!isPlannableWeek(request.weekOf, new Date())) return c.text(PLAN_WINDOW_MESSAGE, 400);

  const inputs = await planInputs(c.env.DB, c.get('householdId'), request);
  const recipes = await loadRecipes(c.env.DB);
  const { plan, considered, ms } = planFromLibrary(weekFrame(inputs), recipes);
  plan.priceSource = inputs.priceSource;
  const pricesNote = estimatedPricesIssue(inputs.priceSource, request.weekOf);
  if (pricesNote) plan.issues.push(pricesNote);
  return c.json({ plan, considered, ms, recipeCount: recipes.length });
});

function formatIssues(error: ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
}
