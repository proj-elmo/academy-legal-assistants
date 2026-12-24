/**
 * Shared plumbing for the agent API (/api/insights/v1/*): the JSON envelope, pagination, the
 * scoped handler wrapper, write auditing with the actor reference, and the article-file importer.
 *
 * Envelope: `{ ok: true, data, meta? }` or `{ ok: false, error }`. Lists accept `limit` (1–200,
 * default 50) and `offset`, and return `meta: { total, limit, offset }`.
 */
import type { APIContext } from "astro";
import { json, readBody } from "../web/http";
import { all, first, run } from "./db";
import { audit } from "./security";
import { requireActor, type Actor } from "./agent-auth";
import {
  getArticle, getArticleBySlug, InsightError, INSIGHT_FORMATS, LIVE_STATUSES, saveArticle, type AgentScope, type ArticleInput, type InsightStatus,
} from "./insights";
import { validateExercise } from "../engine/exercise";
import { syncArticleRegistry } from "./seo-registry";
import { newId } from "./crypto";

export const ok = (data: unknown, meta?: Record<string, unknown>, status = 200) => json({ ok: true, data, ...(meta ? { meta } : {}) }, status);
export const fail = (error: string, status = 400) => json({ ok: false, error }, status);

export function paging(url: URL) {
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0);
  return { limit, offset };
}

/** Run a handler for a scope; maps InsightError/Error to the envelope. */
export async function handle(ctx: APIContext, scope: AgentScope, fn: (actor: Actor, body: Record<string, any>) => Promise<Response>): Promise<Response> {
  const actor = await requireActor(ctx, scope);
  if (actor instanceof Response) return actor;
  let body: Record<string, any> = {};
  if (!["GET", "HEAD"].includes(ctx.request.method)) {
    try { body = (ctx.request.headers.get("content-type") ?? "").includes("multipart/form-data") ? {} : await readBody(ctx.request); }
    catch { return fail("Request body too large or invalid", 413); }
  }
  try { return await fn(actor, body); }
  catch (e) {
    if (e instanceof InsightError) return fail(e.message, e.status);
    return fail(e instanceof Error ? e.message : "Request failed", 400);
  }
}

/** Audit an API write with the agent/user reference. */
export const auditWrite = (actor: Actor, action: string, target: string | null, detail: Record<string, unknown> = {}, request?: Request) =>
  audit(actor.userId, action, target, { ...detail, by: actor.ref, agent: actor.agentId ? actor.name : undefined }, request);

/** Statuses an agent may set on a draft (never published/scheduled/approved/archived). */
export const AGENT_STATUSES: InsightStatus[] = ["idea", "planned", "draft", "fact-check", "review"];

