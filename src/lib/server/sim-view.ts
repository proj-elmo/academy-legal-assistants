import { all, first } from "./db";
import { firmById, simulationById } from "../content";
import type { Firm } from "../content/types";
import { getMemberStatus } from "./status";
import { pathState } from "./learning";
import type { SimAttemptRow } from "./simulation";

/** Display helpers for the simulation workspace (names, matters, lock state). No answer data. */

export function nameResolver(firmId: string) {
  const firm = firmById(firmId);
  const people = new Map((firm?.people ?? []).map((p) => [p.id, p]));
  const clients = new Map((firm?.clients ?? []).map((c) => [c.id, c]));
  const matters = new Map((firm?.matters ?? []).map((m) => [m.id, m]));
  const person = (id: string | undefined | null): { name: string; detail: string; initials: string } => {
    if (!id) return { name: "", detail: "", initials: "" };
    if (id === "you") return { name: "You", detail: "", initials: "Me" };
    const p = people.get(id);
    if (p) return { name: p.name, detail: [p.role, p.email].filter(Boolean).join(" · "), initials: initials(p.name) };
    const c = clients.get(id);
    if (c) return { name: c.contact ?? c.name, detail: [c.name, c.email].filter(Boolean).join(" · "), initials: initials(c.contact ?? c.name) };
    const m = id.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
    if (m) return { name: m[1] || m[2], detail: m[2], initials: initials(m[1] || m[2]) };
    return { name: id, detail: "", initials: initials(id) };
  };
  const matter = (id: string | undefined | null) => (id ? matters.get(id) ?? null : null);
  const client = (id: string | undefined | null) => (id ? clients.get(id) ?? null : null);
  return { firm: firm as Firm | null, person, matter, client };
}

function initials(s: string) {
  return s.replace(/^(Mr|Mrs|Ms|Miss|Dr)\.?\s+/i, "").split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "•";
}

/** Whether the simulation is open to this learner (same rule as the pathway). */
export async function simAccess(userId: string, simId: string) {
  const st = await getMemberStatus(userId);
  const p = await pathState(userId, st.enrolled);
  const s = p.modules.flatMap((m) => m.sims).find((x) => x.id === simId);
  return { enrolled: st.enrolled, unlocked: !!s?.unlocked, state: s ?? null };
}

export async function simAttempts(userId: string, simId: string) {
  return all<SimAttemptRow>("SELECT * FROM sim_attempts WHERE user_id = ? AND sim_id = ? ORDER BY started_at DESC LIMIT 20", userId, simId);
}

export async function simAttempt(userId: string, attemptId: string) {
  const a = await first<SimAttemptRow>("SELECT * FROM sim_attempts WHERE id = ? AND user_id = ?", attemptId, userId);
  if (!a) return null;
  const sim = await simulationById(a.sim_id);
  return sim ? { a, sim } : null;
}

/** Keep only answer objects keyed by this simulation's task ids. */
export function cleanSimAnswers(answers: unknown, taskIds: Set<string>) {
  const out: Record<string, unknown> = {};
  if (!answers || typeof answers !== "object") return out;
  for (const [k, v] of Object.entries(answers as Record<string, unknown>)) if (taskIds.has(k) && v && typeof v === "object") out[k] = v;
  return out;
}
