#!/usr/bin/env node
/**
 * ALA Insights agent CLI (Node 18+, no dependencies). Talks to the agent API (/api/insights/v1).
 *
 *   ALA_AGENT_TOKEN=ala_agt_… node scripts/insights-cli.mjs <command> [args] [--base http://localhost:4321]
 *   ALA_BASIC_AUTH=user:pass  for preview deployments behind HTTP basic auth
 *
 * Commands
 *   import [paths...]                 architecture.json + content/insights/articles/*.md (drafts only)
 *   crawl                             fetch static registry pages, record their links
 *   plan "<topic>" --query "<q>" [--intent i] [--cluster c]   overlap check (+ --propose to record a proposal)
 *   brief <id|slug>                   show a brief
 *   draft <file>                      create/update a draft from an article file
 *   links <articleId|slug>            links, recommendations and amendments for an article
 *   links --plan [--sources 3]        pre-publication link plan for the whole pipeline (read only)
 *   checks <articleId|slug>           run the pre-publication checks
 *   submit <articleId|slug>           submit for editorial review
 *   publish <articleId|slug> [--at iso]  publish/schedule (needs the publish scope and agentPublish=allowed)
 *   analytics [--days 30] [--attribution]
 *   audit                             run the link audit, recommendations and conflict scan inside the Worker
 *                                     (small sites / paid Workers plan; exceeds the free plan's CPU limit)
 *   analyse                           the same analysis run locally: snapshot → Node → upload results (free plan)
 *   sources                           HEAD-check external source URLs and record broken ones
 *   whoami
 * Add --json for raw JSON output.
 */
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, resolve, extname } from "node:path";

const argv = process.argv.slice(2);
const flags = {};
const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) {
    const k = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) { flags[k] = next; i++; } else flags[k] = true;
  } else pos.push(a);
}
const BASE = String(flags.base ?? process.env.ALA_BASE ?? "http://localhost:4321").replace(/\/$/, "");
const TOKEN = process.env.ALA_AGENT_TOKEN ?? "";
const BASIC = process.env.ALA_BASIC_AUTH ?? "";
const JSON_OUT = !!flags.json;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const ORIGINS = [BASE, "https://academyoflegalassistants.com", "https://www.academyoflegalassistants.com"];

const basicHeader = BASIC ? `Basic ${Buffer.from(BASIC).toString("base64")}` : null;

/** API headers. Behind a preview Basic-auth gate, Authorization carries Basic and the token travels in X-ALA-Agent-Token. */
function headers(extra = {}) {
  const h = { "user-agent": "ala-insights-cli/1.0", accept: "application/json", ...extra };
  if (basicHeader) { h.authorization = basicHeader; if (TOKEN) h["x-ala-agent-token"] = TOKEN; }
  else if (TOKEN) h.authorization = `Bearer ${TOKEN}`;
  return h;
}
const withBasic = (h) => (basicHeader ? { ...h, authorization: basicHeader } : h);

