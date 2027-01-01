/**
 * Google Search Console warehouse. Search Console only keeps 16 months of data, so the platform copies
 * each day into D1 (gsc_* tables) and keeps it for good, then writes a monthly gzipped archive to R2
 * once every day of a month is final.
 *
 * Authentication, either of:
 *  - a Google account (OAuth): an admin selects Connect with Google once; the read-only refresh token is
 *    kept encrypted in gsc_auth. Needs the GSC_OAUTH_CLIENT_ID and GSC_OAUTH_CLIENT_SECRET secrets.
 *  - a service account with read access to the property (GSC_SERVICE_ACCOUNT_JSON secret); the access
 *    token comes from a signed JWT (RS256, WebCrypto).
 * The Google account is used when connected. The property is settings.searchConsole.property.
 *
 * The hourly job fetches a few days per run (newest first, then back through the 16 months Google
 * holds), so the first backfill takes a few days and later runs only pick up new days.
 */
import { all, batch, first, run } from "./db";
import { getEnv } from "./env";
import { getSettings } from "./settings";
import { raiseAlert } from "./security";
import { DAY_MS } from "./time";

export const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://searchconsole.googleapis.com/webmasters/v3";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
/** Google holds about 16 months; ask for a little less so the oldest day is not cut off part-way. */
export const GSC_HISTORY_DAYS = 480;
/** Days fetched per run (each day is five requests, plus pages of a large query table). */
const DAYS_PER_RUN = 5;
/** Search Console data is final about three days after the date. */
const NEWEST_LAG_DAYS = 2;
const FINAL_AFTER_DAYS = 5;
const ROW_LIMIT = 25_000;

type Dim = "query" | "page" | "country" | "device";
export interface GscRow { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number }
interface ServiceAccount { client_email: string; private_key: string; token_uri?: string }

// --------------------------------------------------------------------------------------- auth

export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<ServiceAccount>;
    if (typeof j.client_email !== "string" || typeof j.private_key !== "string" || !j.private_key.includes("PRIVATE KEY")) return null;
    return { client_email: j.client_email, private_key: j.private_key, token_uri: j.token_uri };
  } catch { return null; }
}

const b64url = (bytes: Uint8Array | string) => {
  const s = typeof bytes === "string" ? btoa(unescape(encodeURIComponent(bytes))) : btoa(String.fromCharCode(...bytes));
  return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export function pemToDer(pem: string): ArrayBuffer {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\\n/g, "").replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** The signed JWT assertion exchanged for an access token. */
export async function signedAssertion(sa: ServiceAccount, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: GSC_SCOPE, aud: sa.token_uri ?? TOKEN_URL, iat, exp: iat + 3600 }));
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claims}`)));
  return `${header}.${claims}.${b64url(sig)}`;
}

let tokenCache: { token: string; exp: number; email: string } | null = null;

async function accessToken(sa: ServiceAccount): Promise<string> {
  if (tokenCache && tokenCache.email === sa.client_email && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const res = await fetch(sa.token_uri ?? TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: await signedAssertion(sa) }),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!res.ok || !j.access_token) throw new Error(`Google sign-in failed: ${j.error_description ?? j.error ?? res.status}`);
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000, email: sa.client_email };
  return j.access_token;
}

// ------------------------------------------------------------------------------ Google account

const OAUTH_SCOPES = `${GSC_SCOPE} openid email`;
export const OAUTH_CALLBACK = "/api/admin/search-console/callback";

function oauthClient() {
  const env = getEnv();
  return env.GSC_OAUTH_CLIENT_ID && env.GSC_OAUTH_CLIENT_SECRET ? { id: env.GSC_OAUTH_CLIENT_ID, secret: env.GSC_OAUTH_CLIENT_SECRET } : null;
}

async function tokenKey(secret: string) {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`gsc-refresh-token:${secret}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

/** Encrypts the refresh token with a key derived from the OAuth client secret (AES-GCM). */
export async function sealToken(token: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await tokenKey(secret), new TextEncoder().encode(token)));
  return `${b64url(iv)}.${b64url(ct)}`;
}
export async function openToken(sealed: string, secret: string): Promise<string | null> {
  try {
    const [iv, ct] = sealed.split(".");
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv!) }, await tokenKey(secret), fromB64url(ct!));
    return new TextDecoder().decode(pt);
  } catch { return null; }
}

