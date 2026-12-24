/**
 * Internal link graph beyond article bodies: static page link capture (crawled over HTTP by the
 * CLI, or by the admin "crawl now" action), the deterministic link recommendation engine, the
 * mandatory bidirectional linking workflow run when an article is published, and link amendments.
 *
 * Nothing here edits a published article without an amendment record. Amendments are applied
 * automatically only when settings.insights.linkAmendments is "direct"; applying always goes
 * through saveArticle, so every change is a new revision.
 */
import { all, batch, first, run } from "./db";
import { audit } from "./security";
import { getSettings } from "./settings";
import { newId } from "./crypto";
import {
  articlePageId, articleUrl, classifyLink, getArticle, LIVE_STATUSES, parse, renderFor, saveArticle, siteOrigins,
  type ArticleRow, type SeoPageRow,
} from "./insights";
import { idf, plainFromMarkdown, tfidf, tokens } from "../engine/text";
import {
  anchorCandidates, applyFindReplace, auditActor, bestHeading, chooseAnchor, extractLinks, linkPhrases, proposeLinkInsertion, scoreCandidate,
  type PageProfile,
} from "../engine/seo-graph";

// ---------------------------------------------------------------------------------------------
// Destination status
// ---------------------------------------------------------------------------------------------

/**
 * Routes that exist in code but are not registry pages (utility, account and transactional pages).
 * A link to one of these is not "broken". Keep in step with src/pages.
 */
export const KNOWN_ROUTES: RegExp[] = [
  /^\/$/, /^\/(login|register|pricing|first-day|qualification|curriculum|learning-experience|get-matched|membership|directory|about|contact|faq|privacy|terms|cookies|accessibility|partnerships|affiliates|insights|cpd|verify|status|support|help|search|sitemap|complaints|refunds|modern-slavery|safeguarding|editorial-policy)$/,
  /^\/curriculum\/[a-z0-9-]+$/, /^\/directory\/[a-z0-9-]+$/, /^\/partners\/[a-z0-9-]+$/, /^\/verify\/[A-Za-z0-9-]+$/, /^\/legal\/[a-z0-9-]+$/,
  /^\/(dashboard|learn|account|profile|checkout|affiliate|partner|auth|admin)(\/.*)?$/, /^\/r\/[A-Za-z0-9]+/, /^\/insights\/(rss|feed|briefing|search)(\.xml)?$/,
];

export type DestStatus = "ok" | "missing" | "redirect" | "unpublished" | "archived" | "noncanonical";

type Resolved = { page: SeoPageRow | null; status: DestStatus; redirectTo?: string };

/** Pure resolution against preloaded registry pages and redirects (no queries: cheap in a Worker). */
function resolveWith(path: string, pages: Map<string, SeoPageRow>, redirects: Map<string, string>): Resolved {
  const p = path.split("?")[0];
  const page = pages.get(p);
  if (page) {
    const status: DestStatus = page.status === "live" ? "ok" : page.status === "archived" ? "archived" : page.status === "redirected" ? "redirect" : "unpublished";
    return { page, status };
  }
  const m = /^\/insights\/([a-z0-9-]+)$/.exec(p);
  if (m) {
    const to = redirects.get(m[1]);
    if (to) return { page: pages.get(articleUrl(to)) ?? null, status: "redirect", redirectTo: articleUrl(to) };
    if (["rss", "feed", "briefing", "search"].includes(m[1])) return { page: null, status: "ok" };
    return { page: null, status: "missing" };
  }
  return { page: null, status: KNOWN_ROUTES.some((re) => re.test(p)) ? "ok" : "missing" };
}

/** Load the registry and redirects once (2 queries) and resolve any number of paths in memory. */
export async function destResolver() {
  const pages = new Map((await all<SeoPageRow>("SELECT * FROM seo_pages")).map((r) => [r.url, r]));
  const redirects = new Map((await all<{ from_slug: string; to_slug: string }>("SELECT from_slug, to_slug FROM ins_redirects")).map((r) => [r.from_slug, r.to_slug]));
  return { pages, resolve: (path: string) => resolveWith(path, pages, redirects) };
}

/** Resolve a destination path against the registry, articles, redirects and known routes. */
export async function resolveDest(path: string): Promise<Resolved> {
  const p = path.split("?")[0];
  const page = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE url = ?", p);
  const pages = new Map(page ? [[p, page]] : []);
  const m = /^\/insights\/([a-z0-9-]+)$/.exec(p);
  const redirects = new Map<string, string>();
  if (!page && m) {
    const r = await first<{ to_slug: string }>("SELECT to_slug FROM ins_redirects WHERE from_slug = ?", m[1]);
    if (r) {
      redirects.set(m[1], r.to_slug);
      const target = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE url = ?", articleUrl(r.to_slug));
      if (target) pages.set(target.url, target);
    }
  }
  return resolveWith(p, pages, redirects);
}