/** Map the API/file field names (camelCase) to ArticleInput. Unknown fields are ignored. */
export async function articleInputFrom(b: Record<string, any>, warnings: string[] = []): Promise<ArticleInput> {
  const input: ArticleInput = {};
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").map(String) : undefined);
  if (b.slug !== undefined) input.slug = str(b.slug, 90);
  if (b.title !== undefined) input.title = str(b.title, 200);
  if (b.dek !== undefined) input.dek = b.dek === null ? null : str(b.dek, 600);
  const body = b.body ?? b.body_md;
  if (body !== undefined) input.body_md = str(body, 180_000);
  if (b.format !== undefined) {
    if (INSIGHT_FORMATS.some((f) => f.id === b.format)) input.format = b.format;
    else warnings.push(`Unknown format "${b.format}" ignored`);
  }
  const cat = b.category ?? b.category_id;
  if (cat !== undefined && cat !== null) {
    if (await first("SELECT 1 FROM ins_categories WHERE id = ?", String(cat))) input.category_id = String(cat);
    else warnings.push(`Unknown category "${cat}" ignored`);
  }
  const series = b.series ?? b.series_id;
  if (series !== undefined) {
    if (series === null) input.series_id = null;
    else if (await first("SELECT 1 FROM ins_series WHERE id = ?", String(series))) input.series_id = String(series);
    else warnings.push(`Unknown series "${series}" ignored`);
  }
  if (b.status !== undefined) {
    if (AGENT_STATUSES.includes(b.status)) input.status = b.status;
    else warnings.push(`Status "${b.status}" cannot be set here (drafts only); ignored`);
  }
  const tags = arr(b.tags);
  if (tags) {
    const known = tags.length ? (await all<{ id: string }>(`SELECT id FROM ins_tags WHERE id IN (${tags.map(() => "?").join(",")})`, ...tags)).map((r) => r.id) : [];
    for (const t of tags) if (!known.includes(t)) warnings.push(`Unknown tag "${t}" ignored`);
    input.tags = known;
  }
  const seoTitle = b.seoTitle ?? b.seo_title;
  if (seoTitle !== undefined) input.seo_title = seoTitle === null ? null : str(seoTitle, 120);
  const seoDesc = b.seoDescription ?? b.seo_description;
  if (seoDesc !== undefined) input.seo_description = seoDesc === null ? null : str(seoDesc, 300);
  for (const [k, key] of [["takeaways", "takeaways"], ["jurisdictions", "jurisdictions"], ["competencies", "competencies"], ["modules", "modules"], ["products", "products"]] as const) {
    const v = arr(b[k]);
    if (v) (input as Record<string, unknown>)[key] = v.slice(0, 40);
  }
  const related = arr(b.related ?? b.related_overrides);
  if (related) input.related_overrides = related.slice(0, 12);
  if (Array.isArray(b.sources)) {
    input.sources = b.sources.filter((s: any) => s && typeof s.title === "string").slice(0, 60).map((s: any) => ({
      id: str(s.id, 20), title: String(s.title).slice(0, 300), publisher: str(s.publisher, 200), url: typeof s.url === "string" && /^https?:\/\//.test(s.url) ? s.url.slice(0, 500) : undefined,
      accessed: str(s.accessed, 20), note: str(s.note, 500),
    }));
  }
  if (b.revisionNote) input.revision_note = String(b.revisionNote).slice(0, 300);
  return input;
}

/** Parse an article file: a JSON front matter block fenced by `---` lines, then the Markdown body. */
export function parseArticleFile(text: string): { fm: Record<string, any>; body: string } {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(src);
  if (!m) throw new InsightError("The file must start with a JSON front matter block fenced by --- lines.");
  let fm: Record<string, any>;
  try { fm = JSON.parse(m[1]); } catch (e) { throw new InsightError(`Front matter is not valid JSON: ${e instanceof Error ? e.message : e}`); }
  if (!fm || typeof fm !== "object" || Array.isArray(fm)) throw new InsightError("Front matter must be a JSON object.");
  return { fm, body: m[2].replace(/^\n+/, "") };
}

/** True when the article's latest revision was made by a person (not an agent or importer). */
export async function lastEditedByHuman(articleId: string): Promise<{ human: boolean; actor: string | null }> {
  const r = await first<{ actor: string | null }>("SELECT actor FROM ins_revisions WHERE article_id = ? ORDER BY revision DESC LIMIT 1", articleId);
  const a = r?.actor ?? null;
  return { human: !!a && !a.startsWith("agent:"), actor: a };
}

/**
 * Import one article file as a draft. Never publishes, never touches a live article, and never
 * overwrites an article whose latest revision was made by a person.
 */
/** Brief fields may be a string or a list; the registry stores plain text. */
const strOf = (v: unknown): string | undefined => typeof v === "string" ? v.slice(0, 2000) : Array.isArray(v) ? v.filter((x) => typeof x === "string").join("; ").slice(0, 2000) || undefined : undefined;

/**
 * `updateLive` (administrators only): update an article that is already published from its file.
 * The status and slug are kept, the change is recorded as a revision with `note`, the
 * pre-publication checks are re-run, and if any blocking check fails the previous revision is
 * restored so the live page never carries content that would not have passed publication.
 */
