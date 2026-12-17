import type { APIRoute } from "astro";
import { first } from "~/lib/server/db";
import { GSN_BOOK_BADGE_WOFF2, GSN_BOOK_METRICS, GSN_SEMIBOLD_BADGE_WOFF2 } from "~/lib/server/brand-fonts";
import { motifShapes, paletteFor } from "~/components/insights/motif";

/**
 * An original typographic cover for each published article (1200 × 630): category, title and an
 * abstract motif varied by slug, in the brand palette. Text is set in Gill Sans Nova from the
 * embedded badge subset (letters, digits and basic punctuation), so it renders correctly even when
 * the SVG is shown as an image; any character outside the subset falls back to the next font in the
 * stack. Used as the article's image in structured data and the feed when there is no featured image.
 */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const width = (s: string, size: number) => [...s].reduce((w, ch) => w + (GSN_BOOK_METRICS.cmap[String(ch.codePointAt(0))]?.[1] ?? 520), 0) * size / GSN_BOOK_METRICS.unitsPerEm;

function wrap(text: string, size: number, max: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (width(t, size) <= max || !cur) cur = t;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && width(`${last}…`, size) > max) last = last.replace(/\s*\S+$/, "");
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

export const GET: APIRoute = async ({ params }) => {
  const slug = String(params.slug ?? "");
  if (!/^[a-z0-9-]{1,90}$/.test(slug)) return new Response("Not found", { status: 404 });
  const a = await first<{ title: string; category_id: string | null; name: string | null; updated_at: number }>(
    "SELECT a.title, a.category_id, c.name, a.updated_at FROM ins_articles a LEFT JOIN ins_categories c ON c.id = a.category_id WHERE a.slug = ? AND a.status IN ('published','update-required')", slug);
  if (!a) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const p = paletteFor(a.category_id, slug);
  const title = a.title.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  let size = title.length <= 42 ? 66 : title.length <= 70 ? 56 : 48;
  let lines = wrap(title, size, 600, 5);
  if (lines.length >= 5 && size > 44) { size = 44; lines = wrap(title, size, 600, 6); }
  const lh = size * 1.1;
  const startY = 250 + Math.max(0, (4 - lines.length) * lh * 0.35);
  const font = `<style>@font-face{font-family:"GSN Cover";src:url(data:font/woff2;base64,${GSN_BOOK_BADGE_WOFF2}) format("woff2");font-weight:300 499}@font-face{font-family:"GSN Cover";src:url(data:font/woff2;base64,${GSN_SEMIBOLD_BADGE_WOFF2}) format("woff2");font-weight:500 900}text{font-family:"GSN Cover","Gill Sans Nova","Gill Sans","Gill Sans MT",sans-serif}</style>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" role="img" aria-labelledby="t">
<title id="t">${esc(a.title)}</title>${font}
<defs><clipPath id="m"><rect x="720" y="0" width="480" height="630"/></clipPath></defs>
<rect width="1200" height="630" fill="${p.bg}"/>
<g clip-path="url(#m)" opacity="0.95">${motifShapes(slug, p, 330)}</g>
<line x1="700" y1="60" x2="700" y2="570" stroke="${p.accent}" stroke-width="1.5"/>
<text x="72" y="92" font-size="20" font-weight="600" letter-spacing="5" fill="${p.accent}">ALA INSIGHTS</text>
${a.name ? `<text x="72" y="132" font-size="18" font-weight="600" letter-spacing="3" fill="${p.ink}" opacity="0.75">${esc(a.name.toUpperCase())}</text>` : ""}
<text font-size="${size}" font-weight="400" fill="${p.ink}" letter-spacing="-0.5">${lines.map((l, i) => `<tspan x="72" y="${(startY + i * lh).toFixed(1)}">${esc(l)}</tspan>`).join("")}</text>
<line x1="72" y1="540" x2="160" y2="540" stroke="${p.accent}" stroke-width="2"/>
<text x="72" y="572" font-size="18" font-weight="400" fill="${p.ink}" opacity="0.8">Academy of Legal Assistants</text>
</svg>`;
  return new Response(svg, { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=86400, stale-while-revalidate=604800", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src data:" } });
};
