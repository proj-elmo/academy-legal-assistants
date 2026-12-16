import { describe, expect, it } from "vitest";
import { lis, markQuestion, maxBranchScore, scoreActivity, scoreBranching, scoreCompose, scoreFlags, scorePrioritise, scoreSelect, scoreSequence, scoreSimTask, weightedScore } from "~/lib/engine/scoring";

describe("markQuestion", () => {
  it("marks single-answer formats exactly", () => {
    expect(markQuestion({ format: "mcq", answer: ["b"] }, ["b"])).toBe(true);
    expect(markQuestion({ format: "mcq", answer: ["b"] }, ["a"])).toBe(false);
    expect(markQuestion({ format: "mcq", answer: ["b"] }, ["b", "a"])).toBe(false);
    expect(markQuestion({ format: "tf", answer: ["true"] }, ["true"])).toBe(true);
  });
  it("requires the exact set for multi-select and match", () => {
    expect(markQuestion({ format: "msq", answer: ["a", "c"] }, ["c", "a"])).toBe(true);
    expect(markQuestion({ format: "msq", answer: ["a", "c"] }, ["a"])).toBe(false);
    expect(markQuestion({ format: "msq", answer: ["a", "c"] }, ["a", "b", "c"])).toBe(false);
    expect(markQuestion({ format: "match", answer: ["1:a", "2:b"] }, ["2:b", "1:a"])).toBe(true);
  });
  it("requires order for order questions", () => {
    expect(markQuestion({ format: "order", answer: ["a", "b", "c"] }, ["a", "b", "c"])).toBe(true);
    expect(markQuestion({ format: "order", answer: ["a", "b", "c"] }, ["b", "a", "c"])).toBe(false);
  });
  it("normalises fill answers (case, whitespace, trailing full stop)", () => {
    expect(markQuestion({ format: "fill", answer: ["Statement of truth"] }, ["  statement   of truth. "])).toBe(true);
    expect(markQuestion({ format: "fill", answer: ["Statement of truth"] }, ["statement"])).toBe(false);
  });
  it("rejects empty or malformed responses", () => {
    expect(markQuestion({ format: "mcq", answer: ["a"] }, [])).toBe(false);
    expect(markQuestion({ format: "mcq", answer: ["a"] }, null)).toBe(false);
    expect(markQuestion({ format: "mcq", answer: ["a"] }, "a" as unknown as string[])).toBe(false);
  });
});

describe("partial-credit helpers", () => {
  it("lis", () => {
    expect(lis([0, 1, 2, 3])).toBe(4);
    expect(lis([3, 2, 1, 0])).toBe(1);
    expect(lis([1, 0, 2, 3])).toBe(3);
  });
  it("sequence rewards relative order and rejects invalid permutations", () => {
    expect(scoreSequence([0, 1, 2, 3], 4)).toBe(1);
    expect(scoreSequence([1, 0, 2, 3], 4)).toBe(0.75);
    expect(scoreSequence([0, 0, 1, 2], 4)).toBe(0);
    expect(scoreSequence([0, 1], 4)).toBe(0);
  });
  it("prioritise caps the score when a must-be-top item is missing", () => {
    expect(scorePrioritise([0, 1, 2, 3], 4)).toBe(1);
    expect(scorePrioritise([1, 0, 2, 3], 4, 1)).toBeLessThanOrEqual(0.5);
    expect(scorePrioritise([0, 2, 1, 3], 4, 1)).toBeGreaterThan(0.5);
  });
  it("flags penalise false positives, never below zero", () => {
    expect(scoreFlags([0, 2], [true, false, true])).toBe(1);
    expect(scoreFlags([0, 1], [true, false, true])).toBe(0.25);
    expect(scoreFlags([1], [true, false, true])).toBe(0);
    expect(scoreSelect([0, 1, 2], [true, false, true])).toBe(0.5);
  });
  it("branching scores relative to the best path and halves unfinished paths", () => {
    const nodes = {
      s: { text: "", choices: [{ next: "good", score: 2 }, { next: "mid", score: 1 }] },
      mid: { text: "", choices: [{ next: "end", score: 0 }] },
      good: { text: "", choices: [{ next: "end", score: 2 }] },
      end: { text: "", end: true },
    };
    expect(maxBranchScore(nodes, "s")).toBe(4);
    expect(scoreBranching(nodes, "s", [0, 0]).score).toBe(1);
    expect(scoreBranching(nodes, "s", [1, 0]).score).toBe(0.25);
    expect(scoreBranching(nodes, "s", [0]).score).toBe(0.25);
  });
  it("compose handles single and multi parts", () => {
    const parts = [{ options: [{ correct: false }, { correct: true }] }, { multi: true, options: [{ correct: true }, { correct: true }, { correct: false }] }];
    expect(scoreCompose(parts, [[1], [0, 1]])).toBe(1);
    expect(scoreCompose(parts, [[0], [0]])).toBe(0.25);
  });
  it("weighted score", () => {
    expect(weightedScore([{ weight: 1 }, { weight: 3 }], [1, 0])).toBe(0.25);
    expect(weightedScore([], [])).toBe(0);
  });
  it("never throws on hostile input", () => {
    expect(scoreActivity({ kind: "match", pairs: null }, { pairs: "x" })).toBe(0);
    expect(scoreSimTask({ kind: "choose", options: [] }, { choice: "__proto__" })).toBe(0);
    expect(scoreActivity({ kind: "nope" }, {})).toBe(0);
  });
});
