import type { APIRoute } from "astro";
import { getEnv } from "~/lib/server/env";
import { handleResendEvent, verifySvix } from "~/lib/server/resend-webhook";

/**
 * Resend webhook endpoint (email.bounced, email.complained). The raw body is verified against
 * RESEND_WEBHOOK_SECRET before anything is parsed. Failures return 500 so Resend retries.
 */
export const POST: APIRoute = async ({ request }) => {
  const secret = getEnv().RESEND_WEBHOOK_SECRET;
  if (!secret) return new Response("Webhook not configured", { status: 503 });
  if (Number(request.headers.get("content-length") ?? 0) > 256_000) return new Response("Payload too large", { status: 413 });
  const payload = await request.text();
  if (payload.length > 256_000) return new Response("Payload too large", { status: 413 });
  const ok = await verifySvix(payload, { id: request.headers.get("svix-id"), timestamp: request.headers.get("svix-timestamp"), signature: request.headers.get("svix-signature") }, secret);
  if (!ok) return new Response("Invalid signature", { status: 400 });
  let event: any;
  try { event = JSON.parse(payload); } catch { return new Response("Invalid JSON", { status: 400 }); }
  try {
    const result = await handleResendEvent(event);
    return new Response(JSON.stringify({ received: true, result }), { status: 200, headers: { "content-type": "application/json" } });
  } catch (e) {
    console.error("resend webhook failed", event?.type, e);
    return new Response("Processing failed", { status: 500 });
  }
};
