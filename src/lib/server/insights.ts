/**
 * ALA Insights: the editorial model shared by the public pages, the CMS, the SEO intelligence
 * tools and the agent API. Every write goes through here so revisions, the intent registry
 * (seo_pages), the change history and the internal link graph stay consistent.
 */
import { all, batch, first, run } from "./db";
import { newId, randomToken } from "./crypto";
import { audit } from "./security";
import { getEnv, appUrl } from "./env";
import { internalPath, renderArticle, slugify, type RenderedArticle } from "./insights-render";
import { DAY_MS } from "./time";

// ---------------------------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------------------------

export const INSIGHT_FORMATS = [
  { id: "article", name: "Article" },
  { id: "career-guide", name: "Career guide" },
  { id: "practical-guide", name: "Practical guide" },
  { id: "explainer", name: "Skills explainer" },
  { id: "technology-guide", name: "Technology guide" },
  { id: "interactive", name: "Interactive article" },
  { id: "analysis", name: "Industry analysis" },
  { id: "research", name: "Research report" },
  { id: "interview", name: "Interview" },
  { id: "collection", name: "Resource collection" },
  { id: "announcement", name: "Announcement" },
  { id: "briefing", name: "ALA Briefing edition" },
] as const;
export type InsightFormat = (typeof INSIGHT_FORMATS)[number]["id"];

export const INSIGHT_STATUSES = ["idea", "planned", "draft", "fact-check", "review", "approved", "scheduled", "published", "update-required", "archived"] as const;
export type InsightStatus = (typeof INSIGHT_STATUSES)[number];
export const STATUS_LABELS: Record<InsightStatus, string> = {
  idea: "Idea", planned: "Planned", draft: "Draft", "fact-check": "Fact-check required", review: "Editorial review",
  approved: "Approved", scheduled: "Scheduled", published: "Published", "update-required": "Update required", archived: "Archived",
};
/** Statuses whose article is publicly visible at /insights/<slug>. */
export const LIVE_STATUSES: InsightStatus[] = ["published", "update-required"];

export const SEARCH_INTENTS = ["informational", "commercial", "transactional", "navigational"] as const;
export type SearchIntent = (typeof SEARCH_INTENTS)[number];

export const PRODUCT_KEYS = ["free-lesson", "certification", "complete", "membership", "cpd", "directory", "simulations", "resources"] as const;

/** Default review intervals (days) by format; overridable per article and in settings. */
export const REVIEW_DAYS: Record<string, number> = {
  "technology-guide": 120, analysis: 180, research: 365, "career-guide": 270, "practical-guide": 365,
  explainer: 365, article: 270, interactive: 365, interview: 730, collection: 180, announcement: 0, briefing: 0,
};

/** Agent credential scopes. */
export const AGENT_SCOPES = ["read", "plan", "draft", "links", "media", "review", "publish", "analytics", "seo"] as const;
export type AgentScope = (typeof AGENT_SCOPES)[number];

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Slugs that would collide with routes or utility paths under /insights. */
const RESERVED = new Set(["rss", "feed", "search", "api", "preview", "page", "tag", "tags", "category", "categories", "author", "authors", "research", "img", "media", "index"]);

export function validSlug(s: string): string | null {
  if (!s || s.length < 3 || s.length > 90) return "The slug must be 3–90 characters.";
  if (!SLUG.test(s)) return "Use lower-case letters, digits and single hyphens only.";
  if (RESERVED.has(s)) return "That slug is reserved.";
  return null;
}

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

export interface ArticleRow {
  id: string; slug: string; title: string; dek: string | null; body_md: string; format: InsightFormat; category_id: string | null;
  series_id: string | null; status: InsightStatus; author_ids_json: string | null; reviewer_ids_json: string | null;
  featured_image_id: string | null; hero_layout: string | null; seo_title: string | null; seo_description: string | null;
  og_image_id: string | null; noindex: number; takeaways_json: string | null; sources_json: string | null;
  jurisdictions_json: string | null; competencies_json: string | null; modules_json: string | null; products_json: string | null;
  related_overrides_json: string | null; sponsor_json: string | null; research_json: string | null; interview_json: string | null;
  reading_minutes: number | null; word_count: number | null; published_at: number | null; substantive_update_at: number | null;
  scheduled_at: number | null; review_interval_days: number | null; next_review_at: number | null; check_exceptions_json: string | null;
  revision: number; preview_token: string | null; created_by: string | null; created_at: number; updated_at: number; archived_at: number | null;
}
export interface Source { id?: string; title: string; publisher?: string; url?: string; accessed?: string; note?: string }
export interface Sponsor { name: string; kind: "sponsored" | "partner" | "institutional"; disclosure: string; hosts?: string[] }

