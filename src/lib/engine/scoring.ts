/**
 * Deterministic, rule-based marking. Pure functions shared by the browser (instant
 * feedback for ungraded practice) and the server (authoritative marking). No AI.
 */
import type { Question } from "../content/types";

export type QuestionResponse = string[]; // option ids; for match "a:x"; for fill the typed text

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.]+$/, "");

export function markQuestion(q: Pick<Question, "format" | "answer">, response: QuestionResponse | undefined | null): boolean {
  if (!response || !Array.isArray(response) || response.length === 0) return false;
  switch (q.format) {
    case "mcq":
    case "tf":
      return response.length === 1 && response[0] === q.answer[0];
    case "msq": {
      const a = new Set(q.answer);
      const r = new Set(response);
      return a.size === r.size && [...a].every((x) => r.has(x));
    }
    case "order":
      return response.length === q.answer.length && response.every((x, i) => x === q.answer[i]);
    case "match": {
      const a = new Set(q.answer);
      const r = new Set(response);
      return a.size === r.size && [...a].every((x) => r.has(x));
    }
    case "fill":
      return q.answer.some((x) => norm(x) === norm(response[0] ?? ""));
    default:
      return false;
  }
}

/** Length of the longest increasing subsequence — used for sequence partial credit. */
export function lis(arr: number[]): number {
  const tails: number[] = [];
  for (const x of arr) {
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = x;
  }
  return tails.length;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));

/** order: indexes (into the model list) in the order the learner placed them. */
export function scoreSequence(order: number[], n: number): number {
  if (!Array.isArray(order) || order.length !== n || new Set(order).size !== n) return 0;
  return clamp01(lis(order) / n);
}

export function scorePrioritise(order: number[], n: number, mustBeTop = 0): number {
  if (!Array.isArray(order) || order.length !== n || new Set(order).size !== n) return 0;
  if (n < 2) return 1;
  let s = 0;
  order.forEach((modelIdx, pos) => (s += 1 - Math.abs(modelIdx - pos) / (n - 1)));
  let score = s / n;
  if (mustBeTop > 0) {
    const top = new Set(order.slice(0, mustBeTop));
    for (let i = 0; i < mustBeTop; i++) if (!top.has(i)) { score = Math.min(score, 0.5); break; }
  }
  return clamp01(score);
}

/** Selecting error/changed items: (hits − 0.5 × false flags) / total. */
export function scoreFlags(selected: number[], isTarget: boolean[], penalty = 0.5): number {
  const total = isTarget.filter(Boolean).length;
  if (!total) return 1;
  const sel = new Set(selected);
  let hit = 0, wrong = 0;
  sel.forEach((i) => (isTarget[i] ? hit++ : wrong++));
  return clamp01((hit - penalty * wrong) / total);
}

/** select-all-that-apply: (correct picks − wrong picks) / number correct. */
export function scoreSelect(selected: number[], correct: boolean[]): number {
  return scoreFlags(selected, correct, 1);
}

export function proportion(answers: (string | number | undefined)[], expected: (string | number)[]): number {
  if (!expected.length) return 1;
  let ok = 0;
  expected.forEach((e, i) => (answers[i] === e ? ok++ : 0));
  return clamp01(ok / expected.length);
}

interface BranchNode { text: string; end?: boolean; choices?: { next: string; score: number }[] }
export function maxBranchScore(nodes: Record<string, BranchNode>, start: string): number {
  const memo = new Map<string, number>();
  const visit = (id: string, depth: number): number => {
    if (depth > 40) return 0;
    if (memo.has(id)) return memo.get(id)!;
    const n = nodes[id];
    if (!n || n.end || !n.choices?.length) return 0;
    const best = Math.max(...n.choices.map((c) => c.score + visit(c.next, depth + 1)));
    memo.set(id, best);
    return best;
  };
  return visit(start, 0);
}

/** path: choice indexes taken from the start node. */
export function scoreBranching(nodes: Record<string, BranchNode>, start: string, path: number[]): { score: number; endNode: string | null } {
  const max = maxBranchScore(nodes, start);
  let cur = start, got = 0;
  for (const ci of path ?? []) {
    const n = nodes[cur];
    const c = n?.choices?.[ci];
    if (!c) break;
    got += c.score;
    cur = c.next;
  }
  const ended = !!nodes[cur]?.end;
  return { score: max ? clamp01(got / max) * (ended ? 1 : 0.5) : ended ? 1 : 0, endNode: ended ? cur : null };
}

