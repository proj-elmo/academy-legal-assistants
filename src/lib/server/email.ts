import { first, run } from "./db";
import { appUrl, getEnv } from "./env";
import { newId } from "./crypto";
import { escapeHtml, raiseAlert } from "./security";
import { getSettings } from "./settings";
import { londonDay } from "./time";

/**
 * Transactional email. Templates are original, brand-consistent and inline-styled for
 * broad client support. Delivery uses Resend's HTTP API when EMAIL_PROVIDER=resend;
 * otherwise messages are recorded in the outbox only (development and tests).
 * Every message is recorded in `email_outbox` for audit and troubleshooting.
 */

export type TemplateId =
  | "magic-link" | "welcome" | "enrolment" | "course-start" | "learning-reminder" | "course-complete"
  | "assessment-result" | "certification" | "membership" | "renewal-reminder" | "payment-failed"
  | "revalidation-invite" | "revalidation-complete" | "verification-expired" | "enquiry-received"
  | "enquiry-confirmation" | "enquiry-reply" | "subscription-cancelled" | "admin-alert" | "support-received";

const MARKETING: TemplateId[] = ["learning-reminder"];

interface Rendered { subject: string; html: string; text: string }

const C = { navy: "#14261F", ivory: "#F7F3EA", gold: "#9A7A2E", ink: "#1C2321", muted: "#5B6461", rule: "#E2DCCD" };

