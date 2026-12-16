import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

export default defineConfig({
  site: "https://academyoflegalassistants.com",
  output: "server",
  session: false,
  trailingSlash: "ignore",
  adapter: cloudflare({ imageService: "passthrough" }),
  security: { checkOrigin: true },
  devToolbar: { enabled: false },
  vite: {
    resolve: { alias: { "~": "/src", "@content": "/content" } },
  },
});
