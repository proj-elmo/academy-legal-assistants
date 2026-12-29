/**
 * ALA Briefing: the public subscription flow (double opt-in). Subscribe records a pending
 * subscriber with the consent wording shown at the time and emails a confirmation link; only a
 * confirmed subscriber is "active". Every email carries a token link to preferences and
 * unsubscribe. Campaigns and sending live in newsletter.ts (not here).
 *
 * Responses never reveal whether an address is already subscribed.
 */
import { first, run } from "./db";
import { newId, randomToken, sha256Hex } from "./crypto";
import { sendEmail } from "./email";
import { appUrl } from "./env";
import { audit, ipHash, isValidEmail, rateLimit } from "./security";
import { DAY_MS } from "./time";

/** Topics a subscriber can choose. Ids are stored in newsletter_subscribers.prefs_json ({topics:[...]}) and match campaign topics_json. */
export const NEWSLETTER_TOPICS = [
  { id: "careers", label: "Legal careers and qualifications" },
  { id: "skills", label: "Practical workplace skills" },
  { id: "development", label: "Professional development and CPD" },
  { id: "technology", label: "Legal technology" },
  { id: "learning", label: "New Academy learning resources" },
  { id: "research", label: "Academy research and analysis" },
] as const;
export const TOPIC_IDS: string[] = NEWSLETTER_TOPICS.map((t) => t.id);

/** The consent statement shown next to every sign-up form; stored verbatim with each subscription. */
export const CONSENT_TEXT =
  "Email me ALA Briefing, the Academy of Legal Assistants' editorial newsletter, on the topics I have chosen. I can unsubscribe at any time using the link in every email. My email address is used only to send the briefing, as described in the privacy notice.";

/** A confirmation link stays valid for this long. */
const CONFIRM_TTL = 7 * DAY_MS;

export interface SubscriberRow {
  id: string; email: string; name: string | null; status: string; prefs_json: string | null; source: string | null; source_ref: string | null;
  consent_text: string | null; consent_at: number | null; ip_hash: string | null; verify_token_hash: string | null; unsubscribe_token: string;
  user_id: string | null; created_at: number; confirmed_at: number | null; unsubscribed_at: number | null;
}

export const topicsOf = (s: Pick<SubscriberRow, "prefs_json"> | null): string[] => {
  try { const p = JSON.parse(s?.prefs_json ?? "{}"); return Array.isArray(p.topics) ? p.topics.filter((t: string) => TOPIC_IDS.includes(t)) : []; } catch { return []; }
};
const cleanTopics = (t: unknown): string[] => {
  const arr = Array.isArray(t) ? t : t == null || t === "" ? [] : [t];
  const out = [...new Set(arr.map(String).filter((x) => TOPIC_IDS.includes(x)))];
  return out.length ? out : [...TOPIC_IDS];
};

export type SubscribeResult = { ok: true } | { ok: false; error: string; status: number };

/**
 * Start (or restart) a subscription. The caller has already rate-limited by IP and checked
 * Turnstile. Returns ok for both new and existing addresses.
 */
