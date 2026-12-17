import { describe, it, expect, vi } from "vitest";
vi.mock("~/lib/server/env", () => ({ getEnv: () => ({}), appUrl: (p: string) => "https://academyoflegalassistants.com" + p }));
import { renderArticle, internalPath, slugify } from "~/lib/server/insights-render";
import { markExercise, publicExercise, validateExercise, type ExerciseSpec } from "~/lib/engine/exercise";
import { phraseSimilarity, cosine, tfidf, tokens } from "~/lib/engine/text";

describe("insights renderer", () => {
  const md = [
    "## Why it matters", "Read the [qualification page](/qualification) and [the guide](https://academyoflegalassistants.com/insights/how-to-become-a-legal-assistant?x=1#top).",
    "", "<script>alert(1)</script>", "", "> [!TIP] A useful habit", "> Keep a file note.", "", "{{exercise:confidential-email}}", "",
    "```timeline", "Day 1 | Instruction | Matter opened", "```", "", "![Floor plan](image:floor-plan \"Office\")", "", "![x](https://evil.example/a.png)", "",
    "### Detail", "| Role | Task |", "|---|---|", "| Assistant | Files |", "{{unknown:thing}}", "[bad](javascript:alert(1))",
  ].join("\n");
  const r = renderArticle(md, { siteOrigins: ["https://academyoflegalassistants.com"] });
  const html = r.segments.filter((s) => s.type === "html").map((s: any) => s.html).join("");
  it("escapes raw HTML and refuses unsafe links", () => {
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("javascript:");
  });
  it("collects internal links as site paths", () => {
    expect(r.links.map((l) => l.href)).toEqual(["/qualification", "/insights/how-to-become-a-legal-assistant"]);
    expect(r.links[0].section).toBe("Why it matters");
  });
  it("produces embeds, callouts, headings and warnings", () => {
    expect(r.embeds.map((e) => e.kind)).toEqual(["exercise", "timeline", "figure"]);
    expect(html).toContain('class="ins-callout ins-callout-tip"');
    expect(r.headings.map((h) => h.id)).toEqual(["why-it-matters", "detail"]);
    expect(r.warnings.some((w) => /External image refused/.test(w))).toBe(true);
    expect(r.warnings.some((w) => /Unknown or invalid embed/.test(w))).toBe(true);
    expect(html).toContain('<th scope="row">Assistant</th>');
  });
  it("normalises paths and slugs", () => {
    expect(internalPath("/insights/x/?a=1#b")).toBe("/insights/x");
    expect(internalPath("https://other.example/x")).toBeNull();
    expect(slugify("Legal Assistant vs Paralegal: What’s the Difference?")).toBe("legal-assistant-vs-paralegal-what-s-the-difference");
  });
});

describe("editorial exercises", () => {
  const spec: ExerciseSpec = { kind: "doc-review", prompt: "Which lines are a problem?", document: { lines: [{ id: "l1", text: "Dear Sir" }, { id: "l2", text: "Client's medical history attached" }, { id: "l3", text: "Regards" }] }, issues: ["l2"], notes: { l2: "Sensitive data sent to the wrong recipient" } };
  it("validates and hides answers in the public payload", () => {
    expect(validateExercise(spec)).toEqual([]);
    const pub = JSON.stringify(publicExercise("x", null, spec));
    expect(pub).not.toContain("issues");
    expect(pub).not.toContain("Sensitive data");
  });
  it("marks deterministically and penalises wrong picks", () => {
    expect(markExercise(spec, { lines: ["l2"] })).toMatchObject({ score: 1, max: 1, correct: true });
    expect(markExercise(spec, { lines: ["l2", "l1"] }).correct).toBe(false);
    const seq: ExerciseSpec = { kind: "sequence", prompt: "Order these steps", items: [{ id: "a", text: "A" }, { id: "b", text: "B" }, { id: "c", text: "C" }] };
    expect(publicExercise("s", null, seq).kind === "sequence" && (publicExercise("s", null, seq) as any).items.map((i: any) => i.id).join("")).not.toBe("abc");
    expect(markExercise(seq, { order: ["a", "b", "c"] }).correct).toBe(true);
    expect(validateExercise({ kind: "choice", prompt: "Pick one", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], answer: "z" })).toContain("answer must be one of the option ids");
  });
});

describe("text similarity", () => {
  it("scores related phrases above unrelated ones", () => {
    expect(phraseSimilarity("legal assistant qualifications", "qualifications for legal assistants")).toBeGreaterThan(0.5);
    expect(phraseSimilarity("legal assistant qualifications", "cybersecurity in law firms")).toBeLessThan(0.1);
    expect(cosine(tfidf(tokens("managing deadlines in a law firm diary")), tfidf(tokens("diary management and deadlines")))).toBeGreaterThan(0.3);
  });
});
