/**
 * Internal link audit, maintenance queues and potential-conflict scan. Produces `seo_findings`
 * with deterministic ids (`<kind>:<page>[:<detail>]`) and `seo_conflicts`. Findings that are no
 * longer present are resolved automatically (history kept); dismissed findings stay dismissed.
 * Recommendations only: nothing here edits pages, redirects, merges or unpublishes anything.
 */
import { all, batch, first, run } from "./db";
import { audit } from "./security";
import { getSettings } from "./settings";
import { LIVE_STATUSES, parse, type SeoPageRow } from "./insights";
import { overlapReport } from "./seo-overlap";
import { destResolver, type resolveDest } from "./seo-links";
import { auditActor, bfsDepth, findingId } from "../engine/seo-graph";

export const AUDIT_THRESHOLDS = {
  /** Distinct pages linking contextually (in the body) to a cornerstone. */
  cornerstoneInbound: 3,
  /** Distinct pages linking contextually to a commercial page. */
  commercialInbound: 2,
  /** Same destination linked more than this many times from one page body. */
  duplicateLinks: 2,
  /** The same anchor text used by more than this many source pages for one destination. */
  repetitiveAnchor: 3,
};

/** Every kind this audit computes (other kinds, e.g. broken-reference, come from the CLI). */
export const AUDIT_KINDS = [
  "broken-link", "redirect-chain", "link-to-unpublished", "link-to-archived", "noncanonical-link", "orphan", "no-contextual-inbound", "deep-page",
  "underlinked-cornerstone", "underlinked-commercial", "isolated-cluster", "duplicate-links", "repetitive-anchor", "missing-metadata", "incomplete-intent",
  "missing-cornerstone", "review-due",
] as const;

export const FINDING_LABELS: Record<string, string> = {
  "broken-link": "Broken internal link", "redirect-chain": "Link via a redirect", "link-to-unpublished": "Link to unpublished content", "link-to-archived": "Link to archived content",
  "noncanonical-link": "Link to a non-canonical URL", orphan: "Orphan page (no inbound links)", "no-contextual-inbound": "No contextual inbound links", "deep-page": "Deep click path",
  "underlinked-cornerstone": "Underlinked cornerstone", "underlinked-commercial": "Underlinked commercial page", "isolated-cluster": "Isolated topic cluster",
  "duplicate-links": "Repeated links to one destination", "repetitive-anchor": "Repetitive anchor text", "missing-metadata": "Missing or weak metadata",
  "incomplete-intent": "Incomplete intent ownership record", "missing-cornerstone": "Cluster without a cornerstone", "review-due": "Review overdue",
  "broken-reference": "External source unreachable",
};

export interface Finding { id: string; kind: string; page: string | null; severity: "info" | "warning" | "error"; detail: Record<string, unknown> }

const f = (kind: string, page: string | null, severity: Finding["severity"], detail: Record<string, unknown>, extra?: string): Finding =>
  ({ id: findingId(kind, page, extra), kind, page, severity, detail });