function layout(opts: { preheader: string; heading: string; paragraphs: string[]; cta?: { label: string; url: string }; footnote?: string; unsubscribeUrl?: string }): { html: string; text: string } {
  const p = opts.paragraphs.map((x) => `<p style="margin:0 0 16px;font:16px/1.6 Georgia,'Times New Roman',serif;color:${C.ink}">${x}</p>`).join("");
  const cta = opts.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="background:${C.navy};border-radius:2px"><a href="${opts.cta.url}" style="display:inline-block;padding:14px 26px;font:600 15px/1 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:#fff;text-decoration:none;letter-spacing:.02em">${escapeHtml(opts.cta.label)}</a></td></tr></table>
       <p style="margin:0 0 16px;font:13px/1.5 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:${C.muted}">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all;color:${C.navy}">${opts.cta.url}</span></p>`
    : "";
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(opts.heading)}</title></head>
<body style="margin:0;padding:0;background:${C.ivory}">
<span style="display:none;max-height:0;overflow:hidden">${escapeHtml(opts.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ivory}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border:1px solid ${C.rule}">
<tr><td style="background:${C.navy};padding:22px 32px;border-bottom:3px solid ${C.gold}">
<span style="font:600 13px/1 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;letter-spacing:.22em;color:#E9DDBC;text-transform:uppercase">Academy of Legal Assistants</span></td></tr>
<tr><td style="padding:36px 32px 12px">
<h1 style="margin:0 0 20px;font:400 28px/1.25 Georgia,'Times New Roman',serif;color:${C.navy}">${escapeHtml(opts.heading)}</h1>
${p}${cta}
${opts.footnote ? `<p style="margin:0 0 16px;font:13px/1.5 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:${C.muted}">${opts.footnote}</p>` : ""}
</td></tr>
<tr><td style="padding:20px 32px 28px;border-top:1px solid ${C.rule}">
<p style="margin:0;font:12px/1.6 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:${C.muted}">Academy of Legal Assistants · Professional education and certification for legal support professionals.<br>
<a href="${appUrl("/privacy")}" style="color:${C.muted}">Privacy</a> · <a href="${appUrl("/account")}" style="color:${C.muted}">Email preferences</a>${opts.unsubscribeUrl ? ` · <a href="${opts.unsubscribeUrl}" style="color:${C.muted}">Unsubscribe from reminders</a>` : ""}</p>
</td></tr></table></td></tr></table></body></html>`;
  const strip = (s: string) => s.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  const text = [opts.heading, "", ...opts.paragraphs.map(strip), opts.cta ? `${opts.cta.label}: ${opts.cta.url}` : "", opts.footnote ? strip(opts.footnote) : "", "", "Academy of Legal Assistants", appUrl("/")]
    .filter((x) => x !== undefined)
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n");
  return { html, text };
}

type Data = Record<string, string | number | undefined>;
const e = (v: unknown) => escapeHtml(String(v ?? ""));

function render(t: TemplateId, d: Data, unsubscribeUrl?: string): Rendered {
  const L = (subject: string, o: Parameters<typeof layout>[0]) => ({ subject, ...layout({ ...o, unsubscribeUrl }) });
  switch (t) {
    case "magic-link":
      return L("Your sign-in link for the Academy of Legal Assistants", {
        preheader: "Your secure sign-in link expires in 20 minutes.",
        heading: d.purpose === "register" ? "Confirm your email address" : "Sign in to the Academy",
        paragraphs: [
          `Hello ${e(d.name || "there")},`,
          d.purpose === "register"
            ? "Thank you for registering with the Academy of Legal Assistants. Confirm your email address to create your account and your free professional directory profile."
            : "Use the secure link below to sign in. No password is needed.",
          "This link works once and expires in 20 minutes.",
        ],
        cta: { label: d.purpose === "register" ? "Confirm and create account" : "Sign in securely", url: String(d.url) },
        footnote: "If you did not request this email you can ignore it — no account changes have been made.",
      });
    case "welcome":
      return L("Welcome to the Academy of Legal Assistants", {
        preheader: "Your account and free directory profile are ready.",
        heading: `Welcome, ${e(d.name)}`,
        paragraphs: [
          "Your account is ready. Your free professional directory profile has been created — you control whether it is publicly listed from your profile settings.",
          "Try today's daily challenge, explore the two free sample lessons, and when you are ready, enrol in the ALA Certified Legal Assistant programme.",
        ],
        cta: { label: "Go to your dashboard", url: appUrl("/dashboard") },
      });
    case "enrolment":
      return L("Enrolment confirmed — ALA Certified Legal Assistant", {
        preheader: "Your full programme is now unlocked.",
        heading: "Your enrolment is confirmed",
        paragraphs: [
          `Thank you, ${e(d.name)}. Your payment of ${e(d.amount)} has been received and the full ALA Certified Legal Assistant programme is now unlocked.`,
          "The programme comprises twenty modules, interactive lessons, virtual law firm simulations, graded module assessments and a final certification examination. Your progress saves automatically, so you can learn at your own pace.",
          "A receipt is available from your payment provider. Keep this email for your records.",
        ],
        cta: { label: "Start Module 1", url: appUrl("/learn") },
      });
    case "course-start":
      return L("Your first week: how to get the most from the programme", {
        preheader: "Three habits that help learners finish.",
        heading: "Getting started well",
        paragraphs: [
          `${e(d.name)}, you have started your first lesson — well done.`,
          "Three habits help: set a realistic weekly goal on your dashboard, complete the daily challenge to keep your streak, and use the revision session when the competency map highlights a weaker area.",
        ],
        cta: { label: "Continue learning", url: appUrl("/learn") },
      });
    case "learning-reminder":
      return L("Pick up where you left off", {
        preheader: "Your next activity is ready.",
        heading: "Your next activity is waiting",
        paragraphs: [`${e(d.name)}, it has been a few days since your last session.`, `Next up: <strong>${e(d.next)}</strong>. A focused 20-minute session is enough to make progress.`],
        cta: { label: "Resume learning", url: appUrl("/dashboard") },
      });
    case "course-complete":
      return L("All lessons complete — you are ready for the final stage", {
        preheader: "The final certification examination is the last step.",
        heading: "Every lesson complete",
        paragraphs: [`Congratulations, ${e(d.name)}. You have completed every lesson in the programme.`, "Make sure each module assessment and the required certification simulations are passed, then sit the final certification examination when you are ready."],
        cta: { label: "View certification requirements", url: appUrl("/exam") },
      });
    case "assessment-result":
      return L(`${d.title}: ${d.passed === "yes" ? "passed" : "result available"}`, {
        preheader: `You scored ${d.score}%.`,
        heading: d.passed === "yes" ? `You passed ${e(d.title)}` : `Your ${e(d.title)} result`,
        paragraphs: [
          `You scored <strong>${e(d.score)}%</strong> (pass mark ${e(d.pass)}%).`,
          d.passed === "yes" ? "Your detailed competency report is available in your dashboard." : `Your competency report highlights where to focus. ${d.retake ? e(d.retake) : ""}`,
        ],
        cta: { label: "View your report", url: String(d.url) },
      });
    case "certification":
      return L("Congratulations — you are an ALA Certified Legal Assistant", {
        preheader: `Credential ${d.credential}`,
        heading: "You are now an ALA Certified Legal Assistant",
        paragraphs: [
          `${e(d.name)}, you have successfully completed every mandatory assessment and the final certification examination.`,
          `Your credential identifier is <strong>${e(d.credential)}</strong>. Your certificate, digital badge and public verification page are ready, and your directory profile has been upgraded.`,
          "Certification confirms successful completion of the Academy's programme and assessment. It is not a regulated legal qualification.",
        ],
        cta: { label: "View your certificate", url: appUrl("/certificate/mine") },
      });
    case "membership":
      return L("ALA Active Verification confirmed", {
        preheader: "Your active verification membership is confirmed.",
        heading: "Your Active Verification membership is confirmed",
        paragraphs: [
          `Thank you, ${e(d.name)}. Your ${e(d.plan)} ALA Active Verification membership is active.`,
          d.needsRevalidation === "yes"
            ? "Complete your annual revalidation to display the active verification badge on your profile."
            : `Your verification is current until <strong>${e(d.validUntil)}</strong>. Your profile now shows the active verification badge.`,
        ],
        cta: { label: "View membership", url: appUrl("/membership/manage") },
      });
    case "renewal-reminder":
      return L(`Your ALA verification renews on ${d.date}`, {
        preheader: "Annual revalidation is now open.",
        heading: "Annual revalidation is open",
        paragraphs: [`${e(d.name)}, your active verification is current until <strong>${e(d.date)}</strong>.`, "To keep your badge, confirm your profile, reaffirm the professional code of conduct and complete the short knowledge reassessment."],
        cta: { label: "Start revalidation", url: appUrl("/revalidation") },
      });
    case "payment-failed":
      return L("Action needed: your membership payment failed", {
        preheader: "Please update your payment method.",
        heading: "We could not take your membership payment",
        paragraphs: [`${e(d.name)}, your latest ALA Active Verification payment did not go through.`, "Update your payment details to keep your active verification badge. Your certification itself is not affected."],
        cta: { label: "Update payment details", url: appUrl("/membership/manage") },
      });
    case "revalidation-invite":
      return L("Your annual professional revalidation", {
        preheader: "Keep your active verification current.",
        heading: "Time for your annual revalidation",
        paragraphs: [`${e(d.name)}, your annual revalidation window is open. Your verification is current until ${e(d.date)}.`],
        cta: { label: "Begin revalidation", url: appUrl("/revalidation") },
      });
    case "revalidation-complete":
      return L("Revalidation complete — verification renewed", {
        preheader: `Verified until ${d.date}`,
        heading: "Your verification has been renewed",
        paragraphs: [`Well done, ${e(d.name)}. You have completed your annual revalidation.`, `Your active verification is now current until <strong>${e(d.date)}</strong>.`],
        cta: { label: "View verification history", url: appUrl("/membership/manage") },
      });
    case "verification-expired":
      return L("Your active verification badge has expired", {
        preheader: "Your certification remains valid.",
        heading: "Your active verification has lapsed",
        paragraphs: [`${e(d.name)}, your active verification badge is no longer displayed. ${e(d.reason)}`, "Your ALA certification itself remains valid and continues to appear on your profile."],
        cta: { label: "Restore active verification", url: appUrl("/membership/manage") },
      });
    case "enquiry-received":
      return L("New professional enquiry via the Academy directory", {
        preheader: `${d.from} would like to contact you.`,
        heading: "You have a new enquiry",
        paragraphs: [
          `<strong>${e(d.from)}</strong>${d.org ? ` of ${e(d.org)}` : ""} has contacted you through your Academy directory profile.`,
          `<em>Requirement:</em> ${e(d.requirement)}`,
          "Your contact details have not been shared. Read the full message and choose whether to reply from your enquiries inbox.",
        ],
        cta: { label: "Read and respond", url: appUrl("/inbox") },
      });
    case "enquiry-confirmation":
      return L("Your enquiry has been sent", {
        preheader: `Your message to ${d.to} has been delivered.`,
        heading: "Thank you — your enquiry has been delivered",
        paragraphs: [`Your enquiry has been passed to <strong>${e(d.to)}</strong> through the Academy of Legal Assistants directory.`, "If they choose to respond, you will receive their reply by email. The Academy does not take part in or guarantee any engagement between you."],
      });
    case "enquiry-reply":
      return L(`${d.from} has replied to your enquiry`, {
        preheader: "A reply from the Academy directory.",
        heading: `A reply from ${e(d.from)}`,
        paragraphs: [`<strong>${e(d.from)}</strong> has replied to your enquiry:`, `<span style="white-space:pre-wrap">${e(d.message)}</span>`, d.contact ? `They have shared these contact details: <strong>${e(d.contact)}</strong>` : "Reply to this email address is not monitored; if they have not shared contact details you can send a further enquiry through their profile."],
        footnote: "Information on professional profiles other than Academy certification is self-reported. Carry out your own checks before engaging anyone.",
      });
    case "subscription-cancelled":
      return L("Your ALA Active Verification membership has been cancelled", {
        preheader: "Your certification is unaffected.",
        heading: "Membership cancelled",
        paragraphs: [`${e(d.name)}, your Active Verification membership has been cancelled${d.until ? ` and will end on ${e(d.until)}` : ""}.`, "Your ALA certification remains valid permanently. You can rejoin at any time."],
        cta: { label: "Manage membership", url: appUrl("/membership/manage") },
      });
    case "admin-alert":
      return L(`[ALA alert] ${d.title}`, { preheader: String(d.title), heading: String(d.title), paragraphs: [e(d.message)], cta: { label: "Open admin", url: appUrl("/admin") } });
    case "support-received":
      return L("We have received your message", {
        preheader: "Reference " + d.ref,
        heading: "Thank you for contacting the Academy",
        paragraphs: [`We have received your ${e(d.category)} request (reference <strong>${e(d.ref)}</strong>).`, d.category === "data-request" ? "Statutory data protection requests are answered within one month as required by UK GDPR." : "We aim to reply within three working days."],
      });
  }
}

export async function sendEmail(t: TemplateId, to: string, data: Data, userId?: string | null): Promise<{ status: string }> {
  const envv = getEnv();
  const settings = await getSettings();
  let unsubscribeUrl: string | undefined;
  if (MARKETING.includes(t) && userId) {
    const u = await first<{ reminders_opt_in: number; unsubscribe_token: string | null }>("SELECT reminders_opt_in, unsubscribe_token FROM users WHERE id = ?", userId);
    if (!u?.reminders_opt_in) return { status: "suppressed" };
    if (u.unsubscribe_token) unsubscribeUrl = appUrl(`/unsubscribe?t=${u.unsubscribe_token}`);
  }
  const r = render(t, data, unsubscribeUrl);
  const ov = settings.emailOverrides[t];
  if (ov?.subject) r.subject = ov.subject;
  if (ov?.intro) {
    r.html = r.html.replace(/(<h1[^>]*>.*?<\/h1>)/, `$1<p style="margin:0 0 16px;font:16px/1.6 Georgia,serif;color:${C.ink}">${escapeHtml(ov.intro)}</p>`);
    r.text = ov.intro + "\n\n" + r.text;
  }

  // Spending protection: hard daily cap on outbound email.
  const day = londonDay();
  const counter = await first<{ value: number }>(
    "INSERT INTO usage_counters (day, metric, value) VALUES (?, 'emails', 1) ON CONFLICT(day, metric) DO UPDATE SET value = value + 1 RETURNING value",
    day,
  );
  let status = "logged";
  let providerId: string | null = null;
  let error: string | null = null;
  if ((counter?.value ?? 0) > settings.limits.emailsPerDay && t !== "magic-link") {
    status = "suppressed";
    error = "daily email cap reached";
    await raiseAlert("email-cap", "critical", `Daily email cap of ${settings.limits.emailsPerDay} reached; non-essential email suppressed.`);
  } else if (envv.EMAIL_PROVIDER === "resend" && envv.RESEND_API_KEY) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${envv.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: envv.EMAIL_FROM, to: [to], subject: r.subject, html: r.html, text: r.text,
          // RFC 8058 one-click unsubscribe for marketing/reminder mail.
          ...(unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
        }),
      });
      const j = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (res.ok) {
        status = "sent";
        providerId = j.id ?? null;
      } else {
        status = "failed";
        error = j.message ?? `HTTP ${res.status}`;
      }
    } catch (ex) {
      status = "failed";
      error = String(ex);
    }
    if (status === "failed") await raiseAlert("email-failure", "warning", `Email delivery failed (${t}).`, { error });
  }
  await run(
    "INSERT INTO email_outbox (id, user_id, to_email, template, subject, html, text, status, provider, provider_id, error, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    newId("em_"), userId ?? null, to, t, r.subject, r.html, r.text, status, envv.EMAIL_PROVIDER || "log", providerId, error, Date.now(),
  );
  return { status };
}

export function previewEmail(t: TemplateId, data: Data): Rendered {
  return render(t, data);
}

export const TEMPLATE_IDS: TemplateId[] = [
  "magic-link", "welcome", "enrolment", "course-start", "learning-reminder", "course-complete", "assessment-result", "certification",
  "membership", "renewal-reminder", "payment-failed", "revalidation-invite", "revalidation-complete", "verification-expired",
  "enquiry-received", "enquiry-confirmation", "enquiry-reply", "subscription-cancelled", "admin-alert", "support-received",
];
