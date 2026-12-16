import type { APIRoute } from "astro";
import { first, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { crockford, newId } from "~/lib/server/crypto";
import { fulfilEnrolment, grantIncludedMembership, parseProduct } from "~/lib/server/payments";
import { refreshProfileTier } from "~/lib/server/directory";
import { COURSE_ID } from "~/lib/server/status";
import { addMonths } from "~/lib/server/time";
import { maintainCertification, startFirstPeriod } from "~/lib/server/cpd";

/**
 * Test aid (never in production): enrol and certify a user without sitting the programme.
 * ?email=<address> (defaults to the signed-in user); ?issuedDaysAgo=N back-dates the
 * certificate so the annual certification period can be tested (e.g. 340 → CPD reminders due;
 * 400 → the first period has ended). ?membership=1 adds an active test membership.
 */
const handler: APIRoute = async ({ url, locals }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const email = (url.searchParams.get("email") ?? locals.user?.email ?? "").toLowerCase();
  const user = await first<{ id: string; name: string }>("SELECT id, name FROM users WHERE email = ?", email);
  if (!user) return new Response(JSON.stringify({ ok: false, error: "user not found" }), { status: 404, headers: { "content-type": "application/json" } });
  const daysAgo = Math.max(0, Math.min(3650, Number(url.searchParams.get("issuedDaysAgo")) || 0));
  const issuedAt = Date.now() - daysAgo * 86_400_000;
  const enrolled = await first("SELECT 1 AS x FROM enrolments WHERE user_id = ? AND course_id = ? AND status = 'active'", user.id, COURSE_ID);
  if (!enrolled) await fulfilEnrolment({ userId: user.id, amount: 0, provider: "mock", providerRef: `dev_${newId()}`, product: parseProduct(url.searchParams.get("product")) ?? "certification" });
  let cert = await first<{ credential_id: string }>("SELECT credential_id FROM certificates WHERE user_id = ? AND course_id = ?", user.id, COURSE_ID);
  if (!cert) {
    const credential = `ALA-${new Date(issuedAt).getUTCFullYear()}-${crockford(4)}-${crockford(4)}`;
    await run(
      "INSERT INTO certificates (credential_id, user_id, course_id, holder_name, issued_at, status, exam_assessment_id, exam_score) VALUES (?, ?, ?, ?, ?, 'valid', NULL, 0.9)",
      credential, user.id, COURSE_ID, user.name, issuedAt,
    );
    cert = { credential_id: credential };
  }
  await grantIncludedMembership(user.id, issuedAt);
  // As issueCertificate does: the first annual certification period runs twelve months from issue.
  const issued = (await first<{ issued_at: number }>("SELECT issued_at FROM certificates WHERE user_id = ? AND course_id = ?", user.id, COURSE_ID))!.issued_at;
  await startFirstPeriod(user.id, issued);
  // ?membership=1 also gives the user an active (test) membership, so CPD and Active status can be exercised.
  if (url.searchParams.get("membership") === "1") {
    const t = Date.now();
    await run(
      `INSERT INTO subscriptions (id, user_id, provider_sub_id, plan, status, current_period_end, cancel_at_period_end, amount_pence, created_at, updated_at)
       VALUES (?, ?, ?, 'annual', 'active', ?, 0, 0, ?, ?)
       ON CONFLICT(provider_sub_id) DO UPDATE SET status = 'active', current_period_end = excluded.current_period_end, updated_at = excluded.updated_at`,
      newId("sub_"), user.id, `dev_${user.id}`, addMonths(t, 12), t, t,
    );
  }
  await maintainCertification(user.id);
  const st = await refreshProfileTier(user.id);
  return new Response(JSON.stringify({ ok: true, credential: cert.credential_id, tier: st.tier }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
};
export const GET = handler;
export const POST = handler;
