import type { AstroCookies } from "astro";
import lessonFile from "../../../content/free/first-day.json";
import { ACHIEVEMENTS, COMPETENCIES, moduleById } from "../content";
import { lis } from "../engine/scoring";
import { all, first, parseJson, run } from "./db";
import { newId } from "./crypto";
import { isProduction } from "./env";
import { track } from "./analytics";

/**
 * "Your First Day at a Law Firm": the free, anonymous introductory lesson.
 *
 * The content file holds every answer key. Only `publicLesson()` reaches the browser, and it
 * strips keys, scores and explanations. Each response is marked here, once, and the result
 * (with its explanation) is returned only after the learner has committed to an answer.
 * Attempts live in `free_lesson_attempts`, identified by an HttpOnly cookie, and are claimed
 * by the account that signs in from the same browser.
 */

// ------------------------------------------------------------ content types

type Key = Record<string, number>;
interface OptItem { id: string; competency: string; prompt: string; options: string[]; key: Key; explain: string }
interface MailItem { id: string; competency: string; from: string; fromAddress: string; time: string; flag?: string; subject: string; body: string[]; key: Key; explain: string }
interface Segment { id: string; text: string; block: string }
interface DocError { segment: string; competency: string; label: string; explain: string }
interface Choice { id: string; text: string; score: number; next: string; feedback: string }
interface CallNode { competency: string; speaker: string; lines: string[]; choices: Choice[] }
interface QuizOpt { id: string; text: string }
interface QuizItem {
  id: string; competency: string; format: "single" | "multi" | "truefalse" | "match" | "order"; prompt: string; explain: string;
  options?: QuizOpt[]; left?: QuizOpt[]; right?: QuizOpt[]; items?: QuizOpt[]; key: string[] | Record<string, string>;
}
interface Room { id: string; label: string; x: number; y: number; w: number; h: number; you?: boolean; summary: string; people: { name: string; role: string; goTo: string }[]; insight: string }
interface ExBase { title: string; weight: number; xp: number; intro: string }
export interface FreeLesson {
  id: string; version: string; title: string; summary: string; estimatedMinutes: number; note: string;
  firm: { name: string; short: string; city: string; tagline: string; domain: string; description: string };
  competencies: string[];
  nextSteps: Record<string, { modules: string[]; tip: string }>;
  badges: { id: string; rule: { kind: string; min?: number; exercise?: string } }[];
  scenes: { id: string; clock: string; title: string; story: string[] }[];
  rooms: Room[];
  exercises: {
    orientation: ExBase & { items: OptItem[] };
    inbox: ExBase & { actions: { id: string; label: string; hint: string }[]; items: MailItem[] };
    document: ExBase & { matterSheet: [string, string][]; segments: Segment[]; errors: DocError[] };
    call: ExBase & { caller: string; start: string; nodes: Record<string, CallNode> };
    quiz: ExBase & { items: QuizItem[] };
  };
}

export const LESSON = lessonFile as unknown as FreeLesson;
export const FREE_COOKIE = "ala_free";
export const FREE_LESSON_ID = LESSON.id;
export const EXERCISES = ["orientation", "inbox", "document", "call", "quiz"] as const;
export type ExerciseId = (typeof EXERCISES)[number];
export const COMPLETION_XP = 40;
export const MAX_XP = EXERCISES.reduce((a, e) => a + LESSON.exercises[e].xp, COMPLETION_XP);

// ------------------------------------------------------------ attempt state

export interface ItemResult { r: unknown; c: number }
export interface ExerciseState { items: Record<string, ItemResult>; path?: { node: string; choice: string }[]; done?: boolean; score?: number }
export interface AttemptState { ex: Partial<Record<ExerciseId, ExerciseState>>; badges?: string[] }
export interface AttemptRow { id: string; lesson: string; visitor: string | null; user_id: string | null; state_json: string; xp: number; score: number | null; started_at: number; updated_at: number; completed_at: number | null; claimed_at: number | null; campaign_id?: string | null; campaign_variant?: string | null }

