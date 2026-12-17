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
  | "cpd-reminder" | "cpd-renewed" | "cpd-lapsed" | "cpd-reinstated" | "verification-expired" | "enquiry-received"
  | "enquiry-confirmation" | "enquiry-reply" | "subscription-cancelled" | "admin-alert" | "support-received"
  // Commerce and conversion funnel
  | "instalment-receipt" | "instalment-failed" | "included-ending"
  | "followup-recap" | "followup-certification" | "followup-complete" | "checkout-recovery"
  // Affiliate programme and institutional partnerships (transactional account messages unless noted)
  | "affiliate-verify" | "affiliate-pending" | "affiliate-approved" | "partner-activated" | "partner-suspended" | "partner-invite"
  | "affiliate-first-referral" | "affiliate-first-enrolment" | "commission-approved" | "partner-monthly-summary" | "payout-statement"
  | "payout-paid" | "partner-resources" | "partner-terms-changed" | "partner-enquiry-ack" | "partner-enquiry-admin"
  // Group enrolments: a learner invited to a seat in an organisation's licence pool
  | "group-invite"
  // ALA Briefing: double opt-in confirmation (transactional: it is the reply to a sign-up request)
  | "newsletter-confirm"
  // ALA Briefing editions (sent only to confirmed subscribers, always with one-click unsubscribe)
  | "newsletter-campaign";

const MARKETING: TemplateId[] = ["learning-reminder"];
/** Promotional follow-ups: sent only with marketing consent (users.marketing_opt_in = 1), always with an unsubscribe link. */
const CONSENTED: TemplateId[] = ["followup-recap", "followup-certification", "followup-complete", "checkout-recovery"];

interface Rendered { subject: string; html: string; text: string }

const C = { navy: "#14261F", ivory: "#F7F3EA", gold: "#9A7A2E", ink: "#1C2321", muted: "#5B6461", rule: "#E2DCCD" };

