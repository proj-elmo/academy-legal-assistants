import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, intIn, str } from "~/lib/server/admin";
import { fromLondonInput } from "~/lib/server/insights-admin";
import { RESEARCH_NEXT, createProject, getProject, surveyOf, validateSurvey, type ResearchStatus } from "~/lib/server/research";

/** Research projects: create, edit, lifecycle. Publishing is gated on min_responses. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const id = String(b.id ?? "");
  b._back = id ? `/admin/insights/research/${id}` : "/admin/insights/research";
  try {
    if (b.action === "create") {
      const nid = await createProject(str(b.title, "Title", 200, true), me.id);
      b._back = `/admin/insights/research/${nid}`;
      return backTo(ctx, b, "Research project created (planning).");
    }
    const p = await getProject(id);
    if (!p) throw new Invalid("Project not found.");
    const responses = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM research_responses WHERE project_id = ?", id))?.n ?? 0;
    if (b.action === "save") {
      let surveyJson = p.survey_json;
      const raw = String(b.survey_json ?? "").trim();
      if (raw && raw !== (p.survey_json ?? "")) {
        if (responses > 0) throw new Invalid("The survey cannot change once responses exist; that would corrupt the results. Create a new project instead.");
        let parsed: unknown;
        try { parsed = JSON.parse(raw); } catch { throw new Invalid("The survey is not valid JSON."); }
        const v = validateSurvey(parsed);
        if (v.errors.length) throw new Invalid(`Survey not saved: ${v.errors.join(" ")}`);
        surveyJson = JSON.stringify(v.survey, null, 2);
      }
      const articleId = str(b.article_id, "Article", 60) || null;
      if (articleId && !(await first("SELECT 1 FROM ins_articles WHERE id = ?", articleId))) throw new Invalid("Unknown article.");
      const opens = b.opens_at ? fromLondonInput(String(b.opens_at)) : null;
      const closes = b.closes_at ? fromLondonInput(String(b.closes_at)) : null;
      if (opens && closes && closes <= opens) throw new Invalid("The closing time must be after the opening time.");
      await run("UPDATE research_projects SET title = ?, summary = ?, methodology = ?, survey_json = ?, min_responses = ?, article_id = ?, opens_at = ?, closes_at = ?, updated_at = ? WHERE id = ?",
        str(b.title, "Title", 200, true), str(b.summary, "Summary", 3000) || null, str(b.methodology, "Methodology", 5000) || null, surveyJson,
        intIn(b.min_responses, "Minimum responses", 10, 100_000), articleId, opens, closes, Date.now(), id);
      await audit(me.id, "research.saved", id, { article: articleId }, ctx.request);
      return backTo(ctx, b, "Project saved.");
    }
    if (b.action === "status") {
      const to = String(b.to) as ResearchStatus;
      if (!RESEARCH_NEXT[p.status]?.includes(to)) throw new Invalid(`A project cannot move from ${p.status} to ${to}.`);
      if (to === "collecting" && !surveyOf(p)) throw new Invalid("Add a valid survey before collecting responses.");
      if (to === "published") {
        if (responses < p.min_responses) throw new Invalid(`Results cannot be published until ${p.min_responses} genuine responses have been collected (${responses} so far).`);
        if (!p.article_id) throw new Invalid("Link the research report article before marking the project published.");
      }
      await run("UPDATE research_projects SET status = ?, updated_at = ? WHERE id = ?", to, Date.now(), id);
      await audit(me.id, "research.status", id, { from: p.status, to, responses }, ctx.request);
      return backTo(ctx, b, `Project is now ${to}.`);
    }
    throw new Invalid("Unknown action.");
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad");
  }
};
