import type { APIRoute } from "astro";
import { json } from "~/lib/web/http";
import { limitByIp } from "~/lib/server/security";
import { filterNames, libraryHref, parseLibrary, runLibrary } from "~/components/insights/data.server";
import { resultsHtml } from "~/components/insights/library";

/**
 * Library search for the live filter on /insights. Same query parameters as the page
 * (?q=&category=&tag=&format=&series=&sort=&page=). Returns the result cards, the total and the
 * rendered results region so the page can swap it in without a reload.
 */
export const GET: APIRoute = async ({ url, request }) => {
  if (!(await limitByIp(request, "ins-search", 120, 60))) return json({ ok: false, error: "Too many requests" }, 429);
  const state = parseLibrary(url.searchParams);
  const r = await runLibrary(state);
  const names = await filterNames();
  return json({
    ok: true,
    total: r.total,
    page: Math.min(state.page, r.pages),
    pages: r.pages,
    sort: r.effectiveSort,
    url: libraryHref(state, {}, ""),
    items: r.cards.map((c) => ({ id: c.id, slug: c.slug, url: c.url, title: c.title, dek: c.dek, format: c.format, formatName: c.formatName, category: c.category, categoryName: c.categoryName, publishedAt: c.publishedAt, updatedAt: c.updatedAt, readingMinutes: c.readingMinutes, interactive: c.interactive })),
    html: resultsHtml({ cards: r.cards, total: r.total, pages: r.pages, state, names, effectiveSort: r.effectiveSort }),
  });
};
