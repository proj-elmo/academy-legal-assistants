import type { APIRoute } from "astro";
import { all, first, run } from "~/lib/server/db";
import { auditWrite, fail, handle, ok, paging } from "~/lib/server/insights-api";
import { getEnv } from "~/lib/server/env";
import { newId } from "~/lib/server/crypto";
import { sniffImage } from "~/lib/server/media";

const MAX_BYTES = 2_000_000;
const SOURCES = ["original", "academy-screenshot", "licensed", "contributor"];

/** GET (media): editorial images with their licence metadata. */
export const GET: APIRoute = (ctx) => handle(ctx, "media", async () => {
  const { limit, offset } = paging(ctx.url);
  const total = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM ins_images"))?.n ?? 0;
  return ok(await all("SELECT id, path, r2_key, title, alt, caption, source, licence, attribution, width, height, mime, bytes, created_by, created_at FROM ins_images ORDER BY created_at DESC LIMIT ? OFFSET ?", limit, offset), { total, limit, offset });
});

/**
 * POST (media), multipart/form-data: file (JPEG/PNG/WebP ≤ 2 MB, type checked by magic bytes),
 * title, alt, source (original|academy-screenshot|licensed|contributor), licence, attribution?, caption?, width?, height?.
 * Licence and alt text are required: images without established usage rights are refused.
 */
export const POST: APIRoute = (ctx) => handle(ctx, "media", async (actor) => {
  if (!(ctx.request.headers.get("content-type") ?? "").includes("multipart/form-data")) return fail("Send multipart/form-data");
  const fd = await ctx.request.formData();
  const file = fd.get("file");
  const v = (k: string, max: number) => String(fd.get(k) ?? "").trim().slice(0, max);
  const title = v("title", 200), alt = v("alt", 300), licence = v("licence", 300), source = v("source", 40);
  if (!(file instanceof File) || !file.size) return fail("file is required");
  if (file.size > MAX_BYTES) return fail("Images must be 2 MB or smaller (optimise before uploading).");
  if (!title || alt.length < 5 || !licence) return fail("title, alt (≥ 5 characters) and licence are required");
  if (!SOURCES.includes(source)) return fail(`source must be one of ${SOURCES.join(", ")}`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImage(bytes);
  if (!mime) return fail("Only JPEG, PNG or WebP images are accepted.");
  const files = getEnv().FILES;
  if (!files) return fail("File storage (R2) is not configured", 503);
  const id = newId("img_");
  const key = `insights/${id}.${mime.split("/")[1].replace("jpeg", "jpg")}`;
  await files.put(key, bytes, { httpMetadata: { contentType: mime, cacheControl: "public, max-age=31536000, immutable" } });
  const num = (k: string) => { const n = Number(fd.get(k)); return Number.isInteger(n) && n > 0 && n < 20000 ? n : null; };
  await run("INSERT INTO ins_images (id, r2_key, title, alt, caption, source, licence, attribution, width, height, mime, bytes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, key, title, alt, v("caption", 500) || null, source, licence, v("attribution", 300) || null, num("width"), num("height"), mime, bytes.length, actor.ref, Date.now());
  await auditWrite(actor, "insights.image_uploaded", id, { title, source, licence, bytes: bytes.length }, ctx.request);
  return ok({ id, r2_key: key, mime, bytes: bytes.length }, undefined, 201);
});
