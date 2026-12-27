/**
 * Structured data (schema.org JSON-LD) shared across pages.
 *
 * The site describes a small set of entities, each with one stable @id, so search engines can join
 * what every page says into one picture:
 *   {site}/#organization  the Academy (EducationalOrganization)
 *   {site}/#website       the website
 *   {site}/qualification#course   the ALA Certified Legal Assistant programme (Course)
 *   {site}/membership#service     membership (Service)
 * Pages add their own page-level node ({url}#webpage) and, where they show one, a BreadcrumbList
 * ({url}#breadcrumb). Base.astro assembles everything into a single @graph.
 *
 * Rules (CLAUDE.md, BRAND_VOICE.md): no invented facts. No ratings, reviews, founding dates, staff or
 * accreditation. Prices always come from settings. The credential is described as the Academy's own,
 * never as regulated.
 */
import type { Settings } from "~/lib/server/settings";

export type Node = Record<string, unknown>;

/**
 * The Academy's other official profiles (LinkedIn, social accounts, directories), as absolute URLs.
 * Add each one here when it goes live: this is what ties those profiles to this organisation.
 */
export const SAME_AS: string[] = [];

export const orgId = (site: string) => `${site}/#organization`;
export const websiteId = (site: string) => `${site}/#website`;
export const courseId = (site: string) => `${site}/qualification#course`;
export const membershipId = (site: string) => `${site}/membership#service`;
export const ref = (id: string) => ({ "@id": id });

const price = (pence: number) => (pence / 100).toFixed(2);

export function organizationNode(site: string, s: Settings): Node {
  return {
    "@type": "EducationalOrganization",
    "@id": orgId(site),
    name: "Academy of Legal Assistants",
    alternateName: "ALA",
    url: site + "/",
    logo: { "@type": "ImageObject", "@id": `${site}/#logo`, url: `${site}/brand/emblem-512.png`, contentUrl: `${site}/brand/emblem-512.png`, width: 512, height: 512, caption: "Academy of Legal Assistants" },
    image: ref(`${site}/#logo`),
    description: "Online education and certification for legal assistants, legal secretaries and virtual assistants who support law firms in England and Wales.",
    email: s.site.supportEmail,
    contactPoint: { "@type": "ContactPoint", contactType: "customer support", email: s.site.supportEmail, url: `${site}/contact`, availableLanguage: "en-GB", areaServed: "GB" },
    areaServed: [{ "@type": "AdministrativeArea", name: "England" }, { "@type": "AdministrativeArea", name: "Wales" }],
    knowsLanguage: "en-GB",
    ...(SAME_AS.length ? { sameAs: SAME_AS } : {}),
  };
}

export function websiteNode(site: string): Node {
  return { "@type": "WebSite", "@id": websiteId(site), name: "Academy of Legal Assistants", alternateName: "ALA", url: site + "/", inLanguage: "en-GB", publisher: ref(orgId(site)) };
}

/** The programme as a Course, with both enrolment packages as offers (prices from settings). */
export function courseNode(site: string, s: Settings, o: { name: string; summary: string; hours: number; syllabus?: { name: string; description: string; minutes: number }[] }): Node {
  const cur = s.pricing.currency.toUpperCase();
  const offer = (name: string, pence: number, product: string) => ({
    "@type": "Offer", name, category: "Paid", price: price(pence), priceCurrency: cur,
    availability: "https://schema.org/InStock", url: `${site}/checkout/enrol?product=${product}&plan=upfront`, seller: ref(orgId(site)),
  });
  return {
    "@type": "Course",
    "@id": courseId(site),
    name: o.name,
    description: o.summary,
    url: `${site}/qualification`,
    inLanguage: "en-GB",
    provider: ref(orgId(site)),
    isAccessibleForFree: false,
    educationalLevel: "Beginner to intermediate",
    audience: { "@type": "EducationalAudience", educationalRole: "student", audienceType: "Legal assistants, legal secretaries and legal virtual assistants supporting law firms in England and Wales" },
    // The Academy's own private credential: awarded and recognised by the Academy only.
    educationalCredentialAwarded: { "@type": "EducationalOccupationalCredential", name: o.name, credentialCategory: "certificate", recognizedBy: ref(orgId(site)), url: `${site}/qualification` },
    hasCourseInstance: { "@type": "CourseInstance", courseMode: "Online", courseWorkload: `PT${o.hours}H`, inLanguage: "en-GB" },
    offers: [offer("ALA Certification", s.pricing.certificationPence, "certification"), offer("ALA Complete", s.pricing.completePence, "complete")],
    ...(o.syllabus ? { syllabusSections: o.syllabus.map((m) => ({ "@type": "Syllabus", name: m.name, description: m.description, timeRequired: `PT${m.minutes}M` })) } : {}),
  };
}