export interface CategoryRow { id: string; name: string; description: string | null; sort: number; archived: number }
export interface TagRow { id: string; name: string; description: string | null; status: string; merged_into: string | null }
export interface AuthorRow { id: string; name: string; kind: string; role_title: string | null; bio: string | null; expertise_json: string | null; links_json: string | null; image_id: string | null; verified_at: number | null; archived: number }
export interface SeoPageRow {
  id: string; url: string; title: string; page_type: string; source: string; article_id: string | null; primary_topic: string | null;
  primary_intent: string | null; primary_query: string | null; related_queries_json: string | null; secondary_intents_json: string | null;
  audience: string | null; entities_json: string | null; cluster_id: string | null; cornerstone_page_id: string | null; is_cornerstone: number;
  purpose: string | null; products_json: string | null; modules_json: string | null; scope: string | null; exclusions: string | null;
  status: string; indexable: number; last_review_at: number | null; created_at: number; updated_at: number;
}

export const parse = <T>(s: string | null | undefined, fallback: T): T => {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
};
export const articleUrl = (slug: string) => `/insights/${slug}`;
export const articlePageId = (articleId: string) => `article:${articleId}`;
export const staticPageId = (path: string) => `page:${path}`;

// ---------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------

export const getArticle = (id: string) => first<ArticleRow>("SELECT * FROM ins_articles WHERE id = ?", id);
export const getArticleBySlug = (slug: string) => first<ArticleRow>("SELECT * FROM ins_articles WHERE slug = ?", slug);

/** The article a public request for /insights/<slug> should show, or a redirect target. */
export async function resolvePublic(slug: string, previewToken?: string | null): Promise<{ article: ArticleRow; preview: boolean } | { redirect: string } | null> {
  const a = await getArticleBySlug(slug);
  if (a) {
    if (LIVE_STATUSES.includes(a.status)) return { article: a, preview: false };
    if (previewToken && a.preview_token && previewToken === a.preview_token) return { article: a, preview: true };
    if (a.status !== "archived") return null;
  }
  // Follow at most one hop through approved redirects (chains are reported by the audit).
  const r = await first<{ to_slug: string }>("SELECT to_slug FROM ins_redirects WHERE from_slug = ?", slug);
  if (r) return { redirect: articleUrl(r.to_slug) };
  return null;
}

export async function tagsFor(articleId: string) {
  return all<TagRow>("SELECT t.* FROM ins_article_tags at JOIN ins_tags t ON t.id = at.tag_id WHERE at.article_id = ? ORDER BY t.name", articleId);
}
export const listCategories = () => all<CategoryRow>("SELECT * FROM ins_categories WHERE archived = 0 ORDER BY sort, name");
export const listTags = (includeArchived = false) => all<TagRow>(`SELECT * FROM ins_tags ${includeArchived ? "" : "WHERE status = 'active'"} ORDER BY name`);
export const listSeries = () => all<{ id: string; name: string; description: string | null }>("SELECT * FROM ins_series WHERE archived = 0 ORDER BY name");
export const listAuthors = () => all<AuthorRow>("SELECT * FROM ins_authors WHERE archived = 0 ORDER BY kind = 'team' DESC, name");

export async function authorsFor(a: ArticleRow): Promise<AuthorRow[]> {
  const ids = parse<string[]>(a.author_ids_json, []);
  const list = ids.length ? ids : ["editorial-team"];
  const rows = await all<AuthorRow>(`SELECT * FROM ins_authors WHERE id IN (${list.map(() => "?").join(",")})`, ...list);
  return list.map((id) => rows.find((r) => r.id === id)).filter(Boolean) as AuthorRow[];
}

export interface ListQuery {
  q?: string; category?: string; tags?: string[]; format?: string; series?: string;
  sort?: "newest" | "oldest" | "updated" | "popular" | "relevance"; page?: number; perPage?: number;
}
export interface ListedArticle {
  id: string; slug: string; title: string; dek: string | null; format: string; category_id: string | null; series_id: string | null;
  featured_image_id: string | null; reading_minutes: number | null; published_at: number | null; substantive_update_at: number | null; score?: number;
}

