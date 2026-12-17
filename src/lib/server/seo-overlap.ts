/**
 * Deterministic overlap analysis between a candidate (a proposal, brief or article) and every
 * page in the registry: published and draft articles, planned pages and commercial pages.
 *
 * Signals (all Academy metrics, documented in docs/INSIGHTS.md):
 *  - queryMatch   phrase similarity between primary queries (and the candidate's query vs titles)
 *  - titleMatch   phrase similarity between titles
 *  - bodyMatch    TF-IDF cosine between article texts (articles only)
 *  - sameCluster  both pages in the same topic cluster
 *  - intentClash  both pages target the same primary intent with a similar query
 *  - commercial   the other page is a commercial page owning a similar query
 *
 * Results describe *potential* semantic or search-intent conflicts. They are not evidence of
 * ranking cannibalisation, which needs search performance data the platform does not hold.
 */
import { all } from "./db";
import { cosine, idf, phraseSimilarity, phraseTokenCount, sharedTermsVec, termFreq, plainFromMarkdown, tfidf, tokens } from "../engine/text";
import { parse, type SeoPageRow } from "./insights";

export interface Candidate {
  pageId?: string | null;       // exclude itself
  title: string;
  primaryQuery?: string | null;
  relatedQueries?: string[];
  intent?: string | null;
  clusterId?: string | null;
  body?: string | null;         // Markdown or plain text
}

export interface OverlapHit {
  pageId: string;
  url: string;
  title: string;
  pageType: string;
  status: string;
  intent: string | null;
  primaryQuery: string | null;
  scores: { query: number; title: number; body: number };
  sameCluster: boolean;
  intentClash: boolean;
  commercial: boolean;
  shared: string[];
  /** 0..1 combined Academy overlap score. */
  overlap: number;
  level: "high" | "medium" | "low";
  recommendation: "create" | "expand" | "update" | "merge" | "reposition" | "consolidate" | "reject";
  reason: string;
}

export const OVERLAP_THRESHOLDS = { high: 0.55, medium: 0.32 };

// Per-isolate caches: token lists are reused until an article changes (updated_at), and tf-idf vectors
// until any article changes. Keeps repeated checks within the Workers CPU budget.
const tokenCache = new Map<string, { u: number; toks: string[] }>();
let corpusCache: { sig: string; idf: Map<string, number>; docs: Map<string, string[]>; vecs: Map<string, Map<string, number>> } | null = null;

