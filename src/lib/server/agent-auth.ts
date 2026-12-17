/**
 * Scoped credentials for authorised publishing agents (e.g. Claude Code) and the actor model
 * shared by every Insights/SEO API route. A request is authorised either by an administrator's
 * session (all scopes) or by a bearer token created in Admin → Insights → Agents.
 *
 * Tokens are shown once, stored as SHA-256 hashes, can expire and be revoked, and every use is
 * stamped. Publishing additionally depends on settings.insights.agentPublish (see publishArticle).
 */
import type { APIContext } from "astro";
import { first, run } from "./db";
import { newId, randomToken, sha256Hex } from "./crypto";
import { audit, rateLimit } from "./security";
import { bad, sameOrigin } from "../web/http";
import { AGENT_SCOPES, type AgentScope } from "./insights";
import { DAY_MS } from "./time";

export interface Actor {
  /** "user:<id>" or "agent:<token id>" — recorded in revisions and the SEO change history. */
  ref: string;
  userId: string | null;
  agentId: string | null;
  name: string;
  scopes: Set<AgentScope>;
  isAdmin: boolean;
}

const PREFIX = "ala_agt_";

export async function createAgentToken(name: string, scopes: string[], adminId: string, expiresInDays: number | null) {
  const clean = [...new Set(scopes)].filter((s): s is AgentScope => (AGENT_SCOPES as readonly string[]).includes(s));
  if (!clean.length) throw new Error("Choose at least one scope");
  if (!name.trim()) throw new Error("Name the agent");
  const token = PREFIX + randomToken(32);
  const id = newId("agt_");
  const t = Date.now();
  await run("INSERT INTO agent_tokens (id, name, token_hash, scopes_json, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    id, name.trim().slice(0, 80), await sha256Hex(token), JSON.stringify(clean), adminId, t, expiresInDays ? t + expiresInDays * DAY_MS : null);
  await audit(adminId, "agent.token_created", id, { name, scopes: clean, expiresInDays });
  return { id, token, scopes: clean };
}

export async function revokeAgentToken(id: string, adminId: string) {
  await run("UPDATE agent_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", Date.now(), id);
  await audit(adminId, "agent.token_revoked", id);
}

async function agentFromRequest(request: Request): Promise<Actor | null> {
  // X-ALA-Agent-Token lets agents pass preview deployments whose HTTP Basic gate occupies Authorization.
  const xh = request.headers.get("x-ala-agent-token");
  const h = xh ? `Bearer ${xh}` : request.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(ala_agt_[A-Za-z0-9_-]{20,})$/.exec(h.trim());
  if (!m) return null;
  const row = await first<{ id: string; name: string; scopes_json: string; expires_at: number | null; revoked_at: number | null }>(
    "SELECT id, name, scopes_json, expires_at, revoked_at FROM agent_tokens WHERE token_hash = ?", await sha256Hex(m[1]));
  if (!row || row.revoked_at || (row.expires_at && row.expires_at < Date.now())) return null;
  await run("UPDATE agent_tokens SET last_used_at = ? WHERE id = ?", Date.now(), row.id);
  const scopes = new Set((JSON.parse(row.scopes_json) as AgentScope[]).filter((s) => (AGENT_SCOPES as readonly string[]).includes(s)));
  return { ref: `agent:${row.id}`, userId: null, agentId: row.id, name: row.name, scopes, isAdmin: false };
}

/**
 * Authorise an Insights/SEO API request for a scope. Returns the actor or an error Response.
 * Session requests must be same-origin for writes; bearer requests are rate-limited per token.
 */
export async function requireActor(ctx: APIContext, scope: AgentScope): Promise<Actor | Response> {
  const agent = await agentFromRequest(ctx.request);
  if (agent) {
    if (!(await rateLimit(`agent:${agent.agentId}`, 600, 3600))) return bad("Rate limit reached for this agent token", 429);
    if (!agent.scopes.has(scope)) return bad(`This token lacks the "${scope}" scope`, 403);
    return agent;
  }
  if (/^Bearer\s/i.test(ctx.request.headers.get("authorization") ?? "") || ctx.request.headers.has("x-ala-agent-token")) return bad("Invalid or expired token", 401);
  const u = ctx.locals.user;
  if (!u) return bad("Sign in as an administrator or send an agent bearer token", 401);
  if (u.role !== "admin") return bad("Forbidden", 403);
  if (ctx.request.method !== "GET" && !sameOrigin(ctx.request)) return bad("Cross-origin request refused", 403);
  return { ref: `user:${u.id}`, userId: u.id, agentId: null, name: u.name, scopes: new Set(AGENT_SCOPES), isAdmin: true };
}

/** The id recorded as the author of a change. */
export const actorId = (a: Actor) => a.userId ?? a.ref;
