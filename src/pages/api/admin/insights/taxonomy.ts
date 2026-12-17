import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, intIn, str } from "~/lib/server/admin";
import { slugify } from "~/lib/server/insights-render";
import { mergeTag } from "~/lib/server/insights-admin";

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Categories (edit only), tags (create, rename, describe, archive, merge) and series. All audited. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const back = "/admin/insights/taxonomy";
  b._back = back + (String(b.action).startsWith("tag") ? "#tags" : String(b.action).startsWith("series") ? "#series" : "#categories");
  const t = Date.now();
  try {
    switch (b.action) {
      case "category-save": {
        const id = str(b.id, "Category", 60, true);
        const r = await run("UPDATE ins_categories SET name = ?, description = ?, sort = ? WHERE id = ?", str(b.name, "Name", 80, true), str(b.description, "Description", 400) || null, intIn(b.sort, "Sort", -1000, 1000), id);
        if (!r.meta.changes) throw new Invalid("Category not found.");
        await audit(me.id, "insights.category_saved", id, { name: b.name }, ctx.request);
        return backTo(ctx, b, "Category saved.");
      }
      case "tag-create": {
        const name = str(b.name, "Tag name", 60, true);
        const id = str(b.id, "Tag id", 60) || slugify(name);
        if (!ID.test(id)) throw new Invalid("Tag ids use lower-case letters, digits and hyphens.");
        if (await first("SELECT 1 FROM ins_tags WHERE id = ?", id)) throw new Invalid("A tag with that id already exists.");
        await run("INSERT INTO ins_tags (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?)", id, name, str(b.description, "Description", 400) || null, t, t);
        await audit(me.id, "insights.tag_created", id, { name }, ctx.request);
        return backTo(ctx, b, `Tag “${name}” created.`);
      }
      case "tag-save": {
        const id = str(b.id, "Tag", 60, true);
        const r = await run("UPDATE ins_tags SET name = ?, description = ?, updated_at = ? WHERE id = ?", str(b.name, "Tag name", 60, true), str(b.description, "Description", 400) || null, t, id);
        if (!r.meta.changes) throw new Invalid("Tag not found.");
        await audit(me.id, "insights.tag_saved", id, { name: b.name }, ctx.request);
        return backTo(ctx, b, "Tag saved.");
      }
      case "tag-archive": case "tag-unarchive": {
        const id = str(b.id, "Tag", 60, true);
        const to = b.action === "tag-archive" ? "archived" : "active";
        const r = await run("UPDATE ins_tags SET status = ?, updated_at = ? WHERE id = ? AND status != 'merged'", to, t, id);
        if (!r.meta.changes) throw new Invalid("Tag not found or already merged.");
        await audit(me.id, `insights.tag_${to}`, id, null, ctx.request);
        return backTo(ctx, b, to === "archived" ? "Tag archived. Articles keep it, but it is no longer offered or shown as a filter." : "Tag restored.");
      }
      case "tag-merge": {
        if (b.confirm !== "1") throw new Invalid("Tick the box to confirm the merge.");
        const n = await mergeTag(str(b.id, "Tag", 60, true), str(b.into, "Merge into", 60, true), me.id);
        return backTo(ctx, b, `Tag merged; ${n} article tag${n === 1 ? "" : "s"} re-pointed.`);
      }
      case "series-create": {
        const name = str(b.name, "Series name", 100, true);
        const id = str(b.id, "Series id", 60) || slugify(name);
        if (!ID.test(id)) throw new Invalid("Series ids use lower-case letters, digits and hyphens.");
        if (await first("SELECT 1 FROM ins_series WHERE id = ?", id)) throw new Invalid("A series with that id already exists.");
        await run("INSERT INTO ins_series (id, name, description, created_at) VALUES (?, ?, ?, ?)", id, name, str(b.description, "Description", 400) || null, t);
        await audit(me.id, "insights.series_created", id, { name }, ctx.request);
        return backTo(ctx, b, `Series “${name}” created.`);
      }
      case "series-save": {
        const id = str(b.id, "Series", 60, true);
        const r = await run("UPDATE ins_series SET name = ?, description = ?, archived = ? WHERE id = ?", str(b.name, "Series name", 100, true), str(b.description, "Description", 400) || null, b.archived === "1" ? 1 : 0, id);
        if (!r.meta.changes) throw new Invalid("Series not found.");
        await audit(me.id, "insights.series_saved", id, { name: b.name, archived: b.archived === "1" }, ctx.request);
        return backTo(ctx, b, "Series saved.");
      }
      default: throw new Invalid("Unknown action.");
    }
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad", back);
  }
};
