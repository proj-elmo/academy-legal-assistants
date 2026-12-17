/**
 * The semantic architecture: import/sync of `content/insights/architecture.json` into the
 * registry (seo_clusters, seo_pages for static pages, tags, series, proposals) and the topical
 * map built from it.
 *
 * Edit protection ("never overwrite what an editor changed"):
 *  - Every field the importer writes is recorded in `seo_changes` with actor `import:<who>`.
 *  - A field is *locked* when its most recent `seo_changes` row was made by anyone else
 *    (an administrator in the registry, or an agent through the API). Later imports skip
 *    locked fields and report them, so a re-import is idempotent and non-destructive.
 *  - Cluster fields use the same history with page id `cluster:<id>`.
 *  - Tags and series are created when missing and never modified afterwards (the CMS owns them).
 *  - Proposals are created when missing; an existing proposal is refreshed only while it is
 *    still `open` and was created by an import.
 */
import { all, first, run } from "./db";
import { audit } from "./security";
import {
  articlePageId, articleUrl, getArticleBySlug, parse, recordSeoChange, SEARCH_INTENTS, staticPageId, type SeoPageRow,
} from "./insights";
import { phraseSimilarity } from "../engine/text";
import { slugify } from "./insights-render";

// ---------------------------------------------------------------------------------------------
// Format and validation
// ---------------------------------------------------------------------------------------------

export interface ArchCluster { id: string; name: string; description?: string; parent?: string | null; cornerstone?: string | null; entities?: string[]; questions?: string[]; sort?: number }
export interface ArchPage {
  url: string; title: string; pageType: string; primaryTopic?: string; primaryIntent?: string; primaryQuery?: string; relatedQueries?: string[];
  secondaryIntents?: string[]; audience?: string; entities?: string[]; cluster?: string | null; cornerstoneOf?: string | null; purpose?: string;
  products?: string[]; modules?: string[]; scope?: string; exclusions?: string; indexable?: boolean; status?: string;
}
export interface ArchProposal { title: string; slug?: string; primaryQuery?: string; intent?: string; cluster?: string; decision?: string; into?: string; rationale?: string; isCornerstone?: boolean }
export interface Architecture {
  version?: string;
  clusters: ArchCluster[];
  tags: { id: string; name: string; description?: string }[];
  series: { id: string; name: string; description?: string }[];
  pages: ArchPage[];
  proposals: ArchProposal[];
}

export const PAGE_TYPES = ["article", "commercial", "educational", "hub", "directory", "partnership", "affiliate", "legal", "utility"] as const;
const DECISIONS = ["create", "expand", "update", "merge", "reposition", "consolidate", "reject"];
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const strs = (v: unknown, max = 60, len = 200): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => String(x).trim().slice(0, len)).slice(0, max) : [];
const s = (v: unknown, max = 2000): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

/** Normalise a path the way the registry stores it (no origin, no trailing slash, no query). */
export function normPath(u: string): string {
  let p = u.trim().replace(/^https?:\/\/[^/]+/i, "");
  p = p.split("#")[0].split("?")[0];
  if (!p.startsWith("/")) p = "/" + p;
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}