// ---------------------------------------------------------------------------------------------
// Static page capture
// ---------------------------------------------------------------------------------------------

export interface CapturedLink { href: string; text?: string; location?: string; noncanonical?: boolean; httpStatus?: number }

/**
 * Replace the recorded links of a static (code) page. Only pages in the registry are recorded.
 * `observed` carries HTTP statuses the crawler saw for destinations (404 → missing, 3xx → redirect).
 */
export async function recordStaticLinks(url: string, links: CapturedLink[], observed: Record<string, number> = {}, resolver?: Awaited<ReturnType<typeof destResolver>>) {
  const r = resolver ?? (await destResolver());
  const page = r.pages.get(url) ?? null;
  if (!page) return { recorded: 0, skipped: "not in registry" };
  if (page.source === "article") return { recorded: 0, skipped: "article pages are captured from their body" };
  const t = Date.now();
  const rows: [string, ...unknown[]][] = [["DELETE FROM seo_links WHERE source_page_id = ?", page.id]];
  for (const l of links.slice(0, 400)) {
    const href = String(l.href ?? "").slice(0, 300);
    if (!href.startsWith("/")) continue;
    const location = ["body", "nav", "footer", "header", "related", "cta", "sidebar"].includes(String(l.location)) ? String(l.location) : "body";
    const loc = location === "header" ? "nav" : location;
    const dest = r.resolve(href);
    let status: string = dest.status;
    const http = observed[href] ?? l.httpStatus;
    if (http === 404 || http === 410) status = "missing";
    else if (http && http >= 300 && http < 400) status = "redirect";
    else if (http && http >= 200 && http < 300 && status === "missing") status = "ok";
    if (l.noncanonical && status === "ok") status = "noncanonical";
    rows.push([
      "INSERT INTO seo_links (source_page_id, source_url, dest_url, dest_page_id, anchor, location, link_type, dest_status, validated_at, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      page.id, page.url, href, dest.page?.id ?? null, String(l.text ?? "").slice(0, 200), loc, classifyLink(page, dest.page, loc), status, http ? t : null, t,
    ]);
  }
  await batch(rows);
  return { recorded: rows.length - 1 };
}

/**
 * Crawl static registry pages from the running site and record their links. Used by the admin
 * "crawl now" action (same-origin fetch from the Worker, hard-capped) — the CLI `crawl` command does
 * the same over HTTP without limits. Returns per-page results.
 */
export async function crawlStatic(origin: string, opts: { limit?: number; timeoutMs?: number; budgetMs?: number; headers?: Record<string, string> } = {}) {
  const limit = Math.min(opts.limit ?? 25, 60);
  const pages = await all<{ url: string }>("SELECT url FROM seo_pages WHERE source IN ('static') AND status = 'live' ORDER BY url LIMIT ?", limit);
  const started = Date.now();
  const results: { url: string; status: number | string; links: number }[] = [];
  const origins = [origin, ...siteOrigins()];
  for (const p of pages) {
    if (Date.now() - started > (opts.budgetMs ?? 20_000)) { results.push({ url: p.url, status: "skipped (time budget)", links: 0 }); continue; }
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 5000);
      const r = await fetch(new URL(p.url, origin), { signal: ctl.signal, redirect: "manual", headers: { "user-agent": "ALA-link-audit/1.0 (internal crawler)", ...(opts.headers ?? {}) } });
      clearTimeout(timer);
      if (r.status !== 200) { results.push({ url: p.url, status: r.status, links: 0 }); continue; }
      const html = await r.text();
      const { links } = extractLinks(html, origins);
      const res = await recordStaticLinks(p.url, links);
      results.push({ url: p.url, status: 200, links: res.recorded });
    } catch (e) {
      results.push({ url: p.url, status: e instanceof Error ? e.name : "error", links: 0 });
    }
  }
  return results;
}

// ---------------------------------------------------------------------------------------------
// Profiles and recommendations
// ---------------------------------------------------------------------------------------------

interface Built { profiles: Map<string, PageProfile>; articles: Map<string, ArticleRow>; texts: Map<string, string> }

/** Term profiles for every live page (and optionally extra non-live article pages). */
// Per-isolate token memo for page profiles (keyed by page and article updated_at).
const profileTokens = new Map<string, { k: string; toks: string[] }>();

