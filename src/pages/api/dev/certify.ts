import type { APIRoute } from "astro";
import { first, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { crockford, newId } from "~/lib/server/crypto";
import { fulfilEnrolment } from "~/lib/server/payments";
import { refreshProfileTier } from "~/lib/server/directory";
import { COURSE_ID } from "~/lib/server/status";
import { addMonths } from "~/lib/server/time";

/**
 * Test aid (never in production): enrol and certify a user without sitting the programme.
 * ?email=<address> (defaults to the signed-in user); ?issuedDaysAgo=N back-dates the
 * certificate so the verification window can be tested (e.g. 340 opens revalidation).
 */
const handler: APIRoute = async ({ url, locals }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const email = (url.searchParams.get("email") ?? locals.user?.email ?? "").toLowerCase();
  const user = await first<{ id: string; name: string }>("SELECT id, name FROM users WHERE email = ?", email);
  if (!user) return new Response(JSON.stringify({ ok: false, error: "user not found" }), { status: 404, headers: { "content-type": "application/json" } });
  const daysAgo = Math.max(0, Math.min(3650, Number(url.searchParams.get("issuedDaysAgo")) || 0));
  const issuedAt = Date.now() - daysAgo * 86_400_000;
  await fulfilEnrolment({ userId: user.id, amount: 0, provider: "mock", providerRef: `dev_${newId()}` });
  let cert = await first<{ credential_id: string }>("SELECT credential_id FROM certificates WHERE user_id = ? AND course_id = ?", user.id, COURSE_ID);
  if (!cert) {
    const credential = `ALA-${new Date(issuedAt).getUTCFullYear()}-${crockford(4)}-${crockford(4)}`;
    await run(
      "INSERT INTO certificates (credential_id, user_id, course_id, holder_name, issued_at, status, exam_assessment_id, exam_score) VALUES (?, ?, ?, ?, ?, 'valid', NULL, 0.9)",
      credential, user.id, COURSE_ID, user.name, issuedAt,
    );
    cert = { credential_id: credential };
  }
  // Equivalent of payments.initialiseVerification: the first twelve months run from issue.
  const until = addMonths(issuedAt, 12);
  if (until > Date.now()) {
    await run(
      "INSERT INTO verifications (user_id, valid_from, valid_until, last_revalidated_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO NOTHING",
      user.id, issuedAt, until, issuedAt, Date.now(),
    );
  }
  const st = await refreshProfileTier(user.id);
  return new Response(JSON.stringify({ ok: true, credential: cert.credential_id, tier: st.tier }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
};
export const GET = handler;
export const POST = handler;
