/// <reference types="astro/client" />
declare module "*.sql?raw" {
  const s: string;
  export default s;
}
declare namespace App {
  interface Locals {
    user: import("./lib/server/auth").SessionUser | null;
    visitor: string;
    consent: "analytics" | "essential" | null;
  }
}
