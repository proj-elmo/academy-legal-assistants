/**
 * Related-content ranking and the template links an article page renders around its body
 * (cornerstone, related articles, calls to action). Owned by the public article templates.
 *
 * Ranking (deterministic, no external services):
 *   1. Editor-pinned slugs (related_overrides_json), in the editor's order.
 *   2. The cornerstone of the article's cluster ("Start here"), when it is another article.
 *   3. The next article in the same series ("Next step").
 *   4. Same-cluster articles, then everything else, by tf-idf cosine similarity of title, standfirst,
 *      tags and body, with small boosts for shared tags, category and complementary format
 *      (an interactive piece alongside a guide).
 * Each recommendation carries a type label that says why it is there.
 */
import { all, first } from "./db";
import { articlePageId, articleUrl, LIVE_STATUSES, parse, type ArticleRow, type SeoPageRow } from "./insights";
import { cosine, idf, plainFromMarkdown, tfidf, tokens } from "../engine/text";

export type RelatedKind = "start-here" | "next-step" | "practise" | "guide" | "topic" | "read-next" | "pinned";
export const RELATED_LABELS: Record<RelatedKind, string> = {
  "start-here": "Start here", "next-step": "Next step", practise: "Practise this", guide: "Related guide", topic: "Explore this topic", "read-next": "Read next", pinned: "Read next",
};

export interface RelatedItem {
  id: string; slug: string; url: string; title: string; dek: string | null; format: string; category_id: string | null;
  featured_image_id: string | null; reading_minutes: number | null; published_at: number | null; substantive_update_at: number | null;
  kind: RelatedKind; label: string; score: number;
}

interface Cand {
  id: string; slug: string; title: string; dek: string | null; format: string; category_id: string | null; series_id: string | null;
  featured_image_id: string | null; reading_minutes: number | null; published_at: number | null; substantive_update_at: number | null;
  updated_at: number; cluster_id: string | null; is_cornerstone: number; page_id: string; interactive: number;
}

const GUIDES = new Set(["career-guide", "practical-guide", "explainer", "technology-guide"]);

function kindFor(c: Cand, sameCluster: boolean): RelatedKind {
  if (c.format === "interactive" || c.interactive) return "practise";
  if (GUIDES.has(c.format)) return "guide";
  return sameCluster ? "topic" : "read-next";
}

async function candidates(): Promise<Cand[]> {
  return all<Cand>(
    `SELECT a.id, a.slug, a.title, a.dek, a.format, a.category_id, a.series_id, a.featured_image_id, a.reading_minutes, a.published_at, a.substantive_update_at,
            a.updated_at, p.cluster_id, COALESCE(p.is_cornerstone, 0) AS is_cornerstone, ('article:' || a.id) AS page_id,
            (a.body_md LIKE '%{{exercise:%') AS interactive
       FROM ins_articles a LEFT JOIN seo_pages p ON p.id = ('article:' || a.id)
      WHERE a.status IN ('published','update-required') AND a.noindex = 0`,
  );
}

// Per-isolate caches. On the Workers free plan a request may use ~10 ms of CPU; tokenising every live
// article on each view would exceed that, so token lists and finished rankings are memoised and only
// recomputed when an article changes (keys include updated_at).
const DOC_CHARS = 3000;
const docCache = new Map<string, { u: number; toks: string[] }>();
const relatedCache = new Map<string, RelatedItem[]>();

