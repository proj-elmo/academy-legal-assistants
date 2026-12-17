/**
 * Original research: survey definitions, anonymous response collection and aggregate-only
 * reporting. Surveys hold closed questions only (single choice, multiple choice, scale) so no
 * free-text personal data can be collected. Responses store answers, consent time, a hashed IP
 * (for rate limiting) and an optional partner code, never a name or email.
 */
import { all, first, run } from "./db";
import { newId } from "./crypto";
import { audit } from "./security";

export const RESEARCH_STATUSES = ["planning", "collecting", "closed", "analysing", "published", "abandoned"] as const;
export type ResearchStatus = (typeof RESEARCH_STATUSES)[number];
/** Allowed lifecycle moves. */
export const RESEARCH_NEXT: Record<ResearchStatus, ResearchStatus[]> = {
  planning: ["collecting", "abandoned"],
  collecting: ["closed", "abandoned"],
  closed: ["collecting", "analysing", "abandoned"],
  analysing: ["published", "closed", "abandoned"],
  published: [],
  abandoned: ["planning"],
};
/** Breakdowns with fewer responses than this are suppressed in every view. */
export const SUPPRESS_BELOW = 10;

export interface SurveyOption { id: string; label: string }
export type SurveyQuestion =
  | { id: string; type: "single" | "multiple"; prompt: string; options: SurveyOption[]; required?: boolean }
  | { id: string; type: "scale"; prompt: string; min: number; max: number; minLabel?: string; maxLabel?: string; required?: boolean };
export interface Survey { intro?: string; questions: SurveyQuestion[] }

export interface ProjectRow {
  id: string; title: string; summary: string | null; methodology: string | null; survey_json: string | null; min_responses: number;
  status: ResearchStatus; article_id: string | null; opens_at: number | null; closes_at: number | null; created_by: string | null; created_at: number; updated_at: number;
}

const QID = /^[a-z0-9][a-z0-9-]{0,40}$/;
/** Prompts that ask for identifying details are refused even as closed questions. */
const PII = /\b(e-?mail|phone|telephone|mobile number|post ?code|home address|full name|your name|surname|date of birth|national insurance|employee number|ip address)\b/i;

export function validateSurvey(input: unknown): { survey: Survey | null; errors: string[] } {
  const errors: string[] = [];
  const s = input as Partial<Survey>;
  if (!s || typeof s !== "object" || !Array.isArray(s.questions)) return { survey: null, errors: ['The survey must be an object with a "questions" array.'] };
  if (!s.questions.length) errors.push("Add at least one question.");
  if (s.questions.length > 40) errors.push("At most 40 questions.");
  const ids = new Set<string>();
  const out: SurveyQuestion[] = [];
  s.questions.forEach((q: any, i: number) => {
    const at = `Question ${i + 1}`;
    if (!q || typeof q !== "object") { errors.push(`${at}: not an object.`); return; }
    if (!QID.test(String(q.id ?? ""))) errors.push(`${at}: id must be lower-case letters, digits and hyphens.`);
    else if (ids.has(q.id)) errors.push(`${at}: duplicate id ${q.id}.`);
    ids.add(q.id);
    const prompt = String(q.prompt ?? "").trim();
    if (prompt.length < 5 || prompt.length > 300) errors.push(`${at}: prompt must be 5–300 characters.`);
    if (PII.test(prompt)) errors.push(`${at}: questions must not ask for identifying details (name, email, phone, address…).`);
    if (q.type === "single" || q.type === "multiple") {
      const opts: SurveyOption[] = Array.isArray(q.options) ? q.options : [];
      if (opts.length < 2 || opts.length > 20) errors.push(`${at}: give 2–20 options.`);
      const oids = new Set<string>();
      for (const o of opts) {
        if (!o || !QID.test(String(o.id ?? "")) || !String(o.label ?? "").trim()) { errors.push(`${at}: each option needs an id and a label.`); break; }
        if (oids.has(o.id)) errors.push(`${at}: duplicate option ${o.id}.`);
        oids.add(o.id);
      }
      out.push({ id: q.id, type: q.type, prompt, options: opts.map((o) => ({ id: String(o.id), label: String(o.label).trim().slice(0, 200) })), required: q.required !== false });
    } else if (q.type === "scale") {
      const min = Number(q.min ?? 1), max = Number(q.max ?? 5);
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max > 10 || max - min < 2) errors.push(`${at}: scale needs whole-number min/max between 0 and 10, at least three points.`);
      out.push({ id: q.id, type: "scale", prompt, min, max, minLabel: q.minLabel ? String(q.minLabel).slice(0, 60) : undefined, maxLabel: q.maxLabel ? String(q.maxLabel).slice(0, 60) : undefined, required: q.required !== false });
    } else {
      errors.push(`${at}: type must be "single", "multiple" or "scale" (free-text questions are not allowed).`);
    }
  });
  return { survey: errors.length ? null : { intro: s.intro ? String(s.intro).slice(0, 1000) : undefined, questions: out }, errors };
}

