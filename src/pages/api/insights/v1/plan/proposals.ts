import type { APIRoute } from "astro";
import { all, first, run } from "~/lib/server/db";
import { auditWrite, fail, handle, ok, paging } from "~/lib/server/insights-api";
import { newId } from "~/lib/server/crypto";
import { overlapReport, overallRecommendation } from "~/lib/server/seo-overlap";
import { pageIdFor } from "~/lib/server/seo-registry";

/** GET (read): proposals (?status=open). */
export const GET: APIRoute = (ctx) => handle(ctx, "read", async () => {
  const { limit, offset } = paging(ctx.url);
  const st = ctx.url.searchParams.get("status");
  const total = (await first<{ n: number }>(`SELECT COUNT(*) AS n FROM ins_proposals ${st ? "WHERE status = ?" : ""}`, ...(st ? [st] : [])))?.n ?? 0;
  return ok(await all(`SELECT * FROM ins_proposals ${st ? "WHERE status = ?" : ""} ORDER BY updated_at DESC LIMIT ? OFFSET ?`, ...(st ? [st] : []), limit, offset), { total, limit, offset });
});

/** POST (plan): { title, slug?, query, intent?, cluster?, rationale? } — records the proposal with its overlap report and recommendation. */
export const POST: APIRoute = (ctx) => handle(ctx, "plan", async (actor, b) => {
  const title = String(b.title ?? "").trim().slice(0, 200);
  if (title.length < 5) return fail("title is required");
  const hits = await overlapReport({ title, primaryQuery: b.query ?? null, intent: b.intent ?? null, clusterId: b.cluster ?? null });
  const rec = overallRecommendation(hits);
  const id = newId("prop_");
  const t = Date.now();
  const target = rec.recommendation === "create" ? null : hits[0]?.pageId ?? (await pageIdFor(b.into ?? null));
  await run(`INSERT INTO ins_proposals (id, title, proposed_slug, primary_query, primary_intent, cluster_id, rationale, overlap_json, recommendation, target_page_id, status, created_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
    id, title, b.slug ?? null, b.query ?? null, b.intent ?? null, b.cluster ?? null, b.rationale ? String(b.rationale).slice(0, 2000) : null, JSON.stringify(hits), rec.recommendation, target, actor.ref, t, t);
  await auditWrite(actor, "insights.proposal_created", id, { title, recommendation: rec.recommendation }, ctx.request);
  return ok({ id, recommendation: rec, hits }, undefined, 201);
});
