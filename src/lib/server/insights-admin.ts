/**
 * Editorial CMS operations that sit on top of the Insights foundation (insights.ts): workflow
 * permissions, check exceptions, archiving, duplication, revision restore and diff, taxonomy
 * merges, redirect validation, image header parsing and homepage curation.
 *
 * Access model: every /admin/insights page and /api/admin/insights route is behind pageAdmin /
 * apiAdmin, so only site administrators reach them today. ins_staff roles (editor, contributor)
 * are recorded and the permission matrix below is enforced by the API with the caller's role,
 * so opening the CMS to editorial staff later only needs a guard that admits ins_staff users
 * to /admin/insights/* (see docs in the team page). Other admin areas are unaffected.
 */
import { all, batch, first, run } from "./db";
import { audit, escapeHtml } from "./security";
import type { Segment } from "./insights-render";
import {
  getArticle, getArticleBySlug, InsightError, LIVE_STATUSES, parse, saveArticle, tagsFor, articlePageId,
  type ArticleInput, type ArticleRow, type InsightStatus,
} from "./insights";
import { CHECKS } from "./insights-checks";

// ---------------------------------------------------------------------------------------------
// Roles and workflow
// ---------------------------------------------------------------------------------------------

export type EditorialRole = "admin" | "editor" | "contributor";
export const STAFF_ROLES = ["editor", "contributor"] as const;

/** The pre-publication workflow, in order. Scheduled/published/update-required/archived are reached through actions. */
export const WORKFLOW: InsightStatus[] = ["idea", "planned", "draft", "fact-check", "review", "approved"];

export const ROLE_RIGHTS: Record<EditorialRole, string[]> = {
  admin: ["Everything, including slug changes, redirects, agent tokens, settings and the editorial team"],
  editor: ["Edit any article", "Move articles through every workflow status, including Approved", "Schedule, publish, mark update-required and archive", "Record check exceptions", "Curate the homepage, manage taxonomy, images, exercises and newsletter campaigns"],
  contributor: ["Create ideas and edit their own drafts", "Submit their drafts for fact-check and editorial review", "Upload images with licence details"],
};

/** Whether a role may move an article from one status to another through the workflow buttons. */
export function canTransition(role: EditorialRole, from: InsightStatus, to: InsightStatus): boolean {
  if (from === to) return false;
  if (to === "published" || to === "scheduled") return false; // only via publish/schedule actions
  if (to === "archived") return role !== "contributor";
  if (to === "update-required") return role !== "contributor" && from === "published";
  if (from === "published" || from === "update-required" || from === "archived" || from === "scheduled") {
    // Live/archived articles leave those states only through explicit actions (unpublish is not offered).
    if (from === "scheduled") return role !== "contributor" && WORKFLOW.includes(to);
    if (from === "archived") return role === "admin" && to === "draft";
    return false;
  }
  if (!WORKFLOW.includes(to)) return false;
  if (role === "contributor") return WORKFLOW.indexOf(to) <= WORKFLOW.indexOf("review") && WORKFLOW.indexOf(from) <= WORKFLOW.indexOf("review");
  return true;
}
export const canPublish = (role: EditorialRole) => role !== "contributor";

/** Change status through the workflow (never publish/schedule: those run the checks in publishArticle). */
export async function transition(articleId: string, to: InsightStatus, role: EditorialRole, actor: string, note?: string) {
  const a = await getArticle(articleId);
  if (!a) throw new InsightError("Article not found", 404);
  if (!canTransition(role, a.status, to)) throw new InsightError(`Moving from “${a.status}” to “${to}” is not allowed here.`, 403);
  if (a.status === "scheduled") await run("UPDATE ins_articles SET scheduled_at = NULL WHERE id = ?", a.id);
  return saveArticle(a.id, { status: to, revision_note: note || `Status: ${a.status} → ${to}` }, actor);
}

/** Mark a live article's latest save as a substantive update (the date readers see). Never used for trivial edits. */
export async function markSubstantiveUpdate(articleId: string, actor: string) {
  const a = await getArticle(articleId);
  if (!a || !LIVE_STATUSES.includes(a.status)) return;
  const t = Date.now();
  await run("UPDATE ins_articles SET substantive_update_at = ?, updated_at = ? WHERE id = ?", t, t, a.id);
  await run("UPDATE ins_revisions SET substantive = 1 WHERE article_id = ? AND revision = ?", a.id, a.revision);
  await audit(actor, "insights.substantive_update", a.id, { revision: a.revision });
}

