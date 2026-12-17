/**
 * Deterministic text analysis for editorial planning: tokenising, light stemming, term vectors,
 * cosine and Jaccard similarity, and keyword overlap. No external services, no embeddings.
 * Scores are Academy metrics for spotting *potential* overlap; they are not search-engine signals.
 */

const STOP = new Set(
  ("a an and are as at be been being but by can could did do does doing for from had has have having he her hers him his how i if in into is it its " +
    "itself just me more most my no nor not of off on once only or other our ours out over own same she should so some such than that the their theirs " +
    "them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you " +
    "your yours also may might must shall about after again against all any because before below between both down during each few further here " +
    "uk england wales").split(/\s+/),
);

/** Lowercase words with very light suffix stripping so "qualifications" ~ "qualification". */
export function tokens(text: string): string[] {
  return (text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? [])
    .map((w) => w.replace(/'s$/, ""))
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

export function stem(w: string): string {
  if (w.length <= 4) return w;
  for (const [suf, rep] of [["ies", "y"], ["sses", "ss"], ["ing", ""], ["edly", ""], ["ed", ""], ["ers", "er"], ["s", ""]] as const) {
    if (w.endsWith(suf) && w.length - suf.length >= 3) {
      if (suf === "s" && /(ss|us|is)$/.test(w)) return w;
      return w.slice(0, -suf.length) + rep;
    }
  }
  return w;
}

/** Word n-grams (default bigrams) for phrase-level overlap. */
export function ngrams(toks: string[], n = 2): string[] {
  const out: string[] = [];
  for (let i = 0; i + n <= toks.length; i++) out.push(toks.slice(i, i + n).join(" "));
  return out;
}

export type Vec = Map<string, number>;

export function termFreq(toks: string[]): Vec {
  const v: Vec = new Map();
  for (const t of toks) v.set(t, (v.get(t) ?? 0) + 1);
  return v;
}

/** Inverse document frequency over a corpus of token lists. */
export function idf(docs: string[][]): Map<string, number> {
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const n = Math.max(1, docs.length);
  const out = new Map<string, number>();
  for (const [t, c] of df) out.set(t, Math.log(1 + n / c));
  return out;
}

export function tfidf(toks: string[], weights?: Map<string, number>): Vec {
  const tf = termFreq(toks);
  if (!weights) return tf;
  const v: Vec = new Map();
  for (const [t, c] of tf) v.set(t, c * (weights.get(t) ?? Math.log(2)));
  return v;
}

export function cosine(a: Vec, b: Vec): number {
  let dot = 0, na = 0, nb = 0;
  for (const [, x] of a) na += x * x;
  for (const [, y] of b) nb += y * y;
  if (!na || !nb) return 0;
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  for (const [t, x] of small) { const y = big.get(t); if (y) dot += x * y; }
  return dot / Math.sqrt(na * nb);
}

export function jaccard<T>(a: Iterable<T>, b: Iterable<T>): number {
  const A = new Set(a), B = new Set(b);
  if (!A.size && !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Similarity of two short strings (titles, queries): token Jaccard blended with bigram Jaccard. */
// Short phrases (queries, titles) are compared thousands of times in an overlap scan: memoise their
// token and bigram lists. Bounded, so long-running isolates cannot grow it without limit.
const phraseMemo = new Map<string, { t: string[]; g: string[] }>();
function phrase(s: string) {
  let m = phraseMemo.get(s);
  if (!m) {
    const t = tokens(s);
    m = { t, g: ngrams(t) };
    if (phraseMemo.size > 5000) phraseMemo.clear();
    phraseMemo.set(s, m);
  }
  return m;
}

export function phraseSimilarity(a: string, b: string): number {
  const A = phrase(a), B = phrase(b);
  return 0.6 * jaccard(A.t, B.t) + 0.4 * jaccard(A.g, B.g);
}

/** Token count of a short phrase (memoised). */
export const phraseTokenCount = (s: string) => phrase(s).t.length;

/** Shared salient terms between two term-frequency vectors, most informative first. */
export function sharedTermsVec(A: Vec, B: Vec, weights?: Map<string, number>, limit = 12): string[] {
  const shared: [string, number][] = [];
  for (const [t, x] of A) { const y = B.get(t); if (y) shared.push([t, Math.min(x, y) * (weights?.get(t) ?? 1)]); }
  return shared.sort((p, q) => q[1] - p[1]).slice(0, limit).map(([t]) => t);
}

/** Shared salient terms between two texts, most informative first. */
export function sharedTerms(a: string, b: string, weights?: Map<string, number>, limit = 12): string[] {
  const A = termFreq(tokens(a)), B = termFreq(tokens(b));
  const shared: [string, number][] = [];
  for (const [t, x] of A) { const y = B.get(t); if (y) shared.push([t, Math.min(x, y) * (weights?.get(t) ?? 1)]); }
  return shared.sort((p, q) => q[1] - p[1]).slice(0, limit).map(([t]) => t);
}

/** Plain text from Markdown (for indexing, reading time and similarity). */
export function plainFromMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^>\s*\[![A-Z]+\][^\n]*/gm, " ")
    .replace(/[#>*_`|~-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function wordCount(text: string): number {
  return (text.match(/[A-Za-z0-9’']+/g) ?? []).length;
}

/** Reading time at 230 words a minute, plus a little for each interactive element. */
export function readingMinutes(words: number, interactives = 0): number {
  return Math.max(1, Math.round(words / 230 + interactives * 0.75));
}