/** Membership as a subscription Service (not a Product: there is nothing to ship or return). */
export function membershipNode(site: string, s: Settings, description: string): Node {
  const cur = s.pricing.currency.toUpperCase();
  const plan = (name: string, pence: number, duration: string, unit: string) => ({
    "@type": "Offer", name, price: price(pence), priceCurrency: cur, availability: "https://schema.org/InStock", url: `${site}/membership`, seller: ref(orgId(site)),
    priceSpecification: { "@type": "UnitPriceSpecification", price: price(pence), priceCurrency: cur, billingDuration: duration, unitCode: unit, referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitCode: unit } },
  });
  return {
    "@type": "Service",
    "@id": membershipId(site),
    name: "ALA Active membership",
    serviceType: "Professional membership with continuing professional development (CPD)",
    description,
    url: `${site}/membership`,
    provider: ref(orgId(site)),
    areaServed: [{ "@type": "AdministrativeArea", name: "England" }, { "@type": "AdministrativeArea", name: "Wales" }],
    offers: [plan("Monthly", s.pricing.monthlyPence, "P1M", "MON"), plan("Annual", s.pricing.annualPence, "P1Y", "ANN")],
  };
}

/** BreadcrumbList from [href, label] pairs after Home; an empty href marks the current page. */
export function breadcrumbNode(site: string, pageUrl: string, crumbs: [string, string][]): Node {
  return {
    "@type": "BreadcrumbList",
    "@id": `${pageUrl}#breadcrumb`,
    itemListElement: [["/", "Home"] as [string, string], ...crumbs].map(([href, label], i) => ({
      "@type": "ListItem", position: i + 1, name: label, item: href ? site + (href === "/" ? "/" : href) : pageUrl,
    })),
  };
}

const PAGE_TYPES = ["WebPage", "AboutPage", "ContactPage", "FAQPage", "CollectionPage", "ProfilePage", "ItemPage", "SearchResultsPage", "Article", "BlogPosting", "NewsArticle"];
const ARTICLE_TYPES = ["Article", "BlogPosting", "NewsArticle"];
export const typesOf = (n: Node) => ([] as string[]).concat((n?.["@type"] as string | string[]) ?? []);
export const isPageNode = (n: Node) => typesOf(n).some((t) => PAGE_TYPES.includes(t));

/**
 * Assemble one page's @graph. Page-supplied nodes are normalised: per-node @context removed, inline
 * copies of the organisation and website replaced by references, and a separate WebPage + FAQPage
 * pair merged into one page node, so each page has exactly one page-level entity.
 */
export function buildGraph(o: { site: string; settings: Settings; url: string; name: string; description: string; pageType: string; pageLd: Node[]; crumbs?: [string, string][] }): Node {
  const { site } = o;
  const strip = (n: Node): Node => {
    const { "@context": _c, ...rest } = n;
    return rest;
  };
  let nodes = o.pageLd.filter(Boolean).map(strip);
  // Inline organisation/website objects become references to the single shared entities.
  const linkShared = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(linkShared);
    if (!v || typeof v !== "object") return v;
    const n = v as Node;
    const t = typesOf(n);
    if (!n["@id"] && n.name === "Academy of Legal Assistants" && t.some((x) => ["Organization", "EducationalOrganization"].includes(x))) return ref(orgId(site));
    if (t.includes("WebSite") && (n["@id"] === websiteId(site) || n.url === site + "/")) return ref(websiteId(site));
    return Object.fromEntries(Object.entries(n).map(([k, x]) => [k, k.startsWith("@") ? x : linkShared(x)]));
  };
  nodes = nodes.map((n) => linkShared(n) as Node);

  // One page-level node per page.
  const faq = nodes.find((n) => typesOf(n).includes("FAQPage"));
  const plain = nodes.filter((n) => typesOf(n).length === 1 && typesOf(n)[0] === "WebPage");
  if (faq && plain.length) {
    const merged = Object.assign({}, ...plain, faq, { "@type": "FAQPage" });
    nodes = [merged, ...nodes.filter((n) => n !== faq && !plain.includes(n))];
  }
  const crumbsSupplied = nodes.some((n) => typesOf(n).includes("BreadcrumbList"));
  const crumbs = !crumbsSupplied && o.crumbs?.length ? breadcrumbNode(site, o.url, o.crumbs) : null;
  const pageBase = {
    url: o.url, inLanguage: "en-GB", isPartOf: ref(websiteId(site)), publisher: ref(orgId(site)),
    ...(crumbs ? { breadcrumb: ref(`${o.url}#breadcrumb`) } : {}),
  };
  const page = nodes.find(isPageNode);
  if (page) {
    const isArticle = typesOf(page).some((t) => ARTICLE_TYPES.includes(t));
    // Articles keep their own @id (#article) and point at the page they live on; other page nodes
    // take the page's @id and the shared properties they lack.
    if (isArticle) Object.assign(page, { "@id": page["@id"] ?? `${o.url}#article`, isPartOf: ref(websiteId(site)) });
    else Object.assign(page, { "@id": page["@id"] ?? `${o.url}#webpage`, ...Object.fromEntries(Object.entries({ name: o.name, description: o.description, ...pageBase }).filter(([k]) => page[k] === undefined || k === "isPartOf" || k === "publisher")) });
  } else {
    nodes.unshift({ "@type": o.pageType, "@id": `${o.url}#webpage`, name: o.name, description: o.description, ...pageBase });
  }
  return { "@context": "https://schema.org", "@graph": [organizationNode(site, o.settings), websiteNode(site), ...nodes, ...(crumbs ? [crumbs] : [])] };
}
