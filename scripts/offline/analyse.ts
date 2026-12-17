/**
 * Offline SEO analysis (bundled and run by `insights-cli.mjs analyse`).
 * argv: <snapshot.json> <results.json>
 * Loads the snapshot into an in-memory SQLite database with the real migrations, runs the same
 * recommendation, audit and conflict code the Worker uses, and writes the three result tables.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { d1 } from "./d1-sqlite";

const [snapPath, outPath] = process.argv.slice(2);
const snapshot = JSON.parse(readFileSync(snapPath, "utf8")) as { base: string; tables: Record<string, Record<string, unknown>[]> };
const sqlite = new DatabaseSync(":memory:");
const env = (globalThis as any).__ALA_ENV;
Object.assign(env, { DB: d1(sqlite), ENVIRONMENT: "offline", APP_URL: snapshot.base, ADMIN_EMAILS: "", EMAIL_PROVIDER: "log", PAYMENTS_MODE: "mock" });

const { all, db } = await import("../../src/lib/server/db");
const { computeRecommendations } = await import("../../src/lib/server/seo-links");
const { runAudit, runConflictScan } = await import("../../src/lib/server/seo-audit");
const { RESULT_TABLES } = await import("../../src/lib/server/seo-snapshot");

await db(); // applies the embedded migrations (including seed rows, which the snapshot then replaces)
for (const [table, rows] of Object.entries(snapshot.tables)) {
  if (!rows.length) continue;
  const cols = new Set((sqlite.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as { name: string }[]).map((r) => r.name));
  if (!cols.size) continue;
  if (table === "ins_categories" || table === "settings") sqlite.exec(`DELETE FROM ${table}`);
  for (const r of rows) {
    const keys = Object.keys(r).filter((k) => cols.has(k));
    sqlite.prepare(`INSERT OR REPLACE INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...(keys.map((k) => (r[k] ?? null)) as any[]));
  }
}

const t0 = Date.now();
const big = { budgetMs: 10 * 60_000 };
const recommendations = await computeRecommendations(big);
const audit = await runAudit();
const conflicts = await runConflictScan({ ...big, limit: 100_000 });
const results: Record<string, unknown[]> = {};
for (const t of RESULT_TABLES) results[t] = await all(`SELECT * FROM ${t}`);
writeFileSync(outPath, JSON.stringify({ summary: { recommendations, audit, conflicts, ms: Date.now() - t0 }, results }));
console.log(JSON.stringify({ recommendations, audit: { opened: audit.opened, resolved: audit.resolved, current: audit.current }, conflicts }, null, 0).slice(0, 2000));