async function buildProfiles(extraIds: string[] = []): Promise<Built> {
  const pages = await all<SeoPageRow>(
    `SELECT * FROM seo_pages WHERE (status = 'live' AND indexable = 1) ${extraIds.length ? `OR id IN (${extraIds.map(() => "?").join(",")})` : ""} LIMIT 500`, ...extraIds);
  const artIds = pages.filter((p) => p.article_id).map((p) => p.article_id!) as string[];
  const arts = artIds.length ? await all<ArticleRow>(`SELECT * FROM ins_articles WHERE id IN (${artIds.map(() => "?").join(",")})`, ...artIds) : [];
  const articles = new Map(arts.map((a) => [a.id, a]));
  const docs = new Map<string, string[]>();
  const texts = new Map<string, string>();
  for (const p of pages) {
    const a = p.article_id ? articles.get(p.article_id) : null;
    if (a) texts.set(p.id, a.body_md);
    const k = `${p.updated_at}:${a?.updated_at ?? 0}`;
    const memo = profileTokens.get(p.id);
    if (memo && memo.k === k) { docs.set(p.id, memo.toks); continue; }
    const queries = [p.primary_query, ...parse<string[]>(p.related_queries_json, [])].filter(Boolean) as string[];
    const entities = parse<string[]>(p.entities_json, []);
    const body = a ? plainFromMarkdown(a.body_md).slice(0, 12000) : "";
    // Titles, queries and entities are weighted by repetition; article text adds depth.
    const text = [p.title, p.title, ...queries, ...queries, ...entities, p.primary_topic ?? "", p.scope ?? "", a?.dek ?? "", body].join(" ");
    const toks = tokens(text);
    if (profileTokens.size > 2000) profileTokens.clear();
    profileTokens.set(p.id, { k, toks });
    docs.set(p.id, toks);
  }
  const w = idf([...docs.values()]);
  const profiles = new Map<string, PageProfile>();
  for (const p of pages) {
    profiles.set(p.id, {
      id: p.id, url: p.url, title: p.title, pageType: p.page_type, status: p.status, clusterId: p.cluster_id, cornerstoneId: p.cornerstone_page_id,
      isCornerstone: !!p.is_cornerstone, queries: [p.primary_query, ...parse<string[]>(p.related_queries_json, [])].filter(Boolean) as string[],
      entities: parse<string[]>(p.entities_json, []), products: parse<string[]>(p.products_json, []), modules: parse<string[]>(p.modules_json, []),
      vec: tfidf(docs.get(p.id)!, w), source: p.source,
    });
  }
  return { profiles, articles, texts };
}

export const REC_MIN_SCORE = 0.28;
export const RECS_PER_SOURCE = 5;

export interface Rec { id: string; source: string; dest: string; score: number; kind: string; anchor: string | null; hint: string | null; reason: string }

const recId = (src: string, dst: string) => `rec:${src}>${dst}`.slice(0, 300);

