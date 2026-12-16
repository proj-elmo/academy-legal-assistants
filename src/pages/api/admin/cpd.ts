import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo } from "~/lib/server/admin";
import { cpdUnitIds } from "~/lib/content";

/** Switch a CPD unit on or off (content_overrides, read by the CPD library and the assessment engine). */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const id = String(b.unit ?? "");
  if (!cpdUnitIds().includes(id)) return backTo(ctx, b, "Unknown CPD unit.", "bad", "/admin/cpd");
  const disabled = b.disabled === "1" ? 1 : 0;
  await run(
    "INSERT INTO content_overrides (item_id, disabled, note, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(item_id) DO UPDATE SET disabled = excluded.disabled, updated_at = excluded.updated_at",
    id, disabled, "CPD unit", Date.now(),
  );
  await audit(me.id, disabled ? "admin.cpd_unit_disable" : "admin.cpd_unit_enable", id, undefined, ctx.request);
  return backTo(ctx, b, `${id} ${disabled ? "switched off" : "switched on"}.`, "ok", "/admin/cpd");
};
