import type { APIRoute } from "astro";
import { BADGE_FONT, BADGE_FONT_STYLE } from "~/lib/server/certification";
import { partnerByCode } from "~/lib/server/partners";
import { appUrl } from "~/lib/server/env";
import { escapeHtml } from "~/lib/server/security";
import { ASSET_SIZES, ASSET_VARIANTS, type AssetVariantId } from "~/lib/server/resources";

/**
 * Promotional graphics in the Academy's visual identity, generated as SVG:
 *   /partner-assets/<size>-<variant>.svg[?code=REFCODE]
 * size: leaderboard (728×90) | mpu (300×250) | newsletter (600×200) | linkedin (1200×627) | square (1080×1080) | story (1080×1920)
 * variant: certification (deep green) | free-lesson (ivory)
 * With ?code= (an active partner's referral code) the graphic carries that code. Gill Sans Nova is embedded
 * as the badge subset (A–Z, a–z, 0–9, basic punctuation, middle dot, dashes), so copy here avoids other characters.
 */

const GREEN = "#14261F", IVORY = "#F7F3EA", GOLD = "#9A7A2E", GOLD_L = "#B5933F", CREAM = "#F3E6C0", MUTED_D = "#AEB8B2", INK = "#1C2321";

const COPY: Record<AssetVariantId, { eyebrow: string; h: string; sub: string; cta: string; short: string }> = {
  certification: {
    eyebrow: "ALA CERTIFICATION",
    h: "Professional training for legal assistants",
    sub: "Online and self-paced, with practical law firm simulations. England and Wales.",
    cta: "Find out more",
    short: "Online, self-paced training for legal assistants",
  },
  "free-lesson": {
    eyebrow: "FREE LESSON",
    h: "Your first day at a law firm",
    sub: "A free interactive lesson for new and aspiring legal assistants.",
    cta: "Try it free",
    short: "A free interactive lesson for legal assistants",
  },
};

/** Approximate Gill Sans Nova advance widths (em) for wrapping and centring. */
function textWidth(s: string, size: number, bold = false) {
  let w = 0;
  for (const ch of s) {
    if (ch === " ") w += 0.25;
    else if ("iljt.,-·()".includes(ch)) w += 0.26;
    else if ("mwMW".includes(ch)) w += 0.8;
    else if (ch >= "A" && ch <= "Z") w += 0.62;
    else if (ch >= "0" && ch <= "9") w += 0.52;
    else w += 0.47;
  }
  return w * size * (bold ? 1.05 : 1);
}

function wrap(s: string, size: number, max: number, bold = false): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of s.split(" ")) {
    const t = line ? `${line} ${word}` : word;
    if (line && textWidth(t, size, bold) > max) { out.push(line); line = word; } else line = t;
  }
  if (line) out.push(line);
  return out;
}

const esc = escapeHtml;
const T = (x: number, y: number, size: number, fill: string, text: string, o: { weight?: number; anchor?: string; ls?: number } = {}) =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="${BADGE_FONT}" font-size="${size.toFixed(1)}" font-weight="${o.weight ?? 400}" fill="${fill}"${o.anchor ? ` text-anchor="${o.anchor}"` : ""}${o.ls ? ` letter-spacing="${o.ls}"` : ""}>${esc(text)}</text>`;

function lines(x: number, y: number, size: number, lh: number, fill: string, ls: string[], o: { weight?: number; anchor?: string } = {}) {
  return ls.map((l, i) => T(x, y + i * size * lh, size, fill, l, o)).join("");
}

/** The Academy emblem (same geometry as public/brand/emblem.svg) at x, y with diameter d. */
function emblem(x: number, y: number, d: number, light: boolean) {
  const s = d / 64;
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(4)})"><circle cx="32" cy="32" r="30.5" fill="${light ? IVORY : GREEN}"/><circle cx="32" cy="32" r="27" fill="none" stroke="${GOLD_L}" stroke-width="1"/><g fill="none" stroke="${light ? GREEN : CREAM}" stroke-width="2.4" stroke-linecap="square"><path d="M19 43V27a13 13 0 0 1 26 0v16"/><path d="M25.5 43V28.5a6.5 6.5 0 0 1 13 0V43"/><path d="M15 43h34"/></g><path d="M18 47.5h28" stroke="${GOLD_L}" stroke-width="1.6"/><circle cx="32" cy="15.5" r="1.6" fill="${GOLD_L}"/></g>`;
}

