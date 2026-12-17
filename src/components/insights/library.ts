/**
 * The library's results region (count, active filters, rows, pagination), rendered as an HTML
 * string so the page and /api/insights/search produce the same markup.
 */
import type { Card, LibraryState } from "./data.server";
import { libraryHref, SORTS } from "./data.server";
import { rowHtml } from "./cards";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface Names { categories: Record<string, string>; tags: Record<string, string>; formats: Record<string, string>; series: Record<string, string> }

export function chipsHtml(s: LibraryState, names: Names): string {
  const chips: [string, string][] = [];
  const base = { ...s, page: 1 };
  if (s.q) chips.push([`Search: “${s.q}”`, libraryHref(base, { q: "" })]);
  if (s.category) chips.push([names.categories[s.category] ?? s.category, libraryHref(base, { category: "" })]);
  for (const t of s.tags) chips.push([names.tags[t] ?? t, libraryHref(base, { tags: s.tags.filter((x) => x !== t) })]);
  if (s.format) chips.push([names.formats[s.format] ?? s.format, libraryHref(base, { format: "" })]);
  if (s.series) chips.push([names.series[s.series] ?? s.series, libraryHref(base, { series: "" })]);
  if (!chips.length) return "";
  return `<ul class="ins-chips" aria-label="Active filters">${chips.map(([label, href]) => `<li><a class="ins-chip" href="${esc(href)}" data-lib-link><span>${esc(label)}</span><span class="ins-chip-x" aria-hidden="true">×</span><span class="sr-only"> (remove filter)</span></a></li>`).join("")}<li><a class="ins-reset" href="/insights#library" data-lib-link>Reset all</a></li></ul>`;
}

export function paginationHtml(s: LibraryState, pages: number): string {
  if (pages <= 1) return "";
  const cur = Math.min(s.page, pages);
  const nums = new Set<number>([1, pages, cur - 1, cur, cur + 1].filter((n) => n >= 1 && n <= pages));
  const sorted = [...nums].sort((a, b) => a - b);
  const parts: string[] = [];
  let prev = 0;
  for (const n of sorted) {
    if (n - prev > 1) parts.push(`<li class="ins-page-gap" aria-hidden="true">…</li>`);
    parts.push(n === cur ? `<li><span class="ins-page is-current" aria-current="page">${n}</span></li>` : `<li><a class="ins-page" href="${esc(libraryHref(s, { page: n }))}" data-lib-link>${n}<span class="sr-only"> (page)</span></a></li>`);
    prev = n;
  }
  const prevL = cur > 1 ? `<a class="ins-page-step" rel="prev" href="${esc(libraryHref(s, { page: cur - 1 }))}" data-lib-link>← Newer</a>` : `<span class="ins-page-step is-off">← Newer</span>`;
  const nextL = cur < pages ? `<a class="ins-page-step" rel="next" href="${esc(libraryHref(s, { page: cur + 1 }))}" data-lib-link>Older →</a>` : `<span class="ins-page-step is-off">Older →</span>`;
  return `<nav class="ins-pagination" aria-label="Library pages">${prevL}<ol>${parts.join("")}</ol>${nextL}</nav>`;
}

export function resultsHtml(opts: { cards: Card[]; total: number; pages: number; state: LibraryState; names: Names; effectiveSort: string }): string {
  const { cards, total, pages, state, names } = opts;
  const sortLabel = SORTS.find((x) => x.id === opts.effectiveSort)?.label ?? "Newest";
  const filtered = !!(state.q || state.category || state.tags.length || state.format || state.series);
  const head = `<div class="ins-results-head"><p class="ins-count" data-lib-count>${total === 0 ? "No articles" : `${total} ${total === 1 ? "article" : "articles"}`}${filtered ? " match" : ""}${total > 0 ? `<span class="ins-count-sort"> · ${esc(sortLabel)}${pages > 1 ? ` · page ${Math.min(state.page, pages)} of ${pages}` : ""}</span>` : ""}</p>${chipsHtml(state, names)}</div>`;
  if (!cards.length) {
    return `${head}<div class="ins-empty"><p class="ins-empty-title">${filtered ? "Nothing matches those filters yet." : "No articles here yet."}</p><p>${filtered ? `Try fewer filters or a different search term, or <a href="/insights#library" data-lib-link>browse the whole library</a>.` : "New articles appear here as they are published."}</p></div>`;
  }
  return `${head}<div class="ins-rows">${cards.map((c) => rowHtml(c)).join("")}</div>${paginationHtml(state, pages)}`;
}