/** The Google sign-in address for Connect with Google (offline access, so a refresh token is returned). */
export function authUrl(origin: string, state: string): string | null {
  const c = oauthClient();
  if (!c) return null;
  const q = new URLSearchParams({ client_id: c.id, redirect_uri: origin + OAUTH_CALLBACK, response_type: "code", scope: OAUTH_SCOPES, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state });
  return `${AUTH_URL}?${q}`;
}

interface GscAuthRow { email: string | null; refresh_token_enc: string; sites_json: string | null; connected_at: number }
async function authRow() {
  return first<GscAuthRow>("SELECT email, refresh_token_enc, sites_json, connected_at FROM gsc_auth WHERE id = 1");
}

export async function listSites(token: string): Promise<{ siteUrl: string; permissionLevel: string }[]> {
  const res = await fetch(`${API}/sites`, { headers: { authorization: `Bearer ${token}` } });
  const j = (await res.json().catch(() => ({}))) as { siteEntry?: { siteUrl: string; permissionLevel: string }[] };
  return (j.siteEntry ?? []).filter((x) => x.permissionLevel !== "siteUnverifiedUser");
}

/** Callback of Connect with Google: exchanges the code, stores the encrypted refresh token and the properties the account can read. */
export async function completeOauth(origin: string, code: string, adminId: string) {
  const c = oauthClient();
  if (!c) throw new Error("Add the GSC_OAUTH_CLIENT_ID and GSC_OAUTH_CLIENT_SECRET secrets first.");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secret, redirect_uri: origin + OAUTH_CALLBACK, grant_type: "authorization_code" }),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; id_token?: string; scope?: string; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) throw new Error(`Google refused the sign-in: ${j.error_description ?? j.error ?? res.status}`);
  if (!j.refresh_token) throw new Error("Google did not return a long-lived permission. Remove the app's access in your Google account settings, then connect again.");
  if (!(j.scope ?? "").includes(GSC_SCOPE)) throw new Error("Search Console access was not granted. Connect again and tick the Search Console permission.");
  let email: string | null = null;
  try { email = JSON.parse(new TextDecoder().decode(fromB64url(j.id_token!.split(".")[1]!))).email ?? null; } catch { /* optional */ }
  const sites = await listSites(j.access_token);
  await run(
    "INSERT OR REPLACE INTO gsc_auth (id, email, refresh_token_enc, sites_json, connected_at, connected_by) VALUES (1, ?, ?, ?, ?, ?)",
    email, await sealToken(j.refresh_token, c.secret), JSON.stringify(sites.map((x) => x.siteUrl)), Date.now(), adminId,
  );
  tokenCache = null;
  return { email, sites: sites.map((x) => x.siteUrl) };
}

export async function disconnectOauth() {
  await run("DELETE FROM gsc_auth WHERE id = 1");
  tokenCache = null;
}

async function oauthAccessToken(row: GscAuthRow, c: { id: string; secret: string }): Promise<string> {
  if (tokenCache && tokenCache.email === `oauth:${row.connected_at}` && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const refresh = await openToken(row.refresh_token_enc, c.secret);
  if (!refresh) throw new Error("The stored Google permission cannot be read (the OAuth client secret changed). Connect with Google again.");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh, client_id: c.id, client_secret: c.secret }),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) {
    if (j.error === "invalid_grant") throw new Error("Google withdrew the permission (revoked, expired, or the app is still in Testing). Connect with Google again.");
    throw new Error(`Google sign-in failed: ${j.error_description ?? j.error ?? res.status}`);
  }
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000, email: `oauth:${row.connected_at}` };
  return j.access_token;
}

/** How the platform reaches Search Console, for the admin page and the job. */
export async function gscConnection() {
  const env = getEnv();
  const sa = parseServiceAccount(env.GSC_SERVICE_ACCOUNT_JSON);
  const client = oauthClient();
  const row = client ? await authRow() : null;
  const method = row ? ("google-account" as const) : sa ? ("service-account" as const) : null;
  return {
    method,
    oauthReady: Boolean(client),
    account: row?.email ?? null,
    connectedAt: row?.connected_at ?? null,
    sites: row?.sites_json ? (JSON.parse(row.sites_json) as string[]) : [],
    keyPresent: Boolean(env.GSC_SERVICE_ACCOUNT_JSON),
    keyValid: Boolean(sa),
    serviceAccount: sa?.client_email ?? null,
  };
}