/** Writer-suggested inbound links from the article's brief (`inboundOpportunities`), resolved to registry pages. */
export interface BriefInbound { url: string; anchor: string | null; why: string | null; sourceId: string | null }
export async function briefInbound(articleId: string): Promise<BriefInbound[]> {
  const row = await first<{ brief_json: string }>("SELECT brief_json FROM ins_briefs WHERE article_id = ? ORDER BY updated_at DESC LIMIT 1", articleId);
  const brief = parse<{ inboundOpportunities?: unknown }>(row?.brief_json ?? null, {});
  const opps = Array.isArray(brief?.inboundOpportunities) ? (brief.inboundOpportunities as unknown[]) : [];
  const out: BriefInbound[] = [];
  for (const o of opps.slice(0, 20)) {
    if (!o || typeof o !== "object") continue;
    const r = o as { url?: unknown; anchor?: unknown; why?: unknown };
    if (typeof r.url !== "string" || !r.url.startsWith("/")) continue;
    const url = r.url.split(/[?#]/)[0].replace(/\/+$/, "").toLowerCase() || "/";
    const pg = await first<{ id: string }>("SELECT id FROM seo_pages WHERE url = ?", url);
    out.push({ url, anchor: typeof r.anchor === "string" ? r.anchor.slice(0, 120) : null, why: typeof r.why === "string" ? r.why.slice(0, 300) : null, sourceId: pg?.id ?? null });
  }
  return out;
}

async function existingLinkMap() {
  const rows = await all<{ source_page_id: string; dest_page_id: string | null; dest_url: string; anchor: string | null }>(
    "SELECT source_page_id, dest_page_id, dest_url, anchor FROM seo_links");
  const linked = new Set<string>();
  const anchors = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (r.dest_page_id) linked.add(`${r.source_page_id}>${r.dest_page_id}`);
    if (!r.dest_page_id || !r.anchor) continue;
    const m = anchors.get(r.dest_page_id) ?? new Map<string, number>();
    const k = r.anchor.toLowerCase().trim();
    m.set(k, (m.get(k) ?? 0) + 1);
    anchors.set(r.dest_page_id, m);
  }
  return { linked, anchors };
}

function recFor(built: Built, src: PageProfile, dst: PageProfile, used: Map<string, number>): Rec | null {
  if (src.id === dst.id) return null;
  if (dst.status !== "live" && src.status === "live") return null;
  const sc = scoreCandidate(src, dst);
  const srcText = built.texts.get(src.id) ?? "";
  // The source already mentions the destination's topic in its own words: a natural place for a contextual link.
  if (srcText) {
    const lower = srcText.toLowerCase();
    const mention = anchorCandidates({ title: dst.title, queries: dst.queries }).find((c) => c.split(/\s+/).length >= 2 && lower.includes(c.toLowerCase()));
    if (mention) { sc.score = Math.min(1, Math.round((sc.score + 0.12) * 1000) / 1000); sc.reasons.push(`mentions “${mention}”`); }
  }
  if (sc.score < REC_MIN_SCORE) return null;
  const anchor = chooseAnchor(anchorCandidates({ title: dst.title, queries: dst.queries }), used, srcText);
  let hint: string | null = null;
  if (srcText) {
    const a = src.id.startsWith("article:") ? built.articles.get(src.id.slice(8)) : null;
    const heads = a ? renderFor(a).headings.map((h) => h.text) : [];
    const h = bestHeading(heads, [dst.title, ...dst.queries]);
    hint = h ? `In the section “${h}”` : "In the opening section";
  } else {
    hint = src.source === "static" ? "In the page copy (code page: edit the template)" : null;
  }
  return { id: recId(src.id, dst.id), source: src.id, dest: dst.id, score: sc.score, kind: sc.kind, anchor, hint, reason: sc.reasons.join("; ") || "related content" };
}

/**
 * Recompute link recommendations for every live page: candidate destinations scored by topic
 * similarity, query/title similarity, shared entities, cluster and cornerstone relationships and
 * commercial/educational next steps, excluding links that already exist. Upserts seo_link_recs;
 * proposals no longer produced become "stale"; ones now implemented become "implemented".
 * Rejected recommendations are never reopened.
 */
export async function computeRecommendations(opts: { onlySource?: string; budgetMs?: number } = {}) {
  const started = Date.now();
  const built = await buildProfiles();
  const { linked, anchors } = await existingLinkMap();
  const list = [...built.profiles.values()];
  const recs: Rec[] = [];
  for (const src of list) {
    if (opts.onlySource && src.id !== opts.onlySource) continue;
    if (Date.now() - started > (opts.budgetMs ?? 15_000)) break;
    const cands: Rec[] = [];
    for (const dst of list) {
      if (linked.has(`${src.id}>${dst.id}`)) continue;
      const used = new Map(anchors.get(dst.id) ?? []);
      const r = recFor(built, src, dst, used);
      if (r) cands.push(r);
    }
    cands.sort((a, b) => b.score - a.score);
    for (const r of cands.slice(0, RECS_PER_SOURCE)) {
      // Vary anchors across sources pointing at the same destination.
      if (r.anchor) { const m = anchors.get(r.dest) ?? new Map<string, number>(); m.set(r.anchor.toLowerCase(), (m.get(r.anchor.toLowerCase()) ?? 0) + 1); anchors.set(r.dest, m); }
      recs.push(r);
    }
  }
  const t = Date.now();
  const existing = await all<{ id: string; source_page_id: string; dest_page_id: string; status: string }>(
    `SELECT id, source_page_id, dest_page_id, status FROM seo_link_recs ${opts.onlySource ? "WHERE source_page_id = ?" : ""}`, ...(opts.onlySource ? [opts.onlySource] : []));
  const exMap = new Map(existing.map((e) => [`${e.source_page_id}>${e.dest_page_id}`, e]));
  const fresh = new Set(recs.map((r) => `${r.source}>${r.dest}`));
  const stmts: [string, ...unknown[]][] = [];
  let created = 0, updated = 0, stale = 0, implemented = 0;
  for (const r of recs) {
    const ex = exMap.get(`${r.source}>${r.dest}`);
    if (!ex) {
      stmts.push(["INSERT INTO seo_link_recs (id, source_page_id, dest_page_id, location_hint, anchor, reason, score, kind, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'proposed', 'system:recommender', ?, ?)",
        r.id, r.source, r.dest, r.hint, r.anchor, r.reason, r.score, r.kind, t, t]);
      created++;
    } else if (ex.status === "proposed" || ex.status === "stale") {
      stmts.push(["UPDATE seo_link_recs SET location_hint = ?, anchor = ?, reason = ?, score = ?, kind = ?, status = 'proposed', updated_at = ? WHERE id = ?", r.hint, r.anchor, r.reason, r.score, r.kind, t, ex.id]);
      updated++;
    }
  }
  for (const e of existing) {
    const key = `${e.source_page_id}>${e.dest_page_id}`;
    if (linked.has(key) && (e.status === "proposed" || e.status === "accepted" || e.status === "stale")) { stmts.push(["UPDATE seo_link_recs SET status = 'implemented', updated_at = ? WHERE id = ?", t, e.id]); implemented++; }
    else if (!fresh.has(key) && e.status === "proposed") { stmts.push(["UPDATE seo_link_recs SET status = 'stale', updated_at = ? WHERE id = ?", t, e.id]); stale++; }
  }
  for (let i = 0; i < stmts.length; i += 50) await batch(stmts.slice(i, i + 50));
  return { pages: list.length, created, updated, stale, implemented, ms: Date.now() - started };
}

export async function setRecStatus(id: string, status: "accepted" | "rejected" | "proposed", actor: string) {
  const r = await first<{ id: string; status: string }>("SELECT id, status FROM seo_link_recs WHERE id = ?", id);
  if (!r) throw new Error("Recommendation not found");
  await run("UPDATE seo_link_recs SET status = ?, updated_at = ? WHERE id = ?", status, Date.now(), id);
  await audit(auditActor(actor), `seo.rec_${status}`, id, { by: actor, from: r.status });
}

// ---------------------------------------------------------------------------------------------
// Amendments
// ---------------------------------------------------------------------------------------------

export interface AmendmentRow {
  id: string; article_id: string; kind: string; find_text: string; replace_text: string; rec_id: string | null; reason: string | null; status: string;
  proposed_by: string | null; decided_by: string | null; created_at: number; decided_at: number | null;
}

/** Propose an amendment (find must occur exactly once in the article body). Deduplicated per article+find text. */
export async function proposeAmendment(input: { articleId: string; find: string; replace: string; kind?: "link" | "text"; recId?: string | null; reason?: string | null }, actor: string): Promise<AmendmentRow> {
  const a = await getArticle(input.articleId);
  if (!a) throw new Error("Article not found");
  if (!input.find || input.find === input.replace) throw new Error("find and replace must differ");
  if (applyFindReplace(a.body_md, input.find, input.replace) === null) throw new Error("The text to replace must occur exactly once in the article body.");
  const kind = input.kind === "text" ? "text" : "link";
  if (kind === "link") {
    // A link amendment may only add Markdown link syntax around existing words.
    const stripped = input.replace.replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, "$1");
    if (stripped !== input.find) throw new Error("A link amendment may only add a link around existing text.");
  }
  const dup = await first<AmendmentRow>("SELECT * FROM ins_amendments WHERE article_id = ? AND find_text = ? AND replace_text = ? AND status IN ('proposed','approved','applied')", a.id, input.find, input.replace);
  if (dup) return dup;
  const id = newId("amd_");
  await run("INSERT INTO ins_amendments (id, article_id, kind, find_text, replace_text, rec_id, reason, status, proposed_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?)",
    id, a.id, kind, input.find, input.replace, input.recId ?? null, input.reason ?? null, actor, Date.now());
  await audit(auditActor(actor), "insights.amendment_proposed", id, { article: a.id, kind, by: actor });
  return (await first<AmendmentRow>("SELECT * FROM ins_amendments WHERE id = ?", id))!;
}

