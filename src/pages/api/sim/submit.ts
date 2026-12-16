import type { APIRoute } from "astro";
import { apiUser, bad, json, readBody } from "~/lib/web/http";
import { submitSim } from "~/lib/server/simulation";
import { cleanSimAnswers, simAttempt } from "~/lib/server/sim-view";

export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  let body: Record<string, any>;
  try { body = await readBody(ctx.request); } catch { return bad("Invalid request"); }
  const found = await simAttempt(u.id, String(body.attemptId ?? ""));
  if (!found) return bad("Not found", 404);
  try {
    const answers = found.a.status === "in_progress" ? cleanSimAnswers(body.answers, new Set(found.sim.tasks.map((t) => t.id))) : undefined;
    const fb = await submitSim(u.id, found.a.id, answers);
    return json({ ok: true, score: fb.score, url: `/simulations/${found.sim.id}?attempt=${found.a.id}` });
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Could not submit", 400);
  }
};
