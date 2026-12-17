import type { APIRoute } from "astro";
import { all, first } from "~/lib/server/db";
import { auditWrite, fail, handle, ok, paging } from "~/lib/server/insights-api";
import { parse } from "~/lib/server/insights";
import { decideConflict } from "~/lib/server/seo-audit";

/** GET (seo): potential conflicts (?status=open). */
export const GET: APIRoute = (ctx) => handle(ctx, "seo", async () => {
  const { limit, offset } = paging(ctx.url);
  const st = ctx.url.searchParams.get("status") ?? "open";
  const total = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM seo_conflicts WHERE status = ?", st))?.n ?? 0;
  const rows = await all<Record<string, any>>(`SELECT c.*, a.url AS url_a, a.title AS title_a, b.url AS url_b, b.title AS title_b FROM seo_conflicts c
    LEFT JOIN seo_pages a ON a.id = c.page_a LEFT JOIN seo_pages b ON b.id = c.page_b WHERE c.status = ? ORDER BY c.score DESC LIMIT ? OFFSET ?`, st, limit, offset);
  return ok(rows.map((r) => ({ ...r, evidence: parse(r.evidence_json, {}) })), { total, limit, offset, note: "Potential conflicts only; not confirmed by search performance data." });
});

/** POST (seo, administrator only): { id, status: accepted-difference|actioned|dismissed|open, note }. Never merges or redirects. */
export const POST: APIRoute = (ctx) => handle(ctx, "seo", async (actor, b) => {
  if (!actor.isAdmin) return fail("Only an administrator decides conflicts.", 403);
  if (!["accepted-difference", "actioned", "dismissed", "open"].includes(b.status)) return fail("Unknown status");
  await decideConflict(String(b.id ?? ""), b.status, String(b.note ?? ""), actor.ref);
  await auditWrite(actor, "seo.api_conflict_decided", String(b.id), { status: b.status }, ctx.request);
  return ok({ id: b.id, status: b.status });
});
