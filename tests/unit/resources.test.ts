import { describe, expect, it } from "vitest";
import { ASSET_SIZES, ASSET_VARIANTS, defaultResources, libraryIssues, priceTokens, renderResourceText } from "~/lib/server/resources";
import { DEFAULT_SETTINGS } from "~/lib/server/settings";
import { claimIssues } from "~/lib/engine/commission";

const lib = defaultResources();
const vars = { code: "JSMITH7K", origin: "https://academy.example", settings: DEFAULT_SETTINGS };

describe("marketing resource library", () => {
  it("has unique, stable ids", () => {
    const ids = lib.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^res-[a-z0-9-]+$/);
  });

  it("contains no prohibited claims, before or after rendering", () => {
    expect(libraryIssues()).toEqual([]);
    for (const r of lib) if (r.body) expect(claimIssues(renderResourceText(r.body, vars)), r.id).toEqual([]);
  });

  it("carries disclosure wording on every piece of copy meant for publication", () => {
    const published = lib.filter((r) => r.body && ["caption", "email", "newsletter"].includes(r.category));
    expect(published.length).toBeGreaterThanOrEqual(8);
    for (const r of published) expect(r.body!, r.id).toMatch(/#ad|affiliate link|may earn a commission/i);
  });

  it("describes certification as a private credential and never as regulated", () => {
    const all = lib.map((r) => r.body ?? "").join("\n");
    expect(all).toMatch(/private professional credential/);
    expect(all).not.toMatch(/\bis (a )?regulated\b/i);
    for (const r of lib.filter((x) => x.category === "description" && /certification/i.test(x.title))) expect(r.body).toMatch(/private professional credential/);
  });

  it("never stores prices: they come from settings at render time", () => {
    for (const r of lib) expect(r.body ?? "", r.id).not.toMatch(/£\s?\d/);
    const p = priceTokens(DEFAULT_SETTINGS);
    const faq = lib.find((r) => r.id === "res-faq-cost")!;
    const out = renderResourceText(faq.body!, vars);
    expect(out).toContain(p.certification);
    expect(out).toContain(p.complete);
    expect(out).not.toMatch(/\{\{/);
  });

  it("fills referral links with the reader's code and destination", () => {
    const out = renderResourceText("A {{link}} B {{link:/first-day}} C {{code}}", vars);
    expect(out).toBe("A https://academy.example/r/JSMITH7K B https://academy.example/r/JSMITH7K?to=%2Ffirst-day C JSMITH7K");
    expect(renderResourceText("{{unknown}}", vars)).toBe("{{unknown}}");
  });

  it("lists a generated graphic for every size and variant", () => {
    for (const s of ASSET_SIZES) for (const v of ASSET_VARIANTS) {
      expect(lib.some((r) => r.path === `/partner-assets/${s.id}-${v.id}.svg` && r.width === s.width && r.height === s.height)).toBe(true);
    }
  });
});
