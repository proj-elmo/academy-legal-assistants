/**
 * Competency radar drawn as an SVG string from data, so the same chart is produced on the
 * server (results page) and in the browser (end of the lesson). Pure: no DOM access.
 */
export interface RadarPoint { short: string; label: string; score: number }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function radarSvg(points: RadarPoint[], opts: { size?: number; idPrefix?: string } = {}): string {
  const size = opts.size ?? 360;
  const c = size / 2;
  const r = size * 0.33;
  const n = Math.max(points.length, 3);
  const ang = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pt = (i: number, v: number) => [c + Math.cos(ang(i)) * r * v, c + Math.sin(ang(i)) * r * v] as const;
  const ring = (v: number) => points.map((_, i) => pt(i, v).map((x) => x.toFixed(1)).join(",")).join(" ");
  const shape = points.map((p, i) => pt(i, Math.max(0.04, Math.min(1, p.score))).map((x) => x.toFixed(1)).join(",")).join(" ");
  const grid = [0.25, 0.5, 0.75, 1].map((v) => `<polygon class="rd-grid${v === 1 ? " rd-outer" : ""}" points="${ring(v)}"/>`).join("");
  const spokes = points.map((_, i) => { const [x, y] = pt(i, 1); return `<line class="rd-spoke" x1="${c}" y1="${c}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`; }).join("");
  const labels = points.map((p, i) => {
    const [x, y] = pt(i, 1.2);
    const cos = Math.cos(ang(i));
    const anchor = Math.abs(cos) < 0.2 ? "middle" : cos > 0 ? "start" : "end";
    return `<text class="rd-label" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="middle">${esc(p.short)}<tspan class="rd-val" x="${x.toFixed(1)}" dy="1.15em">${Math.round(p.score * 100)}%</tspan></text>`;
  }).join("");
  const dots = points.map((p, i) => { const [x, y] = pt(i, Math.max(0.04, Math.min(1, p.score))); return `<circle class="rd-dot" style="--i:${i}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4"/>`; }).join("");
  const desc = points.map((p) => `${p.label}: ${Math.round(p.score * 100)}%`).join("; ");
  return `<svg class="rd" viewBox="${-size * 0.12} 0 ${size * 1.24} ${size}" role="img" aria-label="${esc("Competency profile. " + desc)}">${grid}${spokes}<polygon class="rd-shape" points="${shape}"/>${dots}${labels}</svg>`;
}
