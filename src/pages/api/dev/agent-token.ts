import type { APIRoute } from "astro";
import { all, batch, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { createAgentToken } from "~/lib/server/agent-auth";
import { sameOrigin } from "~/lib/web/http";
import { articlePageId, saveArticle } from "~/lib/server/insights";
import { onArticlePublished } from "~/lib/server/seo-links";

/**
 * Test aids for the SEO intelligence e2e (never in production; signed-in administrator only).
 *   POST { name?, scopes?: string[] }               → { ok, id, token, scopes } a short-lived agent token
 *   POST ?action=link-fixture                        two "seo-test-" articles: an existing live one, then a new one
 *                                                    made live and passed through onArticlePublished → { ok, summary }
 *   POST ?action=partner-reading&slug=<partner page slug>  body { ids: [...] } → sets ins_curation slot partner:<slug>
 *   POST ?action=clear                               remove every seo-test- fixture (articles, links, recs, amendments, findings,
 *                                                    and partner:* curation slots whose updated_by is dev:seo-fixture)
 */
const FIX = "seo-test-";

async function clear() {
  const ids = (await all<{ id: string }>("SELECT id FROM ins_articles WHERE slug LIKE 'seo-test-%'")).map((r) => r.id);
  const stmts: [string, ...unknown[]][] = [];
  for (const id of ids) {
    const pid = articlePageId(id);
    stmts.push(["DELETE FROM ins_article_tags WHERE article_id = ?", id], ["DELETE FROM ins_revisions WHERE article_id = ?", id], ["DELETE FROM seo_links WHERE source_page_id = ? OR dest_page_id = ?", pid, pid],
      ["DELETE FROM seo_link_recs WHERE source_page_id = ? OR dest_page_id = ?", pid, pid], ["DELETE FROM ins_amendments WHERE article_id = ?", id], ["DELETE FROM seo_findings WHERE page_id = ?", pid],
      ["DELETE FROM seo_conflicts WHERE page_a = ? OR page_b = ?", pid, pid], ["DELETE FROM seo_changes WHERE page_id = ?", pid], ["DELETE FROM ins_briefs WHERE article_id = ?", id],
      ["DELETE FROM seo_pages WHERE id = ?", pid], ["DELETE FROM ins_articles WHERE id = ?", id]);
  }
  stmts.push(["DELETE FROM ins_curation WHERE slot LIKE 'partner:%' AND updated_by = 'dev:seo-fixture'"]);
  for (let i = 0; i < stmts.length; i += 60) await batch(stmts.slice(i, i + 60));
  return ids.length;
}

async function makeLive(id: string) {
  await run("UPDATE ins_articles SET status = 'published', published_at = ? WHERE id = ?", Date.now(), id);
  await run("UPDATE seo_pages SET status = 'live', primary_intent = 'informational', updated_at = ? WHERE id = ?", Date.now(), articlePageId(id));
}

export const POST: APIRoute = async ({ locals, request, url }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const out = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (!sameOrigin(request)) return out({ ok: false, error: "Cross-origin request refused" }, 403);
  const u = locals.user;
  if (!u || u.role !== "admin") return out({ ok: false, error: "Sign in as an administrator" }, 401);
  const action = url.searchParams.get("action");

  if (action === "clear") return out({ ok: true, removed: await clear() });
  if (action === "partner-reading") {
    const slug = (url.searchParams.get("slug") ?? "").toLowerCase();
    if (!/^[a-z0-9-]{2,60}$/.test(slug)) return out({ ok: false, error: "slug required" }, 400);
    const b = (await request.json().catch(() => ({}))) as { ids?: unknown };
    const ids = Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === "string").slice(0, 24) : [];
    await run("INSERT INTO ins_curation (slot, value_json, updated_by, updated_at) VALUES (?, ?, 'dev:seo-fixture', ?) ON CONFLICT(slot) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
      `partner:${slug}`, JSON.stringify({ ids }), Date.now());
    return out({ ok: true, slot: `partner:${slug}`, ids });
  }
  if (action === "link-fixture") {
    await clear();
    const actor = "dev:seo-fixture";
    const old = await saveArticle(null, {
      slug: `${FIX}keeping-a-matter-file`, title: "Test fixture: keeping a matter file in order", status: "draft",
      body_md: "## Why files matter\n\nA well kept matter file lets anyone on the team pick up the work. Good habits in managing deadlines in a law firm start with an accurate file and a reliable diary.\n\nThis test fixture is not editorial content.\n",
    }, actor);
    await run("UPDATE seo_pages SET primary_query = 'keeping a matter file', updated_at = ? WHERE id = ?", Date.now(), articlePageId(old.id));
    await makeLive(old.id);
    const fresh = await saveArticle(null, {
      slug: `${FIX}managing-deadlines-in-a-law-firm`, title: "Test fixture: managing deadlines in a law firm", status: "draft",
      body_md: "## Key dates\n\nDeadlines in a law firm come from courts, clients and contracts; a matter file records each one.\n\nThis test fixture is not editorial content.\n",
    }, actor);
    await run("UPDATE seo_pages SET primary_query = 'managing deadlines in a law firm', related_queries_json = '[\"legal diary management\"]', updated_at = ? WHERE id = ?", Date.now(), articlePageId(fresh.id));
    await makeLive(fresh.id);
    const summary = await onArticlePublished(fresh.id, `user:${u.id}`);
    const amendments = await all("SELECT id, article_id, find_text, replace_text, status FROM ins_amendments WHERE article_id IN (?, ?)", old.id, fresh.id);
    return out({ ok: true, oldId: old.id, newId: fresh.id, summary, amendments });
  }

  const b = (await request.json().catch(() => ({}))) as { name?: string; scopes?: string[] };
  const r = await createAgentToken(b.name || "Dev agent", Array.isArray(b.scopes) && b.scopes.length ? b.scopes : ["read", "plan", "draft", "links", "review", "seo", "analytics", "media"], u.id, 1);
  return out({ ok: true, ...r });
};
