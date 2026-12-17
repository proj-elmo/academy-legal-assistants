/**
 * Editorial exercises embedded in Insights articles with {{exercise:<id>}}.
 * The full spec (answers, feedback) stays on the server. `publicExercise` produces what the
 * browser may see; `markExercise` marks a response deterministically.
 */
import { hashSeed, prng, shuffle } from "../server/crypto";

export type ExerciseKind = "choice" | "multi" | "sequence" | "sort" | "doc-review";
export const EXERCISE_KINDS: ExerciseKind[] = ["choice", "multi", "sequence", "sort", "doc-review"];

interface Opt { id: string; text: string }
export interface ChoiceSpec { kind: "choice"; prompt: string; context?: string; options: Opt[]; answer: string; feedback?: Record<string, string>; explanation?: string }
export interface MultiSpec { kind: "multi"; prompt: string; context?: string; options: Opt[]; answers: string[]; feedback?: Record<string, string>; explanation?: string }
/** `items` are listed in the correct order. */
export interface SequenceSpec { kind: "sequence"; prompt: string; context?: string; items: Opt[]; explanation?: string }
export interface SortSpec { kind: "sort"; prompt: string; context?: string; buckets: Opt[]; items: (Opt & { bucket: string })[]; explanation?: string }
/** The reader selects the lines that contain a problem. */
export interface DocReviewSpec { kind: "doc-review"; prompt: string; document: { title?: string; meta?: string; lines: Opt[] }; issues: string[]; notes?: Record<string, string>; explanation?: string }
export type ExerciseSpec = ChoiceSpec | MultiSpec | SequenceSpec | SortSpec | DocReviewSpec;

export type PublicExercise =
  | { id: string; kind: "choice" | "multi"; title?: string; prompt: string; context?: string; options: Opt[]; pick?: number }
  | { id: string; kind: "sequence"; title?: string; prompt: string; context?: string; items: Opt[] }
  | { id: string; kind: "sort"; title?: string; prompt: string; context?: string; buckets: Opt[]; items: Opt[] }
  | { id: string; kind: "doc-review"; title?: string; prompt: string; document: { title?: string; meta?: string; lines: Opt[] }; pick: number };

export interface MarkResult {
  score: number;          // 0..max
  max: number;
  correct: boolean;       // full marks
  feedback: string;       // overall feedback
  items?: Record<string, { correct: boolean; note?: string; expected?: string }>;
  explanation?: string;
  /** The model answer, revealed after the attempt so the reader learns from it. */
  solution?: unknown;
}

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Validate a spec authored in the CMS or by an agent. Returns a list of problems (empty = valid). */
export function validateExercise(spec: unknown): string[] {
  const s = spec as Partial<ExerciseSpec> & Record<string, any>;
  const errs: string[] = [];
  if (!s || typeof s !== "object") return ["Spec must be an object"];
  if (!EXERCISE_KINDS.includes(s.kind as ExerciseKind)) errs.push(`kind must be one of ${EXERCISE_KINDS.join(", ")}`);
  if (!s.prompt || String(s.prompt).length < 5) errs.push("prompt is required");
  const ids = (xs: any[] | undefined, what: string) => {
    if (!Array.isArray(xs) || xs.length < 2) { errs.push(`${what} needs at least two entries`); return new Set<string>(); }
    const set = new Set<string>();
    for (const x of xs) {
      if (!x || !ID.test(String(x.id)) || !String(x.text ?? "").trim()) errs.push(`${what}: each entry needs an id (a-z, 0-9, -) and text`);
      else if (set.has(x.id)) errs.push(`${what}: duplicate id ${x.id}`);
      else set.add(x.id);
    }
    return set;
  };
  switch (s.kind) {
    case "choice": { const o = ids(s.options, "options"); if (!o.has(String(s.answer))) errs.push("answer must be one of the option ids"); break; }
    case "multi": { const o = ids(s.options, "options"); if (!Array.isArray(s.answers) || !s.answers.length || s.answers.some((a: string) => !o.has(a))) errs.push("answers must list option ids"); break; }
    case "sequence": ids(s.items, "items"); break;
    case "sort": {
      const b = ids(s.buckets, "buckets"); ids(s.items, "items");
      for (const it of s.items ?? []) if (!b.has(it.bucket)) errs.push(`item ${it.id}: bucket must be a bucket id`);
      break;
    }
    case "doc-review": {
      const l = ids(s.document?.lines, "document.lines");
      if (!Array.isArray(s.issues) || !s.issues.length || s.issues.some((x: string) => !l.has(x))) errs.push("issues must list line ids");
      break;
    }
  }
  return errs;
}