const clamp01 = (x: number) => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));
const round2 = (x: number) => Math.round(x * 100) / 100;

// ------------------------------------------------------------ public view (no keys)

const roomLabel = (id: string) => LESSON.rooms.find((r) => r.id === id)?.label ?? id;

function publicNode(id: string) {
  const n = LESSON.exercises.call.nodes[id];
  if (!n) return null;
  return { id, speaker: n.speaker, lines: n.lines, choices: n.choices.map((c) => ({ id: c.id, text: c.text })) };
}

/** Everything the page needs to render the lesson, with every key, score and explanation removed. */
export function publicLesson() {
  const ex = LESSON.exercises;
  return {
    id: LESSON.id, title: LESSON.title, summary: LESSON.summary, estimatedMinutes: LESSON.estimatedMinutes, note: LESSON.note,
    firm: LESSON.firm, scenes: LESSON.scenes, rooms: LESSON.rooms, maxXp: MAX_XP, completionXp: COMPLETION_XP,
    xp: Object.fromEntries(EXERCISES.map((e) => [e, ex[e].xp])) as Record<ExerciseId, number>,
    orientation: { title: ex.orientation.title, intro: ex.orientation.intro, items: ex.orientation.items.map((i) => ({ id: i.id, prompt: i.prompt, options: i.options.map((o) => ({ id: o, label: roomLabel(o) })) })) },
    inbox: {
      title: ex.inbox.title, intro: ex.inbox.intro, actions: ex.inbox.actions,
      items: ex.inbox.items.map((i) => ({ id: i.id, from: i.from, fromAddress: i.fromAddress, time: i.time, flag: i.flag ?? null, subject: i.subject, body: i.body })),
    },
    document: { title: ex.document.title, intro: ex.document.intro, matterSheet: ex.document.matterSheet, segments: ex.document.segments, errorCount: ex.document.errors.length },
    call: { title: ex.call.title, intro: ex.call.intro, caller: ex.call.caller, start: publicNode(ex.call.start) },
    quiz: {
      title: ex.quiz.title, intro: ex.quiz.intro,
      items: ex.quiz.items.map((q) => ({ id: q.id, format: q.format, prompt: q.prompt, options: q.options, left: q.left, right: q.right, items: q.items })),
    },
  };
}
export type PublicLesson = ReturnType<typeof publicLesson>;

// ------------------------------------------------------------ marking (pure)

export const verdict = (c: number) => (c >= 0.999 ? "correct" : c > 0 ? "partial" : "incorrect");
const bestOf = (k: Key) => Object.entries(k).filter(([, v]) => v >= 0.999).map(([id]) => id);

function strArr(x: unknown, max = 12): string[] {
  return Array.isArray(x) ? x.slice(0, max).map((v) => String(v).slice(0, 40)) : [];
}

export function markOption(item: { key: Key }, response: unknown): number {
  return clamp01(item.key[String(response)] ?? 0);
}

export function markQuiz(q: QuizItem, response: unknown): number {
  switch (q.format) {
    case "single":
    case "truefalse": {
      const r = strArr(response);
      return r.length === 1 && (q.key as string[]).includes(r[0]) ? 1 : 0;
    }
    case "multi": {
      const key = new Set(q.key as string[]);
      const sel = new Set(strArr(response).filter((id) => q.options?.some((o) => o.id === id)));
      let hit = 0, wrong = 0;
      sel.forEach((id) => (key.has(id) ? hit++ : wrong++));
      return clamp01((hit - wrong) / key.size);
    }
    case "match": {
      const key = q.key as Record<string, string>;
      const r = response && typeof response === "object" && !Array.isArray(response) ? (response as Record<string, unknown>) : {};
      const ids = Object.keys(key);
      return clamp01(ids.filter((id) => String(r[id] ?? "") === key[id]).length / ids.length);
    }
    case "order": {
      const key = q.key as string[];
      const r = strArr(response);
      if (r.length !== key.length || new Set(r).size !== key.length || r.some((id) => !key.includes(id))) return 0;
      return clamp01(lis(r.map((id) => key.indexOf(id))) / key.length);
    }
  }
  return 0;
}

