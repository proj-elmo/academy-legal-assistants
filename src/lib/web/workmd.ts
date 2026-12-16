import { marked } from "marked";

/**
 * Markdown for trusted course content (assessment stems, simulation workspace text).
 * Raw HTML in the source is escaped rather than rendered.
 */
const esc = (s: string) => s.replace(/&(?!#?\w+;)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function md(src: string | null | undefined): string {
  if (!src) return "";
  // Keep markdown blockquotes ("> ") working while escaping inline angle brackets.
  const safe = String(src)
    .split("\n")
    .map((line) => {
      const m = line.match(/^(\s*(?:>\s*)+)(.*)$/);
      return m ? m[1] + esc(m[2]) : esc(line);
    })
    .join("\n");
  return marked.parse(safe, { async: false, gfm: true, breaks: true }) as string;
}

export function mdInline(src: string | null | undefined): string {
  if (!src) return "";
  return marked.parseInline(esc(String(src)), { async: false, gfm: true }) as string;
}