export function publicExercise(id: string, title: string | null | undefined, spec: ExerciseSpec): PublicExercise {
  const rnd = prng(hashSeed(id));
  const t = title ?? undefined;
  switch (spec.kind) {
    case "choice": return { id, kind: "choice", title: t, prompt: spec.prompt, context: spec.context, options: spec.options.map(({ id, text }) => ({ id, text })) };
    case "multi": return { id, kind: "multi", title: t, prompt: spec.prompt, context: spec.context, options: spec.options.map(({ id, text }) => ({ id, text })), pick: spec.answers.length };
    case "sequence": {
      let items = shuffle(spec.items.map(({ id, text }) => ({ id, text })), rnd);
      if (items.every((x, i) => x.id === spec.items[i].id)) items = [...items.slice(1), items[0]];
      return { id, kind: "sequence", title: t, prompt: spec.prompt, context: spec.context, items };
    }
    case "sort": return { id, kind: "sort", title: t, prompt: spec.prompt, context: spec.context, buckets: spec.buckets.map(({ id, text }) => ({ id, text })), items: shuffle(spec.items.map(({ id, text }) => ({ id, text })), rnd) };
    case "doc-review": return { id, kind: "doc-review", title: t, prompt: spec.prompt, document: { title: spec.document.title, meta: spec.document.meta, lines: spec.document.lines.map(({ id, text }) => ({ id, text })) }, pick: spec.issues.length };
  }
}

const pct = (score: number, max: number) => (max ? score / max : 0);
function overall(score: number, max: number): string {
  const p = pct(score, max);
  if (p === 1) return "Well judged: that is the approach a supervising solicitor would expect.";
  if (p >= 0.5) return "Partly there. Look at the points marked below before you move on.";
  return "Not quite. The notes below explain what a careful legal assistant would do instead.";
}

/** Mark a response. Unknown or malformed responses score zero rather than throwing. */
export function markExercise(spec: ExerciseSpec, response: unknown): MarkResult {
  const r = response as any;
  switch (spec.kind) {
    case "choice": {
      const pick = String(r?.choice ?? "");
      const ok = pick === spec.answer;
      const fb = spec.feedback?.[pick] ?? (ok ? "Correct." : "That is not the best response here.");
      return { score: ok ? 1 : 0, max: 1, correct: ok, feedback: fb, explanation: spec.explanation, solution: { answer: spec.answer, feedback: spec.feedback ?? {} } };
    }
    case "multi": {
      const picks = new Set<string>(Array.isArray(r?.choices) ? r.choices.map(String) : []);
      const want = new Set(spec.answers);
      const items: MarkResult["items"] = {};
      let score = 0;
      for (const o of spec.options) {
        const chosen = picks.has(o.id), right = want.has(o.id);
        if (chosen || right) items[o.id] = { correct: chosen === right, note: spec.feedback?.[o.id] };
        if (chosen && right) score++;
        if (chosen && !right) score = Math.max(0, score - 1);
      }
      const max = want.size;
      return { score, max, correct: score === max && picks.size === max, feedback: overall(score, max), items, explanation: spec.explanation, solution: { answers: spec.answers } };
    }
    case "sequence": {
      const order: string[] = Array.isArray(r?.order) ? r.order.map(String) : [];
      const items: MarkResult["items"] = {};
      let score = 0;
      spec.items.forEach((it, i) => { const ok = order[i] === it.id; if (ok) score++; items[it.id] = { correct: ok, expected: String(i + 1) }; });
      return { score, max: spec.items.length, correct: score === spec.items.length, feedback: overall(score, spec.items.length), items, explanation: spec.explanation, solution: { order: spec.items.map((x) => x.id) } };
    }
    case "sort": {
      const placed: Record<string, string> = r?.placement && typeof r.placement === "object" ? r.placement : {};
      const items: MarkResult["items"] = {};
      let score = 0;
      for (const it of spec.items) {
        const ok = placed[it.id] === it.bucket;
        if (ok) score++;
        items[it.id] = { correct: ok, expected: spec.buckets.find((b) => b.id === it.bucket)?.text };
      }
      return { score, max: spec.items.length, correct: score === spec.items.length, feedback: overall(score, spec.items.length), items, explanation: spec.explanation, solution: { placement: Object.fromEntries(spec.items.map((x) => [x.id, x.bucket])) } };
    }
    case "doc-review": {
      const picks = new Set<string>(Array.isArray(r?.lines) ? r.lines.map(String) : []);
      const want = new Set(spec.issues);
      const items: MarkResult["items"] = {};
      let score = 0;
      for (const l of spec.document.lines) {
        const chosen = picks.has(l.id), issue = want.has(l.id);
        if (chosen || issue) items[l.id] = { correct: chosen === issue, note: spec.notes?.[l.id] };
        if (chosen && issue) score++;
        if (chosen && !issue) score = Math.max(0, score - 1);
      }
      const max = want.size;
      return { score, max, correct: score === max && picks.size === max, feedback: overall(score, max), items, explanation: spec.explanation, solution: { issues: spec.issues, notes: spec.notes ?? {} } };
    }
  }
}