/** Apply an amendment through saveArticle (a new revision). Marks it stale if the text has changed. */
export async function applyAmendment(id: string, actor: string) {
  const m = await first<AmendmentRow>("SELECT * FROM ins_amendments WHERE id = ?", id);
  if (!m) throw new Error("Amendment not found");
  if (!["proposed", "approved"].includes(m.status)) throw new Error(`This amendment is already ${m.status}.`);
  const a = await getArticle(m.article_id);
  if (!a) throw new Error("Article not found");
  const next = applyFindReplace(a.body_md, m.find_text, m.replace_text);
  const t = Date.now();
  if (next === null) {
    await run("UPDATE ins_amendments SET status = 'stale', decided_by = ?, decided_at = ? WHERE id = ?", actor, t, id);
    throw new Error("The article has changed since this amendment was proposed (marked stale).");
  }
  await saveArticle(a.id, { body_md: next, revision_note: `${m.kind === "link" ? "Internal link" : "Amendment"} ${id}${m.reason ? `: ${m.reason}` : ""}`.slice(0, 300) }, actor);
  await run("UPDATE ins_amendments SET status = 'applied', decided_by = ?, decided_at = ? WHERE id = ?", actor, t, id);
  if (m.rec_id) await run("UPDATE seo_link_recs SET status = 'implemented', updated_at = ? WHERE id = ?", t, m.rec_id);
  await audit(auditActor(actor), "insights.amendment_applied", id, { article: a.id, by: actor });
  return { ok: true, articleId: a.id };
}