// ---------------------------------------------------------------------------------------------
// Check exceptions
// ---------------------------------------------------------------------------------------------

/**
 * Checks that can never be excepted: URL integrity, metadata, rendering/accessibility, broken
 * interactive embeds, attribution accuracy, image rights and unresolved material conflicts are
 * always fixable and their failure would mislead readers or breach rights.
 */
export const NON_EXCEPTABLE = new Set(["slug", "metadata", "render", "embeds", "attribution", "images", "conflicts"]);
export const isExceptable = (checkId: string) => CHECKS.some((c) => c.id === checkId) && !NON_EXCEPTABLE.has(checkId);

export interface ExceptionMeta { by: string; byEmail?: string; at: number }
/** check_exceptions_json keeps `{checkId: reason}` (what runChecks reads) plus `_meta: {checkId: {by, at}}`. */
export function readExceptions(a: Pick<ArticleRow, "check_exceptions_json">) {
  const raw = parse<Record<string, unknown>>(a.check_exceptions_json, {});
  const meta = (raw._meta && typeof raw._meta === "object" ? raw._meta : {}) as Record<string, ExceptionMeta>;
  const reasons: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) if (k !== "_meta" && typeof v === "string") reasons[k] = v;
  return { reasons, meta };
}

export async function recordException(articleId: string, checkId: string, reason: string, actor: { id: string; email?: string }) {
  if (!isExceptable(checkId)) throw new InsightError("This check cannot be excepted; fix the underlying issue.");
  const r = reason.trim();
  if (r.length < 10) throw new InsightError("Give a reason of at least 10 characters explaining why the check is genuinely inapplicable.");
  const a = await getArticle(articleId);
  if (!a) throw new InsightError("Article not found", 404);
  const { reasons, meta } = readExceptions(a);
  reasons[checkId] = r.slice(0, 500);
  meta[checkId] = { by: actor.id, byEmail: actor.email, at: Date.now() };
  await run("UPDATE ins_articles SET check_exceptions_json = ?, updated_at = ? WHERE id = ?", JSON.stringify({ ...reasons, _meta: meta }), Date.now(), a.id);
  await audit(actor.id, "insights.check_exception", a.id, { check: checkId, reason: r });
}

export async function removeException(articleId: string, checkId: string, actorId: string) {
  const a = await getArticle(articleId);
  if (!a) throw new InsightError("Article not found", 404);
  const { reasons, meta } = readExceptions(a);
  delete reasons[checkId];
  delete meta[checkId];
  const out = Object.keys(reasons).length ? JSON.stringify({ ...reasons, _meta: meta }) : null;
  await run("UPDATE ins_articles SET check_exceptions_json = ?, updated_at = ? WHERE id = ?", out, Date.now(), a.id);
  await audit(actorId, "insights.check_exception_removed", a.id, { check: checkId });
}

// ---------------------------------------------------------------------------------------------
// Archive, duplicate, restore
// ---------------------------------------------------------------------------------------------

/** Curation slot listing slugs of archived articles that should answer 410 Gone (others answer 404). */
export const GONE_SLOT = "archived_gone";

export type ArchiveMode = { mode: "redirect"; to: string; approved: boolean } | { mode: "gone" } | { mode: "notfound" };

/** Archive an article. A live article needs an explicit choice: an approved redirect, 410 Gone or 404. Never redirects automatically. */
export async function archiveArticle(articleId: string, how: ArchiveMode, reason: string, actorId: string) {
  const a = await getArticle(articleId);
  if (!a) throw new InsightError("Article not found", 404);
  if (a.status === "archived") throw new InsightError("Already archived.");
  if (!reason.trim()) throw new InsightError("Give a reason for archiving.");
  if (how.mode === "redirect") {
    if (!how.approved) throw new InsightError("Tick the box to approve the redirect explicitly.");
    const check = await validateRedirect(a.slug, how.to, { archiving: true });
    if (check.error) throw new InsightError(check.error);
  }
  await saveArticle(a.id, { status: "archived", revision_note: `Archived: ${reason.trim()}`.slice(0, 300) }, actorId);
  if (how.mode === "redirect") {
    await run("INSERT OR REPLACE INTO ins_redirects (from_slug, to_slug, reason, approved_by, created_at) VALUES (?, ?, ?, ?, ?)", a.slug, how.to, `Archived: ${reason.trim()}`.slice(0, 300), actorId, Date.now());
    await run("UPDATE seo_pages SET status = 'redirected', updated_at = ? WHERE id = ?", Date.now(), articlePageId(a.id));
  }
  await setGone(a.slug, how.mode === "gone");
  await audit(actorId, "insights.archived", a.id, { slug: a.slug, wasLive: LIVE_STATUSES.includes(a.status), behaviour: how.mode, to: how.mode === "redirect" ? how.to : null, reason });
}

