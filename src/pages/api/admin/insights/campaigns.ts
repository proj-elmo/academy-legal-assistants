import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { all, run } from "~/lib/server/db";
import { audit, isValidEmail, rateLimit } from "~/lib/server/security";
import { backTo, Invalid, str, asList } from "~/lib/server/admin";
import { sendEmail } from "~/lib/server/email";
import { campaignEmailData, campaignToWebDraft, countRecipients, createCampaign, generateDigest, getCampaign, newsletterJobs, parseAudience } from "~/lib/server/newsletter";
import { fromLondonInput } from "~/lib/server/insights-admin";
import { parse } from "~/lib/server/insights";
import { createFromPrepared } from "~/lib/server/prepared-email";

/** ALA Briefing campaigns: draft, digest, test send, schedule, start, cancel and web edition. All audited. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const id = String(b.id ?? "");
  b._back = id ? `/admin/email-marketing/campaigns/${id}` : "/admin/email-marketing/campaigns";
  try {
    if (b.action === "create") {
      const nid = await createCampaign({ subject: str(b.subject, "Subject", 150, true) }, me.id);
      b._back = `/admin/email-marketing/campaigns/${nid}`;
      return backTo(ctx, b, "Draft campaign created.");
    }
    if (b.action === "from-prepared") {
      const r = await createFromPrepared(String(b.key ?? ""), me.id);
      if (!r) throw new Invalid("Prepared draft not found.");
      b._back = `/admin/email-marketing/campaigns/${r.id}`;
      return backTo(ctx, b, r.existed ? "This prepared draft was already created; here it is." : "Draft campaign created from the prepared draft. Check it, send yourself a test, then send.", r.existed ? "info" : "ok");
    }
    if (b.action === "digest") {
      const d = await generateDigest(me.id);
      b._back = `/admin/email-marketing/campaigns/${d.id}`;
      return backTo(ctx, b, d.count ? `Digest drafted with ${d.count} article${d.count === 1 ? "" : "s"} published since the last edition.` : "Digest drafted, but no articles were published since the last edition.", d.count ? "ok" : "info");
    }
    const c = await getCampaign(id);
    if (!c) throw new Invalid("Campaign not found.");
    const t = Date.now();
    switch (b.action) {
      case "save": {
        if (c.status !== "draft") throw new Invalid("Only draft campaigns can be edited. Cancel the schedule first.");
        const ids = (Array.isArray(b.article_ids) ? asList(b.article_ids) : String(b.article_ids ?? "").split(/[\s,]+/)).map((x) => x.trim()).filter(Boolean);
        const uniq = [...new Set(ids)].slice(0, 15);
        if (uniq.length) {
          const found = await all<{ id: string }>(`SELECT id FROM ins_articles WHERE id IN (${uniq.map(() => "?").join(",")})`, ...uniq);
          const missing = uniq.filter((x) => !found.some((f) => f.id === x));
          if (missing.length) throw new Invalid(`Unknown article id(s): ${missing.join(", ")}`);
        }
        const topics = String(b.topics ?? "").split(/[,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 12);
        const audience = parseAudience(b.audience);
        await run("UPDATE newsletter_campaigns SET subject = ?, preheader = ?, intro_md = ?, article_ids_json = ?, topics_json = ?, audience = ?, updated_at = ? WHERE id = ?",
          str(b.subject, "Subject", 150, true), str(b.preheader, "Preheader", 200) || null, str(b.intro_md, "Introduction", 5000) || null, JSON.stringify(uniq), JSON.stringify(topics), audience, t, c.id);
        await audit(me.id, "newsletter.campaign_saved", c.id, { articles: uniq.length, topics, audience }, ctx.request);
        return backTo(ctx, b, "Campaign saved.");
      }
      case "test": {
        const raw = String(b.to ?? "").trim();
        const list = raw ? [...new Set(raw.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))] : [me.email];
        if (list.length > 5) throw new Invalid("Send a test to at most 5 addresses at a time.");
        const bad = list.filter((x) => !isValidEmail(x));
        if (bad.length) throw new Invalid(`Not a valid email address: ${bad.join(", ")}`);
        for (let k = 0; k < list.length; k++) if (!(await rateLimit(`nl-test:${me.id}`, 20, 3600))) throw new Invalid("Test send limit reached (20 test emails an hour).");
        const data = await campaignEmailData(c, null, typeof b.test_name === "string" && b.test_name.trim() ? b.test_name.trim().slice(0, 60) : null);
        const subject = b.mark_test === "1" ? `[Test] ${data.subject}` : data.subject;
        const results: string[] = [];
        for (const to of list) {
          const r = await sendEmail("newsletter-campaign", to, { ...data, subject }, me.id, { unsubscribeUrl: data.unsubscribe });
          results.push(`${to} (${r.status})`);
        }
        await audit(me.id, "newsletter.test_sent", c.id, { to: list, marked: b.mark_test === "1" }, ctx.request);
        const failed = results.some((x) => /\((suppressed|failed)\)$/.test(x));
        return backTo(ctx, b, `Test sent to ${results.join(", ")}.`, failed ? "bad" : "ok");
      }
      case "schedule": case "start": {
        if (c.status !== "draft") throw new Invalid("Only a draft can be scheduled.");
        if (!parse<string[]>(c.article_ids_json, []).length && !c.intro_md) throw new Invalid("Add articles or an introduction before sending.");
        const at = b.action === "start" ? t : fromLondonInput(String(b.at ?? ""));
        if (!at || (b.action === "schedule" && at < t + 5 * 60_000)) throw new Invalid("Choose a date and time (Europe/London) at least five minutes ahead.");
        if (b.confirm !== "1") throw new Invalid("Tick the box to confirm sending to subscribers.");
        const recipients = await countRecipients(parse<string[]>(c.topics_json, []), parseAudience(c.audience));
        await run("UPDATE newsletter_campaigns SET status = 'scheduled', scheduled_at = ?, recipients = ?, updated_at = ? WHERE id = ?", at, recipients, t, c.id);
        await audit(me.id, "newsletter.campaign_scheduled", c.id, { at, recipients }, ctx.request);
        if (b.action === "start") {
          const r = await newsletterJobs();
          return backTo(ctx, b, `Sending started: ${r.sent} sent in the first batch; the rest follow hourly within the caps.`);
        }
        return backTo(ctx, b, `Scheduled for ${recipients} current subscriber${recipients === 1 ? "" : "s"}.`);
      }
      case "cancel": {
        if (!["scheduled", "sending"].includes(c.status)) throw new Invalid("Only scheduled or sending campaigns can be cancelled.");
        const to = c.status === "scheduled" ? "draft" : "cancelled";
        await run("UPDATE newsletter_campaigns SET status = ?, scheduled_at = CASE WHEN ? = 'draft' THEN NULL ELSE scheduled_at END, updated_at = ? WHERE id = ?", to, to, t, c.id);
        await audit(me.id, "newsletter.campaign_cancelled", c.id, { from: c.status, to }, ctx.request);
        return backTo(ctx, b, to === "draft" ? "Schedule cancelled; the campaign is a draft again." : "Sending stopped. Emails already sent cannot be recalled.");
      }
      case "web-draft": {
        const aid = await campaignToWebDraft(c, me.id);
        await audit(me.id, "newsletter.web_draft", c.id, { article: aid }, ctx.request);
        b._back = `/admin/insights/articles/${aid}`;
        return backTo(ctx, b, "Web edition created as a draft article. It goes through the normal checks before publication.");
      }
      default: throw new Invalid("Unknown action.");
    }
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad");
  }
};