async function api(method, path, body) {
  if (!TOKEN) die("Set ALA_AGENT_TOKEN (create one in Admin → Insights → Agents).");
  const h = headers(body ? { "content-type": "application/json" } : {});
  let r;
  // Retry transient 5xx (e.g. a cold isolate on a free-plan preview) a couple of times with backoff.
  for (let attempt = 0; ; attempt++) {
    r = await fetch(`${BASE}/api/insights/v1${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    if (r.status < 500 || attempt >= 2) break;
    await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
  }
  let j;
  try { j = await r.json(); } catch { die(`${method} ${path}: HTTP ${r.status} (not JSON — is the base URL right, or is a basic-auth gate in the way?)`); }
  if (!j.ok) die(`${method} ${path}: ${j.error ?? r.status}`);
  return j;
}

function die(msg) { console.error(`error: ${msg}`); process.exit(1); }
function out(data, human) { if (JSON_OUT || !human) console.log(JSON.stringify(data, null, 2)); else human(data); }

// --- HTML link extraction (mirrors src/lib/engine/seo-graph.ts extractLinks) ---------------------
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
const stripTags = (s) => decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
function normaliseHref(href) {
  let h = decode(href.trim());
  if (!h || h.startsWith("#") || /^(mailto|tel|javascript|data):/i.test(h)) return null;
  for (const o of ORIGINS) if (h.toLowerCase().startsWith(o.toLowerCase())) { h = h.slice(o.length) || "/"; break; }
  if (/^https?:\/\//i.test(h) || h.startsWith("//") || !h.startsWith("/")) return null;
  const [p, q] = h.split("#")[0].split("?");
  if (/^\/(api|_astro|fonts|img|images|favicon|og|badges|insights-media)\b/.test(p) || /\.(png|jpe?g|svg|webp|gif|css|js|xml|txt|pdf|ico|woff2?)$/i.test(p)) return null;
  let path = p.length > 1 ? p.replace(/\/+$/, "") : p;
  const lower = path.toLowerCase();
  const keepQuery = /^\/(r\/|checkout)/.test(lower);
  const noncanonical = path !== p || lower !== path || (!!q && /^\/insights\/[a-z0-9-]+$/.test(lower));
  return { path: keepQuery && q ? `${lower}?${q}` : lower, noncanonical };
}
function extractLinks(html) {
  const mainStart = html.search(/<main[\s>]/i);
  const mainEnd = mainStart >= 0 ? html.indexOf("</main>", mainStart) : -1;
  const footerStart = html.search(/<footer[\s>]/i);
  const locate = (i) => {
    if (mainStart >= 0 && i >= mainStart && i < (mainEnd < 0 ? html.length : mainEnd)) return "body";
    if (footerStart >= 0 && i > footerStart && (mainEnd < 0 || i > mainEnd || footerStart < mainStart)) return "footer";
    return mainStart >= 0 && i < mainStart ? "nav" : "footer";
  };
  const links = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const hm = /\shref\s*=\s*("([^"]*)"|'([^']*)')/i.exec(" " + m[1]);
    if (!hm) continue;
    const n = normaliseHref(hm[2] ?? hm[3] ?? "");
    if (!n) continue;
    const label = /aria-label\s*=\s*"([^"]*)"/i.exec(m[1])?.[1];
    links.push({ href: n.path, text: (stripTags(m[2]) || (label ? decode(label) : "")).slice(0, 200), location: locate(m.index), noncanonical: n.noncanonical });
  }
  return links;
}

async function fetchPage(path, method = "GET") {
  const h = withBasic({ "user-agent": "ALA-link-audit/1.0 (internal crawler)" });
  return fetch(`${BASE}${path}`, { method, headers: h, redirect: "manual" });
}

// --- Commands ----------------------------------------------------------------------------------
const cmds = {
  async whoami() { const j = await api("GET", "/"); out(j.data, (d) => console.log(`${d.actor.name} (${d.actor.ref}) scopes: ${d.actor.scopes.join(", ")}`)); },

  async import() {
    const paths = pos.slice(1);
    const arch = join(ROOT, "content/insights/architecture.json");
    const files = [];
    const archFiles = [];
    const add = (p) => {
      if (!existsSync(p)) return console.warn(`skip (missing): ${p}`);
      if (statSync(p).isDirectory()) { for (const f of readdirSync(p).sort()) add(join(p, f)); return; }
      if (p.endsWith("architecture.json")) archFiles.push(p);
      else if (extname(p) === ".md") files.push(p);
    };
    if (paths.length) paths.forEach((p) => add(resolve(p)));
    else { add(arch); add(join(ROOT, "content/insights/articles")); }
    for (const a of archFiles) {
      const j = await api("POST", "/import", { kind: "architecture", data: JSON.parse(readFileSync(a, "utf8")) });
      out(j.data, (d) => {
        console.log(`architecture: clusters +${d.clusters.created}/~${d.clusters.updated}, pages +${d.pages.created}/~${d.pages.updated}, tags +${d.tags.created}, series +${d.series.created}, proposals +${d.proposals.created}, cornerstones ${d.cornerstones.resolved} resolved`);
        for (const e of d.errors) console.log(`  error: ${e}`);
        for (const w of d.warnings) console.log(`  warning: ${w}`);
        if (d.skippedLocked.length) console.log(`  kept (edited by a person): ${d.skippedLocked.length} field(s)`);
        if (d.cornerstones.pending.length) console.log(`  cornerstones pending (page not imported yet): ${d.cornerstones.pending.join("; ")}`);
      });
    }
    let created = 0, updated = 0, skipped = 0;
    // Cornerstone articles first, so supporting articles can resolve their "cornerstone" slug.
    const isCorner = (f) => /"isCornerstone"\s*:\s*true/.test(readFileSync(f, "utf8").slice(0, 4000));
    files.sort((a, b) => Number(isCorner(b)) - Number(isCorner(a)));
    for (const f of files) {
      try {
        const j = await api("POST", "/import", { kind: "article", file: readFileSync(f, "utf8") });
        const d = j.data;
        if (d.action === "created") created++; else if (d.action === "updated") updated++; else skipped++;
        if (!JSON_OUT) console.log(`${d.action.padEnd(8)} ${d.slug}${d.reason ? ` — ${d.reason}` : ""}${d.warnings?.length ? `\n         ${d.warnings.join("\n         ")}` : ""}`);
        else console.log(JSON.stringify(d));
      } catch (e) { console.error(`failed  ${f}: ${e.message}`); }
    }
    // Second architecture pass resolves cornerstones that point at articles imported just now.
    if (archFiles.length && files.length) await api("POST", "/import", { kind: "architecture", data: JSON.parse(readFileSync(archFiles[0], "utf8")) });
    if (files.length) console.log(`articles: ${created} created, ${updated} updated, ${skipped} skipped`);
  },

  async crawl() {
    const j = await api("GET", "/links/crawl");
    const pages = j.data;
    const captured = [];
    const observed = {};
    const destSeen = new Set();
    for (const p of pages) {
      const r = await fetchPage(p);
      if (r.status !== 200) { console.log(`${String(r.status).padEnd(4)} ${p}`); continue; }
      const links = extractLinks(await r.text());
      captured.push({ url: p, links });
      for (const l of links) destSeen.add(l.href.split("?")[0]);
      console.log(`200  ${p} (${links.length} links)`);
    }
    // Validate each distinct destination once (HEAD; 3xx recorded as redirects, 404 as missing).
    for (const d of destSeen) {
      if (/^\/(r|checkout|auth|api|admin|dashboard|learn|account|affiliate|partner)(\/|$)/.test(d)) continue;
      try {
        let r = await fetchPage(d, "HEAD");
        if (r.status === 405) r = await fetchPage(d);
        const loc = r.headers.get("location") ?? "";
        // Sign-in-gated pages redirect anonymous crawlers to /login: the destination exists.
        observed[d] = r.status >= 300 && r.status < 400 && /\/(login|register)(\?|$)/.test(loc.replace(/^https?:\/\/[^/]+/, "")) ? 200 : r.status;
      } catch { observed[d] = 0; }
    }
    const bad = Object.entries(observed).filter(([, s]) => s === 404 || (s >= 300 && s < 400));
    for (let i = 0; i < captured.length; i += 8) await api("POST", "/links/crawl", { pages: captured.slice(i, i + 8), observed });
    console.log(`recorded ${captured.length} page(s); ${destSeen.size} destinations checked; ${bad.length} redirect/missing${bad.length ? ": " + bad.map(([p, s]) => `${p} (${s})`).join(", ") : ""}`);
  },

  async plan() {
    const topic = pos[1];
    if (!topic && !flags.query) die('usage: plan "<topic>" --query "<query>" [--intent informational] [--cluster id] [--propose]');
    const body = { title: topic ?? flags.query, query: flags.query ?? topic, intent: flags.intent, cluster: flags.cluster };
    const j = await api("POST", flags.propose ? "/plan/proposals" : "/plan/overlap", body);
    out(j.data, (d) => {
      const overall = d.overall ?? d.recommendation;
      console.log(`recommendation: ${overall.recommendation} — ${overall.reason}`);
      for (const h of d.hits) console.log(`  ${h.level.padEnd(6)} ${h.overlap.toFixed(2)}  ${h.url}  (${h.recommendation}; query ${h.scores.query}, title ${h.scores.title}, text ${h.scores.body})${h.shared.length ? `  shared: ${h.shared.join(", ")}` : ""}`);
      if (d.note) console.log(d.note);
    });
  },

  async brief() { const id = pos[1] ?? die("usage: brief <id|slug>"); const j = await api("GET", `/plan/briefs?id=${encodeURIComponent(id)}`); out(j.data); },

  async draft() {
    const f = pos[1] ?? die("usage: draft <file>");
    const j = await api("POST", "/import", { kind: "article", file: readFileSync(resolve(f), "utf8") });
    out(j.data, (d) => console.log(`${d.action} ${d.slug}${d.reason ? ` — ${d.reason}` : ""}${d.warnings?.length ? "\n  " + d.warnings.join("\n  ") : ""}`));
  },

  async links() {
    if (flags.plan) {
      const j = await api("GET", `/links/plan${flags.sources ? `?sources=${encodeURIComponent(flags.sources)}` : ""}`);
      const m = j.meta;
      if (JSON_OUT) return console.log(JSON.stringify({ summary: m, articles: j.data }, null, 2));
      console.log(`${m.articles} articles; projected orphans (no contextual inbound) ${m.projectedOrphans.length}; under ${m.inboundTarget.min} contextual inbound ${m.underlinked.length}`);
      console.log(`brief inbound suggestions: ${m.brief.suggestions} (${m.brief.alreadyLinked} already linked, ${m.brief.open} open, ${m.brief.unresolved} source not in registry)`);
      for (const a of j.data) {
        console.log(`${a.contextualInbound.toString().padStart(2)} in / ${a.outbound.toString().padStart(2)} out  ${a.slug}${a.isCornerstone ? " [cornerstone]" : ""}`);
        for (const b of a.brief.filter((x) => x.state !== "already linked")) console.log(`      brief ← ${b.url}  “${b.anchor ?? ""}”  ${b.state}`);
        for (const e of a.engine) console.log(`      engine ← ${e.source}  “${e.anchor ?? ""}”  ${e.score}`);
      }
      return;
    }
    const id = pos[1] ?? die("usage: links <articleId|slug> | links --plan");
    const j = await api("GET", `/articles/${encodeURIComponent(id)}/links`);
    out(j.data, (d) => {
      console.log(`${d.slug}: ${d.counts.outbound} outbound, ${d.counts.inbound} inbound (${d.counts.contextualInbound} contextual)`);
      for (const r of d.recommendations.outbound) console.log(`  → ${r.dest_url}  “${r.anchor ?? ""}”  ${r.score}  ${r.location_hint ?? ""}`);
      for (const r of d.recommendations.inbound) console.log(`  ← ${r.source_url}  “${r.anchor ?? ""}”  ${r.score}`);
      for (const a of d.amendments) console.log(`  amendment ${a.id} [${a.status}] ${a.replace_text.slice(0, 100)}`);
    });
  },

  async checks() {
    const id = pos[1] ?? die("usage: checks <articleId|slug>");
    const j = await api("POST", `/articles/${encodeURIComponent(id)}/checks`);
    out(j.data, (d) => { console.log(`${d.slug} (${d.status}) — ${d.blocking ? "BLOCKED" : "ready"}`); for (const r of d.results) console.log(`  ${r.status.padEnd(8)} ${r.label}: ${r.detail}`); });
  },

  async submit() { const id = pos[1] ?? die("usage: submit <articleId|slug>"); const j = await api("POST", `/articles/${encodeURIComponent(id)}/submit`, {}); out(j.data, (d) => console.log(`status ${d.status}${d.blocking ? ` (checks failing: ${d.failing.join(", ")})` : ""}`)); },

  async publish() {
    const id = pos[1] ?? die("usage: publish <articleId|slug> [--at iso]");
    const j = await api("POST", `/articles/${encodeURIComponent(id)}/publish`, flags.at ? { at: flags.at } : {});
    out(j.data, (d) => console.log(`${d.slug}: ${d.status}${d.at ? ` at ${new Date(d.at).toISOString()}` : ""}`));
  },

  async analytics() {
    const days = Number(flags.days ?? 30);
    const j = await api("GET", `/analytics?days=${days}${flags.attribution ? "&attribution=1" : ""}`);
    out(j.data, (d) => {
      console.log(`${d.range.from} → ${d.range.to}`);
      for (const a of d.articles.slice(0, 25)) console.log(`  ${String(a.views).padStart(6)} views  ${String(a.organic).padStart(5)} organic  ${String(a.avgEngaged).padStart(4)}s  ${a.slug}`);
      if (d.attribution) console.log(`attribution (last touch): ${JSON.stringify(d.attribution.totals.last)} revenue ${d.attribution.totals.lastRevenue}p`);
      console.log(d.limits);
    });
  },

  async audit() {
    const j = await api("POST", "/seo/audit", {});
    out(j.data, (d) => {
      console.log(`audit: ${d.audit.current} findings (${d.audit.opened} new, ${d.audit.resolved} resolved) in ${d.audit.ms}ms`);
      for (const n of d.audit.notes) console.log(`  note: ${n}`);
      if (d.recommendations) console.log(`recommendations: ${d.recommendations.created} new, ${d.recommendations.updated} refreshed, ${d.recommendations.stale} stale`);
      if (d.conflicts) console.log(`conflicts: ${d.conflicts.created} new, ${d.conflicts.reopened} reopened (${d.conflicts.scanned} pages)`);
    });
  },

  /** Offline analysis: download a snapshot, run the server's own analysis under Node, upload the result tables. */
  async analyse() {
    const { mkdtempSync, writeFileSync: wf } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { spawnSync } = await import("node:child_process");
    const dir = mkdtempSync(join(tmpdir(), "ala-analyse-"));
    const tables = (await api("GET", "/seo/snapshot?table=")).data;
    const snap = { base: BASE, tables: {} };
    for (const t of tables) {
      const rows = [];
      for (let offset = 0; ; ) {
        const j = await api("GET", `/seo/snapshot?table=${t}&offset=${offset}&limit=500`);
        rows.push(...j.data); offset += j.data.length;
        if (!j.meta.more || !j.data.length) break;
      }
      snap.tables[t] = rows;
    }
    console.log(`snapshot: ${Object.entries(snap.tables).map(([t, r]) => `${t} ${r.length}`).join(", ")}`);
    wf(join(dir, "snapshot.json"), JSON.stringify(snap));
    let esbuild;
    try { esbuild = await import("esbuild"); } catch { die("esbuild is needed for analyse (run npm install in the repository)."); }
    const shim = join(ROOT, "scripts/offline/cf-workers-shim.mjs");
    await esbuild.build({
      entryPoints: [join(ROOT, "scripts/offline/analyse.ts")], bundle: true, platform: "node", format: "esm", target: "node22",
      outfile: join(dir, "analyse.mjs"), logLevel: "error", alias: { "~": join(ROOT, "src"), "@content": join(ROOT, "content") },
      loader: { ".sql": "text" }, external: ["node:*"],
      plugins: [{ name: "ala-offline", setup(b) {
        b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: shim }));
        b.onResolve({ filter: /\.sql\?raw$/ }, (a) => ({ path: resolve(a.resolveDir, a.path.replace(/\?raw$/, "")) }));
      } }],
      banner: { js: "globalThis.__ALA_ENV = globalThis.__ALA_ENV || {};" },
    });
    const res = spawnSync(process.execPath, ["--no-warnings", join(dir, "analyse.mjs"), join(dir, "snapshot.json"), join(dir, "results.json")], { stdio: ["ignore", "inherit", "inherit"] });
    if (res.status !== 0) die("offline analysis failed");
    const { results, summary } = JSON.parse(readFileSync(join(dir, "results.json"), "utf8"));
    const names = Object.keys(results);
    for (const t of names) {
      const rows = results[t];
      for (let i = 0; i < rows.length; i += 50) await api("POST", "/seo/results", { table: t, rows: rows.slice(i, i + 50) });
      console.log(`uploaded ${t}: ${rows.length} rows`);
    }
    if (summary.conflicts.scanned === summary.conflicts.of) {
      const pr = await api("POST", "/seo/results", { prune: "seo_conflicts", keepIds: results.seo_conflicts.map((r) => r.id) });
      console.log(`removed ${pr.data.removed} conflict(s) no longer detected`);
    }
    await api("POST", "/seo/results", { table: names[0], rows: [], final: true, summary: { audit: { opened: summary.audit.opened, resolved: summary.audit.resolved, current: summary.audit.current }, recommendations: summary.recommendations, conflicts: summary.conflicts, ms: summary.ms } });
    console.log(`done in ${summary.ms}ms of local analysis`);
  },

  async sources() {
    const j = await api("GET", "/seo/sources");
    const results = [];
    const cache = new Map();
    for (const s of j.data) {
      let status = cache.get(s.url);
      if (status === undefined) {
        try {
          const ctl = new AbortController();
          const t = setTimeout(() => ctl.abort(), 12000);
          let r = await fetch(s.url, { method: "HEAD", redirect: "follow", signal: ctl.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; ALA-source-check/1.0)" } });
          if ([403, 405, 501].includes(r.status)) r = await fetch(s.url, { method: "GET", redirect: "follow", signal: ctl.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; ALA-source-check/1.0)" } });
          clearTimeout(t);
          status = r.status;
        } catch (e) { status = e.name === "AbortError" ? "timeout" : "unreachable"; }
        cache.set(s.url, status);
      }
      const ok = typeof status === "number" && status < 400;
      results.push({ articleId: s.articleId, url: s.url, status, ok });
      if (!ok || !JSON_OUT) console.log(`${String(status).padEnd(11)} ${s.slug}  ${s.url}`);
    }
    const r = await api("POST", "/seo/sources", { results });
    console.log(`checked ${results.length} source link(s); ${results.filter((x) => !x.ok).length} broken (${r.data.opened} findings opened, ${r.data.resolved} resolved)`);
  },
};

const cmd = pos[0];
if (!cmd || !cmds[cmd]) {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(2, 26).map((l) => l.replace(/^ \*\/?\s?/, "")).join("\n"));
  process.exit(cmd ? 1 : 0);
}
cmds[cmd]().catch((e) => die(e.message ?? String(e)));
