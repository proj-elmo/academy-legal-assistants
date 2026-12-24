/**
 * Data for the directory story (About page section and /get-matched). Everything here is
 * either read from the real directory configuration (practice areas, software, availability,
 * enquiry types, tier entitlements) or is an illustration built from the Academy's own
 * fictional law firms. The people in the scenarios are fictional and are labelled as such
 * wherever they appear.
 */
import { AVAILABILITY, PRACTICE_AREAS, SOFTWARE } from "~/lib/server/directory";
import { REQUIREMENTS } from "~/lib/server/enquiries";
import { firmById } from "~/lib/content";
import type { Settings } from "~/lib/server/settings";

const pick = <T,>(list: T[], want: T, fallback = 0): T => (list.includes(want) ? want : list[fallback]!);
const area = (a: string) => pick(PRACTICE_AREAS, a);
const sw = (s: string) => pick(SOFTWARE, s);
const avail = (a: string, i = 0) => pick(AVAILABILITY, a, i);
const req = (r: string) => pick(REQUIREMENTS, r);

export interface DemoPerson {
  name: string;
  initials: string;
  tier: "free" | "certified" | "active";
  years: number;
  headline?: string;
  location?: string;
  availability?: string;
  areas?: string[];
  software?: string[];
}

export interface DemoScenario {
  area: string;
  /** Results before the practice area filter, in the directory's own order (Active, ALA Certified, Registered). */
  before: DemoPerson[];
  /** Indexes into `before` that match the practice area filter. Registered profiles never match it. */
  match: number[];
  sender: { name: string; role: string; firm: string };
  requirement: string;
  message: string;
}

const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const person = (p: Omit<DemoPerson, "initials">): DemoPerson => ({ ...p, initials: initials(p.name) });

const firm = (id: string, role: string, fallback: string) => {
  const f = firmById(id);
  const who = f?.people.find((x: { role: string }) => x.role.toLowerCase().includes(role.toLowerCase())) ?? f?.people[0];
  return { name: who?.name ?? "A partner", role: who?.role ?? "Partner", firm: f?.name ?? fallback };
};

/** The Registered listing that appears in every unfiltered search. A free account shows a name and experience only. */
const registered = person({ name: "Sophie Carrow", tier: "free", years: 3 });

export const SCENARIOS: DemoScenario[] = [
  {
    area: area("Residential conveyancing"),
    before: [
      person({ name: "Amira Haddad", tier: "active", years: 8, headline: "Conveyancing legal assistant: file opening to completion", location: "Leeds", availability: avail("Available now"), areas: [area("Residential conveyancing"), area("Commercial property")], software: [sw("LEAP"), sw("Microsoft Outlook")] }),
      person({ name: "Helen Okafor", tier: "active", years: 11, headline: "Litigation support: bundles and court filing", location: "Manchester", availability: avail("Part-time / limited availability", 2), areas: [area("Litigation and dispute resolution")], software: [sw("iManage")] }),
      person({ name: "Owen Llewellyn", tier: "certified", years: 5, headline: "Property legal assistant", location: "Cardiff", availability: avail("Available from a future date", 1), areas: [area("Residential conveyancing")], software: [sw("Clio")] }),
      registered,
    ],
    match: [0, 2],
    sender: firm("quillfield-property", "Head of Residential", "Quillfield Property Lawyers LLP"),
    requirement: req("Permanent role"),
    message: "We are recruiting a conveyancing assistant to support two fee earners in our residential team. Would you be open to a conversation about the role?",
  },
  {
    area: area("Litigation and dispute resolution"),
    before: [
      person({ name: "Helen Okafor", tier: "active", years: 11, headline: "Litigation support: bundles and court filing", location: "Manchester", availability: avail("Part-time / limited availability", 2), areas: [area("Litigation and dispute resolution"), area("Insolvency")], software: [sw("iManage"), sw("PDF and bundling tools")] }),
      person({ name: "Grace Whitlock", tier: "active", years: 14, headline: "Private client legal assistant", location: "Norwich", availability: avail("Available now"), areas: [area("Private client (wills, probate, trusts)")], software: [sw("Actionstep")] }),
      person({ name: "Rhys Pritchard", tier: "certified", years: 4, headline: "Disputes legal assistant", location: "Bristol", availability: avail("Available now"), areas: [area("Litigation and dispute resolution")], software: [sw("NetDocuments")] }),
      registered,
    ],
    match: [0, 2],
    sender: firm("halberd-row", "Senior Partner", "Halberd Row LLP"),
    requirement: req("Fixed-term or temporary cover"),
    message: "We need cover for a legal assistant on leave from next month, preparing trial bundles for two commercial disputes. Are you available for a fixed term?",
  },
  {
    area: area("Private client (wills, probate, trusts)"),
    before: [
      person({ name: "Grace Whitlock", tier: "active", years: 14, headline: "Private client legal assistant", location: "Norwich", availability: avail("Available now"), areas: [area("Private client (wills, probate, trusts)"), area("Family")], software: [sw("Actionstep"), sw("E-signature platforms")] }),
      person({ name: "Amira Haddad", tier: "active", years: 8, headline: "Conveyancing legal assistant: file opening to completion", location: "Leeds", availability: avail("Available now"), areas: [area("Residential conveyancing")], software: [sw("LEAP")] }),
      person({ name: "Daniel Mensah", tier: "certified", years: 6, headline: "Wills and probate support", location: "Birmingham", availability: avail("Available from a future date", 1), areas: [area("Private client (wills, probate, trusts)")], software: [sw("Clio")] }),
      registered,
    ],
    match: [0, 2],
    sender: firm("quayle-ashworth", "Senior Partner", "Quayle Ashworth Solicitors"),
    requirement: req("Freelance or project support"),
    message: "Our probate team has a backlog of estate administration files. Could you take on freelance support for around three months, working remotely?",
  },
];

export const TIER_LABEL = { active: "Active ALA Certified", certified: "ALA Certified", free: "Registered" } as const;

/** Plain-English names for the profile fields that tier entitlements switch on and off. */
export const FIELD_LABEL: Record<string, string> = {
  name: "Name",
  experience: "Years of experience",
  enquiry: "Enquiry form on your profile",
  headline: "Headline",
  location: "Location",
  availability: "Availability",
  photo: "Photo",
  bio: "About you",
  experienceSummary: "Experience summary",
  employment: "Employment history",
  practiceAreas: "Practice areas",
  software: "Software",
  skills: "Skills",
  qualifications: "Qualifications",
  languages: "Languages",
  certification: "Credential ID with a link to its verification page",
  activeBadge: "Active badge and the date active status runs until",
  revalidationDate: "Date your certification was last renewed",
};
/** Search order is fixed in the directory query, so it is described separately rather than as a field. */
export const FIELD_ORDER = Object.keys(FIELD_LABEL);

export function tierFields(settings: Settings) {
  const e = settings.entitlements;
  return FIELD_ORDER.map((k) => ({
    key: k,
    label: FIELD_LABEL[k]!,
    free: (e.free ?? []).includes(k),
    certified: (e.certified ?? []).includes(k),
    active: (e.active ?? []).includes(k),
  }));
}

export const FILTERS = {
  practiceAreas: PRACTICE_AREAS,
  software: SOFTWARE,
  availability: AVAILABILITY,
  requirements: REQUIREMENTS,
};