/** Compute (without storing) the current findings. */
export async function computeFindings(now = Date.now()): Promise<{ findings: Finding[]; notes: string[] }> {
  const s = await getSettings();
  const notes: string[] = [];
  const pages = await all<SeoPageRow>("SELECT * FROM seo_pages");
  const byId = new Map(pages.map((p) => [p.id, p]));
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  const links = await all<{ id: number; source_page_id: string; source_url: string; dest_url: string; dest_page_id: string | null; anchor: string | null; location: string; dest_status: string | null; validated_at: number | null }>(
    "SELECT id, source_page_id, source_url, dest_url, dest_page_id, anchor, location, dest_status, validated_at FROM seo_links");
  const arts = await all<{ id: string; slug: string; title: string; status: string; body_md: string; seo_title: string | null; seo_description: string | null; dek: string | null; category_id: string | null; next_review_at: number | null }>(
    "SELECT id, slug, title, status, body_md, seo_title, seo_description, dek, category_id, next_review_at FROM ins_articles WHERE status != 'archived'");
  const out: Finding[] = [];
  const live = (p: SeoPageRow | undefined) => !!p && p.status === "live";

  // Destination problems (resolved once per distinct url).
  const destCache = new Map<string, Awaited<ReturnType<typeof resolveDest>>>();
  const resolver = await destResolver();
  for (const l of links) {
    const src = byId.get(l.source_page_id);
    if (!live(src)) continue;
    let d = destCache.get(l.dest_url);
    if (!d) { d = resolver.resolve(l.dest_url); destCache.set(l.dest_url, d); }
    // A destination the crawler fetched successfully is a real route even if the registry does not know it.
    const status = l.dest_status === "missing" || l.dest_status === "redirect" || l.dest_status === "noncanonical" ? l.dest_status
      : d.status === "missing" && l.dest_status === "ok" && l.validated_at ? "ok" : d.status;
    const detail = { source: l.source_url, dest: l.dest_url, anchor: l.anchor, location: l.location };
    if (status === "missing") out.push(f("broken-link", l.source_page_id, "error", detail, l.dest_url));
    else if (status === "redirect") out.push(f("redirect-chain", l.source_page_id, "warning", { ...detail, redirectsTo: d.redirectTo ?? null }, l.dest_url));
    else if (status === "unpublished") out.push(f("link-to-unpublished", l.source_page_id, "error", detail, l.dest_url));
    else if (status === "archived") out.push(f("link-to-archived", l.source_page_id, "warning", detail, l.dest_url));
    else if (status === "noncanonical") out.push(f("noncanonical-link", l.source_page_id, "info", detail, l.dest_url));
  }
  // Non-canonical hrefs written in article bodies (trailing slash, upper case, query on a content path).
  const internalHref = /\]\((\/[^)\s]*)\)/g;
  for (const a of arts) {
    if (!LIVE_STATUSES.includes(a.status as never)) continue;
    for (const m of a.body_md.matchAll(internalHref)) {
      const h = m[1].split("#")[0];
      const [p, q] = h.split("?");
      if ((p.length > 1 && p.endsWith("/")) || p !== p.toLowerCase() || (q && !/^\/(r\/|checkout)/.test(p)))
        out.push(f("noncanonical-link", `article:${a.id}`, "info", { source: `/insights/${a.slug}`, dest: m[1] }, p.toLowerCase().replace(/\/+$/, "") || "/"));
    }
  }

  // Inbound counts.
  const inbound = new Map<string, Set<string>>();
  const ctxInbound = new Map<string, Set<string>>();
  for (const l of links) {
    if (!l.dest_page_id || l.dest_page_id === l.source_page_id || !live(byId.get(l.source_page_id))) continue;
    (inbound.get(l.dest_page_id) ?? inbound.set(l.dest_page_id, new Set()).get(l.dest_page_id)!).add(l.source_page_id);
    if (l.location === "body") (ctxInbound.get(l.dest_page_id) ?? ctxInbound.set(l.dest_page_id, new Set()).get(l.dest_page_id)!).add(l.source_page_id);
  }
  const staticCrawled = links.some((l) => byId.get(l.source_page_id)?.source === "static");
  if (!staticCrawled) notes.push("No static pages have been crawled yet: run `node scripts/insights-cli.mjs crawl` (or Crawl now) for site-wide orphan and depth results.");
  for (const p of pages) {
    if (!live(p) || !p.indexable) continue;
    const inb = inbound.get(p.id)?.size ?? 0;
    const ctx = ctxInbound.get(p.id)?.size ?? 0;
    if (p.url !== "/" && inb === 0 && (staticCrawled || p.source === "article")) out.push(f("orphan", p.id, "warning", { url: p.url, title: p.title }));
    else if (p.source === "article" && ctx === 0) out.push(f("no-contextual-inbound", p.id, "warning", { url: p.url, title: p.title, inbound: inb }));
    if (p.is_cornerstone && ctx < AUDIT_THRESHOLDS.cornerstoneInbound) out.push(f("underlinked-cornerstone", p.id, "warning", { url: p.url, contextualInbound: ctx, threshold: AUDIT_THRESHOLDS.cornerstoneInbound }));
    if (p.page_type === "commercial" && ctx < AUDIT_THRESHOLDS.commercialInbound && (staticCrawled || ctx > 0 || pages.some((x) => x.source === "article" && x.status === "live")))
      out.push(f("underlinked-commercial", p.id, "info", { url: p.url, contextualInbound: ctx, threshold: AUDIT_THRESHOLDS.commercialInbound }));
    // Registry completeness.
    const missing = [!p.primary_intent && "primary intent", !p.primary_query && "primary query", !p.cluster_id && p.page_type !== "legal" && p.page_type !== "utility" && "cluster"].filter(Boolean);
    if (missing.length && p.page_type !== "legal" && p.page_type !== "utility") out.push(f("incomplete-intent", p.id, "info", { url: p.url, missing }));
  }

  // Click depth from / and /insights (all link locations count: a visitor can click navigation).
  const rootOut = links.filter((l) => l.source_url === "/" || l.source_url === "/insights").length;
  if (rootOut > 0) {
    const depth = bfsDepth(links.map((l) => [l.source_url, l.dest_url.split("?")[0]]), ["/", "/insights"]);
    for (const p of pages) {
      if (!live(p) || !p.indexable || p.url === "/" || p.url === "/insights") continue;
      const d = depth.get(p.url);
      if (d === undefined) { if (staticCrawled) out.push(f("deep-page", p.id, "warning", { url: p.url, depth: null, max: s.insights.maxClickDepth, note: "not reachable from / or /insights through recorded links" })); }
      else if (d > s.insights.maxClickDepth) out.push(f("deep-page", p.id, "info", { url: p.url, depth: d, max: s.insights.maxClickDepth }));
    }
  } else notes.push("Click depth needs links recorded for / and /insights (crawl the static pages).");

  // Clusters.
  const clusters = await all<{ id: string; name: string; cornerstone_page_id: string | null }>("SELECT id, name, cornerstone_page_id FROM seo_clusters");
  for (const c of clusters) {
    const members = pages.filter((p) => p.cluster_id === c.id && p.status === "live");
    if (!c.cornerstone_page_id && !members.some((p) => p.is_cornerstone)) out.push(f("missing-cornerstone", `cluster:${c.id}`, "warning", { cluster: c.name }));
    if (members.length < 2) continue;
    const ids = new Set(members.map((m) => m.id));
    const crossing = links.some((l) => l.location === "body" && l.dest_page_id && ((ids.has(l.source_page_id) && !ids.has(l.dest_page_id) && byId.get(l.dest_page_id)?.cluster_id) || (!ids.has(l.source_page_id) && ids.has(l.dest_page_id) && byId.get(l.source_page_id)?.cluster_id)));
    if (!crossing) out.push(f("isolated-cluster", `cluster:${c.id}`, "info", { cluster: c.name, livePages: members.length }));
  }

  // Duplicate links and repetitive anchors.
  const dupCount = new Map<string, number>();
  const anchorSources = new Map<string, Set<string>>();
  for (const l of links) {
    if (!live(byId.get(l.source_page_id))) continue;
    if (l.location === "body") dupCount.set(`${l.source_page_id}\u0000${l.dest_url}`, (dupCount.get(`${l.source_page_id}\u0000${l.dest_url}`) ?? 0) + 1);
    if (l.anchor && (l.location === "body") && l.anchor.trim().length > 2) {
      const k = `${l.dest_url}\u0000${l.anchor.toLowerCase().trim()}`;
      (anchorSources.get(k) ?? anchorSources.set(k, new Set()).get(k)!).add(l.source_page_id);
    }
  }
  for (const [k, n] of dupCount) if (n > AUDIT_THRESHOLDS.duplicateLinks) { const [src, dest] = k.split("\u0000"); out.push(f("duplicate-links", src, "info", { source: byId.get(src)?.url, dest, count: n }, dest)); }
  for (const [k, set] of anchorSources) if (set.size > AUDIT_THRESHOLDS.repetitiveAnchor) {
    const [dest, anchor] = k.split("\u0000");
    out.push(f("repetitive-anchor", byUrl.get(dest)?.id ?? dest, "info", { dest, anchor, sources: set.size, threshold: AUDIT_THRESHOLDS.repetitiveAnchor }, anchor.slice(0, 60)));
  }

  // Article metadata and review dates.
  for (const a of arts) {
    if (!LIVE_STATUSES.includes(a.status as never)) continue;
    const pid = `article:${a.id}`;
    const tl = (a.seo_title ?? a.title).length;
    const dl = (a.seo_description ?? "").length;
    const problems = [tl < 20 || tl > 70 ? `title ${tl} chars` : null, dl < 70 || dl > 170 ? `description ${dl} chars` : null, !a.dek ? "no standfirst" : null, !a.category_id ? "no category" : null].filter(Boolean);
    if (problems.length) out.push(f("missing-metadata", pid, "warning", { url: `/insights/${a.slug}`, problems }));
    if (a.next_review_at && a.next_review_at < now) out.push(f("review-due", pid, a.next_review_at < now - 30 * 86_400_000 ? "warning" : "info", { url: `/insights/${a.slug}`, title: a.title, dueAt: a.next_review_at }));
  }
  // Dedupe by id (the same broken destination linked twice from one page).
  const uniq = new Map<string, Finding>();
  for (const x of out) if (!uniq.has(x.id)) uniq.set(x.id, x);
  return { findings: [...uniq.values()], notes };
}

