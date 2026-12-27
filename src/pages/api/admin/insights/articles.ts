import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { all, first, run } from "~/lib/server/db";
import { newId } from "~/lib/server/crypto";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, intIn, str, asList } from "~/lib/server/admin";
import {
  AGENT_SCOPES, PRODUCT_KEYS, SEARCH_INTENTS, INSIGHT_STATUSES, InsightError, LIVE_STATUSES, articlePageId, changeSlug, ensurePreviewToken,
  getArticle, saveArticle, updateSeoPage, validSlug, type ArticleInput, type InsightStatus, type Source, type Sponsor,
} from "~/lib/server/insights";
import { publishArticle, publishBatch } from "~/lib/server/insights-checks";
import type { Actor } from "~/lib/server/agent-auth";
import {
  archiveArticle, duplicateArticle, fromLondonInput, markSubstantiveUpdate, recordException, removeException, restoreRevision, transition, unarchive,
  type ArchiveMode,
} from "~/lib/server/insights-admin";

const lines = (v: unknown, max = 40) => String(v ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, max);
const commas = (v: unknown, max = 30) => String(v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, max);
const HOST = /^(?=.{3,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/;

function parseJsonField(v: unknown, label: string): unknown {
  const s = String(v ?? "").trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch { throw new Invalid(`${label} is not valid JSON.`); }
}

/** Build an ArticleInput from the editor form. */
function articleInput(b: Record<string, any>, liveSlugLocked: boolean): ArticleInput {
  const input: ArticleInput = {
    title: str(b.title, "Title", 200, true),
    dek: str(b.dek, "Standfirst", 400) || null,
    body_md: String(b.body_md ?? "").replace(/\r\n/g, "\n").slice(0, 150_000),
    format: str(b.format, "Format", 40) || "article",
    category_id: str(b.category_id, "Category", 60) || null,
    series_id: str(b.series_id, "Series", 60) || null,
    author_ids: asList(b.author_ids).filter(Boolean),
    reviewer_ids: asList(b.reviewer_ids).filter(Boolean),
    featured_image_id: str(b.featured_image_id, "Featured image", 60) || null,
    og_image_id: str(b.og_image_id, "Social image", 60) || null,
    hero_layout: str(b.hero_layout, "Hero layout", 30) || null,
    seo_title: str(b.seo_title, "SEO title", 120) || null,
    seo_description: str(b.seo_description, "SEO description", 300) || null,
    noindex: b.noindex === "1",
    takeaways: lines(b.takeaways, 8).map((x) => x.slice(0, 300)),
    jurisdictions: commas(b.jurisdictions, 10),
    competencies: asList(b.competencies).filter(Boolean),
    modules: asList(b.modules).filter(Boolean),
    products: asList(b.products).filter((p) => (PRODUCT_KEYS as readonly string[]).includes(p)),
    related_overrides: lines(b.related_overrides, 6),
    tags: asList(b.tags).filter(Boolean),
    review_interval_days: b.review_interval_days === "" || b.review_interval_days === undefined ? null : intIn(b.review_interval_days, "Review interval", 0, 1095),
    research: parseJsonField(b.research_json, "Research extras"),
    interview: parseJsonField(b.interview_json, "Interview extras"),
    revision_note: str(b.revision_note, "Revision note", 300) || undefined,
    substantive: b.substantive === "1",
  };
  if (!input.author_ids!.length) input.author_ids = ["editorial-team"];
  for (const s of input.related_overrides!) if (validSlug(s)) throw new Invalid(`Related article “${s}” is not a valid slug.`);
  if (!liveSlugLocked && b.slug !== undefined) input.slug = str(b.slug, "Slug", 90, true);

  // Sources: parallel arrays from the sources editor; blank rows are ignored.
  const titles = asList(b.src_title), pubs = asList(b.src_publisher), urls = asList(b.src_url), acc = asList(b.src_accessed), notes = asList(b.src_note);
  const sources: Source[] = [];
  titles.forEach((t, i) => {
    const title = t.trim();
    const url = (urls[i] ?? "").trim();
    if (!title && !url) return;
    if (!title) throw new Invalid(`Source ${i + 1} needs a title.`);
    if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw new Invalid(`Source “${title}”: the URL must start with https:// or http://.`);
    const accessed = (acc[i] ?? "").trim();
    if (accessed && !/^\d{4}-\d{2}-\d{2}$/.test(accessed)) throw new Invalid(`Source “${title}”: the accessed date must be YYYY-MM-DD.`);
    sources.push({ id: `s${sources.length + 1}`, title: title.slice(0, 300), publisher: (pubs[i] ?? "").trim().slice(0, 200) || undefined, url: url || undefined, accessed: accessed || undefined, note: (notes[i] ?? "").trim().slice(0, 300) || undefined });
  });
  input.sources = sources;

  // Sponsorship / partner disclosure.
  const sponsorName = str(b.sponsor_name, "Sponsor name", 120);
  if (sponsorName) {
    const kind = ["sponsored", "partner", "institutional"].includes(String(b.sponsor_kind)) ? (String(b.sponsor_kind) as Sponsor["kind"]) : "sponsored";
    const disclosure = str(b.sponsor_disclosure, "Disclosure text", 600);
    if (disclosure.length < 20) throw new Invalid("A sponsored or partner article needs a clear disclosure statement (at least 20 characters).");
    const hosts = commas(b.sponsor_hosts, 20).map((h) => h.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""));
    for (const h of hosts) if (!HOST.test(h)) throw new Invalid(`“${h}” is not a valid host name.`);
    input.sponsor = { name: sponsorName, kind, disclosure, hosts };
  } else input.sponsor = null;
  return input;
}

function adminActor(me: { id: string; name: string }): Actor {
  return { ref: `user:${me.id}`, userId: me.id, agentId: null, name: me.name, scopes: new Set(AGENT_SCOPES), isAdmin: true };
}

/** Editorial article actions from the CMS (all forms post here and are redirected back with a flash). */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const id = String(b.id ?? "");
  const editor = (anchor = "") => `/admin/insights/articles/${id}${anchor}`;
  b._back = b._back && String(b._back).startsWith("/admin/insights") ? b._back : id ? editor() : "/admin/insights/articles";
  // Site administrators hold every editorial right (see insights-admin.ts for the role matrix).
  const role = "admin" as const;
  try {
    if (b.action === "publish-batch") {
      // Publish selected articles together (links between them count as live). JSON for scripted use, otherwise back to the list.
      const batch = asList(b.batch).length ? asList(b.batch) : asList(b.ids);
      const ids = asList(b.ids).length ? asList(b.ids) : batch;
      const out = await publishBatch(batch, ids, adminActor(me), { dryRun: b.dryRun === "1" || b.dryRun === true });
      if (b.format === "json") return new Response(JSON.stringify({ ok: true, data: out }), { headers: { "content-type": "application/json" } });
      const blocked = out.filter((o) => !o.ok);
      b._back = "/admin/insights/articles";
      return backTo(ctx, b, blocked.length ? `${out.length - blocked.length} published; ${blocked.length} blocked: ${blocked.map((o) => `${o.slug} (${(o.failing ?? []).join("; ").slice(0, 160)})`).join(" · ").slice(0, 900)}` : `${out.length} article(s) published together.`, blocked.length ? "bad" : undefined);
    }
    if (b.action === "set-published-dates") {
      // Re-date live articles (admin only, audited). JSON: { items: [{ slug, date: "YYYY-MM-DD", revisedAt? }] }.
      const items = Array.isArray(b.items) ? (b.items as { slug: string; date: string; revisedAt?: string }[]) : [];
      if (!items.length) throw new Invalid("Send `items`: [{ slug, date }].");
      const { setPublicationDates } = await import("~/lib/server/insights-api");
      return new Response(JSON.stringify({ ok: true, data: await setPublicationDates(items, adminActor(me)) }), { headers: { "content-type": "application/json" } });
    }
    if (b.action === "apply-agreed-dates") {
      // The dates agreed for the launch, kept in the content repository (admin only, audited per article).
      const { default: agreed } = await import("../../../../../content/insights/publication-dates.json");
      const live = new Set((await all<{ slug: string }>(`SELECT slug FROM ins_articles WHERE status IN (${LIVE_STATUSES.map(() => "?").join(",")})`, ...LIVE_STATUSES)).map((r) => r.slug));
      const items = (agreed as { slug: string; date: string; revisedAt?: string }[]).filter((i) => live.has(i.slug));
      const { setPublicationDates } = await import("~/lib/server/insights-api");
      const out = items.length ? await setPublicationDates(items, adminActor(me)) : [];
      const failed = out.filter((o) => !o.ok);
      const skipped = (agreed as unknown[]).length - items.length;
      b._back = "/admin/insights/articles";
      return backTo(ctx, b, `${out.length - failed.length} article date(s) applied${skipped ? `; ${skipped} not live yet, skipped` : ""}${failed.length ? `; ${failed.length} failed: ${failed.map((f) => `${f.slug} (${f.error})`).join(" · ").slice(0, 600)}` : ""}.`, failed.length ? "bad" : undefined);
    }
    if (b.action === "import-live") {
      // Update a published article from its content file (admin only; checks re-run, reverted on a blocking failure).
      const file = String(b.file ?? "");
      if (!file || file.length > 400_000) throw new Invalid("Send the article file in `file`.");
      const { importArticleFile } = await import("~/lib/server/insights-api");
      const jsonOut = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
      try {
        return jsonOut({ ok: true, data: await importArticleFile(file, adminActor(me), { updateLive: true, note: str(b.note, "Note", 300) || undefined }) });
      } catch (e) {
        return jsonOut({ ok: false, error: e instanceof Error ? e.message : "Failed" }, e instanceof InsightError ? e.status : 400);
      }
    }
    switch (b.action) {
      case "create": {
        const title = str(b.title, "Working title", 200, true);
        const a = await saveArticle(null, { title, format: str(b.format, "Format", 40) || "article", category_id: str(b.category_id, "Category", 60) || null, status: "idea", revision_note: "Created" }, me.id);
        b._back = `/admin/insights/articles/${a.id}`;
        return backTo(ctx, b, `“${a.title}” created as an idea.`);
      }
      case "save": {
        const a = await getArticle(id);
        if (!a) throw new InsightError("Article not found", 404);
        const locked = !!a.published_at || LIVE_STATUSES.includes(a.status);
        const input = articleInput(b, locked);
        if (b.planned_at !== undefined && a.status !== "scheduled" && !LIVE_STATUSES.includes(a.status)) {
          const v = String(b.planned_at).trim();
          input.scheduled_at = v ? fromLondonInput(v) : null;
          if (v && !input.scheduled_at) throw new Invalid("The planned date is not a valid date and time.");
        }
        const saved = await saveArticle(id, input, me.id);
        const subst = input.substantive && LIVE_STATUSES.includes(saved.status);
        return backTo(ctx, b, `Saved (revision ${saved.revision})${subst ? " as a substantive update" : ""}.`);
      }
      case "status": {
        const to = String(b.to) as InsightStatus;
        if (!INSIGHT_STATUSES.includes(to)) throw new Invalid("Unknown status.");
        const saved = await transition(id, to, role, me.id, str(b.note, "Note", 300) || undefined);
        return backTo(ctx, b, `Status is now “${saved.status}”.`);
      }
      case "publish": {
        const before = await getArticle(id);
        const r = await publishArticle(id, adminActor(me));
        if (b.substantive === "1" && before?.published_at) await markSubstantiveUpdate(id, me.id);
        return backTo(ctx, b, r.status === "published" ? "Published." : "Scheduled.");
      }
      case "schedule": {
        const at = fromLondonInput(String(b.at ?? ""));
        if (!at || at < Date.now() + 5 * 60_000) throw new Invalid("Choose a date and time (Europe/London) at least five minutes ahead.");
        const r = await publishArticle(id, adminActor(me), { at });
        return backTo(ctx, b, r.status === "scheduled" ? "Scheduled. The checks run again at publication time." : "Published.");
      }
      case "unschedule": {
        await transition(id, "approved", role, me.id, "Unscheduled");
        return backTo(ctx, b, "Schedule cancelled; the article is back to Approved.");
      }
      case "exception": {
        await recordException(id, str(b.check, "Check", 40, true), str(b.reason, "Reason", 500, true), { id: me.id, email: me.email });
        b._back = editor("#checks");
        return backTo(ctx, b, "Exception recorded.");
      }
      case "unexception": {
        await removeException(id, str(b.check, "Check", 40, true), me.id);
        b._back = editor("#checks");
        return backTo(ctx, b, "Exception removed.");
      }
      case "archive": {
        const a = await getArticle(id);
        if (!a) throw new InsightError("Article not found", 404);
        const live = LIVE_STATUSES.includes(a.status);
        const mode = String(b.mode ?? "");
        if (live && b.confirm !== "1") throw new Invalid("Confirm that you want to take this published article offline.");
        if (live && !["redirect", "gone", "notfound"].includes(mode)) throw new Invalid("Choose what happens to the article's URL: an approved redirect, 410 Gone or 404.");
        const how: ArchiveMode = mode === "redirect" ? { mode: "redirect", to: str(b.to, "Redirect destination", 90, true), approved: b.approve_redirect === "1" } : mode === "gone" ? { mode: "gone" } : { mode: "notfound" };
        await archiveArticle(id, how, str(b.reason, "Reason", 300, true), me.id);
        return backTo(ctx, b, "Archived.");
      }
      case "unarchive": {
        await unarchive(id, me.id);
        return backTo(ctx, b, "Restored to draft.");
      }
      case "duplicate": {
        const copy = await duplicateArticle(id, me.id);
        b._back = `/admin/insights/articles/${copy.id}`;
        return backTo(ctx, b, `Duplicated as a draft (${copy.slug}).`);
      }
      case "restore": {
        const saved = await restoreRevision(id, str(b.rev, "Revision", 60, true), me.id);
        b._back = editor("#revisions");
        return backTo(ctx, b, `Restored as revision ${saved.revision}.`);
      }
      case "slug": {
        const a = await getArticle(id);
        if (!a) throw new InsightError("Article not found", 404);
        const slug = str(b.slug, "New slug", 90, true);
        if (slug === a.slug) throw new Invalid("That is already the slug.");
        const err = validSlug(slug);
        if (err) throw new Invalid(err);
        if (!a.published_at && !LIVE_STATUSES.includes(a.status)) {
          await saveArticle(id, { slug, revision_note: `Slug changed from ${a.slug}` }, me.id);
          return backTo(ctx, b, "Slug changed. The article was never published, so no redirect was needed.");
        }
        if (b.approve_redirect !== "1") throw new Invalid("Tick the box to approve the permanent redirect from the old URL.");
        const reason = str(b.reason, "Reason", 300, true);
        const clash = await first<{ to_slug: string }>("SELECT to_slug FROM ins_redirects WHERE from_slug = ?", slug);
        if (clash && clash.to_slug !== a.slug) throw new Invalid(`/insights/${slug} already redirects to /insights/${clash.to_slug}.`);
        if (clash) await run("DELETE FROM ins_redirects WHERE from_slug = ?", slug); // reverting to an earlier slug
        await changeSlug(id, slug, reason, me.id);
        return backTo(ctx, b, `Slug changed. /insights/${a.slug} now redirects permanently to /insights/${slug}.`);
      }
      case "preview-token": {
        const a = await getArticle(id);
        if (!a) throw new InsightError("Article not found", 404);
        if (b.revoke === "1") {
          await run("UPDATE ins_articles SET preview_token = NULL WHERE id = ?", id);
          await audit(me.id, "insights.preview_revoked", id);
          return backTo(ctx, b, "Preview link revoked.");
        }
        await ensurePreviewToken(a);
        await audit(me.id, "insights.preview_created", id);
        return backTo(ctx, b, "Preview link ready.");
      }
      case "registry": {
        const a = await getArticle(id);
        if (!a) throw new InsightError("Article not found", 404);
        const intent = str(b.primary_intent, "Primary intent", 30);
        if (intent && !(SEARCH_INTENTS as readonly string[]).includes(intent)) throw new Invalid("Unknown intent.");
        const cluster = str(b.cluster_id, "Cluster", 80) || null;
        if (cluster && !(await first("SELECT 1 FROM seo_clusters WHERE id = ?", cluster))) throw new Invalid("Unknown cluster.");
        const corner = str(b.cornerstone_page_id, "Cornerstone", 200) || null;
        if (corner && !(await first("SELECT 1 FROM seo_pages WHERE id = ?", corner))) throw new Invalid("Unknown cornerstone page.");
        await updateSeoPage(articlePageId(id), {
          primary_intent: intent || null, primary_query: str(b.primary_query, "Primary query", 160) || null, primary_topic: str(b.primary_topic, "Primary topic", 160) || null,
          related_queries_json: JSON.stringify(lines(b.related_queries, 20)), audience: str(b.audience, "Audience", 200) || null,
          cluster_id: cluster, cornerstone_page_id: b.is_cornerstone === "1" ? null : corner, is_cornerstone: b.is_cornerstone === "1" ? 1 : 0,
        }, me.id);
        b._back = editor("#registry");
        return backTo(ctx, b, "Search intent record saved.");
      }
      case "brief": {
        const a = await getArticle(id);
        if (!a) throw new InsightError("Article not found", 404);
        const brief = {
          title: str(b.b_title, "Brief title", 200, true), slug: str(b.b_slug, "Brief slug", 90) || a.slug,
          primaryIntent: str(b.b_primaryIntent, "Primary intent", 30, true), primaryTopic: str(b.b_primaryTopic, "Primary topic", 160, true),
          primaryQuery: str(b.b_primaryQuery, "Primary query", 160) || undefined, relatedQueries: lines(b.b_relatedQueries, 20),
          supportingQuestions: lines(b.b_supportingQuestions, 30), entities: lines(b.b_entities, 40), terminology: lines(b.b_terminology, 40),
          audience: str(b.b_audience, "Audience", 300, true), knowledgeLevel: str(b.b_knowledgeLevel, "Knowledge level", 120, true),
          angle: str(b.b_angle, "Editorial angle", 1000, true), coverage: lines(b.b_coverage, 40), exclusions: lines(b.b_exclusions, 40),
          cornerstone: str(b.b_cornerstone, "Cornerstone", 200) || null, supportingArticles: lines(b.b_supportingArticles, 20),
          commercialPages: lines(b.b_commercialPages, 20), modules: lines(b.b_modules, 20),
          outboundLinks: lines(b.b_outboundLinks, 30).map((l) => { const [url, anchor, why] = l.split("|").map((x) => x.trim()); return { url, anchor: anchor || undefined, why: why || undefined }; }),
          inboundOpportunities: lines(b.b_inboundOpportunities, 30).map((l) => { const [url, anchor, why] = l.split("|").map((x) => x.trim()); return { url, anchor: anchor || undefined, why: why || undefined }; }),
          sources: lines(b.b_sources, 30).map((l) => { const [title, url] = l.split("|").map((x) => x.trim()); return { title, url: url || undefined }; }),
          overlapNotes: str(b.b_overlapNotes, "Overlap notes", 2000) || undefined,
        };
        if (!brief.supportingQuestions.length || !brief.coverage.length) throw new Invalid("A brief needs supporting questions and required coverage.");
        const status = b.b_status === "approved" ? "approved" : "draft";
        const t = Date.now();
        const existing = await first<{ id: string }>("SELECT id FROM ins_briefs WHERE article_id = ? ORDER BY updated_at DESC LIMIT 1", id);
        if (existing) await run("UPDATE ins_briefs SET proposed_slug = ?, brief_json = ?, status = ?, updated_at = ? WHERE id = ?", brief.slug, JSON.stringify(brief), status, t, existing.id);
        else await run("INSERT INTO ins_briefs (id, article_id, proposed_slug, brief_json, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", newId("brf_"), id, brief.slug, JSON.stringify(brief), status, me.id, t, t);
        await audit(me.id, "insights.brief_saved", id, { status });
        b._back = editor("#brief");
        return backTo(ctx, b, `Brief saved (${status}).`);
      }
      default:
        throw new Invalid("Unknown action.");
    }
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad");
  }
};
