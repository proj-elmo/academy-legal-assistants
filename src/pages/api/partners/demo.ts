import type { APIRoute } from "astro";
import { DEMO_STEPS, markDemo, markDocumentDemo, markSequence, type DemoStepId } from "~/components/partnerships/demo.server";
import { limitByIp } from "~/lib/server/security";
import { bad, json, sameOrigin } from "~/lib/web/http";

/**
 * Marks the demonstrations on /partnerships. Public (no account), so each request is checked for
 * same origin, a small body and a per-IP rate limit. Marking is deterministic and server-side:
 * the page never receives keys, scores or explanations until a visitor has committed to an answer.
 * Nothing is stored.
 */
export const POST: APIRoute = async (ctx) => {
  if (!sameOrigin(ctx.request)) return bad("Cross-origin request refused", 403);
  const text = await ctx.request.text();
  if (text.length > 4_000) return bad("Request too large", 413);
  if (!(await limitByIp(ctx.request, "partner-demo", 120, 600))) return bad("Too many requests. Please wait a moment and try again.", 429);
  let b: Record<string, unknown> = {};
  try {
    const v = JSON.parse(text || "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) b = v;
  } catch { /* fall through to validation */ }

  const kind = String(b.kind ?? "judgement");
  if (kind === "judgement") {
    const step = String(b.step ?? "") as DemoStepId;
    if (!DEMO_STEPS.includes(step)) return bad("Unknown step.");
    const m = markDemo(step, String(b.choice ?? "").slice(0, 20));
    if (!m) return bad("Choose one of the options.");
    return json({ ok: true, ...m });
  }
  if (kind === "sequence") {
    const r = await markSequence(b.order);
    if (!r) return bad("Place every stage before checking.");
    return json({ ok: true, ...r });
  }
  if (kind === "document") {
    return json({ ok: true, ...markDocumentDemo(b.selected) });
  }
  return bad("Unknown demonstration.");
};
