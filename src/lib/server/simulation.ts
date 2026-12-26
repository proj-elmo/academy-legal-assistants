import { first, parseJson, run } from "./db";
import { hashSeed, newId, prng, shuffle } from "./crypto";
import { firmById, simulationById } from "../content";
import type { Simulation } from "../content/types";
import { scoreSimTask, weightedScore } from "../engine/scoring";
import { awardXp, evaluateAchievements, XP } from "./learning";
import { addDaysToDay, londonDay } from "./time";
import { getSettings } from "./settings";
import { track } from "./analytics";

/**
 * Virtual law firm simulation engine.
 * - Procedural variation: each attempt has a seed that selects variable values, shuffles
 *   presentation order and anchors relative dates ("D+2 14:00") to real calendar dates.
 * - The browser receives the workspace and task prompts with all answer data removed.
 * - Marking is deterministic and server-side against transparent rubrics.
 */

export interface SimAttemptRow { id: string; user_id: string; sim_id: string; seed: number; status: string; answers_json: string; started_at: number; submitted_at: number | null; score: number | null; task_scores_json: string | null }

const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The simulation's "today" is the Monday of the attempt week (next Monday at weekends). */
export function baseMonday(ts: number): string {
  const day = londonDay(ts);
  const d = new Date(`${day}T12:00:00Z`).getUTCDay();
  if (d === 0) return addDaysToDay(day, 1);
  if (d === 6) return addDaysToDay(day, 2);
  return addDaysToDay(day, -(d - 1));
}

function resolveRel(rel: string, base: string): { iso: string; date: string; day: string; time: string | null } {
  const m = rel.match(/^D([+-]\d+)(?: (\d{2}:\d{2}))?$/);
  if (!m) return { iso: rel, date: rel, day: "", time: null };
  const day = addDaysToDay(base, Number(m[1]));
  const d = new Date(`${day}T12:00:00Z`);
  return { iso: `${day}${m[2] ? `T${m[2]}` : ""}`, date: `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`, day: WD[d.getUTCDay()], time: m[2] ?? null };
}

function chooseVars(sim: Simulation, seed: number): Record<string, string> {
  const rnd = prng(seed);
  const out: Record<string, string> = {};
  for (const [k, vals] of Object.entries(sim.variables ?? {})) out[k] = vals[Math.floor(rnd() * vals.length)] ?? vals[0];
  return out;
}

/** Deep-replace template tokens in every string. */
function substitute<T>(obj: T, vars: Record<string, string>, base: string): T {
  const fix = (s: string) =>
    s
      .replace(/\{\{date:(D[+-]\d+)\}\}/g, (_, r) => resolveRel(r, base).date)
      .replace(/\{\{day:(D[+-]\d+)\}\}/g, (_, r) => resolveRel(r, base).day)
      .replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] ?? m);
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return fix(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(obj) as T;
}

export function materialise(sim: Simulation, seed: number, startedAt: number): Simulation {
  const base = baseMonday(startedAt);
  return substitute(sim, chooseVars(sim, seed), base);
}

const REL_FIELDS = ["received", "start", "end", "due", "date", "modified", "at", "opened"];

function withDates(items: any[] | undefined, base: string) {
  return (items ?? []).map((it) => {
    const o: any = { ...it };
    for (const f of REL_FIELDS) if (typeof o[f] === "string" && /^D[+-]\d+/.test(o[f])) {
      const r = resolveRel(o[f], base);
      o[f] = r.iso;
      o[`${f}Label`] = r.time ? `${r.date}, ${r.time}` : r.date;
    }
    return o;
  });
}

/** Shown in place of a rubric that would give the answer away during the attempt. */
export const RUBRIC_WITHHELD = "Marked against the model answer for this task. The full marking rubric is shown in your debrief after you submit.";

/**
 * A rubric is shown while the learner works only if it does not name any of the task's option,
 * item, segment or entry ids (for example "Full marks for o2 only"). Otherwise it would reveal
 * the answer; the full rubric is still shown in the debrief.
 */