/** Document review: (hits − 0.5 × false flags) / errors. */
export function markDocument(response: unknown) {
  const d = LESSON.exercises.document;
  const valid = new Set(d.segments.map((s) => s.id));
  const sel = new Set(strArr(response, 40).filter((id) => valid.has(id)));
  const targets = new Set(d.errors.map((e) => e.segment));
  let hits = 0, wrong = 0;
  sel.forEach((id) => (targets.has(id) ? hits++ : wrong++));
  return { selected: [...sel], hits, wrong, score: clamp01((hits - 0.5 * wrong) / targets.size) };
}

function maxFrom(nodeId: string): number {
  const n = LESSON.exercises.call.nodes[nodeId];
  if (!n) return 0;
  return Math.max(...n.choices.map((c) => c.score + maxFrom(c.next)));
}
export const CALL_MAX = maxFrom(LESSON.exercises.call.start);

function callScore(path: { node: string; choice: string }[]) {
  const nodes = LESSON.exercises.call.nodes;
  const sum = path.reduce((a, p) => a + (nodes[p.node]?.choices.find((c) => c.id === p.choice)?.score ?? 0), 0);
  return clamp01(sum / CALL_MAX);
}
const nodeBest = (n: CallNode) => Math.max(...n.choices.map((c) => c.score)) || 1;

/** Feedback returned after an item has been answered (and when rebuilding a resumed attempt). */
export function itemFeedback(ex: ExerciseId, itemId: string, res: ItemResult) {
  const L = LESSON.exercises;
  const base = { item: itemId, credit: round2(res.c), verdict: verdict(res.c), response: res.r };
  if (ex === "orientation") {
    const i = L.orientation.items.find((x) => x.id === itemId)!;
    return { ...base, explain: i.explain, best: bestOf(i.key), bestLabel: bestOf(i.key).map(roomLabel).join(", ") };
  }
  if (ex === "inbox") {
    const i = L.inbox.items.find((x) => x.id === itemId)!;
    const best = bestOf(i.key);
    return { ...base, explain: i.explain, best, bestLabel: best.map((b) => L.inbox.actions.find((a) => a.id === b)?.label ?? b).join(", ") };
  }
  if (ex === "quiz") {
    const q = L.quiz.items.find((x) => x.id === itemId)!;
    return { ...base, explain: q.explain, key: q.key };
  }
  return base;
}

function documentFeedback(res: ItemResult) {
  const d = LESSON.exercises.document;
  const sel = new Set(res.r as string[]);
  return {
    credit: round2(res.c), verdict: verdict(res.c), selected: [...sel],
    errors: d.errors.map((e) => ({ segment: e.segment, label: e.label, explain: e.explain, found: sel.has(e.segment) })),
    falseFlags: [...sel].filter((id) => !d.errors.some((e) => e.segment === id)),
  };
}

function callStepFeedback(step: { node: string; choice: string }) {
  const n = LESSON.exercises.call.nodes[step.node];
  const c = n?.choices.find((x) => x.id === step.choice);
  if (!n || !c) return null;
  const credit = c.score / nodeBest(n);
  return { node: step.node, choice: c.id, choiceText: c.text, credit: round2(credit), verdict: verdict(credit), feedback: c.feedback, next: c.next === "end" ? null : publicNode(c.next) };
}

/** Rebuilds everything the browser needs to resume: answered items with their feedback. */
export function resumeView(state: AttemptState) {
  const out: Record<string, unknown> = {};
  for (const ex of EXERCISES) {
    const s = state.ex[ex];
    if (!s) continue;
    if (ex === "document") out.document = s.items.doc ? { done: true, score: s.score, result: documentFeedback(s.items.doc) } : null;
    else if (ex === "call") out.call = { done: !!s.done, score: s.score, steps: (s.path ?? []).map(callStepFeedback).filter(Boolean) };
    else out[ex] = { done: !!s.done, score: s.score, items: Object.fromEntries(Object.entries(s.items).map(([id, r]) => [id, itemFeedback(ex, id, r)])) };
  }
  return out;
}