/**
 * Published articles for the public library. Search is a deterministic weighted match over
 * title, standfirst, tags and body (no external index). "popular" uses real roll-up views
 * from the last 90 days only.
 */
export async function listPublished(q: ListQuery): Promise<{ items: ListedArticle[]; total: number }> {
  const where: string[] = [`a.status IN ('published','update-required')`];
  if (q.category) where.push("a.category_id = ?");
  if (q.format) where.push("a.format = ?");
  if (q.series) where.push("a.series_id = ?");
  for (const _t of q.tags ?? []) where.push("EXISTS (SELECT 1 FROM ins_article_tags x WHERE x.article_id = a.id AND x.tag_id = ?)");
  const terms = (q.q ?? "").toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 1).slice(0, 8) ?? [];
  let scoreSql = "0";
  if (terms.length) {
    const parts: string[] = [];
    for (const _t of terms) {
      parts.push(`(CASE WHEN lower(a.title) LIKE ? THEN 6 ELSE 0 END + CASE WHEN lower(coalesce(a.dek,'')) LIKE ? THEN 3 ELSE 0 END + CASE WHEN EXISTS (SELECT 1 FROM ins_article_tags y JOIN ins_tags tt ON tt.id = y.tag_id WHERE y.article_id = a.id AND lower(tt.name) LIKE ?) THEN 3 ELSE 0 END + CASE WHEN lower(a.body_md) LIKE ? THEN 1 ELSE 0 END)`);
    }
    scoreSql = parts.join(" + ");
    where.push(`(${scoreSql}) > 0`);
  }
  // Build params in SQL order: score (select) then where (incl. repeated score).
  const scoreParams = terms.flatMap((t) => { const l = `%${t}%`; return [l, l, l, l]; });
  const whereParams: unknown[] = [];
  if (q.category) whereParams.push(q.category);
  if (q.format) whereParams.push(q.format);
  if (q.series) whereParams.push(q.series);
  for (const t of q.tags ?? []) whereParams.push(t);
  if (terms.length) whereParams.push(...scoreParams);

  const sort = q.sort ?? (terms.length ? "relevance" : "newest");
  const order = {
    newest: "a.published_at DESC",
    oldest: "a.published_at ASC",
    updated: "COALESCE(a.substantive_update_at, a.published_at) DESC",
    popular: "views DESC, a.published_at DESC",
    relevance: terms.length ? "score DESC, a.published_at DESC" : "a.published_at DESC",
  }[sort];
  const perPage = Math.min(48, Math.max(1, q.perPage ?? 12));
  const page = Math.max(1, q.page ?? 1);
  const since = new Date(Date.now() - 90 * DAY_MS).toISOString().slice(0, 10);
  const from = `FROM ins_articles a WHERE ${where.join(" AND ")}`;
  const total = (await first<{ n: number }>(`SELECT COUNT(*) AS n ${from}`, ...whereParams))?.n ?? 0;
  const items = await all<ListedArticle & { views: number }>(
    `SELECT a.id, a.slug, a.title, a.dek, a.format, a.category_id, a.series_id, a.featured_image_id, a.reading_minutes, a.published_at, a.substantive_update_at,
            ${scoreSql} AS score,
            (SELECT COALESCE(SUM(d.views),0) FROM ins_daily d WHERE d.article_id = a.id AND d.day >= ?) AS views
     ${from} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...scoreParams, since, ...whereParams, perPage, (page - 1) * perPage,
  );
  return { items, total };
}

// ---------------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------------

export class InsightError extends Error { constructor(message: string, public status = 400) { super(message); } }

export interface ArticleInput {
  slug?: string; title?: string; dek?: string | null; body_md?: string; format?: string; category_id?: string | null; series_id?: string | null;
  status?: InsightStatus; author_ids?: string[]; reviewer_ids?: string[]; featured_image_id?: string | null; hero_layout?: string | null;
  seo_title?: string | null; seo_description?: string | null; og_image_id?: string | null; noindex?: boolean;
  takeaways?: string[]; sources?: Source[]; jurisdictions?: string[]; competencies?: string[]; modules?: string[]; products?: string[];
  related_overrides?: string[]; sponsor?: Sponsor | null; research?: unknown; interview?: unknown; tags?: string[];
  scheduled_at?: number | null; review_interval_days?: number | null; check_exceptions?: Record<string, string>;
  /** Mark this save as a substantive update (changes the date readers see). */
  substantive?: boolean;
  revision_note?: string;
}

const JSON_FIELDS: [keyof ArticleInput, keyof ArticleRow][] = [
  ["author_ids", "author_ids_json"], ["reviewer_ids", "reviewer_ids_json"], ["takeaways", "takeaways_json"], ["sources", "sources_json"],
  ["jurisdictions", "jurisdictions_json"], ["competencies", "competencies_json"], ["modules", "modules_json"], ["products", "products_json"],
  ["related_overrides", "related_overrides_json"], ["sponsor", "sponsor_json"], ["research", "research_json"], ["interview", "interview_json"],
  ["check_exceptions", "check_exceptions_json"],
];
const PLAIN_FIELDS: (keyof ArticleInput & keyof ArticleRow)[] = [
  "title", "dek", "body_md", "format", "category_id", "series_id", "featured_image_id", "hero_layout", "seo_title", "seo_description",
  "og_image_id", "scheduled_at", "review_interval_days",
];

/** Origins treated as internal when extracting links. */
export function siteOrigins(): string[] {
  const env = getEnv();
  const o = new Set<string>(["https://academyoflegalassistants.com", "https://www.academyoflegalassistants.com"]);
  if (env.APP_URL) o.add(env.APP_URL.replace(/\/$/, ""));
  return [...o];
}

export function renderFor(a: Pick<ArticleRow, "body_md" | "sponsor_json">): RenderedArticle {
  const sponsor = parse<Sponsor | null>(a.sponsor_json, null);
  return renderArticle(a.body_md, { siteOrigins: siteOrigins(), sponsoredHosts: sponsor?.hosts ?? [] });
}

/**
 * For public pages: links to Insights articles that are not live (drafts, held or withdrawn) are shown as
 * plain text instead of leading to a 404. The publish checks still warn about them in the CMS.
 */
export async function unlinkUnpublished(r: RenderedArticle): Promise<RenderedArticle> {
  const target = (href: string) => /^\/insights\/([a-z0-9-]+)\/?$/.exec(href)?.[1] ?? null;
  const slugs = [...new Set(r.links.filter((l) => !l.external).map((l) => target(l.href)).filter((x): x is string => !!x))];
  if (!slugs.length) return r;
  const q = slugs.map(() => "?").join(",");
  const live = new Set([
    ...(await all<{ slug: string }>(`SELECT slug FROM ins_articles WHERE status IN (${LIVE_STATUSES.map(() => "?").join(",")}) AND slug IN (${q})`, ...LIVE_STATUSES, ...slugs)).map((x) => x.slug),
    ...(await all<{ slug: string }>(`SELECT from_slug AS slug FROM ins_redirects WHERE from_slug IN (${q})`, ...slugs)).map((x) => x.slug), // renamed articles redirect
  ]);
  const dead = new Set(r.links.filter((l) => { const t = !l.external && target(l.href); return t && !live.has(t); }).map((l) => l.index));
  if (!dead.size) return r;
  const segments = r.segments.map((sg) => sg.type !== "html" ? sg : { ...sg, html: sg.html.replace(/<a href="[^"]*" data-ins-link="(\d+)"[^>]*>([\s\S]*?)<\/a>/g, (m, i, text) => (dead.has(Number(i)) ? text : m)) });
  return { ...r, segments, links: r.links.filter((l) => !dead.has(l.index)) };
}

/**
 * Create or update an article. Records a revision, keeps seo_pages in step and recaptures
 * the article's outbound links. Status changes to published/scheduled must go through
 * `publishArticle` (which runs the mandatory checks); this function refuses them.
 */
export async function saveArticle(id: string | null, input: ArticleInput, actor: string): Promise<ArticleRow> {
  const t = Date.now();
  const existing = id ? await getArticle(id) : null;
  if (id && !existing) throw new InsightError("Article not found", 404);
  if (input.status && ["published", "scheduled"].includes(input.status) && input.status !== existing?.status)
    throw new InsightError("Use the publish action, which runs the pre-publication checks.");

  let slug = existing?.slug ?? "";
  if (input.slug !== undefined && input.slug !== slug) {
    const s = input.slug.trim();
    const err = validSlug(s);
    if (err) throw new InsightError(err);
    if (existing && LIVE_STATUSES.includes(existing.status)) throw new InsightError("A published article's slug changes only through an approved redirect (changeSlug).");
    if (await first("SELECT 1 FROM ins_articles WHERE slug = ? AND id != ?", s, id ?? "")) throw new InsightError("Another article already uses that slug.");
    if (await first("SELECT 1 FROM ins_redirects WHERE from_slug = ?", s)) throw new InsightError("That slug redirects to another article.");
    slug = s;
  }
  if (!existing && !slug) slug = slugify(input.title ?? "") || `draft-${t}`;
  if (!existing && (await getArticleBySlug(slug))) throw new InsightError("Another article already uses that slug.");
  if (input.format && !INSIGHT_FORMATS.some((f) => f.id === input.format)) throw new InsightError("Unknown format");
  if (input.status && !INSIGHT_STATUSES.includes(input.status)) throw new InsightError("Unknown status");
  if (input.category_id && !(await first("SELECT 1 FROM ins_categories WHERE id = ?", input.category_id))) throw new InsightError("Unknown category");
  if (input.title !== undefined && input.title.trim().length < 5) throw new InsightError("The title is too short.");

  const row: Record<string, unknown> = existing ? { ...existing } : {
    id: newId("ins_"), slug, title: input.title ?? "Untitled", body_md: "", format: "article", status: "idea", noindex: 0, revision: 0,
    author_ids_json: JSON.stringify(["editorial-team"]), created_by: actor, created_at: t,
  };
  row.slug = slug;
  for (const f of PLAIN_FIELDS) if (input[f] !== undefined) row[f] = input[f] as unknown;
  for (const [k, col] of JSON_FIELDS) if (input[k] !== undefined) row[col] = input[k] === null ? null : JSON.stringify(input[k]);
  if (input.noindex !== undefined) row.noindex = input.noindex ? 1 : 0;
  if (input.status) row.status = input.status;
  if (input.status === "archived" && !existing?.archived_at) row.archived_at = t;
  const rendered = renderArticle(String(row.body_md ?? ""), { siteOrigins: siteOrigins() });
  row.word_count = rendered.words;
  row.reading_minutes = rendered.readingMinutes;
  if (input.substantive && existing && LIVE_STATUSES.includes(existing.status)) row.substantive_update_at = t;
  const interval = (row.review_interval_days as number | null) ?? REVIEW_DAYS[String(row.format)] ?? 365;
  if (interval > 0 && row.published_at && input.substantive) row.next_review_at = t + interval * DAY_MS;
  row.revision = Number(row.revision ?? 0) + 1;
  row.updated_at = t;

  const cols = Object.keys(row).filter((k) => k !== "id");
  if (existing) {
    await run(`UPDATE ins_articles SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, ...cols.map((c) => row[c] ?? null), row.id);
  } else {
    const all_ = ["id", ...cols];
    await run(`INSERT INTO ins_articles (${all_.join(",")}) VALUES (${all_.map(() => "?").join(",")})`, ...all_.map((c) => row[c] ?? null));
  }
  if (input.tags) await setTags(String(row.id), input.tags);
  const saved = (await getArticle(String(row.id)))!;
  await snapshot(saved, actor, !!input.substantive, input.revision_note ?? null);
  await syncArticlePage(saved, existing, actor);
  await captureArticleLinks(saved, rendered);
  await audit(actor.startsWith("agent:") ? null : actor, existing ? "insights.article_updated" : "insights.article_created", saved.id, { slug: saved.slug, revision: saved.revision, by: actor });
  return saved;
}