/** An access token from the Google account if connected, else the service account; null when neither is set up. */
async function gscToken(): Promise<{ token: string; via: string } | null> {
  const client = oauthClient();
  const row = client ? await authRow() : null;
  if (client && row) return { token: await oauthAccessToken(row, client), via: row.email ?? "the connected Google account" };
  const sa = parseServiceAccount(getEnv().GSC_SERVICE_ACCOUNT_JSON);
  if (sa) return { token: await accessToken(sa), via: sa.client_email };
  return null;
}

// --------------------------------------------------------------------------------------- API

async function query(token: string, property: string, date: string, dims: Dim[], startRow = 0): Promise<GscRow[]> {
  const res = await fetch(`${API}/sites/${encodeURIComponent(property)}/searchAnalytics/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ startDate: date, endDate: date, dimensions: dims, type: "web", dataState: "final", rowLimit: ROW_LIMIT, startRow }),
  });
  const j = (await res.json().catch(() => ({}))) as { rows?: GscRow[]; error?: { message?: string; status?: string } };
  if (!res.ok) {
    const msg = j.error?.message ?? String(res.status);
    if (res.status === 403) throw new Error(`Search Console refused access to ${property}. Check the property name matches one the connected account can see, or add the service account as a user of the property. (${msg})`);
    throw new Error(`Search Console error: ${msg}`);
  }
  return j.rows ?? [];
}

async function queryAll(token: string, property: string, date: string, dims: Dim[], maxPages = 8): Promise<GscRow[]> {
  const out: GscRow[] = [];
  for (let p = 0; p < maxPages; p++) {
    const rows = await query(token, property, date, dims, p * ROW_LIMIT);
    out.push(...rows);
    if (rows.length < ROW_LIMIT) break;
  }
  return out;
}

// --------------------------------------------------------------------------------------- state


const utcDay = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const dayTs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** Days still to fetch, newest first: never fetched, pending or errored, or fetched before they were final. */
export async function daysToFetch(now = Date.now(), limit = DAYS_PER_RUN): Promise<string[]> {
  const newest = dayTs(utcDay(now - NEWEST_LAG_DAYS * DAY_MS));
  const oldest = newest - (GSC_HISTORY_DAYS - 1) * DAY_MS;
  const known = new Map((await all<{ date: string; status: string; fetched_at: number }>("SELECT date, status, fetched_at FROM gsc_days WHERE date >= ?", utcDay(oldest))).map((r) => [r.date, r]));
  const out: string[] = [];
  for (let t = newest; t >= oldest && out.length < limit; t -= DAY_MS) {
    const d = utcDay(t), k = known.get(d);
    const stale = k && k.status === "done" && k.fetched_at < t + FINAL_AFTER_DAYS * DAY_MS && now >= t + FINAL_AFTER_DAYS * DAY_MS;
    const retry = k && k.status !== "done" && (k.status === "error" ? now - k.fetched_at > 3_600_000 : now >= t + FINAL_AFTER_DAYS * DAY_MS || now - k.fetched_at > 6 * 3_600_000);
    if (!k || stale || retry) out.push(d);
  }
  return out;
}

const pos = (n: number) => Math.round(n * 100) / 100;

/** Replace one day's rows in the warehouse. */
export async function storeDay(date: string, data: { site: GscRow[]; page: GscRow[]; query: GscRow[]; country: GscRow[]; device: GscRow[] }, final: boolean) {
  const stmts: [string, ...unknown[]][] = [
    ["DELETE FROM gsc_site WHERE date = ?", date], ["DELETE FROM gsc_page WHERE date = ?", date], ["DELETE FROM gsc_query WHERE date = ?", date],
    ["DELETE FROM gsc_country WHERE date = ?", date], ["DELETE FROM gsc_device WHERE date = ?", date],
  ];
  const s = data.site[0];
  if (s) stmts.push(["INSERT INTO gsc_site (date, clicks, impressions, position) VALUES (?, ?, ?, ?)", date, s.clicks, s.impressions, pos(s.position)]);
  for (const r of data.page) stmts.push(["INSERT OR REPLACE INTO gsc_page (date, page, clicks, impressions, position) VALUES (?, ?, ?, ?, ?)", date, r.keys![0], r.clicks, r.impressions, pos(r.position)]);
  for (const r of data.query) stmts.push(["INSERT OR REPLACE INTO gsc_query (date, query, page, clicks, impressions, position) VALUES (?, ?, ?, ?, ?, ?)", date, r.keys![0], r.keys![1], r.clicks, r.impressions, pos(r.position)]);
  for (const r of data.country) stmts.push(["INSERT OR REPLACE INTO gsc_country (date, country, clicks, impressions, position) VALUES (?, ?, ?, ?, ?)", date, r.keys![0], r.clicks, r.impressions, pos(r.position)]);
  for (const r of data.device) stmts.push(["INSERT OR REPLACE INTO gsc_device (date, device, clicks, impressions, position) VALUES (?, ?, ?, ?, ?)", date, r.keys![0], r.clicks, r.impressions, pos(r.position)]);
  stmts.push(["INSERT OR REPLACE INTO gsc_days (date, status, rows, fetched_at, error) VALUES (?, ?, ?, ?, NULL)", date, final ? "done" : "pending", data.query.length, Date.now()]);
  for (let i = 0; i < stmts.length; i += 100) await batch(stmts.slice(i, i + 100));
}

/** Hourly job: fetch the next few days into the warehouse, then archive any completed month to R2. */
export async function searchConsoleJobs(now = Date.now(), limit = DAYS_PER_RUN) {
  const s = await getSettings();
  if (!s.searchConsole.enabled || !s.searchConsole.property) return { skipped: "disabled" };
  const conn = await gscConnection();
  if (!conn.method) {
    if (conn.keyPresent && !conn.keyValid) {
      await raiseAlert("search-console", "warning", "The GSC_SERVICE_ACCOUNT_JSON secret is not a valid Google service account key. Paste the whole downloaded JSON file.");
      return { skipped: "invalid key" };
    }
    return { skipped: "no key" };
  }
  const property = s.searchConsole.property;
  const days = await daysToFetch(now, limit);
  let fetched = 0;
  try {
    const auth = await gscToken();
    if (!auth) return { skipped: "no key" };
    const token = auth.token;
    for (const date of days) {
      try {
        const [site, page, q, country, device] = await Promise.all([
          query(token, property, date, []),
          queryAll(token, property, date, ["page"], 2),
          queryAll(token, property, date, ["query", "page"]),
          query(token, property, date, ["country"]),
          query(token, property, date, ["device"]),
        ]);
        const final = now >= dayTs(date) + FINAL_AFTER_DAYS * DAY_MS || site.length > 0;
        await storeDay(date, { site, page, query: q, country, device }, final);
        fetched++;
      } catch (e) {
        await run("INSERT OR REPLACE INTO gsc_days (date, status, rows, fetched_at, error) VALUES (?, 'error', 0, ?, ?)", date, Date.now(), String((e as Error).message).slice(0, 500));
        throw e;
      }
    }
  } catch (e) {
    await raiseAlert("search-console", "warning", `Search Console sync failed: ${String((e as Error).message).slice(0, 300)}`);
    return { fetched, error: String((e as Error).message).slice(0, 300) };
  }
  const archived = await archiveMonths(now);
  return { fetched, remaining: (await daysToFetch(now, GSC_HISTORY_DAYS)).length, archived };
}

/** Write each fully synced, final month to R2 once (gsc/YYYY-MM.json.gz), as a cold copy of the warehouse. */
export async function archiveMonths(now = Date.now()) {
  const env = getEnv();
  if (!env.FILES) return 0;
  const thisMonth = utcDay(now).slice(0, 7);
  const months = await all<{ month: string; n: number; done: number }>(
    `SELECT substr(date, 1, 7) AS month, COUNT(*) AS n, SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done FROM gsc_days
     WHERE substr(date, 1, 7) < ? AND substr(date, 1, 7) NOT IN (SELECT month FROM gsc_archives) GROUP BY month ORDER BY month LIMIT 3`, thisMonth);
  let written = 0;
  for (const m of months) {
    const [y, mo] = m.month.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(y!, mo!, 0)).getUTCDate();
    if (m.n < daysInMonth || m.done < daysInMonth) continue;
    const like = `${m.month}-%`;
    const tables = {
      site: await all("SELECT * FROM gsc_site WHERE date LIKE ? ORDER BY date", like),
      page: await all("SELECT * FROM gsc_page WHERE date LIKE ? ORDER BY date", like),
      query: await all("SELECT * FROM gsc_query WHERE date LIKE ? ORDER BY date", like),
      country: await all("SELECT * FROM gsc_country WHERE date LIKE ? ORDER BY date", like),
      device: await all("SELECT * FROM gsc_device WHERE date LIKE ? ORDER BY date", like),
    };
    const rows = Object.values(tables).reduce((a, t) => a + t.length, 0);
    const json = JSON.stringify({ version: 1, month: m.month, property: (await getSettings()).searchConsole.property, created_at: Date.now(), tables });
    const gz = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
    const key = `gsc/${m.month}.json.gz`;
    await env.FILES.put(key, gz, { httpMetadata: { contentType: "application/gzip" } });
    await run("INSERT OR REPLACE INTO gsc_archives (month, object_key, rows, bytes, created_at) VALUES (?, ?, ?, ?, ?)", m.month, key, rows, gz.byteLength, Date.now());
    written++;
  }
  return written;
}

// --------------------------------------------------------------------------------------- reports

export interface Totals { clicks: number; impressions: number; ctr: number; position: number }
const totalsSql = "COALESCE(SUM(clicks),0) AS clicks, COALESCE(SUM(impressions),0) AS impressions, CASE WHEN SUM(impressions) > 0 THEN SUM(position * impressions) / SUM(impressions) ELSE 0 END AS position";
const withCtr = <T extends { clicks: number; impressions: number }>(r: T) => ({ ...r, ctr: r.impressions ? r.clicks / r.impressions : 0 });

export async function warehouseSummary() {
  const r = await first<{ days: number; first: string | null; last: string | null; pending: number; errors: number; last_fetch: number | null }>(
    "SELECT SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS days, MIN(date) AS first, MAX(date) AS last, SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors, MAX(fetched_at) AS last_fetch FROM gsc_days");
  const err = await first<{ date: string; error: string }>("SELECT date, error FROM gsc_days WHERE status = 'error' ORDER BY fetched_at DESC LIMIT 1");
  const rows = await first<{ n: number }>("SELECT COUNT(*) AS n FROM gsc_query");
  const archives = await first<{ n: number }>("SELECT COUNT(*) AS n FROM gsc_archives");
  return { days: r?.days ?? 0, first: r?.first ?? null, last: r?.last ?? null, pending: r?.pending ?? 0, errors: r?.errors ?? 0, lastFetch: r?.last_fetch ?? null, lastError: err, queryRows: rows?.n ?? 0, archives: archives?.n ?? 0 };
}

export async function totals(from: string, to: string): Promise<Totals> {
  const r = await first<{ clicks: number; impressions: number; position: number }>(`SELECT ${totalsSql} FROM gsc_site WHERE date BETWEEN ? AND ?`, from, to);
  return withCtr(r ?? { clicks: 0, impressions: 0, position: 0 });
}

export async function dailySite(from: string, to: string) {
  return all<{ date: string; clicks: number; impressions: number; position: number }>("SELECT date, clicks, impressions, position FROM gsc_site WHERE date BETWEEN ? AND ? ORDER BY date", from, to);
}

export async function topQueries(from: string, to: string, limit = 50, search = "") {
  const rows = await all<{ query: string; clicks: number; impressions: number; position: number; pages: number }>(
    `SELECT query, ${totalsSql}, COUNT(DISTINCT page) AS pages FROM gsc_query WHERE date BETWEEN ? AND ?${search ? " AND query LIKE ?" : ""} GROUP BY query ORDER BY clicks DESC, impressions DESC LIMIT ?`,
    ...[from, to, ...(search ? [`%${search}%`] : []), limit]);
  return rows.map(withCtr);
}

export async function topPages(from: string, to: string, limit = 50) {
  const rows = await all<{ page: string; clicks: number; impressions: number; position: number }>(
    `SELECT page, ${totalsSql} FROM gsc_page WHERE date BETWEEN ? AND ? GROUP BY page ORDER BY clicks DESC, impressions DESC LIMIT ?`, from, to, limit);
  return rows.map(withCtr);
}

export async function breakdown(table: "gsc_country" | "gsc_device", from: string, to: string) {
  const col = table === "gsc_country" ? "country" : "device";
  const rows = await all<{ key: string; clicks: number; impressions: number; position: number }>(
    `SELECT ${col} AS key, ${totalsSql} FROM ${table} WHERE date BETWEEN ? AND ? GROUP BY ${col} ORDER BY clicks DESC, impressions DESC LIMIT 15`, from, to);
  return rows.map(withCtr);
}