function itemsFor(ex: ExerciseId): string[] {
  const L = LESSON.exercises;
  if (ex === "orientation") return L.orientation.items.map((i) => i.id);
  if (ex === "inbox") return L.inbox.items.map((i) => i.id);
  if (ex === "quiz") return L.quiz.items.map((i) => i.id);
  return [];
}

export class FreeLessonError extends Error {}

/**
 * Marks one response and mutates `state`. Items are answered once: a repeat returns the stored
 * result. Returns the feedback for the browser and whether the exercise has just been completed.
 */
export function applyAnswer(state: AttemptState, ex: ExerciseId, itemId: string, response: unknown) {
  const L = LESSON.exercises;
  const s: ExerciseState = (state.ex[ex] ??= { items: {} });
  const wasDone = !!s.done;
  let feedback: unknown;

  if (ex === "document") {
    if (!s.items.doc) {
      const m = markDocument(response);
      s.items.doc = { r: m.selected, c: m.score };
      s.score = round2(m.score);
      s.done = true;
    }
    feedback = documentFeedback(s.items.doc);
  } else if (ex === "call") {
    s.path ??= [];
    const expected = s.path.length ? L.call.nodes[s.path[s.path.length - 1].node]?.choices.find((c) => c.id === s.path![s.path!.length - 1].choice)?.next : L.call.start;
    const prior = s.path.find((p) => p.node === itemId);
    if (prior) feedback = callStepFeedback(prior);
    else {
      if (s.done || itemId !== expected) throw new FreeLessonError("That part of the call has already moved on.");
      const node = L.call.nodes[itemId];
      const choice = node?.choices.find((c) => c.id === String(response));
      if (!choice) throw new FreeLessonError("Choose one of the options.");
      s.path.push({ node: itemId, choice: choice.id });
      if (choice.next === "end") { s.done = true; s.score = round2(callScore(s.path)); }
      feedback = callStepFeedback({ node: itemId, choice: choice.id });
    }
  } else {
    const ids = itemsFor(ex);
    if (!ids.includes(itemId)) throw new FreeLessonError("Unknown question.");
    if (!s.items[itemId]) {
      let c = 0;
      let r: unknown = response;
      if (ex === "quiz") {
        const q = L.quiz.items.find((x) => x.id === itemId)!;
        if (q.format === "match") {
          const src = response && typeof response === "object" && !Array.isArray(response) ? (response as Record<string, unknown>) : {};
          r = Object.fromEntries((q.left ?? []).map((l) => [l.id, String(src[l.id] ?? "").slice(0, 20)]));
        } else r = strArr(response);
        c = markQuiz(q, r);
      } else {
        const item = (ex === "orientation" ? L.orientation.items : L.inbox.items).find((x) => x.id === itemId)!;
        r = String(response ?? "").slice(0, 20);
        c = markOption(item, r);
      }
      s.items[itemId] = { r, c };
    }
    feedback = itemFeedback(ex, itemId, s.items[itemId]);
    if (ids.every((id) => s.items[id])) {
      s.done = true;
      s.score = round2(ids.reduce((a, id) => a + s.items[id].c, 0) / ids.length);
    }
  }
  return { feedback, exerciseDone: !!s.done, justCompleted: !wasDone && !!s.done, exerciseScore: s.score ?? null };
}

// ------------------------------------------------------------ results

export interface CompetencyScore { id: string; label: string; short: string; score: number; evidence: number }

