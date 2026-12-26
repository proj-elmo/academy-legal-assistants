import type { APIRoute } from "astro";
import { run } from "~/lib/server/db";
import { newId } from "~/lib/server/crypto";
import { clean, isValidEmail, limitByIp, raiseAlert, verifyTurnstile } from "~/lib/server/security";
import { sendEmail } from "~/lib/server/email";
import { adminEmails, appUrl } from "~/lib/server/env";
import { bad, flash, json, readBody, sameOrigin } from "~/lib/web/http";

const CONTACT_CATEGORIES = ["general", "billing", "data-request", "complaint", "security", "accessibility", "press"] as const;
type Category = (typeof CONTACT_CATEGORIES)[number];
const ALERT: Partial<Record<Category, "warning" | "critical">> = { complaint: "warning", "data-request": "warning", security: "critical" };

/**
 * Public contact form. Stores the request in `support_requests` for the operations team;
 * nothing is sent to third parties. Works as a plain form post (redirect + flash) or JSON.
 */
export const POST: APIRoute = async (ctx) => {
  const wantsJson = (ctx.request.headers.get("accept") ?? "").includes("application/json");
  const fail = (msg: string, status = 400) => {
    if (wantsJson) return bad(msg, status);
    flash(ctx, msg, "bad");
    return ctx.redirect("/contact#form", 303);
  };
  if (!sameOrigin(ctx.request)) return bad("Cross-origin request refused", 403);

  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return fail("Your message could not be read. Please try again."); }

  // Honeypot: pretend success so bots learn nothing.
  if (b.website) return wantsJson ? json({ ok: true }) : ctx.redirect("/contact?sent=1", 303);

  const name = clean(b.name, 120);
  const email = clean(b.email, 254).toLowerCase();
  const category = (CONTACT_CATEGORIES as readonly string[]).includes(b.category) ? (b.category as Category) : "general";
  const message = clean(b.message, 5000);

  if (name.length < 2) return fail("Please enter your name.");
  if (!isValidEmail(email)) return fail("Please enter a valid email address so we can reply.");
  if (message.length < 10) return fail("Please tell us a little more in your message.");
  if (!(await limitByIp(ctx.request, "contact", 5, 3600))) return fail("You have sent several messages recently. Please wait an hour and try again, or email us.", 429);
  if (!(await verifyTurnstile(b["cf-turnstile-response"], ctx.request))) return fail("We could not verify that you are human. Please try again.");

  const id = newId("sr_");
  await run(
    "INSERT INTO support_requests (id, user_id, email, name, category, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)",
    id, ctx.locals.user?.id ?? null, email, name, category, message, Date.now(),
  );
  const sev = ALERT[category];
  if (sev) {
    const label = category === "data-request" ? "Data protection request" : category === "security" ? "Security report" : "Complaint";
    // Message includes the id so each request raises its own alert (alerts are de-duplicated by message).
    await raiseAlert(`support.${category}`, sev, `${label} received (${id})`, { id, category });
  }

  // Acknowledge the sender and tell the team. A failed email must not lose the stored request.
  const label = { general: "general", billing: "billing", "data-request": "data protection", complaint: "complaint", security: "security", accessibility: "accessibility", press: "press" }[category];
  try {
    await sendEmail("support-received", email, { ref: id, category: label }, ctx.locals.user?.id ?? null);
    for (const to of adminEmails()) await sendEmail("support-admin", to, { ref: id, category: label, name, email, excerpt: message.slice(0, 600), url: appUrl("/admin/support") });
  } catch (e) {
    console.error("contact email failed", id, e instanceof Error ? e.message : e);
  }

  if (wantsJson) return json({ ok: true, id });
  return ctx.redirect("/contact?sent=1", 303);
};
