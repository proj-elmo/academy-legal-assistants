/** Statement period from query parameters: ?month=YYYY-MM, or ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive), else all time. */
export function statementPeriod(q: URLSearchParams, now = Date.now()) {
  const month = q.get("month");
  const m = month ? /^(\d{4})-(\d{2})$/.exec(month) : null;
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]) - 1;
    if (mo >= 0 && mo < 12) return { from: Date.UTC(y, mo, 1), to: Date.UTC(y, mo + 1, 1), label: new Date(Date.UTC(y, mo, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }), key: `month-${month}`, month, fromDay: "", toDay: "" };
  }
  const day = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) ? Date.parse(s + "T00:00:00Z") : null);
  const f = day(q.get("from")), t = day(q.get("to"));
  if (f !== null || t !== null) {
    const from = f ?? 0, to = (t ?? now) + (t !== null ? 86_400_000 : 1);
    const fromDay = q.get("from") ?? "", toDay = q.get("to") ?? "";
    return { from, to: Math.max(from, to), label: `${fromDay || "start"} to ${toDay || "today"}`, key: `${fromDay || "start"}-to-${toDay || "today"}`, month: "", fromDay, toDay };
  }
  return { from: 0, to: now + 1, label: "All time", key: "all", month: "", fromDay: "", toDay: "" };
}

/** The last n calendar months as YYYY-MM, newest first. */
export function recentMonths(n: number, now = Date.now()) {
  const d = new Date(now);
  return Array.from({ length: n }, (_, i) => {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    return { key: x.toISOString().slice(0, 7), label: x.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) };
  });
}
