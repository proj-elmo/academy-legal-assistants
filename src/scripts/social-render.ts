/**
 * Canvas renderer for the social media asset generator (Admin → Social media).
 * Draws slides in the Academy's identity (deep green, ivory, restrained gold, Gill Sans Nova, no italics)
 * and exports PNG, ZIP (carousel slides), PDF (LinkedIn document carousel) and video (MediaRecorder).
 * Deterministic: drawing depends only on the spec and the time within a video.
 */

export interface Slide { kind: "cover" | "point" | "list" | "stat" | "price" | "cta"; eyebrow?: string; title?: string; body?: string; bullets?: string[]; stat?: string; screen?: string; theme: "green" | "ivory" }
export interface Spec { w: number; h: number; format: string; slides: Slide[]; cta: string; linkLabel: string; filename: string }

const C = {
  green: "#14261F", green2: "#1C3229", ivory: "#F7F3EA", gold: "#9A7A2E", goldL: "#B5933F", cream: "#D8C48E", mutedD: "#C9D2CD", inkSoft: "#3E4B45", line: "#E4DCC8",
};
const FONT = "GSN";

let assetsReady: Promise<void> | null = null;
const images = new Map<string, HTMLImageElement>();

function loadImage(src: string): Promise<HTMLImageElement> {
  const hit = images.get(src);
  if (hit) return Promise.resolve(hit);
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => { images.set(src, i); res(i); };
    i.onerror = () => rej(new Error(`Could not load ${src}`));
    i.src = src;
  });
}

export function loadAssets(spec: Spec): Promise<void> {
  const fonts = assetsReady ?? (assetsReady = (async () => {
    const faces = [["GillSansNova-Book.woff2", "400"], ["GillSansNova-SemiBold.woff2", "600"], ["GillSansNova-Bold.woff2", "700"]] as const;
    await Promise.all(faces.map(async ([f, weight]) => {
      const face = new FontFace(FONT, `url(/fonts/${f})`, { weight, style: "normal" });
      await face.load();
      document.fonts.add(face);
    }));
    await loadImage("/brand/emblem.svg");
  })());
  const screens = [...new Set(spec.slides.map((s) => s.screen).filter(Boolean))].map((s) => loadImage(`/social/screens/${s}.jpg`).catch(() => null));
  return Promise.all([fonts, ...screens]).then(() => undefined);
}

type Ctx = CanvasRenderingContext2D;

