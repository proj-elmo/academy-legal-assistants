/**
 * Card markup shared by the Astro templates and the library search API, so results rendered on
 * the server and results fetched by the live filter are identical.
 */
import type { Card } from "./data.server";
import { motifSvg } from "./motif";
import { shortDate } from "./data.server";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The card's editorial image: the featured image, or the article's generated motif. Decorative here (the title is the link). */
export function artHtml(c: Pick<Card, "slug" | "category" | "image">, ratio: "wide" | "card" | "square" = "card", eager = false): string {
  if (c.image) {
    const dims = c.image.width && c.image.height ? ` width="${c.image.width}" height="${c.image.height}"` : "";
    return `<img src="${esc(c.image.src)}" alt=""${dims} loading="${eager ? "eager" : "lazy"}" decoding="async" />`;
  }
  return motifSvg(c.slug, c.category, { ratio });
}

export function metaLine(c: Card): string {
  const bits = [c.publishedAt ? `<time datetime="${new Date(c.publishedAt).toISOString()}">${esc(shortDate(c.publishedAt))}</time>` : "", c.readingMinutes ? `${c.readingMinutes} min read` : ""];
  if (c.interactive) bits.push(`<span class="ins-flag">Interactive</span>`);
  return bits.filter(Boolean).join('<span class="ins-dot" aria-hidden="true">·</span>');
}

export function kickerHtml(c: Card, withFormat = true): string {
  const fmt = withFormat && c.format !== "article" ? `<span class="ins-format">${esc(c.formatName)}</span>` : "";
  return `<p class="ins-kicker">${c.categoryName ? `<span>${esc(c.categoryName)}</span>` : ""}${fmt}</p>`;
}

/** A library result row: thumbnail, kicker, headline, standfirst and meta. */
export function rowHtml(c: Card, headingLevel = 3): string {
  const h = `h${headingLevel}`;
  return `<article class="ins-row" data-article="${esc(c.id)}">
  <a class="ins-row-art ins-art" href="${esc(c.url)}" tabindex="-1" aria-hidden="true">${artHtml(c, "card")}</a>
  <div class="ins-row-body">
    ${kickerHtml(c)}
    <${h} class="ins-row-title"><a href="${esc(c.url)}">${esc(c.title)}</a></${h}>
    ${c.dek ? `<p class="ins-row-dek">${esc(c.dek)}</p>` : ""}
    <p class="ins-meta">${metaLine(c)}</p>
  </div>
</article>`;
}
