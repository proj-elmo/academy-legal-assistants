/**
 * Small, dependency-free SVG charts for the affiliate dashboard. One measure per chart (never a dual
 * axis); each bar carries a <title> tooltip and a larger invisible hit area, and every chart on the
 * page is paired with a data table.
 */
import { escapeHtml } from "~/lib/server/security";

function niceMax(v: number): number {
  const raw = Math.max(v, 4) / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return Math.max(1, Math.ceil((n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p)) * 4;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Human label for a series key from partner-reports.series (YYYY-MM-DD, YYYY-Www or YYYY-MM). */
export function bucketLabel(key: string): string {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (d) return `${Number(d[3])} ${MONTHS[Number(d[2]) - 1]}`;
  const w = /^(\d{4})-W(\d{2})$/.exec(key);
  if (w) return `Week ${Number(w[2])}, ${w[1]}`;
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  if (m) return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  return key;
}

export interface BarOpts { title: string; format?: (n: number) => string; tone?: "green" | "gold"; height?: number }

/** Vertical bar chart for one series. Values are integers (pence or counts); the format turns them into text. */
export function barChart(keys: string[], values: number[], o: BarOpts): string {
  const W = 380, H = o.height ?? 180, L = 46, R = 8, T = 12, B = 26;
  const fmt = o.format ?? ((n: number) => String(n));
  const max = niceMax(Math.max(0, ...values));
  const iw = W - L - R, ih = H - T - B;
  const bw = keys.length ? iw / keys.length : iw;
  const gap = bw > 8 ? 2 : bw > 3 ? 1 : 0;
  let grid = "";
  for (let i = 0; i <= 4; i++) {
    const y = T + ih - (ih * i) / 4;
    grid += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" class="g${i === 0 ? " base" : ""}"/>`;
    grid += `<text x="${L - 8}" y="${y + 3.5}" text-anchor="end" class="ax">${escapeHtml(fmt((max * i) / 4))}</text>`;
  }
  let bars = "";
  values.forEach((v, i) => {
    const h = max ? (ih * Math.max(0, v)) / max : 0;
    const x = L + i * bw + gap / 2;
    const w = Math.max(1, bw - gap);
    const r = Math.min(4, w / 2, h);
    const y = T + ih - h;
    // Rounded data-end, square at the baseline.
    const d = h > 0 ? `M${x.toFixed(1)} ${(T + ih).toFixed(1)}V${(y + r).toFixed(1)}Q${x.toFixed(1)} ${y.toFixed(1)} ${(x + r).toFixed(1)} ${y.toFixed(1)}H${(x + w - r).toFixed(1)}Q${(x + w).toFixed(1)} ${y.toFixed(1)} ${(x + w).toFixed(1)} ${(y + r).toFixed(1)}V${(T + ih).toFixed(1)}Z` : "";
    const tip = escapeHtml(`${bucketLabel(keys[i])}: ${fmt(v)}`);
    bars += `<g class="b"><rect class="hit" x="${(L + i * bw).toFixed(1)}" y="${T}" width="${bw.toFixed(1)}" height="${ih}"><title>${tip}</title></rect>${d ? `<path d="${d}"><title>${tip}</title></path>` : ""}</g>`;
  });
  const labels: string[] = [];
  if (keys.length) {
    const idx = keys.length > 2 ? [0, Math.floor((keys.length - 1) / 2), keys.length - 1] : keys.map((_, i) => i);
    for (const i of idx) {
      const x = L + i * bw + bw / 2;
      const anchor = i === 0 ? "start" : i === keys.length - 1 ? "end" : "middle";
      const ax = anchor === "start" ? L : anchor === "end" ? W - R : x;
      labels.push(`<text x="${ax.toFixed(1)}" y="${H - 7}" text-anchor="${anchor}" class="ax">${escapeHtml(bucketLabel(keys[i]))}</text>`);
    }
  }
  return `<svg class="af-chart af-chart-${o.tone ?? "green"}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(o.title)}"><title>${escapeHtml(o.title)}</title>${grid}${bars}${labels.join("")}</svg>`;
}

/** Percentage change label, or null when there is no base to compare with. */
export function change(now: number, prev: number): { pct: number | null; dir: "up" | "down" | "flat" } {
  if (!prev) return { pct: now ? null : 0, dir: now ? "up" : "flat" };
  const pct = Math.round(((now - prev) / Math.abs(prev)) * 1000) / 10;
  return { pct, dir: pct > 0 ? "up" : pct < 0 ? "down" : "flat" };
}
