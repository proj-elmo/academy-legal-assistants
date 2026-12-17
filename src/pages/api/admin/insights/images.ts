import type { APIRoute } from "astro";
import { apiAdmin, bad, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { getEnv } from "~/lib/server/env";
import { newId } from "~/lib/server/crypto";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { IMAGE_SOURCES, imageInfo, imageKey, isSvgLike } from "~/lib/server/insights-admin";

const MAX_BYTES = 5_000_000;
const MAX_SIDE = 8000;

/**
 * Editorial image library. Uploads go to R2 under insights/<id>. The type and dimensions come from
 * the file header; SVG is refused (scripts in SVG are an XSS risk; site SVGs are committed under
 * /public instead). Responsive variants are produced offline and recorded in variants_json later.
 */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const back = "/admin/insights/images";
  let b: Record<string, any> = {};
  try {
    b = await readBody(ctx.request);
    b._back = back;
    const meta = () => {
      const source = String(b.source ?? "");
      if (!(IMAGE_SOURCES as readonly string[]).includes(source)) throw new Invalid("Choose where the image comes from.");
      return {
        title: str(b.title, "Title", 160, true), alt: str(b.alt, "Alt text", 300, true), caption: str(b.caption, "Caption", 300) || null, source,
        licence: str(b.licence, "Licence or usage rights", 300, true), attribution: str(b.attribution, "Attribution", 300, true),
      };
    };
    if (b.action === "save") {
      const id = str(b.id, "Image", 60, true);
      const m = meta();
      const r = await run("UPDATE ins_images SET title = ?, alt = ?, caption = ?, source = ?, licence = ?, attribution = ? WHERE id = ?", m.title, m.alt, m.caption, m.source, m.licence, m.attribution, id);
      if (!r.meta.changes) throw new Invalid("Image not found.");
      await audit(me.id, "insights.image_saved", id, m, ctx.request);
      return backTo(ctx, b, "Image details saved.");
    }
    if (b.action === "delete") {
      const id = str(b.id, "Image", 60, true);
      const used = await first<{ slug: string }>("SELECT slug FROM ins_articles WHERE featured_image_id = ? OR og_image_id = ? OR instr(body_md, ?) > 0 LIMIT 1", id, id, id);
      if (used) throw new Invalid(`The image is used by /insights/${used.slug}; remove it there first.`);
      const img = await first<{ r2_key: string | null }>("SELECT r2_key FROM ins_images WHERE id = ?", id);
      if (!img) throw new Invalid("Image not found.");
      await run("DELETE FROM ins_images WHERE id = ?", id);
      if (img.r2_key) await getEnv().FILES?.delete(img.r2_key).catch(() => {});
      await audit(me.id, "insights.image_deleted", id, null, ctx.request);
      return backTo(ctx, b, "Image deleted.");
    }
    if (b.action !== "upload") throw new Invalid("Unknown action.");
    const m = meta();
    const f = b.file as File | undefined;
    if (!f || typeof f === "string" || !f.size) throw new Invalid("Choose an image file.");
    if (f.size > MAX_BYTES) throw new Invalid("Images must be 5 MB or smaller. Compress large photographs before uploading.");
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (isSvgLike(bytes)) throw new Invalid("SVG uploads are not accepted (they can carry scripts). Commit reviewed SVG diagrams to the site instead, or upload a PNG.");
    const info = imageInfo(bytes);
    if (!info) throw new Invalid("Upload a PNG, JPEG or WebP image.");
    if (info.width > MAX_SIDE || info.height > MAX_SIDE) throw new Invalid(`Images must be at most ${MAX_SIDE}px on each side.`);
    const files = getEnv().FILES;
    if (!files) throw new Invalid("File storage (R2) is not enabled on this deployment, so uploads are unavailable.");
    const id = newId("img_");
    const key = imageKey(id);
    await files.put(key, bytes, { httpMetadata: { contentType: info.mime, cacheControl: "public, max-age=31536000, immutable" } });
    await run(
      "INSERT INTO ins_images (id, r2_key, title, alt, caption, source, licence, attribution, width, height, mime, bytes, variants_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)",
      id, key, m.title, m.alt, m.caption, m.source, m.licence, m.attribution, info.width, info.height, info.mime, bytes.length, me.id, Date.now(),
    );
    await audit(me.id, "insights.image_uploaded", id, { ...m, width: info.width, height: info.height, mime: info.mime, bytes: bytes.length }, ctx.request);
    return backTo(ctx, b, `Uploaded “${m.title}” (${info.width}×${info.height}). Use it in an article with {{figure:${id}}} or as the featured image.`);
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Upload failed.", "bad", back);
  }
};

/** Admin view of any library image (published or not): GET ?id=<image id>. */
export const GET: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const img = await first<{ r2_key: string | null; path: string | null; mime: string | null }>("SELECT r2_key, path, mime FROM ins_images WHERE id = ?", ctx.url.searchParams.get("id") ?? "");
  if (!img) return bad("Not found", 404);
  if (!img.r2_key && img.path && /^\/[A-Za-z0-9/_.-]+$/.test(img.path)) return ctx.redirect(img.path, 302);
  const obj = img.r2_key ? await getEnv().FILES?.get(img.r2_key) : null;
  if (!obj) return bad("File storage is not available or the file is missing", 404);
  return new Response(obj.body, { headers: { "content-type": img.mime ?? "application/octet-stream", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" } });
};
