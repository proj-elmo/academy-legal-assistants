import { handle } from "@astrojs/cloudflare/handler";

export default {
  fetch: handle,
  async scheduled(_controller: ScheduledController, _env: unknown, ctx: ExecutionContext) {
    const { runScheduled } = await import("./lib/server/cron");
    ctx.waitUntil(
      runScheduled().then(
        (r) => console.log("cron", JSON.stringify(r.map((x) => ({ job: x.job, ok: x.ok, ms: x.ms })))),
        (e) => console.error("cron failed", e),
      ),
    );
  },
};