export async function rejectAmendment(id: string, actor: string, note?: string) {
  const m = await first<AmendmentRow>("SELECT * FROM ins_amendments WHERE id = ?", id);
  if (!m) throw new Error("Amendment not found");
  if (!["proposed", "approved"].includes(m.status)) throw new Error(`This amendment is already ${m.status}.`);
  await run("UPDATE ins_amendments SET status = 'rejected', decided_by = ?, decided_at = ?, reason = COALESCE(reason, '') || ? WHERE id = ?", actor, Date.now(), note ? ` [rejected: ${note.slice(0, 200)}]` : "", id);
  if (m.rec_id) await run("UPDATE seo_link_recs SET status = 'rejected', updated_at = ? WHERE id = ? AND status != 'implemented'", Date.now(), m.rec_id);
  await audit(auditActor(actor), "insights.amendment_rejected", id, { article: m.article_id, by: actor, note: note ?? null });
}

export async function approveAmendment(id: string, actor: string) {
  const m = await first<AmendmentRow>("SELECT * FROM ins_amendments WHERE id = ?", id);
  if (!m) throw new Error("Amendment not found");
  if (m.status !== "proposed") throw new Error(`This amendment is already ${m.status}.`);
  await run("UPDATE ins_amendments SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ?", actor, Date.now(), id);
  await audit(auditActor(actor), "insights.amendment_approved", id, { article: m.article_id, by: actor });
}

// ---------------------------------------------------------------------------------------------
// Bidirectional linking on publish (brief §20)
// ---------------------------------------------------------------------------------------------

export const INBOUND_TARGET = { min: 3, max: 5 };

/**
 * Run when an article goes live:
 *  1. Outbound: make sure it links to its cornerstone and at least one live sibling in the
 *     cluster; where it does not, propose an amendment to the new article (or a recommendation).
 *  2. Inbound: find the 3–5 best live articles that should link to it and propose a minimal link
 *     amendment in each (an exact, unique sentence with a link wrapped around a matching phrase).
 *     Applied automatically only when settings.insights.linkAmendments = "direct".
 *  3. Records recommendations, amendments and an audit entry. Idempotent.
 */
