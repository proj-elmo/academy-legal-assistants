/**
 * Automated email flows (marketing). Each flow is a numbered series of Markdown files in
 * content/email/flows/<flow>/, written and agreed in conversation and deployed with the site.
 *
 * Registered flow: people who created an account, agreed to marketing email, verified their address
 * and have not enrolled. Step k goes out `day` days after registration. If a run is missed only the
 * latest due step is sent (never a backlog), each step at most once, and nobody receives more than one
 * promotional email a day across all flows. Enrolment or unsubscribing stops the flow at once.
 * Flow emails are marketing, so they are sent through Resend like the ALA Briefing (see emailRoute).
 *
 * Copy may use {{placeholders}} for values that come from settings or content, so no price, count or
 * threshold is ever typed into the files (see FLOW_VARS below).
 */
import { all, first, run } from "./db";
import { appUrl } from "./env";
import { getSettings, saveSetting } from "./settings";
import { sendEmail, newsletterSendingReady } from "./email";
import { DAY_MS, fmtMoney } from "./time";
import { instalmentSchedule } from "../engine/pricing";
import { contentStats, COURSE } from "../content";
import { LESSON } from "./free-lesson";
import { editionBlocks } from "./newsletter";

export type FlowId = "registered";
export const FLOWS: Record<FlowId, { title: string; who: string }> = {
  registered: {
    title: "Registered, not enrolled",
    who: "People who created an account, agreed to marketing email, verified their address and have not enrolled. Stops when they enrol or unsubscribe.",
  },
};

export interface FlowStep { flow: FlowId; key: string; day: number; subject: string; preheader: string | null; body: string }

const FILES = import.meta.glob("/content/email/flows/*/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** Parse one step file: front matter (day, subject, preheader) then the Markdown body. */
export function parseStep(flow: FlowId, key: string, raw: string): FlowStep | null {
  const m = String(raw ?? "").replace(/^\uFEFF/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = line.match(/^([a-z_]+):\s*(.*)$/i);
    if (kv) meta[kv[1]!.toLowerCase()] = kv[2]!.trim().replace(/^"(.*)"$/, "$1");
  }
  const day = Number(meta.day);
  const subject = (meta.subject ?? "").slice(0, 150);
  if (!subject || !Number.isInteger(day) || day < 0 || day > 365) return null;
  return { flow, key, day, subject, preheader: meta.preheader ? meta.preheader.slice(0, 200) : null, body: m[2]!.trim() };
}

export function flowSteps(flow: FlowId, files: Record<string, string> = FILES): FlowStep[] {
  return Object.entries(files)
    .filter(([path]) => path.split("/").slice(-2, -1)[0] === flow)
    .map(([path, raw]) => parseStep(flow, path.split("/").pop()!.replace(/\.md$/, ""), raw))
    .filter((x): x is FlowStep => Boolean(x))
    .sort((a, b) => a.day - b.day || a.key.localeCompare(b.key));
}

/** Visit-tracking id for a step's links (?nl=…), counted anonymously like Briefing editions. */
export const stepTrackingId = (s: Pick<FlowStep, "flow" | "key">) => `flw_${s.flow}_${s.key}`.replace(/[^a-z0-9_]/gi, "_").toLowerCase();

export const FLOW_VAR_KEYS = [
  "certification", "complete", "instalments", "instalment", "months", "monthly", "annual", "cpdUnits", "modulePass", "moduleQuestions",
  "examPass", "examQuestions", "examMinutes", "modules", "stages", "lessons", "simulations", "hours", "lessonTitle", "lessonMinutes",
] as const;
export type FlowVarKey = (typeof FLOW_VAR_KEYS)[number];

/** Values copy can use as {{name}}. Every price, count and threshold comes from settings or content. */
export async function flowVars(): Promise<Record<FlowVarKey, string>> {
  const s = await getSettings();
  const stats = await contentStats();
  const money = (p: number) => fmtMoney(p, s.pricing.currency);
  const sched = instalmentSchedule(s.pricing.completePence, s.pricing.completeInstalments);
  return {
    certification: money(s.pricing.certificationPence),
    complete: money(s.pricing.completePence),
    instalments: String(s.pricing.completeInstalments),
    instalment: money(sched[sched.length - 1] ?? s.pricing.completePence),
    months: String(s.pricing.completeIncludedMonths),
    monthly: money(s.pricing.monthlyPence),
    annual: money(s.pricing.annualPence),
    cpdUnits: String(s.cpd.unitsRequired),
    modulePass: String(s.assessment.modulePassPercent),
    moduleQuestions: String(s.assessment.moduleQuestionCount),
    examPass: String(s.assessment.examPassPercent),
    examQuestions: String(s.assessment.examQuestionCount),
    examMinutes: String(s.assessment.examMinutes),
    modules: String(stats.modules),
    stages: String(COURSE.stages.length),
    lessons: String(stats.lessons),
    simulations: String(stats.simulations),
    hours: String(stats.hours),
    lessonTitle: LESSON.title,
    lessonMinutes: String(LESSON.estimatedMinutes),
  };
}

/** Replace {{name}} placeholders; an unknown name is left visible so a test send shows the mistake. */
export const fillVars = (md: string, vars: Record<string, string>) => md.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (m, k: string) => vars[k] ?? m);

