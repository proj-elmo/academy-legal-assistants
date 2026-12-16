import { describe, expect, it } from "vitest";
import { srsNext } from "~/lib/engine/srs";
import { addDaysToDay, dayDiff, londonDay, weekStart, addMonths } from "~/lib/server/time";
import { crockford, hashSeed, prng, shuffle, timingSafeEqual, hmacHex, sha256Hex, randomToken } from "~/lib/server/crypto";
import { verifyStripeSignature } from "~/lib/server/payments";
import { levelFor, LEVELS } from "~/lib/server/learning";

describe("spaced repetition", () => {
  it("grows intervals on success and resets on a lapse", () => {
    let s = srsNext(null, 2);
    expect(s).toMatchObject({ interval: 1, reps: 1 });
    s = srsNext(s, 2);
    expect(s.interval).toBe(3);
    s = srsNext(s, 2);
    expect(s.interval).toBeGreaterThanOrEqual(7);
    const lapsed = srsNext(s, 0);
    expect(lapsed).toMatchObject({ interval: 1, reps: 0, lapses: 1 });
    expect(lapsed.ease).toBeLessThan(s.ease);
  });
  it("keeps ease within bounds and caps intervals", () => {
    let s = srsNext(null, 3);
    for (let i = 0; i < 30; i++) s = srsNext(s, 3);
    expect(s.ease).toBeLessThanOrEqual(3);
    expect(s.interval).toBe(180);
    for (let i = 0; i < 30; i++) s = srsNext(s, 0);
    expect(s.ease).toBeGreaterThanOrEqual(1.3);
  });
  it("hard answers grow more slowly than easy ones", () => {
    const base = { ease: 2.5, interval: 10, reps: 3, lapses: 0 };
    expect(srsNext(base, 1).interval).toBeLessThan(srsNext(base, 3).interval);
  });
});

describe("time helpers (Europe/London)", () => {
  it("uses the London calendar day across midnight UTC in summer", () => {
    expect(londonDay(Date.parse("2026-07-01T23:30:00Z"))).toBe("2026-07-02");
    expect(londonDay(Date.parse("2026-12-01T23:30:00Z"))).toBe("2026-12-01");
  });
  it("day arithmetic and week starts", () => {
    expect(addDaysToDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(dayDiff("2027-01-02", "2026-12-31")).toBe(2);
    expect(weekStart("2026-12-16")).toBe("2026-12-14");
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(new Date(addMonths(Date.parse("2026-01-15T00:00:00Z"), 12)).toISOString().slice(0, 10)).toBe("2027-01-15");
  });
});

describe("crypto helpers", () => {
  it("deterministic PRNG and shuffle", () => {
    const a = prng(42), b = prng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(shuffle([1, 2, 3, 4, 5], prng(7))).toEqual(shuffle([1, 2, 3, 4, 5], prng(7)));
    expect(shuffle([1, 2, 3, 4, 5], prng(7)).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(hashSeed("abc")).toBe(hashSeed("abc"));
  });
  it("crockford alphabet excludes ambiguous letters", () => {
    for (let i = 0; i < 200; i++) expect(crockford(8)).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  });
  it("constant-time compare and hashes", async () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(randomToken(32)).not.toBe(randomToken(32));
  });
});

describe("Stripe webhook signature", () => {
  const secret = "whsec_test";
  const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
  it("accepts a valid signature", async () => {
    const t = Math.floor(Date.now() / 1000);
    const sig = await hmacHex(secret, `${t}.${payload}`);
    expect(await verifyStripeSignature(payload, `t=${t},v1=${sig}`, secret)).toBe(true);
  });
  it("rejects tampering, wrong secrets, stale timestamps and missing headers", async () => {
    const t = Math.floor(Date.now() / 1000);
    const sig = await hmacHex(secret, `${t}.${payload}`);
    expect(await verifyStripeSignature(payload + " ", `t=${t},v1=${sig}`, secret)).toBe(false);
    expect(await verifyStripeSignature(payload, `t=${t},v1=${sig}`, "whsec_other")).toBe(false);
    const old = t - 3600;
    expect(await verifyStripeSignature(payload, `t=${old},v1=${await hmacHex(secret, `${old}.${payload}`)}`, secret)).toBe(false);
    expect(await verifyStripeSignature(payload, null, secret)).toBe(false);
  });
});

describe("levels", () => {
  it("maps XP to levels with progress", () => {
    expect(levelFor(0).title).toBe(LEVELS[0].title);
    expect(levelFor(LEVELS[1].min).title).toBe(LEVELS[1].title);
    expect(levelFor(1_000_000).next).toBeNull();
    const mid = levelFor((LEVELS[0].min + LEVELS[1].min) / 2);
    expect(mid.progress).toBeCloseTo(0.5);
  });
});
