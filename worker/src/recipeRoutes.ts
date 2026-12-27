// The recipe library for admins: list the stored recipes with one status, and import a batch as pending or approved.
// Mounted with the other API routes, behind sign-in. Every route checks the admin rule first.
import { Hono } from 'hono';
import { RECIPE_STATUSES, type RecipeStatus } from '@provisions/shared';
import { isAdmin } from './access';
import type { AuthMiddlewareEnv, SessionVars } from './authMiddleware';
import { listRecipeRows, upsertRecipes } from './recipes';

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