async function setTags(articleId: string, tagIds: string[]) {
  const ids = [...new Set(tagIds.map((x) => x.trim()).filter(Boolean))];
  // Merged tags resolve to their target so semantically equivalent tags are not duplicated.
  const resolved: string[] = [];
  for (const id of ids) {
    const tag = await first<TagRow>("SELECT * FROM ins_tags WHERE id = ?", id);
    if (!tag) throw new InsightError(`Unknown tag: ${id}`);
    resolved.push(tag.status === "merged" && tag.merged_into ? tag.merged_into : tag.id);
  }
  await batch([
    ["DELETE FROM ins_article_tags WHERE article_id = ?", articleId],
    ...[...new Set(resolved)].map((t) => ["INSERT OR IGNORE INTO ins_article_tags (article_id, tag_id) VALUES (?, ?)", articleId, t] as [string, ...unknown[]]),
  ]);
}

async function snapshot(a: ArticleRow, actor: string, substantive: boolean, note: string | null) {
  const tags = (await tagsFor(a.id)).map((t) => t.id);
  await run(
    "INSERT OR IGNORE INTO ins_revisions (id, article_id, revision, snapshot_json, substantive, note, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    newId("rev_"), a.id, a.revision, JSON.stringify({ ...a, tags }), substantive ? 1 : 0, note, actor, Date.now(),
  );
}

