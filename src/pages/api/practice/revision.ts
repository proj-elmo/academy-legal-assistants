import type { APIRoute } from "astro";
import { answerRevision, completeRevision } from "~/lib/server/engagement";
import { rateLimit } from "~/lib/server/security";
import { apiUser, bad, json, readBody } from "~/lib/web/http";

/** Revision answers (immediate feedback) and session completion (daily revision XP). */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  if (!(await rateLimit(`practice:${u.id}`, 120, 60))) return bad("Too many requests. Please slow down.", 429);
  const b = await readBody(ctx.request);
  try {
    if (b.action === "complete") {
      const comps = Array.isArray(b.competencies) ? b.competencies.slice(0, 20).map(String) : [];
      return json({ ok: true, ...(await completeRevision(u.id, comps)) });
    }
    const qid = String(b.questionId ?? "").slice(0, 80);
    const response = Array.isArray(b.response) ? b.response.slice(0, 12).map((x: unknown) => String(x).slice(0, 200)) : [];
    if (!qid) return bad("Missing question.");
    return json({ ok: true, ...(await answerRevision(u.id, qid, response)) });
  } catch (e) {
    return bad((e as Error).message || "Could not mark this answer.");
  }
};