/** Per-competency mean credit across every marked item, in the lesson's competency order. */
export function competencyScores(state: AttemptState): CompetencyScore[] {
  const L = LESSON.exercises;
  const acc: Record<string, { s: number; n: number }> = {};
  const add = (id: string, c: number) => { (acc[id] ??= { s: 0, n: 0 }); acc[id].s += clamp01(c); acc[id].n += 1; };
  for (const i of L.orientation.items) { const r = state.ex.orientation?.items[i.id]; if (r) add(i.competency, r.c); }
  for (const i of L.inbox.items) { const r = state.ex.inbox?.items[i.id]; if (r) add(i.competency, r.c); }
  for (const q of L.quiz.items) { const r = state.ex.quiz?.items[q.id]; if (r) add(q.competency, r.c); }
  const doc = state.ex.document?.items.doc;
  if (doc) {
    const sel = new Set(doc.r as string[]);
    for (const e of L.document.errors) add(e.competency, sel.has(e.segment) ? 1 : 0);
    const wrong = [...sel].filter((id) => !L.document.errors.some((e) => e.segment === id)).length;
    for (let k = 0; k < wrong; k++) add("documents", 0); // false flags count against accuracy
  }
  for (const p of state.ex.call?.path ?? []) {
    const n = L.call.nodes[p.node];
    const c = n?.choices.find((x) => x.id === p.choice);
    if (n && c) add(n.competency, c.score / nodeBest(n));
  }
  return LESSON.competencies.filter((id) => acc[id]).map((id) => {
    const meta = COMPETENCIES.find((c) => c.id === id) as { label?: string; short?: string } | undefined;
    return { id, label: meta?.label ?? id, short: meta?.short ?? meta?.label ?? id, score: round2(acc[id].s / acc[id].n), evidence: acc[id].n };
  });
}

export function overallScore(state: AttemptState): number {
  const L = LESSON.exercises;
  const totalW = EXERCISES.reduce((a, e) => a + L[e].weight, 0);
  return round2(EXERCISES.reduce((a, e) => a + (state.ex[e]?.score ?? 0) * L[e].weight, 0) / totalW);
}

export function xpFor(state: AttemptState, completed: boolean): number {
  const L = LESSON.exercises;
  return EXERCISES.reduce((a, e) => a + Math.round((state.ex[e]?.done ? state.ex[e]!.score ?? 0 : 0) * L[e].xp), completed ? COMPLETION_XP : 0);
}

export function earnedBadges(state: AttemptState): string[] {
  const overall = overallScore(state);
  const doc = state.ex.document?.items.doc;
  const docAll = !!doc && LESSON.exercises.document.errors.every((e) => (doc.r as string[]).includes(e.segment));
  return LESSON.badges.filter((b) => {
    switch (b.rule.kind) {
      case "complete": return true;
      case "overall": return overall >= (b.rule.min ?? 1);
      case "document-all": return docAll;
      case "exercise": return (state.ex[b.rule.exercise as ExerciseId]?.score ?? 0) >= (b.rule.min ?? 1) - 1e-9;
      default: return false;
    }
  }).map((b) => b.id);
}

export function badgeDefs(ids: string[]) {
  return LESSON.badges.map((b) => {
    const a = ACHIEVEMENTS.find((x) => x.id === b.id);
    return { id: b.id, title: a?.title ?? b.id, description: a?.description ?? "", category: a?.category ?? "Progress", tier: a?.tier ?? "bronze", icon: a?.icon ?? "star", earned: ids.includes(b.id) };
  });
}

function nextStepsFor(comps: CompetencyScore[]) {
  const sorted = [...comps].sort((a, b) => a.score - b.score || b.evidence - a.evidence);
  return sorted.map((c) => {
    const ns = LESSON.nextSteps[c.id];
    return {
      competency: c.id, label: c.label, score: c.score, tip: ns?.tip ?? "",
      modules: (ns?.modules ?? []).map((m) => moduleById(m)).filter(Boolean).map((m) => ({ id: m!.id, number: m!.number, title: m!.title, slug: m!.slug })),
    };
  });
}