/** Validate defensively; invalid entries are dropped with an error message rather than failing the whole import. */
export function validateArchitecture(raw: unknown): { data: Architecture; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const data: Architecture = { clusters: [], tags: [], series: [], pages: [], proposals: [] };
  if (raw && typeof raw === "object" && (raw as any).version != null) data.version = String((raw as any).version).slice(0, 40);
  if (!raw || typeof raw !== "object") return { data, errors: ["The architecture must be a JSON object."], warnings };
  const r = raw as Record<string, unknown>;
  const list = (k: string) => (Array.isArray(r[k]) ? (r[k] as unknown[]) : (r[k] === undefined ? [] : (errors.push(`"${k}" must be an array.`), [])));

  list("clusters").forEach((c: any, i) => {
    const id = s(c?.id, 80);
    if (!id || !ID_RE.test(id)) return errors.push(`clusters[${i}]: id must be a lower-case slug.`);
    if (!s(c?.name)) return errors.push(`clusters[${i}] (${id}): name is required.`);
    if (data.clusters.some((x) => x.id === id)) return errors.push(`clusters[${i}]: duplicate id ${id}.`);
    data.clusters.push({
      id, name: s(c.name, 120)!, description: s(c.description), parent: s(c.parent, 80) ?? null,
      cornerstone: c.cornerstone ? normPath(String(c.cornerstone)) : null, entities: strs(c.entities), questions: strs(c.questions, 80, 300),
      sort: Number.isFinite(Number(c.sort)) ? Number(c.sort) : i,
    });
  });
  const clusterIds = new Set(data.clusters.map((c) => c.id));
  for (const c of data.clusters) if (c.parent && !clusterIds.has(c.parent)) { warnings.push(`Cluster ${c.id}: unknown parent ${c.parent} (ignored).`); c.parent = null; }

  for (const [key, target] of [["tags", data.tags], ["series", data.series]] as const) {
    list(key).forEach((t: any, i) => {
      const id = s(t?.id, 80);
      if (!id || !ID_RE.test(id) || !s(t?.name)) return errors.push(`${key}[${i}]: id (slug) and name are required.`);
      if (target.some((x) => x.id === id)) return warnings.push(`${key}[${i}]: duplicate id ${id} (ignored).`);
      target.push({ id, name: s(t.name, 120)!, description: s(t.description, 500) });
    });
  }

  list("pages").forEach((p: any, i) => {
    const url = s(p?.url, 300);
    if (!url || !url.startsWith("/")) return errors.push(`pages[${i}]: url must be a site path starting with "/".`);
    const path = normPath(url);
    if (path.startsWith("/insights/")) return errors.push(`pages[${i}] (${path}): article pages come from article files, not "pages".`);
    if (!s(p.title)) return errors.push(`pages[${i}] (${path}): title is required.`);
    const pageType = (PAGE_TYPES as readonly string[]).includes(p.pageType) ? p.pageType : (warnings.push(`pages[${i}] (${path}): unknown pageType "${p.pageType}" → utility.`), "utility");
    const intent = s(p.primaryIntent, 40);
    if (intent && !(SEARCH_INTENTS as readonly string[]).includes(intent)) warnings.push(`pages[${i}] (${path}): unknown intent "${intent}" (ignored).`);
    let cluster = s(p.cluster, 80) ?? null;
    if (cluster && !clusterIds.has(cluster)) { warnings.push(`pages[${i}] (${path}): unknown cluster ${cluster} (ignored).`); cluster = null; }
    let cornerstoneOf = s(p.cornerstoneOf, 80) ?? null;
    if (cornerstoneOf && !clusterIds.has(cornerstoneOf)) { warnings.push(`pages[${i}] (${path}): cornerstoneOf unknown cluster ${cornerstoneOf} (ignored).`); cornerstoneOf = null; }
    if (data.pages.some((x) => x.url === path)) return warnings.push(`pages[${i}]: duplicate url ${path} (ignored).`);
    data.pages.push({
      url: path, title: s(p.title, 200)!, pageType, primaryTopic: s(p.primaryTopic, 200),
      primaryIntent: intent && (SEARCH_INTENTS as readonly string[]).includes(intent) ? intent : undefined,
      primaryQuery: s(p.primaryQuery, 200), relatedQueries: strs(p.relatedQueries), secondaryIntents: strs(p.secondaryIntents, 4, 40).filter((x) => (SEARCH_INTENTS as readonly string[]).includes(x)),
      audience: s(p.audience, 500), entities: strs(p.entities), cluster, cornerstoneOf: cornerstoneOf ?? null, purpose: s(p.purpose, 40),
      products: strs(p.products, 12, 40), modules: strs(p.modules, 30, 20), scope: s(p.scope), exclusions: s(p.exclusions),
      indexable: p.indexable !== false, status: ["live", "planned"].includes(p.status) ? p.status : "live",
    });
  });

  list("proposals").forEach((p: any, i) => {
    if (!s(p?.title)) return errors.push(`proposals[${i}]: title is required.`);
    const decision = s(p.decision, 30);
    if (decision && !DECISIONS.includes(decision)) warnings.push(`proposals[${i}]: unknown decision "${decision}".`);
    data.proposals.push({
      title: s(p.title, 200)!, slug: s(p.slug, 90), primaryQuery: s(p.primaryQuery, 200), intent: s(p.intent, 40), cluster: s(p.cluster, 80),
      decision: decision && DECISIONS.includes(decision) ? decision : undefined, into: s(p.into, 300), rationale: s(p.rationale, 2000),
      isCornerstone: p.isCornerstone === true,
    });
  });
  return { data, errors, warnings };
}

