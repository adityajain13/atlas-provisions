// The recipe library. Approved recipes stored in D1 override the seed set in shared on the same id. Loaded once per
// isolate and kept for ten minutes. Imports are checked with the schema and the shared rules before anything is stored.
import { RECIPE_STATUSES, RecipeSchema, checkRecipe, type Recipe, type RecipeStatus } from '@provisions/shared';
// The seed set is read by path, so the web bundle, which imports the shared index, does not carry it.
import { SEED_RECIPES } from '@provisions/shared/src/recipes/seed';

const CACHE_MS = 10 * 60 * 1000;

let cache: { at: number; recipes: Recipe[] } | null = null;

/** Forgets the loaded library, so the next read goes to D1 again. Imports call it; tests call it between cases. */
export function clearRecipeCache(): void {
  cache = null;
}

/** The library the planner may use: the latest approved version of each recipe in D1, over the seed set. */
export async function loadRecipes(db: D1Database, now: number = Date.now()): Promise<Recipe[]> {
  if (cache && now - cache.at < CACHE_MS) return cache.recipes;

  const { results } = await db
    .prepare(
      `SELECT r.id, r.data FROM recipes r
       WHERE r.status = 'approved'
         AND r.version = (SELECT max(v.version) FROM recipes v WHERE v.id = r.id AND v.status = 'approved')`,
    )
    .all<{ id: string; data: string }>();

  const byId = new Map<string, Recipe>();
  for (const r of SEED_RECIPES) byId.set(r.id, r);
  for (const row of results) {
    const parsed = parseStored(row.data);
    if (parsed) byId.set(row.id, parsed);
  }

  const recipes = [...byId.values()];
  cache = { at: now, recipes };
  return recipes;
}

export interface StoredRecipeRow {
  id: string;
  version: number;
  status: RecipeStatus;
  source: string | null;
  updatedAt: string;
  recipe: Recipe;
}

/** The stored rows with one status, for review. Newest versions last, by id. */
export async function listRecipeRows(db: D1Database, status: RecipeStatus, limit = 500): Promise<StoredRecipeRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, version, status, source, updated_at, data FROM recipes
       WHERE status = ? ORDER BY id, version LIMIT ?`,
    )
    .bind(status, limit)
    .all<{ id: string; version: number; status: RecipeStatus; source: string | null; updated_at: string; data: string }>();
  const rows: StoredRecipeRow[] = [];
  for (const row of results) {
    const recipe = parseStored(row.data);
    if (!recipe) continue;
    rows.push({ id: row.id, version: row.version, status: row.status, source: row.source, updatedAt: row.updated_at, recipe });
  }
  return rows;
}

/** How many stored rows each status holds. Every status is in the answer, at zero when no row has it. */
export async function countRecipeRows(db: D1Database): Promise<Record<RecipeStatus, number>> {
  const { results } = await db
    .prepare('SELECT status, COUNT(*) AS n FROM recipes GROUP BY status')
    .all<{ status: string; n: number }>();
  const counts = Object.fromEntries(RECIPE_STATUSES.map((s) => [s, 0])) as Record<RecipeStatus, number>;
  for (const row of results) {
    if ((RECIPE_STATUSES as readonly string[]).includes(row.status)) counts[row.status as RecipeStatus] = row.n;
  }
  return counts;
}

export interface RecipeImportResult {
  index: number;
  id: string | null;
  version: number | null;
  ok: boolean;
  problems: string[];
}

/**
 * Validates each recipe with the schema and the shared rules, and stores the valid ones with the given status. A
 * recipe that fails is not stored; its result lists the problems. Invalid recipes do not stop the valid ones.
 */
export async function upsertRecipes(
  db: D1Database,
  input: unknown[],
  status: RecipeStatus,
  updatedAt: string = new Date().toISOString(),
): Promise<RecipeImportResult[]> {
  const results: RecipeImportResult[] = [];
  const writes: D1PreparedStatement[] = [];
  const stmt = db.prepare(
    `INSERT OR REPLACE INTO recipes (id, version, data, status, source, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
  );

  input.forEach((raw, index) => {
    const shape = pickIdVersion(raw);
    const parsed = RecipeSchema.safeParse(raw);
    if (!parsed.success) {
      results.push({ index, ...shape, ok: false, problems: parsed.error.issues.map(formatIssue) });
      return;
    }
    const problems = checkRecipe(parsed.data);
    if (problems.length > 0) {
      results.push({ index, id: parsed.data.id, version: parsed.data.version, ok: false, problems });
      return;
    }
    writes.push(
      stmt.bind(
        parsed.data.id,
        parsed.data.version,
        JSON.stringify(parsed.data),
        status,
        parsed.data.source?.kind ?? null,
        updatedAt,
      ),
    );
    results.push({ index, id: parsed.data.id, version: parsed.data.version, ok: true, problems: [] });
  });

  if (writes.length > 0) await db.batch(writes);
  clearRecipeCache();
  return results;
}

function formatIssue(issue: { path: (string | number)[]; message: string }): string {
  return `${issue.path.join('.') || 'recipe'}: ${issue.message}`;
}

function pickIdVersion(raw: unknown): { id: string | null; version: number | null } {
  if (!raw || typeof raw !== 'object') return { id: null, version: null };
  const r = raw as { id?: unknown; version?: unknown };
  return {
    id: typeof r.id === 'string' ? r.id : null,
    version: typeof r.version === 'number' ? r.version : null,
  };
}

function parseStored(data: string): Recipe | null {
  try {
    const parsed = RecipeSchema.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
