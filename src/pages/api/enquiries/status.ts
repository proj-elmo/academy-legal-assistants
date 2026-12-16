import type { APIRoute } from "astro";
import { setEnquiryStatus } from "~/lib/server/enquiries";
import { inboxAction } from "./_shared";

const MESSAGES = { declined: "Enquiry declined. The sender is not notified.", spam: "Marked as spam.", closed: "Enquiry closed.", viewed: "Enquiry restored." } as const;

/** Decline, close, mark as spam, or restore ("viewed") an enquiry. */
export const POST: APIRoute = (ctx) =>
  inboxAction(ctx, async (userId, id, b) => {
    const status = String(b.status ?? "") as keyof typeof MESSAGES;
    if (!(status in MESSAGES)) return { ok: false, message: "Unknown action." };
    const ok = await setEnquiryStatus(userId, id, status);
    return ok ? { ok: true, message: MESSAGES[status] } : { ok: false, message: "Enquiry not found." };
  });
