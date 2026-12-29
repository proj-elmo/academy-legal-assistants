import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { backTo, setCertificateStatus } from "~/lib/server/admin";
import { clean } from "~/lib/server/security";
import { amendCertificate, CertInputError, parseDay, setOfflineMembership } from "~/lib/server/certificates-admin";
import { first } from "~/lib/server/db";

/** Certificates: amend, revoke, reinstate, and membership paid away from the platform. All audited. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const cred = clean(b.credential_id, 40);
  const detail = cred ? `/admin/certificates/${encodeURIComponent(cred)}` : "/admin/certificates";
  try {
    if (b.action === "amend") { await amendCertificate(me, cred, b, ctx.request); return backTo(ctx, { ...b, _back: detail }, `Certificate ${cred} amended.`, "ok"); }
    if (b.action === "membership") {
      const c = await first<{ user_id: string }>("SELECT user_id FROM certificates WHERE credential_id = ?", cred);
      if (!c) throw new CertInputError("Certificate not found.");
      const until = b.end === "1" ? null : parseDay(b.membership_until, "Membership paid until", { required: true, notFuture: false });
      await setOfflineMembership(me, c.user_id, until, ctx.request);
      return backTo(ctx, { ...b, _back: detail }, until ? "Membership saved." : "Membership ended.", "ok");
    }
    if (b.action === "revoke") { await setCertificateStatus(me, cred, "revoked", clean(b.reason, 300), ctx.request); return backTo(ctx, b, `Certificate ${cred} revoked.`, "ok", "/admin/certificates"); }
    if (b.action === "reinstate") { await setCertificateStatus(me, cred, "valid", "", ctx.request); return backTo(ctx, b, `Certificate ${cred} reinstated.`, "ok", "/admin/certificates"); }
    return backTo(ctx, b, "Unknown action.", "bad", "/admin/certificates");
  } catch (e) {
    return backTo(ctx, { ...b, _back: typeof b._back === "string" ? b._back : detail }, e instanceof Error ? e.message : "Action failed.", "bad", detail);
  }
};