async function setGone(slug: string, gone: boolean) {
  const cur = await getCuration<{ slugs: string[] }>(GONE_SLOT, { slugs: [] });
  const set = new Set(cur.slugs);
  if (gone) set.add(slug); else set.delete(slug);
  await run("INSERT INTO ins_curation (slot, value_json, updated_by, updated_at) VALUES (?, ?, NULL, ?) ON CONFLICT(slot) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at", GONE_SLOT, JSON.stringify({ slugs: [...set] }), Date.now());
}

/** Restore an archived article to draft (admins only; any redirect from its slug must be removed first). */
export async function unarchive(articleId: string, actorId: string) {
  const a = await getArticle(articleId);
  if (!a || a.status !== "archived") throw new InsightError("Only archived articles can be restored.");
  if (await first("SELECT 1 FROM ins_redirects WHERE from_slug = ?", a.slug)) throw new InsightError("Remove the redirect from this article's slug first (Redirects).");
  await run("UPDATE ins_articles SET archived_at = NULL WHERE id = ?", a.id);
  await saveArticle(a.id, { status: "draft", revision_note: "Restored from archive to draft" }, actorId);
  await setGone(a.slug, false);
}

/** Fields of a row that make up its editable content (used for duplicate and restore). */
export function inputFromRow(r: ArticleRow & { tags?: string[] }): ArticleInput {
  return {
    title: r.title, dek: r.dek, body_md: r.body_md, format: r.format, category_id: r.category_id, series_id: r.series_id,
    author_ids: parse(r.author_ids_json, ["editorial-team"]), reviewer_ids: parse(r.reviewer_ids_json, []),
    featured_image_id: r.featured_image_id, hero_layout: r.hero_layout, seo_title: r.seo_title, seo_description: r.seo_description,
    og_image_id: r.og_image_id, noindex: !!r.noindex, takeaways: parse(r.takeaways_json, []), sources: parse(r.sources_json, []),
    jurisdictions: parse(r.jurisdictions_json, []), competencies: parse(r.competencies_json, []), modules: parse(r.modules_json, []),
    products: parse(r.products_json, []), related_overrides: parse(r.related_overrides_json, []), sponsor: parse(r.sponsor_json, null),
    research: parse(r.research_json, null), interview: parse(r.interview_json, null), review_interval_days: r.review_interval_days,
    ...(r.tags ? { tags: r.tags } : {}),
  };
}

export async function duplicateArticle(articleId: string, actorId: string) {
  const a = await getArticle(articleId);
  if (!a) throw new InsightError("Article not found", 404);
  const tags = (await tagsFor(a.id)).filter((t) => t.status === "active").map((t) => t.id);
  let slug = `${a.slug}-copy`.slice(0, 85);
  for (let i = 2; await getArticleBySlug(slug); i++) slug = `${a.slug.slice(0, 80)}-copy-${i}`;
  const input = inputFromRow({ ...a, tags });
  // The copy is a fresh draft: no check exceptions, preview token, dates or redirects are carried over.
  const copy = await saveArticle(null, { ...input, slug, title: `Copy of ${a.title}`.slice(0, 200), status: "draft", revision_note: `Duplicated from ${a.slug}` }, actorId);
  await audit(actorId, "insights.duplicated", copy.id, { from: a.id });
  return copy;
}

export async function getRevision(revId: string) {
  return first<{ id: string; article_id: string; revision: number; snapshot_json: string; substantive: number; note: string | null; actor: string | null; created_at: number }>(
    "SELECT * FROM ins_revisions WHERE id = ?", revId);
}

