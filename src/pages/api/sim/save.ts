import type { APIRoute } from "astro";
import { apiUser, bad, json, readBody } from "~/lib/web/http";
import { saveSimAnswers } from "~/lib/server/simulation";
import { cleanSimAnswers, simAttempt } from "~/lib/server/sim-view";


export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  let body: Record<string, any>;
  try { body = await readBody(ctx.request); } catch { return bad("Invalid request"); }
  const found = await simAttempt(u.id, String(body.attemptId ?? ""));
  if (!found) return bad("Not found", 404);
  if (found.a.status !== "in_progress") return json({ ok: false, closed: true }, 409);
  try {
    await saveSimAnswers(u.id, found.a.id, cleanSimAnswers(body.answers, new Set(found.sim.tasks.map((t) => t.id))));
    return json({ ok: true });
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Could not save", 400);
  }
};
