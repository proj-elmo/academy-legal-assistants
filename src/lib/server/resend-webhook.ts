/**
 * Resend webhooks (Svix-signed) for ALA Briefing editions, the only mail sent through Resend.
 * A bounce marks the subscriber `bounced`; a spam complaint unsubscribes them. Neither is ever
 * reversed automatically: only the person can subscribe again, through the sign-up form.
 */
import { run } from "./db";
import { audit } from "./security";

const TOLERANCE_S = 5 * 60;

function b64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(b: ArrayBuffer): string {
  let bin = "";
  for (const x of new Uint8Array(b)) bin += String.fromCharCode(x);
  return btoa(bin);
}

/** Verify a Svix signature: HMAC-SHA256 over `${id}.${timestamp}.${body}` with the whsec_ secret. */
export async function verifySvix(body: string, headers: { id: string | null; timestamp: string | null; signature: string | null }, secret: string, nowS = Math.floor(Date.now() / 1000)): Promise<boolean> {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(nowS - Number(timestamp)) > TOLERANCE_S) return false;
  let keyBytes: Uint8Array;
  try { keyBytes = b64ToBytes(secret.replace(/^whsec_/, "")); } catch { return false; }
  const key = await crypto.subtle.importKey("raw", keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = bytesToB64(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${body}`)));
  const given = signature.split(" ").map((p) => p.split(",")).filter(([v]) => v === "v1").map(([, sig]) => sig ?? "");
  return given.some((sig) => sig.length === expected.length && timingSafe(sig, expected));
}
function timingSafe(a: string, b: string): boolean {
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function handleResendEvent(event: { type?: string; data?: { to?: unknown; email_id?: string } }): Promise<string> {
  const to = (Array.isArray(event.data?.to) ? event.data!.to : [event.data?.to]).map((x) => String(x ?? "").trim().toLowerCase()).filter(Boolean);
  if (!to.length) return "ignored";
  const t = Date.now();
  if (event.type === "email.bounced") {
    for (const e of to) {
      const r = await run("UPDATE newsletter_subscribers SET status = 'bounced', unsubscribe_reason = 'bounce', unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE email = ? AND status IN ('active', 'pending')", t, e);
      if (r.meta.changes) await audit(null, "newsletter.bounced", e, { email_id: event.data?.email_id ?? null });
    }
    return "bounced";
  }
  if (event.type === "email.complained") {
    for (const e of to) {
      const r = await run("UPDATE newsletter_subscribers SET status = 'unsubscribed', unsubscribe_reason = 'complaint', unsubscribed_at = ? WHERE email = ? AND status IN ('active', 'pending', 'bounced')", t, e);
      if (r.meta.changes) await audit(null, "newsletter.complained", e, { email_id: event.data?.email_id ?? null });
    }
    return "complained";
  }
  return "ignored";
}
