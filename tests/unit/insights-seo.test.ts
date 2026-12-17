import { describe, it, expect, vi } from "vitest";
vi.mock("~/lib/server/env", () => ({ getEnv: () => ({}), appUrl: (p: string) => "https://academyoflegalassistants.com" + p }));
import {
  anchorCandidates, anchorFromTitle, applyFindReplace, auditActor, bestHeading, bfsDepth, chooseAnchor, extractLinks, findingId, linkPhrases,
  normaliseHref, proposeLinkInsertion, scoreCandidate, type PageProfile,
} from "~/lib/engine/seo-graph";
import { tfidf, tokens } from "~/lib/engine/text";
import { validateArchitecture, normPath, bestAnswer } from "~/lib/server/seo-registry";
import { landingsOf } from "~/lib/server/insights-analytics";
import { parseArticleFile } from "~/lib/server/insights-api";
import { conflictKind } from "~/lib/server/seo-audit";

const profile = (p: Partial<PageProfile> & { id: string; title: string }): PageProfile => ({
  url: "/" + p.id, pageType: "article", status: "live", clusterId: null, cornerstoneId: null, isCornerstone: false, queries: [], entities: [], products: [], modules: [], source: "article",
  vec: tfidf(tokens([p.title, ...(p.queries ?? []), ...(p.entities ?? [])].join(" "))), ...p,
});

describe("finding ids", () => {
  it("are deterministic kind:page[:detail]", () => {
    expect(findingId("orphan", "article:x")).toBe("orphan:article:x");
    expect(findingId("broken-link", "page:/about", "/missing")).toBe("broken-link:page:/about:/missing");
    expect(findingId("missing-cornerstone", null)).toBe("missing-cornerstone:-");
    expect(findingId("broken-link", "page:/a", "/b")).toBe(findingId("broken-link", "page:/a", "/b"));
  });
});

describe("click depth BFS", () => {
  it("computes shortest depth from several starts and leaves unreachable pages out", () => {
    const edges: [string, string][] = [["/", "/a"], ["/a", "/b"], ["/b", "/c"], ["/c", "/d"], ["/insights", "/insights/x"], ["/insights/x", "/c"], ["/island", "/island2"]];
    const d = bfsDepth(edges, ["/", "/insights"]);
    expect(d.get("/")).toBe(0);
    expect(d.get("/a")).toBe(1);
    expect(d.get("/c")).toBe(2); // via /insights/x, shorter than / → a → b → c
    expect(d.get("/d")).toBe(3);
    expect(d.has("/island2")).toBe(false);
  });
  it("handles cycles", () => {
    const d = bfsDepth([["/", "/a"], ["/a", "/"], ["/a", "/b"], ["/b", "/a"]], ["/"]);
    expect(d.get("/b")).toBe(2);
  });
});

describe("recommendation scoring", () => {
  const corner = profile({ id: "corner", title: "How to become a legal assistant", queries: ["how to become a legal assistant"], isCornerstone: true, clusterId: "careers" });
  const support = profile({ id: "support", title: "Legal assistant interview questions", queries: ["legal assistant interview questions"], clusterId: "careers", cornerstoneId: "corner" });
  const unrelated = profile({ id: "tech", title: "Cybersecurity basics for remote teams", queries: ["cybersecurity for law firms"], clusterId: "tech" });
  const cert = profile({ id: "cert", title: "Legal assistant certification", queries: ["legal assistant certification"], pageType: "commercial", products: ["certification"], source: "static" });
  it("rewards the cornerstone relationship and the cluster", () => {
    const s = scoreCandidate(support, corner);
    expect(s.kind).toBe("cornerstone");
    expect(s.reasons.join(" ")).toMatch(/cornerstone/);
    expect(s.score).toBeGreaterThan(scoreCandidate(support, unrelated).score);
  });
  it("cornerstones are pointed at their supporting pages", () => {
    expect(scoreCandidate(corner, support).reasons.join(" ")).toMatch(/supporting page/);
  });
  it("adds a commercial next step only for a shared product", () => {
    const withProduct = scoreCandidate({ ...corner, products: ["certification"] }, cert);
    const without = scoreCandidate(corner, cert);
    expect(withProduct.score).toBeGreaterThan(without.score);
    expect(withProduct.kind).toBe("commercial");
  });
  it("is deterministic and bounded", () => {
    const a = scoreCandidate(support, corner), b = scoreCandidate(support, corner);
    expect(a).toEqual(b);
    expect(a.score).toBeLessThanOrEqual(1);
  });
});