export async function subscribe(input: { email: string; topics?: unknown; source?: string; sourceRef?: string | null; consent: boolean; request: Request; userId?: string | null }): Promise<SubscribeResult> {
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!isValidEmail(email)) return { ok: false, error: "Enter a valid email address.", status: 400 };
  if (!input.consent) return { ok: false, error: "Tick the box to confirm you would like to receive ALA Briefing.", status: 400 };
  // Per-address limit so a form cannot be used to flood someone's inbox; the response stays the same.
  const allowed = await rateLimit(`nl-sub:${(await sha256Hex("nl|" + email)).slice(0, 24)}`, 3, 3600);
  const topics = cleanTopics(input.topics);
  const source = String(input.source ?? "insights").replace(/[^\w:/.-]/g, "").slice(0, 120) || "insights";
  const ref = input.sourceRef ? String(input.sourceRef).replace(/[^\w-]/g, "").slice(0, 40) || null : null;
  const t = Date.now();
  const existing = await first<SubscriberRow>("SELECT * FROM newsletter_subscribers WHERE email = ?", email);
  if (existing?.status === "active") return { ok: true }; // already confirmed: nothing changes without a token
  if (!allowed) return { ok: true };

  const token = randomToken(24);
  const hash = await sha256Hex(token);
  const ip = await ipHash(input.request);
  let unsub: string;
  if (existing) {
    unsub = existing.unsubscribe_token;
    await run(
      `UPDATE newsletter_subscribers SET status = 'pending', prefs_json = ?, source = ?, source_ref = COALESCE(?, source_ref), consent_text = ?, consent_at = ?,
         ip_hash = ?, verify_token_hash = ?, user_id = COALESCE(user_id, ?), unsubscribed_at = NULL, unsubscribe_reason = NULL WHERE id = ?`,
      JSON.stringify({ topics }), source, ref, CONSENT_TEXT, t, ip, hash, input.userId ?? null, existing.id,
    );
  } else {
    unsub = randomToken(24);
    await run(
      `INSERT INTO newsletter_subscribers (id, email, status, prefs_json, source, source_ref, consent_text, consent_at, ip_hash, verify_token_hash, unsubscribe_token, user_id, created_at)
       VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId("nls_"), email, JSON.stringify({ topics }), source, ref, CONSENT_TEXT, t, ip, hash, unsub, input.userId ?? null, t,
    );
  }
  await sendEmail("newsletter-confirm", email, {
    url: appUrl(`/insights/briefing/confirm?token=${encodeURIComponent(token)}`),
    manage: appUrl(`/insights/briefing/preferences?token=${encodeURIComponent(unsub)}`),
  }, input.userId ?? null);
  return { ok: true };
}

/** Look up a pending subscription by its confirmation token (without changing it). */
export async function pendingByToken(token: string): Promise<SubscriberRow | null> {
  if (!/^[\w-]{16,80}$/.test(token)) return null;
  const row = await first<SubscriberRow>("SELECT * FROM newsletter_subscribers WHERE verify_token_hash = ?", await sha256Hex(token));
  if (!row || row.status !== "pending") return null;
  if ((row.consent_at ?? 0) + CONFIRM_TTL < Date.now()) return null;
  return row;
}

/** Confirm a subscription. Returns the subscriber, or null if the token is invalid or expired. */
export async function confirmSubscription(token: string): Promise<SubscriberRow | null> {
  const row = await pendingByToken(token);
  if (!row) return null;
  const t = Date.now();
  await run("UPDATE newsletter_subscribers SET status = 'active', confirmed_at = ?, verify_token_hash = NULL WHERE id = ?", t, row.id);
  await audit(row.user_id, "newsletter.confirmed", row.id, { source: row.source });
  return { ...row, status: "active", confirmed_at: t, verify_token_hash: null };
}

export async function byManageToken(token: string): Promise<SubscriberRow | null> {
  if (!/^[\w-]{16,80}$/.test(token)) return null;
  return first<SubscriberRow>("SELECT * FROM newsletter_subscribers WHERE unsubscribe_token = ?", token);
}

export async function updatePreferences(token: string, topics: unknown): Promise<SubscriberRow | null> {
  const row = await byManageToken(token);
  if (!row) return null;
  const list = cleanTopics(topics);
  await run("UPDATE newsletter_subscribers SET prefs_json = ? WHERE id = ?", JSON.stringify({ topics: list }), row.id);
  await audit(row.user_id, "newsletter.preferences", row.id, { topics: list });
  return { ...row, prefs_json: JSON.stringify({ topics: list }) };
}

export async function unsubscribe(token: string, how: "page" | "one-click"): Promise<SubscriberRow | null> {
  const row = await byManageToken(token);
  if (!row) return null;
  if (row.status !== "unsubscribed") {
    await run("UPDATE newsletter_subscribers SET status = 'unsubscribed', unsubscribe_reason = 'link', unsubscribed_at = ?, verify_token_hash = NULL WHERE id = ?", Date.now(), row.id);
    await audit(row.user_id, "newsletter.unsubscribed", row.id, { how });
  }
  return { ...row, status: "unsubscribed" };
}

/** Resubscribe from the preferences page (the token proves control of the address, so no new confirmation is needed if it was confirmed before). */
export async function resubscribe(token: string): Promise<SubscriberRow | null> {
  const row = await byManageToken(token);
  if (!row || !row.confirmed_at) return null;
  await run("UPDATE newsletter_subscribers SET status = 'active', unsubscribed_at = NULL, consent_text = ?, consent_at = ? WHERE id = ?", CONSENT_TEXT, Date.now(), row.id);
  await audit(row.user_id, "newsletter.resubscribed", row.id);
  return { ...row, status: "active" };
}

// ---------------------------------------------------------------------------------------------
// Admin import of people who have already agreed to receive the Academy's marketing email.

export const IMPORT_MAX = 2000;

/**
 * Parse pasted CSV or one address per line: `email` or `email,name`. A header row is skipped.
 * Returns valid unique rows plus the lines that were not valid addresses.
 */
/** Split CSV/TSV text into records, honouring quoted fields (with commas, quotes and line breaks inside). */
export function parseCsv(text: string): string[][] {
  const src = String(text ?? "").replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const delim = count("\t") > count(",") && count("\t") >= count(";") ? "\t" : count(";") > count(",") ? ";" : ",";
  const out: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let k = 0; k < src.length; k++) {
    const ch = src[k]!;
    if (quoted) {
      if (ch === '"') { if (src[k + 1] === '"') { cell += '"'; k++; } else quoted = false; }
      else cell += ch;
    } else if (ch === '"' && cell.trim() === "") { quoted = true; cell = ""; }
    else if (ch === delim) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[k + 1] === "\n") k++;
      row.push(cell.trim()); cell = "";
      if (row.some((c) => c !== "")) out.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== "")) out.push(row);
  return out;
}

/**
 * Read an import list: pasted lines or a CSV file (for example a spreadsheet or another email
 * tool's export). With a header row, the email column and First name / Last name / Name columns are
 * found by their headings and every other column is ignored. Without one, the cell containing "@"
 * is the address and the rest of the line is the name.
 */
export function parseImport(text: string): { rows: { email: string; name: string | null }[]; invalid: string[] } {
  const rows: { email: string; name: string | null }[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  const records = parseCsv(text);
  let col: { email: number; name: number; first: number; last: number } | null = null;
  const head = records[0];
  if (head && !head.some((c) => c.includes("@"))) {
    const find = (re: RegExp) => head.findIndex((c) => re.test(c.trim()));
    const email = find(/e-?mail/i);
    if (email >= 0) {
      col = { email, name: find(/^(full\s*name|name|display\s*name|contact\s*name)$/i), first: find(/^(first|given|fore)\s*-?name|^first$/i), last: find(/^(last|sur|family)\s*-?name|^surname$|^last$/i) };
      records.shift();
    }
  }
  for (const rec of records) {
    let email: string, name: string;
    // A pasted line may use a different separator from the first line: read it loosely if the
    // heading-based email cell does not hold an address.
    const loose = !col || !isValidEmail((rec[col.email] ?? "").trim().toLowerCase()) && rec.some((c) => c.includes("@"));
    const cells = loose && rec.length === 1 || loose && col ? rec.flatMap((c) => c.split(/[,;\t]/)).map((c) => c.trim().replace(/^"|"$/g, "").trim()) : rec;
    if (col && !loose) {
      email = (cells[col.email] ?? "").trim();
      const full = col.name >= 0 ? cells[col.name] ?? "" : "";
      name = full || [col.first >= 0 ? cells[col.first] : "", col.last >= 0 ? cells[col.last] : ""].filter(Boolean).join(" ");
    } else {
      const at = cells.findIndex((c) => c.includes("@"));
      if (at < 0) { if (!/^(e-?mail|name|first|full)/i.test(cells[0] ?? "")) invalid.push(cells.join(", ").slice(0, 120)); continue; }
      email = cells[at]!;
      name = cells.filter((_, k) => k !== at).join(" ");
    }
    email = email.replace(/^mailto:/i, "").replace(/^<|>$/g, "").trim().toLowerCase();
    if (!email && col) continue;
    if (!isValidEmail(email)) { invalid.push(cells.join(", ").slice(0, 120)); continue; }
    if (seen.has(email)) continue;
    seen.add(email);
    rows.push({ email, name: name.replace(/\s+/g, " ").trim().slice(0, 120) || null });
  }
  return { rows, invalid };
}

/**
 * Add imported people as active subscribers. The administrator confirms they agreed to receive
 * the Academy's marketing email and describes where; that description is stored as the consent
 * record. Existing subscribers are never changed: in particular anyone who unsubscribed or bounced
 * is never added back.
 */
export async function importSubscribers(input: { rows: { email: string; name: string | null }[]; consentWhere: string; consentAt: number | null; label: string }, actorId: string) {
  const t = Date.now();
  const source = `import:${input.label.replace(/[^\w-]/g, "-").toLowerCase().slice(0, 60) || "list"}`;
  const consent = `Imported by an administrator, who confirmed this person agreed to receive marketing email from the Academy of Legal Assistants. Where: ${input.consentWhere}`;
  let added = 0, skippedActive = 0, skippedOptedOut = 0, skippedPending = 0;
  for (const r of input.rows.slice(0, IMPORT_MAX)) {
    const existing = await first<{ status: string }>("SELECT status FROM newsletter_subscribers WHERE email = ?", r.email);
    if (existing) {
      if (existing.status === "active") skippedActive++;
      else if (existing.status === "pending") skippedPending++;
      else skippedOptedOut++;
      continue;
    }
    await run(
      `INSERT INTO newsletter_subscribers (id, email, name, status, prefs_json, source, consent_text, consent_at, unsubscribe_token, created_at, confirmed_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)`,
      newId("nls_"), r.email, r.name, JSON.stringify({ topics: [...TOPIC_IDS] }), source, consent, input.consentAt ?? t, randomToken(24), t, t,
    );
    added++;
  }
  await audit(actorId, "newsletter.imported", source, { added, skippedActive, skippedPending, skippedOptedOut, consentWhere: input.consentWhere });
  return { added, skippedActive, skippedPending, skippedOptedOut, source };
}

/** Count one visit from an edition's links. Aggregate per edition and day: nothing identifies the person. */
export async function countNewsletterVisit(campaignId: string) {
  const exists = campaignId.startsWith("flw_")
    ? await (await import("./flows")).isFlowTrackingId(campaignId)
    : await first("SELECT 1 FROM newsletter_campaigns WHERE id = ? AND status IN ('sending', 'sent', 'cancelled')", campaignId);
  if (!exists) return;
  const { londonDay } = await import("./time");
  await run("INSERT INTO newsletter_clicks (campaign_id, day, n) VALUES (?, ?, 1) ON CONFLICT(campaign_id, day) DO UPDATE SET n = n + 1", campaignId, londonDay());
}
