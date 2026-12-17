import type { APIRoute } from "astro";
import { first } from "~/lib/server/db";
import { fail, handle, ok } from "~/lib/server/insights-api";
import { applyAmendment, approveAmendment, rejectAmendment } from "~/lib/server/seo-links";

/** GET (links): one amendment. */
export const GET: APIRoute = (ctx) => handle(ctx, "links", async () => {
  const m = await first("SELECT * FROM ins_amendments WHERE id = ?", ctx.params.id);
  return m ? ok(m) : fail("Amendment not found", 404);
});

/** POST (links, administrator only): { action: "approve" | "apply" | "reject", note? }. Applying creates a new article revision. */
export const POST: APIRoute = (ctx) => handle(ctx, "links", async (actor, b) => {
  if (!actor.isAdmin) return fail("Only an administrator decides amendments.", 403);
  const id = ctx.params.id!;
  if (b.action === "approve") { await approveAmendment(id, actor.ref); return ok({ id, status: "approved" }); }
  if (b.action === "apply") { const r = await applyAmendment(id, actor.ref); return ok({ id, status: "applied", ...r }); }
  if (b.action === "reject") { await rejectAmendment(id, actor.ref, b.note ? String(b.note) : undefined); return ok({ id, status: "rejected" }); }
  return fail("Unknown action");
});
