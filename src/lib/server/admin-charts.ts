import { escapeHtml } from "./security";

/**
 * Tiny dependency-free inline SVG charts for the operations dashboard.
 * Output is a self-contained <svg> string (rendered with set:html); labels are escaped.
 */

const C = { bar: "#2a4a3d", barAlt: "#b5933f", grid: "#e2dccd", axis: "#5a6360", line: "#14261f", fill: "rgba(42,74,61,0.12)" };

/** Axis maximum with four "nice" steps (1, 2, 2.5, 5 × 10^k); integer series use whole steps. */
function niceMax(v: number, integer = true): number {
  const raw = Math.max(v, integer ? 4 : 1e-9) / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  let step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  if (integer) step = Math.max(1, Math.ceil(step));
  return step * 4;
}

const shortDay = (d: string) => {
  const [, m, day] = d.split("-");
  return `${Number(day)} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]}`;
};

export interface ChartOpts { width?: number; height?: number; title: string; format?: (n: number) => string; color?: string; integer?: boolean }

/** Daily bar chart with gridlines, first/last day labels and per-bar <title> tooltips. */
export function barChart(days: string[], values: number[], o: ChartOpts): string {
  const W = o.width ?? 560, H = o.height ?? 160, L = 44, R = 8, T = 10, B = 22;
  const fmt = o.format ?? ((n: number) => String(n));
  const max = niceMax(Math.max(0, ...values), o.integer ?? true);
  const iw = W - L - R, ih = H - T - B;
  const bw = values.length ? iw / values.length : iw;
  const gap = bw > 6 ? Math.min(2, bw * 0.2) : 0;
  let g = "";
  for (let i = 0; i <= 4; i++) {
    const y = T + ih - (ih * i) / 4;
    g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${C.grid}" stroke-width="1"/>`;
    g += `<text x="${L - 6}" y="${y + 3}" text-anchor="end" font-size="10" fill="${C.axis}">${escapeHtml(fmt((max * i) / 4))}</text>`;
  }
  let bars = "";
  values.forEach((v, i) => {
    const h = max ? (ih * v) / max : 0;
    const x = L + i * bw + gap / 2;
    bars += `<rect x="${x.toFixed(1)}" y="${(T + ih - h).toFixed(1)}" width="${Math.max(1, bw - gap).toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" fill="${o.color ?? C.bar}"><title>${escapeHtml(`${shortDay(days[i])}: ${fmt(v)}`)}</title></rect>`;
  });
  const lbl = days.length
    ? `<text x="${L}" y="${H - 6}" font-size="10" fill="${C.axis}">${escapeHtml(shortDay(days[0]))}</text><text x="${W - R}" y="${H - 6}" font-size="10" text-anchor="end" fill="${C.axis}">${escapeHtml(shortDay(days[days.length - 1]))}</text>`
    : "";
  return `<svg class="ad-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(o.title)}" preserveAspectRatio="none"><title>${escapeHtml(o.title)}</title>${g}${bars}${lbl}</svg>`;
}

/** Area/line chart for a daily series. */
export function lineChart(days: string[], values: number[], o: ChartOpts): string {
  const W = o.width ?? 560, H = o.height ?? 160, L = 44, R = 8, T = 10, B = 22;
  const fmt = o.format ?? ((n: number) => String(n));
  const max = niceMax(Math.max(0, ...values), o.integer ?? true);
  const iw = W - L - R, ih = H - T - B;
  const step = values.length > 1 ? iw / (values.length - 1) : 0;
  const pts = values.map((v, i) => [L + i * step, T + ih - (max ? (ih * v) / max : 0)] as const);
  let g = "";
  for (let i = 0; i <= 4; i++) {
    const y = T + ih - (ih * i) / 4;
    g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${C.grid}"/><text x="${L - 6}" y="${y + 3}" text-anchor="end" font-size="10" fill="${C.axis}">${escapeHtml(fmt((max * i) / 4))}</text>`;
  }
  const path = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = pts.length ? `${path} L${pts[pts.length - 1][0].toFixed(1)} ${T + ih} L${L} ${T + ih} Z` : "";
  const dots = pts.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${values.length > 45 ? 0 : 2.2}" fill="${o.color ?? C.line}"><title>${escapeHtml(`${shortDay(days[i])}: ${fmt(values[i])}`)}</title></circle>`).join("");
  const lbl = days.length
    ? `<text x="${L}" y="${H - 6}" font-size="10" fill="${C.axis}">${escapeHtml(shortDay(days[0]))}</text><text x="${W - R}" y="${H - 6}" font-size="10" text-anchor="end" fill="${C.axis}">${escapeHtml(shortDay(days[days.length - 1]))}</text>`
    : "";
  return `<svg class="ad-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(o.title)}" preserveAspectRatio="none"><title>${escapeHtml(o.title)}</title>${g}<path d="${area}" fill="${C.fill}"/><path d="${path}" fill="none" stroke="${o.color ?? C.line}" stroke-width="1.8"/>${dots}${lbl}</svg>`;
}

/** Tiny sparkline for KPI tiles. */
export function sparkline(values: number[], w = 120, h = 28): string {
  if (!values.length) return "";
  const max = Math.max(1e-9, ...values);
  const step = values.length > 1 ? w / (values.length - 1) : 0;
  const d = values.map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)} ${(h - 2 - ((h - 4) * v) / max).toFixed(1)}`).join(" ");
  return `<svg class="ad-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true" focusable="false"><path d="${d}" fill="none" stroke="${C.barAlt}" stroke-width="1.5"/></svg>`;
}