function layout(opts: { preheader: string; heading: string; paragraphs: string[]; cta?: { label: string; url: string }; footnote?: string; unsubscribeUrl?: string }): { html: string; text: string } {
  const p = opts.paragraphs.map((x) => `<p style="margin:0 0 16px;font:16px/1.6 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:${C.ink}">${x}</p>`).join("");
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
<h1 style="margin:0 0 20px;font:400 28px/1.25 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:${C.navy}">${escapeHtml(opts.heading)}</h1>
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
          ...(d.product ? [`You have enrolled in <strong>${e(d.product)}</strong>${d.total && d.total !== d.amount ? ` (total ${e(d.total)})` : ""}.`] : []),
          ...(d.schedule ? [`Your interest-free instalments: ${e(d.schedule)}. They are collected automatically from the card you used, and stop after the final instalment. If a payment fails you can keep learning, but the final examination and your certificate wait until your payments are up to date.`] : []),
          ...(d.includedMonths ? [`Your ${e(d.includedMonths)} months of active membership and Academy CPD access start on the day you are certified, not today.`] : []),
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
          d.startsOn
            ? `Thank you, ${e(d.name)}. Your ${e(d.plan)} ALA membership is set up and starts on <strong>${e(d.startsOn)}</strong>, when your included membership ends. Nothing is charged before then.`
            : `Thank you, ${e(d.name)}. Your ${e(d.plan)} ALA Active Verification membership is active.`,
          d.needsRevalidation === "yes"
            ? "Complete the CPD units required for your certification period to restore Active ALA Certified status on your profile."
            : `Your verification is current until <strong>${e(d.validUntil)}</strong>. Your profile now shows the active verification badge.`,
        ],
        cta: { label: "View membership", url: appUrl("/membership/manage") },
      });
    case "renewal-reminder":
      return L(`Your ALA certification period ends on ${d.date}`, {
        preheader: "Complete your annual CPD to renew.",
        heading: "Your certification period is ending",
        paragraphs: [`${e(d.name)}, your Active ALA Certified status is current until <strong>${e(d.date)}</strong>.`, "To renew it, keep your membership active and complete the annual CPD units before that date."],
        cta: { label: "Open your CPD dashboard", url: appUrl("/cpd") },
      });
    case "payment-failed":
      return L("Action needed: your membership payment failed", {
        preheader: "Please update your payment method.",
        heading: "We could not take your membership payment",
        paragraphs: [`${e(d.name)}, your latest ALA Active Verification payment did not go through.`, "Update your payment details to keep your active verification badge. Your certification itself is not affected."],
        cta: { label: "Update payment details", url: appUrl("/membership/manage") },
      });
    case "cpd-reminder":
      return L(`CPD due: your certification period ends on ${d.date}`, {
        preheader: `${d.count} of ${d.required} CPD units completed this period.`,
        heading: "Keep your certification active",
        paragraphs: [
          `${e(d.name)}, your current certification period ends on <strong>${e(d.date)}</strong>. You have completed <strong>${e(d.count)} of ${e(d.required)}</strong> CPD units this period, so ${e(d.remaining)} more ${Number(d.remaining) === 1 ? "is" : "are"} needed to renew your Active ALA Certified status.`,
          "Each unit takes about half an hour and ends with a short, automatically marked assessment. You can retake an assessment if you do not pass first time.",
          ...(d.membership ? [e(d.membership)] : []),
        ],
        cta: { label: "Open your CPD dashboard", url: appUrl("/cpd") },
        footnote: "The Academy's CPD programme is an internal professional development standard. It is not externally accredited.",
      });
    case "cpd-renewed":
      return L("Certification renewed — Active ALA Certified", {
        preheader: `Active until ${d.date}`,
        heading: "Your certification has been renewed",
        paragraphs: [
          `Well done, ${e(d.name)}. You completed your annual CPD requirement${d.count ? ` (${e(d.count)} units)` : ""} and your membership is active, so your certification has rolled over to a new period.`,
          `You are Active ALA Certified until <strong>${e(d.date)}</strong>. Your badge, directory profile and verification page have been updated.`,
        ],
        cta: { label: "View your CPD record", url: appUrl("/cpd") },
      });
    case "cpd-lapsed":
      return L("Your Active ALA Certified status has lapsed", {
        preheader: "Your earned qualification is not affected.",
        heading: "Your certification is no longer active",
        paragraphs: [
          `${e(d.name)}, your certification period ended on ${e(d.date)} without being renewed. ${e(d.reason)}`,
          "Your ALA Certified qualification is permanent and still appears on your verification page as earned, but your badge and directory profile no longer show Active ALA Certified status.",
          `To reinstate it, keep an active membership and complete ${e(d.required)} CPD units within any twelve-month window. Your certification becomes active again as soon as you do.`,
        ],
        cta: { label: "Reinstate my certification", url: appUrl("/cpd") },
      });
    case "cpd-reinstated":
      return L("Certification reinstated — Active ALA Certified", {
        preheader: `Active until ${d.date}`,
        heading: "Your certification is active again",
        paragraphs: [
          `Welcome back, ${e(d.name)}. You have met the CPD requirement and your membership is active, so your Active ALA Certified status has been reinstated.`,
          `Your new certification period runs until <strong>${e(d.date)}</strong>.`,
        ],
        cta: { label: "Open your CPD dashboard", url: appUrl("/cpd") },
      });
    case "verification-expired":
      return L("Your Active ALA Certified status has lapsed", {
        preheader: "Your earned qualification remains valid.",
        heading: "Your certification is no longer active",
        paragraphs: [`${e(d.name)}, your Active ALA Certified badge is no longer displayed. ${e(d.reason)}`, "Your ALA Certified qualification itself is permanent and continues to appear on your profile as earned."],
        cta: { label: "Reinstate my certification", url: appUrl("/cpd") },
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
    case "instalment-receipt":
      return L(d.final ? "Final instalment received — ALA Complete paid in full" : `Instalment ${d.n} of ${d.of} received`, {
        preheader: d.final ? "Your instalment plan is complete. Nothing further will be charged." : `Payment of ${d.amount} received.`,
        heading: d.final ? "Your instalment plan is complete" : `Instalment ${e(d.n)} of ${e(d.of)} received`,
        paragraphs: [
          `Thank you, ${e(d.name)}. We have received your instalment of <strong>${e(d.amount)}</strong> (${e(d.n)} of ${e(d.of)}, total ${e(d.total)}).`,
          d.final
            ? "You have now paid in full. The instalment plan has ended and nothing further will be charged for your enrolment."
            : `Remaining balance: <strong>${e(d.remaining)}</strong>. Your next instalment is due on <strong>${e(d.next)}</strong> and will be collected automatically.`,
          "A receipt is available from your payment provider. Instalments are interest-free and carry no fees.",
        ],
        cta: { label: "Continue learning", url: appUrl("/learn") },
      });
    case "instalment-failed":
      return L("Action needed: your instalment payment did not go through", {
        preheader: "Update your payment details to keep your certification on track.",
        heading: "We could not take your instalment",
        paragraphs: [
          `${e(d.name)}, instalment ${e(d.n)} of ${e(d.of)} (${e(d.amount)}) for your enrolment did not go through.`,
          "You can carry on learning as normal. The final certification examination and your certificate are available once your instalments are up to date.",
          "Please check or update your card details. We may try the payment again automatically. If you are having difficulty paying, contact us and we will talk through the options with you.",
        ],
        cta: { label: "Review payment details", url: appUrl("/membership/manage") },
        footnote: "No late fees or interest are charged on instalments.",
      });
    case "included-ending":
      return L(`Your included membership ends on ${d.date}`, {
        preheader: "Set up continuing membership to stay Active ALA Certified.",
        heading: "Your included membership is ending",
        paragraphs: [
          `${e(d.name)}, the membership included with ALA Complete ends on <strong>${e(d.date)}</strong> (${e(d.days)} days from now).`,
          `To keep Active ALA Certified status after that date you need an active membership (${e(d.monthly)} a month or ${e(d.annual)} a year) and to complete the annual Academy CPD requirement. If you set it up now, it starts when your included period ends and nothing is charged before then.`,
          "If you do not continue, your earned ALA certification remains yours permanently; only the current Active status, its badge and CPD access end.",
        ],
        cta: { label: "Set up continuing membership", url: appUrl("/membership/manage") },
      });
    case "followup-recap":
      return L("Your first day at a law firm: your results and what to do next", {
        preheader: "A recap of your free lesson and three practical next steps.",
        heading: "Your free lesson results",
        paragraphs: [
          `${e(d.name)}, thank you for completing <em>Your First Day at a Law Firm</em>.${d.score ? ` You scored <strong>${e(d.score)}%</strong>` : ""}${d.xp ? `${d.score ? " and earned" : " You earned"} <strong>${e(d.xp)} XP</strong>` : ""}${d.score || d.xp ? "." : ""}`,
          "Three useful next steps: revisit your competency report to see which areas were strongest; try today's daily challenge on your dashboard; and read how the full programme is structured — twenty modules, each with interactive lessons, law-firm simulations and a graded assessment.",
        ],
        cta: { label: "See your results and dashboard", url: appUrl("/dashboard") },
      });
    case "followup-certification":
      return L("What ALA certification involves", {
        preheader: "Modules, simulations, assessments and the final examination — explained.",
        heading: "What certification involves",
        paragraphs: [
          `${e(d.name)}, here is what the ALA Certified Legal Assistant programme asks of you.`,
          "You work through twenty modules at your own pace. Each has interactive lessons, practical exercises and a graded module assessment. Certification simulations put you in a virtual law firm with realistic emails and documents. When every module assessment and simulation is passed, you sit the final certification examination.",
          "Pass, and you receive a certificate, a unique credential ID with a public verification page, and an upgraded directory profile. ALA certification is a private professional credential. It is not a regulated legal qualification.",
        ],
        cta: { label: "Read about the qualification", url: appUrl("/qualification") },
      });
    case "followup-complete":
      return L("ALA Complete: certification plus your first year of membership", {
        preheader: `Pay ${d.complete} upfront or in ${d.instalments} interest-free monthly instalments.`,
        heading: "Certification and your first year, together",
        paragraphs: [
          `${e(d.name)}, ALA Complete (${e(d.complete)}) includes the full certification programme and ${e(d.months)} months of active membership and Academy CPD access, starting on the day you certify. ALA Certification on its own is ${e(d.certification)}.`,
          d.instalments && Number(d.instalments) > 1 ? `You can pay for ALA Complete upfront or in ${e(d.instalments)} interest-free monthly instalments of about ${e(d.instalment)}, totalling exactly ${e(d.complete)}. There are no fees.` : "",
          `Keeping Active ALA Certified status requires an active membership and ${e(d.cpdUnits)} Academy CPD units in each annual certification period. Academy CPD is an internal professional development standard and is not externally accredited.`,
        ].filter(Boolean),
        cta: { label: "Compare options", url: appUrl("/pricing") },
      });
    // ---------------------------------------------------------------- affiliates and partners
    case "affiliate-verify":
      return L("Confirm your email to join the ALA affiliate programme", {
        preheader: "One step left: confirm your email address.",
        heading: "Confirm your email address",
        paragraphs: [
          `Hello ${e(d.name || "there")},`,
          "Thank you for applying to the Academy of Legal Assistants affiliate programme. Confirm your email address to finish your application and open your affiliate dashboard.",
          "Most applications are approved straight away. A few are checked by the Academy team first; if yours is, we will email you when it has been reviewed.",
          "This link works once and expires in 48 hours.",
        ],
        cta: { label: "Confirm and continue", url: String(d.url) },
        footnote: "If you did not apply, ignore this email and no account will be created.",
      });
    case "affiliate-pending":
      return L("Your affiliate application is being reviewed", {
        preheader: "We will email you when it has been reviewed.",
        heading: "Your application is with us",
        paragraphs: [`${e(d.name)}, your email address is confirmed and your application is now with the Academy team for a short review. We will email you as soon as a decision is made.`],
      });
    case "affiliate-approved":
      return L("You are now an ALA affiliate", {
        preheader: `Your referral code is ${d.code}.`,
        heading: "Welcome to the affiliate programme",
        paragraphs: [
          `${e(d.name)}, your affiliate account is active. Your referral code is <strong>${e(d.code)}</strong>.`,
          "From your dashboard you can create referral links to the free lesson and other pages, generate QR codes, download promotional materials and follow your referrals and commission.",
          "Please read the advertising guidelines before you start: say clearly that you are an affiliate, and never describe ALA certification as regulated, accredited or as a route to guaranteed work.",
        ],
        cta: { label: "Open your affiliate dashboard", url: String(d.url) },
      });
    case "partner-activated":
      return L(`Your ${d.name} partner account is active`, {
        preheader: "Your partnership dashboard is ready.",
        heading: "Your partner account is active",
        paragraphs: [
          `The ${e(d.name)} partnership account with the Academy of Legal Assistants is now active.`,
          "Your dashboard shows referral links, campaigns, your co-branded page (once published), group enrolments where agreed, and performance and commission reports.",
        ],
        cta: { label: "Open the partner dashboard", url: String(d.url) },
      });
    case "partner-suspended":
      return L("Your account has been suspended", {
        preheader: "Referral tracking and commission are paused.",
        heading: "Account suspended",
        paragraphs: [
          `${e(d.name)}, your affiliate or partner account with the Academy of Legal Assistants has been suspended. While it is suspended, new referrals are not tracked and commission is not approved.`,
          ...(d.reason ? [`Reason: ${e(d.reason)}`] : []),
          "If you think this is a mistake, reply through the contact page and the team will review it.",
        ],
      });
    case "partner-invite":
      return L(`You have been invited to the ${d.org} partner account`, {
        preheader: "Accept the invitation to access the partnership dashboard.",
        heading: `Join ${e(d.org)} on the Academy`,
        paragraphs: [
          `Hello ${e(d.name || "there")},`,
          `You have been invited to the <strong>${e(d.org)}</strong> partnership account with the Academy of Legal Assistants, with the <strong>${e(d.role)}</strong> role.`,
          "The link below signs you in (creating an account if you do not have one) and adds you to the team. It expires in 14 days.",
        ],
        cta: { label: "Accept the invitation", url: String(d.url) },
      });
    case "affiliate-first-referral":
      return L("Your first referral has arrived", {
        preheader: "Someone has followed one of your referral links.",
        heading: "Your first referral",
        paragraphs: [`${e(d.name)}, someone has just followed one of your referral links. You can follow what happens next — free lesson, registration and enrolment — in your dashboard.`],
        cta: { label: "View your performance", url: String(d.url) },
      });
    case "affiliate-first-enrolment":
      return L("Your first referred enrolment", {
        preheader: "Commission has been recorded and is in its holding period.",
        heading: "Your first referred enrolment",
        paragraphs: [
          `${e(d.name)}, a learner you referred has enrolled. Commission has been recorded as pending.`,
          "Pending commission is held for the holding period (to allow for refunds and payment settlement) and is then approved automatically. Approved commission is paid monthly once you reach the payout threshold.",
        ],
        cta: { label: "View commission", url: String(d.url) },
      });
    case "commission-approved":
      return L("Commission approved", {
        preheader: `${d.amount} of commission has been approved.`,
        heading: "Commission approved",
        paragraphs: [`${e(d.name)}, ${e(d.amount)} of commission has completed its holding period and is now approved. It will be included in the next monthly payout once your approved balance reaches the payout threshold.`],
        cta: { label: "View your balance", url: String(d.url) },
      });
    case "partner-monthly-summary":
      return L(`Your referral summary for ${d.period}`, {
        preheader: `${d.clicks} clicks, ${d.enrolments} enrolments, ${d.commission} commission.`,
        heading: `${e(d.period)} summary`,
        paragraphs: [
          `${e(d.name)}, here is how your referrals performed in ${e(d.period)}.`,
          `<strong>${e(d.clicks)}</strong> referral clicks · <strong>${e(d.lessons)}</strong> free lesson starts · <strong>${e(d.registrations)}</strong> registrations · <strong>${e(d.enrolments)}</strong> enrolments.`,
          `Commission recorded: <strong>${e(d.commission)}</strong>. Approved balance: <strong>${e(d.approved)}</strong>.`,
        ],
        cta: { label: "See full reports", url: String(d.url) },
      });
    case "payout-statement":
      return L(`Payout statement for ${d.period}`, {
        preheader: `${d.amount} is being prepared for payment.`,
        heading: "Your payout is being prepared",
        paragraphs: [`${e(d.name)}, a payout of <strong>${e(d.amount)}</strong> for ${e(d.period)} has been approved and will be paid to the account details you provided. A statement is available in your dashboard.`],
        cta: { label: "Download your statement", url: String(d.url) },
      });
    case "payout-paid":
      return L("Your payout has been sent", {
        preheader: `${d.amount} has been paid.`,
        heading: "Payout sent",
        paragraphs: [`${e(d.name)}, your payout of <strong>${e(d.amount)}</strong> for ${e(d.period)} has been sent (reference ${e(d.reference)}). Bank transfers usually arrive within one to three working days.`],
        cta: { label: "View payment history", url: String(d.url) },
      });
    case "partner-resources":
      return L("New promotional resources are available", {
        preheader: "Fresh materials for your audience.",
        heading: "New promotional resources",
        paragraphs: [`${e(d.name)}, new materials have been added to your resource library: ${e(d.items)}.`],
        cta: { label: "Open the resource library", url: String(d.url) },
      });
    case "partner-terms-changed":
      return L("A change to your commercial terms", {
        preheader: "Please review the updated terms.",
        heading: "Your terms have changed",
        paragraphs: [
          `${e(d.name)}, the commercial terms of your account have been updated: ${e(d.summary)}.`,
          `The change applies from ${e(d.effective)}. Commission already recorded is not affected.`,
        ],
        cta: { label: "Review your terms", url: String(d.url) },
      });
    case "partner-enquiry-ack":
      return L("Thank you for your partnership enquiry", {
        preheader: "We have received your enquiry and will be in touch.",
        heading: "We have received your enquiry",
        paragraphs: [
          `Hello ${e(d.name)},`,
          `Thank you for your interest in partnering with the Academy of Legal Assistants on behalf of ${e(d.org)}. Your enquiry has been recorded and a member of the team will reply to discuss how a partnership could work for your organisation.`,
          "In the meantime, you are welcome to try the free interactive lesson, which shows how the Academy's learning works.",
        ],
        cta: { label: "Try the free lesson", url: appUrl("/first-day") },
      });
    case "partner-enquiry-admin":
      return L(`New partnership enquiry: ${d.org}`, {
        preheader: `${d.type} · ${d.size}`,
        heading: "New partnership enquiry",
        paragraphs: [`<strong>${e(d.org)}</strong> (${e(d.type)}, audience ${e(d.size)}, ${e(d.coverage)}).`, `Interested in: ${e(d.models)}.`, `Contact: ${e(d.contact)}, ${e(d.title)}.`],
        cta: { label: "Review in the admin", url: String(d.url) },
      });
    case "newsletter-confirm":
      return L("Confirm your ALA Briefing subscription", {
        preheader: "One click to confirm: nothing is sent until you do.",
        heading: "Confirm your subscription",
        paragraphs: [
          "Thank you for signing up to ALA Briefing, the editorial newsletter of the Academy of Legal Assistants.",
          "Please confirm that you would like to receive it. Until you do, we will not send you the briefing.",
          "This link expires in 7 days.",
        ],
        cta: { label: "Confirm my subscription", url: String(d.url) },
        footnote: `If you did not sign up, ignore this email and you will not be subscribed. You can <a href="${e(d.manage)}" style="color:${C.muted}">manage or cancel</a> at any time.`,
      });
    case "newsletter-campaign": {
      // body_html is built by newsletter.ts from escaped text and inline-safe Markdown; paragraphs are separated by blank lines.
      const r = layout({
        preheader: String(d.preheader || "ALA Briefing from the Academy of Legal Assistants."),
        heading: String(d.subject || "ALA Briefing"),
        paragraphs: String(d.body_html || "").split("\n\n").filter(Boolean),
        footnote: `You are receiving ALA Briefing because you subscribed and confirmed your address. <a href="${e(d.unsubscribe)}" style="color:${C.muted}">Unsubscribe in one click</a>.`,
      });
      return { subject: String(d.subject || "ALA Briefing"), ...r };
    }
    case "group-invite":
      return L(`${d.org} has arranged a place for you with the Academy of Legal Assistants`, {
        preheader: `Claim your ${d.product} place, arranged by ${d.org}.`,
        heading: "Your place on the programme",
        paragraphs: [
          "Hello,",
          `<strong>${e(d.org)}</strong> has arranged a place for you on <strong>${e(d.product)}</strong> with the Academy of Legal Assistants. There is nothing to pay.`,
          "The link below signs you in (creating a free account if you do not have one) and lets you claim your place. You choose whether to share your course progress and certification status with the organisation; nothing is shared unless you agree.",
          `The link is personal to this email address and expires on ${e(d.expires)}.`,
        ],
        cta: { label: "Claim your place", url: String(d.url) },
        footnote: "ALA certification is a private professional credential. It is not a regulated qualification and does not confer solicitor status. If you were not expecting this email you can ignore it.",
      });
    case "checkout-recovery":
      return L("Your enrolment is waiting", {
        preheader: "You started enrolling but did not finish. No payment was taken.",
        heading: "You did not finish enrolling",
        paragraphs: [
          `${e(d.name)}, you started enrolling in <strong>${e(d.product)}</strong> but did not complete the payment, so nothing was charged.`,
          "If something went wrong or you have a question about the programme, the instalment option or anything else, reply through our contact page and we will help. Otherwise you can pick up where you left off.",
        ],
        cta: { label: "Return to checkout", url: String(d.url || appUrl("/checkout/enrol")) },
      });
  }
}

