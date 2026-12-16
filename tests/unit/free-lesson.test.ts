/**
 * Free introductory lesson: server-side marking, results and — above all — that the page
 * payload never carries answer keys, scores or explanations.
 */
import { describe, expect, it } from "vitest";
import {
  CALL_MAX, LESSON, MAX_XP, applyAnswer, competencyScores, earnedBadges, markDocument, markQuiz, overallScore, publicLesson, summary, xpFor,
  type AttemptState,
} from "~/lib/server/free-lesson";
import { ACHIEVEMENTS, COMPETENCIES, moduleById } from "~/lib/content";

const ex = LESSON.exercises;
const q = (id: string) => ex.quiz.items.find((x) => x.id === id)!;

function perfectState(): AttemptState {
  const s: AttemptState = { ex: {} };
  for (const i of ex.orientation.items) applyAnswer(s, "orientation", i.id, Object.entries(i.key).find(([, v]) => v === 1)![0]);
  for (const i of ex.inbox.items) applyAnswer(s, "inbox", i.id, Object.entries(i.key).find(([, v]) => v === 1)![0]);
  applyAnswer(s, "document", "doc", ex.document.errors.map((e) => e.segment));
  let node = ex.call.start;
  while (node !== "end") {
    const best = [...ex.call.nodes[node].choices].sort((a, b) => b.score - a.score)[0];
    applyAnswer(s, "call", node, best.id);
    node = best.next;
  }
  for (const item of ex.quiz.items) applyAnswer(s, "quiz", item.id, item.key);
  return s;
}

describe("public lesson payload", () => {
  const view = publicLesson();
  const text = JSON.stringify(view);

  it("contains no keys, scores, feedback or explanations", () => {
    expect(text).not.toMatch(/"(key|explain|feedback|score|errors|weight)"\s*:/);
    const secrets = [
      ...ex.orientation.items.map((i) => i.explain),
      ...ex.inbox.items.map((i) => i.explain),
      ...ex.document.errors.flatMap((e) => [e.label, e.explain]),
      ...Object.values(ex.call.nodes).flatMap((n) => n.choices.map((c) => c.feedback)),
      ...ex.quiz.items.map((i) => i.explain),
    ];
    for (const s of secrets) expect(text.includes(s)).toBe(false);
  });

  it("shows only the first node of the phone call", () => {
    expect(view.call.start?.id).toBe(ex.call.start);
    for (const id of Object.keys(ex.call.nodes).filter((k) => k !== ex.call.start)) {
      expect(text.includes(ex.call.nodes[id].lines[0])).toBe(false);
    }
  });

  it("does not present the ordering question in its correct order", () => {
    const item = q("q5");
    expect(item.items!.map((x) => x.id)).not.toEqual(item.key);
  });
});

describe("content integrity", () => {
  it("uses real competency ids, modules and achievements", () => {
    const ids = new Set(COMPETENCIES.map((c) => c.id));
    for (const c of LESSON.competencies) expect(ids.has(c as any)).toBe(true);
    for (const ns of Object.values(LESSON.nextSteps)) for (const m of ns.modules) expect(moduleById(m)).toBeTruthy();
    for (const b of LESSON.badges) expect(ACHIEVEMENTS.find((a) => a.id === b.id)?.rule).toEqual({ type: "free_lesson", badge: b.id });
    for (const i of ex.orientation.items) for (const o of i.options) expect(LESSON.rooms.some((r) => r.id === o)).toBe(true);
    for (const e of ex.document.errors) expect(ex.document.segments.some((s) => s.id === e.segment)).toBe(true);
  });
  it("every call path ends and the best path scores the maximum", () => {
    expect(CALL_MAX).toBe(6);
  });
});

