import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { run } from "~/lib/server/db";
import { audit, clean } from "~/lib/server/security";
import { backTo } from "~/lib/server/admin";
import { questionById, simulationById } from "~/lib/content";

/** Enable / disable a question or simulation via content_overrides (read by assessment.ts). */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const id = clean(b.item_id, 120);
  const disabled = b.disabled === "1" ? 1 : 0;
  const known = (await questionById(id)) || (await simulationById(id));
  if (!known) return backTo(ctx, b, "Unknown content item.", "bad", "/admin/content");
  await run(
    "INSERT INTO content_overrides (item_id, disabled, note, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(item_id) DO UPDATE SET disabled = excluded.disabled, note = COALESCE(excluded.note, content_overrides.note), updated_at = excluded.updated_at",
    id, disabled, clean(b.note, 300) || null, Date.now(),
  );
  await audit(me.id, disabled ? "admin.content_disable" : "admin.content_enable", id, undefined, ctx.request);
  return backTo(ctx, b, `${id} ${disabled ? "disabled" : "enabled"}.`, "ok", "/admin/content");
};