/** Restore a revision's content as a new revision. Slug, status and dates are never rolled back. */
export async function restoreRevision(articleId: string, revId: string, actorId: string) {
  const rev = await getRevision(revId);
  if (!rev || rev.article_id !== articleId) throw new InsightError("Revision not found", 404);
  const snap = parse<ArticleRow & { tags?: string[] }>(rev.snapshot_json, null as never);
  if (!snap) throw new InsightError("Revision snapshot unreadable");
  const live = await all<{ id: string }>("SELECT id FROM ins_tags WHERE status != 'archived'");
  const okTags = new Set(live.map((t) => t.id));
  const input = inputFromRow({ ...snap, tags: (snap.tags ?? []).filter((t) => okTags.has(t)) });
  const saved = await saveArticle(articleId, { ...input, revision_note: `Restored content of revision ${rev.revision}` }, actorId);
  await audit(actorId, "insights.revision_restored", articleId, { from: rev.revision, to: saved.revision });
  return saved;
}

// ---------------------------------------------------------------------------------------------
// Line diff (LCS over lines, with common prefix/suffix trimmed)
// ---------------------------------------------------------------------------------------------

export type DiffLine = { op: " " | "+" | "-"; text: string };

export function lineDiff(before: string, after: string, maxCells = 4_000_000): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf);
  const B = b.slice(pre, b.length - suf);
  const out: DiffLine[] = a.slice(0, pre).map((text) => ({ op: " ", text }));
  if (A.length * B.length > maxCells) {
    out.push(...A.map((text) => ({ op: "-" as const, text })), ...B.map((text) => ({ op: "+" as const, text })));
  } else {
    const n = A.length, m = B.length;
    const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { out.push({ op: " ", text: A[i] }); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) { out.push({ op: "-", text: A[i] }); i++; }
      else { out.push({ op: "+", text: B[j] }); j++; }
    }
    while (i < n) out.push({ op: "-", text: A[i++] });
    while (j < m) out.push({ op: "+", text: B[j++] });
  }
  out.push(...a.slice(a.length - suf).map((text) => ({ op: " " as const, text })));
  return out;
}

/** Collapse unchanged runs longer than 2*context into a marker, for display. */
export function compactDiff(d: DiffLine[], context = 3): (DiffLine | { op: "…"; text: string })[] {
  const out: (DiffLine | { op: "…"; text: string })[] = [];
  const changed = d.map((x) => x.op !== " ");
  for (let i = 0; i < d.length; i++) {
    if (d[i].op !== " ") { out.push(d[i]); continue; }
    let near = false;
    for (let k = Math.max(0, i - context); k <= Math.min(d.length - 1, i + context); k++) if (changed[k]) { near = true; break; }
    if (near) out.push(d[i]);
    else if (out.length === 0 || out[out.length - 1].op !== "…") out.push({ op: "…", text: "" });
  }
  return out;
}

/** Field-level comparison of two snapshots (metadata other than the body). */
export function fieldChanges(before: Record<string, unknown>, after: Record<string, unknown>): { field: string; before: string; after: string }[] {
  const skip = new Set(["body_md", "revision", "updated_at", "created_at", "word_count", "reading_minutes", "preview_token", "check_exceptions_json"]);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !skip.has(k)).sort();
  const s = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v));
  return keys.filter((k) => s(before[k]) !== s(after[k])).map((k) => ({ field: k, before: s(before[k]), after: s(after[k]) }));
}

// ---------------------------------------------------------------------------------------------
// Taxonomy
// ---------------------------------------------------------------------------------------------