/**
 * Store findings for the given kinds: upsert current ones (re-opening resolved ones, keeping
 * dismissed ones dismissed) and resolve open findings of those kinds that are no longer present.
 */
export async function syncFindings(findings: Finding[], kinds: readonly string[], scopePages?: Set<string>) {
  const t = Date.now();
  const existing = await all<{ id: string; status: string; kind: string; page_id: string | null }>(
    `SELECT id, status, kind, page_id FROM seo_findings WHERE kind IN (${kinds.map(() => "?").join(",")})`, ...kinds);
  const ex = new Map(existing.map((e) => [e.id, e]));
  const current = new Set(findings.map((x) => x.id));
  const stmts: [string, ...unknown[]][] = [];
  let opened = 0, resolved = 0;
  for (const x of findings) {
    const e = ex.get(x.id);
    if (!e) {
      stmts.push(["INSERT INTO seo_findings (id, kind, page_id, severity, detail_json, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?)", x.id, x.kind, x.page, x.severity, JSON.stringify(x.detail), t, t]);
      opened++;
    } else {
      stmts.push([`UPDATE seo_findings SET severity = ?, detail_json = ?, last_seen_at = ?, status = CASE WHEN status = 'resolved' THEN 'open' ELSE status END WHERE id = ?`, x.severity, JSON.stringify(x.detail), t, x.id]);
      if (e.status === "resolved") opened++;
    }
  }
  for (const e of existing) {
    if (e.status !== "open" || current.has(e.id)) continue;
    if (scopePages && e.page_id && !scopePages.has(e.page_id)) continue;
    stmts.push(["UPDATE seo_findings SET status = 'resolved', last_seen_at = ? WHERE id = ?", t, e.id]);
    resolved++;
  }
  for (let i = 0; i < stmts.length; i += 50) await batch(stmts.slice(i, i + 50));
  return { opened, resolved, current: findings.length };
}