export async function revisions(articleId: string) {
  return all<{ id: string; revision: number; substantive: number; note: string | null; actor: string | null; created_at: number }>(
    "SELECT id, revision, substantive, note, actor, created_at FROM ins_revisions WHERE article_id = ? ORDER BY revision DESC", articleId);
}

/** Record a field change in the SEO history (used for registry fields and canonical changes). */
export async function recordSeoChange(pageId: string, field: string, before: unknown, after: unknown, actor: string | null) {
  const b = before == null ? null : typeof before === "string" ? before : JSON.stringify(before);
  const a = after == null ? null : typeof after === "string" ? after : JSON.stringify(after);
  if (b === a) return;
  await run("INSERT INTO seo_changes (page_id, field, before_value, after_value, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)", pageId, field, b, a, actor, Date.now());
}

/** Keep the article's seo_pages record (its search-intent ownership entry) in step with the article. */
async function syncArticlePage(a: ArticleRow, before: ArticleRow | null, actor: string) {
  const pid = articlePageId(a.id);
  const t = Date.now();
  const status = LIVE_STATUSES.includes(a.status) ? "live" : a.status === "archived" ? "archived" : ["idea", "planned"].includes(a.status) ? "planned" : "draft";
  const cur = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ?", pid);
  if (!cur) {
    await run(
      `INSERT INTO seo_pages (id, url, title, page_type, source, article_id, purpose, products_json, modules_json, status, indexable, created_at, updated_at)
       VALUES (?, ?, ?, 'article', 'article', ?, 'informational', ?, ?, ?, ?, ?, ?)`,
      pid, articleUrl(a.slug), a.title, a.id, a.products_json, a.modules_json, status, a.noindex ? 0 : 1, t, t,
    );
  } else {
    await run("UPDATE seo_pages SET url = ?, title = ?, products_json = ?, modules_json = ?, status = ?, indexable = ?, updated_at = ? WHERE id = ?",
      articleUrl(a.slug), a.title, a.products_json, a.modules_json, status, a.noindex ? 0 : 1, t, pid);
  }
  if (before) {
    await recordSeoChange(pid, "title", before.title, a.title, actor);
    await recordSeoChange(pid, "seo_title", before.seo_title, a.seo_title, actor);
    await recordSeoChange(pid, "seo_description", before.seo_description, a.seo_description, actor);
    await recordSeoChange(pid, "status", before.status, a.status, actor);
    await recordSeoChange(pid, "noindex", before.noindex, a.noindex, actor);
  }
}

