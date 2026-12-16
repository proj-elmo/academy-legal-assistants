import type { APIRoute } from "astro";
import { exportUserData } from "~/lib/server/engagement";
import { audit, rateLimit } from "~/lib/server/security";
import { apiUser, bad } from "~/lib/web/http";

/** Download a JSON copy of the signed-in person's own data (UK GDPR Art. 15/20). */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  if (!(await rateLimit(`export:${u.id}`, 5, 3600))) return bad("You can download your data up to five times an hour.", 429);
  const data = await exportUserData(u.id);
  await audit(u.id, "account.data_exported", u.id, null, ctx.request);
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="ala-data-export-${day}.json"`,
      "cache-control": "no-store",
    },
  });
};
