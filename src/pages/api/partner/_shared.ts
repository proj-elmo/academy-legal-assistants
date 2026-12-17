import type { APIContext } from "astro";
import { apiUser, flash, json, readBody } from "~/lib/web/http";
import { can, getPartner, roleIn, type PartnerRole, type PartnerRow } from "~/lib/server/partners";
import { rateLimit } from "~/lib/server/security";
import type { SessionUser } from "~/lib/server/auth";

export interface OrgCtx { user: SessionUser; org: PartnerRow; role: PartnerRole; body: Record<string, any> }
export type Outcome = { ok: boolean; message: string; status?: number; data?: Record<string, unknown> };

/**
 * Shared plumbing for organisation dashboard actions (form posts or JSON):
 * same-origin + sign-in (apiUser), organisation lookup, role permission, active-account check and a
 * per-user rate limit. Non-members get 404 so other organisations' ids reveal nothing.
 * Form posts redirect back to `back` with a flash message; JSON callers get { ok, message | error }.
 */
export async function orgAction(
  ctx: APIContext,
  o: { perm: string; back: string; limit?: number; requireActive?: boolean },
  fn: (c: OrgCtx) => Promise<Outcome>,
): Promise<Response> {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  let body: Record<string, any>;
  try { body = await readBody(ctx.request); } catch { return json({ ok: false, error: "Invalid request" }, 400); }
  const wantsJson = (ctx.request.headers.get("accept") ?? "").includes("application/json") || (ctx.request.headers.get("content-type") ?? "").includes("application/json");
  const id = String(body.partner ?? "");
  const notFound = () => json({ ok: false, error: "Not found" }, 404);
  if (!/^org_[\w-]{4,40}$/.test(id)) return notFound();
  const org = await getPartner(id);
  if (!org || org.kind !== "organisation") return notFound();
  const role = await roleIn(org.id, u);
  if (!role) return notFound();
  const back = `/partner/${org.id}/${o.back}`;
  const done = (r: Outcome) => {
    if (wantsJson) return json(r.ok ? { ok: true, message: r.message, ...(r.data ?? {}) } : { ok: false, error: r.message }, r.status ?? (r.ok ? 200 : 400));
    flash(ctx, r.message, r.ok ? "ok" : "bad");
    return ctx.redirect(back, 303);
  };
  if (!can(role, o.perm)) return done({ ok: false, message: "Your role does not allow this action.", status: 403 });
  if (o.requireActive !== false && org.status !== "active") return done({ ok: false, message: "This organisation account is not active, so changes are paused.", status: 409 });
  if (!(await rateLimit(`org:${o.perm}:${u.id}`, o.limit ?? 60, 3600))) return done({ ok: false, message: "Too many changes in a short time. Please try again later.", status: 429 });
  try {
    return done(await fn({ user: u, org, role, body }));
  } catch (e) {
    console.error("partner action failed", e);
    return done({ ok: false, message: "Something went wrong. Please try again.", status: 500 });
  }
}