/** Update the registry fields of any page (article or static). Records the history. */
export async function updateSeoPage(pageId: string, patch: Partial<Omit<SeoPageRow, "id" | "created_at" | "updated_at" | "source" | "article_id">>, actor: string) {
  const cur = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ?", pageId);
  if (!cur) throw new InsightError("Page not found in the registry", 404);
  if (patch.primary_intent && !(SEARCH_INTENTS as readonly string[]).includes(patch.primary_intent)) throw new InsightError("Unknown intent");
  const allowed = ["title", "page_type", "primary_topic", "primary_intent", "primary_query", "related_queries_json", "secondary_intents_json", "audience", "entities_json", "cluster_id", "cornerstone_page_id", "is_cornerstone", "purpose", "products_json", "modules_json", "scope", "exclusions", "status", "indexable", "last_review_at"] as const;
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const k of allowed) {
    if (patch[k] === undefined) continue;
    sets.push(`${k} = ?`); vals.push(patch[k]);
    await recordSeoChange(pageId, k, cur[k], patch[k], actor);
  }
  if (!sets.length) return cur;
  await run(`UPDATE seo_pages SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`, ...vals, Date.now(), pageId);
  return (await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ?", pageId))!;
}

// ---------------------------------------------------------------------------------------------
// Internal link graph capture
// ---------------------------------------------------------------------------------------------

/** Find the registry page for a path (article or static), if any. */
export async function pageForPath(path: string): Promise<SeoPageRow | null> {
  return first<SeoPageRow>("SELECT * FROM seo_pages WHERE url = ?", path);
}

