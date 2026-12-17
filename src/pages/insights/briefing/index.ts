import type { APIRoute } from "astro";

/** The separate ALA Briefing page was retired: the sign-up lives on /insights (and on every article). */
export const GET: APIRoute = () => new Response(null, { status: 301, headers: { location: "/insights#briefing" } });
