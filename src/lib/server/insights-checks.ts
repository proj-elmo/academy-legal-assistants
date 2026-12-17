/**
 * Mandatory pre-publication checks (brief §34) and the publish/schedule workflow.
 * Each check can be excepted with a recorded reason when it is genuinely inapplicable
 * (ins_articles.check_exceptions_json). "warn" results do not block; "fail" results do.
 */
import { all, first, run } from "./db";
import { audit } from "./security";
import { getSettings } from "./settings";
import {
  articlePageId, articleUrl, captureArticleLinks, getArticle, InsightError, LIVE_STATUSES, parse, recordSeoChange, renderFor,
  REVIEW_DAYS, validSlug, type ArticleRow, type SeoPageRow, type Source,
} from "./insights";
import { validateExercise } from "../engine/exercise";
import { overlapReport } from "./seo-overlap";
import type { Actor } from "./agent-auth";
import { DAY_MS } from "./time";

export interface InsightBrief {
  title: string;
  slug: string;
  primaryIntent: string;
  primaryTopic: string;
  primaryQuery?: string;
  relatedQueries?: string[];
  supportingQuestions: string[];
  entities: string[];
  terminology?: string[];
  audience: string;
  knowledgeLevel: string;
  angle: string;
  coverage: string[];
  exclusions: string[];
  cornerstone?: string | null;      // seo_pages id or url
  supportingArticles?: string[];
  commercialPages?: string[];
  modules?: string[];
  outboundLinks?: { url: string; anchor?: string; why?: string }[];
  inboundOpportunities?: { url: string; anchor?: string; why?: string }[];
  sources?: Source[];
  overlapNotes?: string;
}

export type CheckStatus = "pass" | "warn" | "fail" | "excepted";
export interface CheckResult { id: string; label: string; status: CheckStatus; detail: string; exception?: string }

export const CHECKS: { id: string; label: string; blocking: boolean }[] = [
  { id: "slug", label: "Unique canonical /insights/<slug> URL", blocking: true },
  { id: "intent", label: "Primary search intent and query defined", blocking: true },
  { id: "ownership", label: "Existing page ownership reviewed (overlap assessed)", blocking: true },
  { id: "cluster", label: "Topic cluster assigned", blocking: true },
  { id: "cornerstone", label: "Cornerstone relationship established", blocking: true },
  { id: "brief", label: "Semantic content brief exists", blocking: true },
  { id: "outbound", label: "Contextual internal links included", blocking: true },
  { id: "inbound", label: "Inbound link opportunities identified", blocking: true },
  { id: "commercial", label: "Commercial relationships considered", blocking: false },
  { id: "educational", label: "Educational relationships considered", blocking: false },
  { id: "metadata", label: "SEO metadata complete", blocking: true },
  { id: "sources", label: "Factual claims supported by sources", blocking: true },
  { id: "attribution", label: "Accurate author attribution", blocking: true },
  { id: "images", label: "Image usage rights established", blocking: true },
  { id: "substance", label: "Substantive educational value", blocking: true },
  { id: "embeds", label: "Interactive components valid", blocking: true },
  { id: "render", label: "Renders cleanly (accessibility and technical)", blocking: true },
  { id: "conflicts", label: "No unresolved material conflicts", blocking: true },
];

export async function briefFor(a: ArticleRow) {
  return first<{ id: string; brief_json: string; status: string }>(
    "SELECT id, brief_json, status FROM ins_briefs WHERE article_id = ? OR proposed_slug = ? ORDER BY (article_id = ?) DESC, updated_at DESC LIMIT 1", a.id, a.slug, a.id);
}

