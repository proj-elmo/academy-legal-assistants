import { PDFDocument, rgb, type PDFPage, type PDFFont } from "pdf-lib";
import { embedBrandFont } from "./pdf-font";
import { GSN_BOOK_TTF, GSN_SEMIBOLD_TTF, GSN_BOOK_METRICS, GSN_SEMIBOLD_METRICS, GSN_BOOK_BADGE_WOFF2, GSN_SEMIBOLD_BADGE_WOFF2 } from "./brand-fonts";
import qrcode from "qrcode-generator";
import { first, run } from "./db";
import { appUrl, getEnv } from "./env";
import { crockford } from "./crypto";
import { COURSE } from "../content";
import { COURSE_ID, getMemberStatus } from "./status";
import { refreshProfileTier } from "./directory";
import { sendEmail } from "./email";
import { audit } from "./security";
import { track } from "./analytics";
import { evaluateAchievements, pathState } from "./learning";
import { fmtDate } from "./time";
import { startFirstPeriod } from "./cpd";

/**
 * Certification. A certificate is issued automatically only when the server confirms that
 * every mandatory assessment, every certification simulation and the final examination
 * have been passed. Payment, XP or lesson views alone never lead to certification.
 */

export const CREDENTIAL_RE = /^ALA-\d{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/;

export async function issueCertificate(userId: string, examAssessmentId: string, score: number) {
  const existing = await first<{ credential_id: string }>("SELECT credential_id FROM certificates WHERE user_id = ? AND course_id = ?", userId, COURSE_ID);
  if (existing) return existing.credential_id;
  const exam = await first<{ passed: number; kind: string }>("SELECT passed, kind FROM assessments WHERE id = ? AND user_id = ?", examAssessmentId, userId);
  if (!exam || exam.kind !== "exam" || !exam.passed) throw new Error("Certification requires a passed final examination.");
  const st = await getMemberStatus(userId);
  const path = await pathState(userId, st.enrolled);
  if (!st.enrolled || !path.allAssessmentsPassed || path.certSimsPassed < path.certSimsTotal) throw new Error("Certification requirements are not complete.");
  // Instalments in arrears: the certificate waits until payments are up to date (payments.ts issues it then).
  const { instalmentArrears, grantIncludedMembership } = await import("./payments");
  if (await instalmentArrears(userId)) {
    await audit(userId, "certificate.withheld", examAssessmentId, { reason: "instalments in arrears" });
    return null;
  }
  const u = await first<{ name: string; email: string }>("SELECT name, email FROM users WHERE id = ?", userId);
  if (!u) throw new Error("User not found");
  const credential = `ALA-${new Date().getUTCFullYear()}-${crockford(4)}-${crockford(4)}`;
  const issuedAt = Date.now();
  await run(
    "INSERT INTO certificates (credential_id, user_id, course_id, holder_name, issued_at, status, exam_assessment_id, exam_score) VALUES (?, ?, ?, ?, ?, 'valid', ?, ?)",
    credential, userId, COURSE_ID, u.name, issuedAt, examAssessmentId, score,
  );
  // The first annual certification period starts on the day of certification.
  await startFirstPeriod(userId, issuedAt);
  // ALA Complete: the included months of membership start on certification.
  await grantIncludedMembership(userId, issuedAt);
  await refreshProfileTier(userId);
  await audit(userId, "certificate.issued", credential);
  await track("certified", { userId });
  await sendEmail("certification", u.email, { name: u.name, credential }, userId);
  await evaluateAchievements(userId);
  return credential;
}

export async function getCertificate(credentialId: string) {
  if (!CREDENTIAL_RE.test(credentialId)) return null;
  return first<{ credential_id: string; user_id: string; holder_name: string; issued_at: number; status: string; revoked_reason: string | null; exam_score: number | null }>(
    "SELECT * FROM certificates WHERE credential_id = ?",
    credentialId,
  );
}

export function verifyUrl(credentialId: string) {
  return appUrl(`/verify/${credentialId}`);
}

export function linkedInUrl(cert: { credential_id: string; issued_at: number }) {
  const d = new Date(cert.issued_at);
  const p = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: COURSE.designation,
    organizationName: "Academy of Legal Assistants",
    issueYear: String(d.getUTCFullYear()),
    issueMonth: String(d.getUTCMonth() + 1),
    certUrl: verifyUrl(cert.credential_id),
    certId: cert.credential_id,
  });
  return `https://www.linkedin.com/profile/add?${p}`;
}

