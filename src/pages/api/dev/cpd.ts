import type { APIRoute } from "astro";
import { all, first, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { newId } from "~/lib/server/crypto";
import { enabledCpdUnits, maintainCertification } from "~/lib/server/cpd";
import { refreshProfileTier } from "~/lib/server/directory";
import { evaluateAchievements } from "~/lib/server/learning";
import { getMemberStatus } from "~/lib/server/status";
import { addMonths, DAY_MS } from "~/lib/server/time";

/**
 * Test aid (never in production): exercise annual CPD and certification maintenance for the
 * signed-in user.
 *   ?action=pass&n=N         record N CPD units passed now (units not yet passed this period)
 *   ?action=end              move time forward to a day after the current period ends: the member's
 *                            periods, CPD passes and issue date are shifted into the past; then the
 *                            certification state machine runs (renew or lapse)
 *   ?action=membership&on=0  end (on=0) or start (on=1) a test membership
 *   ?action=run              run the certification state machine now
 */
const handler: APIRoute = async ({ locals, url }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const u = locals.user;
  const out = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (!u) return out({ ok: false, error: "Sign in first" }, 401);
  const action = url.searchParams.get("action") ?? "run";
  const t = Date.now();
  let detail: unknown = null;

  if (action === "pass") {
    const n = Math.max(1, Math.min(20, Number(url.searchParams.get("n")) || 1));
    const st = await getMemberStatus(u.id);
    const since = st.periodStart ?? 0;
    const done = new Set((await all<{ unit_id: string }>("SELECT unit_id FROM cpd_completions WHERE user_id = ? AND completed_at >= ?", u.id, since)).map((r) => r.unit_id));
    const units = (await enabledCpdUnits()).filter((x) => !done.has(x.id)).slice(0, n);
    let i = 0;
    for (const unit of units) {
      await run(
        "INSERT INTO cpd_completions (id, user_id, unit_id, assessment_id, score, competencies_json, completed_at) VALUES (?, ?, ?, NULL, ?, ?, ?)",
        newId("cpd_"), u.id, unit.id, 0.875, JSON.stringify(unit.competencies.map((c) => ({ id: c, correct: 2, total: 2 }))), Math.max(t - 1000, since) + i++,
      );
    }
    await evaluateAchievements(u.id);
    detail = { passed: units.map((x) => x.id), ...(await maintainCertification(u.id)) };
  } else if (action === "end") {
    const ver = await first<{ valid_from: number; valid_until: number }>("SELECT valid_from, valid_until FROM verifications WHERE user_id = ?", u.id);
    if (!ver?.valid_until) return out({ ok: false, error: "No certification period: certify first" }, 400);
    // The period ends one day before "now", so units passed in it stay inside it.
    const delta = ver.valid_until - t + DAY_MS;
    if (delta > 0) {
      // "Time travel": everything dated for this member moves back by the same amount, so earlier
      // periods and the units passed in them keep their relative positions.
      await run("UPDATE verifications SET valid_from = valid_from - ?, valid_until = valid_until - ?, last_revalidated_at = last_revalidated_at - ?, updated_at = ? WHERE user_id = ?", delta, delta, delta, t, u.id);
      await run("UPDATE certification_periods SET starts_at = starts_at - ?, ends_at = ends_at - ? WHERE user_id = ?", delta, delta, u.id);
      await run("UPDATE cpd_completions SET completed_at = completed_at - ? WHERE user_id = ?", delta, u.id);
      await run("UPDATE certificates SET issued_at = issued_at - ? WHERE user_id = ?", delta, u.id);
    }
    detail = { shiftedDays: Math.round(Math.max(0, delta) / DAY_MS), ...(await maintainCertification(u.id)) };
  } else if (action === "membership") {
    const on = url.searchParams.get("on") !== "0";
    if (on) {
      await run(
        `INSERT INTO subscriptions (id, user_id, provider_sub_id, plan, status, current_period_end, cancel_at_period_end, amount_pence, created_at, updated_at)
         VALUES (?, ?, ?, 'annual', 'active', ?, 0, 0, ?, ?)
         ON CONFLICT(provider_sub_id) DO UPDATE SET status = 'active', current_period_end = excluded.current_period_end, updated_at = excluded.updated_at`,
        newId("sub_"), u.id, `dev_${u.id}`, addMonths(t, 12), t, t,
      );
    } else {
      await run("UPDATE subscriptions SET status = 'canceled', current_period_end = ?, canceled_at = COALESCE(canceled_at, ?), updated_at = ? WHERE user_id = ?", t - DAY_MS, t, t, u.id);
    }
    detail = await maintainCertification(u.id);
  } else {
    detail = await maintainCertification(u.id);
  }
  const st = await refreshProfileTier(u.id);
  return out({
    ok: true, detail,
    status: { tier: st.tier, cpdState: st.cpdState, completed: st.cpdCompletedThisPeriod, required: st.cpdRequired, periodStart: st.periodStart, periodEnd: st.periodEnd, membership: st.subscriptionActive },
  });
};
export const GET = handler;
export const POST = handler;
