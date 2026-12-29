import { describe, it, expect } from "vitest";
import { emailRoute, newsletterFrom, TEMPLATE_IDS } from "~/lib/server/email";
import { parseImport } from "~/lib/server/newsletter-public";
import { verifySvix } from "~/lib/server/resend-webhook";

describe("email routing", () => {
  it("sends only marketing (Briefing editions and flows) through Resend; everything else through Cloudflare", () => {
    const env = { EMAIL_PROVIDER: "cloudflare" };
    const marketing = ["newsletter-campaign", "flow-registered"];
    for (const t of marketing) expect(emailRoute(t as (typeof TEMPLATE_IDS)[number], env)).toBe("resend");
    for (const t of TEMPLATE_IDS.filter((x) => !marketing.includes(x))) expect(emailRoute(t, env)).toBe("cloudflare");
    expect(emailRoute("newsletter-confirm", env)).toBe("cloudflare");
    expect(emailRoute("magic-link", { EMAIL_PROVIDER: "resend" })).toBe("resend");
  });
  it("uses the newsletter address when set", () => {
    expect(newsletterFrom({ EMAIL_FROM: "a@x.com", NEWSLETTER_EMAIL_FROM: "b@news.x.com" })).toBe("b@news.x.com");
    expect(newsletterFrom({ EMAIL_FROM: "a@x.com" })).toBe("a@x.com");
  });
});

describe("subscriber import parsing", () => {
  it("reads lines and spreadsheet columns, skips headers and duplicates, reports bad lines", () => {
    const { rows, invalid } = parseImport("Email,Name\nAna@Example.com, Ana Silva\n\nben@example.org\n\"cara@example.net\";\"Cara\"\nnot-an-email\nana@example.com\nName\tdan@example.co.uk");
    expect(rows).toEqual([
      { email: "ana@example.com", name: "Ana Silva" },
      { email: "ben@example.org", name: null },
      { email: "cara@example.net", name: "Cara" },
      { email: "dan@example.co.uk", name: "Name" },
    ]);
    expect(invalid).toEqual(["not-an-email"]);
  });
});

