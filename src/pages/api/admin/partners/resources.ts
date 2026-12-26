import type { APIRoute } from "astro";
import { apiAdmin, bad, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { getEnv } from "~/lib/server/env";
import { audit } from "~/lib/server/security";
import { newId, randomToken } from "~/lib/server/crypto";
import { sniffImage } from "~/lib/server/media";
import { backTo, Invalid, intIn, str } from "~/lib/server/admin";
import { RESOURCE_CATEGORIES, RESOURCE_CHANNELS, RESOURCE_KINDS } from "~/lib/server/admin-partners";

const AUDIENCES = ["all", "affiliate", "organisation"];
const STATUSES = ["draft", "published", "archived"];
const MAX_BYTES = 10_000_000;

/** Uploaded resources live in R2 under this prefix; marketing_resources.media_key holds the full object key. */
const objectKey = (token: string) => `resources/${token}`;

function sniffFile(b: Uint8Array): string | null {
  const img = sniffImage(b);
  if (img) return img;
  if (b.length > 4 && String.fromCharCode(...b.slice(0, 5)) === "%PDF-") return "application/pdf";
  if (b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return "application/zip";
  return null;
}

async function upload(file: unknown): Promise<{ key: string; type: string } | null> {
  if (!file || typeof file === "string" || !(file as File).size) return null;
  const f = file as File;
  if (f.size > MAX_BYTES) throw new Invalid("Files must be 10 MB or smaller.");
  const bytes = new Uint8Array(await f.arrayBuffer());
  const type = sniffFile(bytes);
  if (!type) throw new Invalid("Upload a JPEG, PNG, WebP, PDF or ZIP file.");
  const files = getEnv().FILES;
  if (!files) throw new Invalid("File storage (R2) is not enabled on this deployment, so uploads are unavailable. Text resources still work.");
  const key = objectKey(randomToken(18));
  await files.put(key, bytes, { httpMetadata: { contentType: type, contentDisposition: `inline; filename="${f.name.replace(/[^\w.-]+/g, "_").slice(0, 80)}"` } });
  return { key, type };
}

/** Marketing resource management: create, edit, upload, publish, archive and sort. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const back = "/admin/partners/resources";
  try {
    if (b.action === "status") {
      const status = String(b.status);
      if (!STATUSES.includes(status)) throw new Invalid("Unknown status.");
      const r = await run("UPDATE marketing_resources SET status = ?, updated_at = ? WHERE id = ?", status, Date.now(), String(b.id ?? ""));
      if (!r.meta.changes) throw new Invalid("Resource not found.");
      await audit(me.id, "resource.status", String(b.id), { status }, ctx.request);
      return backTo(ctx, b, `Resource ${status}.`, "ok", back);
    }
    if (b.action !== "save") throw new Invalid("Unknown action.");
    const existing = b.id ? await first<{ id: string; media_key: string | null }>("SELECT id, media_key FROM marketing_resources WHERE id = ?", String(b.id)) : null;
    if (b.id && !existing) throw new Invalid("Resource not found.");
    const title = str(b.title, "Title", 160, true);
    const category = RESOURCE_CATEGORIES.includes(String(b.category)) ? String(b.category) : "campaign";
    const kind = RESOURCE_KINDS.includes(String(b.kind)) ? String(b.kind) : "text";
    const channel = RESOURCE_CHANNELS.includes(String(b.channel ?? "")) ? String(b.channel ?? "") || null : null;
    const audience = AUDIENCES.includes(String(b.audience)) ? String(b.audience) : "all";
    const status = STATUSES.includes(String(b.status)) ? String(b.status) : "draft";
    const body = str(b.body, "Text", 20_000) || null;
    const path = str(b.path, "Path", 200) || null;
    if (path && !/^\/[A-Za-z0-9/_.-]+$/.test(path)) throw new Invalid("Path must be a page or asset on this site, e.g. /partner-assets/banner-728x90.svg.");
    const width = b.width ? intIn(b.width, "Width", 1, 10_000) : null;
    const height = b.height ? intIn(b.height, "Height", 1, 10_000) : null;
    const sort = b.sort ? intIn(b.sort, "Sort order", -10_000, 10_000) : 0;
    let partnerId: string | null = str(b.partner, "Partner", 60) || null;
    if (partnerId && !(await first("SELECT 1 FROM partners WHERE id = ?", partnerId))) throw new Invalid("Partner not found.");
    const up = await upload(b.file);
    if (kind === "text" && !body) throw new Invalid("Text resources need their text.");
    if ((kind === "image" || kind === "file") && !up && !existing?.media_key && !path) throw new Invalid("Upload the file, or give a path to an asset on this site.");
    if (kind === "image" && up && !up.type.startsWith("image/")) throw new Invalid("Image resources must be JPEG, PNG or WebP.");
    const t = Date.now();
    let id = existing?.id;
    if (existing) {
      await run(
        "UPDATE marketing_resources SET partner_id = ?, audience = ?, category = ?, title = ?, kind = ?, width = ?, height = ?, channel = ?, body = ?, path = ?, media_key = COALESCE(?, media_key), status = ?, sort = ?, updated_at = ? WHERE id = ?",
        partnerId, audience, category, title, kind, width, height, channel, body, path, up?.key ?? null, status, sort, t, existing.id,
      );
      if (up && existing.media_key) await getEnv().FILES?.delete(existing.media_key).catch(() => {});
    } else {
      id = newId("res_");
      await run(
        "INSERT INTO marketing_resources (id, partner_id, audience, category, title, kind, width, height, channel, body, path, media_key, status, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, partnerId, audience, category, title, kind, width, height, channel, body, path, up?.key ?? null, status, sort, t, t,
      );
    }
    await audit(me.id, existing ? "resource.update" : "resource.create", id!, { title, category, kind, audience, partner: partnerId, status, uploaded: !!up }, ctx.request);
    b._back = b._back ?? back;
    return backTo(ctx, b, `Resource “${title}” saved (${status}).`, "ok", back);
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad", back);
  }
};

/** Admin preview/download of an uploaded resource: GET ?id=<resource id>. */
export const GET: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const r = await first<{ media_key: string | null }>("SELECT media_key FROM marketing_resources WHERE id = ?", ctx.url.searchParams.get("id") ?? "");
  if (!r?.media_key) return bad("Not found", 404);
  const obj = await getEnv().FILES?.get(r.media_key);
  if (!obj) return bad("File storage is not available or the file is missing", 404);
  return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": "private, no-store", "content-disposition": "attachment" + ((obj.httpMetadata?.contentDisposition ?? "").match(/; filename="[^"]*"/)?.[0] ?? ""), "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" } });
};
