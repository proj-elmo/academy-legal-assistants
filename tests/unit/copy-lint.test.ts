import { describe, it, expect } from "vitest";
import { lintCopy, lintArticleTitle, proseOnly, repeatedSentences } from "~/lib/engine/copy-lint";

const rules = (s: string, o = {}) => lintCopy(s, o).map((f) => f.rule);

describe("copy lint", () => {
  it("flags discouraged phrases and American spellings", () => {
    const r = rules("Unlock your potential with a seamless enrollment and our world-class programs.");
    expect(r.filter((x) => x === "discouraged-phrase").length).toBe(3);
    expect(r.filter((x) => x === "american-spelling").length).toBe(2);
  });
  it("does not flag software programs or Gray's Inn", () => {
    expect(rules("Open the email program. She was called to the Bar at Gray's Inn.")).not.toContain("american-spelling");
  });
  it("flags three-fragment slogans and not-just constructions", () => {
    expect(rules("Learn. Achieve. Excel.")).toContain("triad-slogan");
    expect(rules("It's not just a course, it's a career.")).toContain("not-just");
  });
  it("flags lists of abstract nouns but not factual lists", () => {
    expect(rules("Gain knowledge, confidence and recognition.")).toContain("triad-abstract");
    expect(rules("Bring your passport, payslip and bank statement.")).not.toContain("triad-abstract");
  });
  it("respects negation in certification claims", () => {
    expect(rules("ALA certification is not a regulated qualification.")).not.toContain("terminology");
    expect(rules("Earn our accredited qualification today.")).toContain("terminology");
    expect(rules("A regulated qualification appears on the Ofqual register.")).not.toContain("terminology");
    expect(rules("Become a Certified Legal Assistant.")).toContain("terminology");
    expect(rules("Become an ALA Certified Legal Assistant.")).not.toContain("terminology");
  });
  it("lints only prose in Astro markup", () => {
    const src = `---\nconst x = "a quiet value";\nconst label = "Unlock your potential today";\n---\n<div class="center color">Seamless — study</div>`;
    const r = lintCopy(src, { kind: "markup" });
    expect(r.map((f) => f.rule)).toEqual(expect.arrayContaining(["discouraged-phrase", "em-dash"]));
    expect(r.find((f) => f.rule === "american-spelling")).toBeUndefined();
    expect(proseOnly(src, "markup").split("\n").length).toBe(src.split("\n").length);
  });
  it("checks Insights titles", () => {
    expect(lintArticleTitle("Managing deadlines: a practical system").map((f) => f.rule)).toContain("title-conjoined");
    expect(lintArticleTitle("How to manage deadlines in a law firm")).toEqual([]);
    expect(lintArticleTitle("What does a legal assistant do?")).toEqual([]);
  });
  it("finds sentences repeated across documents", () => {
    const t = "The Academy routes every enquiry through the platform.";
    expect(repeatedSentences([{ name: "a", text: t }, { name: "b", text: t }, { name: "c", text: t }])[0].docs.length).toBe(3);
  });
});
