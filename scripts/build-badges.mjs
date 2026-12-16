// Writes static badge and seal SVGs to public/brand from the same generator the server uses.
import { writeFileSync } from "node:fs";
const src = (await import("node:fs")).readFileSync("src/lib/server/certification.ts", "utf8");
const start = src.indexOf("export function badgeSvg");
let body = src.slice(start, src.indexOf("\n}\n", start) + 3).replace("export function", "function").replace(/: "certified" \| "active"/, "").replace(/, opts: \{[^}]*\} = \{\}/, ", opts = {}").replace(/\): string \{/, ") {");
const badgeSvg = new Function(body + "; return badgeSvg;")();
writeFileSync("public/brand/badge-certified.svg", badgeSvg("certified"));
writeFileSync("public/brand/badge-active.svg", badgeSvg("active"));
writeFileSync("public/brand/seal.svg", badgeSvg("certified"));
console.log("badges written");
