/**
 * Offline analysis support. On the Workers free plan a request may use only ~10 ms of CPU, which a
 * full-site link audit, conflict scan or recommendation pass exceeds once the library grows. The CLI
 * (`insights-cli.mjs analyse`) therefore downloads a snapshot of the tables the analysis reads, runs
 * the very same modules locally under Node against an in-memory SQLite copy, and uploads only the
 * result tables. Uploads are limited to the three derived tables below and to their real columns.
 */
import { all, batch } from "./db";

/** Tables the analysis reads (snapshot, read-only). */
export const SNAPSHOT_TABLES = [
  "settings", "seo_pages", "seo_links", "seo_clusters", "seo_changes", "seo_findings", "seo_conflicts", "seo_link_recs",
  "ins_articles", "ins_article_tags", "ins_tags", "ins_categories", "ins_series", "ins_redirects", "ins_proposals", "ins_briefs",
  "ins_amendments", "ins_curation", "ins_exercises",
] as const;

/** Derived tables the analysis writes, which may be uploaded back. */
export const RESULT_TABLES = ["seo_findings", "seo_conflicts", "seo_link_recs"] as const;

export type SnapshotTable = (typeof SNAPSHOT_TABLES)[number];

export async function snapshotPage(table: string, offset: number, limit: number) {
  if (!(SNAPSHOT_TABLES as readonly string[]).includes(table)) throw new Error("Unknown snapshot table");
  // rowid order is stable for every table here (none is WITHOUT ROWID).
  const rows = await all<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY rowid LIMIT ? OFFSET ?`, limit + 1, offset);
  return { rows: rows.slice(0, limit), more: rows.length > limit };
}

const columnCache = new Map<string, Set<string>>();
async function columns(table: string) {
  let c = columnCache.get(table);
  if (!c) {
    c = new Set((await all<{ name: string }>(`SELECT name FROM pragma_table_info(?)`, table)).map((r) => r.name));
    columnCache.set(table, c);
  }
  return c;
}

/**
 * Upsert analysed rows into a result table (latest analysis wins: INSERT OR REPLACE also replaces a
 * row that clashes on a unique key such as (source, destination)). Returns the number written.
 */
export async function applyResults(table: string, rows: Record<string, unknown>[]) {
  if (!(RESULT_TABLES as readonly string[]).includes(table)) throw new Error("Results can only be written to seo_findings, seo_conflicts or seo_link_recs");
  if (!Array.isArray(rows) || rows.length > 200) throw new Error("Send 1–200 rows per request");
  const cols = await columns(table);
  const stmts: [string, ...unknown[]][] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object" || typeof r.id !== "string") continue;
    const keys = Object.keys(r).filter((k) => cols.has(k));
    const vals = keys.map((k) => { const v = r[k]; return v === undefined ? null : typeof v === "object" && v !== null ? JSON.stringify(v) : v; });
    stmts.push([`INSERT OR REPLACE INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`, ...vals]);
  }
  for (let i = 0; i < stmts.length; i += 50) await batch(stmts.slice(i, i + 50));
  return stmts.length;
}

/**
 * After a complete offline conflict scan, remove undecided conflicts the scan no longer detects
 * (mirrors runConflictScan; decided conflicts keep their history). Returns the number removed.
 */
export async function pruneOpenConflicts(keepIds: string[]) {
  const keep = new Set(keepIds);
  const open = await all<{ id: string }>("SELECT id FROM seo_conflicts WHERE status = 'open'");
  const del = open.filter((o) => !keep.has(o.id)).map((o): [string, ...unknown[]] => ["DELETE FROM seo_conflicts WHERE id = ? AND status = 'open'", o.id]);
  for (let i = 0; i < del.length; i += 50) await batch(del.slice(i, i + 50));
  return del.length;
}
