/**
 * Editorial copy linter (deterministic, no runtime AI). Flags writing patterns that BRAND_VOICE.md
 * discourages so an editor can review them. It never rewrites text. Each finding carries a rule id,
 * a severity and the matched excerpt.
 *
 * Severities:
 *  - "error": almost always wrong for the Academy (prohibited phrases, American spellings, false
 *    certification claims, colon titles on Insights articles).
 *  - "warn": usually worth rewriting (em dashes, "whether you're", "not just X", exclamations).
 *  - "info": a pattern to check by eye (lists of three, imperative runs). Genuine factual lists are fine.
 */

export type LintSeverity = "error" | "warn" | "info";
export interface LintFinding { rule: string; severity: LintSeverity; line: number; excerpt: string; message: string }

/** Prohibited and discouraged phrases (see BRAND_VOICE.md §7). Matched case-insensitively. */
export const DISCOURAGED: { re: RegExp; label: string; severity?: LintSeverity; key: string }[] = [
  ["unlock (your|the|new)?\\s*(potential|opportunit|future|career)", "unlock your potential"],
  ["empower(s|ing|ed)?\\b", "empower"],
  ["elevate (your|their)", "elevate your career"],
  ["embark(ing)? on", "embark on"],
  ["transform (your|their) (career|future|prospects)", "transform your career"],
  ["(take|taking) (your|their) career to the next level", "next level"],
  ["(your|the) (journey|future) starts here", "journey starts here"],
  ["where (ambition|tradition(al)? learning) meets", "where X meets Y"],
  ["bridg(e|es|ing) the gap", "bridge the gap"],
  ["revolution(ise|ize|ary|ising)", "revolutionise"],
  ["cutting[- ]edge", "cutting-edge"],
  ["game[- ]chang(ing|er)", "game-changing"],
  ["seamless(ly)?", "seamless"],
  ["dynamic ecosystem", "dynamic ecosystem"],
  ["holistic", "holistic"],
  ["future[- ]ready", "future-ready"],
  ["future[- ]proof", "future-proof"],
  ["world[- ]class", "world-class"],
  ["best[- ]in[- ]class", "best-in-class"],
  ["unparalleled", "unparalleled"],
  ["designed (to empower|for success)", "designed for success"],
  ["navigat(e|ing) the (complexit|landscape|world)", "navigate the complexities"],
  ["in today'?s (rapidly |ever[- ])?(evolving|changing|fast[- ]paced|competitive)", "in today's evolving landscape"],
  ["ever[- ](evolving|changing)", "ever-evolving"],
  ["fast[- ]paced", "fast-paced"],
  ["more than just a", "more than just a course"],
  ["a new (era|standard) (of|in)", "a new era/standard"],
  ["real[- ]world impact", "real-world impact"],
  ["meaningful outcomes", "meaningful outcomes"],
  ["level up", "level up"],
  ["stand out from the crowd", "stand out from the crowd"],
  ["\\bdelve", "delve"],
  ["\\btapestry", "tapestry"],
  ["\\brealm\\b", "realm"],
  ["\\bleverag(e|ing)\\b", "leverage"],
  ["\\brobust\\b", "robust"],
  ["\\bsupercharg", "supercharge"],
  ["\\bjourney\\b", "journey", "warn"],
  ["\\bcrucial\\b", "crucial", "warn"],
  ["\\bpivotal\\b", "pivotal", "warn"],
  ["it'?s (important|worth) (to note|noting)", "it's important to note", "warn"],
  ["start your journey|discover what'?s possible", "generic CTA"],
  ["you'?re (a superstar|crushing it|on fire)|awesome work|keep slaying|xp unlocked", "childish feedback"],
].map(([re, label, severity]) => {
  // Literal prefix used as a cheap pre-check ("" when the pattern starts with a group).
  const key = (/^(?:\\b)?([a-z' ]{4,})/.exec(re as string)?.[1] ?? "").trim();
  return { re: new RegExp(re as string, "i"), label: label as string, severity: (severity as LintSeverity) ?? "error", key };
});

/** American spellings with their British forms. Word-boundary, case-insensitive. */
export const AMERICAN: [string, string][] = [
  ["enrollment", "enrolment"], ["enrollments", "enrolments"], ["organization", "organisation"], ["organizations", "organisations"],
  ["organize", "organise"], ["organized", "organised"], ["organizing", "organising"], ["specialize", "specialise"], ["specialized", "specialised"],
  ["specializing", "specialising"], ["recognize", "recognise"], ["recognized", "recognised"], ["realize", "realise"], ["prioritize", "prioritise"],
  ["customize", "customise"], ["customized", "customised"], ["optimize", "optimise"], ["summarize", "summarise"], ["summarized", "summarised"],
  ["analyze", "analyse"], ["analyzed", "analysed"], ["standardize", "standardise"], ["finalize", "finalise"], ["authorize", "authorise"],
  ["authorized", "authorised"], ["minimize", "minimise"], ["maximize", "maximise"], ["apologize", "apologise"], ["emphasize", "emphasise"],
  ["color", "colour"], ["colors", "colours"], ["behavior", "behaviour"], ["favor", "favour"], ["favorite", "favourite"], ["honor", "honour"],
  ["labor", "labour"], ["center", "centre"], ["centers", "centres"], ["catalog", "catalogue"], ["defense", "defence"], ["offense", "offence"],
  ["traveling", "travelling"], ["canceled", "cancelled"], ["canceling", "cancelling"], ["modeling", "modelling"], ["labeled", "labelled"],
  ["fulfill", "fulfil"], ["enroll", "enrol"], ["skillful", "skilful"], ["mold", "mould"], ["gray", "grey"], ["practicing", "practising"],
  ["licensed to practice", "licensed to practise"], ["programs", "programmes"], ["program", "programme"],
];

export const AMERICAN_MAP = new Map(AMERICAN.map(([us, uk]) => [us, uk]));

/** Phrases that describe obvious interface behaviour. */
const REDUNDANT_UI = /\b(click (here|the button)|use the (form|button) below|below you(?:'ll| will) find|this page (shows|lets you|allows you)|simply (click|enter|select))\b/i;

/** Imperative openers that read as generic marketing when stacked. */
const GENERIC_IMPERATIVES = /^(unlock|discover|elevate|transform|empower|boost|master|supercharge|accelerate|achieve|excel|grow|thrive|succeed|join|start|get|take|learn|explore)\b/i;

export interface LintOptions {
  /** "markdown" for article bodies, "markup" for Astro/HTML/TS source (strips code), "text" for plain strings. */
  kind?: "markdown" | "markup" | "text" | "code";
  /** An Insights article title to check against the title rule. */
  articleTitle?: string;
  /** Skip rules by id. */
  skip?: string[];
}

const KEEP_ATTRS = /^(title|description|alt|placeholder|aria-label|label|summary|heading|lede|eyebrow|subtitle|sub|note|caption|text|intro|cta|ctaLabel|ogTitle|ogDescription|content|q|a|question|answer|hint|tagline|kicker|body)$/;

/** Replace every character except newlines with spaces (keeps offsets and line numbers). */
const blankOut = (m: string) => m.replace(/[^\n]/g, " ");

/** True for a string literal that reads as prose rather than code (a few words, letters, no paths). */
function proseLike(v: string): boolean {
  const t = v.replace(/<[^>]+>/g, " ").replace(/\$\{[^}]*\}/g, " X ").trim();
  if (t.split(/\s+/).length < 3) return false;
  if (/^[\/.#~@]|^https?:|[;{}]|=>|\b(px|rem|var\(|rgba?\()/.test(t)) return false;
  return /[a-z]{3,}/i.test(t);
}

/**
 * Keep only the prose in a code string: the contents of string literals that look like prose.
 * Used for TypeScript files and for Astro frontmatter and `{…}` expressions.
 */
function codeProse(src: string, from: number, to: number, out: string[]) {
  let i = from;
  while (i < to) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") { while (i < to && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 || e > to ? to : e + 2; continue; }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < to && src[j] !== c) { if (src[j] === "\\") j++; else if (c !== "`" && src[j] === "\n") break; j++; }
      const val = src.slice(i + 1, j);
      if (proseLike(val)) for (let k = i + 1; k < j; k++) out[k] = src[k] === "<" || src[k] === ">" ? " " : src[k];
      // Strip inline HTML tags from kept literals so attributes are not linted.
      if (proseLike(val)) { const re = /<[^>]*>|\$\{[^}]*\}/g; let m: RegExpExecArray | null; while ((m = re.exec(val))) for (let k = 0; k < m[0].length; k++) if (src[i + 1 + m.index + k] !== "\n") out[i + 1 + m.index + k] = " "; }
      i = j + 1; continue;
    }
    i++;
  }
}

/** Remove code from Astro/TS source so prose is linted, keeping line numbers stable. */
export function proseOnly(src: string, kind: LintOptions["kind"] | "code" = "text"): string {
  if (kind === "code") { const out = blankOut(src).split(""); codeProse(src, 0, src.length, out); return out.join(""); }
  if (kind === "markup") {
    const out = blankOut(src).split("");
    let i = 0;
    const fm = /^---\n[\s\S]*?\n---/.exec(src);
    if (fm) { codeProse(src.replace(/^\s*import [^\n]*$/gm, blankOut), 0, fm[0].length, out); i = fm[0].length; }
    const n = src.length;
    while (i < n) {
      const c = src[i];
      if (c === "<") {
        const lower = src.slice(i, i + 8).toLowerCase();
        if (lower.startsWith("<script") || lower.startsWith("<style")) { const close = lower.startsWith("<script") ? "</script>" : "</style>"; const e = src.toLowerCase().indexOf(close, i); i = e < 0 ? n : e + close.length; continue; }
        if (src.startsWith("<!--", i)) { const e = src.indexOf("-->", i); i = e < 0 ? n : e + 3; continue; }
        // A tag: keep only whitelisted attribute values.
        let j = i + 1, depth = 0;
        while (j < n && !(src[j] === ">" && depth === 0)) {
          if (src[j] === "{") depth++; else if (src[j] === "}") depth--;
          j++;
        }
        const tag = src.slice(i, j);
        const re = /([a-zA-Z_:][-\w:.]*)\s*=\s*("([^"]*)"|\{([^}]*)\})/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(tag))) {
          if (!KEEP_ATTRS.test(m[1])) continue;
          const at = i + m.index + m[0].indexOf(m[2]);
          if (m[3] !== undefined) { if (proseLike(m[3])) for (let k = 1; k <= m[3].length; k++) out[at + k] = src[at + k]; }
          else codeProse(src, at, at + m[2].length, out);
        }
        i = j + 1; continue;
      }
      if (c === "{") {
        let j = i + 1, depth = 1;
        while (j < n && depth) { if (src[j] === "{") depth++; else if (src[j] === "}") depth--; j++; }
        codeProse(src, i + 1, j - 1, out);
        i = j; continue;
      }
      out[i] = c; i++;
    }
    return out.join("").replace(/&nbsp;/g, "      ").replace(/&amp;/g, "&    ").replace(/&rsquo;/g, "'      ").replace(/&mdash;/g, "—      ");
  }
  let s = src;
  if (kind === "markdown") {
    s = s.replace(/^```[\s\S]*?^```/gm, blankOut).replace(/\{\{[^}]*\}\}/g, blankOut).replace(/\]\([^)]*\)/g, (m) => "]" + blankOut(m.slice(1)));
  }
  return s;
}

function lineIndex(text: string) { const starts = [0]; for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1); return starts; }
function lineOf(starts: number[], idx: number) { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; } return lo + 1; }
function excerptAt(text: string, idx: number, len: number) { return text.slice(Math.max(0, idx - 30), Math.min(text.length, idx + len + 30)).replace(/\s+/g, " ").trim(); }

/** Sentences in a block of prose (rough, deterministic). */
export function sentences(text: string): { s: string; idx: number }[] {
  const out: { s: string; idx: number }[] = [];
  const re = /[^.!?\n]+[.!?]+|[^.!?\n]+$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) { const s = m[0].trim(); if (s) out.push({ s, idx: m.index }); }
  return out;
}

export function lintCopy(src: string, opts: LintOptions = {}): LintFinding[] {
  const text = proseOnly(src, opts.kind ?? "text");
  const skip = new Set(opts.skip ?? []);
  const out: LintFinding[] = [];
  const starts = lineIndex(text);
  const add = (rule: string, severity: LintSeverity, idx: number, len: number, message: string) => {
    if (!skip.has(rule)) out.push({ rule, severity, line: lineOf(starts, idx), excerpt: excerptAt(text, idx, len), message });
  };

  const lower = text.toLowerCase();
  const words = new Set(lower.match(/[a-z]+/g) ?? []);
  const hasWordStart = (k: string) => { const w = k.split(/[^a-z]/)[0]; if (!w) return true; if (words.has(w)) return true; for (const x of words) if (x.startsWith(w)) return true; return false; };
  // Discouraged phrases: a cheap literal pre-check, then the phrase's own regex only where it could match.
  for (const d of DISCOURAGED) {
    if (d.key && !hasWordStart(d.key)) continue;
    const re = new RegExp(d.re.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) add("discouraged-phrase", d.severity ?? "error", m.index, m[0].length, `Discouraged phrase: "${d.label}". Rewrite the idea with concrete information.`);
  }

  { const present = AMERICAN.filter(([us]) => words.has(us.split(" ")[0]));
    const re = present.length ? new RegExp(`\\b(?:${present.map(([us]) => us.replace(/ /g, "\\s+")).sort((x, y) => y.length - x.length).join("|")})\\b`, "gi") : null;
    let m: RegExpExecArray | null;
    while (re && (m = re.exec(text))) {
      const us = m[0].toLowerCase().replace(/\s+/g, " "); const uk = AMERICAN_MAP.get(us)!;
      if (/^programs?$/i.test(us) && /(computer|software|tv|television|install|run the|email)\s*$/i.test(text.slice(Math.max(0, m.index - 20), m.index))) continue;
      if (/^'s Inn/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 6))) continue;
      if (/^[-:=([]/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 1)) || /[-.$#]$/.test(text.slice(m.index - 1, m.index))) continue;
      add("american-spelling", "error", m.index, m[0].length, `American spelling "${m[0]}": use "${uk}".`);
    } }

  // Em dashes (and spaced en dashes used as dashes).
  { const re = /—| – /g; let m: RegExpExecArray | null; while ((m = re.exec(text))) add("em-dash", "warn", m.index, 1, "Dash used as punctuation. Prefer a full stop, comma, colon or brackets."); }

  // Recognisable AI sentence patterns.
  const patterns: [string, RegExp, LintSeverity, string][] = [
    ["not-just", /\b(it'?s|this is|is) not (just|only|merely) [^.?!]{1,60}[.,;]\s*(it'?s|it is|but)\b/gi, "warn", "\"It's not just X, it's Y\" construction."],
    ["not-just", /\bnot (just|only) [^.?!]{1,40}, but\b/gi, "warn", "\"Not just X, but Y\" construction."],
    ["whether-youre", /\bwhether you'?re\b/gi, "warn", "\"Whether you're X or Y\" opening."],
    ["from-x-to-y", /\bfrom [a-z][^.?!,]{1,40} to [a-z][^.?!,]{1,40}(,|\.|and)/gi, "info", "\"From X to Y\" construction. Fine for a genuine range (dates, stages)."],
    ["exclamation", /[a-z)]![\s"'<]/gi, "warn", "Exclamation mark. Celebrate in a restrained way."],
    ["rhetorical-question", /\?\s+(The answer|Simple|Easy|Yes|No)[.:,]/g, "info", "Rhetorical question followed by its own answer."],
    ["redundant-ui", new RegExp(REDUNDANT_UI.source, "gi"), "warn", "Describes obvious interface behaviour."],
  ];
  for (const [rule, re, sev, msg] of patterns) { let m: RegExpExecArray | null; while ((m = re.exec(text))) add(rule, sev, m.index, m[0].length, msg); }

  // Three-part slogans: three consecutive very short sentences ("Learn. Achieve. Excel.").
  const sents = sentences(text);
  for (let i = 0; i + 2 < sents.length; i++) {
    const w = (k: number) => sents[k].s.replace(/[.!?]+$/, "").split(/\s+/).length;
    const frag = (k: number) => w(k) <= 3 && /^[A-Z][a-z]+/.test(sents[k].s) && /[.!]$/.test(sents[k].s) && sents[k].idx - (k > 0 ? sents[k - 1].idx + sents[k - 1].s.length : 0) < 4;
    if (frag(i) && frag(i + 1) && frag(i + 2) && !/\n/.test(text.slice(sents[i].idx, sents[i + 2].idx))) {
      add("triad-slogan", "error", sents[i].idx, sents[i].s.length, "Three-part slogan of fragments.");
      i += 2;
    }
  }
  // Lists of three short items ("knowledge, confidence and credibility"). Anchored on " and " to stay cheap.
  { const abstract = /(ence|ance|ity|ness|ship|ment|ism|ise|ize|ion)$/;
    let at = text.indexOf(" and ");
    while (at >= 0) {
      const back = /([A-Za-z]+(?: [a-z]+)?), ([a-z]+(?: [a-z]+)?),?$/.exec(text.slice(Math.max(0, at - 60), at));
      const fwd = /^ and ([a-z]+(?: [a-z]+)?)\b/.exec(text.slice(at, at + 40));
      if (back && fwd && [back[1], back[2], fwd[1]].filter((x) => abstract.test(x.split(" ").pop()!)).length >= 2)
        add("triad-abstract", "warn", at - back[0].length, back[0].length + fwd[0].length, "List of three abstract nouns. Keep only if each item is a real, distinct component.");
      at = text.indexOf(" and ", at + 5);
    } }
  // Imperative runs: three or more consecutive sentences opening with generic imperatives.
  { let run = 0, start = 0;
    sents.forEach((x, i) => {
      if (GENERIC_IMPERATIVES.test(x.s)) { if (!run) start = x.idx; run++; } else run = 0;
      if (run === 3) add("imperative-run", "info", start, 40, "Three generic imperatives in a row.");
      void i;
    }); }

  // Certification terminology.
  const terms: [RegExp, string][] = [
    [/\b(?<!ALA )Certified Legal Assistant\b/g, "Use the full designation \"ALA Certified Legal Assistant\"."],
    [/\bALA[- ]certified\b(?! Legal)/g, "Write \"ALA Certified\" (capital C) when naming the status."],
    [/\b(accredited|regulated) (qualification|certification|credential)\b/gi, "Never describe ALA certification as accredited or regulated."],
    [/\bcertified paralegal\b|\bqualified paralegal\b/gi, "ALA certification does not confer paralegal status."],
    [/\bguarantee[sd]? (a |you a )?(job|employment|role|interview)/gi, "Do not promise employment outcomes."],
  ];
  const negated = (idx: number) => /\b(not|never|no|isn't|nor|without|neither|must not|don't|cannot|prohibit\w*|such as)\b[^.]{0,50}$/i.test(text.slice(Math.max(0, idx - 70), idx));
  for (const [re, msg] of terms) { let m: RegExpExecArray | null; while ((m = re.exec(text))) { if (/accredited|regulated|paralegal|guarantee/i.test(m[0]) && negated(m.index)) continue;
      // "regulated qualification" as a defined term is fine; flag only when it is said of the Academy's own credential.
      if (/accredited|regulated/i.test(m[0]) && !/\b(ALA|Academy|our|this (course|certification|programme|credential))\b[^.]{0,60}$/i.test(text.slice(Math.max(0, m.index - 80), m.index))) continue; add("terminology", "error", m.index, m[0].length, msg); } }

  // Duplicate headings within the document.
  { const seen = new Map<string, number>();
    const re = opts.kind === "markdown" ? /^#{2,4}\s+(.+)$/gm : /<h[1-4][^>]*>([^<{]{3,120})<\/h[1-4]>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const key = m[1].trim().toLowerCase().replace(/[.?!:]+$/, "");
      if (seen.has(key)) add("duplicate-heading", "warn", m.index, m[0].length, `Heading repeated: "${m[1].trim()}".`);
      else seen.set(key, m.index);
    } }

  if (opts.articleTitle !== undefined) out.push(...lintArticleTitle(opts.articleTitle));
  return out;
}

/** Insights titles: "How to …" or a specific question; never two conjoined headlines ("X: Y", "X — Y"). */
export function lintArticleTitle(title: string): LintFinding[] {
  const out: LintFinding[] = [];
  const t = title.trim();
  if (/[:—–|]/.test(t)) out.push({ rule: "title-conjoined", severity: "error", line: 1, excerpt: t, message: "Article titles must not join two headlines with a colon or dash. Use \"How to …\" or a question." });
  if (!/^how to\b/i.test(t) && !/\?$/.test(t)) out.push({ rule: "title-form", severity: "warn", line: 1, excerpt: t, message: "Prefer a title that starts \"How to …\" or asks a specific question." });
  return out;
}

/** Sentences of 6+ words that appear in several documents (repeated promotional lines). */
export function repeatedSentences(docs: { name: string; text: string }[], minDocs = 3): { sentence: string; docs: string[] }[] {
  const map = new Map<string, Set<string>>();
  for (const d of docs) for (const { s } of sentences(d.text)) {
    const key = s.toLowerCase().replace(/\s+/g, " ").trim();
    if (key.split(" ").length < 6 || /[{}<>=]/.test(key) || !/[a-z]{3}/.test(key)) continue;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key)!.add(d.name);
  }
  return [...map].filter(([, v]) => v.size >= minDocs).map(([sentence, v]) => ({ sentence, docs: [...v] })).sort((a, b) => b.docs.length - a.docs.length);
}

/** Headings used on several pages. */
export function repeatedHeadings(docs: { name: string; src: string; kind: LintOptions["kind"] }[], minDocs = 3) {
  const map = new Map<string, Set<string>>();
  for (const d of docs) {
    const re = d.kind === "markdown" ? /^#{2,4}\s+(.+)$/gm : /<h[1-4][^>]*>([^<{]{3,120})<\/h[1-4]>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(d.src))) { const k = m[1].trim().toLowerCase(); if (!map.has(k)) map.set(k, new Set()); map.get(k)!.add(d.name); }
  }
  return [...map].filter(([, v]) => v.size >= minDocs).map(([heading, v]) => ({ heading, docs: [...v] }));
}
