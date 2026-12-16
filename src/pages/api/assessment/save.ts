import type { APIRoute } from "astro";
import { apiUser, bad, json, readBody } from "~/lib/web/http";
import { getAssessment, saveAnswers } from "~/lib/server/assessment";

/** Autosave. Answers are validated against the stored paper; nothing is marked here. */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  let body: Record<string, any>;
  try { body = await readBody(ctx.request); } catch { return bad("Invalid request"); }
  const id = String(body.id ?? "");
  const row = await getAssessment(u.id, id);
  if (!row) return bad("Not found", 404);
  if (row.status !== "in_progress") return json({ ok: false, closed: true, url: `/learn/assessment/result/${id}` }, 409);
  try {
    const saved = await saveAnswers(u.id, id, body.answers && typeof body.answers === "object" ? body.answers : {});
    return json({ ok: true, saved, now: Date.now(), deadline: row.deadline_at });
  } catch (err) {
    return json({ ok: false, error: err instanceof Error ? err.message : "Could not save", timeUp: true, now: Date.now(), deadline: row.deadline_at }, 409);
  }
};
