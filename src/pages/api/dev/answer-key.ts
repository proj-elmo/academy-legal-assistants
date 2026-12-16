import type { APIRoute } from "astro";
import { getEnv, isProduction } from "~/lib/server/env";
import { getAssessment } from "~/lib/server/assessment";
import { questionById } from "~/lib/content";
import { parseJson } from "~/lib/server/db";
import { apiUser, json } from "~/lib/web/http";

/**
 * Test aid for end-to-end journeys ONLY. Returns correct responses for the signed-in user's own
 * open attempt so a test can pass a graded paper. 404 in production or whenever real email is
 * configured, exactly like the other /api/dev routes.
 */
export const GET: APIRoute = async (ctx) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const row = await getAssessment(u.id, ctx.url.searchParams.get("id") ?? "");
  if (!row) return json({ ok: false }, 404);
  const paper = parseJson<{ items: { id: string }[] }>(row.paper_json, { items: [] });
  const answers: Record<string, string[]> = {};
  for (const it of paper.items) {
    const q = await questionById(it.id);
    if (q) answers[q.id] = q.format === "fill" ? [q.answer[0]] : q.answer;
  }
  return json({ ok: true, answers });
};
