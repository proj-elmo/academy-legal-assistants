/**
 * Article rendering for ALA Insights.
 *
 * Body format: GitHub-flavoured Markdown. Raw HTML is escaped (never rendered). Only approved,
 * controlled embeds are supported, so no executable content can be inserted through the CMS:
 *
 *   {{exercise:<id>}}                 interactive exercise from ins_exercises (marked on the server)
 *   {{diagram:<course diagram id>}}   an existing Academy diagram from the content registry
 *   {{cta:<product>}}                 contextual call to action: free-lesson | certification | complete | membership | cpd | directory
 *   {{newsletter}}                    ALA Briefing sign-up
 *   {{figure:<image id>|<caption>}}   an image from the Insights image library
 *   ![alt](image:<image id> "caption") the same, Markdown style (external images are refused: no hotlinking)
 *
 *   > [!NOTE] Title / [!TIP] / [!WARNING] / [!KEY] / [!EXAMPLE]   callouts (rest of the quote is the body)
 *
 *   ```chart      {"type":"bar"|"line"|"stacked","title":"","unit":"","source":"","series":[{"name":"","values":[{"label":"","value":1}]}]}
 *   ```timeline   one item per line:  <when> | <title> | <detail>
 *   ```process    one step per line:  <title> | <detail>
 *   ```document   annotated document: header lines, a line "---", body lines with [1] markers, a line "---", then "1: note" lines
 *   ```qa         interview: lines starting "Q:" and "A:" (multi-line answers continue until the next Q:)
 *
 * The result is a list of segments: HTML to set directly, and embeds for the page to render with
 * its own components. Links are collected while rendering so the internal link graph reflects
 * what is actually published.
 */
import { Marked, type Tokens } from "marked";
import { plainFromMarkdown, readingMinutes, wordCount } from "../engine/text";

export type EmbedKind = "exercise" | "diagram" | "cta" | "newsletter" | "figure" | "chart" | "timeline" | "process" | "document" | "qa";

export type Segment =
  | { type: "html"; html: string }
  | { type: "embed"; kind: "exercise" | "diagram" | "cta" | "figure"; id: string; caption?: string; alt?: string }
  | { type: "embed"; kind: "newsletter" }
  | { type: "embed"; kind: "chart"; data: ChartData | null; error?: string }
  | { type: "embed"; kind: "timeline"; items: { when: string; title: string; detail: string }[] }
  | { type: "embed"; kind: "process"; steps: { title: string; detail: string }[] }
  | { type: "embed"; kind: "document"; header: string[]; lines: string[]; notes: { n: string; text: string }[] }
  | { type: "embed"; kind: "qa"; pairs: { q: string; a: string }[] };

export interface ChartData {
  type: "bar" | "line" | "stacked";
  title?: string;
  unit?: string;
  source?: string;
  note?: string;
  series: { name: string; values: { label: string; value: number }[] }[];
}

export interface Heading { id: string; text: string; depth: 2 | 3 }
export interface RenderedLink { href: string; text: string; external: boolean; section: string | null; index: number }

export interface RenderedArticle {
  segments: Segment[];
  headings: Heading[];
  links: RenderedLink[];
  words: number;
  readingMinutes: number;
  embeds: { kind: EmbedKind; id?: string }[];
  /** Problems found while rendering (unknown embed, refused image, invalid chart). Shown in the CMS and checks. */
  warnings: string[];
}

export const CTA_PRODUCTS = ["free-lesson", "certification", "complete", "membership", "cpd", "directory"] as const;
export type CtaProduct = (typeof CTA_PRODUCTS)[number];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;

export function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

/** Normalise an internal href to a site path ("/insights/x"), or null for external/unsupported links. */
export function internalPath(href: string, siteOrigins: string[] = []): string | null {
  if (!href) return null;
  if (href.startsWith("#")) return null;
  let h = href;
  for (const o of siteOrigins) if (h.startsWith(o)) h = h.slice(o.length) || "/";
  if (!h.startsWith("/") || h.startsWith("//")) return null;
  const [path] = h.split("#");
  const [p, q] = path.split("?");
  const clean = p.length > 1 ? p.replace(/\/+$/, "") : p;
  // Keep only the query parameters that change the page's meaning; drop tracking and filters.
  if (q && /^\/(r\/|checkout)/.test(clean)) return `${clean}?${q}`;
  return clean;
}

const CALLOUTS: Record<string, string> = { NOTE: "Note", TIP: "Tip", WARNING: "Important", KEY: "Key point", EXAMPLE: "Example" };

function splitLines(s: string) { return s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean); }