export async function runAudit() {
  const t0 = Date.now();
  const { findings, notes } = await computeFindings();
  const r = await syncFindings(findings, AUDIT_KINDS);
  return { ...r, notes, ms: Date.now() - t0 };
}

export async function setFindingStatus(id: string, status: "open" | "dismissed", actor: string) {
  const row = await first<{ id: string }>("SELECT id FROM seo_findings WHERE id = ?", id);
  if (!row) throw new Error("Finding not found");
  await run("UPDATE seo_findings SET status = ? WHERE id = ?", status, id);
  await audit(auditActor(actor), `seo.finding_${status}`, id, { by: actor });
}

// ---------------------------------------------------------------------------------------------
// External sources (checked by the CLI; never from the Worker)
// ---------------------------------------------------------------------------------------------

/** All external source URLs of live articles (listed sources plus external body links). */
export async function externalSources() {
  const arts = await all<{ id: string; slug: string; body_md: string; sources_json: string | null }>("SELECT id, slug, body_md, sources_json FROM ins_articles WHERE status IN ('published','update-required')");
  const out: { articleId: string; slug: string; url: string; title: string | null }[] = [];
  for (const a of arts) {
    const seen = new Set<string>();
    for (const src of parse<{ url?: string; title?: string }[]>(a.sources_json, [])) if (src.url && /^https?:\/\//.test(src.url) && !seen.has(src.url)) { seen.add(src.url); out.push({ articleId: a.id, slug: a.slug, url: src.url, title: src.title ?? null }); }
    for (const m of a.body_md.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)) if (!seen.has(m[1]) && !/academyoflegalassistants\.com/.test(m[1])) { seen.add(m[1]); out.push({ articleId: a.id, slug: a.slug, url: m[1], title: null }); }
  }
  return out;
}

