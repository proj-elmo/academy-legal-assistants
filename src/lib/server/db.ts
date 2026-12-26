import { getEnv } from "./env";
import m0001 from "../../../migrations/0001_initial.sql?raw";
import m0002 from "../../../migrations/0002_cpd_funnel.sql?raw";
import m0003 from "../../../migrations/0003_funnel_indexes.sql?raw";
import m0004 from "../../../migrations/0004_partners.sql?raw";
import m0005 from "../../../migrations/0005_insights.sql?raw";
import m0006 from "../../../migrations/0006_integrity.sql?raw";

// Migrations are embedded in the bundle and applied once per isolate on first use.
// Each statement is idempotent (IF NOT EXISTS). The applied set is recorded in
// `app_migrations` so later, non-idempotent migrations run exactly once.
const MIGRATIONS: [string, string][] = [["0001_initial", m0001], ["0002_cpd_funnel", m0002], ["0003_funnel_indexes", m0003], ["0004_partners", m0004], ["0005_insights", m0005], ["0006_integrity", m0006]];

let ready: Promise<void> | null = null;

export function splitSql(sql: string): string[] {
  const noComments = sql
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n");
  return noComments
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function migrate(db: D1Database) {
  await db.prepare("CREATE TABLE IF NOT EXISTS app_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)").run();
  const done = new Set((await db.prepare("SELECT name FROM app_migrations").all<{ name: string }>()).results.map((r) => r.name));
  for (const [name, sql] of MIGRATIONS) {
    if (done.has(name)) continue;
    const stmts = splitSql(sql).map((s) => db.prepare(s));
    stmts.push(db.prepare("INSERT OR IGNORE INTO app_migrations (name, applied_at) VALUES (?, ?)").bind(name, Date.now()));
    await db.batch(stmts);
  }
}

export async function db(): Promise<D1Database> {
  const d = getEnv().DB;
  if (!ready) ready = migrate(d).catch((e) => { ready = null; throw e; });
  await ready;
  return d;
}

export async function first<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | null> {
  return (await (await db()).prepare(sql).bind(...params).first<T>()) ?? null;
}

export async function all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
  return (await (await db()).prepare(sql).bind(...params).all<T>()).results;
}

export async function run(sql: string, ...params: unknown[]): Promise<D1Result> {
  return (await db()).prepare(sql).bind(...params).run();
}

export async function batch(items: [string, ...unknown[]][]): Promise<D1Result[]> {
  const d = await db();
  return d.batch(items.map(([sql, ...p]) => d.prepare(sql).bind(...p)));
}

export function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
