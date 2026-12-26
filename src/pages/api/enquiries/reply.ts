import type { APIRoute } from "astro";
import { replyToEnquiry } from "~/lib/server/enquiries";
import { inboxAction } from "./_shared";
import { ipHash } from "~/lib/server/security";

/** Reply through the platform: the enquirer receives the message by email from the Academy. */
export const POST: APIRoute = (ctx) =>
  inboxAction(ctx, async (userId, id, b) => {
    const r = await replyToEnquiry(userId, id, String(b.message ?? ""), b.share === "on" ? String(b.contact ?? "") : "", await ipHash(ctx.request));
    return r.ok ? { ok: true, message: "Your reply has been sent." } : { ok: false, message: r.error };
  });
