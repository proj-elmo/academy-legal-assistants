import type { APIRoute } from "astro";
import { BADGE_FONT, BADGE_FONT_STYLE, badgeSvg, getCertificate } from "~/lib/server/certification";
import { first } from "~/lib/server/db";
import { getMemberStatus } from "~/lib/server/status";
import { fmtDate } from "~/lib/server/time";

const invalid = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img" aria-label="Credential not verified">${BADGE_FONT_STYLE}
<circle cx="120" cy="120" r="118" fill="#efece4" stroke="#9a9f9c" stroke-width="3"/>
<text x="120" y="112" text-anchor="middle" font-family="${BADGE_FONT}" font-size="13" font-weight="700" letter-spacing="2" fill="#5a6360">CREDENTIAL</text>
<text x="120" y="132" text-anchor="middle" font-family="${BADGE_FONT}" font-size="13" font-weight="700" letter-spacing="2" fill="#5a6360">NOT VERIFIED</text>
<text x="120" y="156" text-anchor="middle" font-family="${BADGE_FONT}" font-size="10" fill="#5a6360">academy of legal assistants</text>
</svg>`;

/** Public, embeddable badge reflecting the credential's live status. Cached briefly. */
export const GET: APIRoute = async ({ params }) => {
  const id = String(params.id ?? "").toUpperCase();
  const cert = await getCertificate(id);
  const holder = cert ? await first<{ status: string }>("SELECT status FROM users WHERE id = ?", cert.user_id) : null;
  let svg = invalid;
  const status = cert ? 200 : 404;
  if (cert && cert.status === "valid" && holder?.status === "active") {
    const st = await getMemberStatus(cert.user_id);
    svg = st.activeVerified
      ? badgeSvg("active", { credential: cert.credential_id, year: String(new Date(cert.issued_at).getUTCFullYear()), validUntil: st.verificationValidUntil ? fmtDate(st.verificationValidUntil) : undefined })
      : badgeSvg("certified", { credential: cert.credential_id, year: String(new Date(cert.issued_at).getUTCFullYear()) });
  }
  return new Response(svg, {
    status,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=300, s-maxage=300",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      "access-control-allow-origin": "*",
      "cross-origin-resource-policy": "cross-origin",
      "x-content-type-options": "nosniff",
    },
  });
};
