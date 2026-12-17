import type { APIRoute } from "astro";
import { all, first } from "~/lib/server/db";
import { auditWrite, fail, handle, ok, paging } from "~/lib/server/insights-api";
import { computeRecommendations, setRecStatus } from "~/lib/server/seo-links";

/** GET (links): recommendations (?status=proposed&source=&dest=). */
export const GET: APIRoute = (ctx) => handle(ctx, "links", async () => {
  const sp = ctx.url.searchParams;
  const { limit, offset } = paging(ctx.url);
  const where = ["r.status = ?"];
  const params: unknown[] = [sp.get("status") ?? "proposed"];
  if (sp.get("source")) { where.push("r.source_page_id = ?"); params.push(sp.get("source")); }
  if (sp.get("dest")) { where.push("r.dest_page_id = ?"); params.push(sp.get("dest")); }
  const total = (await first<{ n: number }>(`SELECT COUNT(*) AS n FROM seo_link_recs r WHERE ${where.join(" AND ")}`, ...params))?.n ?? 0;
  const rows = await all(`SELECT r.*, s.url AS source_url, s.title AS source_title, d.url AS dest_url, d.title AS dest_title FROM seo_link_recs r
    LEFT JOIN seo_pages s ON s.id = r.source_page_id LEFT JOIN seo_pages d ON d.id = r.dest_page_id WHERE ${where.join(" AND ")} ORDER BY r.score DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
  return ok(rows, { total, limit, offset });
});

/** POST (links): { action: "recompute" [, source] } or { action: "accept"|"reject", id } (accept/reject need an administrator). */
export const POST: APIRoute = (ctx) => handle(ctx, "links", async (actor, b) => {
  if (b.action === "recompute") {
    const r = await computeRecommendations({ onlySource: b.source ? String(b.source) : undefined });
    await auditWrite(actor, "seo.recs_recomputed", b.source ?? null, r, ctx.request);
    return ok(r);
  }
  if (b.action === "accept" || b.action === "reject") {
    if (!actor.isAdmin) return fail("Only an administrator accepts or rejects recommendations.", 403);
    await setRecStatus(String(b.id ?? ""), b.action === "accept" ? "accepted" : "rejected", actor.ref);
    return ok({ id: b.id, status: b.action === "accept" ? "accepted" : "rejected" });
  }
  return fail("Unknown action");
});
