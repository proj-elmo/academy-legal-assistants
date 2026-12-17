/**
 * Pure, deterministic helpers for the internal link graph: HTML link extraction, click-depth BFS,
 * recommendation scoring, anchor-text variation, link insertion into Markdown and finding ids.
 * No I/O here, so the same maths is unit-tested and shared by the Worker, the API and the CLI.
 */
import { cosine, jaccard, phraseSimilarity, tokens, type Vec } from "./text";

// ---------------------------------------------------------------------------------------------
// Finding ids
// ---------------------------------------------------------------------------------------------

/** Deterministic id of an audit finding: `<kind>:<page>[:<detail>]`. */
export function findingId(kind: string, page: string | null, detail?: string | null): string {
  return [kind, page ?? "-", ...(detail ? [detail] : [])].join(":").slice(0, 400);
}

// ---------------------------------------------------------------------------------------------
// Link extraction from rendered HTML
// ---------------------------------------------------------------------------------------------

export interface ExtractedLink { href: string; raw: string; text: string; location: "body" | "nav" | "footer" | "header"; noncanonical: boolean }

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
const stripTags = (s: string) => decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** Normalise an href to a canonical internal path; null when external or not a page link. */
export function normaliseHref(href: string, origins: string[]): { path: string; noncanonical: boolean } | null {
  let h = decode(href.trim());
  if (!h || h.startsWith("#") || /^(mailto|tel|javascript|data):/i.test(h)) return null;
  for (const o of origins) if (h.toLowerCase().startsWith(o.toLowerCase())) { h = h.slice(o.length) || "/"; break; }
  if (/^https?:\/\//i.test(h) || h.startsWith("//") || !h.startsWith("/")) return null;
  const noHash = h.split("#")[0];
  const [p, q] = noHash.split("?");
  if (/^\/(api|_astro|fonts|img|images|favicon|og|badges|insights-media)\b/.test(p) || /\.(png|jpe?g|svg|webp|gif|css|js|xml|txt|pdf|ico|woff2?)$/i.test(p)) return null;
  let path = p.length > 1 ? p.replace(/\/+$/, "") : p;
  const lower = path.toLowerCase();
  const keepQuery = /^\/(r\/|checkout)/.test(lower);
  // Queries are flagged only on article URLs: filters and form pre-fills on utility pages are intended.
  const noncanonical = path !== p || lower !== path || (!!q && /^\/insights\/[a-z0-9-]+$/.test(lower));
  path = lower;
  return { path: keepQuery && q ? `${path}?${q}` : path, noncanonical };
}

/**
 * Extract `<a href>` links from a rendered page. Links inside `<main>` are contextual ("body");
 * links in the site header/nav and footer are classified separately by where they sit.
 */
export function extractLinks(html: string, origins: string[] = []): { links: ExtractedLink[]; title: string | null; headings: string[] } {
  const mainStart = html.search(/<main[\s>]/i);
  const mainEnd = mainStart >= 0 ? html.indexOf("</main>", mainStart) : -1;
  const footerStart = html.search(/<footer[\s>]/i);
  const ranges: [number, number, ExtractedLink["location"]][] = [];
  if (mainStart >= 0) ranges.push([mainStart, mainEnd < 0 ? html.length : mainEnd, "body"]);
  const locate = (i: number): ExtractedLink["location"] => {
    for (const [a, b, l] of ranges) if (i >= a && i < b) return l;
    if (footerStart >= 0 && i > footerStart && (mainEnd < 0 || i > mainEnd || footerStart < mainStart)) return "footer";
    return mainStart >= 0 && i < mainStart ? "nav" : "footer";
  };
  const links: ExtractedLink[] = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const attrs = m[1];
    const hm = /\shref\s*=\s*("([^"]*)"|'([^']*)')/i.exec(" " + attrs);
    if (!hm) continue;
    const raw = hm[2] ?? hm[3] ?? "";
    const n = normaliseHref(raw, origins);
    if (!n) continue;
    const label = /aria-label\s*=\s*"([^"]*)"/i.exec(attrs)?.[1];
    links.push({ href: n.path, raw, text: (stripTags(m[2]) || (label ? decode(label) : "")).slice(0, 200), location: locate(m.index), noncanonical: n.noncanonical });
  }
  const title = /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const mainHtml = mainStart >= 0 ? html.slice(mainStart, mainEnd < 0 ? undefined : mainEnd) : html;
  const headings = [...mainHtml.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/gi)].map((h) => stripTags(h[1])).filter(Boolean).slice(0, 60);
  return { links, title: title ? stripTags(title) : null, headings };
}

// ---------------------------------------------------------------------------------------------
// Click depth
// ---------------------------------------------------------------------------------------------

