import type { APIRoute } from "astro";
import { apiUser, bad, json, readBody } from "~/lib/web/http";
import { startSim } from "~/lib/server/simulation";
import { simAccess } from "~/lib/server/sim-view";

/** Start or resume a simulation attempt. fresh=1 always starts a new attempt with a new seed. */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const isForm = !(ctx.request.headers.get("content-type") ?? "").includes("application/json");
  let body: Record<string, any>;
  try { body = await readBody(ctx.request); } catch { return bad("Invalid request"); }
  const simId = String(body.simId ?? "");
  const fresh = body.fresh === true || body.fresh === "1" || body.fresh === "on";
  const acc = await simAccess(u.id, simId);
  if (!acc.state) return bad("Unknown simulation", 404);
  if (!acc.unlocked) return isForm ? ctx.redirect(`/simulations/${simId}?error=locked`, 303) : bad("This simulation is locked.", 403);
  try {
    const a = await startSim(u.id, simId, fresh);
    const url = `/simulations/${simId}?attempt=${a.id}`;
    return isForm ? ctx.redirect(url, 303) : json({ ok: true, id: a.id, url });
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Could not start", 400);
  }
};
