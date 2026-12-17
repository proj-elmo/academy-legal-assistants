import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { newId } from "~/lib/server/crypto";
import { parse, recordSeoChange, saveArticle, SEARCH_INTENTS, staticPageId, updateSeoPage, validSlug, type SeoPageRow } from "~/lib/server/insights";
import { slugify } from "~/lib/server/insights-render";
import { applyAmendment, approveAmendment, computeRecommendations, crawlStatic, rejectAmendment, setRecStatus } from "~/lib/server/seo-links";
import { decideConflict, runAudit, runConflictScan, setFindingStatus } from "~/lib/server/seo-audit";
import { normPath, PAGE_TYPES, syncArticleRegistry, updateCluster } from "~/lib/server/seo-registry";
import { overlapReport } from "~/lib/server/seo-overlap";
import { rollupDay } from "~/lib/server/insights-analytics";
import { addDaysToDay, londonDay } from "~/lib/server/time";

const list = (v: unknown) => JSON.stringify(String(v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 60));

/** Form actions for the SEO intelligence dashboards. Every decision is audited; nothing destructive happens automatically. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const back = "/admin/insights/seo";
  const done = (m: string, k: "ok" | "bad" | "info" = "ok") => backTo(ctx, b, m, k, back);
  try {
    switch (b.action) {
      case "audit": {
        const r = await runAudit();
        await audit(me.id, "seo.audit_run", null, r, ctx.request);
        return done(`Audit complete: ${r.current} current finding(s), ${r.opened} new or reopened, ${r.resolved} resolved.${r.notes.length ? " " + r.notes[0] : ""}`);
      }
      case "recs": {
        const r = await computeRecommendations();
        await audit(me.id, "seo.recs_recomputed", null, r, ctx.request);
        return done(`Recommendations: ${r.created} new, ${r.updated} refreshed, ${r.stale} stale, ${r.implemented} implemented (${r.pages} pages).`);
      }
      case "conflicts-scan": {
        const r = await runConflictScan();
        await audit(me.id, "seo.conflict_scan", null, r, ctx.request);
        return done(`Conflict scan: ${r.scanned} of ${r.of} pages, ${r.created} new, ${r.reopened} reopened.`);
      }
      case "rollup": {
        const today = londonDay();
        for (let i = 0; i < 7; i++) await rollupDay(addDaysToDay(today, -i));
        await audit(me.id, "insights.analytics_rollup", null, { days: 7 }, ctx.request);
        return done("Analytics rolled up for the last 7 days.");
      }
      case "crawl": {
        const r = await crawlStatic(ctx.url.origin, { limit: 40, timeoutMs: 4000, budgetMs: 20_000, headers: { cookie: "" } });
        const okN = r.filter((x) => x.status === 200).length;
        await audit(me.id, "seo.crawl_now", null, { pages: r.length, ok: okN }, ctx.request);
        return done(okN ? `Crawled ${okN} of ${r.length} static pages (${r.reduce((a, x) => a + x.links, 0)} links recorded).` : `The Worker could not fetch its own pages (${r[0]?.status ?? "no pages"}). Use the CLI: node scripts/insights-cli.mjs crawl`, okN ? "ok" : "bad");
      }
      case "rec-accept": case "rec-reject": {
        await setRecStatus(str(b.id, "Recommendation", 400, true), b.action === "rec-accept" ? "accepted" : "rejected", me.id);
        return done(b.action === "rec-accept" ? "Recommendation accepted. Add the link in the editor, or propose an amendment." : "Recommendation rejected; it will not be suggested again.");
      }
      case "amend-approve": await approveAmendment(str(b.id, "Amendment", 80, true), me.id); return done("Amendment approved. Apply it to create a new revision.");
      case "amend-apply": await applyAmendment(str(b.id, "Amendment", 80, true), me.id); return done("Amendment applied as a new revision.");
      case "amend-reject": await rejectAmendment(str(b.id, "Amendment", 80, true), me.id, str(b.note, "Note", 200)); return done("Amendment rejected.");
      case "conflict": {
        const status = String(b.status);
        if (!["accepted-difference", "actioned", "dismissed", "open"].includes(status)) throw new Invalid("Unknown decision.");
        const note = str(b.note, "Note", 1000);
        if (status !== "open" && note.length < 3) throw new Invalid("Add a short note explaining the decision.");
        await decideConflict(str(b.id, "Conflict", 400, true), status as "dismissed", note, me.id);
        return done(`Conflict marked ${status}.`);
      }
      case "finding-dismiss": case "finding-reopen":
        await setFindingStatus(str(b.id, "Finding", 400, true), b.action === "finding-dismiss" ? "dismissed" : "open", me.id);
        return done(b.action === "finding-dismiss" ? "Finding dismissed." : "Finding reopened.");
      case "registry-update": {
        const id = str(b.id, "Page", 400, true);
        const cur = await first<SeoPageRow>("SELECT * FROM seo_pages WHERE id = ?", id);
        if (!cur) throw new Invalid("Page not found.");
        const intent = str(b.primary_intent, "Intent", 40);
        if (intent && !(SEARCH_INTENTS as readonly string[]).includes(intent)) throw new Invalid("Unknown intent.");
        const cluster = str(b.cluster_id, "Cluster", 80);
        if (cluster && !(await first("SELECT 1 FROM seo_clusters WHERE id = ?", cluster))) throw new Invalid("Unknown cluster.");
        const corner = str(b.cornerstone_page_id, "Cornerstone", 400);
        if (corner && !(await first("SELECT 1 FROM seo_pages WHERE id = ?", corner))) throw new Invalid("Unknown cornerstone page.");
        const type = str(b.page_type, "Page type", 40);
        const patch: Partial<SeoPageRow> = {
          primary_topic: str(b.primary_topic, "Topic", 200) || null, primary_intent: intent || null, primary_query: str(b.primary_query, "Query", 200) || null,
          related_queries_json: list(b.related_queries), entities_json: list(b.entities), audience: str(b.audience, "Audience", 500) || null,
          cluster_id: cluster || null, cornerstone_page_id: corner && corner !== id ? corner : null, is_cornerstone: b.is_cornerstone ? 1 : 0,
          purpose: str(b.purpose, "Purpose", 40) || null, products_json: list(b.products), scope: str(b.scope, "Scope", 2000) || null, exclusions: str(b.exclusions, "Exclusions", 2000) || null,
        };
        if (type && (PAGE_TYPES as readonly string[]).includes(type) && cur.source !== "article") patch.page_type = type;
        if (cur.source !== "article") patch.title = str(b.title, "Title", 200, true);
        if (b.reviewed) patch.last_review_at = Date.now();
        // Unchanged JSON lists should not create history noise.
        for (const k of ["related_queries_json", "entities_json", "products_json"] as const) if (JSON.stringify(parse(cur[k], [])) === patch[k]) delete patch[k];
        for (const k of Object.keys(patch) as (keyof SeoPageRow)[]) if (String(cur[k] ?? "") === String(patch[k] ?? "")) delete patch[k];
        await updateSeoPage(id, patch, me.id);
        await audit(me.id, "seo.registry_updated", id, { fields: Object.keys(patch) }, ctx.request);
        return done(Object.keys(patch).length ? `Saved ${Object.keys(patch).length} field(s) for ${cur.url}; history recorded.` : "No changes.", Object.keys(patch).length ? "ok" : "info");
      }
      case "registry-add": {
        const url = normPath(str(b.url, "URL", 300, true));
        const title = str(b.title, "Title", 200, true);
        const query = str(b.primary_query, "Primary query", 200);
        const intent = str(b.primary_intent, "Intent", 40) || "informational";
        const cluster = str(b.cluster_id, "Cluster", 80) || null;
        if (await first("SELECT 1 FROM seo_pages WHERE url = ?", url)) throw new Invalid("That URL is already in the registry.");
        if (url.startsWith("/insights/")) {
          const slug = url.slice(10);
          const err = validSlug(slug);
          if (err) throw new Invalid(err);
          const a = await saveArticle(null, { slug, title, status: "idea", revision_note: "Planned page added in the registry" }, me.id);
          await syncArticleRegistry(a.id, { cluster, primaryQuery: query || undefined, primaryIntent: intent }, `user:${me.id}`);
          return done(`Planned article ${url} added (status: idea).`);
        }
        const type = (PAGE_TYPES as readonly string[]).includes(String(b.page_type)) ? String(b.page_type) : "educational";
        const id = staticPageId(url);
        const t = Date.now();
        await run(`INSERT INTO seo_pages (id, url, title, page_type, source, primary_intent, primary_query, cluster_id, status, indexable, created_at, updated_at) VALUES (?, ?, ?, ?, 'planned', ?, ?, ?, 'planned', 1, ?, ?)`,
          id, url, title, type, intent, query || null, cluster, t, t);
        await recordSeoChange(id, "created", null, url, me.id);
        await audit(me.id, "seo.planned_page_added", id, { url, title }, ctx.request);
        return done(`Planned page ${url} added.`);
      }
      case "brief-from-opportunity": {
        const title = str(b.title, "Working title", 200, true);
        const query = str(b.primary_query, "Primary query", 200, true);
        const cluster = str(b.cluster_id, "Cluster", 80) || null;
        const question = str(b.question, "Question", 300);
        const slug = slugify(str(b.slug, "Slug", 90) || title).slice(0, 80);
        const err = validSlug(slug);
        if (err) throw new Invalid(err);
        const hits = await overlapReport({ title, primaryQuery: query, intent: "informational", clusterId: cluster });
        const high = hits.filter((h) => h.level === "high");
        if (high.length && !b.confirm) throw new Invalid(`Potential overlap with ${high.map((h) => h.url).join(", ")} (${high[0].recommendation}). Expand that page instead, or tick "Create anyway" after reviewing.`);
        const cl = cluster ? await first<{ entities_json: string | null; cornerstone_page_id: string | null }>("SELECT entities_json, cornerstone_page_id FROM seo_clusters WHERE id = ?", cluster) : null;
        const a = await saveArticle(null, { slug, title, status: "idea", revision_note: "Created from an SEO opportunity" }, me.id);
        await syncArticleRegistry(a.id, { cluster, primaryQuery: query, primaryIntent: "informational" }, `user:${me.id}`);
        const brief = {
          title, slug, primaryIntent: "informational", primaryTopic: title, primaryQuery: query, relatedQueries: [], supportingQuestions: question ? [question] : [],
          entities: parse<string[]>(cl?.entities_json, []).slice(0, 12), audience: "", knowledgeLevel: "", angle: "", coverage: [], exclusions: [],
          cornerstone: cl?.cornerstone_page_id ?? null, overlapNotes: hits.slice(0, 3).map((h) => `${h.url} (${h.level}, ${h.recommendation})`).join("; ") || "No significant overlap found.",
        };
        const t = Date.now();
        await run("INSERT INTO ins_briefs (id, article_id, proposed_slug, brief_json, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)", newId("brf_"), a.id, slug, JSON.stringify(brief), me.id, t, t);
        await audit(me.id, "seo.brief_from_opportunity", a.id, { slug, query, cluster }, ctx.request);
        return backTo(ctx, { _back: `/admin/insights/seo/opportunities` }, `Brief and idea created for /insights/${slug}. Complete the brief in the editor.`, "ok", back);
      }
      case "cluster-update": {
        const id = str(b.id, "Cluster", 80, true);
        const corner = str(b.cornerstone_page_id, "Cornerstone", 400);
        if (corner && !(await first("SELECT 1 FROM seo_pages WHERE id = ?", corner))) throw new Invalid("Unknown cornerstone page.");
        await updateCluster(id, { cornerstone_page_id: corner || null, questions_json: b.questions !== undefined ? JSON.stringify(String(b.questions).split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 80)) : undefined }, me.id);
        if (corner && corner.startsWith("article:")) await updateSeoPage(corner, { is_cornerstone: 1, cluster_id: id, cornerstone_page_id: null }, me.id);
        await audit(me.id, "seo.cluster_updated", id, { cornerstone: corner || null }, ctx.request);
        return done("Cluster updated.");
      }
    }
    throw new Invalid("Unknown action.");
  } catch (e) {
    return done(e instanceof Error ? e.message : "Failed.", "bad");
  }
};
