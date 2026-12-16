import type { APIRoute } from "astro";
import { getLesson } from "~/lib/content";
import { lessonAccess, recordActivity } from "~/lib/server/progress";
import { apiUser, bad, json, readBody } from "~/lib/web/http";

/**
 * Records an inline activity attempt. Body: { lesson, activity, response } where `response`
 * follows the per-kind formats documented in src/lib/engine/scoring.ts. The score is
 * recomputed server-side from the content; any client-supplied score is ignored.
 */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return bad("Invalid request"); }
  const lesson = await getLesson(String(b.lesson ?? ""));
  if (!lesson) return bad("Unknown lesson", 404);
  if (!(await lessonAccess(u.id, lesson.id)).ok) return bad("This lesson is not available to you yet.", 403);
  if (typeof b.response !== "object" || b.response === null) return bad("Missing response");
  try {
    return json({ ok: true, ...(await recordActivity(u.id, lesson, String(b.activity ?? ""), b.response)) });
  } catch (e) {
    return bad((e as Error).message || "Could not record the activity");
  }
};
