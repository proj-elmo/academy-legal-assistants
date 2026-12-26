import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://academyoflegalassistants.com",
  output: "server",
  session: false,
  trailingSlash: "ignore",
  integrations: [sitemap({ filter: (page) => !/^\/(dashboard|learn|admin|account|checkout|api|dev|auth|inbox|profile\/edit|exam|simulations|revision|flashcards|daily|achievements|skills|leaderboard|membership\/manage|cpd|insights\/briefing|revalidation|certificate|badge|media|unsubscribe|login|first-day\/results|affiliate|partner|r|redeem|group|assessment\/.+|404|500)(\/|$)/.test(new URL(page).pathname), serialize: (item) => ({ ...item, url: item.url.replace(/(.)\/$/, "$1") }) })],
  adapter: cloudflare({ imageService: "passthrough" }),
  security: { checkOrigin: true },
  devToolbar: { enabled: false },
  vite: {
    resolve: { alias: { "~": "/src", "@content": "/content" } },
  },
});