/** Template data for one step. Relative links (/pricing) become absolute and carry the tracking id. */
export function stepEmailData(step: FlowStep, vars: Record<string, string>, name: string | null) {
  const origin = new URL(appUrl("/")).origin;
  const md = fillVars(step.body, vars).replace(/\]\(\//g, `](${origin}/`);
  const { heading, blocks } = editionBlocks(md, name);
  const tid = stepTrackingId(step);
  const body = blocks.join("\n\n").replace(/href="([^"]+)"/g, (all, href: string) => {
    let u: URL;
    try { u = new URL(href.replace(/&amp;/g, "&")); } catch { return all; }
    if (u.origin !== origin) return all;
    u.searchParams.set("nl", tid);
    return `href="${u.toString().replace(/&/g, "&amp;")}"`;
  });
  return { subject: fillVars(step.subject, vars), heading: heading ?? fillVars(step.subject, vars), preheader: step.preheader ? fillVars(step.preheader, vars) : "", body_html: body };
}

/** notifications_sent kinds that are promotional: at most one of these reaches a person a day. */
const PROMO_KINDS = ["flow-registered", "funnel-followup", "checkout-recovery", "campaign-followup"];

async function once(userId: string, kind: string, ref: string): Promise<boolean> {
  const r = await run("INSERT OR IGNORE INTO notifications_sent (user_id, kind, ref, sent_at) VALUES (?, ?, ?, ?)", userId, kind, ref, Date.now());
  return (r.meta.changes ?? 0) > 0;
}

export async function hadPromoToday(userId: string, now = Date.now()): Promise<boolean> {
  return Boolean(await first(`SELECT 1 FROM notifications_sent WHERE user_id = ? AND kind IN (${PROMO_KINDS.map(() => "?").join(",")}) AND sent_at > ?`, userId, ...PROMO_KINDS, now - 20 * 3_600_000));
}

/** Cron: send the registered flow's due steps. */
export async function registeredFlow(now = Date.now(), limit = 200) {
  const s = await getSettings();
  if (!s.funnel.registeredFlowEnabled) return { candidates: 0, sent: 0, disabled: true };
  if (!newsletterSendingReady()) return { candidates: 0, sent: 0, held: true }; // marketing goes only through Resend
  const steps = flowSteps("registered");
  if (!steps.length) return { candidates: 0, sent: 0 };
  const last = steps[steps.length - 1]!.day;
  const rows = await all<{ id: string; email: string; name: string; created_at: number }>(
    `SELECT u.id, u.email, u.name, u.created_at FROM users u
     WHERE u.role = 'user' AND u.status = 'active' AND u.marketing_opt_in = 1 AND u.email_verified_at IS NOT NULL
       AND u.created_at > ? AND u.created_at <= ?
       AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id)
     ORDER BY u.created_at LIMIT ?`,
    now - (last + 3) * DAY_MS, now - steps[0]!.day * DAY_MS, limit,
  );
  const vars = await flowVars();
  let sent = 0;
  for (const r of rows) {
    const elapsed = (now - r.created_at) / DAY_MS;
    const due = steps.filter((x) => elapsed >= x.day).pop();
    if (!due) continue;
    if (await first("SELECT 1 FROM notifications_sent WHERE user_id = ? AND kind = 'flow-registered' AND ref = ?", r.id, due.key)) continue;
    if (await hadPromoToday(r.id, now)) continue;
    if (!(await once(r.id, "flow-registered", due.key))) continue;
    const res = await sendEmail("flow-registered", r.email, stepEmailData(due, vars, r.name), r.id);
    if (res.status === "sent" || res.status === "logged") sent++;
  }
  return { candidates: rows.length, sent };
}

/** Admin report: per step, how many received it, anonymous site visits from it, and enrolments after it. */
export async function flowReport(flow: FlowId) {
  const steps = flowSteps(flow);
  const kind = `flow-${flow}`;
  const out = [];
  for (const st of steps) {
    const sent = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM notifications_sent WHERE kind = ? AND ref = ?", kind, st.key))?.n ?? 0;
    const visits = (await first<{ n: number }>("SELECT COALESCE(SUM(n), 0) AS n FROM newsletter_clicks WHERE campaign_id = ?", stepTrackingId(st)))?.n ?? 0;
    const enrolled = (await first<{ n: number }>(
      `SELECT COUNT(DISTINCT n.user_id) AS n FROM notifications_sent n JOIN enrolments e ON e.user_id = n.user_id AND e.created_at >= n.sent_at
       WHERE n.kind = ? AND n.ref = ? AND NOT EXISTS (SELECT 1 FROM notifications_sent n2 WHERE n2.user_id = n.user_id AND n2.kind = ? AND n2.sent_at > n.sent_at AND n2.sent_at <= e.created_at)`,
      kind, st.key, kind,
    ))?.n ?? 0;
    out.push({ ...st, sent, visits, enrolled });
  }
  const inFlow = (await first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM users u WHERE u.role = 'user' AND u.status = 'active' AND u.marketing_opt_in = 1 AND u.email_verified_at IS NOT NULL
       AND u.created_at > ? AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id)`,
    Date.now() - ((steps[steps.length - 1]?.day ?? 0) + 1) * DAY_MS,
  ))?.n ?? 0;
  const registered = (await first<{ n: number; opted: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(marketing_opt_in), 0) AS opted FROM users WHERE role = 'user' AND status = 'active'"));
  return { steps: out, inFlow, registered: registered?.n ?? 0, optedIn: registered?.opted ?? 0 };
}

export async function setFlowEnabled(flow: FlowId, on: boolean, actorId: string) {
  const s = await getSettings();
  if (flow === "registered") await saveSetting("funnel", { ...s.funnel, registeredFlowEnabled: on }, actorId);
}

/** Whether a ?nl= id names a flow step (for anonymous visit counting). */
export function isFlowTrackingId(id: string): boolean {
  return (Object.keys(FLOWS) as FlowId[]).some((f) => flowSteps(f).some((s) => stepTrackingId(s) === id));
}