export function safeRubric(t: any): string {
  const rubric = String(t?.rubric ?? "");
  if (!rubric) return rubric;
  const ids = new Set<string>();
  for (const key of ["options", "items", "segments", "entries", "fields"]) for (const x of t?.[key] ?? []) if (x && typeof x.id === "string" && x.id) ids.add(x.id);
  for (const f of t?.fields ?? []) for (const o of f?.options ?? []) if (typeof o === "string" && o.length > 2) ids.add(o);
  for (const id of ids) {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^A-Za-z0-9_-])${esc}($|[^A-Za-z0-9_-])`).test(rubric)) return RUBRIC_WITHHELD;
  }
  return rubric;
}

/** Client-safe view: workspace with real dates and people resolved; tasks without answers. */
export function clientView(sim: Simulation, seed: number, startedAt: number) {
  const m = materialise(sim, seed, startedAt);
  const base = baseMonday(startedAt);
  const firm = firmById(sim.firm);
  const rnd = prng(seed ^ 0x9e3779b9);
  const ws = m.workspace;
  const matters = (ws.matters ?? []).map((id) => firm?.matters.find((x) => x.id === id)).filter(Boolean);
  const tasks = m.tasks.map((t) => {
    const base_ = { id: t.id, kind: t.kind, title: t.title, instructions: t.instructions, weight: t.weight, rubric: safeRubric(t) };
    switch (t.kind) {
      case "prioritise":
      case "sequence":
        return { ...base_, items: shuffle(t.items.map((i: any) => ({ id: i.id, text: i.text })), rnd) };
      case "select":
      case "choose":
        return { ...base_, options: shuffle(t.options.map((o: any) => ({ id: o.id, text: o.text })), rnd) };
      case "classify":
        return { ...base_, categories: t.categories, items: shuffle(t.items.map((i: any) => ({ id: i.id, text: i.text })), rnd) };
      case "proofread":
        return { ...base_, document: t.document, segments: t.segments.map((g: any) => ({ id: g.id, text: g.text })) };
      case "fields":
        return { ...base_, fields: t.fields.map((f: any) => ({ id: f.id, label: f.label, options: shuffle(f.options, rnd) })) };
      case "schedule":
        return { ...base_, slots: t.slots, items: t.items.map((i: any) => ({ id: i.id, text: i.text })) };
      case "reconcile":
        return { ...base_, actions: t.actions, entries: t.entries.map((e: any) => ({ id: e.id })) };
      case "compose":
        return { ...base_, to: t.to, parts: t.parts.map((p: any) => ({ label: p.label, multi: !!p.multi, options: shuffle(p.options.map((o: any, i: number) => ({ i, text: o.text })), rnd) })) };
      case "branching":
        return {
          ...base_, start: t.start,
          nodes: Object.fromEntries(Object.entries(t.nodes).map(([k, n]: [string, any]) => [k, { speaker: n.speaker, text: n.text, end: !!n.end, choices: n.choices?.map((c: any) => ({ text: c.text, next: c.next })) }])),
        };
      default:
        return base_;
    }
  });
  return {
    id: m.id, title: m.title, summary: m.summary, you: m.you, briefing: m.briefing, difficulty: m.difficulty, estimatedMinutes: m.estimatedMinutes, competencies: m.competencies,
    today: resolveRel("D+0", base).date,
    firm: firm ? { name: firm.name, kind: firm.kind, tagline: firm.tagline, description: firm.description, offices: firm.offices, conventions: firm.conventions, people: firm.people, clients: firm.clients } : null,
    workspace: {
      emails: withDates(ws.emails, base).sort((a, b) => (b.received ?? "").localeCompare(a.received ?? "")),
      documents: withDates(ws.documents, base),
      calendar: withDates(ws.calendar, base).sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "")),
      tasks: withDates(ws.tasks, base),
      matters: withDates(matters as any[], base),
      billing: withDates(ws.billing, base),
      chat: withDates(ws.chat, base),
    },
    tasks,
  };
}

// --------------------------------------------------------------- converting id-based responses to scorer format

function toScorerResponse(t: any, r: any): any {
  if (!r) return null;
  const idx = (list: any[], id: string) => list.findIndex((x) => x.id === id);
  switch (t.kind) {
    case "prioritise":
    case "sequence":
      return { order: (r.order ?? []).map((id: string) => idx(t.items, id)).filter((i: number) => i >= 0) };
    case "select":
      return { selected: (r.selected ?? []).map((id: string) => idx(t.options, id)).filter((i: number) => i >= 0) };
    case "choose":
      return { choice: idx(t.options, r.choice) };
    case "classify":
      return { assign: t.items.map((i: any) => r.assign?.[i.id]) };
    case "proofread":
      return { selected: (r.selected ?? []).map((id: string) => idx(t.segments, id)).filter((i: number) => i >= 0) };
    case "fields":
      return { values: t.fields.map((f: any) => r.values?.[f.id]) };
    case "schedule":
      return { slots: t.items.map((i: any) => r.slots?.[i.id]) };
    case "reconcile":
      return { actions: t.entries.map((e: any) => r.actions?.[e.id]) };
    case "compose":
      return { picks: r.picks ?? [] };
    case "branching":
      return { path: r.path ?? [] };
    default:
      return r;
  }
}

export function scoreSimulation(sim: Simulation, answers: Record<string, any>) {
  const scores = sim.tasks.map((t) => scoreSimTask(t, toScorerResponse(t, answers[t.id])));
  return { scores, overall: weightedScore(sim.tasks, scores) };
}

// --------------------------------------------------------------- attempts

export async function startSim(userId: string, simId: string, fresh = false): Promise<SimAttemptRow> {
  const sim = await simulationById(simId);
  if (!sim) throw new Error("Unknown simulation");
  if ((await (await import("./overrides")).disabledIds()).has(simId)) throw new Error("This simulation is temporarily unavailable");
  if (!fresh) {
    const open = await first<SimAttemptRow>("SELECT * FROM sim_attempts WHERE user_id = ? AND sim_id = ? AND status = 'in_progress' ORDER BY started_at DESC LIMIT 1", userId, simId);
    if (open) return open;
  }
  const id = newId("sa_");
  const seed = hashSeed(`${userId}|${simId}|${Date.now()}`);
  await run("INSERT INTO sim_attempts (id, user_id, sim_id, seed, status, started_at) VALUES (?, ?, ?, ?, 'in_progress', ?)", id, userId, simId, seed, Date.now());
  await track("simulation_started", { userId, props: { simId } });
  return (await first<SimAttemptRow>("SELECT * FROM sim_attempts WHERE id = ?", id))!;
}

export async function saveSimAnswers(userId: string, attemptId: string, answers: Record<string, unknown>) {
  const a = await first<SimAttemptRow>("SELECT * FROM sim_attempts WHERE id = ? AND user_id = ? AND status = 'in_progress'", attemptId, userId);
  if (!a) throw new Error("Attempt not open");
  const cur = parseJson<Record<string, unknown>>(a.answers_json, {});
  const json = JSON.stringify({ ...cur, ...answers });
  if (json.length > 60_000) throw new Error("Answer payload too large");
  await run("UPDATE sim_attempts SET answers_json = ? WHERE id = ?", json, attemptId);
}

export async function submitSim(userId: string, attemptId: string, answers?: Record<string, unknown>) {
  if (answers) await saveSimAnswers(userId, attemptId, answers);
  const a = await first<SimAttemptRow>("SELECT * FROM sim_attempts WHERE id = ? AND user_id = ?", attemptId, userId);
  if (!a) throw new Error("Not found");
  const sim = await simulationById(a.sim_id);
  if (!sim) throw new Error("Unknown simulation");
  if (a.status === "submitted") return feedback(sim, a);
  const { scores, overall } = scoreSimulation(sim, parseJson(a.answers_json, {}));
  const upd = await run("UPDATE sim_attempts SET status = 'submitted', submitted_at = ?, score = ?, task_scores_json = ? WHERE id = ? AND status = 'in_progress'", Date.now(), overall, JSON.stringify(scores), attemptId);
  if (upd.meta.changes) {
    const s = await getSettings();
    await awardXp(userId, "simulation", sim.id, XP.simulation);
    if (overall * 100 >= s.assessment.simulationPassPercent) await awardXp(userId, "simulation-pass", sim.id, XP.simulationBonus);
    if (overall >= 0.9) await awardXp(userId, "simulation-distinction", sim.id, 20);
    await track("simulation_completed", { userId, props: { simId: sim.id, score: overall } });
    await evaluateAchievements(userId);
  }
  return feedback(sim, (await first<SimAttemptRow>("SELECT * FROM sim_attempts WHERE id = ?", attemptId))!);
}

/** Post-submission feedback: scores, rubric, the learner's answers and the full model answers. */
export function feedback(sim: Simulation, a: SimAttemptRow) {
  const m = materialise(sim, a.seed, a.started_at);
  const scores = parseJson<number[]>(a.task_scores_json, []);
  return {
    score: a.score ?? 0,
    debrief: m.debrief,
    answers: parseJson<Record<string, any>>(a.answers_json, {}),
    tasks: m.tasks.map((t, i) => ({ ...t, score: scores[i] ?? 0 })),
  };
}
