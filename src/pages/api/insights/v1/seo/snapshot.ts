import type { APIRoute } from "astro";
import { fail, handle, ok } from "~/lib/server/insights-api";
import { SNAPSHOT_TABLES, snapshotPage } from "~/lib/server/seo-snapshot";

/** GET (seo): ?table=&offset=&limit= — one page of a table the offline analysis reads. Without ?table, lists the tables. */
export const GET: APIRoute = (ctx) => handle(ctx, "seo", async () => {
  const sp = ctx.url.searchParams;
  const table = sp.get("table");
  if (!table) return ok(SNAPSHOT_TABLES);
  if (!(SNAPSHOT_TABLES as readonly string[]).includes(table)) return fail("Unknown table");
  const limit = Math.min(table === "ins_articles" ? 25 : 500, Math.max(1, Number(sp.get("limit") ?? 500) || 500));
  const offset = Math.max(0, Number(sp.get("offset") ?? 0) || 0);
  const { rows, more } = await snapshotPage(table, offset, limit);
  return ok(rows, { table, offset, limit, more });
});
