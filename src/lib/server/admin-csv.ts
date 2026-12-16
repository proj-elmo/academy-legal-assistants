/**
 * CSV serialisation for admin exports (RFC 4180 quoting) with spreadsheet formula-injection
 * protection: text cells beginning with = + - @ (or tab / carriage return) are prefixed with
 * an apostrophe so spreadsheet applications treat them as text.
 */

export type Cell = string | number | boolean | null | undefined;

export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return v ? "true" : "false";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(header: string[], rows: Cell[][]): string {
  return [header.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n") + "\r\n";
}

export const iso = (ts: number | null | undefined) => (ts ? new Date(ts).toISOString() : "");
export const pounds = (p: number | null | undefined) => (p === null || p === undefined ? "" : (p / 100).toFixed(2));