/** The summary shown to everyone at the end of the lesson. */
export function summary(state: AttemptState) {
  const comps = competencyScores(state);
  const badges = state.badges ?? earnedBadges(state);
  const strengths = [...comps].sort((a, b) => b.score - a.score || b.evidence - a.evidence);
  const steps = nextStepsFor(comps);
  return {
    score: overallScore(state), xp: xpFor(state, true), maxXp: MAX_XP, competencies: comps, badges: badgeDefs(badges),
    strength: strengths[0] ? { id: strengths[0].id, label: strengths[0].label, score: strengths[0].score } : null,
    focus: steps[0] && steps[0].score < 1 ? steps[0] : null,
  };
}

/** The full report for signed-in learners: per-exercise breakdown, item review and next steps. */
export function fullReport(state: AttemptState) {
  const L = LESSON.exercises;
  const exercises = EXERCISES.map((e) => ({ id: e, title: L[e].title, score: state.ex[e]?.score ?? 0, xp: Math.round((state.ex[e]?.score ?? 0) * L[e].xp), maxXp: L[e].xp }));
  const orientation = L.orientation.items.map((i) => {
    const r = state.ex.orientation?.items[i.id];
    return { prompt: i.prompt, answer: r ? roomLabel(String(r.r)) : "—", best: bestOf(i.key).map(roomLabel).join(", "), verdict: verdict(r?.c ?? 0), explain: i.explain };
  });
  const inbox = L.inbox.items.map((i) => {
    const r = state.ex.inbox?.items[i.id];
    const label = (id: string) => L.inbox.actions.find((a) => a.id === id)?.label ?? id;
    return { prompt: i.subject, from: i.from, answer: r ? label(String(r.r)) : "—", best: bestOf(i.key).map(label).join(", "), verdict: verdict(r?.c ?? 0), explain: i.explain };
  });
  const doc = state.ex.document?.items.doc ? documentFeedback(state.ex.document.items.doc) : null;
  const call = (state.ex.call?.path ?? []).map(callStepFeedback).filter(Boolean).map((s) => ({ choiceText: s!.choiceText, verdict: s!.verdict, feedback: s!.feedback, prompt: LESSON.exercises.call.nodes[s!.node].lines.join(" ") }));
  const quiz = L.quiz.items.map((q) => {
    const r = state.ex.quiz?.items[q.id];
    return { prompt: q.prompt, verdict: verdict(r?.c ?? 0), credit: round2(r?.c ?? 0), explain: q.explain };
  });
  return { ...summary(state), exercises, review: { orientation, inbox, document: doc, call, quiz }, nextSteps: nextStepsFor(competencyScores(state)) };
}

// ------------------------------------------------------------ persistence

export function readState(row: Pick<AttemptRow, "state_json">): AttemptState {
  const s = parseJson<AttemptState>(row.state_json, { ex: {} });
  s.ex ??= {};
  return s;
}

export async function attemptById(id: string): Promise<AttemptRow | null> {
  if (!/^fl_[A-Za-z0-9_-]{8,64}$/.test(id)) return null;
  return first<AttemptRow>("SELECT * FROM free_lesson_attempts WHERE id = ? AND lesson = ?", id, LESSON.id);
}

/** The attempt in this browser's cookie, if it is anonymous or belongs to `userId`. */
export async function currentAttempt(cookies: AstroCookies, userId: string | null): Promise<AttemptRow | null> {
  const id = cookies.get(FREE_COOKIE)?.value;
  if (!id) return null;
  const row = await attemptById(id);
  if (!row) return null;
  if (row.user_id && row.user_id !== userId) return null;
  return row;
}

export function setAttemptCookie(cookies: AstroCookies, id: string) {
  cookies.set(FREE_COOKIE, id, { path: "/", httpOnly: true, sameSite: "lax", secure: isProduction(), maxAge: 60 * 60 * 24 * 30 });
}

