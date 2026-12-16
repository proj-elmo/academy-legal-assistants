import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://academyoflegalassistants.com",
  output: "server",
  session: false,
  trailingSlash: "ignore",
  integrations: [sitemap({ customPages: ["", "/qualification", "/curriculum", "/learning-experience", "/assessment", "/membership", "/pricing", "/directory", "/verify", "/about", "/faq", "/contact", "/code-of-conduct", "/terms", "/privacy", "/cookies", "/refunds", "/register"].map((p) => "https://academyoflegalassistants.com" + p), filter: (page) => !/\/(dashboard|learn|admin|account|checkout|api|dev|auth|inbox|profile\/edit|exam|simulations|revision|flashcards|daily|achievements|skills|leaderboard|membership\/manage|revalidation|certificate|badge|media|unsubscribe|login|assessment\/)/.test(new URL(page).pathname) })],
  adapter: cloudflare({ imageService: "passthrough" }),
  security: { checkOrigin: true },
  devToolbar: { enabled: false },
  vite: {
    resolve: { alias: { "~": "/src", "@content": "/content" } },
  },
});
