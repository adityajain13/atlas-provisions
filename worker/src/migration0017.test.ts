// Migration 0017 (each count prices) on real SQLite: egg rows priced per wrong pack are deleted, correct egg rows and
// other ingredients are kept.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migrationFiles, newTestDb } from './testing/d1';

const MIGRATION = '0017_each_count_prices.sql';

describe('migration 0017 on a database with prices', () => {
  it('deletes egg and pack-of-pieces prices recorded as the wrong pack, and keeps the rest', () => {
    expect(migrationFiles().at(-2)?.name).toBe(MIGRATION);
    expect(migrationFiles().at(-1)?.name).toBe('0018_recipes.sql');
    const { raw } = newTestDb('0016_indexes.sql');
    const row = (id: string, date: string, price: number, packQty: number | null, source: string) =>
      raw.exec(
        `INSERT INTO price_history (ingredient_id, store, date, price_per_unit, on_sale, source, household_id, pack_qty)
         VALUES ('${id}', 'Loblaws', '${date}', ${price}, 0, '${source}', '', ${packQty ?? 'NULL'})`,
      );
    row('eggs-large', '2026-11-01', 0.46, 12, 'site'); // a dozen read as 12 cartons: wrong
    row('eggs-large', '2026-11-02', 0.31, 18, 'site'); // 18 pk read as 18 cartons: wrong
    row('eggs-large', '2026-11-03', 0.8, null, 'flyer'); // flyer dozen per carton stored as price/12: wrong
    row('eggs-large', '2026-11-04', 5.49, 1, 'site'); // a carton as one: right
    row('eggs-large', '2026-11-05', 2.99, null, 'flyer'); // a carton on a flyer: right
    row('pita', '2026-11-01', 0.45, 6, 'site'); // a 6 pk read as 6 packs: wrong
    row('pita', '2026-11-02', 2.7, 1, 'site'); // a pack: right
    row('bagels', '2026-11-01', 0.3, 6, 'site'); // not a pack of pieces here: kept
    raw.exec(readFileSync('worker/migrations/0017_each_count_prices.sql', 'utf8'));
    const left = raw
      .prepare("SELECT ingredient_id AS id, date FROM price_history ORDER BY ingredient_id, date")
      .all() as { id: string; date: string }[];
    expect(left).toEqual([
      { id: 'bagels', date: '2026-11-01' },
      { id: 'eggs-large', date: '2026-11-04' },
      { id: 'eggs-large', date: '2026-11-05' },
      { id: 'pita', date: '2026-11-02' },
    ]);
  });
});
