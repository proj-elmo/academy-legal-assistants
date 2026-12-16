/**
 * Content integrity: every activity and simulation task must be fully solvable (a perfect
 * response scores 1.0), every question must be markable by its own key, and exam and
 * assessment pools must be large enough for the configured paper sizes.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { markQuestion, scoreActivity, scoreSimTask, maxBranchScore } from "~/lib/engine/scoring";
import { DEFAULT_SETTINGS } from "~/lib/server/settings";

const ROOT = join(__dirname, "../../content");
const MOD = join(ROOT, "course/acla/modules");
const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const modules = readdirSync(MOD).filter((d) => /^m\d\d$/.test(d)).sort();

function bestPath(nodes: Record<string, any>, start: string): number[] {
  const path: number[] = [];
  let cur = start;
  for (let guard = 0; guard < 50; guard++) {
    const n = nodes[cur];
    if (!n || n.end || !n.choices?.length) break;
    let bi = 0, bv = -Infinity;
    n.choices.forEach((c: any, i: number) => {
      const v = c.score + maxBranchScore(nodes, c.next);
      if (v > bv) { bv = v; bi = i; }
    });
    path.push(bi);
    cur = n.choices[bi].next;
  }
  return path;
}

function perfectActivity(a: any): any {
  switch (a.kind) {
    case "match": return { pairs: Object.fromEntries(a.pairs.map((_: unknown, i: number) => [i, i])) };
    case "sequence": case "prioritise": return { order: a.items.map((_: unknown, i: number) => i) };
    case "classify": return { assign: Object.fromEntries(a.items.map((it: any, i: number) => [i, it.category])) };
    case "spot-error": return { selected: a.segments.flatMap((s: any, i: number) => (s.error ? [i] : [])) };
    case "compare": return { selected: a.rows.flatMap((r: any, i: number) => (r.changed ? [i] : [])) };
    case "fill-blank": return { blanks: Object.fromEntries(a.blanks.map((b: any) => [b.id, b.answer])) };
    case "branching": return { path: bestPath(a.nodes, a.start) };
    case "email-compose": return { picks: a.parts.map((p: any) => p.options.flatMap((o: any, i: number) => (o.correct ? [i] : [])).slice(0, p.multi ? undefined : 1)) };
    case "decision-tree": return a.scenarios?.length ? { outcomes: a.scenarios.map((s: any) => s.expected) } : { explored: true };
  }
  throw new Error("unknown activity kind " + a.kind);
}

function perfectTask(t: any): any {
  switch (t.kind) {
    case "prioritise": case "sequence": return { order: t.items.map((_: unknown, i: number) => i) };
    case "select": return { selected: t.options.flatMap((o: any, i: number) => (o.correct ? [i] : [])) };
    case "choose": return { choice: t.options.findIndex((o: any) => o.correct) };
    case "classify": return { assign: Object.fromEntries(t.items.map((it: any, i: number) => [i, it.category])) };
    case "proofread": return { selected: t.segments.flatMap((g: any, i: number) => (g.error ? [i] : [])) };
    case "fields": return { values: Object.fromEntries(t.fields.map((f: any, i: number) => [i, f.answer])) };
    case "schedule": return { slots: Object.fromEntries(t.items.map((it: any, i: number) => [i, it.best])) };
    case "reconcile": return { actions: Object.fromEntries(t.entries.map((e: any, i: number) => [i, e.answer])) };
    case "compose": return { picks: t.parts.map((p: any) => p.options.flatMap((o: any, i: number) => (o.correct ? [i] : [])).slice(0, p.multi ? undefined : 1)) };
    case "branching": return { path: bestPath(t.nodes, t.start) };
  }
  throw new Error("unknown task kind " + t.kind);
}

function activitiesIn(block: any): any[] {
  if (!block || typeof block !== "object") return [];
  const out: any[] = [];
  if (block.type === "activity" && block.activity) out.push(block.activity);
  else if (block.type === "activity" && block.kind) out.push(block);
  return out;
}

describe("lesson activities are solvable", () => {
  for (const m of modules) {
    const dir = join(MOD, m, "lessons");
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
      const lesson = readJson(join(dir, f));
      const acts = (lesson.blocks ?? []).flatMap(activitiesIn);
      for (const a of acts) {
        it(`${lesson.id} ${a.id ?? a.kind}`, () => expect(scoreActivity(a, perfectActivity(a))).toBe(1));
      }
    }
  }
});

describe("questions are markable by their own keys", () => {
  for (const m of modules) {
    it(m, () => {
      const qs = readJson(join(MOD, m, "questions.json"));
      const list = Array.isArray(qs) ? qs : qs.questions;
      for (const q of list) {
        const resp = q.format === "fill" ? [q.answer[0]] : q.answer;
        expect(markQuestion(q, resp), q.id).toBe(true);
      }
    });
  }
});

describe("pools support configured paper sizes", () => {
  it("each module assessment pool can fill a paper", () => {
    for (const m of modules) {
      const qs = readJson(join(MOD, m, "questions.json"));
      const list = Array.isArray(qs) ? qs : qs.questions;
      expect(list.filter((q: any) => q.pools.includes("assessment")).length, m).toBeGreaterThanOrEqual(DEFAULT_SETTINGS.assessment.moduleQuestionCount);
    }
  });
  it("exam pool can fill the final examination", () => {
    let n = 0;
    for (const m of modules) {
      const qs = readJson(join(MOD, m, "questions.json"));
      n += (Array.isArray(qs) ? qs : qs.questions).filter((q: any) => q.pools.includes("exam")).length;
    }
    expect(n).toBeGreaterThanOrEqual(DEFAULT_SETTINGS.assessment.examQuestionCount * 2);
  });
});

describe("simulations are solvable", () => {
  const dir = join(ROOT, "simulations");
  const files = existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith(".json")) : [];
  it("has at least 40 simulations including certification simulations", () => {
    expect(files.length).toBeGreaterThanOrEqual(40);
    expect(files.map((f) => readJson(join(dir, f))).filter((s) => s.certification).length).toBeGreaterThanOrEqual(6);
  });
  for (const f of files) {
    const sim = readJson(join(dir, f));
    for (const t of sim.tasks) {
      it(`${sim.id} ${t.id}`, () => expect(scoreSimTask(t, perfectTask(t))).toBe(1));
    }
  }
});
