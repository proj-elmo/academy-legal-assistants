import type { APIRoute } from "astro";
import { loadPhoto } from "~/lib/server/media";

/** Profile photos. Keys are random and change on every upload, so public copies cache well. */
export const GET: APIRoute = async ({ params, locals }) => {
  const r = await loadPhoto(params.key ?? "", locals.user);
  if (!r) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(r.obj.body, {
    headers: {
      "content-type": r.obj.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": r.isPublic ? "public, max-age=86400, stale-while-revalidate=604800" : "private, max-age=300",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
      etag: r.obj.httpEtag,
    },
  });
};
