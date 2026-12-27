import type { APIRoute } from "astro";
import { removePhoto, savePhoto } from "~/lib/server/media";
import { rateLimit } from "~/lib/server/security";
import { apiUser, flash } from "~/lib/web/http";

/** Upload (multipart form, field "photo") or remove ("remove=1") the signed-in user's profile photo. */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const len = Number(ctx.request.headers.get("content-length") ?? 0);
  if (len > 8_000_000) { flash(ctx, "That file is too large.", "bad"); return ctx.redirect("/profile/edit#photo"); }
  let fd: FormData;
  try { fd = await ctx.request.formData(); } catch { flash(ctx, "Choose an image file to upload.", "bad"); return ctx.redirect("/profile/edit#photo"); }
  if (fd.get("remove") === "1") {
    await removePhoto(u.id);
    flash(ctx, "Photo removed.");
    return ctx.redirect("/profile/edit#photo");
  }
  if (!(await rateLimit(`photo:${u.id}`, 20, 86_400))) { flash(ctx, "Too many uploads today. Please try again tomorrow.", "bad"); return ctx.redirect("/profile/edit#photo"); }
  const r = await savePhoto(u.id, fd.get("photo") as File);
  flash(ctx, r.ok ? "Photo updated." : r.error, r.ok ? "ok" : "bad");
  return ctx.redirect("/profile/edit#photo");
};
