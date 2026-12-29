import { first, run } from "./db";
import { appUrl, getEnv, sendsRealEmail, type AppEnv } from "./env";
import { newId } from "./crypto";
import { escapeHtml, raiseAlert } from "./security";
import { getSettings } from "./settings";
import { londonDay } from "./time";

/**
 * Transactional email. Templates are original, brand-consistent and inline-styled for
 * broad client support. In production, marketing (ALA Briefing editions and automated flows) goes
 * through Resend and everything else through Cloudflare Email Service (see emailRoute). EMAIL_PROVIDER=resend sends everything through
 * Resend; EMAIL_PROVIDER=log only records messages in the outbox (development and tests).
 * Every message is recorded in `email_outbox` for audit and troubleshooting.
 */

export type TemplateId =
  | "magic-link" | "welcome" | "enrolment" | "course-start" | "learning-reminder" | "course-complete"
  | "assessment-result" | "certification" | "membership" | "renewal-reminder" | "payment-failed"
  | "cpd-reminder" | "cpd-renewed" | "cpd-lapsed" | "cpd-reinstated" | "verification-expired" | "enquiry-received"
  | "enquiry-confirmation" | "enquiry-reply" | "subscription-cancelled" | "admin-alert" | "support-received"
  // Commerce and conversion funnel
  | "instalment-receipt" | "instalment-failed" | "included-ending"
  | "followup-recap" | "followup-certification" | "followup-complete" | "checkout-recovery"
  // Campaign landing pages: one reminder each to start, and to finish, the free lesson
  | "campaign-lesson-invite" | "campaign-lesson-resume"
  // Affiliate programme and institutional partnerships (transactional account messages unless noted)
  | "affiliate-verify" | "affiliate-pending" | "affiliate-approved" | "partner-activated" | "partner-suspended" | "partner-invite"
  | "affiliate-first-referral" | "affiliate-first-enrolment" | "commission-approved" | "partner-monthly-summary" | "payout-statement"
  | "payout-paid" | "partner-resources" | "partner-terms-changed" | "partner-enquiry-ack" | "partner-enquiry-admin" | "support-admin"
  // Group enrolments: a learner invited to a seat in an organisation's licence pool
  | "group-invite"
  // ALA Briefing: double opt-in confirmation (transactional: it is the reply to a sign-up request)
  | "newsletter-confirm"
  // ALA Briefing editions (sent only to confirmed subscribers, always with one-click unsubscribe)
  | "newsletter-campaign"
  // Automated marketing flows (content/email/flows): consented registrants only, sent through Resend
  | "flow-registered"
  // Sent once when a payment is refunded, in full or in part (from the admin panel or from Stripe).
  | "payment-refunded";

const MARKETING: TemplateId[] = ["learning-reminder"];
/** Promotional follow-ups: sent only with marketing consent (users.marketing_opt_in = 1), always with an unsubscribe link. */
const CONSENTED: TemplateId[] = ["flow-registered", "followup-recap", "followup-certification", "followup-complete", "checkout-recovery", "campaign-lesson-invite", "campaign-lesson-resume"];

interface Rendered { subject: string; html: string; text: string }

const C = { navy: "#14261F", ivory: "#F7F3EA", gold: "#9A7A2E", ink: "#1C2321", muted: "#5B6461", rule: "#E2DCCD" };