function font(ctx: Ctx, size: number, weight = 400, tracking = 0) {
  ctx.font = `${weight} ${size}px ${FONT}, "Gill Sans", "Gill Sans MT", sans-serif`;
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${tracking}px`;
}

function wrap(ctx: Ctx, text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const t = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(t).width > max) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

/** Largest font size (≤ start) at which the text fits in max lines and the given height. */
function fit(ctx: Ctx, text: string, width: number, height: number, start: number, min: number, weight: number, lh: number, maxLines = 99): { size: number; lines: string[] } {
  let size = start;
  for (; size > min; size -= 2) {
    font(ctx, size, weight);
    const lines = wrap(ctx, text, width);
    if (lines.length <= maxLines && lines.length * size * lh <= height) return { size, lines };
  }
  font(ctx, min, weight);
  return { size: min, lines: wrap(ctx, text, width) };
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

interface Anim { t: number; dur: number } // seconds into the scene, scene length; null = static

/** Opacity and rise for an element that enters at `at` seconds. */
function enter(a: Anim | null, at: number) {
  if (!a) return { o: 1, dy: 0 };
  const p = ease((a.t - at) / 0.6);
  return { o: p, dy: (1 - p) * 40 };
}

function background(ctx: Ctx, W: number, H: number, s: Slide, u: number) {
  const dark = s.theme === "green";
  ctx.fillStyle = dark ? C.green : C.ivory;
  ctx.fillRect(0, 0, W, H);
  // Fine dot texture, as on the site's dark panels; a soft gold arc in one corner.
  ctx.fillStyle = dark ? "rgba(247,243,234,0.06)" : "rgba(20,38,31,0.05)";
  const step = 22 * u;
  for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) { ctx.beginPath(); ctx.arc(x, y, 1.1 * u, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = dark ? "rgba(181,147,63,0.28)" : "rgba(154,122,46,0.22)";
  ctx.lineWidth = 2 * u;
  ctx.beginPath(); ctx.arc(W + 40 * u, -40 * u, Math.min(W, H) * 0.42, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(W + 40 * u, -40 * u, Math.min(W, H) * 0.42 + 26 * u, 0, Math.PI * 2); ctx.stroke();
}

function brandBar(ctx: Ctx, s: Slide, u: number, pad: number) {
  const dark = s.theme === "green";
  const em = images.get("/brand/emblem.svg");
  const size = 64 * u;
  if (em) ctx.drawImage(em, pad, pad, size, size);
  font(ctx, 26 * u, 400);
  ctx.fillStyle = dark ? C.ivory : C.green;
  ctx.textBaseline = "middle";
  ctx.fillText("Academy of", pad + size + 18 * u, pad + size * 0.32);
  ctx.fillText("Legal Assistants", pad + size + 18 * u, pad + size * 0.72);
  ctx.textBaseline = "alphabetic";
}

function footer(ctx: Ctx, spec: Spec, s: Slide, i: number, n: number, W: number, H: number, u: number, pad: number) {
  const dark = s.theme === "green";
  const y = H - pad;
  ctx.strokeStyle = dark ? "rgba(181,147,63,0.6)" : "rgba(154,122,46,0.5)";
  ctx.lineWidth = 1.5 * u;
  ctx.beginPath(); ctx.moveTo(pad, y - 44 * u); ctx.lineTo(W - pad, y - 44 * u); ctx.stroke();
  font(ctx, 22 * u, 600, 3 * u);
  ctx.fillStyle = dark ? C.mutedD : C.inkSoft;
  ctx.fillText(spec.linkLabel.split("/")[0]!.toUpperCase(), pad, y);
  if (n > 1) {
    const label = i < n - 1 ? `${i + 1} / ${n}   SWIPE →` : `${i + 1} / ${n}`;
    const w = ctx.measureText(label).width;
    ctx.fillStyle = dark ? C.cream : C.gold;
    ctx.fillText(label, W - pad - w, y);
  }
}

function eyebrow(ctx: Ctx, text: string, x: number, y: number, s: Slide, u: number, maxW: number) {
  const dark = s.theme === "green";
  ctx.fillStyle = dark ? C.goldL : C.gold;
  ctx.fillRect(x, y - 9 * u, 48 * u, 2.5 * u);
  font(ctx, 24 * u, 600, 4.5 * u);
  ctx.fillStyle = dark ? C.cream : C.gold;
  const lines = wrap(ctx, text.toUpperCase(), maxW - 66 * u).slice(0, 2);
  lines.forEach((l, k) => ctx.fillText(l, x + 66 * u, y + k * 34 * u));
  return y + lines.length * 34 * u;
}

/** A screenshot inside a browser or phone frame; `pan` (0..1) scrolls the screenshot for video. */
function device(ctx: Ctx, name: string, x: number, y: number, w: number, h: number, u: number, dark: boolean, pan = 0) {
  const img = images.get(`/social/screens/${name}.jpg`);
  if (!img) return;
  const mobile = name.startsWith("mobile-");
  ctx.save();
  ctx.shadowColor = dark ? "rgba(0,0,0,0.45)" : "rgba(20,38,31,0.22)";
  ctx.shadowBlur = 50 * u;
  ctx.shadowOffsetY = 18 * u;
  if (mobile) {
    // Phone: keep a 9:19.5 body inside the box.
    const ph = h, pw = Math.min(w, ph * 0.49);
    const px = x + (w - pw) / 2;
    roundRect(ctx, px, y, pw, ph, 46 * u); ctx.fillStyle = "#0E1A15"; ctx.fill();
    ctx.shadowColor = "transparent";
    const inset = 12 * u;
    ctx.save();
    roundRect(ctx, px + inset, y + inset, pw - inset * 2, ph - inset * 2, 36 * u); ctx.clip();
    const sw = pw - inset * 2, scale = sw / img.width, sh = img.height * scale;
    const viewH = ph - inset * 2;
    const off = Math.max(0, sh - viewH) * pan;
    ctx.drawImage(img, px + inset, y + inset - off, sw, sh);
    ctx.restore();
    ctx.fillStyle = "#0E1A15";
    roundRect(ctx, px + pw / 2 - 50 * u, y + inset + 8 * u, 100 * u, 26 * u, 13 * u); ctx.fill();
  } else {
    const bar = 38 * u;
    // Fit the browser frame to the screenshot's proportions, centred in the box.
    const natural = bar + 10 * u + (w - 12 * u) * (img.height / img.width);
    if (h > natural) { y += (h - natural) / 2; h = natural; }
    roundRect(ctx, x, y, w, h, 16 * u); ctx.fillStyle = dark ? "#0E1A15" : "#FFFFFF"; ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = dark ? "#0E1A15" : "#EFE9DC";
    roundRect(ctx, x, y, w, bar + 16 * u, 16 * u); ctx.fill();
    [C.goldL, C.cream, dark ? "#5D6E66" : "#C9C1AE"].forEach((c, k) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + 26 * u + k * 22 * u, y + bar / 2 + 2 * u, 6 * u, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillStyle = dark ? "#22342C" : "#FFFFFF";
    roundRect(ctx, x + 100 * u, y + 9 * u, Math.min(w - 200 * u, 420 * u), bar - 14 * u, 8 * u); ctx.fill();
    font(ctx, 15 * u, 400); ctx.fillStyle = dark ? C.mutedD : C.inkSoft;
    ctx.fillText("academyoflegalassistants.com", x + 116 * u, y + bar / 2 + 7 * u);
    ctx.save();
    ctx.beginPath(); ctx.rect(x + 6 * u, y + bar + 4 * u, w - 12 * u, h - bar - 10 * u); ctx.clip();
    const sw = w - 12 * u, scale = sw / img.width, sh = img.height * scale;
    const viewH = h - bar - 10 * u;
    const zoom = 1 + pan * 0.08;
    const off = Math.max(0, sh - viewH) * pan * 0.6;
    ctx.translate(x + 6 * u + sw / 2, y + bar + 4 * u);
    ctx.scale(zoom, zoom);
    ctx.drawImage(img, -sw / 2, -off, sw, sh);
    ctx.restore();
  }
  ctx.restore();
}

/** Draw one slide. `anim` animates entrances for video; omit for still images. */
export function drawSlide(ctx: Ctx, spec: Spec, i: number, anim: Anim | null = null) {
  const s = spec.slides[i]!;
  const W = spec.w, H = spec.h;
  const u = Math.min(W, H) / 1080;
  const pad = 80 * u;
  const dark = s.theme === "green";
  const single = spec.slides.length === 1;
  const landscape = W / H > 1.25;
  const n = spec.format === "video" ? 1 : spec.slides.length;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  background(ctx, W, H, s, u);
  brandBar(ctx, s, u, pad);
  if (spec.format !== "video") footer(ctx, spec, s, i, n, W, H, u, pad);
  else footer(ctx, spec, s, 0, 1, W, H, u, pad);

  const ink = dark ? C.ivory : C.green;
  const soft = dark ? C.mutedD : C.inkSoft;
  const top = pad + 64 * u + 70 * u;
  const bottom = H - pad - 80 * u - (single && s.kind !== "cta" ? 120 * u : 0);
  const hasScreen = !!s.screen && images.has(`/social/screens/${s.screen}.jpg`);
  const textW = landscape && hasScreen ? W * 0.46 - pad : W - pad * 2;
  // Portrait: the screen takes the lower part; landscape: the right half.
  const screenBox = hasScreen
    ? landscape
      ? { x: W * 0.5, y: top - 20 * u, w: W * 0.5 - pad, h: bottom - top + 20 * u }
      : { x: pad, y: top + (bottom - top) * 0.46, w: W - pad * 2, h: (bottom - top) * 0.54 }
    : null;
  const textBottom = screenBox && !landscape ? screenBox.y - 40 * u : bottom;

  const fade = (at: number, draw: () => void) => {
    const e = enter(anim, at);
    if (e.o <= 0) return;
    ctx.save(); ctx.globalAlpha = e.o; ctx.translate(0, e.dy); draw(); ctx.restore();
  };

  if (s.kind === "cta") {
    const em = images.get("/brand/emblem.svg");
    const es = Math.min(W, H) * 0.26;
    let y = H * 0.24;
    fade(0, () => { if (em) ctx.drawImage(em, (W - es) / 2, y, es, es); });
    y += es + 80 * u;
    fade(0.25, () => {
      const t = fit(ctx, s.title ?? spec.cta, W - pad * 2, 220 * u, 92 * u, 48 * u, 400, 1.1, 2);
      ctx.fillStyle = ink; ctx.textAlign = "center";
      t.lines.forEach((l, k) => ctx.fillText(l, W / 2, y + t.size + k * t.size * 1.1));
      ctx.textAlign = "left";
    });
    fade(0.5, () => {
      font(ctx, 38 * u, 600, 1 * u);
      const label = s.body ?? spec.linkLabel;
      const tw = ctx.measureText(label).width + 80 * u;
      const by = y + 230 * u;
      roundRect(ctx, (W - tw) / 2, by, tw, 90 * u, 6 * u); ctx.fillStyle = C.gold; ctx.fill();
      ctx.fillStyle = C.ivory; ctx.textAlign = "center"; ctx.fillText(label, W / 2, by + 58 * u); ctx.textAlign = "left";
    });
    ctx.restore();
    return;
  }

  let y = top;
  // Text is laid out first, then shifted down to sit in the free space when there is no screenshot below it.
  const ops: (() => void)[] = [];
  const later = (at: number, draw: () => void) => { ops.push(() => fade(at, draw)); };
  if (s.eyebrow) {
    const ey = s.eyebrow, ey0 = y + 20 * u;
    later(0, () => { eyebrow(ctx, ey, pad, ey0, s, u, textW); });
    font(ctx, 24 * u, 600, 4.5 * u);
    y = ey0 + Math.min(2, wrap(ctx, ey.toUpperCase(), textW - 66 * u).length) * 34 * u + 30 * u;
  }

  if (s.kind === "stat" || s.kind === "price") {
    const stat = s.stat ?? "";
    const sy = y;
    later(0.15, () => {
      const t = fit(ctx, stat, textW, 260 * u, (landscape ? 190 : 230) * u, 90 * u, 400, 1, 1);
      ctx.fillStyle = dark ? C.goldL : C.gold;
      ctx.fillText(t.lines[0] ?? "", pad, sy + t.size * 0.9);
    });
    font(ctx, 230 * u, 400);
    const t0 = fit(ctx, stat, textW, 260 * u, (landscape ? 190 : 230) * u, 90 * u, 400, 1, 1);
    y += t0.size * 1.02 + 20 * u;
  }

  const roomy = !hasScreen && !landscape;
  const titleStart = s.kind === "cover" ? (landscape ? 84 : 104) : (landscape ? 64 : roomy ? 88 : 72);
  if (s.title) {
    const avail = (textBottom - y) * (s.body || s.bullets ? 0.55 : 1);
    font(ctx, titleStart * u, 400);
    const t = fit(ctx, s.title, textW, avail, titleStart * u, 40 * u, 400, 1.08);
    const ty = y;
    later(0.2, () => { font(ctx, t.size, 400); ctx.fillStyle = ink; t.lines.forEach((l, k) => ctx.fillText(l, pad, ty + t.size * 0.95 + k * t.size * 1.08)); });
    y += t.lines.length * t.size * 1.08 + 34 * u;
  }

  if (s.bullets?.length) {
    const avail = textBottom - y;
    let size = (roomy ? 48 : 40) * u;
    let laid: string[][] = [];
    for (; size > 24 * u; size -= 2 * u) {
      font(ctx, size, 400);
      laid = s.bullets.map((b) => wrap(ctx, b, textW - 48 * u));
      const hgt = laid.reduce((sum, l) => sum + l.length * size * 1.3 + size * 0.7, 0);
      if (hgt <= avail) break;
    }
    let by = y;
    laid.forEach((lines, k) => {
      const yy = by;
      later(0.45 + k * 0.18, () => {
        ctx.fillStyle = dark ? C.goldL : C.gold;
        ctx.fillRect(pad, yy + size * 0.42, size * 0.32, size * 0.32);
        font(ctx, size, 400); ctx.fillStyle = ink;
        lines.forEach((l, j) => ctx.fillText(l, pad + 48 * u, yy + size + j * size * 1.3));
      });
      by += lines.length * size * 1.3 + size * 0.7;
    });
    y = by;
  } else if (s.body) {
    const noTitle = !s.title;
    const start = noTitle ? (landscape ? 54 : 66) * u : (roomy ? 46 : s.kind === "cover" ? 40 : 38) * u;
    const t = fit(ctx, s.body, textW, textBottom - y, start, 26 * u, 400, noTitle ? 1.28 : 1.42);
    const by = y;
    later(noTitle ? 0.2 : 0.45, () => { font(ctx, t.size, 400); ctx.fillStyle = noTitle ? ink : soft; t.lines.forEach((l, k) => ctx.fillText(l, pad, by + t.size + k * t.size * (noTitle ? 1.28 : 1.42))); });
    y += t.lines.length * t.size * 1.42;
  }

  const shift = !screenBox || landscape ? Math.max(0, (textBottom - y) * 0.42) : 0;
  ctx.save(); ctx.translate(0, shift); ops.forEach((o) => o()); ctx.restore();

  if (screenBox && s.screen) {
    const sb = screenBox, name = s.screen;
    const e = enter(anim, 0.7);
    if (e.o > 0) {
      ctx.save(); ctx.globalAlpha = e.o; ctx.translate(0, e.dy * 2);
      const pan = anim ? Math.min(1, Math.max(0, (anim.t - 1) / Math.max(1, anim.dur - 1.4))) : 0;
      device(ctx, name, sb.x, sb.y, sb.w, sb.h, u, dark, pan);
      ctx.restore();
    }
  }

  if (single) {
    // Static images carry the call to action.
    const by = H - pad - 80 * u - 100 * u;
    font(ctx, 32 * u, 600, 0.5 * u);
    const label = `${spec.cta}  →`;
    const tw = ctx.measureText(label).width + 64 * u;
    roundRect(ctx, pad, by, tw, 76 * u, 6 * u); ctx.fillStyle = C.gold; ctx.fill();
    ctx.fillStyle = C.ivory; ctx.fillText(label, pad + 32 * u, by + 50 * u);
    font(ctx, 26 * u, 400, 0); ctx.fillStyle = soft;
    ctx.fillText(spec.linkLabel, pad + tw + 28 * u, by + 48 * u);
  }

  if (anim && spec.format === "video") {
    // Thin gold progress line at the very top.
    ctx.fillStyle = dark ? C.goldL : C.gold;
    ctx.fillRect(0, 0, W * Math.min(1, anim.t / anim.dur), 6 * u);
  }
  ctx.restore();
}

/* ---------- video ---------- */

export const sceneLength = (s: Slide) => (s.kind === "cta" ? 3.2 : s.kind === "list" ? 3.4 + (s.bullets?.length ?? 0) * 0.5 : s.screen ? 4.6 : s.body && s.body.length > 140 ? 5 : 3.6);
export const videoLength = (spec: Spec) => spec.slides.reduce((t, s) => t + sceneLength(s), 0);
const XFADE = 0.45;

/** Draw the video frame at time t (seconds). Scenes cross-fade into each other. */
export function drawVideoFrame(ctx: Ctx, spec: Spec, t: number, scratch: HTMLCanvasElement) {
  let start = 0;
  for (let i = 0; i < spec.slides.length; i++) {
    const len = sceneLength(spec.slides[i]!);
    if (t < start + len || i === spec.slides.length - 1) {
      const local = t - start;
      drawSlide(ctx, spec, i, { t: local, dur: len });
      const next = spec.slides[i + 1];
      if (next && local > len - XFADE) {
        const sc = scratch.getContext("2d")!;
        drawSlide(sc, spec, i + 1, { t: 0, dur: sceneLength(next) });
        ctx.save(); ctx.globalAlpha = (local - (len - XFADE)) / XFADE; ctx.drawImage(scratch, 0, 0); ctx.restore();
      }
      return;
    }
    start += len;
  }
}

export function videoMime(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const [mime, ext] of [["video/mp4;codecs=avc1.42E01F", "mp4"], ["video/mp4;codecs=avc1", "mp4"], ["video/mp4", "mp4"], ["video/webm;codecs=vp9", "webm"], ["video/webm", "webm"]] as const) {
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  }
  return null;
}

/** Record the video in real time from a canvas. Calls onProgress(0..1). */
export async function recordVideo(spec: Spec, canvas: HTMLCanvasElement, onProgress: (p: number) => void): Promise<{ blob: Blob; ext: string }> {
  const kind = videoMime();
  if (!kind) throw new Error("This browser cannot record video. Use a recent version of Chrome or Edge.");
  const ctx = canvas.getContext("2d")!;
  const scratch = document.createElement("canvas");
  scratch.width = spec.w; scratch.height = spec.h;
  const total = videoLength(spec);
  const stream = canvas.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: kind.mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<void>((res) => { rec.onstop = () => res(); });
  drawVideoFrame(ctx, spec, 0, scratch);
  rec.start(250);
  const t0 = performance.now();
  await new Promise<void>((res) => {
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      drawVideoFrame(ctx, spec, Math.min(t, total), scratch);
      onProgress(Math.min(1, t / total));
      if (t >= total + 0.3) res(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  rec.stop();
  await done;
  stream.getTracks().forEach((tr) => tr.stop());
  return { blob: new Blob(chunks, { type: kind.mime.split(";")[0] }), ext: kind.ext };
}

/* ---------- exports ---------- */

export const canvasBlob = (c: HTMLCanvasElement, type = "image/png", q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Export failed"))), type, q));

export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (d: Uint8Array) => { let c = 0xffffffff; for (const b of d) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** Minimal ZIP (stored, no compression: PNGs are already compressed). */
export function zip(files: { name: string; data: Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
    c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + size;
  }
  const csize = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)] as BlobPart[], { type: "application/zip" });
}

/** PDF with one full-page JPEG per slide (LinkedIn document carousels). Page size in points = pixels × 0.5. */
export function pdf(pages: { jpeg: Uint8Array; w: number; h: number }[]): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (x: string | Uint8Array) => { const b = typeof x === "string" ? enc.encode(x) : x; chunks.push(b); len += b.length; };
  const obj = (id: number, body: (string | Uint8Array)[]) => { offsets[id] = len; push(`${id} 0 obj\n`); body.forEach(push); push("\nendobj\n"); };
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const n = pages.length;
  const pageId = (i: number) => 3 + i * 3, imgId = (i: number) => 4 + i * 3, contId = (i: number) => 5 + i * 3;
  obj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  obj(2, [`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] >>`]);
  pages.forEach((p, i) => {
    const pw = p.w / 2, ph = p.h / 2;
    obj(pageId(i), [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im${i} ${imgId(i)} 0 R >> >> /Contents ${contId(i)} 0 R >>`]);
    obj(imgId(i), [`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, "\nendstream"]);
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im${i} Do Q`;
    obj(contId(i), [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]);
  });
  const xref = len;
  const total = 3 + n * 3;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let i = 1; i < total; i++) push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}