async function docTokens(cands: { id: string; updated_at: number }[]): Promise<Map<string, string[]>> {
  const stale = cands.filter((c) => docCache.get(c.id)?.u !== c.updated_at).map((c) => c.id);
  for (let i = 0; i < stale.length; i += 50) {
    const ids = stale.slice(i, i + 50);
    const rows = await all<{ id: string; title: string; dek: string | null; body: string; updated_at: number }>(
      `SELECT id, title, dek, substr(body_md, 1, ${DOC_CHARS}) AS body, updated_at FROM ins_articles WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids);
    for (const r of rows) docCache.set(r.id, { u: r.updated_at, toks: tokens(`${r.title} ${r.title} ${r.dek ?? ""} ${plainFromMarkdown(r.body)}`) });
  }
  return new Map(cands.map((c) => [c.id, docCache.get(c.id)?.toks ?? []]));
}

/** Ranked related articles for an article page (the article itself is never included). */
export async function relatedFor(a: ArticleRow, limit = 4): Promise<RelatedItem[]> {
  const cands = await candidates();
  const me = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ?", articlePageId(a.id));
  const key = `${a.id}:${a.updated_at}:${limit}:${me?.updated_at ?? 0}:${me?.cluster_id ?? ""}:${cands.map((c) => `${c.id}.${c.updated_at}.${c.cluster_id ?? ""}`).join(",")}`;
  const hit = relatedCache.get(key);
  if (hit) return hit;
  const result = await rankRelated(a, limit, me, cands);
  if (relatedCache.size > 300) relatedCache.clear();
  relatedCache.set(key, result);
  return result;
}

async function rankRelated(a: ArticleRow, limit: number, me: SeoPageRow | null, cands: Cand[]): Promise<RelatedItem[]> {
  const all_ = cands.filter((c) => c.id !== a.id);
  if (!all_.length) return [];
  const tagRows = await all<{ article_id: string; tag_id: string }>("SELECT at.article_id, at.tag_id FROM ins_article_tags at JOIN ins_articles x ON x.id = at.article_id WHERE x.status IN ('published','update-required') OR at.article_id = ?", a.id);
  const tagsOf = (id: string) => new Set(tagRows.filter((r) => r.article_id === id).map((r) => r.tag_id));
  const myTags = tagsOf(a.id);

  const out: RelatedItem[] = [];
  const used = new Set<string>();
  const push = (c: Cand, kind: RelatedKind, score: number) => {
    if (used.has(c.id) || out.length >= limit) return;
    used.add(c.id);
    out.push({
      id: c.id, slug: c.slug, url: articleUrl(c.slug), title: c.title, dek: c.dek, format: c.format, category_id: c.category_id,
      featured_image_id: c.featured_image_id, reading_minutes: c.reading_minutes, published_at: c.published_at, substantive_update_at: c.substantive_update_at,
      kind, label: RELATED_LABELS[kind], score,
    });
  };

  // 1. Editor overrides.
  for (const key of parse<string[]>(a.related_overrides_json, [])) {
    const c = all_.find((x) => x.slug === key || x.id === key);
    if (c) push(c, c.id === me?.cornerstone_page_id?.replace(/^article:/, "") ? "start-here" : kindFor(c, !!me?.cluster_id && c.cluster_id === me.cluster_id), 1);
  }
  // 2. Cornerstone of the cluster.
  const cornerId = me?.cornerstone_page_id ?? (me?.cluster_id ? (await first<{ cornerstone_page_id: string | null }>("SELECT cornerstone_page_id FROM seo_clusters WHERE id = ?", me.cluster_id))?.cornerstone_page_id : null);
  if (cornerId && cornerId !== articlePageId(a.id)) {
    const c = all_.find((x) => x.page_id === cornerId);
    if (c) push(c, "start-here", 1);
  }
  // 3. Next in series.
  if (a.series_id && a.published_at) {
    const next = all_.filter((x) => x.series_id === a.series_id && (x.published_at ?? 0) > (a.published_at ?? 0)).sort((x, y) => (x.published_at ?? 0) - (y.published_at ?? 0))[0];
    if (next) push(next, "next-step", 1);
  }
  // 4. Similarity.
  const myDoc = tokens(`${a.title} ${a.title} ${a.dek ?? ""} ${plainFromMarkdown(a.body_md.slice(0, DOC_CHARS))}`);
  const toks = await docTokens(all_);
  const docs = all_.map((c) => toks.get(c.id) ?? []);
  const w = idf([myDoc, ...docs]);
  const mine = tfidf(myDoc, w);
  const scored = all_.map((c, i) => {
    let s = cosine(mine, tfidf(docs[i], w));
    const shared = [...tagsOf(c.id)].filter((t) => myTags.has(t)).length;
    s += Math.min(3, shared) * 0.05;
    if (c.category_id && c.category_id === a.category_id) s += 0.03;
    const sameCluster = !!me?.cluster_id && c.cluster_id === me.cluster_id;
    if (sameCluster) s += 0.08;
    if ((c.format === "interactive" || c.interactive) !== (a.format === "interactive")) s += 0.02;
    return { c, s, sameCluster };
  }).sort((x, y) => y.s - x.s || (y.c.published_at ?? 0) - (x.c.published_at ?? 0));
  // Keep at most one "Practise this" from similarity unless nothing else is relevant.
  let practise = out.filter((o) => o.kind === "practise").length;
  for (const { c, s, sameCluster } of scored) {
    const k = kindFor(c, sameCluster);
    if (k === "practise" && practise >= 1 && scored.length > limit) continue;
    if (k === "practise") practise++;
    push(c, k, Math.round(s * 1000) / 1000);
  }
  return out;
}

/** The cornerstone page for an article when it is a static (non-article) page, e.g. /qualification. */
export async function staticCornerstone(a: ArticleRow): Promise<{ url: string; title: string } | null> {
  const me = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ?", articlePageId(a.id));
  let id = me?.cornerstone_page_id ?? null;
  if (!id && me?.cluster_id && !me.is_cornerstone) id = (await first<{ cornerstone_page_id: string | null }>("SELECT cornerstone_page_id FROM seo_clusters WHERE id = ?", me.cluster_id))?.cornerstone_page_id ?? null;
  if (!id || id.startsWith("article:")) return null;
  const p = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ? AND status = 'live'", id);
  return p ? { url: p.url, title: p.title } : null;
}

/** Paths the article template links to for each product call to action. */
export const CTA_PATHS: Record<string, string> = {
  "free-lesson": "/first-day", certification: "/qualification", complete: "/pricing", membership: "/membership", cpd: "/membership", directory: "/directory",
};

/** Links the article template adds outside the body, recorded in the internal link graph. */
export async function templateLinksFor(a: ArticleRow): Promise<{ href: string; text: string; location: string }[]> {
  if (!LIVE_STATUSES.includes(a.status)) return [];
  const links: { href: string; text: string; location: string }[] = [{ href: "/insights", text: "Insights", location: "nav" }];
  for (const r of await relatedFor(a)) links.push({ href: r.url, text: r.title, location: r.kind === "start-here" ? "sidebar" : "related" });
  const sc = await staticCornerstone(a);
  if (sc) links.push({ href: sc.url, text: sc.title, location: "sidebar" });
  if (a.format === "collection") for (const slug of parse<string[]>(a.related_overrides_json, [])) links.push({ href: articleUrl(slug), text: slug, location: "body" });
  if (a.format !== "announcement" && a.format !== "briefing") {
    const products = parse<string[]>(a.products_json, []);
    const p = products.find((x) => CTA_PATHS[x]) ?? "free-lesson";
    links.push({ href: CTA_PATHS[p], text: p, location: "cta" });
  }
  return links;
}
