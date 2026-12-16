import type { APIRoute } from "astro";
import { replyToEnquiry } from "~/lib/server/enquiries";
import { inboxAction } from "./_shared";

/** Reply through the platform: the enquirer receives the message by email from the Academy. */
export const POST: APIRoute = (ctx) =>
  inboxAction(ctx, async (userId, id, b) => {
    const r = await replyToEnquiry(userId, id, String(b.message ?? ""), b.share === "on" ? String(b.contact ?? "") : "");
    return r.ok ? { ok: true, message: "Your reply has been sent." } : { ok: false, message: r.error };
  });