interface ComposePart { multi?: boolean; options: { correct: boolean }[] }
/** picks[partIndex] = chosen option indexes. */
export function scoreCompose(parts: ComposePart[], picks: number[][]): number {
  if (!parts.length) return 1;
  let s = 0;
  parts.forEach((p, i) => {
    const chosen = picks?.[i] ?? [];
    if (p.multi) s += scoreSelect(chosen, p.options.map((o) => !!o.correct));
    else s += chosen.length === 1 && p.options[chosen[0]]?.correct ? 1 : 0;
  });
  return clamp01(s / parts.length);
}

// ---------------------------------------------------------------- lesson activities

export function scoreActivity(a: any, r: any): number {
  try {
    switch (a.kind) {
      case "match": {
        // r.pairs[leftIndex] = rightIndex (right items are the model pairs' rights)
        const n = a.pairs.length;
        return proportion(Array.from({ length: n }, (_, i) => r?.pairs?.[i]), Array.from({ length: n }, (_, i) => i));
      }
      case "sequence":
        return scoreSequence(r?.order, a.items.length);
      case "prioritise":
        return scorePrioritise(r?.order, a.items.length, a.mustBeTop ?? 0);
      case "classify":
        return proportion(a.items.map((_: unknown, i: number) => r?.assign?.[i]), a.items.map((it: any) => it.category));
      case "spot-error":
        return scoreFlags(r?.selected ?? [], a.segments.map((s: any) => !!s.error));
      case "compare":
        return scoreFlags(r?.selected ?? [], a.rows.map((x: any) => !!x.changed));
      case "fill-blank":
        return proportion(a.blanks.map((b: any) => r?.blanks?.[b.id]), a.blanks.map((b: any) => b.answer));
      case "branching":
        return scoreBranching(a.nodes, a.start, r?.path ?? []).score;
      case "email-compose":
        return scoreCompose(a.parts, r?.picks ?? []);
      case "decision-tree": {
        const sc = a.scenarios ?? [];
        if (!sc.length) return r?.explored ? 1 : 0;
        return proportion(sc.map((_: unknown, i: number) => r?.outcomes?.[i]), sc.map((s: any) => s.expected));
      }
      default:
        return 0;
    }
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------- simulation tasks

export function scoreSimTask(t: any, r: any): number {
  try {
    switch (t.kind) {
      case "prioritise":
        return scorePrioritise(r?.order, t.items.length, t.mustBeTop ?? 0);
      case "sequence":
        return scoreSequence(r?.order, t.items.length);
      case "select":
        return scoreSelect(r?.selected ?? [], t.options.map((o: any) => !!o.correct));
      case "choose":
        return t.options[r?.choice]?.correct ? 1 : 0;
      case "classify":
        return proportion(t.items.map((_: unknown, i: number) => r?.assign?.[i]), t.items.map((it: any) => it.category));
      case "proofread":
        return scoreFlags(r?.selected ?? [], t.segments.map((g: any) => !!g.error));
      case "fields":
        return proportion(t.fields.map((_: unknown, i: number) => r?.values?.[i]), t.fields.map((f: any) => f.answer));
      case "schedule": {
        const n = t.items.length;
        if (!n) return 1;
        let s = 0;
        t.items.forEach((it: any, i: number) => {
          const v = r?.slots?.[i];
          if (v === it.best) s += 1;
          else if (it.valid.includes(v)) s += 0.7;
        });
        return clamp01(s / n);
      }
      case "reconcile":
        return proportion(t.entries.map((_: unknown, i: number) => r?.actions?.[i]), t.entries.map((e: any) => e.answer));
      case "compose":
        return scoreCompose(t.parts, r?.picks ?? []);
      case "branching":
        return scoreBranching(t.nodes, t.start, r?.path ?? []).score;
      default:
        return 0;
    }
  } catch {
    return 0;
  }
}

export function weightedScore(tasks: { weight: number }[], scores: number[]): number {
  const tw = tasks.reduce((a, t) => a + (t.weight || 1), 0);
  if (!tw) return 0;
  return clamp01(tasks.reduce((a, t, i) => a + (t.weight || 1) * (scores[i] ?? 0), 0) / tw);
}