/** Validate a public response against the survey. Returns cleaned answers or an error. */
export function cleanAnswers(survey: Survey, raw: Record<string, unknown>): { answers: Record<string, string | string[] | number> } | { error: string } {
  const answers: Record<string, string | string[] | number> = {};
  for (const q of survey.questions) {
    const v = raw[q.id];
    const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
    if (empty) { if (q.required !== false) return { error: `Please answer: ${q.prompt}` }; continue; }
    if (q.type === "single") {
      const s = String(Array.isArray(v) ? v[0] : v);
      if (!q.options.some((o) => o.id === s)) return { error: "Unknown option" };
      answers[q.id] = s;
    } else if (q.type === "multiple") {
      const list = [...new Set((Array.isArray(v) ? v : [v]).map(String))];
      if (list.some((x) => !q.options.some((o) => o.id === x))) return { error: "Unknown option" };
      answers[q.id] = list;
    } else if (q.type === "scale") {
      const n = Number(Array.isArray(v) ? v[0] : v);
      if (!Number.isInteger(n) || n < q.min || n > q.max) return { error: "Answer out of range" };
      answers[q.id] = n;
    }
  }
  return { answers };
}

export const getProject = (id: string) => first<ProjectRow>("SELECT * FROM research_projects WHERE id = ?", id);
export const surveyOf = (p: ProjectRow): Survey | null => { try { return validateSurvey(JSON.parse(p.survey_json ?? "null")).survey; } catch { return null; } };

export function isOpen(p: ProjectRow, now = Date.now()) {
  return p.status === "collecting" && (!p.opens_at || p.opens_at <= now) && (!p.closes_at || p.closes_at > now) && !!surveyOf(p);
}

export async function createProject(title: string, actorId: string) {
  const id = newId("rsp_");
  const t = Date.now();
  await run("INSERT INTO research_projects (id, title, status, min_responses, created_by, created_at, updated_at) VALUES (?, ?, 'planning', 100, ?, ?, ?)", id, title, actorId, t, t);
  await audit(actorId, "research.created", id, { title });
  return id;
}

export interface QuestionAggregate {
  id: string; prompt: string; type: string; respondents: number; suppressed: boolean;
  rows: { label: string; count: number; pct: number }[]; mean?: number;
}

/**
 * Counts and percentages only. A question answered by fewer than SUPPRESS_BELOW respondents is
 * suppressed entirely; individual responses are never shown.
 */
export async function aggregate(p: ProjectRow): Promise<{ total: number; questions: QuestionAggregate[]; partners: { code: string; count: number }[]; partnersSuppressed: number }> {
  const survey = surveyOf(p);
  const rows = await all<{ answers_json: string; partner_code: string | null }>("SELECT answers_json, partner_code FROM research_responses WHERE project_id = ?", p.id);
  const total = rows.length;
  const parsed = rows.map((r) => { try { return JSON.parse(r.answers_json) as Record<string, unknown>; } catch { return {}; } });
  const questions: QuestionAggregate[] = (survey?.questions ?? []).map((q) => {
    const vals = parsed.map((a) => a[q.id]).filter((v) => v !== undefined && v !== null);
    const respondents = vals.length;
    const suppressed = respondents < SUPPRESS_BELOW;
    const pct = (n: number) => (respondents ? Math.round((n / respondents) * 1000) / 10 : 0);
    if (suppressed) return { id: q.id, prompt: q.prompt, type: q.type, respondents, suppressed, rows: [] };
    if (q.type === "scale") {
      const counts = new Map<number, number>();
      let sum = 0;
      for (const v of vals) { const n = Number(v); counts.set(n, (counts.get(n) ?? 0) + 1); sum += n; }
      const rowsOut = [];
      for (let k = q.min; k <= q.max; k++) rowsOut.push({ label: `${k}${k === q.min && q.minLabel ? ` (${q.minLabel})` : k === q.max && q.maxLabel ? ` (${q.maxLabel})` : ""}`, count: counts.get(k) ?? 0, pct: pct(counts.get(k) ?? 0) });
      return { id: q.id, prompt: q.prompt, type: q.type, respondents, suppressed, rows: rowsOut, mean: Math.round((sum / respondents) * 100) / 100 };
    }
    const counts = new Map<string, number>();
    for (const v of vals) for (const x of Array.isArray(v) ? v : [v]) counts.set(String(x), (counts.get(String(x)) ?? 0) + 1);
    return { id: q.id, prompt: q.prompt, type: q.type, respondents, suppressed, rows: q.options.map((o) => ({ label: o.label, count: counts.get(o.id) ?? 0, pct: pct(counts.get(o.id) ?? 0) })) };
  });
  const byCode = new Map<string, number>();
  for (const r of rows) if (r.partner_code) byCode.set(r.partner_code, (byCode.get(r.partner_code) ?? 0) + 1);
  const partners = [...byCode].filter(([, n]) => n >= SUPPRESS_BELOW).map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count);
  return { total, questions, partners, partnersSuppressed: [...byCode.values()].filter((n) => n < SUPPRESS_BELOW).length };
}