describe("anchor text", () => {
  it("tidies titles", () => {
    expect(anchorFromTitle("Legal assistant certification | ALA")).toBe("Legal assistant certification");
    expect(anchorFromTitle("What does a legal assistant do?")).toBe("What does a legal assistant do");
  });
  it("varies anchors: avoids reusing an exact-match anchor already used for the destination", () => {
    const c = anchorCandidates({ title: "How to become a legal assistant in England and Wales", queries: ["how to become a legal assistant", "legal assistant career path"] });
    expect(c[0]).toBe("how to become a legal assistant");
    const used = new Map<string, number>([["how to become a legal assistant", 3]]);
    expect(chooseAnchor(c, used)).not.toBe("how to become a legal assistant");
    expect(chooseAnchor(c, new Map())).toBe("how to become a legal assistant");
  });
  it("prefers an anchor that appears naturally in the source text", () => {
    const c = ["legal assistant certification", "professional certification"];
    expect(chooseAnchor(c, new Map(), "Many employers value professional certification alongside experience.")).toBe("professional certification");
  });
  it("builds multi-word phrases without stopword edges", () => {
    const p = linkPhrases({ title: "Managing deadlines in a law firm", queries: ["managing deadlines in a law firm"] });
    expect(p).toContain("managing deadlines");
    expect(p.every((x) => !/^(in|a|the) |\s(in|a|the)$/.test(x))).toBe(true);
  });
});

describe("amendment text insertion", () => {
  const body = [
    "## Starting out", "",
    "Most people begin by learning how a law firm handles deadlines and correspondence. Managing deadlines in a law firm is a core skill for every assistant.", "",
    "```process", "Managing deadlines in a law firm | step", "```", "",
    "### Tools", "", "See [our guide to managing deadlines](/insights/other) for more on diaries and key dates.", "",
  ].join("\n");
  it("wraps a link around a matching phrase in a unique sentence and nothing else", () => {
    const ins = proposeLinkInsertion(body, ["managing deadlines in a law firm"], "/insights/managing-deadlines-in-a-law-firm")!;
    expect(ins).not.toBeNull();
    expect(ins.find).toBe("Managing deadlines in a law firm is a core skill for every assistant.");
    expect(ins.replace).toBe("[Managing deadlines in a law firm](/insights/managing-deadlines-in-a-law-firm) is a core skill for every assistant.");
    const next = applyFindReplace(body, ins.find, ins.replace)!;
    expect(next.replace(/\[([^\]]+)\]\(\/insights\/managing-deadlines-in-a-law-firm\)/, "$1")).toBe(body);
    expect(next).toContain("```process\nManaging deadlines in a law firm | step\n```"); // fences untouched
  });
  it("never links inside an existing link, heading or fence", () => {
    expect(proposeLinkInsertion(body, ["guide to managing deadlines"], "/insights/x")).toBeNull();
    expect(proposeLinkInsertion(body, ["starting out"], "/insights/x")).toBeNull();
  });
  it("refuses when the body already links to the destination", () => {
    expect(proposeLinkInsertion(body, ["diaries"], "/insights/other")).toBeNull();
  });
  it("applyFindReplace requires exactly one occurrence", () => {
    expect(applyFindReplace("a b a", "a", "c")).toBeNull();
    expect(applyFindReplace("a b", "x", "c")).toBeNull();
    expect(applyFindReplace("a b", "b", "c")).toBe("a c");
  });
  it("picks the most relevant heading for a location hint", () => {
    expect(bestHeading(["Starting out", "Managing your diary and deadlines", "Pay"], ["managing deadlines"])).toBe("Managing your diary and deadlines");
  });
});

describe("HTML link extraction", () => {
  const html = `<html><head><title>About | ALA</title></head><body><header><nav><a href="/qualification">Qualification</a></nav></header>
    <main><h2>Who we are</h2><p>Read <a href="/insights/how-to-become-a-legal-assistant">how to become a legal assistant</a>, <a href="https://academyoflegalassistants.com/membership/">membership</a>,
    <a href="/Curriculum">curriculum</a>, <a href="https://gov.uk/x">gov</a>, <a href="#top">top</a>, <a href="/insights/x?utm=1">x</a>, <a href="/insights?category=careers">careers</a></p></main>
    <footer><a href="/privacy">Privacy</a></footer></body></html>`;
  const r = extractLinks(html, ["https://academyoflegalassistants.com"]);
  it("classifies by location and normalises paths", () => {
    expect(r.title).toBe("About | ALA");
    expect(r.headings).toEqual(["Who we are"]);
    const by = Object.fromEntries(r.links.map((l) => [l.href, l]));
    expect(by["/qualification"].location).toBe("nav");
    expect(by["/privacy"].location).toBe("footer");
    expect(by["/insights/how-to-become-a-legal-assistant"].location).toBe("body");
    expect(by["/membership"].noncanonical).toBe(true); // trailing slash
    expect(by["/curriculum"].noncanonical).toBe(true); // upper case
    expect(by["/insights/x"].noncanonical).toBe(true); // query on an article URL
    expect(by["/insights"].noncanonical).toBe(false); // a filter link is intended
    expect(r.links.some((l) => l.href.includes("gov.uk"))).toBe(false);
    expect(r.links.some((l) => l.href === "#top")).toBe(false);
  });
  it("normaliseHref keeps meaningful queries for referral and checkout paths", () => {
    expect(normaliseHref("/r/ABC?c=x", [])!.path).toBe("/r/abc?c=x");
    expect(normaliseHref("/fonts/x.woff2", [])).toBeNull();
  });
});

