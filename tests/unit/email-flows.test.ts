import { describe, it, expect } from "vitest";
import { FLOW_VAR_KEYS, fillVars, flowSteps, parseStep, stepTrackingId } from "~/lib/server/flows";
import { emailRoute } from "~/lib/server/email";
import { parseAudience } from "~/lib/server/newsletter";
import { preparedEmails } from "~/lib/server/prepared-email";

describe("registered flow content", () => {
  const steps = flowSteps("registered");
  it("has ten steps, daily for a week then tapering, on distinct days", () => {
    expect(steps.map((s) => s.day)).toEqual([1, 2, 3, 4, 5, 6, 7, 10, 14, 21]);
  });
  it("uses only known placeholders, types no prices, and has one button each", () => {
    for (const s of steps) {
      const used = [...(s.subject + s.preheader + s.body).matchAll(/\{\{\s*([a-zA-Z]+)\s*\}\}/g)].map((m) => m[1]);
      for (const k of used) expect(FLOW_VAR_KEYS, `${s.key}: {{${k}}}`).toContain(k);
      expect(s.body, s.key).not.toMatch(/£\s?\d/);
      expect(s.body.match(/^\[[^\]]+\]\([^)]+\)$/gm)?.length, `${s.key} button`).toBe(1);
      expect(s.body, s.key).toContain("[First name]");
    }
  });
  it("parses front matter and rejects files without a day or subject", () => {
    expect(parseStep("registered", "k", "---\nday: 3\nsubject: Hi\n---\nBody")).toMatchObject({ day: 3, subject: "Hi", body: "Body" });
    expect(parseStep("registered", "k", "---\nsubject: Hi\n---\nBody")).toBeNull();
    expect(parseStep("registered", "k", "---\nday: 3\n---\nBody")).toBeNull();
  });
  it("fills placeholders and leaves unknown ones visible", () => {
    expect(fillVars("{{certification}} and {{nope}}", { certification: "£1" })).toBe("£1 and {{nope}}");
  });
  it("builds a tracking id the middleware accepts", () => {
    for (const s of steps) expect(stepTrackingId(s)).toMatch(/^flw_[a-z0-9_]{3,60}$/);
  });
});

describe("routing and audiences", () => {
  it("sends flow emails through Resend and transactional email through Cloudflare", () => {
    expect(emailRoute("flow-registered", { EMAIL_PROVIDER: "cloudflare" })).toBe("resend");
    expect(emailRoute("newsletter-campaign", { EMAIL_PROVIDER: "cloudflare" })).toBe("resend");
    expect(emailRoute("magic-link", { EMAIL_PROVIDER: "cloudflare" })).toBe("cloudflare");
  });
  it("parses campaign audiences", () => {
    expect(parseAudience("not_registered")).toBe("not_registered");
    expect(parseAudience("anything")).toBe("all");
  });
  it("ships the New Year edition for subscribers who have not registered", () => {
    const ny = preparedEmails().find((p) => p.key === "2027-01-new-year");
    expect(ny?.audience).toBe("not_registered");
  });
});