function layout(opts: { preheader: string; heading: string; paragraphs: string[]; cta?: { label: string; url: string }; footnote?: string; unsubscribeUrl?: string }): { html: string; text: string } {
  // Blocks that are already complete elements (newsletter subheadings, lists, buttons) are kept as they are.
  const p = opts.paragraphs.map((x) => /^<(h2|ul|table) /.test(x) ? x : `<p style="margin:0 0 16px;font:16px/1.6 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;word-spacing:.06em;color:${C.ink}">${x}</p>`).join("");
  const cta = opts.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="background:${C.navy};border-radius:2px"><a href="${opts.cta.url}" style="display:inline-block;padding:14px 26px;font:600 15px/1 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:#fff;text-decoration:none;letter-spacing:.02em">${escapeHtml(opts.cta.label)}</a></td></tr></table>
       <p style="margin:0 0 16px;font:13px/1.5 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;word-spacing:.06em;color:${C.muted}">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all;color:${C.navy}">${opts.cta.url}</span></p>`
    : "";
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(opts.heading)}</title></head>
<body style="margin:0;padding:0;background:${C.ivory}">
<span style="display:none;max-height:0;overflow:hidden">${escapeHtml(opts.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ivory}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border:1px solid ${C.rule}">
<tr><td style="background:${C.navy};padding:22px 32px;border-bottom:3px solid ${C.gold}">
<span style="font:600 13px/1 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;letter-spacing:.22em;color:#E9DDBC;text-transform:uppercase">Academy of Legal Assistants</span></td></tr>
<tr><td style="padding:36px 32px 12px">
<h1 style="margin:0 0 20px;font:400 28px/1.25 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:${C.navy}">${escapeHtml(opts.heading)}</h1>
${p}${cta}
${opts.footnote ? `<p style="margin:0 0 16px;font:13px/1.5 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;word-spacing:.06em;color:${C.muted}">${opts.footnote}</p>` : ""}
</td></tr>
<tr><td style="padding:20px 32px 28px;border-top:1px solid ${C.rule}">
<p style="margin:0;font:12px/1.6 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:${C.muted}">Academy of Legal Assistants · Professional education and certification for legal support professionals.<br>
<a href="${appUrl("/privacy")}" style="color:${C.muted}">Privacy</a> · <a href="${appUrl("/account")}" style="color:${C.muted}">Email preferences</a>${opts.unsubscribeUrl ? ` · <a href="${opts.unsubscribeUrl}" style="color:${C.muted}">Unsubscribe from reminders</a>` : ""}</p>
</td></tr></table></td></tr></table></body></html>`;
  const strip = (s: string) => s.replace(/<li[^>]*>/g, "\n- ").replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g, (_m, u: string, l: string) => (l === u ? u : `${l} (${u})`)).replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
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
      return L(d.purpose === "register" ? "Verify your email address" : "Your sign-in link for the Academy of Legal Assistants", {
        preheader: "This link works once and expires in 20 minutes.",
        heading: d.purpose === "register" ? "Verify your email address" : "Sign in to the Academy",
        paragraphs: [
          `Hello ${e(d.name || "there")},`,
          d.purpose === "register"
            ? d.listed === "yes"
              ? "You have registered with the Academy of Legal Assistants. Verify your email address to create your free account and list your basic profile in the professional directory."
              : "You have registered with the Academy of Legal Assistants. Verify your email address to create your free account."
            : "Use the link below to sign in to your Academy account. You do not need a password.",
          "The link works once and expires in 20 minutes.",
        ],
        cta: { label: d.purpose === "register" ? "Verify your email address" : "Sign in", url: String(d.url) },
        footnote: "If you did not request this email, you can ignore it. No changes have been made to any account.",
      });
    case "welcome":
      return L("Your Academy account has been created", {
        preheader: d.listed === "yes" ? "Your free account has been created and your basic profile is listed in the directory." : "Your free account has been created.",
        heading: `Welcome, ${e(d.name)}`,
        paragraphs: [
          d.listed === "yes"
            ? "Your free account has been created and your basic profile (your name and experience) is listed in the professional directory. You can hide it at any time in your profile settings."
            : "Your free account has been created. Your profile is not listed in the professional directory. If you want to appear there later, you can list it in your profile settings.",
          "With a free account you can study the two sample lessons and see how the programme is taught and assessed. Enrolment gives access to every module, the certification simulations and the final examination that lead to ALA certification.",
        ],
        cta: { label: "Go to your dashboard", url: appUrl("/dashboard") },
      });
    case "enrolment":
      return L("Your enrolment is confirmed", {
        preheader: "The full ALA certification programme is now available in your account.",
        heading: "Your enrolment is confirmed",
        paragraphs: [
          `Thank you, ${e(d.name)}. We have received your payment of ${e(d.amount)}, and the full ALA certification programme is now available in your account.`,
          ...(d.product ? [`You have enrolled in <strong>${e(d.product)}</strong>${d.total && d.total !== d.amount ? ` (total ${e(d.total)})` : ""}.`] : []),
          ...(d.schedule ? [`Your interest-free instalments: ${e(d.schedule)}. They are collected automatically from the card you used and stop after the final instalment. If a payment fails you can continue studying, but the final examination and your certificate are held until your payments are up to date.`] : []),
          ...(d.includedMonths ? [`Your ${e(d.includedMonths)} months of membership and Academy CPD access begin on the day you are certified, not today.`] : []),
          "To be awarded ALA certification you must pass each graded module assessment, the required certification simulations and the final examination. Your progress is saved as you go.",
          "To sign in on any device, enter this email address on the sign-in page and we send you a link. There is no password.",
          "Your payment provider issues the receipt. Keep this email for your records.",
        ],
        cta: { label: "Start Module 1", url: appUrl("/learn") },
      });
    case "course-start":
      return L("You have started the ALA certification programme", {
        preheader: "Your progress is saved and shown on your dashboard.",
        heading: "You have started the programme",
        paragraphs: [
          `${e(d.name)}, you have completed your first lesson. Your progress is saved after each activity and shown on your dashboard.`,
          "You can set a weekly study target on your dashboard. The competency map on your dashboard highlights the areas to revise, and the revision session covers those areas.",
        ],
        cta: { label: "Continue studying", url: appUrl("/learn") },
      });
    case "learning-reminder":
      return L("Your next activity in the programme", {
        preheader: `Next: ${d.next}`,
        heading: "Your next activity",
        paragraphs: [`${e(d.name)}, you have not studied for a few days. Your progress is saved.`, `Your next activity is <strong>${e(d.next)}</strong>.`],
        cta: { label: "Continue studying", url: appUrl("/dashboard") },
      });
    case "course-complete":
      return L("You have completed every lesson in the programme", {
        preheader: "The remaining certification requirements are listed in your account.",
        heading: "Every lesson complete",
        paragraphs: [`${e(d.name)}, you have completed every lesson in the programme.`, "To be awarded ALA certification you must also pass each module assessment and the required certification simulations, then pass the final examination. You can check which requirements remain on the certification requirements page."],
        cta: { label: "View certification requirements", url: appUrl("/exam") },
      });
    case "assessment-result":
      return L(`${d.title}: ${d.passed === "yes" ? "you passed" : "your result"}`, {
        preheader: `You scored ${d.score}%.`,
        heading: d.passed === "yes" ? `You passed ${e(d.title)}` : `Your result for ${e(d.title)}`,
        paragraphs: [
          `You scored <strong>${e(d.score)}%</strong>. The pass mark is ${e(d.pass)}%.`,
          d.passed === "yes" ? "Your competency report shows your result for each area assessed." : `Your competency report shows the areas to revise before you retake the assessment. ${d.retake ? e(d.retake) : ""}`,
        ],
        cta: { label: "View your results", url: String(d.url) },
      });
    case "certification":
      return L("Your ALA certificate is ready", {
        preheader: `Credential ID ${d.credential}`,
        heading: "You are now ALA Certified",
        paragraphs: [
          `${e(d.name)}, you have passed every certification requirement, including the final examination. The Academy has awarded you the designation ALA Certified Legal Assistant.`,
          `Your credential ID is <strong>${e(d.credential)}</strong>. Your certificate, digital badge and public verification page are ready, and your directory profile now shows ALA Certified status. Employers and clients can confirm your certification by entering the credential ID on the verification page.`,
        ],
        cta: { label: "View your certificate", url: appUrl("/certificate/mine") },
      });
    case "membership":
      return L("Your ALA membership is confirmed", {
        preheader: "Your membership is set up.",
        heading: "Your membership is confirmed",
        paragraphs: [
          d.startsOn
            ? `Thank you, ${e(d.name)}. Your ${e(d.plan)} ALA membership is set up and starts on <strong>${e(d.startsOn)}</strong>, when your included membership ends. Nothing is charged before then.`
            : `Thank you, ${e(d.name)}. Your ${e(d.plan)} ALA membership is now active.`,
          d.needsRevalidation === "yes"
            ? "To restore Active ALA Certified status, complete the CPD units required for your current certification year."
            : `You are Active ALA Certified until <strong>${e(d.validUntil)}</strong>. Your directory profile and verification page show the active badge.`,
        ],
        cta: { label: "Manage your membership", url: appUrl("/membership/manage") },
      });
    case "renewal-reminder":
      return L(`Your certification year ends on ${d.date}`, {
        preheader: "Active ALA Certified status renews when the CPD requirement is met.",
        heading: "Your certification year is ending",
        paragraphs: [`${e(d.name)}, you are Active ALA Certified until <strong>${e(d.date)}</strong>.`, "To renew your active status for a further certification year, keep your membership current and complete the required CPD units before that date."],
        cta: { label: "Browse CPD units", url: appUrl("/cpd") },
      });
    case "payment-failed":
      return L("Your membership payment did not go through", {
        preheader: "Update your payment details to keep your membership.",
        heading: "We could not take your membership payment",
        paragraphs: [`${e(d.name)}, your latest ALA membership payment did not go through.`, "Active ALA Certified status depends on a current membership, so update your payment details to keep it. Your earned ALA certification is not affected."],
        cta: { label: "Update payment details", url: appUrl("/membership/manage") },
      });
    case "cpd-reminder":
      return L(`${d.remaining} CPD ${Number(d.remaining) === 1 ? "unit remains" : "units remain"} this certification year`, {
        preheader: `${d.count} of ${d.required} CPD units completed. Your certification year ends on ${d.date}.`,
        heading: "CPD due this certification year",
        paragraphs: [
          `${e(d.name)}, your current certification year ends on <strong>${e(d.date)}</strong>. You have completed <strong>${e(d.count)} of ${e(d.required)}</strong> CPD units, so ${e(d.remaining)} more ${Number(d.remaining) === 1 ? "is" : "are"} needed to renew your Active ALA Certified status.`,
          "Each unit takes about half an hour and ends with an assessed quiz. If you do not pass a quiz, you can retake it.",
          ...(d.membership ? [e(d.membership)] : []),
        ],
        cta: { label: "Browse CPD units", url: appUrl("/cpd") },
        footnote: "Academy CPD is the Academy's own professional development requirement. It is not externally accredited.",
      });
    case "cpd-renewed":
      return L("Your certification year has been renewed", {
        preheader: `You are Active ALA Certified until ${d.date}.`,
        heading: "Your certification year has been renewed",
        paragraphs: [
          `${e(d.name)}, you have met the annual CPD requirement${d.count ? ` (${e(d.count)} units)` : ""} and your membership is current, so a new certification year has begun.`,
          `You are Active ALA Certified until <strong>${e(d.date)}</strong>. Your badge, directory profile and verification page have been updated.`,
        ],
        cta: { label: "View your CPD record", url: appUrl("/cpd") },
      });
    case "cpd-lapsed":
      return L("Your Active ALA Certified status has lapsed", {
        preheader: "You remain ALA Certified. Your active status has ended.",
        heading: "Your active status has lapsed",
        paragraphs: [
          `${e(d.name)}, your certification year ended on ${e(d.date)} without being renewed. ${e(d.reason)}`,
          "You remain ALA Certified: the certification you earned does not lapse, and your verification page still shows it. Your badge and directory profile no longer show Active ALA Certified status.",
          `To reinstate active status, hold a current membership and complete ${e(d.required)} CPD units within any twelve-month period. Your status becomes active again as soon as both conditions are met.`,
        ],
        cta: { label: "Browse CPD units", url: appUrl("/cpd") },
      });
    case "cpd-reinstated":
      return L("Your Active ALA Certified status has been reinstated", {
        preheader: `You are Active ALA Certified until ${d.date}.`,
        heading: "Your active status has been reinstated",
        paragraphs: [
          `${e(d.name)}, you have met the CPD requirement and your membership is current, so your Active ALA Certified status has been reinstated.`,
          `Your new certification year runs until <strong>${e(d.date)}</strong>.`,
        ],
        cta: { label: "View your CPD record", url: appUrl("/cpd") },
      });
    case "verification-expired":
      return L("Your Active ALA Certified status has lapsed", {
        preheader: "You remain ALA Certified. Your active status has ended.",
        heading: "Your active status has lapsed",
        paragraphs: [`${e(d.name)}, your profile no longer shows the Active ALA Certified badge. ${e(d.reason)}`, "You remain ALA Certified. The certification you earned does not lapse and continues to appear on your profile and verification page."],
        cta: { label: "Browse CPD units", url: appUrl("/cpd") },
      });
    case "enquiry-received":
      return L("You have a new enquiry through the Academy directory", {
        preheader: `${d.from} has sent you an enquiry.`,
        heading: "You have a new enquiry",
        paragraphs: [
          `<strong>${e(d.from)}</strong>${d.org ? ` of ${e(d.org)}` : ""} has contacted you through your Academy directory profile.`,
          `<strong>Requirement:</strong> ${e(d.requirement)}`,
          "Your contact details have not been shared. You can read the full message in your enquiries inbox and decide whether to reply.",
        ],
        cta: { label: "Read the enquiry", url: appUrl("/inbox") },
      });
    case "enquiry-confirmation":
      return L("Your enquiry has been sent", {
        preheader: `Your enquiry to ${d.to} has been delivered.`,
        heading: "Your enquiry has been delivered",
        paragraphs: [`Your enquiry has been passed to <strong>${e(d.to)}</strong> through the Academy of Legal Assistants directory.`, "If they reply, you will receive their reply by email. The Academy is not a party to, and does not guarantee, any engagement between you."],
      });
    case "enquiry-reply":
      return L(`${d.from} has replied to your enquiry`, {
        preheader: "A reply to your directory enquiry.",
        heading: `A reply from ${e(d.from)}`,
        paragraphs: [`<strong>${e(d.from)}</strong> has replied to your enquiry:`, `<span style="white-space:pre-wrap">${e(d.message)}</span>`, d.contact ? `They have shared these contact details: <strong>${e(d.contact)}</strong>` : "This email address does not accept replies. If they have not shared contact details, you can send a further enquiry through their profile."],
        footnote: "Apart from ALA certification status, the information on directory profiles is self-declared and has not been checked by the Academy. Make your own checks before engaging anyone.",
      });
    case "payment-refunded": {
      const full = d.full === "yes";
      const access = !full
        ? "This is a partial refund. Your access is unchanged."
        : d.what === "enrolment"
          ? "Your enrolment has ended, so the paid modules, assessments and examination are no longer available. Your account remains open, and you can still use the free lessons."
          : "";
      return L(full ? "Your refund has been issued" : "Your partial refund has been issued", {
        preheader: `We have refunded ${d.amount} to the card you paid with.`,
        heading: full ? "Your refund has been issued" : "Your partial refund has been issued",
        paragraphs: [
          `${e(d.name)}, we have refunded <strong>${e(d.amount)}</strong> for your ${e(d.what)} to the card you paid with.`,
          "Refunds usually take 5 to 10 working days to appear on your statement, depending on your bank.",
          ...(access ? [access] : []),
          "If you have a question about this refund, contact us and quote the email address this message was sent to.",
        ],
        cta: { label: "Contact the Academy", url: appUrl("/contact") },
      });
    }
    case "subscription-cancelled":
      return L("Your ALA membership has been cancelled", {
        preheader: "You remain ALA Certified.",
        heading: "Your membership has been cancelled",
        paragraphs: [`${e(d.name)}, your ALA membership has been cancelled${d.until ? ` and will end on ${e(d.until)}` : ""}.`, "You remain ALA Certified, because the certification you earned does not lapse. Active ALA Certified status requires a current membership, so it ends when your membership ends. You can rejoin at any time."],
        cta: { label: "Manage your membership", url: appUrl("/membership/manage") },
      });
    case "admin-alert":
      return L(`[ALA alert] ${d.title}`, { preheader: String(d.title), heading: String(d.title), paragraphs: [e(d.message)], cta: { label: "Open the admin dashboard", url: appUrl("/admin") } });
    case "support-received":
      return L(`We have received your message (reference ${d.ref})`, {
        preheader: "Reference " + d.ref,
        heading: "We have received your message",
        paragraphs: [`We have received your ${e(d.category)} request. Your reference is <strong>${e(d.ref)}</strong>.`, d.category === "data-request" ? "We answer data protection requests within one month, as UK GDPR requires." : "We aim to reply within three working days."],
      });
    case "support-admin":
      return L(`New ${d.category} message from ${d.name} (${d.ref})`, {
        preheader: String(d.excerpt ?? "").slice(0, 90),
        heading: "New contact form message",
        paragraphs: [`<strong>${e(d.name)}</strong> (${e(d.email)}) sent a ${e(d.category)} message, reference ${e(d.ref)}.`, `<blockquote style="margin:0;padding:0 0 0 12px;border-left:3px solid #9A7A2E">${e(d.excerpt)}</blockquote>`, "Reply from your own inbox, then mark the request resolved in Support."],
        cta: { label: "Open Support in the admin dashboard", url: String(d.url) },
      });
    case "instalment-receipt":
      return L(d.final ? "Your final instalment has been received" : `Instalment ${d.n} of ${d.of} received`, {
        preheader: d.final ? "Your instalment plan is complete. Nothing further will be charged." : `Payment of ${d.amount} received.`,
        heading: d.final ? "Your instalment plan is complete" : `Instalment ${e(d.n)} of ${e(d.of)} received`,
        paragraphs: [
          `Thank you, ${e(d.name)}. We have received your instalment of <strong>${e(d.amount)}</strong> (${e(d.n)} of ${e(d.of)}, total ${e(d.total)}).`,
          d.final
            ? "You have now paid in full. Your instalment plan has ended and nothing further will be charged for your enrolment."
            : `Remaining balance: <strong>${e(d.remaining)}</strong>. Your next instalment is due on <strong>${e(d.next)}</strong> and will be collected automatically.`,
          "Your payment provider issues the receipt. Instalments are interest-free and carry no fees.",
        ],
        cta: { label: "Continue studying", url: appUrl("/learn") },
      });
    case "instalment-failed":
      return L("Your instalment payment did not go through", {
        preheader: "Update your payment details. You can continue studying in the meantime.",
        heading: "We could not take your instalment",
        paragraphs: [
          `${e(d.name)}, instalment ${e(d.n)} of ${e(d.of)} (${e(d.amount)}) for your enrolment did not go through.`,
          "You can continue studying as normal. The final examination and your certificate become available once your instalments are up to date.",
          "Check or update your card details. We may retry the payment automatically. If you are having difficulty paying, contact us to discuss the options.",
        ],
        cta: { label: "Update payment details", url: appUrl("/membership/manage") },
        footnote: "No late fees or interest are charged on instalments.",
      });
    case "included-ending":
      return L(`Your included membership ends on ${d.date}`, {
        preheader: "A current membership is needed to remain Active ALA Certified.",
        heading: "Your included membership is ending",
        paragraphs: [
          `${e(d.name)}, the membership included with ALA Complete ends on <strong>${e(d.date)}</strong>, ${e(d.days)} days from now.`,
          `To remain Active ALA Certified after that date you need a current membership (${e(d.monthly)} a month or ${e(d.annual)} a year) and must meet the annual Academy CPD requirement. If you set up membership now, it starts when your included membership ends and nothing is charged before then.`,
          "If you do not continue, you remain ALA Certified. Active ALA Certified status, the active badge and access to Academy CPD units end with your included membership.",
        ],
        cta: { label: "Set up your membership", url: appUrl("/membership/manage") },
      });
    case "campaign-lesson-invite":
      return L("Your free lesson is ready when you are", {
        preheader: `About ${d.minutes} minutes at a fictional law firm, with a score for each competency.`,
        heading: "Your free lesson is ready",
        paragraphs: [
          `${e(d.name)}, thank you for creating an account with the Academy of Legal Assistants${d.partner ? ` through ${e(d.partner)}` : ""}.`,
          `The free lesson <strong>Your First Day at a Law Firm</strong> takes about ${e(d.minutes)} minutes. You triage an inbox, check a client letter before it is sent, handle a phone call and answer a short knowledge check, then receive a report showing how you scored in each competency.`,
          "It is a fair sample of how the certification programme is taught and assessed, and there is nothing to pay.",
        ],
        cta: { label: "Start the free lesson", url: String(d.url || appUrl("/first-day")) },
        footnote: "This is the only reminder we will send about the free lesson.",
      });
    case "campaign-lesson-resume":
      return L("Pick up your free lesson where you left off", {
        preheader: "Your answers so far are saved.",
        heading: "Your free lesson is saved",
        paragraphs: [
          `${e(d.name)}, you started <strong>Your First Day at a Law Firm</strong> and completed ${e(d.done)} of ${e(d.exercises)} exercises. Your answers so far are saved.`,
          "When you finish, you receive your competency report, with the modules of the full programme that cover the areas where you lost marks.",
        ],
        cta: { label: "Continue the lesson", url: String(d.url || appUrl("/first-day")) },
        footnote: "This is the only reminder we will send about this lesson.",
      });
    case "followup-recap":
      return L("Your results from the free lesson", {
        preheader: "Your free lesson results and how ALA certification is assessed.",
        heading: "Your free lesson results",
        paragraphs: [
          `${e(d.name)}, you completed the free lesson <strong>Your First Day at a Law Firm</strong>.${d.score ? ` You scored <strong>${e(d.score)}%</strong>` : ""}${d.xp ? `${d.score ? " and earned" : " You earned"} <strong>${e(d.xp)} XP</strong>` : ""}${d.score || d.xp ? "." : ""}`,
          "Your competency report shows how you answered in each area the lesson covered. The full programme is taught in the same way, with lessons and practical exercises in each module, and is assessed through graded module assessments, certification simulations and a final examination.",
        ],
        cta: { label: "View your results", url: appUrl("/dashboard") },
      });
    case "followup-certification":
      return L("What ALA certification involves", {
        preheader: "The modules, assessments and examination required for ALA certification.",
        heading: "What ALA certification involves",
        paragraphs: [
          `${e(d.name)}, this is what the ALA certification programme requires.`,
          "You study the modules at your own pace. Each module has lessons, practical exercises and a graded module assessment. The certification simulations ask you to handle assignments in a simulated law firm, working from fictional client emails and documents. When you have passed every module assessment and the required simulations, you sit the final examination.",
          `Candidates who pass every requirement are awarded the designation ALA Certified Legal Assistant, with a certificate and a credential ID that employers can check on the Academy's verification page. ALA certification costs ${e(d.certification)}. It is a private professional credential and is not a regulated qualification.`,
        ],
        cta: { label: "Explore the certification", url: appUrl("/qualification") },
      });
    case "followup-complete":
      return L("ALA Complete: certification with membership included", {
        preheader: `ALA Complete costs ${d.complete}, payable upfront or in instalments where offered.`,
        heading: "Certification with membership included",
        paragraphs: [
          `${e(d.name)}, ALA Complete (${e(d.complete)}) includes the full certification programme and ${e(d.months)} months of membership and Academy CPD access, beginning on the day you are certified. ALA certification on its own costs ${e(d.certification)}.`,
          d.instalments && Number(d.instalments) > 1 ? `You can pay for ALA Complete upfront or in ${e(d.instalments)} interest-free monthly instalments of about ${e(d.instalment)}, totalling ${e(d.complete)}. There are no fees.` : "",
          `To remain Active ALA Certified, a certified holder needs a current membership and must pass ${e(d.cpdUnits)} Academy CPD units in each certification year. Academy CPD is the Academy's own professional development requirement and is not externally accredited.`,
        ].filter(Boolean),
        cta: { label: "View pricing options", url: appUrl("/pricing") },
      });
    // ---------------------------------------------------------------- affiliates and partners
    case "affiliate-verify":
      return L("Verify your email address to complete your affiliate application", {
        preheader: "Verify your email address to complete your application.",
        heading: "Verify your email address",
        paragraphs: [
          `Hello ${e(d.name || "there")},`,
          "We have received your application to the Academy of Legal Assistants affiliate programme. Verify your email address to complete it and open your affiliate dashboard.",
          "Most applications are approved on verification. Some are reviewed by the Academy first, and if yours is, we will email you with the decision.",
          "The link works once and expires in 48 hours.",
        ],
        cta: { label: "Verify your email address", url: String(d.url) },
        footnote: "If you did not apply, ignore this email. No account will be created.",
      });
    case "affiliate-pending":
      return L("Your affiliate application is being reviewed", {
        preheader: "We will email you with the decision.",
        heading: "Your application is being reviewed",
        paragraphs: [`${e(d.name)}, your email address is verified and the Academy is reviewing your application. We will email you with the decision.`],
      });
    case "affiliate-approved":
      return L("Your affiliate application has been approved", {
        preheader: `Your referral code is ${d.code}.`,
        heading: "Your affiliate account is active",
        paragraphs: [
          `${e(d.name)}, your affiliate account is active. Your referral code is <strong>${e(d.code)}</strong>.`,
          "In your dashboard you can create referral links and QR codes, download promotional materials and see your referrals and commission.",
          "Read the advertising guidelines before you publish anything. You must disclose that you are an affiliate, and you must not describe ALA certification as regulated or accredited, or as leading to guaranteed work.",
        ],
        cta: { label: "Open your affiliate dashboard", url: String(d.url) },
      });
    case "partner-activated":
      return L(`Your ${d.name} partner account is active`, {
        preheader: "Your partner dashboard is ready.",
        heading: "Your partner account is active",
        paragraphs: [
          `The ${e(d.name)} partner account with the Academy of Legal Assistants is now active.`,
          "The partner dashboard shows your referral links and campaigns, your co-branded page once it is published, group enrolments where these are part of your agreement, and reports on referrals and commission.",
        ],
        cta: { label: "Open the partner dashboard", url: String(d.url) },
      });
    case "partner-suspended":
      return L("Your account has been suspended", {
        preheader: "Referral tracking and commission approval are paused.",
        heading: "Your account has been suspended",
        paragraphs: [
          `${e(d.name)}, your affiliate or partner account with the Academy of Legal Assistants has been suspended. While it is suspended, new referrals are not tracked and commission is not approved.`,
          ...(d.reason ? [`Reason: ${e(d.reason)}`] : []),
          "If you believe this is an error, contact us through the contact page and we will review the decision.",
        ],
      });
    case "partner-invite":
      return L(`You have been invited to the ${d.org} partner account`, {
        preheader: "Accept the invitation to use the partner dashboard.",
        heading: `Join ${e(d.org)} on the Academy`,
        paragraphs: [
          `Hello ${e(d.name || "there")},`,
          `You have been invited to the <strong>${e(d.org)}</strong> partner account with the Academy of Legal Assistants, with the <strong>${e(d.role)}</strong> role.`,
          "The link below signs you in, creating an account if you do not have one, and adds you to the team. It expires in 14 days.",
        ],
        cta: { label: "Accept the invitation", url: String(d.url) },
      });
    case "affiliate-first-referral":
      return L("Your first referral has been recorded", {
        preheader: "Someone has followed one of your referral links.",
        heading: "Your first referral",
        paragraphs: [`${e(d.name)}, someone has followed one of your referral links. Your performance report shows whether referred visitors go on to start the free lesson, register or enrol.`],
        cta: { label: "View your performance", url: String(d.url) },
      });
    case "affiliate-first-enrolment":
      return L("Your first referred enrolment", {
        preheader: "Commission has been recorded as pending.",
        heading: "Your first referred enrolment",
        paragraphs: [
          `${e(d.name)}, a learner you referred has enrolled, and the commission has been recorded as pending.`,
          "Pending commission is held for the holding period, which allows for refunds and payment settlement, and is then approved automatically. Approved commission is paid in the monthly payout once your approved balance reaches the payout threshold.",
        ],
        cta: { label: "View your commission", url: String(d.url) },
      });
    case "commission-approved":
      return L(`${d.amount} of commission has been approved`, {
        preheader: `${d.amount} of commission has been approved.`,
        heading: "Commission approved",
        paragraphs: [`${e(d.name)}, ${e(d.amount)} of commission has completed its holding period and has been approved. It will be included in the next monthly payout once your approved balance reaches the payout threshold.`],
        cta: { label: "View your balance", url: String(d.url) },
      });
    case "partner-monthly-summary":
      return L(`Your referral summary for ${d.period}`, {
        preheader: `${d.clicks} clicks, ${d.enrolments} enrolments, ${d.commission} commission.`,
        heading: `Referral summary for ${e(d.period)}`,
        paragraphs: [
          `${e(d.name)}, these are your referral figures for ${e(d.period)}.`,
          `<strong>${e(d.clicks)}</strong> referral clicks · <strong>${e(d.lessons)}</strong> free lesson starts · <strong>${e(d.registrations)}</strong> registrations · <strong>${e(d.enrolments)}</strong> enrolments.`,
          `Commission recorded: <strong>${e(d.commission)}</strong>. Approved balance: <strong>${e(d.approved)}</strong>.`,
        ],
        cta: { label: "View your reports", url: String(d.url) },
      });
    case "payout-statement":
      return L(`Payout statement for ${d.period}`, {
        preheader: `A payout of ${d.amount} has been approved.`,
        heading: "Your payout has been approved",
        paragraphs: [`${e(d.name)}, a payout of <strong>${e(d.amount)}</strong> for ${e(d.period)} has been approved and will be paid to the account details you provided. The statement is available in your dashboard.`],
        cta: { label: "Download your statement", url: String(d.url) },
      });
    case "payout-paid":
      return L("Your payout has been sent", {
        preheader: `${d.amount} has been paid.`,
        heading: "Your payout has been sent",
        paragraphs: [`${e(d.name)}, your payout of <strong>${e(d.amount)}</strong> for ${e(d.period)} has been sent (reference ${e(d.reference)}). Bank transfers usually arrive within one to three working days.`],
        cta: { label: "View payment history", url: String(d.url) },
      });
    case "partner-resources":
      return L("New promotional resources have been added", {
        preheader: "New items in your resource library.",
        heading: "New promotional resources",
        paragraphs: [`${e(d.name)}, these items have been added to your resource library: ${e(d.items)}.`],
        cta: { label: "Open the resource library", url: String(d.url) },
      });
    case "partner-terms-changed":
      return L("Your commercial terms have changed", {
        preheader: `The change applies from ${d.effective}.`,
        heading: "Your commercial terms have changed",
        paragraphs: [
          `${e(d.name)}, the commercial terms of your account have been updated: ${e(d.summary)}.`,
          `The change applies from ${e(d.effective)}. Commission already recorded is not affected.`,
        ],
        cta: { label: "Review your terms", url: String(d.url) },
      });
    case "partner-enquiry-ack":
      return L("We have received your partnership enquiry", {
        preheader: "A member of the Academy team will reply to your enquiry.",
        heading: "We have received your enquiry",
        paragraphs: [
          `Hello ${e(d.name)},`,
          `Thank you for your partnership enquiry on behalf of ${e(d.org)}. A member of the Academy team will reply to discuss the arrangements that could suit your organisation.`,
          "If you would like to see how the programme is taught and assessed before then, the free lesson is open to anyone.",
        ],
        cta: { label: "Try a free lesson", url: appUrl("/first-day") },
      });
    case "partner-enquiry-admin":
      return L(`New partnership enquiry: ${d.org}`, {
        preheader: `${d.type} · ${d.size}`,
        heading: "New partnership enquiry",
        paragraphs: [`<strong>${e(d.org)}</strong> (${e(d.type)}, audience ${e(d.size)}, ${e(d.coverage)}).`, `Interested in: ${e(d.models)}.`, `Contact: ${e(d.contact)}, ${e(d.title)}.`],
        cta: { label: "Review in the admin dashboard", url: String(d.url) },
      });
    case "newsletter-confirm":
      return L("Confirm your ALA Briefing subscription", {
        preheader: "Nothing is sent until you confirm.",
        heading: "Confirm your subscription",
        paragraphs: [
          "You have signed up to ALA Briefing, the editorial newsletter of the Academy of Legal Assistants.",
          "Confirm that you would like to receive it. We will not send the briefing until you do.",
          "This link expires in 7 days.",
        ],
        cta: { label: "Confirm my subscription", url: String(d.url) },
        footnote: `If you did not sign up, ignore this email and you will not be subscribed. You can <a href="${e(d.manage)}" style="color:${C.muted}">manage or cancel</a> your subscription at any time.`,
      });
    case "newsletter-campaign": {
      // body_html is built by newsletter.ts from escaped text and inline-safe Markdown; paragraphs are separated by blank lines.
      const r = layout({
        preheader: String(d.preheader || "ALA Briefing from the Academy of Legal Assistants."),
        heading: String(d.heading || d.subject || "ALA Briefing"),
        paragraphs: String(d.body_html || "").split("\n\n").filter(Boolean),
        footnote: `You are receiving this email because you agreed to receive email from the Academy of Legal Assistants. <a href="${e(d.unsubscribe)}" style="color:${C.muted}">Unsubscribe in one click</a>.`,
      });
      return { subject: String(d.subject || "ALA Briefing"), ...r };
    }
    case "flow-registered": {
      // body_html is built by flows.ts with the same escaped, inline-safe Markdown as Briefing editions.
      const r = layout({
        preheader: String(d.preheader || ""),
        heading: String(d.heading || d.subject || ""),
        paragraphs: String(d.body_html || "").split("\n\n").filter(Boolean),
        footnote: `You are receiving this because you created an Academy account and asked to receive email about Academy courses and offers.${unsubscribeUrl ? ` <a href="${e(unsubscribeUrl)}" style="color:${C.muted}">Unsubscribe in one click</a>.` : ""}`,
      });
      return { subject: String(d.subject || ""), ...r };
    }
    case "group-invite":
      return L(`${d.org} has arranged a place for you with the Academy of Legal Assistants`, {
        preheader: `Claim your ${d.product} place, arranged by ${d.org}.`,
        heading: "Your place on the programme",
        paragraphs: [
          "Hello,",
          `<strong>${e(d.org)}</strong> has arranged a place for you on <strong>${e(d.product)}</strong> with the Academy of Legal Assistants. There is nothing to pay.`,
          "The link below signs you in, creating a free account if you do not have one, and lets you claim your place. You choose whether to share your course progress and certification status with the organisation. Nothing is shared unless you agree.",
          `The link is personal to this email address and expires on ${e(d.expires)}.`,
        ],
        cta: { label: "Claim your place", url: String(d.url) },
        footnote: "If you were not expecting this email, you can ignore it.",
      });
    case "checkout-recovery":
      return L("Your enrolment was not completed", {
        preheader: "You started enrolling but did not finish. No payment was taken.",
        heading: "Your enrolment was not completed",
        paragraphs: [
          `${e(d.name)}, you started enrolling in <strong>${e(d.product)}</strong> but did not complete the payment, so nothing was charged.`,
          "If something went wrong, or you have a question about the programme or the payment options, contact us through the contact page. You can also return to checkout to complete your enrolment.",
        ],
        cta: { label: "Return to checkout", url: String(d.url || appUrl("/checkout/enrol")) },
      });
  }
}