/** `campaign`: the campaign page the lesson was begun from, if any (reported in the campaign funnel). */
export async function createAttempt(cookies: AstroCookies, userId: string | null, visitor: string, campaign?: { campaignId: string; variant: string } | null): Promise<AttemptRow> {
  const t = Date.now();
  const id = newId("fl_");
  await run(
    "INSERT INTO free_lesson_attempts (id, lesson, visitor, user_id, state_json, xp, score, started_at, updated_at, campaign_id, campaign_variant) VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?)",
    id, LESSON.id, visitor || null, userId, JSON.stringify({ ex: {} }), t, t, campaign?.campaignId ?? null, campaign?.variant ?? null,
  );
  setAttemptCookie(cookies, id);
  return (await attemptById(id))!;
}

export async function saveState(row: AttemptRow, state: AttemptState) {
  const t = Date.now();
  await run("UPDATE free_lesson_attempts SET state_json = ?, xp = ?, updated_at = ? WHERE id = ?", JSON.stringify(state), xpFor(state, !!row.completed_at), t, row.id);
}

export const allDone = (state: AttemptState) => EXERCISES.every((e) => state.ex[e]?.done);

/** Completes the attempt (idempotent) and, for a signed-in learner, settles XP and achievements. */
export async function completeAttempt(row: AttemptRow, state: AttemptState, opts: { userId: string | null; visitor: string }) {
  if (!allDone(state)) throw new FreeLessonError("Finish every part of the lesson first.");
  if (!row.completed_at) {
    state.badges = earnedBadges(state);
    const score = overallScore(state);
    const xp = xpFor(state, true);
    const t = Date.now();
    const r = await run(
      "UPDATE free_lesson_attempts SET state_json = ?, xp = ?, score = ?, completed_at = ?, updated_at = ? WHERE id = ? AND completed_at IS NULL",
      JSON.stringify(state), xp, score, t, t, row.id,
    );
    if (r.meta.changes) {
      row.completed_at = t; row.xp = xp; row.score = score;
      await track("free_lesson_complete", { path: "/first-day", userId: opts.userId, visitor: opts.visitor, props: { score, xp } });
      if (row.user_id) await settle(row.user_id, xp);
    }
  }
  return summary(state);
}

async function settle(userId: string, xp: number) {
  // Imported lazily: the learning engine is heavy and not needed for anonymous visitors.
  const { awardXp, evaluateAchievements } = await import("./learning");
  await awardXp(userId, "free-lesson", LESSON.id, xp);
  await evaluateAchievements(userId).catch(() => []);
}

/**
 * Called after a successful sign-in or registration: attaches this browser's anonymous attempt
 * to the account, awards its XP once (unique per lesson) and unlocks achievements.
 */
export async function claimFreeAttempt(cookies: AstroCookies, userId: string, visitor: string): Promise<boolean> {
  try {
    const id = cookies.get(FREE_COOKIE)?.value;
    if (!id) return false;
    const row = await attemptById(id);
    if (!row || row.user_id) return false;
    const t = Date.now();
    const r = await run("UPDATE free_lesson_attempts SET user_id = ?, claimed_at = ?, updated_at = ? WHERE id = ? AND user_id IS NULL", userId, t, t, row.id);
    if (!r.meta.changes) return false;
    if (row.completed_at) await settle(userId, row.xp);
    if (row.campaign_id) await (await import("./campaigns")).joinFromAttempt(userId, row);
    await track("free_lesson_claimed", { path: "/auth/verify", userId, visitor, props: { completed: !!row.completed_at, xp: row.xp, score: row.score } });
    return true;
  } catch (e) {
    console.error("free lesson claim failed", e);
    return false;
  }
}

/** The learner's best completed attempt (or latest unfinished one) for results and the dashboard. */
export async function attemptForUser(userId: string): Promise<AttemptRow | null> {
  const rows = await all<AttemptRow>(
    "SELECT * FROM free_lesson_attempts WHERE user_id = ? AND lesson = ? ORDER BY (completed_at IS NOT NULL) DESC, score DESC, updated_at DESC LIMIT 1",
    userId, LESSON.id,
  );
  return rows[0] ?? null;
}
