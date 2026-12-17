import type { APIRoute } from "astro";
import { bad, json, readBody, sameOrigin } from "~/lib/web/http";
import { first } from "~/lib/server/db";
import { limitByIp } from "~/lib/server/security";
import { BOT_UA, track } from "~/lib/server/analytics";
import { LIVE_STATUSES, parse, type InsightStatus } from "~/lib/server/insights";
import { markExercise, type ExerciseSpec } from "~/lib/engine/exercise";

/**
 * Mark an Insights exercise on the server. POST {id, response, preview?}.
 * The exercise must be active and belong to a live article (or, for drafts, the caller must hold
 * the article's preview token or be an administrator). The answer and feedback are returned only
 * after an attempt. Completion is recorded as the analytics event `ins_exercise_complete`.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  if (!sameOrigin(request)) return bad("Cross-origin request refused", 403);
  if (!(await limitByIp(request, "ins-exercise", 60, 600))) return bad("Too many attempts. Please wait a few minutes.", 429);
  const b = await readBody(request).catch(() => ({} as Record<string, any>));
  const id = String(b.id ?? "");
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/.test(id)) return bad("Unknown exercise", 404);
  const ex = await first<{ id: string; spec_json: string; status: string; article_id: string | null }>("SELECT id, spec_json, status, article_id FROM ins_exercises WHERE id = ?", id);
  if (!ex || ex.status !== "active") return bad("Unknown exercise", 404);

  const admin = locals.user?.role === "admin";
  let articleId = ex.article_id;
  let allowed = admin;
  if (ex.article_id) {
    const a = await first<{ id: string; status: InsightStatus; preview_token: string | null }>("SELECT id, status, preview_token FROM ins_articles WHERE id = ?", ex.article_id);
    if (a && (LIVE_STATUSES.includes(a.status) || (typeof b.preview === "string" && !!a.preview_token && b.preview === a.preview_token))) allowed = true;
  } else {
    // A shared exercise: allowed when a live article embeds it.
    const a = await first<{ id: string }>("SELECT id FROM ins_articles WHERE status IN ('published','update-required') AND body_md LIKE ? LIMIT 1", `%{{exercise:${id}}}%`);
    if (a) { allowed = true; articleId = a.id; }
  }
  if (!allowed) return bad("Unknown exercise", 404);

  const spec = parse<ExerciseSpec | null>(ex.spec_json, null);
  if (!spec) return bad("This exercise is not available", 404);
  const result = markExercise(spec, b.response);
  if (!BOT_UA.test(request.headers.get("user-agent") ?? "")) {
    await track("ins_exercise_complete", { path: typeof b.path === "string" ? b.path.slice(0, 200) : undefined, userId: locals.user?.id ?? null, visitor: locals.visitor, props: { articleId, exerciseId: id, score: result.score, max: result.max } });
  }
  return json({ ok: true, result });
};
