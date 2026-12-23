/**
 * Server-side data helpers for the public Insights pages: card hydration, homepage curation,
 * library query parsing and URL building, images, exercises and calls to action.
 */
import { all, first } from "~/lib/server/db";
import {
  INSIGHT_FORMATS, LIVE_STATUSES, listCategories, listPublished, listSeries, listTags, parse,
  type ArticleRow, type CategoryRow, type ListQuery, type ListedArticle,
} from "~/lib/server/insights";
import { publicExercise, type ExerciseSpec, type PublicExercise } from "~/lib/engine/exercise";
import { getSettings, type Settings } from "~/lib/server/settings";
import { fmtMoney } from "~/lib/server/time";
import { DAY_MS } from "~/lib/server/time";
import type { Block } from "~/lib/content/types";

export interface CardImage { src: string; alt: string; width?: number | null; height?: number | null; caption?: string | null; credit?: string | null }
export interface Card {
  id: string; slug: string; url: string; title: string; dek: string | null; format: string; formatName: string;
  category: string | null; categoryName: string | null; publishedAt: number | null; updatedAt: number | null;
  readingMinutes: number | null; image: CardImage | null; interactive: boolean;
}

export const formatName = (id: string) => INSIGHT_FORMATS.find((f) => f.id === id)?.name ?? "Article";
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
const shortFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
export const longDate = (ts: number | null | undefined) => (ts ? dateFmt.format(new Date(ts)) : "");
export const shortDate = (ts: number | null | undefined) => (ts ? shortFmt.format(new Date(ts)) : "");
export const isoDate = (ts: number | null | undefined) => (ts ? new Date(ts).toISOString() : undefined);

let catCache: { at: number; rows: CategoryRow[] } | null = null;
export async function categories(): Promise<CategoryRow[]> {
  if (catCache && Date.now() - catCache.at < 30_000) return catCache.rows;
  const rows = await listCategories();
  catCache = { at: Date.now(), rows };
  return rows;
}

export async function imageById(id: string | null | undefined): Promise<CardImage | null> {
  if (!id) return null;
  const r = await first<{ id: string; r2_key: string | null; path: string | null; alt: string; caption: string | null; attribution: string | null; width: number | null; height: number | null }>(
    "SELECT id, r2_key, path, alt, caption, attribution, width, height FROM ins_images WHERE id = ?", id);
  if (!r) return null;
  const src = r.r2_key ? `/insights-media/${encodeURIComponent(r.id)}` : r.path && r.path.startsWith("/") && !r.path.startsWith("//") ? r.path : null;
  return src ? { src, alt: r.alt, width: r.width, height: r.height, caption: r.caption, credit: r.attribution } : null;
}

/** Article ids that embed at least one exercise (for "Practise this" labels and the interactive showcase). */
async function withExercises(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await all<{ id: string }>(`SELECT id FROM ins_articles WHERE id IN (${ids.map(() => "?").join(",")}) AND body_md LIKE '%{{exercise:%'`, ...ids);
  return new Set(rows.map((r) => r.id));
}

export async function hydrate(items: ListedArticle[]): Promise<Card[]> {
  const cats = await categories();
  const ex = await withExercises(items.map((i) => i.id));
  const out: Card[] = [];
  for (const a of items) {
    out.push({
      id: a.id, slug: a.slug, url: `/insights/${a.slug}`, title: a.title, dek: a.dek, format: a.format, formatName: formatName(a.format),
      category: a.category_id, categoryName: cats.find((c) => c.id === a.category_id)?.name ?? null,
      publishedAt: a.published_at, updatedAt: a.substantive_update_at, readingMinutes: a.reading_minutes,
      image: await imageById(a.featured_image_id), interactive: a.format === "interactive" || ex.has(a.id),
    });
  }
  return out;
}

const LISTED_COLS = "id, slug, title, dek, format, category_id, series_id, featured_image_id, reading_minutes, published_at, substantive_update_at";