export async function sendEmail(t: TemplateId, to: string, data: Data, userId?: string | null, opts?: { unsubscribeUrl?: string }): Promise<{ status: string }> {
  const envv = getEnv();
  const settings = await getSettings();
  // Callers with their own unsubscribe mechanism (ALA Briefing) pass it here; it also sets the List-Unsubscribe headers.
  let unsubscribeUrl: string | undefined = opts?.unsubscribeUrl;
  if (CONSENTED.includes(t)) {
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
    r.html = r.html.replace(/(<h1[^>]*>.*?<\/h1>)/, `$1<p style="margin:0 0 16px;font:16px/1.6 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:${C.ink}">${escapeHtml(ov.intro)}</p>`);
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
  "membership", "renewal-reminder", "payment-failed", "cpd-reminder", "cpd-renewed", "cpd-lapsed", "cpd-reinstated", "verification-expired",
  "enquiry-received", "enquiry-confirmation", "enquiry-reply", "subscription-cancelled", "admin-alert", "support-received",
  "instalment-receipt", "instalment-failed", "included-ending", "followup-recap", "followup-certification", "followup-complete", "checkout-recovery",
  "affiliate-verify", "affiliate-pending", "affiliate-approved", "partner-activated", "partner-suspended", "partner-invite", "affiliate-first-referral",
  "affiliate-first-enrolment", "commission-approved", "partner-monthly-summary", "payout-statement", "payout-paid", "partner-resources",
  "partner-terms-changed", "partner-enquiry-ack", "partner-enquiry-admin", "group-invite",
  "newsletter-confirm", "newsletter-campaign",
];