/** Merge a tag into another: re-point article tags, then mark the source merged (it stays as an alias). */
export async function mergeTag(fromId: string, intoId: string, actorId: string) {
  if (fromId === intoId) throw new InsightError("Choose a different tag to merge into.");
  const from = await first<{ id: string; status: string }>("SELECT id, status FROM ins_tags WHERE id = ?", fromId);
  const into = await first<{ id: string; status: string }>("SELECT id, status FROM ins_tags WHERE id = ?", intoId);
  if (!from || !into) throw new InsightError("Tag not found", 404);
  if (from.status === "merged") throw new InsightError("That tag has already been merged.");
  if (into.status !== "active") throw new InsightError("Merge into an active tag.");
  const moved = await first<{ n: number }>("SELECT COUNT(*) AS n FROM ins_article_tags WHERE tag_id = ?", fromId);
  const t = Date.now();
  await batch([
    ["INSERT OR IGNORE INTO ins_article_tags (article_id, tag_id) SELECT article_id, ? FROM ins_article_tags WHERE tag_id = ?", intoId, fromId],
    ["DELETE FROM ins_article_tags WHERE tag_id = ?", fromId],
    ["UPDATE ins_tags SET status = 'merged', merged_into = ?, updated_at = ? WHERE id = ?", intoId, t, fromId],
    // Earlier aliases of the merged tag now resolve directly to the target (no alias chains).
    ["UPDATE ins_tags SET merged_into = ?, updated_at = ? WHERE status = 'merged' AND merged_into = ?", intoId, t, fromId],
  ]);
  await audit(actorId, "insights.tag_merged", fromId, { into: intoId, articles: moved?.n ?? 0 });
  return moved?.n ?? 0;
}

// ---------------------------------------------------------------------------------------------
// Redirects
// ---------------------------------------------------------------------------------------------

/**
 * Validate a proposed redirect /insights/<from> → /insights/<to>. Refuses loops, chains (points
 * at the final target instead) and redirects that would hide a live article.
 */
export async function validateRedirect(from: string, to: string, opts: { archiving?: boolean } = {}): Promise<{ error?: string; warning?: string }> {
  if (!from || !to) return { error: "Both slugs are required." };
  if (from === to) return { error: "A redirect cannot point to itself." };
  const src = await getArticleBySlug(from);
  if (src && !opts.archiving && src.status !== "archived") return { error: `/insights/${from} is an existing ${src.status} article. Archive it (choosing the redirect there) instead.` };
  const target = await getArticleBySlug(to);
  const onward = await first<{ to_slug: string }>("SELECT to_slug FROM ins_redirects WHERE from_slug = ?", to);
  if (onward) {
    // Walk the chain to detect a loop and suggest the final target.
    const seen = new Set([from, to]);
    let cur = onward.to_slug;
    for (let i = 0; i < 20; i++) {
      if (seen.has(cur)) return { error: `That would create a redirect loop (${[...seen, cur].join(" → ")}).` };
      seen.add(cur);
      const nx = await first<{ to_slug: string }>("SELECT to_slug FROM ins_redirects WHERE from_slug = ?", cur);
      if (!nx) break;
      cur = nx.to_slug;
    }
    return { error: `/insights/${to} itself redirects; point to the final destination /insights/${cur} instead to avoid a chain.` };
  }
  if (!target) return { error: `No article uses the slug “${to}”.` };
  if (!LIVE_STATUSES.includes(target.status)) return { warning: `The destination is not published yet (${target.status}); the redirect will lead to a 404 until it is.` };
  // Incoming redirects to `from` would become chains: they are collapsed when saved.
  return {};
}

export async function addRedirect(from: string, to: string, reason: string, approved: boolean, actorId: string) {
  if (!approved) throw new InsightError("Tick the box to approve this permanent redirect.");
  if (reason.trim().length < 5) throw new InsightError("Give a reason for the redirect.");
  const v = await validateRedirect(from, to);
  if (v.error) throw new InsightError(v.error);
  const t = Date.now();
  await batch([
    ["INSERT OR REPLACE INTO ins_redirects (from_slug, to_slug, reason, approved_by, created_at) VALUES (?, ?, ?, ?, ?)", from, to, reason.trim().slice(0, 300), actorId, t],
    ["UPDATE ins_redirects SET to_slug = ? WHERE to_slug = ?", to, from],
  ]);
  await audit(actorId, "insights.redirect_added", from, { to, reason });
  return v.warning ?? null;
}

export async function removeRedirect(from: string, reason: string, actorId: string) {
  const r = await first<{ to_slug: string }>("SELECT to_slug FROM ins_redirects WHERE from_slug = ?", from);
  if (!r) throw new InsightError("Redirect not found", 404);
  await run("DELETE FROM ins_redirects WHERE from_slug = ?", from);
  await audit(actorId, "insights.redirect_removed", from, { to: r.to_slug, reason });
}

