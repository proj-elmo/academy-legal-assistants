import type { APIRoute } from "astro";
import { getEnv } from "~/lib/server/env";
import { timingSafeEqual } from "~/lib/server/crypto";
import { runScheduled } from "~/lib/server/cron";
import { json } from "~/lib/web/http";

/** Manual trigger for the daily jobs (operations / testing). Bearer CRON_SECRET required. */
export const POST: APIRoute = async ({ request, url }) => {
  const secret = getEnv().CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(auth, `Bearer ${secret}`)) return new Response("Not found", { status: 404 });
  const jobs = url.searchParams.get("jobs")?.split(",").filter(Boolean);
  return json({ ok: true, results: await runScheduled(jobs) });
};
