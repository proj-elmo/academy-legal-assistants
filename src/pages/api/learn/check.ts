import type { APIRoute } from "astro";
import { getLesson } from "~/lib/content";
import { answerCheck, lessonAccess } from "~/lib/server/progress";
import { apiUser, bad, json, readBody } from "~/lib/web/http";
import { cpdLessonFor } from "~/lib/server/cpd";

/** Marks an inline lesson knowledge check. Body: { lesson, question, response: string[] }. */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return bad("Invalid request"); }
  if (/^cpd-\d{3}$/.test(String(b.lesson ?? ""))) {
    // CPD unit checks and activities (formative): same marking, CPD access rules.
    const cpd = await cpdLessonFor(u, String(b.lesson));
    if ("error" in cpd) return bad(cpd.error, cpd.status);
    try {
      return json({ ok: true, ...(await answerCheck(u.id, cpd.lesson, String(b.question ?? ""), b.response)) });
    } catch (e) {
      return bad((e as Error).message || "Could not record the answer");
    }
  }
  const lesson = await getLesson(String(b.lesson ?? ""));
  if (!lesson) return bad("Unknown lesson", 404);
  if (!(await lessonAccess(u.id, lesson.id)).ok) return bad("This lesson is not available to you yet.", 403);
  try {
    return json({ ok: true, ...(await answerCheck(u.id, lesson, String(b.question ?? ""), b.response)) });
  } catch (e) {
    return bad((e as Error).message || "Could not mark the answer");
  }
};
