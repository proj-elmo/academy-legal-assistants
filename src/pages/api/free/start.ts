import type { APIRoute } from "astro";
import { noteReferralEvent } from "~/lib/server/referrals";
import { track } from "~/lib/server/analytics";
import { createAttempt, currentAttempt, readState, resumeView, summary } from "~/lib/server/free-lesson";
import { bad, json } from "~/lib/web/http";
import { joinCampaign, resolveContext } from "~/lib/server/campaigns";
import { guardFree, smallJson } from "./_guard";

/** Begin (or resume) the free lesson. `restart: true` starts a fresh attempt in this browser. */
export const POST: APIRoute = async (ctx) => {
  const g = await guardFree(ctx, "start", 30, 3600);
  if (g) return g;
  let b: Record<string, unknown>;
  try { b = await smallJson(ctx.request); } catch { return bad("Request too large", 413); }
  const userId = ctx.locals.user?.id ?? null;
  const existing = b.restart ? null : await currentAttempt(ctx.cookies, userId);
  if (existing) {
    const state = readState(existing);
    return json({ ok: true, resumed: true, state: resumeView(state), summary: existing.completed_at ? summary(state) : null });
  }
  // A lesson begun from a campaign page carries ?cx in the page URL; the page passes it here (no cookie needed).
  const campaign = await resolveContext(b.cx, ctx.cookies);
  await createAttempt(ctx.cookies, userId, ctx.locals.visitor, campaign);
  if (campaign && userId) await joinCampaign(userId, campaign, "lesson");
  await track("free_lesson_start", { path: "/first-day", userId, visitor: ctx.locals.visitor, props: b.restart ? { restart: true } : undefined });
  await noteReferralEvent(ctx.cookies, "free_lesson_start", userId);
  return json({ ok: true, resumed: false, state: {}, summary: null });
};