/**
 * Replace the recorded outbound links of an article with what its body actually renders, plus
 * the template links the article page adds (cornerstone, related, CTA) when supplied.
 * Link types are classified against the registry.
 */
export async function captureArticleLinks(a: ArticleRow, rendered?: RenderedArticle, templateLinks?: { href: string; text: string; location: string }[]) {
  const r = rendered ?? renderFor(a);
  if (!templateLinks) templateLinks = LIVE_STATUSES.includes(a.status) ? await (await import("./insights-related")).templateLinksFor(a) : [];
  const src = articlePageId(a.id);
  const me = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ?", src);
  const t = Date.now();
  const rows: [string, ...unknown[]][] = [["DELETE FROM seo_links WHERE source_page_id = ?", src]];
  const items = [
    ...r.links.filter((l) => !l.external).map((l) => ({ href: l.href, text: l.text, location: "body" })),
    ...templateLinks.map((l) => ({ href: internalPath(l.href, siteOrigins()) ?? "", text: l.text, location: l.location })).filter((l) => l.href),
  ];
  for (const l of items) {
    const dest = await pageForPath(l.href.split("?")[0]);
    const type = classifyLink(me, dest, l.location);
    rows.push([
      "INSERT INTO seo_links (source_page_id, source_url, dest_url, dest_page_id, anchor, location, link_type, dest_status, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      src, articleUrl(a.slug), l.href, dest?.id ?? null, l.text.slice(0, 200), l.location, type, dest ? (dest.status === "live" ? "ok" : dest.status === "archived" ? "archived" : "unpublished") : null, t,
    ]);
  }
  await batch(rows);
}

export function classifyLink(src: SeoPageRow | null, dest: SeoPageRow | null, location: string): string {
  if (location === "cta") return "cta";
  if (location === "nav" || location === "footer") return "navigational";
  if (location === "related") return "related";
  if (!dest) return "contextual";
  if (dest.page_type === "commercial") return "commercial";
  if (dest.page_type === "educational") return "educational";
  if (src && dest.id === src.cornerstone_page_id) return "cornerstone";
  if (src && src.is_cornerstone && dest.cornerstone_page_id === src.id) return "supporting";
  if (src?.cluster_id && dest.cluster_id && src.cluster_id !== dest.cluster_id) return "cross-cluster";
  return "contextual";
}

// ---------------------------------------------------------------------------------------------
// Publishing
// ---------------------------------------------------------------------------------------------

/** Change a published article's slug: requires an administrator and records a permanent redirect. */
export async function changeSlug(articleId: string, newSlug: string, reason: string, adminId: string) {
  const a = await getArticle(articleId);
  if (!a) throw new InsightError("Article not found", 404);
  const err = validSlug(newSlug);
  if (err) throw new InsightError(err);
  if (await getArticleBySlug(newSlug)) throw new InsightError("Another article already uses that slug.");
  const t = Date.now();
  await batch([
    ["UPDATE ins_articles SET slug = ?, updated_at = ? WHERE id = ?", newSlug, t, a.id],
    ["INSERT OR REPLACE INTO ins_redirects (from_slug, to_slug, reason, approved_by, created_at) VALUES (?, ?, ?, ?, ?)", a.slug, newSlug, reason, adminId, t],
    // Collapse chains: anything that pointed at the old slug now points at the new one.
    ["UPDATE ins_redirects SET to_slug = ? WHERE to_slug = ?", newSlug, a.slug],
    ["UPDATE seo_pages SET url = ?, updated_at = ? WHERE id = ?", articleUrl(newSlug), t, articlePageId(a.id)],
  ]);
  await recordSeoChange(articlePageId(a.id), "url", articleUrl(a.slug), articleUrl(newSlug), adminId);
  await audit(adminId, "insights.slug_changed", a.id, { from: a.slug, to: newSlug, reason });
}

export function ensurePreviewToken(a: ArticleRow): Promise<string> {
  if (a.preview_token) return Promise.resolve(a.preview_token);
  const tok = randomToken(18);
  return run("UPDATE ins_articles SET preview_token = ? WHERE id = ?", tok, a.id).then(() => tok);
}

export const previewUrl = (a: ArticleRow, token: string) => appUrl(`${articleUrl(a.slug)}?preview=${encodeURIComponent(token)}`);
