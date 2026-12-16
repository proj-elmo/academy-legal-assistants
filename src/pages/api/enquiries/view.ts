import type { APIRoute } from "astro";
import { getOwnEnquiry, markViewed } from "~/lib/server/enquiries";
import { inboxAction } from "./_shared";

/** Mark an enquiry as viewed. */
export const POST: APIRoute = (ctx) =>
  inboxAction(ctx, async (userId, id) => {
    if (!(await getOwnEnquiry(userId, id))) return { ok: false, message: "Enquiry not found." };
    await markViewed(userId, id);
    return { ok: true, message: "Marked as read." };
  });