/**
 * The outbox keeps a copy of every message for audit and troubleshooting. Once a message has been
 * handed to the email provider, sign-in tokens are removed from the stored copy so nobody with
 * access to the outbox (administrators, backups) can use someone else's sign-in or invitation link.
 * Development and preview (EMAIL_PROVIDER=log) keep the link: that is how test sign-in works there.
 */
export function redactForOutbox(s: string): string {
  return s.replace(/(\/auth\/verify\?token=)[^\s"'<>&]+/g, "$1[redacted]");
}

export async function sendEmail(t: TemplateId, to: string, data: Data, userId?: string | null, opts?: { unsubscribeUrl?: string; adminTest?: boolean }): Promise<{ status: string }> {
  const envv = getEnv();
  const settings = await getSettings();
  // Callers with their own unsubscribe mechanism (ALA Briefing) pass it here; it also sets the List-Unsubscribe headers.
  let unsubscribeUrl: string | undefined = opts?.unsubscribeUrl;
  // An administrator's test send of a consented template goes to the address they typed, without a consent record.
  if (CONSENTED.includes(t) && !opts?.adminTest) {
    // Never send promotional follow-ups without recorded marketing consent.
    const u = userId ? await first<{ marketing_opt_in: number; status: string; unsubscribe_token: string | null }>("SELECT marketing_opt_in, status, unsubscribe_token FROM users WHERE id = ?", userId) : null;
    if (!u?.marketing_opt_in || u.status !== "active") return { status: "suppressed" };
    if (u.unsubscribe_token) unsubscribeUrl = appUrl(`/unsubscribe?t=${u.unsubscribe_token}`);
  }
  if (MARKETING.includes(t) && userId) {
    const u = await first<{ reminders_opt_in: number; unsubscribe_token: string | null }>("SELECT reminders_opt_in, unsubscribe_token FROM users WHERE id = ?", userId);
    if (!u?.reminders_opt_in) return { status: "suppressed" };
    if (u.unsubscribe_token) unsubscribeUrl = appUrl(`/unsubscribe?t=${u.unsubscribe_token}`);
  }
  const r = render(t, data, unsubscribeUrl);
  const ov = settings.emailOverrides[t];
  if (ov?.subject) r.subject = ov.subject;
  if (ov?.intro) {
    r.html = r.html.replace(/(<h1[^>]*>.*?<\/h1>)/, `$1<p style="margin:0 0 16px;font:16px/1.6 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;word-spacing:.06em;color:${C.ink}">${escapeHtml(ov.intro)}</p>`);
    r.text = ov.intro + "\n\n" + r.text;
  }

  // Spending protection: hard daily cap on outbound email.
  const day = londonDay();
  const counter = await first<{ value: number }>(
    "INSERT INTO usage_counters (day, metric, value) VALUES (?, 'emails', 1) ON CONFLICT(day, metric) DO UPDATE SET value = value + 1 RETURNING value",
    day,
  );
  let status = "logged";
  let provider = envv.EMAIL_PROVIDER || "log";
  let providerId: string | null = null;
  let error: string | null = null;
  if ((counter?.value ?? 0) > settings.limits.emailsPerDay && t !== "magic-link") {
    status = "suppressed";
    error = "daily email cap reached";
    await raiseAlert("email-cap", "critical", `Daily email cap of ${settings.limits.emailsPerDay} reached; non-essential email suppressed.`);
  } else if (sendsRealEmail()) {
    // One-click unsubscribe (RFC 8058) for marketing, reminder and newsletter mail.
    const listHeaders = unsubscribeUrl ? { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined;
    // Routing: ALA Briefing editions (marketing) go only through Resend, because Cloudflare Email
    // Service is for transactional email only. Everything else goes only through Cloudflare; there is
    // no cross-provider fallback, so Resend's allowance is kept for the newsletter.
    const route = emailRoute(t, envv);
    const res: SendResult = route === "resend"
      ? envv.RESEND_API_KEY ? await sendViaResend(envv, to, r, listHeaders, RESEND_TEMPLATES.includes(t) ? newsletterFrom(envv) : envv.EMAIL_FROM, RESEND_TEMPLATES.includes(t) ? newsletterReplyTo(envv) : null) : { ok: false, id: null, error: "RESEND_API_KEY not set" }
      : envv.EMAIL ? await sendViaCloudflare(envv, to, r, listHeaders) : { ok: false, id: null, error: "EMAIL binding missing" };
    if (res.ok) { status = "sent"; providerId = res.id; provider = route; }
    else { status = "failed"; provider = route; error = res.error || "no email provider available"; }
    if (status === "failed") await raiseAlert("email-failure", "warning", `Email delivery failed (${t}).`, { error });
  }
  await run(
    "INSERT INTO email_outbox (id, user_id, to_email, template, subject, html, text, status, provider, provider_id, error, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    newId("em_"), userId ?? null, to, t, r.subject,
    sendsRealEmail() ? redactForOutbox(r.html) : r.html, sendsRealEmail() ? redactForOutbox(r.text) : r.text,
    status, provider, providerId, error, Date.now(),
  );
  return { status };
}

type SendResult = { ok: boolean; id: string | null; error: string };

/** "Name <address>" → { name, email }, as the Cloudflare binding accepts either form. */
export function parseFrom(from: string): string | { name: string; email: string } {
  const m = from.match(/^\s*(.+?)\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].replace(/^"|"$/g, ""), email: m[2] } : from;
}

export async function sendViaCloudflare(envv: AppEnv, to: string, r: Rendered, headers?: Record<string, string>): Promise<SendResult> {
  try {
    const out = await envv.EMAIL!.send({ from: parseFrom(envv.EMAIL_FROM), to, subject: r.subject, html: r.html, text: r.text, ...(headers ? { headers } : {}) });
    return { ok: true, id: out?.messageId ?? null, error: "" };
  } catch (ex) {
    const e = ex as { code?: string; message?: string };
    return { ok: false, id: null, error: [e?.code, e?.message ?? String(ex)].filter(Boolean).join(": ").slice(0, 300) };
  }
}

/** ALA Briefing editions. */
export const NEWSLETTER_TEMPLATE: TemplateId = "newsletter-campaign";
/** Marketing templates, sent through Resend from the Briefing address in production (Cloudflare Email Service is for transactional email). */
export const RESEND_TEMPLATES: TemplateId[] = [NEWSLETTER_TEMPLATE, "flow-registered"];

/** Which provider sends a template. EMAIL_PROVIDER=resend (legacy setups) sends everything through Resend. */
export function emailRoute(t: TemplateId, envv: Pick<AppEnv, "EMAIL_PROVIDER">): "cloudflare" | "resend" {
  if (envv.EMAIL_PROVIDER === "resend") return "resend";
  return RESEND_TEMPLATES.includes(t) ? "resend" : "cloudflare";
}
export const newsletterFrom = (envv: Pick<AppEnv, "NEWSLETTER_EMAIL_FROM" | "EMAIL_FROM">) => envv.NEWSLETTER_EMAIL_FROM || envv.EMAIL_FROM;
/** Where replies to an edition go: NEWSLETTER_REPLY_TO, else the address in EMAIL_FROM (the Academy's monitored inbox). */
export function newsletterReplyTo(envv: Pick<AppEnv, "NEWSLETTER_REPLY_TO" | "EMAIL_FROM">): string | null {
  const v = envv.NEWSLETTER_REPLY_TO || envv.EMAIL_FROM || "";
  const m = v.match(/<([^>]+)>/);
  const addr = (m ? m[1]! : v).trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr) ? addr : null;
}
/** Whether ALA Briefing editions can go out now (always true when email is only logged). */
export const newsletterSendingReady = (envv: AppEnv = getEnv()) => !sendsRealEmail() || Boolean(envv.RESEND_API_KEY);

async function sendViaResend(envv: AppEnv, to: string, r: Rendered, headers?: Record<string, string>, from = envv.EMAIL_FROM, replyTo: string | null = null): Promise<SendResult> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${envv.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: r.subject, html: r.html, text: r.text, ...(replyTo ? { reply_to: replyTo } : {}), ...(headers ? { headers } : {}) }),
    });
    const j = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    return res.ok ? { ok: true, id: j.id ?? null, error: "" } : { ok: false, id: null, error: j.message ?? `HTTP ${res.status}` };
  } catch (ex) {
    return { ok: false, id: null, error: String(ex).slice(0, 300) };
  }
}