// ---------------------------------------------------------------------------------------------
// Edit protection
// ---------------------------------------------------------------------------------------------

/** True when the actor is the importer (or another automated sync) rather than a person or agent editing by hand. */
export const isImportActor = (actor: string | null | undefined) => !!actor && actor.startsWith("import:");

/** Fields of a page/cluster whose latest recorded change was not made by the importer. */
export async function lockedFields(pageId: string): Promise<Set<string>> {
  const rows = await all<{ field: string; actor: string | null }>(
    `SELECT c.field, c.actor FROM seo_changes c
     WHERE c.page_id = ? AND c.id = (SELECT MAX(id) FROM seo_changes x WHERE x.page_id = c.page_id AND x.field = c.field)`, pageId);
  return new Set(rows.filter((r) => !isImportActor(r.actor)).map((r) => r.field));
}

type Patch = Record<string, unknown>;

/** Apply import values to a row, skipping locked fields; records the history. Returns changed + skipped fields. */
async function applyImportPatch(table: "seo_pages" | "seo_clusters", id: string, historyId: string, cur: Record<string, unknown>, patch: Patch, actor: string) {
  const locked = await lockedFields(historyId);
  const sets: string[] = [];
  const vals: unknown[] = [];
  const skipped: string[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const before = cur[k] ?? null;
    const after = v ?? null;
    if (String(before ?? "") === String(after ?? "")) continue;
    if (locked.has(k)) { skipped.push(k); continue; }
    sets.push(`${k} = ?`); vals.push(after);
    await recordSeoChange(historyId, k, before, after, actor);
  }
  if (sets.length) await run(`UPDATE ${table} SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`, ...vals, Date.now(), id);
  return { changed: sets.length, skipped };
}

/** Update cluster fields from the admin (records the history so imports respect the edit). */
export async function updateCluster(id: string, patch: Partial<{ name: string; description: string | null; cornerstone_page_id: string | null; entities_json: string; questions_json: string; parent_id: string | null; sort: number }>, actor: string) {
  const cur = await first<Record<string, unknown>>("SELECT * FROM seo_clusters WHERE id = ?", id);
  if (!cur) throw new Error("Cluster not found");
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (!["name", "description", "cornerstone_page_id", "entities_json", "questions_json", "parent_id", "sort"].includes(k)) continue;
    sets.push(`${k} = ?`); vals.push(v);
    await recordSeoChange(`cluster:${id}`, k, cur[k], v, actor);
  }
  if (sets.length) await run(`UPDATE seo_clusters SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`, ...vals, Date.now(), id);
}

// ---------------------------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------------------------

export interface ImportSummary {
  version: string | null;
  clusters: { created: number; updated: number };
  pages: { created: number; updated: number };
  tags: { created: number };
  series: { created: number };
  proposals: { created: number; updated: number };
  cornerstones: { resolved: number; pending: string[] };
  skippedLocked: string[];
  errors: string[];
  warnings: string[];
}

