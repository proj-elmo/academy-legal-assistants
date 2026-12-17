import { describe, it, expect, vi } from "vitest";
vi.mock("~/lib/server/env", () => ({ getEnv: () => ({}), appUrl: (p: string) => "https://academyoflegalassistants.com" + p }));
import { canTransition, compactDiff, fromLondonInput, imageInfo, isExceptable, isSvgLike, lineDiff, toLondonInput, segmentsToAdminHtml } from "~/lib/server/insights-admin";
import { cleanAnswers, validateSurvey } from "~/lib/server/research";
import { matchesTopics, subscriberTopics } from "~/lib/server/newsletter";

const u8 = (...xs: number[]) => new Uint8Array(xs);
function png(w: number, h: number) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}

describe("image header parsing", () => {
  it("reads PNG dimensions", () => expect(imageInfo(png(1200, 630))).toEqual({ mime: "image/png", width: 1200, height: 630 }));
  it("reads JPEG dimensions past APP segments", () => {
    const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
    const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(imageInfo(u8(0xff, 0xd8, ...app0, ...sof))).toEqual({ mime: "image/jpeg", width: 640, height: 480 });
  });
  it("reads WebP VP8X and VP8L dimensions", () => {
    const head = (chunk: string) => [..."RIFF"].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [..."WEBP"].map((c) => c.charCodeAt(0)), [...chunk].map((c) => c.charCodeAt(0)));
    const x = new Uint8Array(30); x.set(head("VP8X")); x.set([0xff, 0x03, 0x00, 0x77, 0x02, 0x00], 24); // 1024 x 632
    expect(imageInfo(x)).toEqual({ mime: "image/webp", width: 1024, height: 632 });
    const l = new Uint8Array(30); l.set(head("VP8L")); l[20] = 0x2f;
    const bits = (100 - 1) | ((50 - 1) << 14); l.set([bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255], 21);
    expect(imageInfo(l)).toEqual({ mime: "image/webp", width: 100, height: 50 });
  });
  it("refuses SVG and unknown data", () => {
    const svg = new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>');
    expect(isSvgLike(svg)).toBe(true);
    expect(imageInfo(svg)).toBeNull();
    expect(isSvgLike(png(1, 1))).toBe(false);
  });
});

describe("line diff", () => {
  it("marks additions and deletions and keeps common lines", () => {
    const d = lineDiff("a\nb\nc\nd", "a\nc\nd\ne");
    expect(d).toEqual([{ op: " ", text: "a" }, { op: "-", text: "b" }, { op: " ", text: "c" }, { op: " ", text: "d" }, { op: "+", text: "e" }]);
  });
  it("compacts long unchanged runs", () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    const after = before.replace("line 15", "line fifteen");
    const c = compactDiff(lineDiff(before, after), 2);
    expect(c.filter((x) => x.op === "…").length).toBe(2);
    expect(c.filter((x) => x.op !== " " && x.op !== "…").map((x) => x.text)).toEqual(["line 15", "line fifteen"]);
  });
});

describe("workflow permissions", () => {
  it("lets contributors move only up to review", () => {
    expect(canTransition("contributor", "draft", "fact-check")).toBe(true);
    expect(canTransition("contributor", "review", "approved")).toBe(false);
    expect(canTransition("contributor", "published", "archived")).toBe(false);
  });
  it("never publishes through a status change", () => {
    expect(canTransition("admin", "approved", "published")).toBe(false);
    expect(canTransition("admin", "approved", "scheduled")).toBe(false);
    expect(canTransition("editor", "published", "update-required")).toBe(true);
    expect(canTransition("editor", "published", "draft")).toBe(false);
  });
  it("keeps integrity checks non-exceptable", () => {
    for (const id of ["slug", "metadata", "render", "attribution", "images", "conflicts"]) expect(isExceptable(id)).toBe(false);
    for (const id of ["sources", "inbound", "brief"]) expect(isExceptable(id)).toBe(true);
    expect(isExceptable("made-up")).toBe(false);
  });
});

describe("London datetimes", () => {
  it("round-trips summer and winter times", () => {
    expect(toLondonInput(fromLondonInput("2026-07-01T09:30"))).toBe("2026-07-01T09:30");
    expect(fromLondonInput("2026-07-01T09:30")).toBe(Date.UTC(2026, 6, 1, 8, 30));
    expect(fromLondonInput("2026-12-01T09:30")).toBe(Date.UTC(2026, 11, 1, 9, 30));
    expect(fromLondonInput("nope")).toBeNull();
  });
});

describe("research surveys", () => {
  const ok = { questions: [
    { id: "role", type: "single", prompt: "Which best describes your role?", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] },
    { id: "tools", type: "multiple", prompt: "Which tools do you use?", options: [{ id: "x", label: "X" }, { id: "y", label: "Y" }], required: false },
    { id: "conf", type: "scale", prompt: "How confident are you?", min: 1, max: 5 },
  ] };
  it("accepts closed questions and rejects free text or identifying prompts", () => {
    expect(validateSurvey(ok).errors).toEqual([]);
    expect(validateSurvey({ questions: [{ id: "n", type: "text", prompt: "Anything else?" }] }).errors.join()).toMatch(/free-text/);
    expect(validateSurvey({ questions: [{ id: "e", type: "single", prompt: "What is your email address?", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }] }).errors.join()).toMatch(/identifying/);
  });
  it("cleans answers against the survey", () => {
    const s = validateSurvey(ok).survey!;
    expect(cleanAnswers(s, { role: "a", conf: "4" })).toEqual({ answers: { role: "a", conf: 4 } });
    expect("error" in cleanAnswers(s, { role: "z", conf: 4 })).toBe(true);
    expect("error" in cleanAnswers(s, { role: "a", conf: 9 })).toBe(true);
    expect("error" in cleanAnswers(s, { conf: 3 })).toBe(true);
  });
});

describe("newsletter topics", () => {
  it("matches subscribers by topic, treating no preference as everything", () => {
    expect(subscriberTopics('{"topics":["Careers"]}')).toEqual(["careers"]);
    expect(matchesTopics('["careers"]', ["careers", "legal-technology"])).toBe(true);
    expect(matchesTopics('["research"]', ["careers"])).toBe(false);
    expect(matchesTopics(null, ["careers"])).toBe(true);
    expect(matchesTopics('["research"]', [])).toBe(true);
  });
});

describe("CMS preview html", () => {
  it("shows embeds as escaped placeholders", () => {
    const html = segmentsToAdminHtml([{ type: "html", html: "<p>Hi</p>" }, { type: "embed", kind: "exercise", id: "<x>" }]);
    expect(html).toContain("<p>Hi</p>");
    expect(html).toContain("Interactive exercise: &lt;x&gt;");
  });
});
