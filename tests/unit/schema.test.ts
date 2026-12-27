import { describe, it, expect } from "vitest";
import { buildGraph, courseNode, membershipNode, orgId, websiteId, typesOf } from "~/lib/seo/schema";
import { DEFAULT_SETTINGS } from "~/lib/server/settings";

const site = "https://academyoflegalassistants.com";
const s = structuredClone(DEFAULT_SETTINGS);
const graph = (o: Partial<Parameters<typeof buildGraph>[0]>) =>
  buildGraph({ site, settings: s, url: `${site}/x`, name: "X", description: "About X", pageType: "WebPage", pageLd: [], ...o }) as { "@context": string; "@graph": any[] };
const byType = (g: { "@graph": any[] }, t: string) => g["@graph"].filter((n) => typesOf(n).includes(t));

describe("structured data graph", () => {
  it("puts the organisation, website and one page node in a single @graph", () => {
    const g = graph({});
    expect(g["@context"]).toBe("https://schema.org");
    expect(byType(g, "EducationalOrganization")).toHaveLength(1);
    expect(byType(g, "WebSite")).toHaveLength(1);
    const [page] = byType(g, "WebPage");
    expect(page["@id"]).toBe(`${site}/x#webpage`);
    expect(page.isPartOf).toEqual({ "@id": websiteId(site) });
    expect(g["@graph"].every((n) => !("@context" in n))).toBe(true);
  });

  it("describes the organisation without invented facts", () => {
    const org = byType(graph({}), "EducationalOrganization")[0];
    expect(org.logo.url).toMatch(/\.png$/);
    for (const k of ["foundingDate", "founder", "aggregateRating", "review", "employee", "telephone", "address"]) expect(org).not.toHaveProperty(k);
    expect(org.email).toBe(s.site.supportEmail);
  });

  it("merges a WebPage and an FAQPage into one page node and fills its name", () => {
    const g = graph({ pageLd: [
      { "@context": "https://schema.org", "@type": "WebPage", name: "Programme", url: `${site}/x`, isPartOf: { "@type": "WebSite", name: "Academy of Legal Assistants", url: site + "/" } },
      { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "Q?", acceptedAnswer: { "@type": "Answer", text: "A." } }] },
    ] });
    expect(byType(g, "WebPage")).toHaveLength(0);
    const [faq] = byType(g, "FAQPage");
    expect(faq["@id"]).toBe(`${site}/x#webpage`);
    expect(faq.name).toBe("Programme");
    expect(faq.isPartOf).toEqual({ "@id": websiteId(site) });
  });

  it("replaces inline copies of the Academy with a reference", () => {
    const g = graph({ pageLd: [{ "@type": "LearningResource", name: "Lesson", provider: { "@type": "EducationalOrganization", name: "Academy of Legal Assistants", url: site + "/" } }] });
    expect(byType(g, "LearningResource")[0].provider).toEqual({ "@id": orgId(site) });
  });

  it("adds a breadcrumb from Home and links it from the page", () => {
    const g = graph({ crumbs: [["/qualification", "Certification"], ["", "Curriculum"]] });
    const [crumbs] = byType(g, "BreadcrumbList");
    expect(crumbs.itemListElement.map((i: any) => [i.position, i.name, i.item])).toEqual([
      [1, "Home", `${site}/`], [2, "Certification", `${site}/qualification`], [3, "Curriculum", `${site}/x`],
    ]);
    expect(byType(g, "WebPage")[0].breadcrumb).toEqual({ "@id": `${site}/x#breadcrumb` });
  });

  it("keeps an article as the page node with its own @id", () => {
    const g = graph({ pageLd: [{ "@type": "Article", "@id": `${site}/x#article`, headline: "H" }] });
    expect(byType(g, "WebPage")).toHaveLength(0);
    expect(byType(g, "Article")[0].isPartOf).toEqual({ "@id": websiteId(site) });
  });
});

describe("course and membership entities", () => {
  it("prices the course offers from settings and marks the credential as the Academy's own", () => {
    const c: any = courseNode(site, s, { name: "ALA Certified Legal Assistant", summary: "S", hours: 80 });
    expect(c.offers.map((o: any) => o.price)).toEqual([(s.pricing.certificationPence / 100).toFixed(2), (s.pricing.completePence / 100).toFixed(2)]);
    expect(c.offers.every((o: any) => o.category === "Paid" && o.priceCurrency === "GBP")).toBe(true);
    expect(c.hasCourseInstance).toMatchObject({ courseMode: "Online", courseWorkload: "PT80H" });
    expect(c.educationalCredentialAwarded.recognizedBy).toEqual({ "@id": orgId(site) });
  });

  it("models membership as a Service, not a Product", () => {
    const m: any = membershipNode(site, s, "Membership");
    expect(m["@type"]).toBe("Service");
    expect(m.offers.map((o: any) => o.priceSpecification.billingDuration)).toEqual(["P1M", "P1Y"]);
  });
});
