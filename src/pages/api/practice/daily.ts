import type { APIRoute } from "astro";
import { answerDaily } from "~/lib/server/engagement";
import { rateLimit } from "~/lib/server/security";
import { apiUser, bad, json, readBody } from "~/lib/web/http";

/** One attempt per London day; the daily_results primary key makes repeats a no-op. */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  if (!(await rateLimit(`daily:${u.id}`, 20, 60))) return bad("Too many requests.", 429);
  const b = await readBody(ctx.request);
  const response = Array.isArray(b.response) ? b.response.slice(0, 12).map((x: unknown) => String(x).slice(0, 200)) : [];
  if (!response.length) return bad("Choose an answer first.");
  try {
    return json({ ok: true, ...(await answerDaily(u.id, response)) });
  } catch (e) {
    return bad((e as Error).message);
  }
};
