import { describe, expect, it } from "vitest";
import { rateLimitKey, safeRedirect } from "~/lib/server/security";
import { SESSION_POLICY, sessionState } from "~/lib/server/auth";
import { redactForOutbox } from "~/lib/server/email";
import { sameOrigin } from "~/lib/web/http";

describe("safeRedirect (open-redirect protection)", () => {
  it("keeps same-site relative paths with their query", () => {
    expect(safeRedirect("/dashboard")).toBe("/dashboard");
    expect(safeRedirect("/learn/m01/l1?x=1#a")).toBe("/learn/m01/l1?x=1#a");
    expect(safeRedirect("/affiliate/activate?p=aff_1&t=abc")).toBe("/affiliate/activate?p=aff_1&t=abc");
  });
  it("refuses absolute, protocol-relative and browser-normalised escapes", () => {
    for (const bad of [
      "https://evil.example", "//evil.example", "/\\evil.example", "\\\\evil.example",
      "/\t/evil.example", "/\n/evil.example", "/\r//evil.example", "javascript:alert(1)", "", null, undefined,
      "/" + "a".repeat(600),
    ]) expect(safeRedirect(bad as string, "/fallback")).toBe("/fallback");
  });
});

describe("session policy", () => {
  const now = 1_800_000_000_000;
  const H = 3_600_000, D = 24 * H;
  const fresh = { created_at: now - H, last_seen_at: now - 60_000, expires_at: now + 29 * D };
  it("accepts a recent member session and refreshes last-seen at most hourly", () => {
    expect(sessionState(fresh, "user", now)).toEqual({ valid: true, touch: false });
    expect(sessionState({ ...fresh, last_seen_at: now - 2 * H }, "user", now)).toEqual({ valid: true, touch: true });
  });
  it("ends member sessions after the idle and absolute limits", () => {
    expect(sessionState({ ...fresh, last_seen_at: now - 31 * D }, "user", now).valid).toBe(false);
    expect(sessionState({ ...fresh, created_at: now - 91 * D }, "user", now).valid).toBe(false);
    expect(sessionState({ ...fresh, expires_at: now - 1 }, "user", now).valid).toBe(false);
  });
  it("holds administrator sessions to a 2-hour idle and 12-hour absolute limit", () => {
    expect(SESSION_POLICY.admin.idleMs).toBe(2 * H);
    expect(SESSION_POLICY.admin.absoluteMs).toBe(12 * H);
    expect(sessionState(fresh, "admin", now).valid).toBe(true);
    expect(sessionState({ ...fresh, last_seen_at: now - 3 * H }, "admin", now).valid).toBe(false);
    expect(sessionState({ ...fresh, created_at: now - 13 * H }, "admin", now).valid).toBe(false);
    // Admin last-seen is refreshed often enough for the idle limit to work.
    expect(sessionState({ ...fresh, last_seen_at: now - 6 * 60_000 }, "admin", now).touch).toBe(true);
  });
});

describe("outbox redaction", () => {
  it("removes sign-in tokens from stored email copies", () => {
    const html = `<a href="https://academyoflegalassistants.com/auth/verify?token=AbC_123-xyz">Sign in</a>`;
    const text = "Open https://academyoflegalassistants.com/auth/verify?token=AbC_123-xyz to sign in.";
    expect(redactForOutbox(html)).toBe(`<a href="https://academyoflegalassistants.com/auth/verify?token=[redacted]">Sign in</a>`);
    expect(redactForOutbox(text)).not.toContain("AbC_123");
    expect(redactForOutbox("No links here")).toBe("No links here");
  });
});

describe("rate-limit keys", () => {
  it("never store a raw email address", async () => {
    const k = await rateLimitKey("login:person@example.com");
    expect(k.startsWith("login:e")).toBe(true);
    expect(k).not.toContain("@");
    expect(await rateLimitKey("login:Person@Example.com")).toBe(k);
    expect(await rateLimitKey("export:u_123")).toBe("export:u_123");
  });
});

describe("same-origin enforcement", () => {
  const req = (h: Record<string, string>) => new Request("http://localhost:4321/api/account/settings", { method: "POST", headers: h });
  it("accepts same-origin and refuses cross-site requests", () => {
    expect(sameOrigin(req({ origin: "http://localhost:4321" }))).toBe(true);
    expect(sameOrigin(req({ origin: "https://evil.example" }))).toBe(false);
    expect(sameOrigin(req({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(sameOrigin(req({ "sec-fetch-site": "same-origin" }))).toBe(true);
  });
});

import { fitLikeParams } from "~/lib/server/db";
describe("LIKE patterns fit D1's 50-byte limit", () => {
  it("shortens long %-wrapped search terms in read queries only", () => {
    const long = "%" + "a".repeat(80) + "%";
    const [out, plain] = fitLikeParams("SELECT * FROM t WHERE x LIKE ? AND y = ?", [long, "b".repeat(80)]) as string[];
    expect(new TextEncoder().encode(out).length).toBeLessThanOrEqual(50);
    expect(out.startsWith("%a") && out.endsWith("a%")).toBe(true);
    expect(plain).toBe("b".repeat(80));
    expect(fitLikeParams("UPDATE t SET x = ? WHERE y LIKE ?", [long, long])[0]).toBe(long);
    const multi = fitLikeParams("SELECT 1 WHERE x LIKE ?", ["%" + "é".repeat(40) + "%"])[0] as string;
    expect(new TextEncoder().encode(multi).length).toBeLessThanOrEqual(50);
  });
});

import { addMonths } from "~/lib/server/time";
describe("addMonths clamps to month end", () => {
  it("31 Jan + 1 month is the end of February, not March", () => {
    expect(new Date(addMonths(Date.UTC(2027, 0, 31, 10), 1)).toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(new Date(addMonths(Date.UTC(2028, 0, 31, 10), 1)).toISOString()).toBe("2028-02-29T10:00:00.000Z");
    expect(new Date(addMonths(Date.UTC(2027, 0, 15), 2)).toISOString()).toBe("2027-03-15T00:00:00.000Z");
    expect(new Date(addMonths(Date.UTC(2027, 11, 31), 2)).toISOString()).toBe("2028-02-29T00:00:00.000Z");
  });
});

import { looksLikeBrowserPageview } from "~/lib/server/analytics";
describe("visitor analytics filter", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  const browser = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "accept-language": "en-GB,en;q=0.9", accept: "text/html,application/xhtml+xml,*/*;q=0.8" };
  it("counts a normal browser page load", () => expect(looksLikeBrowserPageview(h(browser))).toBe(true));
  it("skips scripts, scanners and headless browsers", () => {
    expect(looksLikeBrowserPageview(h({ ...browser, "user-agent": "node" }))).toBe(false);
    expect(looksLikeBrowserPageview(h({ ...browser, "user-agent": "Mozilla/5.0 zgrab/0.x" }))).toBe(false);
    expect(looksLikeBrowserPageview(h({ ...browser, "user-agent": "Mozilla/5.0 HeadlessChrome/131" }))).toBe(false);
  });
  it("skips requests without browser headers, and prefetches", () => {
    const { "accept-language": _, ...noLang } = browser;
    expect(looksLikeBrowserPageview(h(noLang))).toBe(false);
    expect(looksLikeBrowserPageview(h({ ...browser, accept: "*/*" }))).toBe(false);
    expect(looksLikeBrowserPageview(h({ ...browser, "sec-purpose": "prefetch;prerender" }))).toBe(false);
  });
});
