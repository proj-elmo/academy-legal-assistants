import type { APIRoute } from "astro";
import { apiUser, bad, json, readBody } from "~/lib/web/http";
import { getAssessment, saveAnswers, submitAssessment } from "~/lib/server/assessment";

/**
 * Submit for marking. The server decides whether the attempt timed out from the stored
 * deadline; answers that arrive after the grace period are ignored by saveAnswers.
 */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const isForm = !(ctx.request.headers.get("content-type") ?? "").includes("application/json");
  let body: Record<string, any>;
  try { body = await readBody(ctx.request); } catch { return bad("Invalid request"); }
  const id = String(body.id ?? "");
  const row = await getAssessment(u.id, id);
  if (!row) return bad("Not found", 404);
  const url = `/learn/assessment/result/${id}`;
  if (row.status === "in_progress") {
    if (body.answers && typeof body.answers === "object") {
      try { await saveAnswers(u.id, id, body.answers); } catch { /* past the grace period: keep last saved answers */ }
    }
    const timedOut = !!row.deadline_at && Date.now() > row.deadline_at;
    await submitAssessment(u.id, id, timedOut);
  }
  return isForm ? ctx.redirect(url, 303) : json({ ok: true, url });
};
