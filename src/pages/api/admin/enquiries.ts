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
  const e = await first<{ status: string; viewed_at: number | null; responded_at: number | null }>("SELECT status, viewed_at, responded_at FROM enquiries WHERE id = ?", id);
  if (!e) return backTo(ctx, b, "Enquiry not found.", "bad", "/admin/enquiries");
  // "Not spam" restores the furthest state the enquiry had reached.
  const to = status === "new" ? (e.responded_at ? "responded" : e.viewed_at ? "viewed" : "new") : status;
  await run("UPDATE enquiries SET status = ? WHERE id = ?", to, id);
  await audit(me.id, "admin.enquiry_status", id, { from: e.status, to }, ctx.request);
  return backTo(ctx, b, status === "spam" ? "Marked as spam." : status === "new" ? "Restored from spam." : "Enquiry closed.", "ok", "/admin/enquiries");
};