/** Live articles by id or slug, in the order given. */
export async function liveByKeys(keys: string[]): Promise<ListedArticle[]> {
  const ks = [...new Set(keys.map(String).filter(Boolean))].slice(0, 24);
  if (!ks.length) return [];
  const ph = ks.map(() => "?").join(",");
  const rows = await all<ListedArticle>(
    `SELECT ${LISTED_COLS} FROM ins_articles WHERE (id IN (${ph}) OR slug IN (${ph})) AND status IN ('published','update-required')`, ...ks, ...ks);
  return ks.map((k) => rows.find((r) => r.id === k || r.slug === k)).filter(Boolean) as ListedArticle[];
}

/** A curation slot's value. Accepts the slot's documented name and its hyphenated variant. */
export async function curation<T>(slot: string, fallback: T): Promise<T> {
  const names = [...new Set([slot, slot.replace(/_/g, "-"), slot.replace(/-/g, "_")])];
  const row = await first<{ value_json: string }>(`SELECT value_json FROM ins_curation WHERE slot IN (${names.map(() => "?").join(",")}) ORDER BY updated_at DESC LIMIT 1`, ...names);
  return row ? parse<T>(row.value_json, fallback) : fallback;
}
/** Curated article keys from a slot holding an array, or {ids}/{articles}/{slugs}. */
export async function curatedKeys(slot: string): Promise<string[]> {
  const v = await curation<unknown>(slot, []);
  const arr = Array.isArray(v) ? v : v && typeof v === "object" ? ((v as any).ids ?? (v as any).articles ?? (v as any).slugs ?? []) : [];
  return Array.isArray(arr) ? arr.map((x: unknown) => (typeof x === "object" && x ? String((x as any).id ?? (x as any).slug ?? "") : String(x))).filter(Boolean) : [];
}
export type HomeLayout = "magazine" | "lead-grid";
export async function homeLayout(): Promise<HomeLayout> {
  const v = await curation<unknown>("homepage_layout", null);
  const s = typeof v === "string" ? v : v && typeof v === "object" ? String((v as any).layout ?? "") : "";
  if (s) return s === "lead-grid" ? "lead-grid" : "magazine";
  const legacy = await curation<unknown>("featured-layout", null);
  const l = typeof legacy === "string" ? legacy : legacy && typeof legacy === "object" ? String((legacy as any).layout ?? "") : "";
  return l === "lead-grid" ? "lead-grid" : "magazine";
}

/** Whether genuine view data exists for the "popular" sort (last 90 days of roll-ups). */
export async function hasPopularData(): Promise<boolean> {
  const since = new Date(Date.now() - 90 * DAY_MS).toISOString().slice(0, 10);
  return !!(await first("SELECT 1 FROM ins_daily d JOIN ins_articles a ON a.id = d.article_id WHERE d.views > 0 AND d.day >= ? AND a.status IN ('published','update-required') LIMIT 1", since));
}

// ------------------------------------------------------------------------------------------
// Library query
// ------------------------------------------------------------------------------------------

export const SORTS = [
  { id: "newest", label: "Newest" }, { id: "oldest", label: "Oldest" }, { id: "updated", label: "Recently updated" },
  { id: "popular", label: "Most read" }, { id: "relevance", label: "Relevance" },
] as const;

export interface LibraryState { q: string; category: string; tags: string[]; format: string; series: string; sort: string; page: number }

const tok = (v: string | null, max = 80) => (v ?? "").trim().slice(0, max);
const idLike = (v: string | null) => { const s = tok(v, 90).toLowerCase(); return /^[a-z0-9][a-z0-9_-]*$/.test(s) ? s : ""; };

export function parseLibrary(sp: URLSearchParams): LibraryState {
  const tags = [...new Set(sp.getAll("tag").map(idLike).filter(Boolean))].slice(0, 6);
  const page = Math.min(500, Math.max(1, Math.floor(Number(sp.get("page") ?? 1)) || 1));
  const sortRaw = tok(sp.get("sort"), 20);
  return {
    q: tok(sp.get("q"), 120).replace(/\s+/g, " "), category: idLike(sp.get("category")), tags, format: idLike(sp.get("format")), series: idLike(sp.get("series")),
    sort: SORTS.some((s) => s.id === sortRaw) ? sortRaw : "", page,
  };
}
export const isFiltered = (s: LibraryState) => !!(s.q || s.category || s.tags.length || s.format || s.series || s.sort);