/** Breadth-first click depth from the start pages over directed edges (source url → dest url). */
export function bfsDepth(edges: [string, string][], starts: string[]): Map<string, number> {
  const adj = new Map<string, string[]>();
  for (const [a, b] of edges) { const l = adj.get(a); if (l) l.push(b); else adj.set(a, [b]); }
  const depth = new Map<string, number>();
  const queue: string[] = [];
  for (const s of starts) if (!depth.has(s)) { depth.set(s, 0); queue.push(s); }
  for (let i = 0; i < queue.length; i++) {
    const u = queue[i];
    const d = depth.get(u)!;
    for (const v of adj.get(u) ?? []) if (!depth.has(v)) { depth.set(v, d + 1); queue.push(v); }
  }
  return depth;
}

// ---------------------------------------------------------------------------------------------
// Recommendation scoring
// ---------------------------------------------------------------------------------------------

export interface PageProfile {
  id: string; url: string; title: string; pageType: string; status: string; clusterId: string | null; cornerstoneId: string | null; isCornerstone: boolean;
  queries: string[]; entities: string[]; products: string[]; modules: string[]; vec: Vec; source: string;
}

export interface CandidateScore { score: number; kind: string; reasons: string[] }

/** Weighted, documented score for linking `src` → `dst`. 0..1 (rounded to 3 dp). */
export function scoreCandidate(src: PageProfile, dst: PageProfile): CandidateScore {
  const reasons: string[] = [];
  const topical = cosine(src.vec, dst.vec);
  let phrase = 0;
  for (const a of [src.title, ...src.queries]) for (const b of [dst.title, ...dst.queries]) phrase = Math.max(phrase, phraseSimilarity(a, b));
  const ent = jaccard(src.entities.map((e) => e.toLowerCase()), dst.entities.map((e) => e.toLowerCase()));
  let score = 0.45 * topical + 0.2 * phrase + 0.1 * ent;
  if (topical >= 0.15) reasons.push(`topic similarity ${topical.toFixed(2)}`);
  if (phrase >= 0.25) reasons.push(`related queries/titles (${phrase.toFixed(2)})`);
  if (ent > 0) reasons.push(`shared entities (${ent.toFixed(2)})`);
  let kind = "outbound-new";
  const same = !!src.clusterId && src.clusterId === dst.clusterId;
  if (same) { score += 0.12; reasons.push("same topic cluster"); kind = "cluster"; }
  else if (src.clusterId && dst.clusterId && topical >= 0.12) { kind = "cross-cluster"; reasons.push("complementary cluster"); }
  if (src.cornerstoneId === dst.id) { score += 0.25; kind = "cornerstone"; reasons.push("destination is this page's cornerstone"); }
  else if (src.isCornerstone && dst.cornerstoneId === src.id) { score += 0.18; kind = "cluster"; reasons.push("supporting page of this cornerstone"); }
  const sharedProducts = src.products.filter((p) => dst.products.includes(p));
  if ((dst.pageType === "commercial" || dst.pageType === "educational") && sharedProducts.length && src.pageType !== "commercial") {
    score += 0.15; kind = dst.pageType === "commercial" ? "commercial" : kind; reasons.push(`next step for ${sharedProducts.join(", ")}`);
  }
  const sharedModules = src.modules.filter((m) => dst.modules.includes(m));
  if (sharedModules.length) { score += 0.05; reasons.push(`shared modules ${sharedModules.slice(0, 3).join(", ")}`); }
  // Commercial pages link out sparingly: damp recommendations sourced from them.
  if (src.pageType === "commercial" && dst.pageType === "commercial") score *= 0.5;
  return { score: Math.round(Math.min(1, score) * 1000) / 1000, kind, reasons };
}

// ---------------------------------------------------------------------------------------------
// Anchor text
// ---------------------------------------------------------------------------------------------

/** Tidy a page title into an anchor ("Legal assistant certification | ALA" → "legal assistant certification"). */
export function anchorFromTitle(title: string): string {
  let t = title.split(/\s[|·–—]\s/)[0].trim();
  t = t.replace(/[:?!.]+$/, "");
  return t.length > 70 ? t.slice(0, 70).replace(/\s+\S*$/, "") : t;
}

/** Candidate anchors for a destination, most specific first, de-duplicated (case-insensitive). */
export function anchorCandidates(dst: { title: string; queries: string[]; topic?: string | null }): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const a of [dst.queries[0], anchorFromTitle(dst.title), ...dst.queries.slice(1), dst.topic ?? ""]) {
    const v = (a ?? "").trim();
    if (v.length < 4) continue;
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k); out.push(v);
  }
  return out;
}

/**
 * Choose an anchor: prefer a candidate that appears naturally in the source text, and avoid
 * reusing an anchor already used to link to this destination (exact-match repetition).
 */