describe("Resend webhook signatures (Svix)", () => {
  const secret = "whsec_" + btoa("0123456789abcdef0123456789abcdef");
  async function sign(id: string, ts: string, body: string) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("0123456789abcdef0123456789abcdef"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${body}`));
    return "v1," + btoa(String.fromCharCode(...new Uint8Array(sig)));
  }
  it("accepts a valid signature and rejects tampering, wrong secrets and old timestamps", async () => {
    const now = 1_800_000_000, ts = String(now), body = '{"type":"email.bounced"}';
    const signature = await sign("msg_1", ts, body);
    expect(await verifySvix(body, { id: "msg_1", timestamp: ts, signature: `v1,bogus ${signature}` }, secret, now)).toBe(true);
    expect(await verifySvix(body + " ", { id: "msg_1", timestamp: ts, signature }, secret, now)).toBe(false);
    expect(await verifySvix(body, { id: "msg_2", timestamp: ts, signature }, secret, now)).toBe(false);
    expect(await verifySvix(body, { id: "msg_1", timestamp: ts, signature }, "whsec_" + btoa("another-secret-of-32-bytes-long!"), now)).toBe(false);
    expect(await verifySvix(body, { id: "msg_1", timestamp: ts, signature }, secret, now + 600)).toBe(false);
    expect(await verifySvix(body, { id: null, timestamp: ts, signature }, secret, now)).toBe(false);
  });
});

import { editionBlocks, firstName } from "~/lib/server/newsletter";
describe("newsletter edition blocks", () => {
  it("personalises, and renders subheadings, lists and a button", () => {
    const md = "# A heading\n\nHi [First name],\n\n## Why it matters\n\n* One **bold**\n* Two\n\n[Start your free lesson](https://academyoflegalassistants.com/x)\n\nKind regards,\nThe Academy";
    const { heading, blocks } = editionBlocks(md, "Priya Shah");
    expect(heading).toBe("A heading");
    expect(blocks[0]).toBe("Hi Priya,");
    expect(blocks[1]).toMatch(/^<h2 [^>]*>Why it matters<\/h2>$/);
    expect(blocks[2]).toMatch(/^<ul /);
    expect(blocks[2]).toContain("<strong>bold</strong>");
    expect(blocks[3]).toMatch(/^<table [^]*href="https:\/\/academyoflegalassistants.com\/x"[^]*Start your free lesson/);
    expect(blocks[4]).toBe("Kind regards,<br>The Academy");
  });
  it("falls back to 'there', escapes names and never makes a button from a non-https link", () => {
    expect(editionBlocks("Hi {first_name},", null).blocks[0]).toBe("Hi there,");
    expect(editionBlocks("Hi [First name],", "<b>Eve</b>").blocks[0]).not.toContain("<b>");
    expect(firstName("  Ana  Silva ")).toBe("Ana");
    expect(editionBlocks("[Click](javascript:alert(1))", null).blocks[0]).not.toMatch(/^<table/);
  });
});

import { formatHourlyRate, parseHourlyRate } from "~/lib/server/directory";
describe("hourly rate", () => {
  it("parses pounds to pence within £15–£500 and formats it back", () => {
    expect(parseHourlyRate("")).toBeNull();
    expect(parseHourlyRate("35")).toBe(3500);
    expect(parseHourlyRate("£37.50")).toBe(3750);
    expect(parseHourlyRate("14.99")).toBe("invalid");
    expect(parseHourlyRate("15")).toBe(1500);
    expect(parseHourlyRate("501")).toBe("invalid");
    expect(parseHourlyRate("35.555")).toBe("invalid");
    expect(parseHourlyRate("abc")).toBe("invalid");
    expect(formatHourlyRate(3500)).toBe("£35 an hour");
    expect(formatHourlyRate(3750)).toBe("£37.50 an hour");
  });
});

import { tagSiteLinks } from "~/lib/server/newsletter";
describe("edition link tagging", () => {
  it("tags links to this site only, once, keeping other parameters", () => {
    const html = '<a href="http://localhost:4321/">Home</a> <a href="http://localhost:4321/first-day?cx=a~b&amp;x=1">Lesson</a> <a href="https://example.com/">Elsewhere</a> <a href="http://localhost:4321/?nl=nlc_other">Tagged</a>';
    const out = tagSiteLinks(html, "nlc_abc123");
    expect(out).toContain('href="http://localhost:4321/?nl=nlc_abc123"');
    expect(out).toContain('href="http://localhost:4321/first-day?cx=a%7Eb&amp;x=1&amp;nl=nlc_abc123"');
    expect(out).toContain('href="https://example.com/"');
    expect(out).toContain('href="http://localhost:4321/?nl=nlc_other"');
  });
});

import { newsletterReplyTo } from "~/lib/server/email";
describe("newsletter reply-to", () => {
  it("uses NEWSLETTER_REPLY_TO, else the address in EMAIL_FROM", () => {
    expect(newsletterReplyTo({ NEWSLETTER_REPLY_TO: "hello@academyoflegalassistants.com", EMAIL_FROM: "x <no@x.com>" } as any)).toBe("hello@academyoflegalassistants.com");
    expect(newsletterReplyTo({ EMAIL_FROM: "Academy of Legal Assistants <hello@academyoflegalassistants.com>" } as any)).toBe("hello@academyoflegalassistants.com");
    expect(newsletterReplyTo({} as any)).toBeNull();
  });
});

import { parseCsv } from "~/lib/server/newsletter-public";
describe("CSV import", () => {
  it("reads quoted fields, semicolons and tabs", () => {
    expect(parseCsv('a,"b, c","d ""e"""\n1,2,3')).toEqual([["a", "b, c", 'd "e"'], ["1", "2", "3"]]);
    expect(parseCsv("a;b\r\n1;2\r\n")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("finds email and name columns by heading and ignores the rest", () => {
    const csv = '\uFEFF"Email Address","First Name","Last Name","Tags","Signed up"\nAna@Example.com,Ana,Smith,"vip, 2026",2026-01-01\nben@example.com,,,x,\nbad,Bad,Row,,\nana@example.com,Dup,,,';
    const r = parseImport(csv);
    expect(r.rows).toEqual([{ email: "ana@example.com", name: "Ana Smith" }, { email: "ben@example.com", name: null }]);
    expect(r.invalid.length).toBe(1);
  });
  it("uses a full Name column when there is one", () => {
    expect(parseImport("Name,E-mail\nCara Jones,cara@example.com").rows).toEqual([{ email: "cara@example.com", name: "Cara Jones" }]);
  });
});

import { parsePrepared, preparedEmails } from "~/lib/server/prepared-email";
describe("prepared email drafts", () => {
  it("parses front matter and body", () => {
    const p = parsePrepared("k", '---\nsubject: "Hello there"\npreheader: Pre\ntopics: Careers, skills\nnote: n\n---\nHi [First name],\n\nBody.\n');
    expect(p).toEqual({ key: "k", subject: "Hello there", preheader: "Pre", topics: ["careers", "skills"], audience: "all", note: "n", body: "Hi [First name],\n\nBody." });
    expect(parsePrepared("k", "no front matter")).toBeNull();
    expect(parsePrepared("k", "---\npreheader: x\n---\nbody")).toBeNull();
  });
  it("ships the first edition and skips the README", () => {
    const list = preparedEmails();
    expect(list.map((p) => p.key)).toContain("2027-01-first-edition");
    expect(list.some((p) => p.key.toLowerCase() === "readme")).toBe(false);
    const first = list.find((p) => p.key === "2027-01-first-edition")!;
    expect(first.subject).toBe("New opportunities to work with UK law firms in 2027");
    expect(first.body.startsWith("Hi [First name],")).toBe(true);
    expect(first.body).toContain("[Start your free lesson](https://academyoflegalassistants.com/)");
  });
});