// ------------------------------------------------------------------ QR code

export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

export function qrSvg(text: string, size = 160, fg = "#14261F"): string {
  const m = qrMatrix(text);
  const n = m.length;
  const q = 2;
  let path = "";
  m.forEach((row, r) => row.forEach((d, c) => { if (d) path += `M${c + q} ${r + q}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + q * 2} ${n + q * 2}" width="${size}" height="${size}" role="img" aria-label="QR code linking to the verification page" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="${fg}"/></svg>`;
}

// ------------------------------------------------------------------ badges (SVG)

/** Gill Sans Nova embedded in the badge: it is often shown as an <img>, which cannot fetch webfonts. */
export const BADGE_FONT_STYLE = `<style>@font-face{font-family:"GSN Badge";src:url(data:font/woff2;base64,${GSN_BOOK_BADGE_WOFF2}) format("woff2");font-weight:300 499}@font-face{font-family:"GSN Badge";src:url(data:font/woff2;base64,${GSN_SEMIBOLD_BADGE_WOFF2}) format("woff2");font-weight:500 900}</style>`;
export const BADGE_FONT = `'GSN Badge', 'Gill Sans Nova', 'Gill Sans', sans-serif`;

export function badgeSvg(kind: "certified" | "active", opts: { credential?: string; year?: string; validUntil?: string } = {}): string {
  const active = kind === "active";
  const ring = active ? "#9A7A2E" : "#14261F";
  const field = active ? "#14261F" : "#F7F3EA";
  const ink = active ? "#F3E6C0" : "#14261F";
  // Active = current Active ALA Certified status (membership + annual CPD); otherwise the earned, historical qualification.
  const label = active ? "ACTIVE ALA CERTIFIED" : "CERTIFIED LEGAL ASSISTANT";
  const ticks = Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2;
    const r1 = 112, r2 = i % 4 === 0 ? 104 : 108;
    return `<line x1="${(120 + r1 * Math.cos(a)).toFixed(1)}" y1="${(120 + r1 * Math.sin(a)).toFixed(1)}" x2="${(120 + r2 * Math.cos(a)).toFixed(1)}" y2="${(120 + r2 * Math.sin(a)).toFixed(1)}" stroke="${ring}" stroke-width="1.2"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img" aria-label="Academy of Legal Assistants — ${label.toLowerCase()} badge">
${BADGE_FONT_STYLE}<defs><path id="arcTop" d="M 38 120 A 82 82 0 0 1 202 120"/><path id="arcBot" d="M 46 128 A 74 74 0 0 0 194 128"/></defs>
<circle cx="120" cy="120" r="118" fill="${field}" stroke="${ring}" stroke-width="3"/>${ticks}
<circle cx="120" cy="120" r="98" fill="none" stroke="${ring}" stroke-width="1"/>
<circle cx="120" cy="120" r="62" fill="none" stroke="${ring}" stroke-width="1.5"/>
<text font-family="${BADGE_FONT}" font-size="11" letter-spacing="1.6" fill="${ink}"><textPath href="#arcTop" startOffset="50%" text-anchor="middle">ACADEMY OF LEGAL ASSISTANTS</textPath></text>
<text font-family="${BADGE_FONT}" font-size="9.5" font-weight="700" letter-spacing="2.4" fill="${ring === "#14261F" && !active ? "#9A7A2E" : ink}"><textPath href="#arcBot" startOffset="50%" text-anchor="middle">${label}</textPath></text>
<g transform="translate(120 100) scale(0.85)" fill="none" stroke="${ink}" stroke-width="2.2" stroke-linecap="square">
<path d="M-26 22 V-4 A26 26 0 0 1 26 -4 V22"/><path d="M-15 22 V-2 A15 15 0 0 1 15 -2 V22"/><line x1="-34" y1="22" x2="34" y2="22"/><line x1="-30" y1="28" x2="30" y2="28"/></g>
<text x="120" y="143" text-anchor="middle" font-family="${BADGE_FONT}" font-size="14" fill="${ink}" letter-spacing="2">ACLA</text>
${active && opts.validUntil
  ? `<text x="120" y="157" text-anchor="middle" font-family="${BADGE_FONT}" font-size="6.5" fill="${ink}" letter-spacing="1.2">ACTIVE UNTIL</text><text x="120" y="167" text-anchor="middle" font-family="${BADGE_FONT}" font-size="7.5" font-weight="700" fill="${ink}" letter-spacing="0.8">${opts.validUntil.toUpperCase()}</text>`
  : opts.year ? `<text x="120" y="160" text-anchor="middle" font-family="${BADGE_FONT}" font-size="7.5" fill="${ink}" letter-spacing="1.5">EARNED ${opts.year}</text>` : ""}
</svg>`;
}

// ------------------------------------------------------------------ PDF certificate

const NAVY = rgb(0x14 / 255, 0x26 / 255, 0x1f / 255);
const GOLD = rgb(0x9a / 255, 0x7a / 255, 0x2e / 255);
const IVORY = rgb(0xfa / 255, 0xf6 / 255, 0xec / 255);
const MUTED = rgb(0.36, 0.39, 0.38);

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Keep only characters the embedded font can draw: accents outside it fall back to the base letter, anything else to "?". */
function drawable(font: PDFFont, text: string): string {
  const ok = new Set(font.getCharacterSet());
  return [...text].map((ch) => {
    if (ok.has(ch.codePointAt(0)!)) return ch;
    const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return base && [...base].every((c) => ok.has(c.codePointAt(0)!)) ? base : "?";
  }).join("");
}

function centred(page: PDFPage, text: string, y: number, font: PDFFont, size: number, color = NAVY, spacing = 0) {
  const w = font.widthOfTextAtSize(text, size) + spacing * (text.length - 1);
  const x = (page.getWidth() - w) / 2;
  if (!spacing) page.drawText(text, { x, y, size, font, color });
  else {
    let cx = x;
    for (const ch of text) {
      page.drawText(ch, { x: cx, y, size, font, color });
      cx += font.widthOfTextAtSize(ch, size) + spacing;
    }
  }
}

function fitSize(font: PDFFont, text: string, max: number, maxWidth: number) {
  let s = max;
  while (s > 14 && font.widthOfTextAtSize(text, s) > maxWidth) s -= 1;
  return s;
}

export async function certificatePdf(cert: { credential_id: string; holder_name: string; issued_at: number }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`ALA Certified Legal Assistant — ${cert.holder_name}`);
  pdf.setAuthor("Academy of Legal Assistants");
  pdf.setSubject(`Credential ${cert.credential_id}`);
  pdf.setCreator("Academy of Legal Assistants");
  const page = pdf.addPage([841.89, 595.28]); // A4 landscape
  const W = page.getWidth(), H = page.getHeight();
  // Gill Sans Nova throughout (the brand's only typeface): Book for text, SemiBold for labels.
  const book = embedBrandFont(pdf, b64(GSN_BOOK_TTF), GSN_BOOK_METRICS, "GillSansNova-Book");
  const semi = embedBrandFont(pdf, b64(GSN_SEMIBOLD_TTF), GSN_SEMIBOLD_METRICS, "GillSansNova-SemiBold");
  const serif = book, serifItalic = book, sans = book, sansBold = semi;
  cert = { ...cert, holder_name: drawable(book, cert.holder_name) };

  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: IVORY });
  page.drawRectangle({ x: 22, y: 22, width: W - 44, height: H - 44, borderColor: NAVY, borderWidth: 2.2 });
  page.drawRectangle({ x: 30, y: 30, width: W - 60, height: H - 60, borderColor: GOLD, borderWidth: 0.8 });
  // Corner ornaments
  for (const [cx, cy] of [[30, 30], [W - 30, 30], [30, H - 30], [W - 30, H - 30]]) {
    page.drawRectangle({ x: cx - 5, y: cy - 5, width: 10, height: 10, color: IVORY, borderColor: GOLD, borderWidth: 0.8, rotate: { type: "degrees" as any, angle: 45 } as any });
  }
  // Emblem: arch within rings
  const ex = W / 2, ey = H - 108;
  page.drawCircle({ x: ex, y: ey, size: 34, borderColor: NAVY, borderWidth: 1.4 });
  page.drawCircle({ x: ex, y: ey, size: 29, borderColor: GOLD, borderWidth: 0.6 });
  page.drawSvgPath("M-13 12 V-2 A13 13 0 0 1 13 -2 V12 M-7.5 12 V-1 A7.5 7.5 0 0 1 7.5 -1 V12 M-17 12 H17 M-15 16 H15", { x: ex, y: ey, borderColor: NAVY, borderWidth: 1.6, scale: 1 });

  centred(page, "ACADEMY OF LEGAL ASSISTANTS", H - 168, sansBold, 10.5, NAVY, 3.2);
  centred(page, "This is to certify that", H - 222, serifItalic, 15, MUTED);
  const nameSize = fitSize(serif, cert.holder_name, 40, W - 200);
  centred(page, cert.holder_name, H - 270, serif, nameSize, NAVY);
  page.drawLine({ start: { x: W / 2 - 170, y: H - 284 }, end: { x: W / 2 + 170, y: H - 284 }, thickness: 0.6, color: GOLD });
  centred(page, "has successfully completed the programme and assessments of the", H - 312, serif, 14, MUTED);
  centred(page, "ALA Certified Legal Assistant", H - 350, serif, 30, NAVY);
  centred(page, "and is entitled to use the designation ALA Certified Legal Assistant (ACLA)", H - 378, serifItalic, 13, MUTED);

  // Footer: issue date, credential, QR
  const fy = 92;
  page.drawText("DATE OF ISSUE", { x: 92, y: fy + 30, size: 7.5, font: sansBold, color: GOLD });
  page.drawText(fmtDate(cert.issued_at), { x: 92, y: fy + 12, size: 13, font: serif, color: NAVY });
  page.drawText("CREDENTIAL IDENTIFIER", { x: 92, y: fy - 14, size: 7.5, font: sansBold, color: GOLD });
  page.drawText(cert.credential_id, { x: 92, y: fy - 32, size: 13, font: serif, color: NAVY });

  const url = verifyUrl(cert.credential_id);
  const m = qrMatrix(url);
  const qs = 78, cell = qs / m.length, qx = W - 92 - qs, qy = fy - 40;
  page.drawRectangle({ x: qx - 4, y: qy - 4, width: qs + 8, height: qs + 8, color: rgb(1, 1, 1) });
  m.forEach((row, r) => row.forEach((d, c) => { if (d) page.drawRectangle({ x: qx + c * cell, y: qy + qs - (r + 1) * cell, width: cell + 0.05, height: cell + 0.05, color: NAVY }); }));
  const vt = "Verify at " + url.replace(/^https?:\/\//, "");
  page.drawText(vt, { x: qx + qs - sans.widthOfTextAtSize(vt, 7), y: qy - 16, size: 7, font: sans, color: MUTED });

  const note = "Certification confirms successful completion of the Academy's programme and assessment. It is not a regulated legal qualification and does not confer solicitor status.";
  centred(page, note, 46, sans, 6.8, MUTED);
  return pdf.save();
}

/** Certificates are rendered on demand and cached in R2 (zero marginal storage cost until requested). */
export async function certificatePdfCached(cert: { credential_id: string; holder_name: string; issued_at: number }): Promise<Uint8Array> {
  const key = `certificates/${cert.credential_id}-v1.pdf`;
  const files = getEnv().FILES;
  if (!files) return certificatePdf(cert);
  try {
    const obj = await files.get(key);
    if (obj) return new Uint8Array(await obj.arrayBuffer());
  } catch { /* fall through */ }
  const bytes = await certificatePdf(cert);
  try { await files.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } }); } catch { /* cache is best-effort */ }
  return bytes;
}
