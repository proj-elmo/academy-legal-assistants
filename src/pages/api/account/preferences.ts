import type { APIRoute } from "astro";
import { run } from "~/lib/server/db";
import { clean, safeRedirect } from "~/lib/server/security";
import { apiUser, json, readBody } from "~/lib/web/http";

/** Partial update of learner preferences. Only whitelisted fields are accepted. */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const b = await readBody(ctx.request);
  const sets: string[] = [];
  const vals: unknown[] = [];
  const bool = (k: string) => { if (k in b) { sets.push(`${k} = ?`); vals.push(b[k] === true || b[k] === "on" || b[k] === "1" || b[k] === 1 ? 1 : 0); } };
  ["distraction_free", "reminders_opt_in", "marketing_opt_in", "leaderboard_opt_in"].forEach(bool);
  if ("weekly_goal_days" in b) { sets.push("weekly_goal_days = ?"); vals.push(Math.max(1, Math.min(7, Number(b.weekly_goal_days) || 4))); }
  if ("pseudonym" in b) { const p = clean(b.pseudonym, 24).replace(/[^\w .-]/g, ""); if (p.length >= 3) { sets.push("pseudonym = ?"); vals.push(p); } }
  if ("resume_url" in b && typeof b.resume_url === "string" && b.resume_url.startsWith("/") && !b.resume_url.startsWith("//")) { sets.push("resume_url = ?"); vals.push(b.resume_url.slice(0, 200)); }
  // Record when marketing consent is given (and clear it when withdrawn).
  if ("marketing_opt_in" in b) { sets.push("marketing_consent_at = CASE WHEN ? = 1 THEN COALESCE(CASE WHEN marketing_opt_in = 1 THEN marketing_consent_at END, ?) ELSE NULL END"); vals.push(vals[sets.indexOf("marketing_opt_in = ?")], Date.now()); }
  if (sets.length) await run(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, ...vals, u.id);
  if (typeof b._redirect === "string" && b._redirect) return ctx.redirect(safeRedirect(b._redirect, "/account"), 303);
  return json({ ok: true });
};