export function previewEmail(t: TemplateId, data: Data): Rendered {
  return render(t, data);
}

export const TEMPLATE_IDS: TemplateId[] = [
  "magic-link", "welcome", "enrolment", "course-start", "learning-reminder", "course-complete", "assessment-result", "certification",
  "membership", "renewal-reminder", "payment-failed", "cpd-reminder", "cpd-renewed", "cpd-lapsed", "cpd-reinstated", "verification-expired",
  "enquiry-received", "enquiry-confirmation", "enquiry-reply", "subscription-cancelled", "admin-alert", "support-received",
  "instalment-receipt", "instalment-failed", "included-ending", "followup-recap", "followup-certification", "followup-complete", "checkout-recovery",
  "campaign-lesson-invite", "campaign-lesson-resume",
  "affiliate-verify", "affiliate-pending", "affiliate-approved", "partner-activated", "partner-suspended", "partner-invite", "affiliate-first-referral",
  "affiliate-first-enrolment", "commission-approved", "partner-monthly-summary", "payout-statement", "payout-paid", "partner-resources",
  "partner-terms-changed", "partner-enquiry-ack", "partner-enquiry-admin", "support-admin", "group-invite",
  "newsletter-confirm", "newsletter-campaign", "flow-registered", "payment-refunded",
];
