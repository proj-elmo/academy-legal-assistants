import type { APIRoute } from "astro";
import { handle, ok } from "~/lib/server/insights-api";
import { buildTopicalMap } from "~/lib/server/seo-registry";

/** GET (seo): the topical map — clusters, cornerstones, pages, link density and coverage gaps. */
export const GET: APIRoute = (ctx) => handle(ctx, "seo", async () => ok(await buildTopicalMap()));
