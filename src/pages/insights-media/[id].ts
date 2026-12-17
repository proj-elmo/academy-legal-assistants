import type { APIRoute } from "astro";
import { first } from "~/lib/server/db";
import { getEnv } from "~/lib/server/env";

/**
 * Editorial images from the Insights image library (ins_images, stored in R2). Ids are stable and
 * an image is replaced by uploading a new one, so responses cache for a long time.
 */
export const GET: APIRoute = async ({ params, request }) => {
  const id = String(params.id ?? "");
  const nf = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return nf();
  const img = await first<{ r2_key: string | null; mime: string | null }>("SELECT r2_key, mime FROM ins_images WHERE id = ?", id);
  if (!img?.r2_key) return nf();
  const obj = await getEnv().FILES?.get(img.r2_key);
  if (!obj) return nf();
  if (request.headers.get("if-none-match") === obj.httpEtag) return new Response(null, { status: 304, headers: { etag: obj.httpEtag, "cache-control": "public, max-age=31536000, immutable" } });
  const type = obj.httpMetadata?.contentType ?? img.mime ?? "application/octet-stream";
  if (!/^image\/(jpeg|png|webp|avif|gif|svg\+xml)$/.test(type)) return nf();
  return new Response(obj.body, {
    headers: {
      "content-type": type,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      etag: obj.httpEtag,
    },
  });
};