function parseFence(lang: string, text: string): Segment | null {
  switch (lang) {
    case "chart": {
      try {
        const d = JSON.parse(text) as ChartData;
        if (!["bar", "line", "stacked"].includes(d.type) || !Array.isArray(d.series) || !d.series.length) throw new Error("type and series are required");
        for (const s of d.series) if (!Array.isArray(s.values) || s.values.some((v) => typeof v.value !== "number" || !Number.isFinite(v.value))) throw new Error("every value must be a number");
        return { type: "embed", kind: "chart", data: d };
      } catch (e) {
        return { type: "embed", kind: "chart", data: null, error: e instanceof Error ? e.message : "invalid chart" };
      }
    }
    case "timeline":
      return { type: "embed", kind: "timeline", items: splitLines(text).map((l) => { const [when = "", title = "", detail = ""] = l.split("|").map((x) => x.trim()); return { when, title, detail }; }) };
    case "process":
      return { type: "embed", kind: "process", steps: splitLines(text).map((l) => { const [title = "", detail = ""] = l.split("|").map((x) => x.trim()); return { title, detail }; }) };
    case "document": {
      const parts = text.split(/^\s*---\s*$/m);
      const header = parts.length >= 3 ? splitLines(parts[0]) : [];
      const body = (parts.length >= 3 ? parts[1] : parts[0]).split(/\r?\n/).map((l) => l.replace(/\s+$/, ""));
      while (body.length && !body[0].trim()) body.shift();
      while (body.length && !body[body.length - 1].trim()) body.pop();
      const notes = splitLines(parts.length >= 3 ? parts[2] : parts[1] ?? "").map((l) => { const m = /^(\d+)\s*[:.)]\s*(.+)$/.exec(l); return m ? { n: m[1], text: m[2] } : null; }).filter(Boolean) as { n: string; text: string }[];
      return { type: "embed", kind: "document", header, lines: body, notes };
    }
    case "qa": {
      const pairs: { q: string; a: string }[] = [];
      let cur: { q: string; a: string } | null = null;
      for (const raw of text.split(/\r?\n/)) {
        const l = raw.trim();
        if (/^Q:/i.test(l)) { cur = { q: l.slice(2).trim(), a: "" }; pairs.push(cur); }
        else if (/^A:/i.test(l) && cur) cur.a = l.slice(2).trim();
        else if (cur && l) cur.a += (cur.a ? "\n\n" : "") + l;
      }
      return { type: "embed", kind: "qa", pairs };
    }
  }
  return null;
}

export interface RenderOptions {
  /** Origins considered internal (e.g. the production and preview origins). */
  siteOrigins?: string[];
  /** Outbound links to these hostnames get rel="sponsored nofollow". */
  sponsoredHosts?: string[];
}