/** Record CLI source-check results as broken-reference findings (resolves those that now pass). */
export async function recordSourceChecks(results: { articleId: string; url: string; status: number | string; ok: boolean }[]) {
  const findings: Finding[] = results.filter((r) => !r.ok).map((r) => f("broken-reference", `article:${r.articleId}`, "warning", { url: r.url, status: r.status }, r.url.slice(0, 200)));
  const scope = new Set(results.map((r) => `article:${r.articleId}`));
  // Resolve only findings for URLs that were actually checked this time.
  const checked = new Set(results.map((r) => findingId("broken-reference", `article:${r.articleId}`, r.url.slice(0, 200))));
  const existing = await all<{ id: string }>("SELECT id FROM seo_findings WHERE kind = 'broken-reference' AND status = 'open'");
  const keep = existing.filter((e) => !checked.has(e.id)).map((e) => e.id);
  const passthrough = await all<Finding & { detail_json: string; page_id: string; severity: "warning" }>(
    `SELECT id, kind, page_id, severity, detail_json FROM seo_findings WHERE id IN (${keep.map(() => "?").join(",") || "''"})`, ...keep);
  return syncFindings([...findings, ...passthrough.map((p) => ({ id: p.id, kind: "broken-reference", page: p.page_id, severity: p.severity, detail: parse(p.detail_json, {}) }))], ["broken-reference"], scope);
}

// ---------------------------------------------------------------------------------------------
// Potential conflicts (cannibalisation prevention)
// ---------------------------------------------------------------------------------------------

/** Reopen a decided conflict only when its score rises by at least this much. */
export const CONFLICT_REOPEN_DELTA = 0.15;

export function conflictKind(h: { scores: { query: number; title: number; body: number }; commercial: boolean; intentClash: boolean }) {
  if (h.commercial) return "commercial-competition";
  if (h.scores.query >= 0.75) return "same-query";
  if (h.scores.body >= 0.5) return "content-similarity";
  if (h.scores.title >= 0.6) return "title-similarity";
  return "intent-overlap";
}

/**
 * Run the overlap report for every live, draft and planned page and store potential conflicts
 * (medium and high overlap). Decided conflicts are not reopened unless the score rises notably.
 */
