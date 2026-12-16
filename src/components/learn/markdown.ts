import { Marked } from "marked";

/**
 * Markdown for lesson content (CONTENT_SCHEMA §4 subset). Raw HTML is escaped rather than
 * rendered, links are limited to http(s)/relative/mailto, and external links open safely.
 */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html({ text }) {
      return esc(text);
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const safe = /^(https?:|mailto:|\/|#)/i.test(href ?? "") ? href : "#";
      const ext = /^https?:/i.test(safe);
      return `<a href="${esc(safe)}"${title ? ` title="${esc(title)}"` : ""}${ext ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}${ext ? '<span class="sr-only"> (opens in a new tab)</span>' : ""}</a>`;
    },
    image({ text }) {
      return esc(text ?? "");
    },
    heading({ tokens, depth }) {
      // Lesson sub-headings sit under the lesson h1 and block h2s.
      const level = Math.min(6, Math.max(3, depth));
      return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
    },
  },
});

export function md(src: string | undefined | null): string {
  if (!src) return "";
  return marked.parse(String(src), { async: false }) as string;
}

export function mdInline(src: string | undefined | null): string {
  if (!src) return "";
  return marked.parseInline(String(src), { async: false }) as string;
}
