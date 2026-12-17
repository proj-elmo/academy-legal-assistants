import type { APIRoute } from "astro";
import { requireActor } from "~/lib/server/agent-auth";
import { readBody } from "~/lib/web/http";
import { auditWrite, fail, importArticleFile, ok } from "~/lib/server/insights-api";
import { importArchitecture } from "~/lib/server/seo-registry";
import { InsightError } from "~/lib/server/insights";

/**
 * POST { kind: "article", file: "<front matter + body>" }   scope draft — creates/updates drafts only
 * POST { kind: "architecture", data: {...architecture.json} } scope seo — registry sync (edit-protected)
 */
export const POST: APIRoute = async (ctx) => {
  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return fail("Request body too large or invalid", 413); }
  const scope = b.kind === "architecture" ? "seo" : "draft";
  const actor = await requireActor(ctx, scope);
  if (actor instanceof Response) return actor;
  try {
    if (b.kind === "architecture") {
      if (!b.data || typeof b.data !== "object") return fail("data (the architecture JSON) is required");
      const r = await importArchitecture(b.data, actor.ref);
      await auditWrite(actor, "seo.api_architecture_import", null, { errors: r.errors.length }, ctx.request);
      return ok(r);
    }
    if (b.kind === "article") {
      if (typeof b.file !== "string" || !b.file.trim()) return fail("file (the article file text) is required");
      return ok(await importArticleFile(b.file, actor));
    }
    return fail('kind must be "article" or "architecture"');
  } catch (e) {
    if (e instanceof InsightError) return fail(e.message, e.status);
    return fail(e instanceof Error ? e.message : "Import failed");
  }
};
