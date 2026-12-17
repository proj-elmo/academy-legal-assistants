/**
 * CPU benchmark of the per-request Insights paths (render, related, checks, publish-time linking) against a
 * snapshot written by `insights-cli.mjs analyse` (kept in its temp folder). Bundle like analyse.ts and run with
 * Node: it marks every imported article live in memory only. Used to keep requests inside Workers CPU limits.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { d1 } from "./d1-sqlite";
const snapshot = JSON.parse(readFileSync(process.argv[2], "utf8"));
const sqlite = new DatabaseSync(":memory:");
Object.assign((globalThis as any).__ALA_ENV, { DB: d1(sqlite), ENVIRONMENT: "offline", APP_URL: "http://x", ADMIN_EMAILS: "" });
const { db, all } = await import("../../src/lib/server/db");
await db();
for (const [table, rows] of Object.entries(snapshot.tables) as [string, any[]][]) {
  const cols = new Set((sqlite.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as any[]).map((r) => r.name));
  if (table === "ins_categories" || table === "settings") sqlite.exec(`DELETE FROM ${table}`);
  for (const r of rows) { const keys = Object.keys(r).filter((k) => cols.has(k)); sqlite.prepare(`INSERT OR REPLACE INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...keys.map((k) => r[k] ?? null)); }
}
// pretend all 40 imported articles are live
sqlite.exec("UPDATE ins_articles SET status='published', published_at=1 WHERE slug NOT LIKE 'e2e-%' AND slug NOT LIKE 'seo-test-%'");
sqlite.exec("UPDATE seo_pages SET status='live' WHERE source='article'");
const { renderFor, getArticleBySlug } = await import("../../src/lib/server/insights");
const { relatedFor, templateLinksFor } = await import("../../src/lib/server/insights-related");
const { onArticlePublished } = await import("../../src/lib/server/seo-links");
const { runChecks } = await import("../../src/lib/server/insights-checks");
const cpu = async (label: string, fn: () => Promise<unknown>) => { const c0 = process.cpuUsage(); const t0 = performance.now(); await fn(); const c = process.cpuUsage(c0); console.log(label.padEnd(28), ((c.user + c.system) / 1000).toFixed(1) + "ms cpu", (performance.now() - t0).toFixed(1) + "ms wall"); };
const a = (await getArticleBySlug("how-to-become-a-legal-assistant"))!;
for (let i = 0; i < 3; i++) {
  await cpu("renderFor (cornerstone)", async () => renderFor(a));
  await cpu("relatedFor", async () => relatedFor(a as any));
  await cpu("templateLinksFor", async () => templateLinksFor(a as any));
  await cpu("runChecks", async () => runChecks(a.id));
}
if (process.env.ONLY_CHECKS) { for (let i = 0; i < 30; i++) await runChecks(a.id); process.exit(0); }
const b = (await getArticleBySlug("editorial-standards"))!;
for (let i = 0; i < 3; i++) await cpu("onArticlePublished", async () => onArticlePublished(b.id));
