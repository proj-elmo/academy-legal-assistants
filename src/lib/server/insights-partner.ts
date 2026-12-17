/**
 * Insights in partner surfaces: live articles as affiliate link destinations, and the
 * "Recommended reading" list on co-branded partner pages (ins_curation slot `partner:<slug>`,
 * value `{"ids": ["<article id or slug>", ...]}`). Only published articles are ever offered.
 */
import { all, first } from "./db";
import { LIVE_STATUSES } from "./insights";

const ARTICLE_PATH = /^\/insights\/([a-z0-9][a-z0-9-]{1,90})$/;
const live = LIVE_STATUSES.map(() => "?").join(",");

export interface ArticleDestination { path: string; label: string }

/** Live articles a partner can link to (newest first). */
export async function liveArticleDestinations(limit = 200): Promise<ArticleDestination[]> {
  const rows = await all<{ slug: string; title: string }>(
    `SELECT slug, title FROM ins_articles WHERE status IN (${live}) AND (noindex IS NULL OR noindex = 0) ORDER BY COALESCE(published_at, updated_at) DESC LIMIT ?`, ...LIVE_STATUSES, limit);
  return rows.map((r) => ({ path: `/insights/${r.slug}`, label: r.title }));
}

/** The title of the live article at `/insights/<slug>`, or null when the path is not a live article. */
export async function liveArticleTitle(path: string): Promise<string | null> {
  const m = ARTICLE_PATH.exec(path);
  if (!m) return null;
  const r = await first<{ title: string }>(`SELECT title FROM ins_articles WHERE slug = ? AND status IN (${live})`, m[1], ...LIVE_STATUSES);
  return r?.title ?? null;
}

export interface ReadingItem { slug: string; title: string; dek: string | null; url: string }

/** Curated reading for a partner page, in the curated order; unknown or unpublished ids are skipped. */
export async function partnerReading(partnerSlug: string, max = 6): Promise<ReadingItem[]> {
  const row = await first<{ value_json: string }>("SELECT value_json FROM ins_curation WHERE slot = ?", `partner:${partnerSlug}`);
  if (!row) return [];
  let ids: unknown;
  try { ids = (JSON.parse(row.value_json) as { ids?: unknown }).ids; } catch { return []; }
  if (!Array.isArray(ids)) return [];
  const want = ids.filter((x): x is string => typeof x === "string").slice(0, 24);
  if (!want.length) return [];
  const q = want.map(() => "?").join(",");
  const rows = await all<{ id: string; slug: string; title: string; dek: string | null }>(
    `SELECT id, slug, title, dek FROM ins_articles WHERE (id IN (${q}) OR slug IN (${q})) AND status IN (${live})`, ...want, ...want, ...LIVE_STATUSES);
  const out: ReadingItem[] = [];
  for (const k of want) {
    const r = rows.find((x) => x.id === k || x.slug === k);
    if (r && !out.some((o) => o.slug === r.slug)) out.push({ slug: r.slug, title: r.title, dek: r.dek, url: `/insights/${r.slug}` });
  }
  return out.slice(0, max);
}