export async function onArticlePublished(articleId: string, actor = "system:linker") {
  const a = await getArticle(articleId);
  if (!a || !LIVE_STATUSES.includes(a.status)) return { skipped: "not live" };
  const s = await getSettings();
  const pid = articlePageId(a.id);
  const built = await buildProfiles([pid]);
  const me = built.profiles.get(pid);
  if (!me) return { skipped: "no registry page" };
  const { linked, anchors } = await existingLinkMap();
  const summary = { outbound: { cornerstone: "n/a" as string, sibling: "n/a" as string, amendments: [] as string[] }, inbound: { recs: [] as string[], amendments: [] as string[], applied: [] as string[] } };
  const t = Date.now();
  const upsertRec = async (r: Rec, kind: string) => {
    await run(
      `INSERT INTO seo_link_recs (id, source_page_id, dest_page_id, location_hint, anchor, reason, score, kind, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?, ?)
       ON CONFLICT(source_page_id, dest_page_id) DO UPDATE SET location_hint = excluded.location_hint, anchor = excluded.anchor, reason = excluded.reason, score = excluded.score, kind = excluded.kind,
         status = CASE WHEN seo_link_recs.status IN ('stale') THEN 'proposed' ELSE seo_link_recs.status END, updated_at = excluded.updated_at`,
      r.id, r.source, r.dest, r.hint, r.anchor, r.reason, r.score, kind, actor, t, t);
    return (await first<{ id: string }>("SELECT id FROM seo_link_recs WHERE source_page_id = ? AND dest_page_id = ?", r.source, r.dest))!.id;
  };
  const tryAmend = async (target: ArticleRow, dst: PageProfile, recIdValue: string, reason: string, prefer: string[] = []) => {
    const phrases = [...prefer.map((x) => x.toLowerCase()), ...anchorCandidates({ title: dst.title, queries: dst.queries }).map((x) => x.toLowerCase()), ...linkPhrases({ title: dst.title, queries: dst.queries })];
    const used = anchors.get(dst.id) ?? new Map<string, number>();
    // Prefer phrases not already used as anchors to this destination.
    const ordered = [...new Set(phrases)].sort((x, y) => Number(prefer.some((p) => p.toLowerCase() === y)) - Number(prefer.some((p) => p.toLowerCase() === x)) || (used.get(x) ?? 0) - (used.get(y) ?? 0));
    const ins = proposeLinkInsertion(target.body_md, ordered, dst.url);
    if (!ins) return null;
    const am = await proposeAmendment({ articleId: target.id, find: ins.find, replace: ins.replace, kind: "link", recId: recIdValue, reason }, actor);
    used.set(ins.matched.toLowerCase(), (used.get(ins.matched.toLowerCase()) ?? 0) + 1);
    anchors.set(dst.id, used);
    return am;
  };

  // 1. Outbound
  const outbound = new Set([...linked].filter((k) => k.startsWith(pid + ">")).map((k) => k.slice(pid.length + 1)));
  if (me.cornerstoneId && me.cornerstoneId !== pid) {
    const corner = built.profiles.get(me.cornerstoneId);
    if (outbound.has(me.cornerstoneId)) summary.outbound.cornerstone = "linked";
    else if (corner) {
      const r = recFor(built, me, corner, new Map(anchors.get(corner.id) ?? [])) ?? { id: recId(pid, corner.id), source: pid, dest: corner.id, score: 0.5, kind: "cornerstone", anchor: corner.queries[0] ?? corner.title, hint: null, reason: "cornerstone of this article's cluster" };
      const rid = await upsertRec(r, "cornerstone");
      const am = await tryAmend(a, corner, rid, "Link to the cluster cornerstone");
      summary.outbound.cornerstone = am ? "amendment proposed" : "recommendation only";
      if (am) summary.outbound.amendments.push(am.id);
    } else summary.outbound.cornerstone = "cornerstone not live";
  }
  const siblings = [...built.profiles.values()].filter((p) => p.id !== pid && p.clusterId && p.clusterId === me.clusterId && p.id.startsWith("article:") && p.status === "live" && p.id !== me.cornerstoneId);
  if (siblings.length) {
    if (siblings.some((x) => outbound.has(x.id))) summary.outbound.sibling = "linked";
    else {
      const best = siblings.map((x) => recFor(built, me, x, new Map(anchors.get(x.id) ?? []))).filter(Boolean).sort((x, y) => y!.score - x!.score)[0];
      if (best) {
        const rid = await upsertRec(best, "cluster");
        const am = await tryAmend(a, built.profiles.get(best.dest)!, rid, "Link to a related article in the same cluster");
        summary.outbound.sibling = am ? "amendment proposed" : "recommendation only";
        if (am) summary.outbound.amendments.push(am.id);
      }
    }
  }

  // 2. Inbound: sources the writer suggested in the brief come first (with their anchor), then the engine's best.
  const suggested = new Map((await briefInbound(a.id)).filter((b) => b.sourceId).map((b) => [b.sourceId!, b]));
  const sources = [...built.profiles.values()]
    .filter((p) => p.id !== pid && p.status === "live" && !linked.has(`${p.id}>${pid}`))
    .map((p) => {
      const r = recFor(built, p, me, new Map(anchors.get(pid) ?? []));
      const b = suggested.get(p.id);
      if (!b) return r;
      const base: Rec = r ?? { id: recId(p.id, pid), source: p.id, dest: pid, score: REC_MIN_SCORE, kind: "inbound-new", anchor: null, hint: null, reason: "" };
      return { ...base, score: base.score + 1, anchor: b.anchor ?? base.anchor, reason: `suggested in the brief${b.why ? ` (${b.why})` : ""}${base.reason ? `; ${base.reason}` : ""}` };
    })
    .filter((r): r is Rec => !!r)
    .map((r) => ({ ...r, kind: "inbound-new" }))
    .sort((x, y) => y.score - x.score)
    .slice(0, INBOUND_TARGET.max);
  for (const r of sources) {
    const rid = await upsertRec(r, built.profiles.get(r.source)?.isCornerstone ? "cornerstone" : "inbound-new");
    summary.inbound.recs.push(rid);
    const srcArticle = r.source.startsWith("article:") ? built.articles.get(r.source.slice(8)) : null;
    if (!srcArticle) continue; // static pages are edited in code; the recommendation stands
    const pref = suggested.get(r.source)?.anchor;
    const am = await tryAmend(srcArticle, me, rid, `Link to the new article “${a.title}”`, pref ? [pref] : []);
    if (!am) continue;
    summary.inbound.amendments.push(am.id);
    if (s.insights.linkAmendments === "direct" && am.status === "proposed") {
      try { await applyAmendment(am.id, actor); summary.inbound.applied.push(am.id); } catch { /* stale: left for review */ }
    }
  }
  await audit(null, "insights.bidirectional_linking", a.id, { by: actor, mode: s.insights.linkAmendments, ...summary });
  return summary;
}

/** Inbound/outbound counts for a page (used by dashboards and the API). */
export async function linkCounts(pageId: string) {
  const [out, inb, ctx] = await Promise.all([
    first<{ n: number }>("SELECT COUNT(DISTINCT dest_url) AS n FROM seo_links WHERE source_page_id = ?", pageId),
    first<{ n: number }>("SELECT COUNT(DISTINCT source_page_id) AS n FROM seo_links WHERE dest_page_id = ? AND source_page_id != ?", pageId, pageId),
    first<{ n: number }>("SELECT COUNT(DISTINCT source_page_id) AS n FROM seo_links WHERE dest_page_id = ? AND source_page_id != ? AND location = 'body'", pageId, pageId),
  ]);
  return { outbound: out?.n ?? 0, inbound: inb?.n ?? 0, contextualInbound: ctx?.n ?? 0 };
}


