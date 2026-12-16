import type { APIRoute } from "astro";
import { getLesson } from "~/lib/content";
import { completeLesson, lessonAccess, saveLessonPosition, startLesson } from "~/lib/server/progress";
import { apiUser, bad, json, readBody } from "~/lib/web/http";

/**
 * Lesson progress. Body: { lesson, action: "start" | "position" | "complete", position? }.
 * "complete" is refused until every inline check and activity in the lesson has been attempted.
 */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return bad("Invalid request"); }
  const lesson = await getLesson(String(b.lesson ?? ""));
  if (!lesson) return bad("Unknown lesson", 404);
  const access = await lessonAccess(u.id, lesson.id);
  if (!access.ok) return bad("This lesson is not available to you yet.", 403);
  switch (b.action) {
    case "start":
      await startLesson(u.id, lesson);
      return json({ ok: true });
    case "position":
      return json({ ok: true, position: await saveLessonPosition(u.id, lesson, b.position) });
    case "complete": {
      // Preview lessons can be read by anyone signed in, but only enrolled learners record completion.
      if (!access.enrolled) return bad("Enrol in the programme to record lesson completion.", 403);
      const r = await completeLesson(u.id, lesson);
      if (!r.ok) return json({ ok: false, error: "Attempt every knowledge check and activity before marking this lesson complete.", missing: r.missing }, 409);
      return json(r);
    }
    default:
      return bad("Unknown action");
  }
};
