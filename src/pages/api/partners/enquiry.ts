import type { APIRoute } from "astro";
import { AUDIENCE_SIZES, COVERAGE, PARTNERSHIP_MODELS } from "~/components/partnerships/options";
import { track } from "~/lib/server/analytics";
import { newId } from "~/lib/server/crypto";
import { run } from "~/lib/server/db";
import { sendEmail } from "~/lib/server/email";
import { adminEmails, appUrl } from "~/lib/server/env";
import { ORG_TYPES } from "~/lib/server/partners";
import { audit, clean, isValidEmail, limitByIp, verifyTurnstile } from "~/lib/server/security";
import { bad, flash, json, readBody, sameOrigin } from "~/lib/web/http";

type Field = "org" | "website" | "name" | "title" | "email" | "type" | "size" | "coverage" | "models" | "message";

/**
 * Partnership enquiry from /partnerships. No account needed. Stored in `partner_enquiries` for the
 * partnerships team, acknowledged to the contact and notified to each admin. Works as JSON (the
 * page's script) or as a plain form post (redirect + flash) when JavaScript is unavailable.
 */
export const POST: APIRoute = async (ctx) => {
  const wantsJson = (ctx.request.headers.get("accept") ?? "").includes("application/json");
  const fail = (msg: string, status = 400, errors: Partial<Record<Field, string>> = {}) => {
    if (wantsJson) return json({ ok: false, error: msg, errors }, status);
    flash(ctx, msg, "bad");
    return ctx.redirect("/partnerships#enquire", 303);
  };
  if (!sameOrigin(ctx.request)) return bad("Cross-origin request refused", 403);

  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return fail("Your enquiry could not be read. Please try again."); }

  // Honeypot: pretend success so bots learn nothing.
  if (b.fax) return wantsJson ? json({ ok: true }) : ctx.redirect("/partnerships?sent=1#enquire", 303);

  const org = clean(b.org, 160);
  let website = clean(b.website, 300);
  const name = clean(b.name, 120);
  const title = clean(b.title, 120);
  const email = clean(b.email, 254).toLowerCase();
  const type = ORG_TYPES.find((t) => t.id === b.type);
  const size = AUDIENCE_SIZES.find((s) => s.id === b.size);
  const coverage = COVERAGE.find((c) => c.id === b.coverage);
  const picked = new Set(([] as unknown[]).concat(b.models ?? []).map((x) => String(x)));
  const models = PARTNERSHIP_MODELS.filter((m) => picked.has(m.id));
  const message = clean(b.message, 4000);

  const errors: Partial<Record<Field, string>> = {};
  if (org.length < 2) errors.org = "Enter your organisation's name.";
  if (website) {
    if (!/^https?:\/\//i.test(website)) website = `https://${website}`;
    try {
      const u = new URL(website);
      if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) throw new Error();
      website = u.toString();
    } catch { errors.website = "Enter a valid website address, for example example.org."; }
  }
  if (name.length < 2) errors.name = "Enter your name.";
  if (!isValidEmail(email)) errors.email = "Enter a valid email address so we can reply.";
  if (!type) errors.type = "Choose the type of organisation.";
  if (!size) errors.size = "Choose an approximate audience size.";
  if (!coverage) errors.coverage = "Choose your geographic coverage.";
  if (!models.length) errors.models = "Choose at least one partnership model, or “Not sure yet”.";
  const firstError = Object.values(errors)[0];
  if (firstError) return fail(firstError, 400, errors);

  if (!(await limitByIp(ctx.request, "partner-enquiry", 5, 3600))) return fail("You have sent several enquiries recently. Please wait an hour and try again.", 429);
  if (!(await verifyTurnstile(b["cf-turnstile-response"], ctx.request))) return fail("We could not verify that you are human. Please try again.");

  const id = newId("pe_");
  const now = Date.now();
  await run(
    `INSERT INTO partner_enquiries (id, org_name, website, contact_name, job_title, email, org_type, audience_size, coverage, models, message, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
    id, org, website || null, name, title || null, email, type!.id, size!.id, coverage!.id, models.map((m) => m.id).join(","), message || null, now, now,
  );

  await sendEmail("partner-enquiry-ack", email, { name, org }, ctx.locals.user?.id ?? null);
  const adminData = {
    org, type: type!.label, size: size!.label, coverage: coverage!.label, models: models.map((m) => m.label).join(", "),
    contact: `${name} <${email}>`, title: title || "job title not given", url: appUrl("/admin/partners/enquiries"),
  };
  for (const to of adminEmails()) await sendEmail("partner-enquiry-admin", to, adminData);

  await audit(ctx.locals.user?.id ?? null, "partner.enquiry", id, { org, type: type!.id, size: size!.id }, ctx.request);
  await track("partner_enquiry", { path: "/partnerships", userId: ctx.locals.user?.id ?? null, visitor: ctx.locals.visitor, props: { type: type!.id, size: size!.id, models: models.map((m) => m.id) } });

  if (wantsJson) return json({ ok: true, id });
  return ctx.redirect("/partnerships?sent=1#enquire", 303);
};
