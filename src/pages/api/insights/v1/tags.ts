import type { APIRoute } from "astro";
import { all } from "~/lib/server/db";
import { handle, ok } from "~/lib/server/insights-api";

/** GET (read): tags (with usage), categories and series. */
export const GET: APIRoute = (ctx) => handle(ctx, "read", async () => {
  const tags = await all("SELECT t.*, (SELECT COUNT(*) FROM ins_article_tags x WHERE x.tag_id = t.id) AS articles FROM ins_tags t ORDER BY name");
  const categories = await all("SELECT * FROM ins_categories ORDER BY sort");
  const series = await all("SELECT * FROM ins_series ORDER BY name");
  return ok({ tags, categories, series });
});
