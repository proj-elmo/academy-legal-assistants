import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit, clean } from "~/lib/server/security";
import { backTo } from "~/lib/server/admin";

const ALLOWED = ["new", "closed", "spam"];

/** Spam moderation for directory enquiries. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const id = clean(b.id, 64);
  const status = String(b.status ?? "");
  if (!ALLOWED.includes(status)) return backTo(ctx, b, "Unsupported status.", "bad", "/admin/enquiries");
  const e = await first<{ status: string }>("SELECT status FROM enquiries WHERE id = ?", id);
  if (!e) return backTo(ctx, b, "Enquiry not found.", "bad", "/admin/enquiries");
  await run("UPDATE enquiries SET status = ? WHERE id = ?", status, id);
  await audit(me.id, "admin.enquiry_status", id, { from: e.status, to: status }, ctx.request);
  return backTo(ctx, b, status === "spam" ? "Marked as spam." : status === "new" ? "Restored from spam." : "Enquiry closed.", "ok", "/admin/enquiries");
};
