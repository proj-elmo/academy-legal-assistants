// Writes static badge and seal SVGs to public/brand from the same generator the server uses.
import { readFileSync, writeFileSync } from "node:fs";
const src = readFileSync("src/lib/server/certification.ts", "utf8");
const start = src.indexOf("export function badgeSvg");
let body = src.slice(start, src.indexOf("\n}\n", start) + 3).replace("export function", "function").replace(/: "certified" \| "active"/, "").replace(/, opts: \{[^}]*\} = \{\}/, ", opts = {}").replace(/\): string \{/, ") {");
// The badge embeds Gill Sans Nova subsets from the generated brand-fonts module.
const fonts = Object.fromEntries([...readFileSync("src/lib/server/brand-fonts.ts", "utf8").matchAll(/export const (\w+) = "([^"]+)"/g)].map((m) => [m[1], m[2]]));
const consts = ["BADGE_FONT_STYLE", "BADGE_FONT"].map((n) => { const m = src.match(new RegExp(`const ${n} = (\`[^\`]*\`);`)); return `const ${n} = ${m[1]};`; }).join("\n");
const badgeSvg = new Function(...Object.keys(fonts), consts + "\n" + body + "; return badgeSvg;")(...Object.values(fonts));
writeFileSync("public/brand/badge-certified.svg", badgeSvg("certified"));
writeFileSync("public/brand/badge-active.svg", badgeSvg("active"));
writeFileSync("public/brand/seal.svg", badgeSvg("certified"));
console.log("badges written");
