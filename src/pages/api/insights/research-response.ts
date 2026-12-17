import type { APIRoute } from "astro";
import { bad, json, readBody, sameOrigin } from "~/lib/web/http";
import { run } from "~/lib/server/db";
import { newId } from "~/lib/server/crypto";
import { ipHash, rateLimit } from "~/lib/server/security";
import { cleanAnswers, getProject, isOpen, surveyOf } from "~/lib/server/research";

/**
 * Anonymous survey responses. Stores answers, consent time, a hashed IP (rate limiting only) and an
 * optional partner code. No name, email or free text is accepted.
 */
export const POST: APIRoute = async (ctx) => {
  if (!sameOrigin(ctx.request)) return bad("Cross-origin request refused", 403);
  const b = await readBody(ctx.request).catch(() => ({} as Record<string, any>));
  const p = await getProject(String(b.project ?? ""));
  const isForm = !(ctx.request.headers.get("content-type") ?? "").includes("application/json");
  const back = (msg: string, ok: boolean) => isForm ? ctx.redirect(`/insights/research/${encodeURIComponent(String(b.project ?? ""))}?${ok ? "done=1" : `error=${encodeURIComponent(msg)}`}`, 303) : ok ? json({ ok: true }) : bad(msg);
  if (!p || !isOpen(p)) return back("This survey is not collecting responses.", false);
  if (b.consent !== "1" && b.consent !== true) return back("Please confirm your consent to take part.", false);
  const ih = await ipHash(ctx.request);
  if (!(await rateLimit(`research:${p.id}:${ih}`, 3, 86_400))) return back("Thank you: we have already received responses from this connection today.", false);
  const survey = surveyOf(p)!;
  const raw: Record<string, unknown> = {};
  for (const q of survey.questions) raw[q.id] = b[`q_${q.id}`] ?? (b.answers && typeof b.answers === "object" ? b.answers[q.id] : undefined);
  const r = cleanAnswers(survey, raw);
  if ("error" in r) return back(r.error, false);
  const code = String(b.p ?? "").trim().slice(0, 40);
  const t = Date.now();
  await run("INSERT INTO research_responses (id, project_id, answers_json, consent_at, ip_hash, partner_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    newId("rsr_"), p.id, JSON.stringify(r.answers), t, ih, /^[A-Za-z0-9_-]{2,40}$/.test(code) ? code : null, t);
  return back("", true);
};
