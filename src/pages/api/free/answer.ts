import type { APIRoute } from "astro";
import { track } from "~/lib/server/analytics";
import { EXERCISES, FreeLessonError, applyAnswer, currentAttempt, readState, saveState, type ExerciseId } from "~/lib/server/free-lesson";
import { bad, json } from "~/lib/web/http";
import { guardFree, smallJson } from "./_guard";

/** Marks one response server-side and returns immediate feedback. Answers are final once given. */
export const POST: APIRoute = async (ctx) => {
  const g = await guardFree(ctx, "answer", 240, 600);
  if (g) return g;
  let b: Record<string, unknown>;
  try { b = await smallJson(ctx.request); } catch { return bad("Request too large", 413); }
  const ex = String(b.exercise ?? "") as ExerciseId;
  if (!EXERCISES.includes(ex)) return bad("Unknown exercise.");
  const item = String(b.item ?? "").slice(0, 20);
  const userId = ctx.locals.user?.id ?? null;
  const row = await currentAttempt(ctx.cookies, userId);
  if (!row) return bad("Your session has expired. Reload the page to start again.", 409);
  const state = readState(row);
  try {
    const r = applyAnswer(state, ex, item, b.response);
    await saveState(row, state);
    if (r.justCompleted) {
      await track("free_exercise_complete", { path: "/first-day", userId, visitor: ctx.locals.visitor, props: { exercise: ex, score: r.exerciseScore } });
    }
    return json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof FreeLessonError) return bad(e.message, 409);
    throw e;
  }
};
