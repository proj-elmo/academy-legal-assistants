import type { APIRoute } from "astro";
import { apiAdmin, bad, json, readBody } from "~/lib/web/http";
import { renderArticle } from "~/lib/server/insights-render";
import { siteOrigins } from "~/lib/server/insights";
import { segmentsToAdminHtml } from "~/lib/server/insights-admin";

/**
 * Live preview for the CMS editor: renders Markdown with the same safe renderer the public
 * article page uses (sponsored hosts get rel="sponsored nofollow") and returns HTML. Nothing is saved.
 */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return bad("Too large", 413); }
  const body = String(b.body_md ?? "").slice(0, 150_000);
  const hosts = String(b.sponsor_hosts ?? "").split(/[,\n]/).map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter(Boolean).slice(0, 20);
  const r = renderArticle(body, { siteOrigins: siteOrigins(), sponsoredHosts: hosts });
  return json({
    ok: true, html: segmentsToAdminHtml(r.segments), warnings: r.warnings, words: r.words, readingMinutes: r.readingMinutes,
    headings: r.headings, internalLinks: r.links.filter((l) => !l.external).length, externalLinks: r.links.filter((l) => l.external).length,
  });
};
