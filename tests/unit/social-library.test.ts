import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import library from "../../content/social/library.json";
import walks from "../../content/social/walkthroughs.json";
import captures from "../../content/social/walkthrough-captures.json";
import { FLOW_VAR_KEYS } from "~/lib/server/flows";
import { CONTENT_TYPES, PLATFORMS, SCREENS, formatsFor, walkthroughTopics } from "~/lib/server/social";

const angles = library.angles as { id: string; type: string; link: string; cta: string; caption: string; short: string; slides: Record<string, unknown>[]; hashtags: string[] }[];

describe("social copy library", () => {
  it("has unique ids and known content types", () => {
    expect(new Set(angles.map((a) => a.id)).size).toBe(angles.length);
    for (const a of angles) expect(Object.keys(CONTENT_TYPES), a.id).toContain(a.type);
  });
  it("uses only known placeholders and types no prices", () => {
    for (const a of angles) {
      const text = JSON.stringify(a);
      for (const m of text.matchAll(/\{\{\s*([a-zA-Z]+)\s*\}\}/g)) expect(FLOW_VAR_KEYS, `${a.id}: {{${m[1]}}}`).toContain(m[1]);
      expect(text, a.id).not.toMatch(/£\s?\d/);
      expect(text, a.id).not.toMatch(/!|—/);
    }
  });
  it("refers only to screenshots that exist", () => {
    for (const a of angles) for (const s of a.slides) {
      if (!s.screen) continue;
      expect(Object.keys(SCREENS), `${a.id}: ${s.screen}`).toContain(s.screen);
      expect(existsSync(`public/social/screens/${s.screen}.jpg`), String(s.screen)).toBe(true);
    }
  });
  it("starts each angle with a cover and keeps captions within the shortest platform limit for the short line", () => {
    for (const a of angles) {
      expect(a.slides[0]?.kind, a.id).toBe("cover");
      expect(a.short.length, a.id).toBeLessThan(200);
      expect(a.link.startsWith("/"), a.id).toBe(true);
    }
  });
  it("never describes certification as regulated or promises work", () => {
    for (const a of angles) {
      const t = JSON.stringify(a).toLowerCase();
      expect(t).not.toMatch(/(?<!not )guarantee(d|s)? (a )?(job|work|employment|interview)|is a regulated|accredited|testimonial/);
    }
  });
  it("gives every platform at least one format", () => {
    for (const p of Object.keys(PLATFORMS)) expect(formatsFor(p).length).toBeGreaterThan(0);
  });

  it("has a current capture for every walkthrough, with images on disk", () => {
    expect(walkthroughTopics().map((w) => w.id)).toEqual(walks.walkthroughs.map((w) => w.id));
    for (const w of walks.walkthroughs) {
      const cap = (captures as Record<string, { steps: { img: string }[] }>)[w.id]!;
      for (const s of cap.steps) expect(existsSync(`public${s.img}`), s.img).toBe(true);
      for (const s of w.steps) expect(s.caption, `${w.id}/${s.id}`).not.toMatch(/!|—|£\s?\d/);
    }
  });

  it("marks three to six key steps in every walkthrough for the short clip", () => {
    for (const w of walks.walkthroughs) {
      const n = (w.steps as { short?: boolean }[]).filter((s) => s.short).length;
      expect(n, w.id).toBeGreaterThanOrEqual(3);
      expect(n, w.id).toBeLessThanOrEqual(6);
    }
  });
});
