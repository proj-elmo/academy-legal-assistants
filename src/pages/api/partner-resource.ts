import type { APIRoute } from "astro";
import { apiUser, bad } from "~/lib/web/http";
import { first } from "~/lib/server/db";
import { getEnv } from "~/lib/server/env";
import { membershipsFor } from "~/lib/server/partners";

/**
 * Download an uploaded marketing resource (GET ?id=<resource id>).
 * Served only to members of an active partner the resource is published for.
 */
export const GET: APIRoute = async (ctx) => {
  const me = apiUser(ctx);
  if (me instanceof Response) return me;
  const r = await first<{ media_key: string | null; partner_id: string | null; audience: string; status: string; title: string }>(
    "SELECT media_key, partner_id, audience, status, title FROM marketing_resources WHERE id = ?",
    ctx.url.searchParams.get("id") ?? "",
  );
  if (!r?.media_key || r.status !== "published") return bad("Not found", 404);
  if (me.role !== "admin") {
    const mine = (await membershipsFor(me.id)).filter((p) => p.status === "active");
    const allowed = mine.some((p) =>
      (r.partner_id === null || r.partner_id === p.id) && (r.audience === "all" || r.audience === p.kind));
    if (!allowed) return bad("Not found", 404);
  }
  const obj = await getEnv().FILES?.get(r.media_key);
  if (!obj) return bad("This file is not available at the moment", 404);
  const name = r.title.replace(/[^A-Za-z0-9 _.-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 80) || "resource";
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    },
  });
};
