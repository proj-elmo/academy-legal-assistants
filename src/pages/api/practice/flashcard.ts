import type { APIRoute } from "astro";
import { availableDecks, gradeFlashcard } from "~/lib/server/engagement";
import { rateLimit } from "~/lib/server/security";
import { apiUser, bad, json, readBody } from "~/lib/web/http";

/** Self-graded flashcard review → spaced repetition (0 again, 1 hard, 2 good, 3 easy). */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  if (!(await rateLimit(`flash:${u.id}`, 180, 60))) return bad("Too many requests.", 429);
  const b = await readBody(ctx.request);
  const grade = Number(b.grade);
  if (![0, 1, 2, 3].includes(grade)) return bad("Invalid grade.");
  const cardId = String(b.cardId ?? "").slice(0, 60);
  try {
    const { moduleIds } = await availableDecks(u.id);
    return json(await gradeFlashcard(u.id, moduleIds, cardId, grade as 0 | 1 | 2 | 3));
  } catch (e) {
    return bad((e as Error).message, 409);
  }
};
