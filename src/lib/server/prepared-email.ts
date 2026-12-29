/**
 * Prepared email drafts: Markdown files in content/email/, written and agreed in conversation and
 * deployed with the site. An administrator turns one into a draft campaign with one click; nothing
 * is sent from here. See content/email/README.md.
 */
import { all, run } from "./db";
import { audit } from "./security";
import { createCampaign, parseAudience, type Audience } from "./newsletter";

export interface PreparedEmail { key: string; subject: string; preheader: string | null; topics: string[]; audience: Audience; note: string | null; body: string }

const FILES = import.meta.glob("/content/email/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** Parse one prepared file: a front-matter block (subject, preheader, topics, note) then the body. */
export function parsePrepared(key: string, raw: string): PreparedEmail | null {
  const m = String(raw ?? "").replace(/^\uFEFF/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = line.match(/^([a-z_]+):\s*(.*)$/i);
    if (kv) meta[kv[1]!.toLowerCase()] = kv[2]!.trim().replace(/^"(.*)"$/, "$1");
  }
  const subject = (meta.subject ?? "").slice(0, 150);
  if (!subject) return null;
  return {
    key, subject,
    preheader: meta.preheader ? meta.preheader.slice(0, 200) : null,
    topics: (meta.topics ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean),
    audience: parseAudience(meta.audience),
    note: meta.note || null,
    body: m[2]!.trim().slice(0, 5000),
  };
}

export function preparedEmails(files: Record<string, string> = FILES): PreparedEmail[] {
  return Object.entries(files)
    .map(([path, raw]) => {
      const key = path.split("/").pop()!.replace(/\.md$/, "");
      return key.toLowerCase() === "readme" ? null : parsePrepared(key, raw);
    })
    .filter((x): x is PreparedEmail => Boolean(x))
    .sort((a, b) => b.key.localeCompare(a.key));
}

/** Prepared files with the campaign already created from each, if any. */
export async function preparedWithStatus() {
  const list = preparedEmails();
  const made = list.length ? await all<{ id: string; prepared_key: string; status: string }>(
    `SELECT id, prepared_key, status FROM newsletter_campaigns WHERE prepared_key IN (${list.map(() => "?").join(",")})`, ...list.map((p) => p.key)) : [];
  return list.map((p) => ({ ...p, campaign: made.find((c) => c.prepared_key === p.key) ?? null }));
}

/** Create the draft campaign for a prepared file; returns the existing one if it was created before. */
export async function createFromPrepared(key: string, actorId: string): Promise<{ id: string; existed: boolean } | null> {
  const p = preparedEmails().find((x) => x.key === key);
  if (!p) return null;
  const existing = (await all<{ id: string }>("SELECT id FROM newsletter_campaigns WHERE prepared_key = ? LIMIT 1", key))[0];
  if (existing) return { id: existing.id, existed: true };
  const id = await createCampaign({ subject: p.subject, preheader: p.preheader ?? undefined, intro_md: p.body, topics: p.topics }, actorId);
  await run("UPDATE newsletter_campaigns SET prepared_key = ?, audience = ? WHERE id = ?", key, p.audience, id);
  await audit(actorId, "newsletter.campaign_from_prepared", id, { key });
  return { id, existed: false };
}
