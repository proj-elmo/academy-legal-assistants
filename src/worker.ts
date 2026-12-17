import { handle } from "@astrojs/cloudflare/handler";

export default {
  fetch: handle,
  async scheduled(controller: ScheduledController, _env: unknown, ctx: ExecutionContext) {
    const { runScheduled, HOURLY_JOBS } = await import("./lib/server/cron");
    // The hourly trigger runs only the light jobs; the daily trigger runs everything.
    const hourly = controller.cron === "23 * * * *";
    ctx.waitUntil(
      runScheduled(hourly ? HOURLY_JOBS : undefined).then(
        (r) => console.log("cron", JSON.stringify(r.map((x) => ({ job: x.job, ok: x.ok, ms: x.ms })))),
        (e) => console.error("cron failed", e),
      ),
    );
  },
};