export async function importArticleFile(text: string, actor: Actor, opts: { updateLive?: boolean; note?: string } = {}) {
  const { fm, body } = parseArticleFile(text);
  const warnings: string[] = [];
  const slug = String(fm.slug ?? "");
  if (!slug) throw new InsightError("Front matter needs a slug.");
  const existing = await getArticleBySlug(slug);
  const liveUpdate = !!(opts.updateLive && existing && LIVE_STATUSES.includes(existing.status));
  if (opts.updateLive && !actor.isAdmin) throw new InsightError("Only administrators can update a published article from a file.", 403);
  if (existing && !liveUpdate) {
    if (LIVE_STATUSES.includes(existing.status) || ["approved", "scheduled"].includes(existing.status)) return { slug, id: existing.id, action: "skipped", reason: `Article is ${existing.status}; imports create drafts only.`, warnings };
    const h = await lastEditedByHuman(existing.id);
    if (h.human) return { slug, id: existing.id, action: "skipped", reason: `Last revision by ${h.actor} (a person); not overwritten.`, warnings };
  }
  if (!liveUpdate && (fm.status === "published" || fm.status === "scheduled")) warnings.push(`Status "${fm.status}" ignored: imports create drafts only.`);
  const prevRev = liveUpdate ? await first<{ id: string }>("SELECT id FROM ins_revisions WHERE article_id = ? ORDER BY revision DESC LIMIT 1", existing!.id) : null;
  const { status: _ignored, ...fmNoStatus } = fm;
  const input = await articleInputFrom(liveUpdate ? { ...fmNoStatus, body } : { ...fm, body, status: AGENT_STATUSES.includes(fm.status) ? fm.status : "draft" }, warnings);
  if (existing) delete input.slug;
  input.revision_note = liveUpdate ? (opts.note?.slice(0, 300) || "Updated from content file") : existing ? "Re-imported from content file" : "Imported from content file";
  const saved = await saveArticle(existing?.id ?? null, input, actor.ref);

  // Exercises referenced by the article (answers stay server-side).
  let exercises = 0;
  for (const ex of Array.isArray(fm.exercises) ? fm.exercises.slice(0, 20) : []) {
    if (!ex || typeof ex.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/.test(ex.id)) { warnings.push("Exercise without a valid id skipped"); continue; }
    const errs = validateExercise(ex.spec);
    if (errs.length) { warnings.push(`Exercise ${ex.id}: ${errs.join("; ")}`); continue; }
    const cur = await first<{ article_id: string | null }>("SELECT article_id FROM ins_exercises WHERE id = ?", ex.id);
    if (cur && cur.article_id && cur.article_id !== saved.id) { warnings.push(`Exercise ${ex.id} belongs to another article; skipped`); continue; }
    const t = Date.now();
    await run(`INSERT INTO ins_exercises (id, kind, title, spec_json, article_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
               ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, title = excluded.title, spec_json = excluded.spec_json, article_id = excluded.article_id, updated_at = excluded.updated_at`,
      ex.id, String(ex.spec.kind), typeof ex.title === "string" ? ex.title.slice(0, 200) : null, JSON.stringify(ex.spec), saved.id, t, t);
    exercises++;
  }

  // Semantic brief (required before publication): keep one per article; refresh only an agent/import-authored one.
  if (fm.brief && typeof fm.brief === "object") {
    const brief = { ...fm.brief, ...(Array.isArray(fm.factCheck) ? { factCheck: fm.factCheck } : {}) };
    const cur = await first<{ id: string; created_by: string | null }>("SELECT id, created_by FROM ins_briefs WHERE article_id = ? OR proposed_slug = ? ORDER BY updated_at DESC LIMIT 1", saved.id, slug);
    const t = Date.now();
    if (!cur) await run("INSERT INTO ins_briefs (id, article_id, proposed_slug, brief_json, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)", newId("brf_"), saved.id, slug, JSON.stringify(brief), actor.ref, t, t);
    else if (!cur.created_by || cur.created_by.startsWith("agent:") || cur.created_by.startsWith("import:")) await run("UPDATE ins_briefs SET article_id = ?, brief_json = ?, updated_at = ? WHERE id = ?", saved.id, JSON.stringify(brief), t, cur.id);
    else warnings.push("Brief edited by a person; not overwritten");
  }

  const reg = await syncArticleRegistry(saved.id, {
    cluster: fm.cluster ?? null, isCornerstone: !!fm.isCornerstone, cornerstone: fm.cornerstone ?? null, primaryIntent: fm.primaryIntent, primaryQuery: fm.primaryQuery,
    relatedQueries: Array.isArray(fm.relatedQueries) ? fm.relatedQueries : undefined, audience: fm.audience, entities: Array.isArray(fm.entities) ? fm.entities : undefined,
    primaryTopic: fm.primaryTopic ?? strOf(fm.brief?.primaryTopic), scope: fm.scope ?? strOf(fm.brief?.coverage), exclusions: fm.exclusions ?? strOf(fm.brief?.exclusions), secondaryIntents: Array.isArray(fm.secondaryIntents) ? fm.secondaryIntents : undefined,
  }, actor.ref);
  warnings.push(...reg.notes);
  if (reg.skipped.length) warnings.push(`Registry fields edited by a person kept: ${reg.skipped.join(", ")}`);
  if (liveUpdate) {
    const { runChecks } = await import("./insights-checks");
    const c = await runChecks(saved.id);
    const failing = c.results.filter((r) => r.status === "fail").map((r) => `${r.id}: ${r.detail}`);
    if (c.blocking) {
      if (prevRev) {
        const { restoreRevision } = await import("./insights-admin");
        await restoreRevision(saved.id, prevRev.id, actor.ref);
      }
      await auditWrite(actor, "insights.article_live_update_reverted", saved.id, { slug, failing });
      return { slug, id: saved.id, action: "reverted", reason: "Blocking checks failed; previous revision restored.", failing, warnings };
    }
    warnings.push(...c.results.filter((r) => r.status === "warn").map((r) => `Check warning ${r.id}: ${r.detail}`));
  }
  await auditWrite(actor, liveUpdate ? "insights.article_live_updated" : existing ? "insights.article_reimported" : "insights.article_imported", saved.id, { slug, exercises });
  return { slug, id: saved.id, action: liveUpdate ? "updated-live" : existing ? "updated" : "created", status: saved.status, exercises, warnings };
}