export function libraryHref(s: LibraryState, patch: Partial<LibraryState> = {}, hash = "#library"): string {
  const n = { ...s, ...patch };
  const p = new URLSearchParams();
  if (n.q) p.set("q", n.q);
  if (n.category) p.set("category", n.category);
  for (const t of n.tags) p.append("tag", t);
  if (n.format) p.set("format", n.format);
  if (n.series) p.set("series", n.series);
  if (n.sort) p.set("sort", n.sort);
  if (n.page > 1) p.set("page", String(n.page));
  const qs = p.toString();
  return `/insights${qs ? `?${qs}` : ""}${hash}`;
}

export async function runLibrary(s: LibraryState, perPageOverride?: number) {
  const settings = await getSettings();
  const perPage = perPageOverride ?? settings.insights.perPage ?? 12;
  const popularOk = await hasPopularData();
  let sort = s.sort as ListQuery["sort"] | "";
  if (sort === "popular" && !popularOk) sort = "";
  if (sort === "relevance" && !s.q) sort = "";
  const r = await listPublished({ q: s.q || undefined, category: s.category || undefined, tags: s.tags, format: s.format || undefined, series: s.series || undefined, sort: (sort || undefined) as ListQuery["sort"], page: s.page, perPage });
  const cards = await hydrate(r.items);
  return { cards, total: r.total, perPage, pages: Math.max(1, Math.ceil(r.total / perPage)), popularOk, effectiveSort: sort || (s.q ? "relevance" : "newest") };
}

/** Facet vocabularies with only values that have published articles. */
export async function facets() {
  const live = `a.status IN ('published','update-required')`;
  const [cats, tags, series] = await Promise.all([categories(), listTags(), listSeries()]);
  const catCounts = await all<{ id: string; n: number }>(`SELECT a.category_id AS id, COUNT(*) AS n FROM ins_articles a WHERE ${live} GROUP BY a.category_id`);
  const tagCounts = await all<{ id: string; n: number }>(`SELECT t.tag_id AS id, COUNT(*) AS n FROM ins_article_tags t JOIN ins_articles a ON a.id = t.article_id WHERE ${live} GROUP BY t.tag_id`);
  const fmtCounts = await all<{ id: string; n: number }>(`SELECT a.format AS id, COUNT(*) AS n FROM ins_articles a WHERE ${live} GROUP BY a.format`);
  const serCounts = await all<{ id: string; n: number }>(`SELECT a.series_id AS id, COUNT(*) AS n FROM ins_articles a WHERE ${live} AND a.series_id IS NOT NULL GROUP BY a.series_id`);
  const n = (rows: { id: string; n: number }[], id: string) => rows.find((r) => r.id === id)?.n ?? 0;
  return {
    categories: cats.map((c) => ({ id: c.id, name: c.name, description: c.description, count: n(catCounts, c.id) })),
    tags: tags.map((t) => ({ id: t.id, name: t.name, count: n(tagCounts, t.id) })).filter((t) => t.count > 0),
    formats: INSIGHT_FORMATS.map((f) => ({ id: f.id as string, name: f.name as string, count: n(fmtCounts, f.id) })).filter((f) => f.count > 0),
    series: series.map((s) => ({ id: s.id, name: s.name, count: n(serCounts, s.id) })).filter((s) => s.count > 0),
    total: catCounts.reduce((a, r) => a + r.n, 0),
  };
}

// ------------------------------------------------------------------------------------------
// Embeds
// ------------------------------------------------------------------------------------------

export async function exerciseFor(id: string): Promise<PublicExercise | null> {
  const row = await first<{ id: string; title: string | null; spec_json: string; status: string }>("SELECT id, title, spec_json, status FROM ins_exercises WHERE id = ?", id);
  if (!row || row.status !== "active") return null;
  const spec = parse<ExerciseSpec | null>(row.spec_json, null);
  if (!spec) return null;
  try { return publicExercise(row.id, row.title, spec); } catch { return null; }
}