export async function runChecks(articleId: string, opts: { batchSlugs?: Set<string> } = {}): Promise<{ results: CheckResult[]; blocking: boolean; article: ArticleRow }> {
  const a = await getArticle(articleId);
  if (!a) throw new InsightError("Article not found", 404);
  const ex = parse<Record<string, string>>(a.check_exceptions_json, {});
  const page = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ?", articlePageId(a.id));
  const r = renderFor(a);
  const out: CheckResult[] = [];
  const push = (id: string, ok: boolean | "warn", detail: string) => {
    const status: CheckStatus = ok === true ? "pass" : ok === "warn" ? "warn" : "fail";
    out.push({ id, label: CHECKS.find((c) => c.id === id)!.label, status: status !== "pass" && ex[id] ? "excepted" : status, detail, exception: ex[id] });
  };

  const slugErr = validSlug(a.slug);
  const dup = await first("SELECT 1 FROM ins_articles WHERE slug = ? AND id != ?", a.slug, a.id);
  const redirectClash = await first("SELECT 1 FROM ins_redirects WHERE from_slug = ?", a.slug);
  push("slug", !slugErr && !dup && !redirectClash, slugErr ?? (dup ? "Slug used by another article" : redirectClash ? "Slug is a redirect source" : articleUrl(a.slug)));

  push("intent", !!page?.primary_intent && !!page?.primary_query, page?.primary_intent ? `${page.primary_intent}: “${page.primary_query ?? "—"}”` : "Set the primary intent and query in the registry");

  const hits = page ? await overlapReport({ pageId: page.id, title: a.title, primaryQuery: page.primary_query, relatedQueries: parse(page.related_queries_json, []), intent: page.primary_intent, clusterId: page.cluster_id, body: a.body_md }) : [];
  const high = hits.filter((h) => h.level === "high");
  const reviewed = high.length === 0 || (await Promise.all(high.map((h) => first<{ status: string }>(
    "SELECT status FROM seo_conflicts WHERE ((page_a = ? AND page_b = ?) OR (page_a = ? AND page_b = ?)) AND status IN ('accepted-difference','actioned','dismissed')", page!.id, h.pageId, h.pageId, page!.id)))).every(Boolean);
  push("ownership", !!page && reviewed, high.length ? `${high.length} high-overlap page(s): ${high.map((h) => h.url).join(", ")}${reviewed ? " (reviewed)" : " — review in SEO → Conflicts"}` : "No high overlap with existing or planned pages");

  push("cluster", !!page?.cluster_id, page?.cluster_id ?? "Assign a topic cluster");
  push("cornerstone", !!page && (page.is_cornerstone === 1 || !!page.cornerstone_page_id), page?.is_cornerstone ? "This article is the cluster's cornerstone" : page?.cornerstone_page_id ?? "Link this article to its cornerstone (or mark it as one)");

  const brief = await briefFor(a);
  push("brief", !!brief, brief ? `Brief ${brief.status}` : "Create a semantic content brief");

  const internal = r.links.filter((l) => !l.external);
  const cornerUrl = page?.cornerstone_page_id ? (await first<{ url: string }>("SELECT url FROM seo_pages WHERE id = ?", page.cornerstone_page_id))?.url : null;
  const linksCorner = !cornerUrl || internal.some((l) => l.href === cornerUrl);
  push("outbound", internal.length >= 2 && linksCorner, `${internal.length} contextual internal link(s)${cornerUrl ? linksCorner ? ", including the cornerstone" : `; the cornerstone ${cornerUrl} is not linked` : ""}`);

  const inboundLinks = await first<{ n: number }>("SELECT COUNT(*) AS n FROM seo_links WHERE dest_url = ? AND source_page_id != ?", articleUrl(a.slug), articlePageId(a.id));
  const inboundRecs = await first<{ n: number }>("SELECT COUNT(*) AS n FROM seo_link_recs WHERE dest_page_id = ? AND status IN ('proposed','accepted','implemented')", articlePageId(a.id));
  push("inbound", (inboundLinks?.n ?? 0) + (inboundRecs?.n ?? 0) > 0, `${inboundLinks?.n ?? 0} existing inbound link(s), ${inboundRecs?.n ?? 0} recommendation(s)`);

  const products = parse<string[]>(a.products_json, []);
  push("commercial", products.length > 0 ? true : "warn", products.length ? products.join(", ") : "No product association recorded");
  const modules = parse<string[]>(a.modules_json, []);
  push("educational", modules.length > 0 ? true : "warn", modules.length ? modules.join(", ") : "No course module association recorded");

  const titleLen = (a.seo_title ?? a.title).length;
  const descLen = (a.seo_description ?? "").length;
  push("metadata", titleLen >= 20 && titleLen <= 70 && descLen >= 70 && descLen <= 170 && !!a.dek && !!a.category_id,
    `Title ${titleLen} chars, description ${descLen} chars${a.dek ? "" : ", standfirst missing"}${a.category_id ? "" : ", category missing"}`);

  const sources = parse<Source[]>(a.sources_json, []);
  const extLinks = r.links.filter((l) => l.external).length;
  push("sources", sources.length > 0 || extLinks > 0 ? true : a.format === "announcement" ? "warn" : false, `${sources.length} listed source(s), ${extLinks} external reference link(s)`);

  const authors = parse<string[]>(a.author_ids_json, ["editorial-team"]);
  const known = await all<{ id: string; kind: string; verified_at: number | null }>(`SELECT id, kind, verified_at FROM ins_authors WHERE id IN (${authors.map(() => "?").join(",") || "''"})`, ...authors);
  const reviewers = parse<string[]>(a.reviewer_ids_json, []);
  const revRows = reviewers.length ? await all<{ id: string; verified_at: number | null }>(`SELECT id, verified_at FROM ins_authors WHERE id IN (${reviewers.map(() => "?").join(",")})`, ...reviewers) : [];
  const unverified = [...known.filter((k) => k.kind !== "team" && !k.verified_at), ...revRows.filter((k) => !k.verified_at)];
  push("attribution", known.length === authors.length && unverified.length === 0, unverified.length ? `Unverified contributor(s): ${unverified.map((u) => u.id).join(", ")}` : `${known.length} author(s) on record`);

  const imgIds = [a.featured_image_id, a.og_image_id, ...r.embeds.filter((e) => e.kind === "figure").map((e) => e.id!)].filter(Boolean) as string[];
  const imgs = imgIds.length ? await all<{ id: string; licence: string | null; alt: string }>(`SELECT id, licence, alt FROM ins_images WHERE id IN (${imgIds.map(() => "?").join(",")})`, ...imgIds) : [];
  const badImgs = imgIds.filter((id) => { const i = imgs.find((x) => x.id === id); return !i || !i.licence || !i.alt; });
  push("images", badImgs.length === 0, badImgs.length ? `Missing image, licence or alt text: ${[...new Set(badImgs)].join(", ")}` : `${imgIds.length} image(s) with rights recorded`);

  const minWords = a.format === "announcement" || a.format === "interview" ? 250 : 700;
  push("substance", r.words >= minWords && r.headings.filter((h) => h.depth === 2).length >= (a.format === "announcement" ? 0 : 2), `${r.words} words, ${r.headings.length} headings (an editor confirms value; this is a floor, not a target)`);

  const exIds = r.embeds.filter((e) => e.kind === "exercise").map((e) => e.id!);
  const exRows = exIds.length ? await all<{ id: string; spec_json: string; status: string }>(`SELECT id, spec_json, status FROM ins_exercises WHERE id IN (${exIds.map(() => "?").join(",")})`, ...exIds) : [];
  const exBad = exIds.filter((id) => { const e = exRows.find((x) => x.id === id); return !e || e.status !== "active" || validateExercise(parse(e.spec_json, null)).length > 0; });
  push("embeds", exBad.length === 0, exBad.length ? `Invalid or missing exercise(s): ${exBad.join(", ")}` : `${r.embeds.length} embed(s) valid`);

  const badLinks = r.links.filter((l) => !l.external && /^\/insights\//.test(l.href));
  const missing: string[] = [];
  for (const l of badLinks) {
    const slug = l.href.replace(/^\/insights\//, "").split(/[?#]/)[0];
    // Articles published together in one batch may link to each other.
    if (opts.batchSlugs?.has(slug)) continue;
    const d = await first<{ status: string }>("SELECT status FROM ins_articles WHERE slug = ?", slug);
    if (!d || !LIVE_STATUSES.includes(d.status as never)) missing.push(l.href);
  }
  const headingOrder = r.headings.length === 0 || r.headings[0].depth === 2;
  push("render", r.warnings.length === 0 && missing.length === 0 && headingOrder,
    [...r.warnings, ...missing.map((m) => `Links to an unpublished article: ${m}`), headingOrder ? "" : "First heading should be a level-2 heading"].filter(Boolean).join("; ") || "Clean");

  const openConflicts = page ? await first<{ n: number }>("SELECT COUNT(*) AS n FROM seo_conflicts WHERE (page_a = ? OR page_b = ?) AND status = 'open' AND score >= 0.55", page.id, page.id) : null;
  push("conflicts", (openConflicts?.n ?? 0) === 0, `${openConflicts?.n ?? 0} open material conflict(s)`);

  const blocking = out.some((c) => c.status === "fail" && CHECKS.find((x) => x.id === c.id)!.blocking);
  return { results: out, blocking, article: a };
}

/**
 * Publish now, or schedule. Agents need the "publish" scope and settings.insights.agentPublish
 * set to "allowed"; otherwise they can only submit for review (status "approved" by an editor).
 */
export async function publishArticle(articleId: string, actor: Actor, opts: { at?: number | null; batchSlugs?: Set<string> } = {}) {
  const s = await getSettings();
  if (!actor.isAdmin) {
    if (!actor.scopes.has("publish")) throw new InsightError("This agent cannot publish. Submit the article for review instead.", 403);
    if (s.insights.agentPublish !== "allowed") throw new InsightError("Agent publishing is disabled in Settings → Insights. Submit for review instead.", 403);
  }
  const { results, blocking, article } = await runChecks(articleId, { batchSlugs: opts.batchSlugs });
  if (blocking) throw new InsightError(`Publication blocked: ${results.filter((r) => r.status === "fail").map((r) => r.label).join("; ")}`, 409);
  if (!actor.isAdmin && article.status !== "approved") throw new InsightError("Agents can publish only articles an editor has approved.", 403);
  const t = Date.now();
  const at = opts.at && opts.at > t + 60_000 ? opts.at : null;
  if (at) {
    await run("UPDATE ins_articles SET status = 'scheduled', scheduled_at = ?, updated_at = ? WHERE id = ?", at, t, article.id);
  } else {
    const interval = article.review_interval_days ?? s.insights.reviewDays[article.format] ?? REVIEW_DAYS[article.format] ?? 365;
    await run(
      "UPDATE ins_articles SET status = 'published', published_at = COALESCE(published_at, ?), scheduled_at = NULL, next_review_at = ?, updated_at = ? WHERE id = ?",
      t, interval > 0 ? t + interval * DAY_MS : null, t, article.id);
    await run("UPDATE seo_pages SET status = 'live', updated_at = ? WHERE id = ?", t, articlePageId(article.id));
    const fresh = (await getArticle(article.id))!;
    await captureArticleLinks(fresh);
    // Links elsewhere that pointed at this article as "unpublished" are now valid.
    await run("UPDATE seo_links SET dest_status = 'ok' WHERE dest_url = ?", articleUrl(article.slug));
  }
  await recordSeoChange(articlePageId(article.id), "status", article.status, at ? "scheduled" : "published", actor.ref);
  await audit(actor.userId, at ? "insights.scheduled" : "insights.published", article.id, { slug: article.slug, by: actor.ref, at });
  if (!at) try { await (await import("./seo-links")).onArticlePublished(article.id, actor.ref); } catch (e) { console.error("bidirectional linking failed", e); }
  return { status: at ? "scheduled" : "published", at };
}

/**
 * Publish a set of articles together (a launch or a linked series), administrators only. Every check
 * still runs; the only difference is that links between members of the batch count as live. `batch`
 * is the whole set (ids or slugs); `ids` is the part to handle in this call, so a large batch can be
 * spread over several requests (Workers CPU limits). With `dryRun`, nothing is published.
 */
export async function publishBatch(batch: string[], ids: string[], actor: Actor, opts: { dryRun?: boolean } = {}) {
  if (!actor.isAdmin) throw new InsightError("Only administrators can publish a batch.", 403);
  if (!batch.length || batch.length > 200) throw new InsightError("A batch holds 1–200 articles.");
  const rows = await all<{ id: string; slug: string; status: string }>(
    `SELECT id, slug, status FROM ins_articles WHERE id IN (${batch.map(() => "?").join(",")}) OR slug IN (${batch.map(() => "?").join(",")})`, ...batch, ...batch);
  const batchSlugs = new Set(rows.map((r) => r.slug));
  const act = rows.filter((r) => ids.includes(r.id) || ids.includes(r.slug));
  const out: { slug: string; ok: boolean; status: string; failing?: string[] }[] = [];
  for (const r of act) {
    if (LIVE_STATUSES.includes(r.status as never)) { out.push({ slug: r.slug, ok: true, status: r.status }); continue; }
    if (opts.dryRun) {
      const c = await runChecks(r.id, { batchSlugs });
      out.push({ slug: r.slug, ok: !c.blocking, status: r.status, failing: c.results.filter((x) => x.status === "fail").map((x) => `${x.id}: ${x.detail}`) });
      continue;
    }
    try { const p = await publishArticle(r.id, actor, { batchSlugs }); out.push({ slug: r.slug, ok: true, status: p.status }); }
    catch (e) { out.push({ slug: r.slug, ok: false, status: r.status, failing: [e instanceof Error ? e.message : String(e)] }); }
  }
  await audit(actor.userId, opts.dryRun ? "insights.batch_checked" : "insights.batch_published", null, { by: actor.ref, batch: batch.length, handled: out.map((o) => `${o.slug}:${o.ok ? o.status : "blocked"}`) });
  return out;
}

/** Cron: publish scheduled articles that are due (checks run again at that moment). */
export async function publishDue(now = Date.now()) {
  const due = await all<{ id: string }>("SELECT id FROM ins_articles WHERE status = 'scheduled' AND scheduled_at <= ?", now);
  const system: Actor = { ref: "system:scheduler", userId: null, agentId: null, name: "Scheduler", scopes: new Set(["publish"]), isAdmin: true };
  let published = 0;
  for (const d of due) {
    try { await publishArticle(d.id, system); published++; }
    catch (e) {
      await run("UPDATE ins_articles SET status = 'approved', updated_at = ? WHERE id = ?", Date.now(), d.id);
      await audit(null, "insights.schedule_failed", d.id, { error: e instanceof Error ? e.message : String(e) });
    }
  }
  return published;
}
