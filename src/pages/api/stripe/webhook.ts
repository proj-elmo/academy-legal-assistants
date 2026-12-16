import type { APIRoute } from "astro";
import { getEnv } from "~/lib/server/env";
import { handleStripeEvent, verifyStripeSignature } from "~/lib/server/payments";

/**
 * Stripe webhook endpoint. The raw body is verified against STRIPE_WEBHOOK_SECRET before
 * anything is parsed. Events are idempotent (payment_events). A processing failure returns
 * 500 so Stripe retries; successful and ignored events return 200.
 */
export const POST: APIRoute = async ({ request }) => {
  const secret = getEnv().STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("Webhook not configured", { status: 503 });
  const len = Number(request.headers.get("content-length") ?? 0);
  if (len > 1_000_000) return new Response("Payload too large", { status: 413 });
  const payload = await request.text();
  if (payload.length > 1_000_000) return new Response("Payload too large", { status: 413 });
  if (!(await verifyStripeSignature(payload, request.headers.get("stripe-signature"), secret))) {
    return new Response("Invalid signature", { status: 400 });
  }
  let event: any;
  try { event = JSON.parse(payload); } catch { return new Response("Invalid JSON", { status: 400 }); }
  if (!event?.id || !event?.type || !event?.data?.object) return new Response("Invalid event", { status: 400 });
  try {
    const result = await handleStripeEvent(event);
    return new Response(JSON.stringify({ received: true, result }), { status: 200, headers: { "content-type": "application/json" } });
  } catch (e) {
    console.error("stripe webhook failed", event.type, e);
    return new Response("Processing failed", { status: 500 });
  }
};