/** Resolve a url or slug to a registry page id (static page or article). */
export async function pageIdFor(ref: string | null | undefined): Promise<string | null> {
  if (!ref) return null;
  if (ref.startsWith("page:") || ref.startsWith("article:")) return (await first<{ id: string }>("SELECT id FROM seo_pages WHERE id = ?", ref))?.id ?? null;
  const path = ref.startsWith("/") || /^https?:/.test(ref) ? normPath(ref) : articleUrl(ref);
  const row = await first<{ id: string }>("SELECT id FROM seo_pages WHERE url = ?", path);
  if (row) return row.id;
  if (path.startsWith("/insights/")) {
    const a = await getArticleBySlug(path.slice("/insights/".length));
    if (a) return articlePageId(a.id);
  }
  return null;
}

export async function importArchitecture(raw: unknown, actorRef: string): Promise<ImportSummary> {
  const { data, errors, warnings } = validateArchitecture(raw);
  const actor = `import:${actorRef}`;
  const t = Date.now();
  const out: ImportSummary = {
    version: data.version ?? null,
    clusters: { created: 0, updated: 0 }, pages: { created: 0, updated: 0 }, tags: { created: 0 }, series: { created: 0 },
    proposals: { created: 0, updated: 0 }, cornerstones: { resolved: 0, pending: [] }, skippedLocked: [], errors, warnings,
  };

  // Clusters first (pages refer to them). Cornerstones are resolved after pages exist.
  for (const c of data.clusters) {
    const cur = await first<Record<string, unknown>>("SELECT * FROM seo_clusters WHERE id = ?", c.id);
    const patch = {
      name: c.name, description: c.description ?? null, parent_id: c.parent ?? null,
      entities_json: JSON.stringify(c.entities ?? []), questions_json: JSON.stringify(c.questions ?? []), sort: c.sort ?? 0,
    };
    if (!cur) {
      await run("INSERT INTO seo_clusters (id, name, description, parent_id, entities_json, questions_json, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        c.id, patch.name, patch.description, patch.parent_id, patch.entities_json, patch.questions_json, patch.sort, t, t);
      for (const [k, v] of Object.entries(patch)) await recordSeoChange(`cluster:${c.id}`, k, null, v, actor);
      out.clusters.created++;
    } else {
      const r = await applyImportPatch("seo_clusters", c.id, `cluster:${c.id}`, cur, patch, actor);
      if (r.changed) out.clusters.updated++;
      out.skippedLocked.push(...r.skipped.map((f) => `cluster:${c.id}.${f}`));
    }
  }

  for (const tag of data.tags) {
    const r = await run("INSERT OR IGNORE INTO ins_tags (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?)", tag.id, tag.name, tag.description ?? null, t, t);
    if (r.meta?.changes) out.tags.created++;
  }
  for (const se of data.series) {
    const r = await run("INSERT OR IGNORE INTO ins_series (id, name, description, created_at) VALUES (?, ?, ?, ?)", se.id, se.name, se.description ?? null, t);
    if (r.meta?.changes) out.series.created++;
  }

  for (const p of data.pages) {
    const id = staticPageId(p.url);
    const byUrl = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE url = ?", p.url);
    if (byUrl && byUrl.id !== id) { out.warnings.push(`${p.url}: already registered as ${byUrl.id}; not imported.`); continue; }
    const patch: Patch = {
      title: p.title, page_type: p.pageType, primary_topic: p.primaryTopic ?? null, primary_intent: p.primaryIntent ?? null, primary_query: p.primaryQuery ?? null,
      related_queries_json: JSON.stringify(p.relatedQueries ?? []), secondary_intents_json: JSON.stringify(p.secondaryIntents ?? []),
      audience: p.audience ?? null, entities_json: JSON.stringify(p.entities ?? []), cluster_id: p.cornerstoneOf ?? p.cluster ?? null,
      is_cornerstone: p.cornerstoneOf ? 1 : 0, purpose: p.purpose ?? (p.pageType === "commercial" ? "commercial" : "informational"),
      products_json: JSON.stringify(p.products ?? []), modules_json: JSON.stringify(p.modules ?? []), scope: p.scope ?? null, exclusions: p.exclusions ?? null,
      indexable: p.indexable === false ? 0 : 1,
    };
    if (!byUrl) {
      const cols = Object.keys(patch);
      await run(`INSERT INTO seo_pages (id, url, source, status, ${cols.join(", ")}, created_at, updated_at) VALUES (?, ?, ?, ?, ${cols.map(() => "?").join(", ")}, ?, ?)`,
        id, p.url, p.status === "planned" ? "planned" : "static", p.status ?? "live", ...cols.map((c) => patch[c]), t, t);
      for (const [k, v] of Object.entries(patch)) await recordSeoChange(id, k, null, v, actor);
      out.pages.created++;
    } else {
      const r = await applyImportPatch("seo_pages", id, id, byUrl as unknown as Record<string, unknown>, patch, actor);
      if (r.changed) out.pages.updated++;
      out.skippedLocked.push(...r.skipped.map((f) => `${id}.${f}`));
    }
  }

  // Cornerstones: a page marked cornerstoneOf, else the cluster's "cornerstone" url (resolved once the page/article exists).
  for (const c of data.clusters) {
    const fromPage = data.pages.find((p) => p.cornerstoneOf === c.id);
    // Fallback: a "create" proposal flagged isCornerstone for this cluster (the article may not exist yet).
    const planned = data.proposals.find((p) => p.isCornerstone && p.cluster === c.id && p.slug && (!p.decision || p.decision === "create"));
    const ref = fromPage ? staticPageId(fromPage.url) : c.cornerstone ?? (planned ? articleUrl(planned.slug!) : null);
    if (!ref) continue;
    const pid = await pageIdFor(ref);
    if (!pid) { out.cornerstones.pending.push(`${c.id} → ${ref}`); continue; }
    const r = await linkCornerstone(c.id, pid, actor);
    if (r) out.cornerstones.resolved++;
  }

  for (const p of data.proposals) {
    const id = `prop_${slugify(p.slug ?? p.title).slice(0, 70)}`;
    const cur = await first<{ status: string; created_by: string | null }>("SELECT status, created_by FROM ins_proposals WHERE id = ?", id);
    const target = await pageIdFor(p.into ?? null);
    if (!cur) {
      await run(
        `INSERT INTO ins_proposals (id, title, proposed_slug, primary_query, primary_intent, cluster_id, rationale, recommendation, target_page_id, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, p.title, p.slug ?? null, p.primaryQuery ?? null, p.intent ?? null, p.cluster ?? null, p.rationale ?? null, p.decision ?? null,
        target ?? (p.into ?? null), p.decision === "create" ? "accepted" : p.decision === "reject" ? "rejected" : p.decision ? "done" : "open", actor, t, t);
      out.proposals.created++;
    } else if (cur.status === "open" && isImportActor(cur.created_by)) {
      await run("UPDATE ins_proposals SET title = ?, proposed_slug = ?, primary_query = ?, primary_intent = ?, cluster_id = ?, rationale = ?, recommendation = ?, target_page_id = ?, updated_at = ? WHERE id = ?",
        p.title, p.slug ?? null, p.primaryQuery ?? null, p.intent ?? null, p.cluster ?? null, p.rationale ?? null, p.decision ?? null, target ?? (p.into ?? null), t, id);
      out.proposals.updated++;
    } else if (p.decision === "reject" && cur.status === "done" && isImportActor(cur.created_by)) {
      await run("UPDATE ins_proposals SET status = 'rejected', updated_at = ? WHERE id = ?", t, id); // earlier importer stored rejections as done
      out.proposals.updated++;
    }
  }
  await audit(actorRef.startsWith("user:") ? actorRef.slice(5) : null, "seo.architecture_imported", null, {
    by: actorRef, version: out.version, clusters: out.clusters, pages: out.pages, tags: out.tags, series: out.series, proposals: out.proposals, errors: errors.length, skipped: out.skippedLocked.length,
  });
  return out;
}

/**
 * Make `pageId` the cornerstone of `clusterId` (unless an editor set a different one) and point
 * the cluster's other pages at it where they have no cornerstone yet. Returns true if anything changed.
 */
export async function linkCornerstone(clusterId: string, pageId: string, actor: string): Promise<boolean> {
  const cl = await first<{ cornerstone_page_id: string | null }>("SELECT cornerstone_page_id FROM seo_clusters WHERE id = ?", clusterId);
  if (!cl) return false;
  let changed = false;
  if (cl.cornerstone_page_id !== pageId) {
    const locked = await lockedFields(`cluster:${clusterId}`);
    if (locked.has("cornerstone_page_id") && cl.cornerstone_page_id) return false;
    await run("UPDATE seo_clusters SET cornerstone_page_id = ?, updated_at = ? WHERE id = ?", pageId, Date.now(), clusterId);
    await recordSeoChange(`cluster:${clusterId}`, "cornerstone_page_id", cl.cornerstone_page_id, pageId, actor);
    changed = true;
  }
  const page = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ?", pageId);
  if (page && (!page.is_cornerstone || page.cluster_id !== clusterId)) {
    const r = await applyImportPatch("seo_pages", pageId, pageId, page as unknown as Record<string, unknown>, { is_cornerstone: 1, cluster_id: clusterId, cornerstone_page_id: null }, actor);
    changed = changed || r.changed > 0;
  }
  // Supporting pages in the cluster without a cornerstone now support this one.
  const orphans = await all<{ id: string }>("SELECT id FROM seo_pages WHERE cluster_id = ? AND id != ? AND cornerstone_page_id IS NULL AND is_cornerstone = 0", clusterId, pageId);
  for (const o of orphans) {
    const locked = await lockedFields(o.id);
    if (locked.has("cornerstone_page_id")) continue;
    await run("UPDATE seo_pages SET cornerstone_page_id = ?, updated_at = ? WHERE id = ?", pageId, Date.now(), o.id);
    await recordSeoChange(o.id, "cornerstone_page_id", null, pageId, actor);
    changed = true;
  }
  return changed;
}

/**
 * Registry fields for an imported article (from its front matter), respecting locked fields.
 * Resolves the cornerstone relationship in both directions.
 */
export async function syncArticleRegistry(articleId: string, fm: {
  cluster?: string | null; isCornerstone?: boolean; cornerstone?: string | null; primaryIntent?: string; primaryQuery?: string; relatedQueries?: string[];
  secondaryIntents?: string[]; audience?: string; entities?: string[]; primaryTopic?: string; scope?: string; exclusions?: string;
}, actorRef: string) {
  const pid = articlePageId(articleId);
  const cur = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ?", pid);
  if (!cur) return { skipped: [] as string[], notes: [] as string[] };
  const actor = `import:${actorRef}`;
  const notes: string[] = [];
  const cluster = fm.cluster && (await first("SELECT 1 FROM seo_clusters WHERE id = ?", fm.cluster)) ? fm.cluster : null;
  const intent = fm.primaryIntent && (SEARCH_INTENTS as readonly string[]).includes(fm.primaryIntent) ? fm.primaryIntent : null;
  const corner = fm.isCornerstone ? null : await pageIdFor(fm.cornerstone ?? null);
  if (fm.cluster && !cluster) notes.push(`Unknown cluster "${fm.cluster}" ignored`);
  if (!fm.isCornerstone && fm.cornerstone && !corner) notes.push(`Cornerstone "${fm.cornerstone}" not in the registry yet; it resolves on the next architecture import`);
  const patch: Patch = {
    primary_intent: intent ?? cur.primary_intent, primary_query: fm.primaryQuery ?? cur.primary_query,
    related_queries_json: fm.relatedQueries ? JSON.stringify(fm.relatedQueries) : cur.related_queries_json,
    secondary_intents_json: fm.secondaryIntents ? JSON.stringify(fm.secondaryIntents) : cur.secondary_intents_json,
    audience: fm.audience ?? cur.audience, entities_json: fm.entities ? JSON.stringify(fm.entities) : cur.entities_json,
    primary_topic: fm.primaryTopic ?? cur.primary_topic, scope: fm.scope ?? cur.scope, exclusions: fm.exclusions ?? cur.exclusions,
    cluster_id: cluster ?? cur.cluster_id, is_cornerstone: fm.isCornerstone ? 1 : cur.is_cornerstone,
    cornerstone_page_id: fm.isCornerstone ? null : corner ?? cur.cornerstone_page_id,
  };
  const r = await applyImportPatch("seo_pages", pid, pid, cur as unknown as Record<string, unknown>, patch, actor);
  if (fm.isCornerstone && cluster) await linkCornerstone(cluster, pid, actor);
  else if (cluster && !patch.cornerstone_page_id) {
    const cl = await first<{ cornerstone_page_id: string | null }>("SELECT cornerstone_page_id FROM seo_clusters WHERE id = ?", cluster);
    if (cl?.cornerstone_page_id && cl.cornerstone_page_id !== pid) await applyImportPatch("seo_pages", pid, pid, (await first<Record<string, unknown>>("SELECT * FROM seo_pages WHERE id = ?", pid))!, { cornerstone_page_id: cl.cornerstone_page_id }, actor);
  }
  return { skipped: r.skipped, notes };
}

// ---------------------------------------------------------------------------------------------
// Topical map
// ---------------------------------------------------------------------------------------------

export interface MapPage {
  id: string; url: string; title: string; pageType: string; status: string; isCornerstone: boolean; cornerstoneId: string | null;
  primaryQuery: string | null; inbound: number; outbound: number; contextualInbound: number;
}
export interface MapCluster {
  id: string; name: string; description: string | null; cornerstone: MapPage | null; pages: MapPage[];
  internalLinks: number; crossLinksOut: number; crossLinksIn: number; questions: { q: string; answeredBy: string | null; score: number; planned: boolean }[];
  coverage: number; liveCount: number;
}
export interface TopicalMap { clusters: MapCluster[]; unclustered: MapPage[]; crossEdges: { from: string; to: string; n: number }[]; generatedAt: number }

export const GAP_THRESHOLD = 0.34;

/** Best page answering a question (by primary/related queries and title), deterministic. */
export function bestAnswer(q: string, pages: { id: string; title: string; primary_query: string | null; related_queries_json: string | null; status: string }[]) {
  let best: { id: string; score: number; status: string } | null = null;
  for (const p of pages) {
    const qs = [p.primary_query, ...parse<string[]>(p.related_queries_json, [])].filter(Boolean) as string[];
    let sc = phraseSimilarity(q, p.title) * 0.9;
    for (const x of qs) sc = Math.max(sc, phraseSimilarity(q, x));
    if (!best || sc > best.score) best = { id: p.id, score: sc, status: p.status };
  }
  return best;
}

export async function buildTopicalMap(): Promise<TopicalMap> {
  const clusters = await all<{ id: string; name: string; description: string | null; cornerstone_page_id: string | null; questions_json: string | null; sort: number }>("SELECT * FROM seo_clusters ORDER BY sort, name");
  const pages = await all<SeoPageRow>("SELECT * FROM seo_pages WHERE status NOT IN ('archived','redirected') ORDER BY is_cornerstone DESC, title");
  const links = await all<{ source_page_id: string; dest_page_id: string | null; location: string; n: number }>(
    "SELECT source_page_id, dest_page_id, location, COUNT(*) AS n FROM seo_links WHERE dest_page_id IS NOT NULL AND dest_page_id != source_page_id GROUP BY source_page_id, dest_page_id, location");
  const byId = new Map(pages.map((p) => [p.id, p]));
  const stat = new Map<string, { inbound: Set<string>; outbound: Set<string>; ctx: Set<string> }>();
  const st = (id: string) => { let x = stat.get(id); if (!x) stat.set(id, (x = { inbound: new Set(), outbound: new Set(), ctx: new Set() })); return x; };
  const cross = new Map<string, number>();
  const clusterOf = (id: string | null) => (id ? byId.get(id)?.cluster_id ?? null : null);
  const intra = new Map<string, number>();
  const crossOut = new Map<string, number>();
  const crossIn = new Map<string, number>();
  for (const l of links) {
    if (!l.dest_page_id) continue;
    st(l.source_page_id).outbound.add(l.dest_page_id);
    st(l.dest_page_id).inbound.add(l.source_page_id);
    if (l.location === "body") st(l.dest_page_id).ctx.add(l.source_page_id);
    if (l.location !== "body" && l.location !== "related" && l.location !== "cta") continue;
    const a = clusterOf(l.source_page_id), b = clusterOf(l.dest_page_id);
    if (!a || !b) continue;
    if (a === b) intra.set(a, (intra.get(a) ?? 0) + l.n);
    else {
      const k = `${a}>${b}`; cross.set(k, (cross.get(k) ?? 0) + l.n);
      crossOut.set(a, (crossOut.get(a) ?? 0) + l.n); crossIn.set(b, (crossIn.get(b) ?? 0) + l.n);
    }
  }
  const mp = (p: SeoPageRow): MapPage => ({
    id: p.id, url: p.url, title: p.title, pageType: p.page_type, status: p.status, isCornerstone: !!p.is_cornerstone, cornerstoneId: p.cornerstone_page_id,
    primaryQuery: p.primary_query, inbound: stat.get(p.id)?.inbound.size ?? 0, outbound: stat.get(p.id)?.outbound.size ?? 0, contextualInbound: stat.get(p.id)?.ctx.size ?? 0,
  });
  const out: MapCluster[] = clusters.map((c) => {
    const members = pages.filter((p) => p.cluster_id === c.id);
    const cornerstone = c.cornerstone_page_id ? byId.get(c.cornerstone_page_id) ?? null : members.find((p) => p.is_cornerstone) ?? null;
    const questions = parse<string[]>(c.questions_json, []).map((q) => {
      const b = bestAnswer(q, pages);
      const answered = !!b && b.score >= GAP_THRESHOLD;
      return { q, answeredBy: answered ? b!.id : null, score: Math.round((b?.score ?? 0) * 100) / 100, planned: answered && b!.status !== "live" };
    });
    const answered = questions.filter((q) => q.answeredBy && !q.planned).length;
    return {
      id: c.id, name: c.name, description: c.description, cornerstone: cornerstone ? mp(cornerstone) : null,
      pages: members.filter((p) => p.id !== cornerstone?.id).map(mp), internalLinks: intra.get(c.id) ?? 0, crossLinksOut: crossOut.get(c.id) ?? 0, crossLinksIn: crossIn.get(c.id) ?? 0,
      questions, coverage: questions.length ? Math.round((answered / questions.length) * 100) : 0, liveCount: members.filter((p) => p.status === "live").length,
    };
  });
  return {
    clusters: out, unclustered: pages.filter((p) => !p.cluster_id).map(mp),
    crossEdges: [...cross].map(([k, n]) => { const [from, to] = k.split(">"); return { from, to, n }; }).sort((a, b) => b.n - a.n),
    generatedAt: Date.now(),
  };
}