/** Concentric gold rings, the motif used on the dashboard's dark cards. */
function rings(cx: number, cy: number, r: number, dark: boolean) {
  const o = dark ? 0.32 : 0.28;
  return [0, 1, 2, 3].map((i) => `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r + i * r * 0.16).toFixed(1)}" fill="none" stroke="${GOLD_L}" stroke-opacity="${(o - i * 0.07).toFixed(2)}" stroke-width="${Math.max(1, r / 150).toFixed(1)}"/>`).join("");
}

function button(x: number, y: number, h: number, size: number, label: string, dark: boolean, anchorRight = false) {
  const w = textWidth(label, size, true) + h * 1.1;
  const bx = anchorRight ? x - w : x;
  return {
    svg: `<rect x="${bx.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${(h * 0.08).toFixed(1)}" fill="${dark ? GOLD : GREEN}"/>` +
      T(bx + w / 2, y + h / 2 + size * 0.35, size, "#FFFFFF", label, { weight: 600, anchor: "middle" }),
    w,
  };
}

function render(sizeId: string, variant: AssetVariantId, code: string | null, host: string) {
  const size = ASSET_SIZES.find((s) => s.id === sizeId)!;
  const { width: W, height: H } = size;
  const dark = variant === "certification";
  const bg = dark ? GREEN : IVORY, fg = dark ? "#FBF7EC" : GREEN, sub = dark ? MUTED_D : "#4A5551", accent = dark ? "#D8C48E" : GOLD;
  const c = COPY[variant];
  const ref = code ? `Referral code ${code}` : host;
  let body = "";

  if (sizeId === "leaderboard") {
    body += rings(W - 40, -10, 70, dark);
    body += emblem(16, 16, 58, !dark);
    body += T(88, 22, 9, accent, c.eyebrow, { weight: 600, ls: 1.6 });
    body += T(88, 46, 21, fg, c.h, { weight: 400 });
    body += T(88, 67, 11.5, sub, `${c.short}${code ? `  ·  Ref ${code}` : ""}`);
    body += button(W - 16, 25, 40, 14, c.cta, dark, true).svg;
  } else if (sizeId === "newsletter") {
    body += rings(W - 60, H + 10, 120, dark);
    body += emblem(28, 28, 52, !dark);
    body += T(96, 46, 10, accent, c.eyebrow, { weight: 600, ls: 2 });
    body += T(96, 64, 10, sub, "ACADEMY OF LEGAL ASSISTANTS", { ls: 1.4 });
    const h = wrap(c.h, 30, W - 56);
    body += lines(28, 116, 30, 1.1, fg, h);
    const by = 116 + (h.length - 1) * 33 + 22;
    const b = button(28, by, 36, 14, c.cta, dark);
    body += b.svg;
    body += T(28 + b.w + 16, by + 23, 12, sub, ref);
  } else if (sizeId === "mpu") {
    body += rings(W + 10, -20, 120, dark);
    body += emblem(20, 20, 44, !dark);
    body += T(20, 88, 9.5, accent, c.eyebrow, { weight: 600, ls: 1.8 });
    const h = wrap(c.h, 24, W - 40);
    body += lines(20, 116, 24, 1.1, fg, h);
    const sy = 116 + h.length * 26.4 + 4;
    const s = wrap(c.sub, 12, W - 40);
    body += lines(20, sy, 12, 1.35, sub, s.slice(0, 2));
    body += button(20, H - 54, 34, 13, c.cta, dark).svg;
    body += T(W - 20, H - 32, 10, sub, code ? `Ref ${code}` : "", { anchor: "end" });
  } else if (sizeId === "linkedin") {
    const pad = 72;
    body += rings(W - 190, 250, 230, dark);
    body += emblem(W - 190 - 110, 250 - 110, 220, !dark);
    body += emblem(pad, 60, 76, !dark);
    body += T(pad + 96, 92, 24, fg, "Academy of");
    body += T(pad + 96, 122, 24, fg, "Legal Assistants");
    body += T(pad, 222, 22, accent, c.eyebrow, { weight: 600, ls: 4.5 });
    body += `<rect x="${pad}" y="240" width="70" height="3" fill="${GOLD_L}"/>`;
    const h = wrap(c.h, 64, 700);
    body += lines(pad, 312, 64, 1.08, fg, h.slice(0, 2));
    const sy = 312 + (Math.min(2, h.length) - 1) * 69 + 50;
    body += lines(pad, sy, 26, 1.4, sub, wrap(c.sub, 26, 700).slice(0, 2));
    body += button(pad, H - 72 - 66, 66, 24, c.cta, dark).svg;
    body += T(W - pad, H - 72 - 24, 24, sub, ref, { anchor: "end" });
  } else {
    // Square and story share one layout, scaled from a 1080-wide design.
    const u = W / 1080;
    const pad = 84 * u;
    const story = sizeId === "story";
    body += rings(W - 60 * u, 120 * u, 360 * u, dark);
    const ed = 124 * u;
    body += emblem(pad, pad, ed, !dark);
    body += T(pad + ed + 26 * u, pad + ed / 2 - 6 * u, 26 * u, fg, "Academy of");
    body += T(pad + ed + 26 * u, pad + ed / 2 + 26 * u, 26 * u, fg, "Legal Assistants");
    const hs = (story ? 116 : 96) * u;
    const maxW = W - pad * 2;
    const h = wrap(c.h, hs, maxW);
    const ss = (story ? 46 : 40) * u;
    const s2 = wrap(c.sub, ss, maxW);
    const bh = (story ? 112 : 96) * u;
    // Height of the text block, so the story can centre it in the space below the brand line.
    const block = 66 * u + h.length * hs * 1.06 + ss * 0.9 + s2.length * ss * 1.35 + 70 * u + bh;
    const top = story ? Math.max(760 * u, (H - block) / 2 + 40 * u) : 380 * u;
    body += T(pad, top, 26 * u, accent, c.eyebrow, { weight: 600, ls: 5 * u });
    body += `<rect x="${pad.toFixed(1)}" y="${(top + 26 * u).toFixed(1)}" width="${(72 * u).toFixed(1)}" height="${(3 * u).toFixed(1)}" fill="${GOLD_L}"/>`;
    const hy = top + 40 * u + hs;
    body += lines(pad, hy, hs, 1.06, fg, h);
    const sy = hy + (h.length - 1) * hs * 1.06 + ss * 1.9;
    body += lines(pad, sy, ss, 1.35, sub, s2);
    const by = sy + (s2.length - 1) * ss * 1.35 + 70 * u;
    body += button(pad, by, bh, bh * 0.36, c.cta, dark).svg;
    const fy = H - pad;
    body += `<line x1="${pad}" x2="${W - pad}" y1="${(fy - 48 * u).toFixed(1)}" y2="${(fy - 48 * u).toFixed(1)}" stroke="${dark ? "rgba(255,255,255,0.16)" : "#E2DCCD"}" stroke-width="${(2 * u).toFixed(1)}"/>`;
    body += T(pad, fy, 28 * u, sub, ref);
    body += T(W - pad, fy, 28 * u, accent, "ALA", { anchor: "end", weight: 600, ls: 4 * u });
  }
  const label = `${c.eyebrow.toLowerCase()}: ${c.h}. Academy of Legal Assistants${code ? `, referral code ${code}` : ""}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}">
${BADGE_FONT_STYLE}<rect width="${W}" height="${H}" fill="${bg}"/>${dark ? "" : `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="none" stroke="#CBC2AD"/>`}<g>${body}</g><rect x="0" y="${H - Math.max(3, H / 200)}" width="${W}" height="${Math.max(3, H / 200)}" fill="${GOLD_L}"/></svg>`;
}

export const GET: APIRoute = async ({ params, url }) => {
  const m = /^([a-z]+)-([a-z-]+)$/.exec(String(params.asset ?? ""));
  const sizeId = m?.[1] ?? "";
  const variant = m?.[2] as AssetVariantId | undefined;
  if (!m || !ASSET_SIZES.some((s) => s.id === sizeId) || !ASSET_VARIANTS.some((v) => v.id === variant)) return new Response("Not found", { status: 404 });
  // Only an active partner's real code is drawn, so the Academy's domain never serves arbitrary text.
  let code: string | null = null;
  const q = url.searchParams.get("code");
  if (q && /^[A-Za-z0-9]{3,24}$/.test(q)) {
    const p = await partnerByCode(q);
    if (p && p.status === "active") code = p.code;
  }
  const host = new URL(appUrl("/")).host;
  return new Response(render(sizeId, variant!, code, host), {
    headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": code ? "public, max-age=3600" : "public, max-age=86400", "x-robots-tag": "noindex", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src data:" },
  });
};
