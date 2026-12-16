import type { APIRoute } from "astro";
import { run } from "~/lib/server/db";
import { audit, clean } from "~/lib/server/security";
import { apiUser, bad, flash, json, readBody } from "~/lib/web/http";

/**
 * Full account-settings form (name and preferences). Unlike /api/account/preferences,
 * absent checkboxes mean "off" here because the whole form is always submitted.
 */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const b = await readBody(ctx.request);
  const isForm = !(ctx.request.headers.get("content-type") ?? "").includes("application/json");
  const on = (k: string) => (b[k] === true || b[k] === "on" || b[k] === "1" || b[k] === 1 ? 1 : 0);
  const name = clean(b.name, 80).replace(/\s+/g, " ");
  if (name.length < 2) {
    if (isForm) { flash(ctx, "Please enter your name (at least two characters).", "bad"); return ctx.redirect("/account"); }
    return bad("Please enter your name.");
  }
  const goal = Math.max(1, Math.min(7, Number(b.weekly_goal_days) || 4));
  await run(
    // marketing_consent_at records when consent was (most recently) given; cleared when withdrawn.
    "UPDATE users SET name = ?, reminders_opt_in = ?, marketing_consent_at = CASE WHEN ? = 1 THEN COALESCE(CASE WHEN marketing_opt_in = 1 THEN marketing_consent_at END, ?) ELSE NULL END, marketing_opt_in = ?, distraction_free = ?, weekly_goal_days = ? WHERE id = ?",
    name, on("reminders_opt_in"), on("marketing_opt_in"), Date.now(), on("marketing_opt_in"), on("distraction_free"), goal, u.id,
  );
  if (name !== u.name) await audit(u.id, "account.name_changed", u.id, null, ctx.request);
  if (isForm) { flash(ctx, "Your settings have been saved."); return ctx.redirect("/account"); }
  return json({ ok: true });
};
