import { getEnv } from "./env";
import m0001 from "../../../migrations/0001_initial.sql?raw";
import m0002 from "../../../migrations/0002_cpd_funnel.sql?raw";
import m0003 from "../../../migrations/0003_funnel_indexes.sql?raw";
import m0004 from "../../../migrations/0004_partners.sql?raw";
import m0005 from "../../../migrations/0005_insights.sql?raw";
import m0006 from "../../../migrations/0006_integrity.sql?raw";
import m0007 from "../../../migrations/0007_newsletter_retry.sql?raw";
import m0008 from "../../../migrations/0008_guest_checkout.sql?raw";
import m0010 from "../../../migrations/0010_hourly_rate.sql?raw";
import m0013 from "../../../migrations/0013_admin_certificates.sql?raw";
import m0014 from "../../../migrations/0014_campaign_audience.sql?raw";
import m0015 from "../../../migrations/0015_flow_steps.sql?raw";
import m0016 from "../../../migrations/0016_search_console.sql?raw";
import m0017 from "../../../migrations/0017_search_console_auth.sql?raw";
import m0012 from "../../../migrations/0012_prepared_drafts.sql?raw";
import m0011 from "../../../migrations/0011_email_marketing.sql?raw";
import m0009 from "../../../migrations/0009_campaigns.sql?raw";

// Migrations are embedded in the bundle and applied once per isolate on first use.
// Each statement is idempotent (IF NOT EXISTS). The applied set is recorded in
// `app_migrations` so later, non-idempotent migrations run exactly once.
const MIGRATIONS: [string, string][] = [["0001_initial", m0001], ["0002_cpd_funnel", m0002], ["0003_funnel_indexes", m0003], ["0004_partners", m0004], ["0005_insights", m0005], ["0006_integrity", m0006], ["0007_newsletter_retry", m0007], ["0008_guest_checkout", m0008], ["0009_campaigns", m0009], ["0010_hourly_rate", m0010], ["0011_email_marketing", m0011], ["0012_prepared_drafts", m0012], ["0013_admin_certificates", m0013], ["0014_campaign_audience", m0014], ["0015_flow_steps", m0015], ["0016_search_console", m0016], ["0017_search_console_auth", m0017]];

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

/**
 * D1 refuses LIKE patterns longer than 50 bytes ("pattern too complex"), so a long search term
 * would turn into a 500. In read queries that use LIKE, a %-wrapped pattern is shortened to fit:
 * the search then matches on its first characters, which is the most a 50-byte pattern can do.
 */
const LIKE_MAX_BYTES = 50;
const enc = new TextEncoder();
export function fitLikeParams(sql: string, params: unknown[]): unknown[] {
  if (!/\bLIKE\b/i.test(sql) || !/^\s*(SELECT|WITH)\b/i.test(sql)) return params;
  return params.map((v) => {
    if (typeof v !== "string" || enc.encode(v).length <= LIKE_MAX_BYTES || !(v.startsWith("%") || v.endsWith("%"))) return v;
    const lead = v.startsWith("%") ? "%" : "";
    const tail = v.endsWith("%") ? "%" : "";
    let core = v.slice(lead.length, v.length - tail.length);
    while (core && enc.encode(lead + core + tail).length > LIKE_MAX_BYTES) core = core.slice(0, -1);
    return lead + core + tail;
  });
}

export async function first<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | null> {
  return (await (await db()).prepare(sql).bind(...fitLikeParams(sql, params)).first<T>()) ?? null;
}

export async function all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
  return (await (await db()).prepare(sql).bind(...fitLikeParams(sql, params)).all<T>()).results;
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
