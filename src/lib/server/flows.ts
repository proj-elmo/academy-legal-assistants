/**
 * Automated email flows (marketing). Each flow starts from a numbered series of Markdown files in
 * content/email/flows/<flow>/, written and agreed in conversation and deployed with the site. The admin
 * can edit any step (day, subject, preheader, body), switch it off, or add steps; those edits are kept in
 * the flow_steps table and take precedence over the files ("Reset to original" removes an edit).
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
/** A step as the admin sees it: where it comes from, and whether it is switched on. */
export interface AdminStep extends FlowStep { enabled: boolean; source: "file" | "edited" | "custom"; original: FlowStep | null; updatedAt: number | null }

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

interface StepRow { flow: string; key: string; day: number; subject: string; preheader: string | null; body: string; enabled: number; custom: number; updated_at: number }

/** Every step of a flow, files merged with admin edits and additions, including steps switched off. */
export async function adminSteps(flow: FlowId): Promise<AdminStep[]> {
  const files = flowSteps(flow);
  const rows = await all<StepRow>("SELECT * FROM flow_steps WHERE flow = ?", flow);
  const out: AdminStep[] = files.map((f) => {
    const r = rows.find((x) => x.key === f.key);
    return r
      ? { flow, key: f.key, day: r.day, subject: r.subject, preheader: r.preheader, body: r.body, enabled: !!r.enabled, source: "edited" as const, original: f, updatedAt: r.updated_at }
      : { ...f, enabled: true, source: "file" as const, original: f, updatedAt: null };
  });
  for (const r of rows) if (!files.some((f) => f.key === r.key)) out.push({ flow, key: r.key, day: r.day, subject: r.subject, preheader: r.preheader, body: r.body, enabled: !!r.enabled, source: "custom", original: null, updatedAt: r.updated_at });
  return out.sort((a, b) => a.day - b.day || a.key.localeCompare(b.key));
}

/** The steps that are sent: switched on, in day order. */
export async function liveSteps(flow: FlowId): Promise<FlowStep[]> {
  return (await adminSteps(flow)).filter((s) => s.enabled);
}

export class StepInputError extends Error {}

/** Check an edited step: day, lengths, known placeholders, and no two live steps on the same day. */
export async function validateStep(flow: FlowId, key: string, input: { day: unknown; subject: unknown; preheader: unknown; body: unknown; enabled: boolean }) {
  const day = Number(input.day);
  if (!Number.isInteger(day) || day < 1 || day > 365) throw new StepInputError("The day must be a whole number from 1 to 365 (days after registration).");
  const subject = String(input.subject ?? "").trim();
  if (!subject) throw new StepInputError("Enter a subject.");
  if (subject.length > 150) throw new StepInputError("The subject can be up to 150 characters.");
  const preheader = String(input.preheader ?? "").trim();
  if (preheader.length > 200) throw new StepInputError("The preheader can be up to 200 characters.");
  const body = String(input.body ?? "").replace(/\r\n/g, "\n").trim();
  if (!body) throw new StepInputError("Enter the email body.");
  if (body.length > 6000) throw new StepInputError("The body can be up to 6,000 characters.");
  const unknown = [...new Set([...(subject + preheader + body).matchAll(/\{\{\s*([a-zA-Z]+)\s*\}\}/g)].map((m) => m[1]!).filter((k) => !(FLOW_VAR_KEYS as readonly string[]).includes(k)))];
  if (unknown.length) throw new StepInputError(`Unknown placeholder${unknown.length > 1 ? "s" : ""}: ${unknown.map((k) => `{{${k}}}`).join(", ")}. The placeholders you can use are listed under the body.`);
  if (input.enabled) {
    const clash = (await adminSteps(flow)).find((s) => s.enabled && s.key !== key && s.day === day);
    if (clash) throw new StepInputError(`Day ${day} already has a step ("${clash.subject}"). Each day can have one step; move one of them to another day.`);
  }
  return { day, subject, preheader: preheader || null, body };
}

export async function saveStep(flow: FlowId, key: string, input: { day: unknown; subject: unknown; preheader: unknown; body: unknown; enabled: boolean }, actorId: string) {
  const all0 = await adminSteps(flow);
  const existing = all0.find((s) => s.key === key);
  if (!existing) throw new StepInputError("Step not found.");
  const v = await validateStep(flow, key, input);
  await run(
    `INSERT INTO flow_steps (flow, key, day, subject, preheader, body, enabled, custom, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(flow, key) DO UPDATE SET day = excluded.day, subject = excluded.subject, preheader = excluded.preheader, body = excluded.body, enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    flow, key, v.day, v.subject, v.preheader, v.body, input.enabled ? 1 : 0, existing.source === "custom" ? 1 : 0, actorId, Date.now(),
  );
  return { before: { day: existing.day, subject: existing.subject, enabled: existing.enabled }, after: { day: v.day, subject: v.subject, enabled: input.enabled } };
}

export async function addStep(flow: FlowId, input: { day: unknown; subject: unknown; preheader: unknown; body: unknown }, actorId: string): Promise<string> {
  const v = await validateStep(flow, "", { ...input, enabled: true });
  const slug = v.subject.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "step";
  let key = `custom-${slug}`;
  for (let i = 2; (await adminSteps(flow)).some((s) => s.key === key); i++) key = `custom-${slug}-${i}`;
  await run("INSERT INTO flow_steps (flow, key, day, subject, preheader, body, enabled, custom, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?)",
    flow, key, v.day, v.subject, v.preheader, v.body, actorId, Date.now());
  return key;
}

/** Reset an edited step to its file version, or delete an added step. */
export async function resetStep(flow: FlowId, key: string): Promise<"reset" | "deleted" | null> {
  const st = (await adminSteps(flow)).find((s) => s.key === key);
  if (!st || st.source === "file") return null;
  if (st.source === "edited" && st.original) {
    const clash = (await adminSteps(flow)).find((s) => s.enabled && s.key !== key && s.day === st.original!.day);
    if (clash) throw new StepInputError(`The original day ${st.original.day} is now used by "${clash.subject}". Move that step first.`);
  }
  await run("DELETE FROM flow_steps WHERE flow = ? AND key = ?", flow, key);
  return st.source === "custom" ? "deleted" : "reset";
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
  const steps = await liveSteps("registered");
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
  const steps = await adminSteps(flow);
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
    Date.now() - ((steps.filter((x) => x.enabled).pop()?.day ?? 0) + 1) * DAY_MS,
  ))?.n ?? 0;
  const registered = (await first<{ n: number; opted: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(marketing_opt_in), 0) AS opted FROM users WHERE role = 'user' AND status = 'active'"));
  return { steps: out, inFlow, registered: registered?.n ?? 0, optedIn: registered?.opted ?? 0 };
}

export async function setFlowEnabled(flow: FlowId, on: boolean, actorId: string) {
  const s = await getSettings();
  if (flow === "registered") await saveSetting("funnel", { ...s.funnel, registeredFlowEnabled: on }, actorId);
}

/** Whether a ?nl= id names a flow step (for anonymous visit counting). */
export async function isFlowTrackingId(id: string): Promise<boolean> {
  for (const f of Object.keys(FLOWS) as FlowId[]) if ((await adminSteps(f)).some((s) => stepTrackingId(s) === id)) return true;
  return false;
}
