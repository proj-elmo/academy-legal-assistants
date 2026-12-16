import type { APIRoute } from "astro";
import { certificatePdfCached, getCertificate } from "~/lib/server/certification";

/** Certificate PDF: available to the holder (while valid) and to administrators. */
export const GET: APIRoute = async ({ params, locals }) => {
  const u = locals.user;
  const id = String(params.id ?? "").toUpperCase();
  const cert = await getCertificate(id);
  const allowed = !!u && !!cert && ((u.id === cert.user_id && cert.status === "valid") || u.role === "admin");
  if (!allowed) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const bytes = await certificatePdfCached(cert);
  return new Response(bytes as unknown as BodyInit, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="ALA-certificate-${cert.credential_id}.pdf"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
};
