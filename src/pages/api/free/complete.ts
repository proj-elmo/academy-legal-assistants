import type { APIRoute } from "astro";
import { noteReferralEvent } from "~/lib/server/referrals";
import { FreeLessonError, completeAttempt, currentAttempt, readState } from "~/lib/server/free-lesson";
import { bad, json } from "~/lib/web/http";
import { guardFree } from "./_guard";

/** Finishes the lesson: overall score, XP, badges and the competency summary. Idempotent. */
export const POST: APIRoute = async (ctx) => {
  const g = await guardFree(ctx, "complete", 30, 3600);
  if (g) return g;
  const userId = ctx.locals.user?.id ?? null;
  const row = await currentAttempt(ctx.cookies, userId);
  if (!row) return bad("Your session has expired. Reload the page to start again.", 409);
  try {
    const s = await completeAttempt(row, readState(row), { userId, visitor: ctx.locals.visitor });
    await noteReferralEvent(ctx.cookies, "free_lesson_complete", userId);
    return json({ ok: true, summary: s, signedIn: !!userId });
  } catch (e) {
    if (e instanceof FreeLessonError) return bad(e.message, 409);
    throw e;
  }
};
