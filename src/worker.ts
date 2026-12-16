import { handle } from "@astrojs/cloudflare/handler";
export default {
  fetch: handle,
  async scheduled(_c: unknown, env: any, ctx: ExecutionContext) {
    console.log("cron");
  },
};
