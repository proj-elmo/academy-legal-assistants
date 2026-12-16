import { first, run } from "./db";
import { getEnv } from "./env";
import { randomToken } from "./crypto";
import { getSettings } from "./settings";
import { features, type ProfileRow } from "./directory";

/** Profile photos in R2. Type is decided by magic bytes, never by the client's claim. */

export type ImageType = "image/jpeg" | "image/png" | "image/webp";

export function sniffImage(b: Uint8Array): ImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return "image/png";
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

export const PHOTO_KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
const objectKey = (key: string) => `photos/${key}`;

export async function savePhoto(userId: string, file: File): Promise<{ ok: true } | { ok: false; error: string }> {
  const s = await getSettings();
  if (!file || typeof file === "string" || !file.size) return { ok: false, error: "Choose a photo to upload." };
  if (file.size > s.limits.photoMaxBytes) return { ok: false, error: `Photos must be ${Math.floor(s.limits.photoMaxBytes / 1000)} KB or smaller.` };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type) return { ok: false, error: "Photos must be JPEG, PNG or WebP images." };
  const key = randomToken(18);
  const files = getEnv().FILES;
  if (!files) return { ok: false, error: "Photo uploads are not available on this site yet (file storage is not enabled)." };
  await files.put(objectKey(key), bytes, { httpMetadata: { contentType: type } });
  const prev = await first<{ photo_key: string | null }>("SELECT photo_key FROM profiles WHERE user_id = ?", userId);
  await run("UPDATE profiles SET photo_key = ?, updated_at = ? WHERE user_id = ?", key, Date.now(), userId);
  if (prev?.photo_key) await files.delete(objectKey(prev.photo_key)).catch(() => {});
  return { ok: true };
}

export async function removePhoto(userId: string) {
  const prev = await first<{ photo_key: string | null }>("SELECT photo_key FROM profiles WHERE user_id = ?", userId);
  await run("UPDATE profiles SET photo_key = NULL, updated_at = ? WHERE user_id = ?", Date.now(), userId);
  if (prev?.photo_key) await getEnv().FILES?.delete(objectKey(prev.photo_key)).catch(() => {});
}

/** Returns the object and whether it may be cached publicly, or null when not visible to this viewer. */
export async function loadPhoto(key: string, viewer: { id: string; role: string } | null) {
  if (!PHOTO_KEY_RE.test(key)) return null;
  const p = await first<ProfileRow & { owner_status: string }>(
    "SELECT p.*, u.status AS owner_status FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.photo_key = ?",
    key,
  );
  if (!p) return null;
  const isPublic = p.listed === 1 && p.hidden_by_admin === 0 && p.owner_status === "active" && features(await getSettings(), p.tier).has("photo");
  const privileged = !!viewer && (viewer.id === p.user_id || viewer.role === "admin");
  if (!isPublic && !privileged) return null;
  const obj = await getEnv().FILES?.get(objectKey(key));
  if (!obj) return null;
  return { obj, isPublic };
}
