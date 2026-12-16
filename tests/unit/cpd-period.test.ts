import { describe, expect, it } from "vitest";
import {
  firstPasses,
  DAY, addMonths, canReinstate, countInPeriod, cpdState, decideAtPeriodEnd, firstPeriod, nextPeriod, reinstatementWindow,
  reminderDue, requirementMet, unitsInWindow, RENEWAL_PENDING_MS, type CpdCompletion,
} from "~/lib/engine/cpd-period";

const T0 = Date.UTC(2026, 0, 15, 10, 0, 0); // certified 15 Jan 2026
const P1 = firstPeriod(T0);
const done = (...xs: [string, number][]): CpdCompletion[] => xs.map(([unitId, at]) => ({ unitId, at }));

describe("certification periods", () => {
  it("first period runs twelve calendar months from certification", () => {
    expect(P1.start).toBe(T0);
    expect(P1.end).toBe(Date.UTC(2027, 0, 15, 10, 0, 0));
    expect(nextPeriod(P1)).toEqual({ start: P1.end, end: Date.UTC(2028, 0, 15, 10, 0, 0) });
  });

  it("addMonths handles negative offsets", () => {
    expect(addMonths(Date.UTC(2027, 5, 1), -12)).toBe(Date.UTC(2026, 5, 1));
  });
});

describe("requirement counting", () => {
  it("counts distinct units only, within [start, end)", () => {
    const c = done(["cpd-001", T0 + DAY], ["cpd-001", T0 + 2 * DAY], ["cpd-002", T0 + 3 * DAY], ["cpd-003", T0 - 1], ["cpd-004", P1.end]);
    expect(countInPeriod(c, P1)).toBe(2);
    expect(unitsInWindow(c, P1.start, P1.end).sort()).toEqual(["cpd-001", "cpd-002"]);
  });

  it("includes a completion exactly at the start and excludes one exactly at the end", () => {
    const c = done(["a", P1.start], ["b", P1.end - 1], ["c", P1.end]);
    expect(countInPeriod(c, P1)).toBe(2);
  });

  it("a unit counts once: passing it again in a later period does not count", () => {
    const P2 = nextPeriod(P1);
    const c = done(["a", T0 + DAY], ["b", T0 + 2 * DAY], ["a", P2.start + DAY], ["b", P2.start + 2 * DAY], ["c", P2.start + 3 * DAY]);
    expect(countInPeriod(c, P1)).toBe(2);
    expect(unitsInWindow(c, P2.start, P2.end)).toEqual(["c"]);
    expect(requirementMet(c, P2, 2)).toBe(false);
  });

  it("first passes keep the earliest date per unit, in any input order", () => {
    expect(firstPasses(done(["a", 30], ["a", 10], ["b", 20])).sort((x, y) => x.at - y.at)).toEqual([{ unitId: "a", at: 10 }, { unitId: "b", at: 20 }]);
  });

  it("requirement met at exactly the required number", () => {
    const c = done(["a", T0 + 1], ["b", T0 + 2], ["c", T0 + 3]);
    expect(requirementMet(c, P1, 4)).toBe(false);
    expect(requirementMet([...c, { unitId: "d", at: T0 + 4 }], P1, 4)).toBe(true);
  });
});

describe("period end", () => {
  const four = done(["a", T0 + DAY], ["b", T0 + 30 * DAY], ["c", T0 + 90 * DAY], ["d", P1.end - DAY]);

  it("does nothing before the period ends", () => {
    expect(decideAtPeriodEnd({ now: P1.end - 1, period: P1, completions: [], required: 4, membershipActive: true })).toEqual({ action: "none" });
  });

  it("renews into [old end, +12 months) when met and membership is active", () => {
    const d = decideAtPeriodEnd({ now: P1.end + 1000, period: P1, completions: four, required: 4, membershipActive: true });
    expect(d).toEqual({ action: "renew", completed: 4, next: { start: P1.end, end: addMonths(P1.end, 12) } });
  });

  it("lapses when the requirement is not met", () => {
    const d = decideAtPeriodEnd({ now: P1.end, period: P1, completions: four.slice(0, 3), required: 4, membershipActive: true });
    expect(d).toEqual({ action: "lapse", completed: 3 });
  });

  it("lapses when membership is not active even if the requirement is met", () => {
    const d = decideAtPeriodEnd({ now: P1.end, period: P1, completions: four, required: 4, membershipActive: false });
    expect(d).toEqual({ action: "lapse", completed: 4 });
  });

  it("units passed after the period ends do not count towards it", () => {
    const late = [...four.slice(0, 3), { unitId: "d", at: P1.end + DAY }];
    expect(decideAtPeriodEnd({ now: P1.end + 2 * DAY, period: P1, completions: late, required: 4, membershipActive: true }).action).toBe("lapse");
  });
});