/** Render an article body. Pure and synchronous: safe to call on every request or in batch jobs. */
export function renderArticle(bodyMd: string, opts: RenderOptions = {}): RenderedArticle {
  const headings: Heading[] = [];
  const links: RenderedLink[] = [];
  const warnings: string[] = [];
  const embeds: { kind: EmbedKind; id?: string }[] = [];
  const used = new Set<string>();
  let section: string | null = null;
  const origins = opts.siteOrigins ?? [];

  const marked: Marked = new Marked({
    gfm: true,
    breaks: false,
    renderer: {
      html({ text }) { return esc(text); },
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const text = inner.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
        const level = Math.min(4, Math.max(2, depth));
        let id = slugify(text) || "section";
        while (used.has(id)) id += "-x";
        used.add(id);
        if (level <= 3) { headings.push({ id, text, depth: level as 2 | 3 }); if (level === 2) section = text; }
        return `<h${level} id="${id}">${inner}</h${level}>\n`;
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const plain = text.replace(/<[^>]+>/g, "");
        const internal = internalPath(href ?? "", origins);
        if (internal) {
          links.push({ href: internal, text: plain, external: false, section, index: links.length });
          return `<a href="${esc(href!.startsWith("/") ? href! : internal)}" data-ins-link="${links.length - 1}"${title ? ` title="${esc(title)}"` : ""}>${text}</a>`;
        }
        if (/^https?:\/\//i.test(href ?? "")) {
          let host = "";
          try { host = new URL(href!).hostname; } catch { /* invalid */ }
          const sponsored = host && (opts.sponsoredHosts ?? []).some((h) => host === h || host.endsWith("." + h));
          links.push({ href: href!, text: plain, external: true, section, index: links.length });
          return `<a href="${esc(href!)}" rel="${sponsored ? "sponsored nofollow " : ""}noopener noreferrer" target="_blank" data-ins-ext="1"${title ? ` title="${esc(title)}"` : ""}>${text}<span class="sr-only"> (opens in a new tab)</span></a>`;
        }
        if (/^mailto:/i.test(href ?? "")) return `<a href="${esc(href!)}">${text}</a>`;
        if ((href ?? "").startsWith("#")) return `<a href="${esc(href!)}">${text}</a>`;
        warnings.push(`Unsupported link target removed: ${href}`);
        return text;
      },
      image({ href, text }) {
        // Images become figure embeds (handled in the block pass); inline use is refused.
        warnings.push(`Inline image not allowed here (${href}); put ![alt](image:<id>) on its own line.`);
        return esc(text ?? "");
      },
      blockquote({ tokens }): string {
        const first = tokens[0] as Tokens.Paragraph | undefined;
        const m = first?.type === "paragraph" ? /^\[!(NOTE|TIP|WARNING|KEY|EXAMPLE)\][ \t]*([^\n]*)\n?/.exec(first.raw) : null;
        if (m) {
          const kind = m[1];
          const title = m[2].trim() || CALLOUTS[kind];
          const restFirst = first!.raw.slice(m[0].length);
          const body: string = (restFirst ? marked.parse(restFirst, { async: false }) as string : "") + this.parser.parse(tokens.slice(1));
          return `<aside class="ins-callout ins-callout-${kind.toLowerCase()}" role="note"><p class="ins-callout-title">${esc(title)}</p>${body}</aside>\n`;
        }
        return `<blockquote>${this.parser.parse(tokens)}</blockquote>\n`;
      },
      table(token) {
        const head = token.header.map((c) => `<th scope="col"${c.align ? ` style="text-align:${c.align}"` : ""}>${this.parser.parseInline(c.tokens)}</th>`).join("");
        const rows = token.rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${this.parser.parseInline(c.tokens)}</th>` : `<td${c.align ? ` style="text-align:${c.align}"` : ""}>${this.parser.parseInline(c.tokens)}</td>`)).join("")}</tr>`).join("");
        return `<div class="ins-table" role="region" tabindex="0" aria-label="Table"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>\n`;
      },
    },
  });

  // Block pass: split the source into Markdown runs and embeds (directives, fenced embeds, images).
  const segments: Segment[] = [];
  let buf: string[] = [];
  const flush = () => {
    const src = buf.join("\n");
    buf = [];
    if (!src.trim()) return;
    segments.push({ type: "html", html: marked.parse(src, { async: false }) as string });
  };
  const lines = (bodyMd ?? "").replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    const fence = /^```(chart|timeline|process|document|qa)\s*$/.exec(t);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== "```") body.push(lines[i++]);
      flush();
      const seg = parseFence(fence[1], body.join("\n"));
      if (seg) {
        segments.push(seg);
        embeds.push({ kind: fence[1] as EmbedKind });
        if (seg.type === "embed" && seg.kind === "chart" && seg.error) warnings.push(`Chart: ${seg.error}`);
      }
      continue;
    }
    if (/^```/.test(t)) {
      // Ordinary code fence: pass through to Markdown untouched (including its closing fence).
      buf.push(line);
      i++;
      while (i < lines.length) { buf.push(lines[i]); if (lines[i].trim().startsWith("```")) break; i++; }
      continue;
    }
    const dir = /^\{\{\s*([a-z-]+)(?::([^|}]*))?(?:\|([^}]*))?\s*\}\}$/.exec(t);
    if (dir) {
      const [, kind, rawId = "", extra = ""] = dir;
      const id = rawId.trim();
      flush();
      if (kind === "newsletter") { segments.push({ type: "embed", kind: "newsletter" }); embeds.push({ kind: "newsletter" }); }
      else if ((kind === "exercise" || kind === "diagram" || kind === "figure") && ID.test(id)) {
        segments.push({ type: "embed", kind, id, caption: extra.trim() || undefined });
        embeds.push({ kind, id });
      } else if (kind === "cta" && (CTA_PRODUCTS as readonly string[]).includes(id)) {
        segments.push({ type: "embed", kind: "cta", id });
        embeds.push({ kind: "cta", id });
      } else warnings.push(`Unknown or invalid embed: ${t}`);
      continue;
    }
    const img = /^!\[([^\]]*)\]\((\S+?)(?:\s+"([^"]*)")?\)$/.exec(t);
    if (img) {
      flush();
      const m = /^image:([A-Za-z0-9_-]+)$/.exec(img[2]);
      if (m) { segments.push({ type: "embed", kind: "figure", id: m[1], alt: img[1], caption: img[3] }); embeds.push({ kind: "figure", id: m[1] }); }
      else warnings.push(`External image refused (no hotlinking): ${img[2]}. Upload it to the image library and use image:<id>.`);
      continue;
    }
    buf.push(line);
  }
  flush();

  const text = plainFromMarkdown(bodyMd ?? "");
  const words = wordCount(text);
  const interactive = embeds.filter((e) => e.kind === "exercise").length;
  return { segments, headings, links, words, readingMinutes: readingMinutes(words, interactive), embeds, warnings };
}

/** Render a short Markdown fragment (dek, takeaways, notes) inline with the same safety rules. */
export function inlineMd(src: string | null | undefined): string {
  if (!src) return "";
  const m = new Marked({ gfm: true, renderer: { html({ text }) { return esc(text); }, image({ text }) { return esc(text ?? ""); } } });
  const out = m.parseInline(String(src), { async: false }) as string;
  return out.replace(/<a href="(?!https?:|\/|#|mailto:)[^"]*"/g, '<a href="#"');
}