// ---------------------------------------------------------------------------------------------
// Pre-publication link plan (read only)
// ---------------------------------------------------------------------------------------------

export const PIPELINE_STATUSES = ["draft", "fact-check", "review", "approved", "scheduled"] as const;

/**
 * Project the internal link graph as if every article in the pipeline were published: inbound
 * counts from links already written in live and pipeline bodies (and crawled static pages), the
 * inbound links writers suggested in their briefs and whether each is already in place, and the
 * engine's best additional inbound sources. Writes nothing; recommendations and amendments are
 * created for real when an article is published (onArticlePublished).
 */
export async function linkPlan(opts: { engineSources?: number } = {}) {
  const arts = await all<{ id: string; slug: string; title: string; status: string }>(
    `SELECT id, slug, title, status FROM ins_articles WHERE status IN (${[...PIPELINE_STATUSES, ...LIVE_STATUSES].map(() => "?").join(",")}) AND slug NOT LIKE 'e2e-%' AND slug NOT LIKE 'seo-test-%' ORDER BY slug`,
    ...PIPELINE_STATUSES, ...LIVE_STATUSES);
  const ids = arts.map((a) => articlePageId(a.id));
  const inSet = new Set(ids);
  const built = await buildProfiles(ids);
  const rows = await all<{ source_page_id: string; dest_page_id: string | null; location: string | null }>("SELECT source_page_id, dest_page_id, location FROM seo_links WHERE dest_page_id IS NOT NULL");
  const visible = (src: string) => inSet.has(src) || src.startsWith("page:") || built.profiles.get(src)?.status === "live";
  const inbound = new Map<string, Set<string>>(), ctx = new Map<string, Set<string>>(), outbound = new Map<string, Set<string>>();
  const linked = new Set<string>();
  for (const r of rows) {
    if (!r.dest_page_id || r.source_page_id === r.dest_page_id || !visible(r.source_page_id)) continue;
    linked.add(`${r.source_page_id}>${r.dest_page_id}`);
    (inbound.get(r.dest_page_id) ?? inbound.set(r.dest_page_id, new Set()).get(r.dest_page_id)!).add(r.source_page_id);
    if (r.location === "body") (ctx.get(r.dest_page_id) ?? ctx.set(r.dest_page_id, new Set()).get(r.dest_page_id)!).add(r.source_page_id);
    (outbound.get(r.source_page_id) ?? outbound.set(r.source_page_id, new Set()).get(r.source_page_id)!).add(r.dest_page_id);
  }
  const urlOf = (id: string) => built.profiles.get(id)?.url ?? id;
  const items = [];
  for (const a of arts) {
    const pid = articlePageId(a.id);
    const me = built.profiles.get(pid);
    const brief = (await briefInbound(a.id)).map((b) => ({
      ...b, state: !b.sourceId ? "source not in registry" : linked.has(`${b.sourceId}>${pid}`) ? "already linked" : b.sourceId === pid ? "self" : "open",
    }));
    const engine = me ? [...built.profiles.values()]
      .filter((p) => p.id !== pid && !linked.has(`${p.id}>${pid}`) && (inSet.has(p.id) || p.status === "live"))
      .map((p) => recFor(built, p, me, new Map()))
      .filter((r): r is Rec => !!r)
      .sort((x, y) => y.score - x.score)
      .slice(0, opts.engineSources ?? 3)
      .map((r) => ({ source: urlOf(r.source), score: r.score, anchor: r.anchor, reason: r.reason })) : [];
    items.push({
      id: a.id, slug: a.slug, title: a.title, status: a.status, cluster: me?.clusterId ?? null, isCornerstone: !!me?.isCornerstone,
      inbound: inbound.get(pid)?.size ?? 0, contextualInbound: ctx.get(pid)?.size ?? 0, outbound: outbound.get(pid)?.size ?? 0,
      inboundFrom: [...(inbound.get(pid) ?? [])].map(urlOf).sort(), brief, engine,
    });
  }
  const briefAll = items.flatMap((i) => i.brief);
  return {
    articles: items,
    summary: {
      articles: items.length,
      projectedOrphans: items.filter((i) => i.contextualInbound === 0).map((i) => i.slug),
      underlinked: items.filter((i) => i.contextualInbound > 0 && i.contextualInbound < INBOUND_TARGET.min).map((i) => i.slug),
      inboundTarget: INBOUND_TARGET,
      brief: { suggestions: briefAll.length, alreadyLinked: briefAll.filter((b) => b.state === "already linked").length, open: briefAll.filter((b) => b.state === "open").length, unresolved: briefAll.filter((b) => b.state === "source not in registry").length },
    },
  };
}
