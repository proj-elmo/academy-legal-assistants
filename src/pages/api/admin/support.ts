import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit, clean } from "~/lib/server/security";
import { backTo } from "~/lib/server/admin";

const STATUSES = ["open", "in_progress", "waiting", "resolved", "closed"];

/** Change a support request's status; resolved/closed stamps resolved_at. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const id = clean(b.id, 64);
  const status = String(b.status ?? "");
  if (!STATUSES.includes(status)) return backTo(ctx, b, "Unsupported status.", "bad", "/admin/support");
  const r = await first<{ status: string; category: string }>("SELECT status, category FROM support_requests WHERE id = ?", id);
  if (!r) return backTo(ctx, b, "Request not found.", "bad", "/admin/support");
  const done = status === "resolved" || status === "closed";
  await run("UPDATE support_requests SET status = ?, resolved_at = CASE WHEN ? THEN COALESCE(resolved_at, ?) ELSE NULL END WHERE id = ?", status, done ? 1 : 0, Date.now(), id);
  await audit(me.id, "admin.support_status", id, { from: r.status, to: status, category: r.category }, ctx.request);
  return backTo(ctx, b, `Request ${id} marked ${status.replace("_", " ")}.`, "ok", "/admin/support");
};