/** Redirects whose destination is itself a redirect or is not a live article (for the redirects page). */
export async function redirectProblems() {
  const rows = await all<{ from_slug: string; to_slug: string; chained: number; status: string | null }>(
    `SELECT r.from_slug, r.to_slug, EXISTS (SELECT 1 FROM ins_redirects x WHERE x.from_slug = r.to_slug) AS chained, a.status
     FROM ins_redirects r LEFT JOIN ins_articles a ON a.slug = r.to_slug`);
  const m = new Map<string, string>();
  for (const r of rows) {
    if (r.chained) m.set(r.from_slug, "Chain: the destination redirects again");
    else if (!r.status) m.set(r.from_slug, "Destination article not found");
    else if (!LIVE_STATUSES.includes(r.status as InsightStatus)) m.set(r.from_slug, `Destination is ${r.status}`);
  }
  return m;
}

// ---------------------------------------------------------------------------------------------
// Images: header parsing (dimensions decided from the bytes, never the client's claim)
// ---------------------------------------------------------------------------------------------

export interface ImageInfo { mime: "image/png" | "image/jpeg" | "image/webp"; width: number; height: number }

export function isSvgLike(b: Uint8Array): boolean {
  const head = new TextDecoder().decode(b.slice(0, 512)).replace(/^\uFEFF/, "").trimStart().toLowerCase();
  return head.startsWith("<svg") || head.startsWith("<?xml") || head.includes("<svg");
}

export function imageInfo(b: Uint8Array): ImageInfo | null {
  // PNG: signature, then IHDR chunk with big-endian width/height at bytes 16..23.
  if (b.length >= 24 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) {
    if (String.fromCharCode(b[12], b[13], b[14], b[15]) !== "IHDR") return null;
    const w = ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0;
    const h = ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0;
    return w && h ? { mime: "image/png", width: w, height: h } : null;
  }
  // JPEG: walk the marker segments to the first SOFn frame header.
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = (b[i + 2] << 8) | b[i + 3];
      if (len < 2) return null;
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        const h = (b[i + 5] << 8) | b[i + 6];
        const w = (b[i + 7] << 8) | b[i + 8];
        return w && h ? { mime: "image/jpeg", width: w, height: h } : null;
      }
      if (marker === 0xda || marker === 0xd9) return null; // start of scan / end: no frame header found
      i += 2 + len;
    }
    return null;
  }
  // WebP: RIFF container with VP8 (lossy), VP8L (lossless) or VP8X (extended) chunk.
  if (b.length >= 30 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") {
    const chunk = String.fromCharCode(...b.slice(12, 16));
    if (chunk === "VP8 ") {
      if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
      const w = ((b[27] << 8) | b[26]) & 0x3fff;
      const h = ((b[29] << 8) | b[28]) & 0x3fff;
      return w && h ? { mime: "image/webp", width: w, height: h } : null;
    }
    if (chunk === "VP8L") {
      if (b[20] !== 0x2f) return null;
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { mime: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8X") {
      const w = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
      const h = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
      return { mime: "image/webp", width: w, height: h };
    }
  }
  return null;
}

export const IMAGE_SOURCES = ["original", "academy-screenshot", "licensed", "contributor"] as const;
export const imageKey = (id: string) => `insights/${id}`;

// ---------------------------------------------------------------------------------------------
// Homepage curation
// ---------------------------------------------------------------------------------------------

/**
 * Slots read by the public homepage. Shapes:
 *   featured, editors_picks, showcase → {"ids": ["<article id>", ...]} (ordered)
 *   homepage_layout → {"layout": "magazine" | "lead-grid"}
 */
export const CURATION_SLOTS = {
  featured: { label: "Featured", max: 5, hint: "Lead stories, in order. The first is the lead." },
  editors_picks: { label: "Editors' picks", max: 6, hint: "A curated shelf of articles worth reading." },
  showcase: { label: "Interactive showcase", max: 6, hint: "Articles with interactive exercises or tools." },
} as const;
export type ListSlot = keyof typeof CURATION_SLOTS;
export const HOMEPAGE_LAYOUTS = ["magazine", "lead-grid"] as const;

export async function getCuration<T>(slot: string, fallback: T): Promise<T> {
  const r = await first<{ value_json: string }>("SELECT value_json FROM ins_curation WHERE slot = ?", slot);
  return parse<T>(r?.value_json, fallback);
}