export function chooseAnchor(candidates: string[], used: Map<string, number>, sourceText = ""): string | null {
  if (!candidates.length) return null;
  const text = sourceText.toLowerCase();
  const scored = candidates.map((c, i) => {
    const k = c.toLowerCase();
    const uses = used.get(k) ?? 0;
    const inText = text ? text.includes(k) : false;
    return { c, s: (inText ? 2 : 0) - uses * 1.5 - i * 0.1 };
  });
  scored.sort((a, b) => b.s - a.s);
  return scored[0].c;
}

// ---------------------------------------------------------------------------------------------
// Link insertion into Markdown
// ---------------------------------------------------------------------------------------------

const STOPWORDS = new Set("a an and are as at be by for from how in is it of on or the to what when where which who why with your you do does can".split(" "));

/** Phrases (2–5 words) from a destination's queries and title that could carry a link naturally. */
export function linkPhrases(dst: { title: string; queries: string[] }, max = 24): string[] {
  const out = new Map<string, number>();
  const add = (p: string, w: number) => { const k = p.trim().toLowerCase(); if (k.length >= 6 && (out.get(k) ?? -1) < w) out.set(k, w); };
  const srcs = [...dst.queries, anchorFromTitle(dst.title)].filter(Boolean);
  for (const s of srcs) {
    const words = s.replace(/[^\p{L}\p{N}'’\s-]/gu, " ").split(/\s+/).filter(Boolean);
    add(words.join(" "), 10 + words.length);
    for (let n = Math.min(5, words.length - 1); n >= 2; n--) {
      for (let i = 0; i + n <= words.length; i++) {
        const g = words.slice(i, i + n);
        if (STOPWORDS.has(g[0].toLowerCase()) || STOPWORDS.has(g[g.length - 1].toLowerCase())) continue;
        if (tokens(g.join(" ")).length < 2) continue;
        add(g.join(" "), n);
      }
    }
  }
  return [...out].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, max).map(([p]) => p);
}

export interface Insertion { find: string; replace: string; phrase: string; matched: string }

function escapeRe(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

/**
 * Find a sentence in the Markdown body containing one of the phrases (whole words, outside
 * existing links, inline code, headings, fences, tables and directives), unique in the body, and
 * return it with a Markdown link inserted around the first match. Never rewrites anything else.
 */
export function proposeLinkInsertion(body: string, phrases: string[], href: string): Insertion | null {
  if (!body || body.includes(`](${href})`)) return null;
  const lines = body.split("\n");
  let inFence = false;
  const sentences: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    if (/^(```|~~~)/.test(t)) { inFence = !inFence; continue; }
    if (inFence || !t || /^#{1,6}\s/.test(t) || t.startsWith("|") || t.startsWith("{{") || /^>\s*\[!/.test(t) || /^!\[/.test(t) || /^(-{3,}|\*{3,})$/.test(t)) continue;
    const content = t.replace(/^>\s*/, "").replace(/^([-*+]|\d+[.)])\s+/, "");
    for (const s of content.split(/(?<=[.!?])\s+(?=[A-Z0-9“"(])/)) if (s.length >= 25) sentences.push(s);
  }
  for (const phrase of phrases) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRe(phrase)})(?=$|[^\\p{L}\\p{N}])`, "iu");
    for (const s of sentences) {
      const m = re.exec(s);
      if (!m) continue;
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      // Skip matches inside an existing link, inline code or emphasis markers spanning the match.
      const before = s.slice(0, start);
      if ((before.match(/\[/g)?.length ?? 0) > (before.match(/\]/g)?.length ?? 0)) continue;
      if ((before.match(/`/g)?.length ?? 0) % 2 === 1) continue;
      if (/\]\([^)]*$/.test(before)) continue;
      if (/\{\{[^}]*$/.test(before)) continue;
      if (body.split(s).length !== 2) continue; // the sentence must occur exactly once
      const replace = `${s.slice(0, start)}[${s.slice(start, end)}](${href})${s.slice(end)}`;
      return { find: s, replace, phrase, matched: s.slice(start, end) };
    }
  }
  return null;
}

/** Apply a find/replace amendment; null when `find` no longer occurs exactly once. */
export function applyFindReplace(body: string, find: string, replace: string): string | null {
  if (!find) return null;
  const parts = body.split(find);
  if (parts.length !== 2) return null;
  return parts[0] + replace + parts[1];
}

/** The heading under which the best-matching text sits, for a "suggested location" hint. */
export function bestHeading(headings: string[], target: string[]): string | null {
  let best: { h: string; s: number } | null = null;
  for (const h of headings) {
    let s = 0;
    for (const t of target) s = Math.max(s, phraseSimilarity(h, t));
    if (!best || s > best.s) best = { h, s };
  }
  return best && best.s > 0.05 ? best.h : headings[0] ?? null;
}

/** The audit_log user id for an actor string: "user:<id>" or a bare user id → id; agents/system/import → null. */
export function auditActor(actor: string | null | undefined): string | null {
  if (!actor) return null;
  if (actor.startsWith("user:")) return actor.slice(5);
  return actor.includes(":") ? null : actor;
}