/** An Academy course diagram by id, searched through the lesson content (only when an article embeds one). */
export async function diagramFor(id: string) {
  const { lessonIds, getLesson } = await import("~/lib/content");
  for (const lid of lessonIds()) {
    const l = await getLesson(lid);
    const b = l?.blocks.find((x) => x.type === "diagram" && x.id === id);
    if (b) return b as Extract<Block, { type: "diagram" }>;
  }
  return null;
}

export interface Cta { product: string; eyebrow: string; title: string; text: string; href: string; label: string; note?: string }

/** Contextual calls to action. Copy follows the existing product pages; every amount comes from settings. */
export function ctaFor(product: string, s: Settings): Cta | null {
  const money = (p: number) => fmtMoney(p, s.pricing.currency);
  switch (product) {
    case "free-lesson":
      return { product, eyebrow: "Free interactive lesson", title: "Your First Day at a Law Firm", text: "An interactive, 12-minute lesson set in a fictional firm: triage an inbox, check a letter, handle a phone call and get a personal competency report at the end.", href: "/first-day", label: "Try the free lesson", note: "No account is needed." };
    case "certification":
      return { product, eyebrow: "ALA Certified Legal Assistant", title: "Professional certification for legal assistants", text: "A practical programme for people who support solicitors and law firms in England and Wales, assessed through graded module assessments, law-firm simulations and a final examination.", href: "/qualification", label: "Explore the certification", note: `Certification ${money(s.pricing.certificationPence)}, paid once. ALA certification is a private professional credential: it is not a regulated qualification and does not confer solicitor or paralegal status.` };
    case "complete":
      return { product, eyebrow: "ALA Complete", title: "Certification with membership included", text: `The full programme and certification, plus ${s.pricing.completeIncludedMonths} months of ALA Membership and CPD access from the day you certify.`, href: "/pricing", label: "Compare enrolment options", note: `${money(s.pricing.completePence)}${s.pricing.completeInstalments > 1 ? `, or ${s.pricing.completeInstalments} interest-free monthly instalments` : ""}. ALA certification is a private professional credential, not a regulated qualification.` };
    case "membership":
      return { product, eyebrow: "ALA Membership", title: "Maintaining active certification", text: "Members who complete the required CPD units in each certification year hold Active ALA Certified status, which employers can check on the public verification page.", href: "/membership", label: "View membership options", note: `${money(s.pricing.monthlyPence)} a month or ${money(s.pricing.annualPence)} a year, for certified legal assistants.` };
    case "cpd":
      return { product, eyebrow: "CPD for certified legal assistants", title: "The annual CPD requirement", text: `Members complete ${s.cpd.unitsRequired} CPD units from the library in each certification year to keep Active ALA Certified status.`, href: "/membership", label: "How CPD works", note: `Included with ALA Membership: ${money(s.pricing.monthlyPence)} a month or ${money(s.pricing.annualPence)} a year.` };
    case "directory":
      return { product, eyebrow: "Professional directory", title: "Find a legal assistant", text: "Search legal assistants who support solicitors in England and Wales. You contact them through the Academy, and their personal contact details are never published.", href: "/directory", label: "Search the directory" };
  }
  return null;
}

/** The article's primary call to action: first product in products_json with a CTA, else the free lesson. */
export function primaryCta(a: Pick<ArticleRow, "products_json" | "format">, s: Settings): Cta | null {
  if (a.format === "announcement" || a.format === "briefing") return null;
  const products = parse<string[]>(a.products_json, []);
  for (const p of products) { const c = ctaFor(p, s); if (c) return c; }
  return ctaFor("free-lesson", s);
}

export const isLive = (a: Pick<ArticleRow, "status">) => LIVE_STATUSES.includes(a.status);

/** Display names for every filter value (used for the active-filter chips). */
export async function filterNames() {
  const [cats, tags, series] = await Promise.all([categories(), listTags(), listSeries()]);
  return {
    categories: Object.fromEntries(cats.map((c) => [c.id, c.name])),
    tags: Object.fromEntries(tags.map((t) => [t.id, t.name])),
    formats: Object.fromEntries(INSIGHT_FORMATS.map((f) => [f.id, f.name])),
    series: Object.fromEntries(series.map((s) => [s.id, s.name])),
  } as { categories: Record<string, string>; tags: Record<string, string>; formats: Record<string, string>; series: Record<string, string> };
}
