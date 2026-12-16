import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { backTo, setCertificateStatus } from "~/lib/server/admin";
import { clean } from "~/lib/server/security";

/** Revoke or reinstate a certificate (certificates.status). */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const cred = clean(b.credential_id, 40);
  try {
    if (b.action === "revoke") { await setCertificateStatus(me, cred, "revoked", clean(b.reason, 300), ctx.request); return backTo(ctx, b, `Certificate ${cred} revoked.`, "ok", "/admin/certificates"); }
    if (b.action === "reinstate") { await setCertificateStatus(me, cred, "valid", "", ctx.request); return backTo(ctx, b, `Certificate ${cred} reinstated.`, "ok", "/admin/certificates"); }
    return backTo(ctx, b, "Unknown action.", "bad", "/admin/certificates");
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Action failed.", "bad", "/admin/certificates");
  }
};
