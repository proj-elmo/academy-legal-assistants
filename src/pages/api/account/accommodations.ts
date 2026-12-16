import type { APIRoute } from "astro";
import { first, run } from "~/lib/server/db";
import { getSettings } from "~/lib/server/settings";
import { audit, clean } from "~/lib/server/security";
import { apiUser, bad, flash, json, readBody } from "~/lib/web/http";

/**
 * Self-declared examination extra time (25% or 50%) when the operator allows it.
 * Applies to examinations started after the change; an attempt already in progress keeps its deadline.
 */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const isForm = !(ctx.request.headers.get("content-type") ?? "").includes("application/json");
  const s = await getSettings();
  if (!s.assessment.selfDeclaredExtraTime) return bad("Self-declared extra time is not currently available. Please contact support to request an adjustment.", 403);
  const b = await readBody(ctx.request);
  const m = Number(b.exam_time_multiplier);
  if (![1, 1.25, 1.5].includes(m)) return bad("Choose standard time, 25% or 50% extra time.");
  const note = clean(b.accommodation_note, 500) || null;
  const open = await first("SELECT id FROM assessments WHERE user_id = ? AND kind = 'exam' AND status = 'in_progress'", u.id);
  await run("UPDATE users SET exam_time_multiplier = ?, accommodation_note = ? WHERE id = ?", m, note, u.id);
  await audit(u.id, "account.accommodation_set", u.id, { multiplier: m }, ctx.request);
  const msg = open
    ? "Saved. Your examination already in progress keeps its original time; the change applies to future attempts."
    : m > 1 ? `Saved. Your examination time will include ${Math.round((m - 1) * 100)}% extra.` : "Saved. You will have the standard examination time.";
  if (isForm) { flash(ctx, msg); return ctx.redirect("/account#accommodations"); }
  return json({ ok: true, message: msg });
};