export async function articleOr404(id: string) {
  const a = (await getArticle(id)) ?? (await getArticleBySlug(id));
  if (!a) throw new InsightError("Article not found", 404);
  return a;
}

/** CSV download for the SEO dashboards (`?format=csv`), with formula-injection protection. */
export async function csvResponse(name: string, header: string[], rows: (string | number | boolean | null | undefined)[][]) {
  const { toCsv } = await import("./admin-csv");
  return new Response(toCsv(header, rows), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" },
  });
}

/**
 * Set the publication date of live articles (admin only, audited). Used to give a back
 * catalogue a publishing schedule. `revisedAt`, when given, records the date of the last
 * substantive revision so that the page shows "Updated" alongside a back-dated publication.
 */
export async function setPublicationDates(
  items: { slug: string; date: string; revisedAt?: string }[],
  actor: Actor,
): Promise<{ slug: string; ok: boolean; from?: string | null; to?: string; error?: string }[]> {
  if (!actor.userId || actor.agentId) throw new InsightError("Only an administrator can change publication dates.", 403);
  const day = (s: string | undefined, label: string) => {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`${label} must be YYYY-MM-DD.`);
    const [y, m, d] = s.split("-").map(Number);
    const t = Date.UTC(y, m - 1, d, 9, 0, 0);
    if (new Date(t).getUTCDate() !== d || y < 2000) throw new Error(`${label} is not a valid date.`);
    if (t > Date.now()) throw new Error(`${label} is in the future; schedule the article instead.`);
    return t;
  };
  const out: { slug: string; ok: boolean; from?: string | null; to?: string; error?: string }[] = [];
  for (const it of items.slice(0, 200)) {
    try {
      const a = await first<{ id: string; status: string; published_at: number | null; substantive_update_at: number | null }>(
        "SELECT id, status, published_at, substantive_update_at FROM ins_articles WHERE slug = ?", String(it.slug ?? ""));
      if (!a) throw new Error("No article with that slug.");
      if (!LIVE_STATUSES.includes(a.status as InsightStatus)) throw new Error(`Article is ${a.status}, not live.`);
      const t = day(it.date, "date");
      const rev = it.revisedAt ? day(it.revisedAt, "revisedAt") : null;
      if (rev !== null && rev < t) throw new Error("revisedAt is before the publication date.");
      const sub = rev !== null ? Math.max(rev, a.substantive_update_at ?? 0) : a.substantive_update_at && a.substantive_update_at > t ? a.substantive_update_at : null;
      await run("UPDATE ins_articles SET published_at = ?, substantive_update_at = ?, updated_at = ? WHERE id = ?", t, sub, Date.now(), a.id);
      const from = a.published_at ? new Date(a.published_at).toISOString().slice(0, 10) : null;
      await audit(actor.userId, "insights.article_published_at_changed", a.id, { from, to: it.date, revisedAt: it.revisedAt ?? null });
      out.push({ slug: it.slug, ok: true, from, to: it.date });
    } catch (e) {
      out.push({ slug: String(it.slug), ok: false, error: e instanceof Error ? e.message : "Failed" });
    }
  }
  return out;
}
