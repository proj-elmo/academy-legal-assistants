import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import sitemap from "@astrojs/sitemap";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

/**
 * lastmod for a static page: the date of the last commit that touched its page file. Omitted when
 * git history is unavailable rather than guessed (an inaccurate lastmod is ignored by search engines).
 */
function lastmodFor(pathname) {
  const base = pathname === "/" ? "index" : pathname.replace(/^\/|\/$/g, "");
  const files = [`src/pages/${base}.astro`, `src/pages/${base}/index.astro`].filter((f) => existsSync(f));
  if (!files.length) return undefined;
  try {
    return execFileSync("git", ["log", "-1", "--format=%cI", "--", ...files], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

export default defineConfig({
  site: "https://academyoflegalassistants.com",
  output: "server",
  session: false,
  trailingSlash: "ignore",
  // sitemap-0.xml lists the static marketing pages only. /insights and its articles are in
  // sitemap-insights.xml and indexable directory profiles in sitemap-directory.xml (both on demand).
  // Private, noindex and redirecting routes are excluded here and carry noindex (see middleware).
  integrations: [sitemap({
    // The on-demand sitemaps are listed in the index too, so one submitted URL covers the whole site.
    customSitemaps: ["https://academyoflegalassistants.com/sitemap-insights.xml", "https://academyoflegalassistants.com/sitemap-directory.xml"],
    filter: (page) => !/^\/(dashboard|learn|admin|account|checkout|api|dev|auth|inbox|profile\/edit|exam|simulations|revision|flashcards|daily|achievements|skills|leaderboard|membership\/manage|cpd|insights|revalidation|certificate|badge|media|unsubscribe|login|register|first-day\/results|affiliate|partner|welcome|r|redeem|group|assessment\/.+|verify\/.+|directory|404|500)(\/|$)/.test(new URL(page).pathname),
    serialize: (item) => {
      const url = item.url.replace(/(.)\/$/, "$1");
      const lastmod = lastmodFor(new URL(url).pathname);
      return { ...item, url, ...(lastmod ? { lastmod } : {}) };
    },
  })],
  adapter: cloudflare({ imageService: "passthrough" }),
  security: { checkOrigin: true },
  devToolbar: { enabled: false },
  vite: {
    resolve: { alias: { "~": "/src", "@content": "/content" } },
  },
});
