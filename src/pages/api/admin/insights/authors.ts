import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { slugify } from "~/lib/server/insights-render";

const KINDS = ["team", "author", "contributor", "reviewer", "guest", "institution"];
const lines = (v: unknown, max: number) => String(v ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, max);

/**
 * Author profiles. Only real people or organisations who have agreed to be named may be added;
 * non-team profiles count as attribution only once an administrator verifies identity and consent.
 */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const back = "/admin/insights/authors";
  b._back = back;
  const t = Date.now();
  try {
    if (b.action === "verify" || b.action === "unverify") {
      const id = str(b.id, "Author", 80, true);
      if (b.action === "verify" && b.confirm !== "1") throw new Invalid("Confirm that this person or organisation is real, that their details are accurate and that they consented to be named.");
      const r = await run("UPDATE ins_authors SET verified_at = ?, updated_at = ? WHERE id = ? AND kind != 'team'", b.action === "verify" ? t : null, t, id);
      if (!r.meta.changes) throw new Invalid("Author not found (team attribution needs no verification).");
      await audit(me.id, b.action === "verify" ? "insights.author_verified" : "insights.author_unverified", id, { confirmed: b.action === "verify" }, ctx.request);
      return backTo(ctx, b, b.action === "verify" ? "Author verified." : "Verification removed.");
    }
    if (b.action === "archive" || b.action === "unarchive") {
      const id = str(b.id, "Author", 80, true);
      if (id === "editorial-team") throw new Invalid("The editorial team attribution cannot be archived.");
      await run("UPDATE ins_authors SET archived = ?, updated_at = ? WHERE id = ?", b.action === "archive" ? 1 : 0, t, id);
      await audit(me.id, `insights.author_${b.action}d`, id, null, ctx.request);
      return backTo(ctx, b, b.action === "archive" ? "Author archived." : "Author restored.");
    }
    if (b.action !== "save") throw new Invalid("Unknown action.");
    const name = str(b.name, "Name", 120, true);
    const kind = KINDS.includes(String(b.kind)) ? String(b.kind) : "author";
    const links = lines(b.links, 6).map((l) => {
      const [label, url] = l.split("|").map((x) => x.trim());
      if (!url || !/^https:\/\/[^\s]+$/.test(url)) throw new Invalid(`Link “${l}” must be “Label | https://…”.`);
      return { label: label.slice(0, 60), url: url.slice(0, 300) };
    });
    const fields = [kind, str(b.role_title, "Role title", 120) || null, str(b.bio, "Biography", 2000) || null, JSON.stringify(lines(b.expertise, 12).map((x) => x.slice(0, 80))), JSON.stringify(links), str(b.image_id, "Image", 60) || null];
    const existing = b.id ? await first<{ id: string; kind: string; name: string }>("SELECT id, kind, name FROM ins_authors WHERE id = ?", String(b.id)) : null;
    if (existing) {
      // Material changes to a verified profile need verifying again.
      const reverify = existing.kind !== "team" && (existing.name !== name || existing.kind !== kind);
      await run(`UPDATE ins_authors SET name = ?, kind = ?, role_title = ?, bio = ?, expertise_json = ?, links_json = ?, image_id = ?, ${reverify ? "verified_at = NULL, " : ""}updated_at = ? WHERE id = ?`, name, ...fields, t, existing.id);
      await audit(me.id, "insights.author_saved", existing.id, { name, kind, reverify }, ctx.request);
      return backTo(ctx, b, reverify ? "Saved. The name or kind changed, so the profile needs verifying again." : "Author saved.");
    }
    if (kind === "team") throw new Invalid("Use “author”, “contributor”, “reviewer”, “guest” or “institution” for new profiles; the editorial team profile already exists.");
    const id = str(b.slug, "Id", 60) || slugify(name);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Invalid("Ids use lower-case letters, digits and hyphens.");
    if (await first("SELECT 1 FROM ins_authors WHERE id = ?", id)) throw new Invalid("An author with that id already exists.");
    await run("INSERT INTO ins_authors (id, name, kind, role_title, bio, expertise_json, links_json, image_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, name, ...fields, t, t);
    await audit(me.id, "insights.author_created", id, { name, kind }, ctx.request);
    return backTo(ctx, b, `“${name}” added. Verify the profile before it is used as attribution.`);
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad", back);
  }
};
