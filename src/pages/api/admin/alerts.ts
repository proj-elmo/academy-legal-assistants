import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo } from "~/lib/server/admin";

/** Acknowledge one alert, or all open alerts. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const t = Date.now();
  if (b.all === "1") {
    const r = await run("UPDATE alerts SET acknowledged_at = ? WHERE acknowledged_at IS NULL", t);
    await audit(me.id, "admin.alerts_ack_all", null, { count: r.meta.changes }, ctx.request);
    return backTo(ctx, b, `${r.meta.changes} alert(s) acknowledged.`, "ok", "/admin/system");
  }
  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0) return backTo(ctx, b, "Unknown alert.", "bad", "/admin/system");
  const r = await run("UPDATE alerts SET acknowledged_at = ? WHERE id = ? AND acknowledged_at IS NULL", t, id);
  if (r.meta.changes) await audit(me.id, "admin.alert_ack", String(id), undefined, ctx.request);
  return backTo(ctx, b, r.meta.changes ? "Alert acknowledged." : "Alert was already acknowledged.", "ok", "/admin/system");
};