async function corpus() {
  const heads = await all<{ id: string; updated_at: number }>("SELECT id, updated_at FROM ins_articles WHERE status != 'archived' ORDER BY id");
  const sig = heads.map((h) => `${h.id}.${h.updated_at}`).join(",");
  if (corpusCache && corpusCache.sig === sig) return corpusCache;
  const stale = heads.filter((h) => tokenCache.get(h.id)?.u !== h.updated_at).map((h) => h.id);
  for (let i = 0; i < stale.length; i += 50) {
    const ids = stale.slice(i, i + 50);
    const rows = await all<{ id: string; title: string; dek: string | null; body_md: string; updated_at: number }>(
      `SELECT id, title, dek, body_md, updated_at FROM ins_articles WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids);
    for (const r of rows) tokenCache.set(r.id, { u: r.updated_at, toks: tokens(`${r.title} ${r.dek ?? ""} ${plainFromMarkdown(r.body_md)}`) });
  }
  const docs = new Map<string, string[]>();
  for (const h of heads) docs.set(`article:${h.id}`, tokenCache.get(h.id)?.toks ?? []);
  const w = idf([...docs.values()]);
  corpusCache = { sig, idf: w, docs, vecs: new Map() };
  return corpusCache;
}

export async function overlapReport(c: Candidate, limit = 8): Promise<OverlapHit[]> {
  const pages = await all<SeoPageRow>("SELECT * FROM seo_pages WHERE status != 'archived' AND status != 'redirected'");
  const cc = await corpus();
  const { idf: w, docs } = cc;
  const cPlain = c.body ? plainFromMarkdown(c.body).slice(0, 4000) : "";
  const cTf = termFreq(tokens(`${c.title} ${c.primaryQuery ?? ""} ${cPlain}`));
  const tfCache = new Map<string, Map<string, number>>();
  // A stored article's own tokens are already in the corpus cache (same title/body as saved).
  const cached = c.pageId ? docs.get(c.pageId) : undefined;
  const cText = c.body ? (cached ?? tokens(`${c.title} ${plainFromMarkdown(c.body)}`)) : null;
  const cVec = cText ? (c.pageId && cached ? (cc.vecs.get(c.pageId) ?? tfidf(cText, w)) : tfidf(cText, w)) : null;
  const cQueries = [c.primaryQuery, ...(c.relatedQueries ?? [])].filter(Boolean) as string[];
  const hits: OverlapHit[] = [];
  for (const p of pages) {
    if (c.pageId && p.id === c.pageId) continue;
    const pQueries = [p.primary_query, ...parse<string[]>(p.related_queries_json, [])].filter(Boolean) as string[];
    let query = 0;
    cQueries.forEach((a, i) => {
      pQueries.forEach((b, j) => {
        // A phrase that reduces to a single meaningful term ("skills") is too generic to prove a clash on its own.
        if (phraseTokenCount(a) < 2 || phraseTokenCount(b) < 2) return;
        // Related queries are secondary signals: primary-vs-primary counts in full, anything involving a related query less.
        query = Math.max(query, phraseSimilarity(a, b) * (i === 0 && j === 0 ? 1 : 0.8));
      });
      if (phraseTokenCount(a) >= 2) query = Math.max(query, phraseSimilarity(a, p.title) * (i === 0 ? 0.85 : 0.7));
    });
    const title = phraseSimilarity(c.title, p.title);
    let body = 0;
    const doc = docs.get(p.id);
    if (cVec && doc) {
      let v = cc.vecs.get(p.id);
      if (!v) { v = tfidf(doc, w); cc.vecs.set(p.id, v); }
      body = cosine(cVec, v);
    }
    const sameCluster = !!c.clusterId && c.clusterId === p.cluster_id;
    const intentClash = !!c.intent && c.intent === p.primary_intent && query >= 0.45;
    const commercial = p.page_type === "commercial" && query >= 0.4;
    const overlap = Math.min(1, 0.45 * query + 0.25 * title + 0.3 * body + (sameCluster ? 0.05 : 0) + (intentClash ? 0.1 : 0));
    if (overlap < 0.18 && query < 0.4) continue;
    const level = overlap >= OVERLAP_THRESHOLDS.high || query >= 0.75 ? "high" : overlap >= OVERLAP_THRESHOLDS.medium ? "medium" : "low";
    const { recommendation, reason } = recommend(p, { query, title, body, sameCluster, intentClash, commercial, level }, c);
    hits.push({
      pageId: p.id, url: p.url, title: p.title, pageType: p.page_type, status: p.status, intent: p.primary_intent, primaryQuery: p.primary_query,
      scores: { query: round(query), title: round(title), body: round(body) }, sameCluster, intentClash, commercial,
      shared: sharedTermsVec(cTf, tfCache.get(p.id) ?? (tfCache.set(p.id, termFreq([...tokens(`${p.title} ${p.primary_query ?? ""}`), ...(doc ? doc.slice(0, 600) : [])])), tfCache.get(p.id)!), w, 8),
      overlap: round(overlap), level, recommendation, reason,
    });
  }
  return hits.sort((a, b) => b.overlap - a.overlap).slice(0, limit);
}

function recommend(p: SeoPageRow, s: { query: number; title: number; body: number; sameCluster: boolean; intentClash: boolean; commercial: boolean; level: string }, c: Candidate): { recommendation: OverlapHit["recommendation"]; reason: string } {
  if (s.commercial && (c.intent === "informational" || !c.intent))
    return { recommendation: "reposition", reason: `The commercial page ${p.url} owns a similar query. Keep this piece informational and link to that page, rather than targeting the same query.` };
  if (s.commercial) return { recommendation: "reject", reason: `${p.url} already owns this commercial query.` };
  if (s.level === "high" && p.status === "live") return { recommendation: s.body > 0.6 ? "consolidate" : "update", reason: `${p.url} already addresses substantially the same query. Update or expand it instead of creating a new URL.` };
  if (s.level === "high") return { recommendation: "merge", reason: `A ${p.status} page (${p.url}) targets substantially the same query. Merge the two plans.` };
  if (s.level === "medium" && s.sameCluster) return { recommendation: "expand", reason: `Related to ${p.url} in the same cluster. Create only if the search intent and scope are clearly distinct; otherwise expand that page.` };
  return { recommendation: "create", reason: "Overlap is limited; record the distinct scope and link the pages where relevant." };
}

/** The overall recommendation for a candidate given its hits. */
export function overallRecommendation(hits: OverlapHit[]): { recommendation: OverlapHit["recommendation"]; reason: string } {
  const top = hits[0];
  if (!top || top.level === "low") return { recommendation: "create", reason: "No existing or planned page targets a similar query." };
  return { recommendation: top.recommendation, reason: top.reason };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