describe("reinstatement", () => {
  const now = P1.end + 60 * DAY;

  it("needs active membership", () => {
    const c = done(["a", now - DAY], ["b", now - DAY], ["c", now - DAY], ["d", now - DAY]);
    expect(canReinstate({ now, completions: c, required: 4, membershipActive: false })).toBe(false);
    expect(canReinstate({ now, completions: c, required: 4, membershipActive: true })).toBe(true);
  });

  it("counts units in the preceding twelve months, including one passed just now", () => {
    const w = reinstatementWindow(now);
    expect(w.start).toBe(addMonths(now, -12));
    const c = done(["a", w.start - 1], ["b", w.start], ["c", now - DAY], ["d", now]);
    expect(canReinstate({ now, completions: c, required: 4, membershipActive: true })).toBe(false);
    expect(canReinstate({ now, completions: [...c, { unitId: "e", at: now - 5 * DAY }], required: 4, membershipActive: true })).toBe(true);
  });

  it("does not double-count retakes of the same unit", () => {
    const c = done(["a", now - 1], ["a", now - 2], ["b", now - 3], ["c", now - 4]);
    expect(canReinstate({ now, completions: c, required: 4, membershipActive: true })).toBe(false);
  });
});

describe("reminders", () => {
  const days = [90, 30, 7];

  it("no reminder outside the window, once met, or after the end", () => {
    expect(reminderDue({ now: P1.end - 120 * DAY, periodEnd: P1.end, reminderDays: days, met: false })).toBeNull();
    expect(reminderDue({ now: P1.end - 10 * DAY, periodEnd: P1.end, reminderDays: days, met: true })).toBeNull();
    expect(reminderDue({ now: P1.end, periodEnd: P1.end, reminderDays: days, met: false })).toBeNull();
  });

  it("returns the closest crossed threshold", () => {
    expect(reminderDue({ now: P1.end - 90 * DAY, periodEnd: P1.end, reminderDays: days, met: false })).toBe(90);
    expect(reminderDue({ now: P1.end - 45 * DAY, periodEnd: P1.end, reminderDays: days, met: false })).toBe(90);
    expect(reminderDue({ now: P1.end - 20 * DAY, periodEnd: P1.end, reminderDays: days, met: false })).toBe(30);
    expect(reminderDue({ now: P1.end - DAY, periodEnd: P1.end, reminderDays: [30, 7, 90], met: false })).toBe(7);
  });
});

describe("state summary", () => {
  const four = done(["a", T0 + 1], ["b", T0 + 2], ["c", T0 + 3], ["d", T0 + 4]);
  it("distinguishes due, met, pending renewal and lapsed", () => {
    const base = { certified: true, period: P1, required: 4, membershipActive: true };
    expect(cpdState({ ...base, now: T0 + DAY, completions: [] })).toBe("active-due");
    expect(cpdState({ ...base, now: T0 + DAY, completions: four })).toBe("active-met");
    expect(cpdState({ ...base, now: P1.end + DAY, completions: four })).toBe("renewal-pending");
    expect(cpdState({ ...base, now: P1.end + RENEWAL_PENDING_MS, completions: four })).toBe("lapsed");
    expect(cpdState({ ...base, now: P1.end + DAY, completions: [] })).toBe("lapsed");
    expect(cpdState({ ...base, membershipActive: false, now: P1.end + DAY, completions: four })).toBe("lapsed");
    expect(cpdState({ ...base, certified: false, now: T0, completions: [] })).toBe("not-certified");
    expect(cpdState({ ...base, period: null, now: T0, completions: [] })).toBe("no-period");
  });
});