export async function runConflictScan(opts: { budgetMs?: number; limit?: number } = {}) {
  const t0 = Date.now();
  const pages = await all<SeoPageRow>("SELECT * FROM seo_pages WHERE status IN ('live','draft','planned') AND (primary_query IS NOT NULL OR source = 'article') ORDER BY updated_at DESC LIMIT ?", opts.limit ?? 300);
  const bodies = new Map((await all<{ id: string; body_md: string }>("SELECT id, body_md FROM ins_articles WHERE status != 'archived'")).map((a) => [a.id, a.body_md]));
  const seen = new Set<string>();
  let created = 0, updated = 0, reopened = 0, scanned = 0;
  const t = Date.now();
  for (const p of pages) {
    if (Date.now() - t0 > (opts.budgetMs ?? 15_000)) break;
    scanned++;
    const hits = await overlapReport({
      pageId: p.id, title: p.title, primaryQuery: p.primary_query, relatedQueries: parse(p.related_queries_json, []), intent: p.primary_intent, clusterId: p.cluster_id,
      body: p.article_id ? bodies.get(p.article_id) ?? null : null,
    }, 6);
    if (["utility", "legal"].includes(p.page_type)) continue;
    for (const h of hits) {
      if (h.level === "low") continue;
      // Utility/legal pages do not compete for search intent; medium overlap needs a concrete signal.
      if (["utility", "legal"].includes(h.pageType)) continue;
      if (h.level === "medium" && !(h.scores.query >= 0.45 || h.scores.body >= 0.45 || h.scores.title >= 0.5 || h.commercial || h.intentClash)) continue;
      const [a, b] = [p.id, h.pageId].sort();
      const kind = conflictKind(h);
      const key = `${a}|${b}|${kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const evidence = { shared: h.shared, scores: h.scores, sameCluster: h.sameCluster, intentClash: h.intentClash, commercial: h.commercial, level: h.level, a: { url: p.url, query: p.primary_query, intent: p.primary_intent }, b: { url: h.url, query: h.primaryQuery, intent: h.intent } };
      const id = `cf:${a}|${b}|${kind}`.slice(0, 300);
      const ex = await first<{ id: string; status: string; score: number | null }>("SELECT id, status, score FROM seo_conflicts WHERE page_a = ? AND page_b = ? AND kind = ?", a, b, kind);
      if (!ex) {
        await run("INSERT INTO seo_conflicts (id, page_a, page_b, kind, score, evidence_json, recommendation, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)",
          id, a, b, kind, h.overlap, JSON.stringify(evidence), `${h.recommendation}: ${h.reason}`, t, t);
        created++;
      } else if (ex.status === "open") {
        await run("UPDATE seo_conflicts SET score = ?, evidence_json = ?, recommendation = ?, updated_at = ? WHERE id = ?", h.overlap, JSON.stringify(evidence), `${h.recommendation}: ${h.reason}`, t, ex.id);
        updated++;
      } else if (h.overlap >= (ex.score ?? 0) + CONFLICT_REOPEN_DELTA) {
        await run("UPDATE seo_conflicts SET score = ?, evidence_json = ?, recommendation = ?, status = 'open', note = COALESCE(note, '') || ?, updated_at = ? WHERE id = ?",
          h.overlap, JSON.stringify(evidence), `${h.recommendation}: ${h.reason}`, ` [reopened: score rose from ${ex.score} to ${h.overlap}]`, t, ex.id);
        reopened++;
      }
    }
  }
  // After a complete scan, undecided conflicts that are no longer detected are removed (decided ones keep their history).
  let cleared = 0;
  if (scanned === pages.length && pages.length < (opts.limit ?? 300)) {
    const open = await all<{ id: string; page_a: string; page_b: string; kind: string }>("SELECT id, page_a, page_b, kind FROM seo_conflicts WHERE status = 'open'");
    for (const o of open) if (!seen.has(`${o.page_a}|${o.page_b}|${o.kind}`)) { await run("DELETE FROM seo_conflicts WHERE id = ? AND status = 'open'", o.id); cleared++; }
  }
  return { scanned, of: pages.length, created, updated, reopened, cleared, ms: Date.now() - t0 };
}

export async function decideConflict(id: string, status: "accepted-difference" | "actioned" | "dismissed" | "open", note: string, actor: string) {
  const c = await first<{ id: string; status: string; page_a: string; page_b: string; kind: string }>("SELECT id, status, page_a, page_b, kind FROM seo_conflicts WHERE id = ?", id);
  if (!c) throw new Error("Conflict not found");
  await run("UPDATE seo_conflicts SET status = ?, note = ?, updated_at = ? WHERE id = ?", status, note.slice(0, 1000) || null, Date.now(), id);
  await audit(auditActor(actor), `seo.conflict_${status}`, id, { by: actor, from: c.status, pages: [c.page_a, c.page_b], kind: c.kind, note });
}
