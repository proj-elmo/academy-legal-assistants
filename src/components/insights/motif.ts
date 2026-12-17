/**
 * Original geometric artwork for ALA Insights, generated deterministically from an article's
 * slug and category: no photography, no people, no legal clichés. Used inline as the editorial
 * image when an article has no featured image, and inside the typographic cover SVG.
 *
 * Coordinates are drawn in a 1200 × 630 frame (the social-card ratio); callers crop with
 * preserveAspectRatio="xMidYMid slice".
 */

export interface Palette { bg: string; line: string; accent: string; soft: string; ink: string }

const PALETTES: Record<string, Palette> = {
  deep: { bg: "#14261F", line: "#3C6152", accent: "#B5933F", soft: "#1D362C", ink: "#F7F3EA" },
  ivory: { bg: "#EFE8D8", line: "#14261F", accent: "#9A7A2E", soft: "#E2DCCD", ink: "#14261F" },
  forest: { bg: "#1D362C", line: "#4D7363", accent: "#D8C48E", soft: "#2A4A3D", ink: "#F7F3EA" },
  paper: { bg: "#FDFBF6", line: "#2A4A3D", accent: "#9A7A2E", soft: "#E8E1CF", ink: "#14261F" },
  gold: { bg: "#E9DDBC", line: "#14261F", accent: "#14261F", soft: "#DCCDA4", ink: "#14261F" },
};
const CATEGORY_PALETTE: Record<string, keyof typeof PALETTES> = {
  careers: "deep", "practical-skills": "ivory", "legal-technology": "forest", "professional-development": "paper",
  "remote-working": "ivory", "legal-workplace": "deep", industry: "gold", "academy-news": "forest",
};

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed: number) {
  let a = seed || 1;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function paletteFor(category: string | null | undefined, slug: string): Palette {
  const k = CATEGORY_PALETTE[category ?? ""] ?? (["deep", "ivory", "forest", "paper"] as const)[hash(slug) % 4];
  return PALETTES[k];
}

const f = (n: number) => Math.round(n * 10) / 10;

/** The motif's shapes (no <svg> wrapper), drawn in a 1200 × 630 frame; `x0` shifts the composition right. */
export function motifShapes(slug: string, p: Palette, x0 = 0): string {
  const h = hash(slug);
  const r = rng(h);
  const kind = h % 6;
  const out: string[] = [];
  const sw = 1.6;
  switch (kind) {
    case 0: { // Concentric arches, echoing the Academy emblem
      const cx = x0 + 600 + (r() - 0.5) * 300, base = 560 + r() * 40, n = 6 + Math.floor(r() * 4), step = 34 + r() * 16;
      for (let i = 0; i < n; i++) {
        const w = 60 + i * step, hgt = w * (1.15 + r() * 0.1);
        out.push(`<path d="M${f(cx - w)} ${f(base)} V${f(base - hgt + w)} A${f(w)} ${f(w)} 0 0 1 ${f(cx + w)} ${f(base - hgt + w)} V${f(base)}" fill="none" stroke="${i === 2 ? p.accent : p.line}" stroke-width="${i === 2 ? 3 : sw}"/>`);
      }
      out.push(`<line x1="${f(x0)}" y1="${f(base)}" x2="${f(x0 + 1200)}" y2="${f(base)}" stroke="${p.accent}" stroke-width="2"/>`);
      break;
    }
    case 1: { // Ledger: ruled lines with a few highlighted entries
      const top = 60 + r() * 40, gap = 26 + r() * 10;
      for (let y = top, i = 0; y < 600; y += gap, i++) {
        const len = 300 + r() * 600, start = x0 + 120 + r() * 120;
        out.push(`<line x1="${f(start)}" y1="${f(y)}" x2="${f(start + len)}" y2="${f(y)}" stroke="${p.line}" stroke-width="${sw}"/>`);
        if (r() < 0.16) out.push(`<rect x="${f(start - 34)}" y="${f(y - 9)}" width="18" height="18" fill="${p.accent}"/>`);
      }
      out.push(`<line x1="${f(x0 + 70)}" y1="0" x2="${f(x0 + 70)}" y2="630" stroke="${p.accent}" stroke-width="2"/>`);
      break;
    }
    case 2: { // Grid of squares, one region marked
      const size = 46 + Math.floor(r() * 18), gap = 14, cols = Math.ceil(1200 / (size + gap)), rows = Math.ceil(630 / (size + gap));
      const mx = Math.floor(r() * (cols - 4)) + 2, my = Math.floor(r() * (rows - 3)) + 1;
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const px = x0 + 20 + x * (size + gap), py = 20 + y * (size + gap);
        const hit = Math.abs(x - mx) <= 1 && Math.abs(y - my) <= 0;
        if (hit) out.push(`<rect x="${px}" y="${py}" width="${size}" height="${size}" fill="${p.accent}"/>`);
        else out.push(`<rect x="${px + 0.8}" y="${py + 0.8}" width="${size - 1.6}" height="${size - 1.6}" fill="none" stroke="${p.line}" stroke-width="${r() < 0.2 ? 2.2 : 1.1}"/>`);
      }
      break;
    }
    case 3: { // Orbits: circles on a baseline
      const cy = 315 + (r() - 0.5) * 120, n = 5 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const cx = x0 + 160 + i * (900 / (n - 1)), rad = 40 + r() * 120;
        out.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rad)}" fill="none" stroke="${p.line}" stroke-width="${sw}"/>`);
        if (i === Math.floor(n / 2)) out.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rad * 0.28)}" fill="${p.accent}"/>`);
      }
      out.push(`<line x1="${x0}" y1="${f(cy)}" x2="${x0 + 1200}" y2="${f(cy)}" stroke="${p.accent}" stroke-width="1.6"/>`);
      break;
    }
    case 4: { // Steps: a staircase of blocks (progression)
      const n = 6 + Math.floor(r() * 3), w = 1000 / n;
      for (let i = 0; i < n; i++) {
        const hgt = 70 + i * (420 / n) + r() * 30, x = x0 + 100 + i * w;
        out.push(`<rect x="${f(x)}" y="${f(600 - hgt)}" width="${f(w - 14)}" height="${f(hgt)}" fill="${i === n - 2 ? p.accent : "none"}" stroke="${p.line}" stroke-width="${sw}"/>`);
      }
      out.push(`<line x1="${x0}" y1="600" x2="${x0 + 1200}" y2="600" stroke="${p.line}" stroke-width="2"/>`);
      break;
    }
    default: { // Folios: overlapping document sheets with ruled text
      const n = 3 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) {
        const x = x0 + 240 + i * 150 + r() * 40, y = 70 + i * 40, w = 360, hgt = 470;
        out.push(`<rect x="${f(x)}" y="${f(y)}" width="${w}" height="${hgt}" fill="${p.bg}" stroke="${p.line}" stroke-width="${sw}"/>`);
        for (let l = 0; l < 9; l++) {
          const ly = y + 70 + l * 40, len = l === 0 ? 160 : 200 + r() * 110;
          out.push(`<line x1="${f(x + 36)}" y1="${f(ly)}" x2="${f(x + 36 + len)}" y2="${f(ly)}" stroke="${l === 0 && i === n - 1 ? p.accent : p.line}" stroke-width="${l === 0 ? 3 : 1.2}"/>`);
        }
      }
      break;
    }
  }
  return out.join("");
}

/** A complete inline SVG motif (decorative: aria-hidden). */
export function motifSvg(slug: string, category: string | null | undefined, opts: { className?: string; ratio?: "wide" | "card" | "square" } = {}): string {
  const p = paletteFor(category, slug);
  const vb = opts.ratio === "square" ? "300 0 630 630" : opts.ratio === "card" ? "100 0 1000 630" : "0 0 1200 630";
  return `<svg class="${opts.className ?? "ins-motif"}" viewBox="${vb}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="1200" height="630" fill="${p.bg}"/>${motifShapes(slug, p)}</svg>`;
}