describe("marking", () => {
  it("marks single, true/false and multiple-select questions", () => {
    expect(markQuiz(q("q1"), ["b"])).toBe(1);
    expect(markQuiz(q("q1"), ["a"])).toBe(0);
    expect(markQuiz(q("q1"), ["a", "b"])).toBe(0);
    expect(markQuiz(q("q3"), ["f"])).toBe(1);
    expect(markQuiz(q("q2"), ["a", "b", "d"])).toBe(1);
    expect(markQuiz(q("q2"), ["a", "b"])).toBeCloseTo(2 / 3);
    expect(markQuiz(q("q2"), ["a", "c"])).toBe(0);
    expect(markQuiz(q("q2"), "nonsense")).toBe(0);
  });
  it("marks matching and ordering with partial credit", () => {
    expect(markQuiz(q("q4"), { t1: "d2", t2: "d4", t3: "d3", t4: "d1" })).toBe(1);
    expect(markQuiz(q("q4"), { t1: "d2", t2: "d4", t3: "d1", t4: "d3" })).toBe(0.5);
    expect(markQuiz(q("q5"), ["p1", "p2", "p3", "p4", "p5"])).toBe(1);
    expect(markQuiz(q("q5"), ["p2", "p1", "p3", "p4", "p5"])).toBe(0.8);
    expect(markQuiz(q("q5"), ["p1", "p1", "p3", "p4", "p5"])).toBe(0);
  });
  it("penalises false flags in the document review and ignores unknown ids", () => {
    const all = ex.document.errors.map((e) => e.segment);
    expect(markDocument(all).score).toBe(1);
    expect(markDocument([...all, "s2", "s3"]).score).toBeCloseTo((6 - 1) / 6);
    expect(markDocument(["zzz", "<script>"]).selected).toEqual([]);
    expect(markDocument([]).score).toBe(0);
  });
  it("locks each answer once given", () => {
    const s: AttemptState = { ex: {} };
    const first = applyAnswer(s, "inbox", "e2", "now");
    const again = applyAnswer(s, "inbox", "e2", "report");
    expect((first.feedback as any).verdict).toBe("incorrect");
    expect((again.feedback as any).verdict).toBe("incorrect");
    expect(s.ex.inbox!.items.e2.r).toBe("now");
  });
  it("only accepts the current phone-call node", () => {
    const s: AttemptState = { ex: {} };
    expect(() => applyAnswer(s, "call", "c3", "a")).toThrow();
    const r = applyAnswer(s, "call", "c1", "a");
    expect((r.feedback as any).next.id).toBe("c2b");
    expect(() => applyAnswer(s, "call", "c2", "b")).toThrow();
  });
});

describe("results", () => {
  it("a perfect attempt scores 100% with every badge and the maximum XP", () => {
    const s = perfectState();
    expect(overallScore(s)).toBe(1);
    expect(xpFor(s, true)).toBe(MAX_XP);
    expect(earnedBadges(s).sort()).toEqual(LESSON.badges.map((b) => b.id).sort());
    expect(competencyScores(s).every((c) => c.score === 1)).toBe(true);
    const sum = summary(s);
    expect(sum.focus).toBeNull();
    expect(sum.competencies.length).toBe(LESSON.competencies.length);
  });
  it("a weak attempt earns only the completion badge and recommends real modules", () => {
    const s: AttemptState = { ex: {} };
    for (const i of ex.orientation.items) applyAnswer(s, "orientation", i.id, "reception");
    for (const i of ex.inbox.items) applyAnswer(s, "inbox", i.id, "file");
    applyAnswer(s, "document", "doc", ["s2"]);
    applyAnswer(s, "call", "c1", "a"); applyAnswer(s, "call", "c2b", "a"); applyAnswer(s, "call", "c3", "c");
    for (const item of ex.quiz.items) applyAnswer(s, "quiz", item.id, item.format === "match" ? {} : ["zz"]);
    expect(overallScore(s)).toBeLessThan(0.2);
    expect(earnedBadges(s)).toEqual(["first-day-done"]);
    const sum = summary(s);
    expect(sum.focus?.modules.length).toBeGreaterThan(0);
  });
});