export async function saveCurationList(slot: ListSlot, ids: string[], actorId: string) {
  const max = CURATION_SLOTS[slot].max;
  const clean = [...new Set(ids.map((x) => x.trim()).filter(Boolean))];
  if (clean.length > max) throw new InsightError(`${CURATION_SLOTS[slot].label} holds at most ${max} articles.`);
  if (clean.length) {
    const rows = await all<{ id: string; status: string }>(`SELECT id, status FROM ins_articles WHERE id IN (${clean.map(() => "?").join(",")})`, ...clean);
    for (const id of clean) {
      const r = rows.find((x) => x.id === id);
      if (!r) throw new InsightError(`Unknown article: ${id}`);
      if (!LIVE_STATUSES.includes(r.status as InsightStatus) && r.status !== "scheduled") throw new InsightError(`Only published or scheduled articles can be curated (${id} is ${r.status}).`);
    }
  }
  await run("INSERT INTO ins_curation (slot, value_json, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(slot) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
    slot, JSON.stringify({ ids: clean }), actorId, Date.now());
  await audit(actorId, "insights.curation_saved", slot, { ids: clean });
}

export async function saveLayout(layout: string, actorId: string) {
  if (!(HOMEPAGE_LAYOUTS as readonly string[]).includes(layout)) throw new InsightError("Unknown layout");
  await run("INSERT INTO ins_curation (slot, value_json, updated_by, updated_at) VALUES ('homepage_layout', ?, ?, ?) ON CONFLICT(slot) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
    JSON.stringify({ layout }), actorId, Date.now());
  await audit(actorId, "insights.curation_saved", "homepage_layout", { layout });
}

// ---------------------------------------------------------------------------------------------
// Dates (Europe/London)
// ---------------------------------------------------------------------------------------------

const partsFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "YYYY-MM-DDTHH:mm" for a datetime-local input showing London time. */
export function toLondonInput(ts: number | null | undefined): string {
  if (!ts) return "";
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Parse a datetime-local value as Europe/London wall-clock time. */
export function fromLondonInput(v: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // London is UTC+0 or UTC+1: pick the offset whose formatted wall time matches.
  for (const off of [0, -3_600_000]) {
    const ts = guess + off;
    if (toLondonInput(ts) === v.trim()) return ts;
  }
  return guess;
}

// ---------------------------------------------------------------------------------------------
// CMS preview: rendered segments to HTML (embeds shown as labelled placeholders)
// ---------------------------------------------------------------------------------------------

export function segmentsToAdminHtml(segments: Segment[]): string {
  const box = (label: string, body = "") => `<div class="ins-embed"><span class="ins-embed-k">${escapeHtml(label)}</span>${body}</div>`;
  return segments.map((s) => {
    if (s.type === "html") return s.html;
    switch (s.kind) {
      case "figure": return `<figure class="ins-fig"><img src="/api/admin/insights/images?id=${encodeURIComponent(s.id)}" alt="${escapeHtml(s.alt ?? "")}" loading="lazy" />${s.caption ? `<figcaption>${escapeHtml(s.caption)}</figcaption>` : ""}</figure>`;
      case "exercise": return box(`Interactive exercise: ${s.id}`, `<p>Readers answer this exercise in the article; answers are marked on the server.</p>`);
      case "diagram": return box(`Diagram: ${s.id}`);
      case "cta": return box(`Call to action: ${s.id}`);
      case "newsletter": return box("ALA Briefing sign-up");
      case "chart": return box(`Chart${s.data?.title ? `: ${s.data.title}` : ""}`, s.error ? `<p class="ins-bad">${escapeHtml(s.error)}</p>` : s.data ? `<p>${s.data.series.map((x) => `${escapeHtml(x.name)} (${x.values.length} values)`).join("; ")}</p>` : "");
      case "timeline": return box("Timeline", `<ol>${s.items.map((i) => `<li><strong>${escapeHtml(i.when)}</strong> ${escapeHtml(i.title)}</li>`).join("")}</ol>`);
      case "process": return box("Process", `<ol>${s.steps.map((i) => `<li>${escapeHtml(i.title)}</li>`).join("")}</ol>`);
      case "document": return box("Annotated document", `<pre>${escapeHtml(s.lines.slice(0, 12).join("\n"))}</pre>`);
      case "qa": return box("Questions and answers", `<dl>${s.pairs.map((p) => `<dt>${escapeHtml(p.q)}</dt>`).join("")}</dl>`);
    }
    return "";
  }).join("\n");
}
