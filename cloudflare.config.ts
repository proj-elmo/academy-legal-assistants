import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig((ctx) => ({
  worker: {
    name: "academy-legal-assistants",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/worker.ts",
    triggers: [triggers.scheduled({ schedule: "17 3 * * *" })],
    env: {
      DB: bindings.d1({ name: "ala-db" }),
      FILES: bindings.r2({ name: "ala-files" }),
    },
  },
}));
