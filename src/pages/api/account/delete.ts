import type { APIRoute } from "astro";
import { first, run } from "~/lib/server/db";
import { DELETE_PHRASE as CONFIRM_PHRASE, anonymiseUser } from "~/lib/server/engagement";
import { getEnv } from "~/lib/server/env";
import { newId } from "~/lib/server/crypto";
import { getMemberStatus } from "~/lib/server/status";
import { SESSION_COOKIE } from "~/lib/server/auth";
import { audit, clean } from "~/lib/server/security";
import { apiUser, bad, flash, readBody } from "~/lib/web/http";

/**
 * Account deletion. Requires the typed phrase. The account is anonymised (not hard-deleted)
 * so accounting and credential-register integrity are preserved; the directory profile is
 * unlisted and stripped, all sessions are revoked, and a data-request record is opened so
 * the operations team can complete any follow-up (for example, cancelling a subscription).
 */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const b = await readBody(ctx.request);
  if (clean(b.confirm, 40).toUpperCase() !== CONFIRM_PHRASE) {
    flash(ctx, `To delete your account, type ${CONFIRM_PHRASE} exactly.`, "bad");
    return ctx.redirect("/account#delete");
  }
  if (u.role === "admin") return bad("Administrator accounts must be removed by another administrator.", 403);
  const st = await getMemberStatus(u.id);
  if (st.subscriptionActive && st.subscription && !st.subscription.cancel_at_period_end) {
    try {
      const { cancelSubscription } = await import("~/lib/server/payments");
      await cancelSubscription(u.id, false);
    } catch (e) {
      console.error("subscription cancel on deletion failed", e);
    }
  }
  const photo = await first<{ photo_key: string | null }>("SELECT photo_key FROM profiles WHERE user_id = ?", u.id);
  if (photo?.photo_key) {
    try { await getEnv().FILES?.delete(photo.photo_key); } catch { /* best effort */ }
  }
  await run(
    "INSERT INTO support_requests (id, user_id, email, name, category, message, status, created_at) VALUES (?, ?, ?, ?, 'data-request', ?, 'open', ?)",
    newId("sr_"), u.id, `deleted+${u.id}@deleted.invalid`, "Deleted user",
    `Account deletion completed by the member (anonymised). Subscription active at deletion: ${st.subscriptionActive ? "yes" : "no"}. Certified: ${st.certificate ? "yes" : "no"}. Check for any remaining follow-up.`,
    Date.now(),
  );
  await anonymiseUser(u.id);
  await audit(u.id, "account.deleted", u.id, { certified: !!st.certificate }, ctx.request);
  ctx.cookies.delete(SESSION_COOKIE, { path: "/" });
  return ctx.redirect("/?account=deleted");
};