describe("architecture validation", () => {
  it("drops invalid entries with messages and keeps the rest", () => {
    const r = validateArchitecture({
      clusters: [{ id: "careers", name: "Careers", cornerstone: "/insights/how-to-become-a-legal-assistant/", questions: ["How?"] }, { id: "Bad Id", name: "x" }],
      pages: [{ url: "/qualification/", title: "Q", pageType: "commercial", cluster: "careers", cornerstoneOf: "nope" }, { url: "/insights/x", title: "x", pageType: "article" }, { url: "/a", title: "A", pageType: "weird" }],
      tags: [{ id: "t", name: "T" }, { id: "t", name: "dup" }],
      proposals: [{ title: "Something", decision: "merge", into: "x" }],
    });
    expect(r.data.clusters.map((c) => c.id)).toEqual(["careers"]);
    expect(r.data.clusters[0].cornerstone).toBe("/insights/how-to-become-a-legal-assistant");
    expect(r.data.pages.map((p) => p.url)).toEqual(["/qualification", "/a"]);
    expect(r.data.pages[0].cornerstoneOf).toBeNull();
    expect(r.data.pages[1].pageType).toBe("utility");
    expect(r.data.tags).toHaveLength(1);
    expect(r.errors.join(" ")).toMatch(/Bad Id|lower-case/);
    expect(r.errors.join(" ")).toMatch(/article pages/);
    expect(validateArchitecture("nope").errors.length).toBe(1);
  });
  it("normalises paths", () => {
    expect(normPath("https://academyoflegalassistants.com/membership/?x=1#y")).toBe("/membership");
    expect(normPath("about")).toBe("/about");
  });
  it("finds the page answering a question", () => {
    const pages = [{ id: "a", title: "Legal assistant salary guide", primary_query: "legal assistant salary", related_queries_json: null, status: "live" },
      { id: "b", title: "How to become a legal assistant", primary_query: "how to become a legal assistant", related_queries_json: '["legal assistant career path"]', status: "live" }];
    expect(bestAnswer("How do I become a legal assistant?", pages)!.id).toBe("b");
  });
});

describe("attribution landings", () => {
  it("first touch is the earliest landing, last touch the latest; same-day internal clicks are not landings", () => {
    const t = Date.UTC(2026, 11, 1, 10);
    const views = [
      { ts: t, path: "/insights/how-to-become-a-legal-assistant", referrer: "https://www.google.com/", visitor: "c:1" },
      { ts: t + 60_000, path: "/qualification", referrer: null, visitor: "c:1" },
      { ts: t + 3 * 86_400_000, path: "/insights/legal-assistant-qualifications", referrer: null, visitor: "c:1" },
      { ts: t + 3 * 86_400_000 + 1000, path: "/pricing", referrer: null, visitor: "c:1" },
    ];
    const r = landingsOf(views);
    expect(r.first!.path).toBe("/insights/how-to-become-a-legal-assistant");
    expect(r.last!.path).toBe("/insights/legal-assistant-qualifications");
    expect(landingsOf([]).first).toBeNull();
  });
});

describe("article files and helpers", () => {
  it("parses JSON front matter fenced by ---", () => {
    const f = parseArticleFile('---\n{"slug":"a-b","title":"Hello world"}\n---\n## Heading\n\nBody');
    expect(f.fm.slug).toBe("a-b");
    expect(f.body.startsWith("## Heading")).toBe(true);
    expect(() => parseArticleFile("no front matter")).toThrow();
    expect(() => parseArticleFile("---\n{bad}\n---\nx")).toThrow(/valid JSON/);
  });
  it("classifies conflicts", () => {
    expect(conflictKind({ scores: { query: 0.8, title: 0, body: 0 }, commercial: false, intentClash: true })).toBe("same-query");
    expect(conflictKind({ scores: { query: 0.8, title: 0, body: 0 }, commercial: true, intentClash: false })).toBe("commercial-competition");
    expect(conflictKind({ scores: { query: 0.3, title: 0.2, body: 0.6 }, commercial: false, intentClash: false })).toBe("content-similarity");
  });
  it("maps actors to audit user ids", () => {
    expect(auditActor("user:u1")).toBe("u1");
    expect(auditActor("u1")).toBe("u1");
    expect(auditActor("agent:agt_1")).toBeNull();
    expect(auditActor("system:linker")).toBeNull();
  });
});
