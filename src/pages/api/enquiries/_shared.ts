import type { APIContext } from "astro";
import { apiUser, flash, json, readBody } from "~/lib/web/http";

/** Shared plumbing for the professional's inbox actions (form posts or JSON). */
export async function inboxAction(ctx: APIContext, fn: (userId: string, id: string, b: Record<string, any>) => Promise<{ ok: boolean; message: string }>) {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const b = await readBody(ctx.request);
  const id = String(b.id ?? "");
  if (!/^enq_[\w-]{6,40}$/.test(id)) return json({ ok: false, error: "Invalid enquiry" }, 400);
  const r = await fn(u.id, id, b);
  if ((ctx.request.headers.get("accept") ?? "").includes("application/json")) return json({ ok: r.ok, message: r.message }, r.ok ? 200 : 400);
  flash(ctx, r.message, r.ok ? "ok" : "bad");
  return ctx.redirect(`/inbox?id=${encodeURIComponent(id)}${b.filter ? `&filter=${encodeURIComponent(String(b.filter))}` : ""}`, 303);
}
