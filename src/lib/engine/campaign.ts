/**
 * Campaign landing pages: configuration schema, templates, variant assignment and experiment
 * statistics. Pure functions only (no database), shared by the server, the admin editor and tests.
 *
 * Copy may contain {placeholders} that are filled from central settings and content at render
 * time ({certification}, {examPass}, {lessons} ...), so no price, pass mark or count is typed into
 * a campaign. Unknown placeholders are left visible so an editor notices them.
 */

export const SECTION_IDS = ["welcome", "programme", "directory", "learning", "pathway", "benefits", "pricing", "evidence", "faq", "closing"] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export const SECTION_LABELS: Record<SectionId, string> = {
  welcome: "Personalised welcome",
  programme: "Employer-led certification",
  directory: "Directory demonstration",
  learning: "Learning showcase",
  pathway: "Certification pathway",
  benefits: "Career benefits",
  pricing: "Pricing and instalments",
  evidence: "Approved testimonials and evidence",
  faq: "Frequently asked questions",
  closing: "Closing call to action",
};

export const HERO_VISUALS = ["platform", "directory", "certificate"] as const;
export type HeroVisual = (typeof HERO_VISUALS)[number];

export interface Block { heading: string; body: string[] }
export interface EvidenceItem { quote: string; name: string; role: string; approved: boolean; note?: string }

export interface CampaignConfig {
  /** The partner shown in the co-brand lock-up. Logo: a same-site path, shown only when the linked partner's branding is approved (or there is no partner record). */
  partner: { name: string; logo: string | null; url: string | null };
  eyebrow: string;
  headline: string;
  intro: string[];
  /** CTA labels. Destinations are fixed by the framework (free lesson, programme section, checkout). */
  primaryCta: string;
  secondaryCta: string;
  /** The reassurance under the primary CTA, e.g. "No payment details are needed for the free lesson." */
  freeNote: string;
  heroVisual: HeroVisual;
  welcome: Block;
  programme: Block;
  directory: Block;
  learning: Block;
  pathway: Block;
  benefits: { heading: string; intro: string; items: { title: string; body: string }[] };
  pricing: Block;
  evidence: { heading: string; items: EvidenceItem[] };
  faq: { heading: string; items: { q: string; a: string }[] };
  closing: { heading: string; body: string };
  sections: { id: SectionId; visible: boolean }[];
  /** Campaign identifier recorded with referrals (?c=). */
  campaign: string | null;
  seo: { title: string; description: string };
}

/** What an experiment variant may change. Anything not set falls back to the campaign configuration. */
export interface VariantOverrides {
  headline?: string;
  intro?: string[];
  primaryCta?: string;
  secondaryCta?: string;
  heroVisual?: HeroVisual;
  /** A full section order (visibility still comes from the campaign). Used to test directory or pricing placement. */
  order?: SectionId[];
}
export interface Variant { id: string; label: string; weight: number; overrides: VariantOverrides }
export interface Experiment {
  status: "off" | "running" | "paused" | "ended";
  name: string;
  variants: Variant[];
  startedAt: number | null;
  endedAt: number | null;
  /** Minimum visitors per variant before a result can be called. */
  minVisitorsPerVariant: number;
  /** Minimum paid enrolments per variant before a result can be called. */
  minPurchasesPerVariant: number;
  /** Minimum days running before a result can be called. */
  minDays: number;
}

export const DEFAULT_EXPERIMENT: Experiment = {
  status: "off", name: "", variants: [], startedAt: null, endedAt: null,
  minVisitorsPerVariant: 300, minPurchasesPerVariant: 10, minDays: 14,
};

const defaultSections = (): CampaignConfig["sections"] => SECTION_IDS.map((id) => ({ id, visible: true }));

// ------------------------------------------------------------------ templates

/** Copy shared by templates. Placeholders are filled at render time from settings and content. */
const COMMON_FAQ = {
  noExperience: { q: "Do I need previous legal experience?", a: "No. There are no entry requirements. The programme starts with foundation modules on how the legal profession and law firms work, then moves into practice skills and practice areas. If you already work in legal support, you will move quickly through material you know, but every candidate passes the same assessments." },
  overseas: { q: "Can I complete the programme from outside the UK?", a: "Yes. Study, assessments and the final examination all take place online, so you can complete the programme from anywhere. The content is written for the law and practice of England and Wales, which is what firms here expect their support staff to know. Prices are charged in pounds sterling." },
  difficulty: { q: "How difficult are the examinations?", a: "They are designed to test whether you can do the work, not whether you can memorise a textbook. Each module ends with a graded assessment of {moduleQuestions} questions with a pass mark of {modulePass}%. The certification simulations ask you to complete tasks at a fictional firm, with a pass mark of {simPass}%. The final examination has {examQuestions} questions across every competency, in {examTime}, with a pass mark of {examPass}%. The free lesson gives you a fair sense of the style." },
  duration: { q: "How long does certification take?", a: "The programme contains {lessons} lessons and {simulations} law firm simulations, about {hours} hours of study in total. There is no fixed timetable, so how long it takes depends on the time you give it each week." },
  alongside: { q: "Can I study alongside existing client work?", a: "Yes. You study online at your own pace and your progress is saved as you go, so you can fit lessons around client work. There are no live classes to attend and no deadlines between modules." },
  retake: { q: "What happens if I fail an examination?", a: "You can try again. Module assessments allow up to {moduleAttempts} attempts in any 24 hours. After an unsuccessful final examination there is a waiting period of {examCooldown} days so that you can revise the competencies where you lost marks; {examAttemptsRule} Your competency report shows where to focus." },
  profile: { q: "What does my directory profile include?", a: "With a free account you can list a basic profile showing your name and stated experience, and firms can send you an enquiry through it. Once you are certified your profile can also show {certifiedFields}. Your credential ID links to the Academy's verification page. Details you enter yourself, such as experience and practice areas, are self-declared; your certification status is confirmed by the Academy." },
  contact: { q: "Can law firms contact me directly?", a: "Firms contact you through the platform. They send an enquiry from your profile and you receive it in your Academy inbox and by email, then decide whether to reply. Your email address and phone number are never published in the directory." },
  instalments: { q: "How do instalments work?", a: "ALA Complete ({complete}) can be paid in one payment or in {instalments} interest-free monthly instalments: {instalmentPlan}. The total is the same either way and there are no fees. You can study from the first payment. Instalments need to be up to date before you sit the final examination." },
  verification: { q: "How do I maintain my verification status?", a: "Certification, once earned, does not expire: you remain ALA Certified. Active ALA Certified status is separate and shows that your certification year is current. It needs a current membership ({monthly} a month or {annual} a year) and {cpdUnits} Academy CPD units passed in each certification year. ALA Complete includes membership for the first {monthsText} from the day you are certified." },
  guarantee: { q: "Does certification guarantee work?", a: "No. Certification is evidence of what you know, which firms can check with the Academy. Firms decide whom to contact and whom to engage, and the Academy does not promise enquiries, interviews, work or income." },
};

export const LVA_TEMPLATE: CampaignConfig = {
  partner: { name: "Legal Virtual Assistants", logo: null, url: "https://legalvirtualassistants.com/" },
  eyebrow: "In collaboration with Legal Virtual Assistants",
  headline: "Become the legal assistant law firms are looking for.",
  intro: [
    "Develop the skills UK law firms expect in 2027, earn your professional certification and showcase your expertise through a dedicated directory of legal support talent.", // copy-lint-ignore: founder-supplied hero copy
    "Legal Virtual Assistants is working with the Academy to help connect its partner law firms with certified legal assistants and virtual assistants.",
  ],
  primaryCta: "Try your first lesson free",
  secondaryCta: "Explore the certification",
  freeNote: "No payment details are needed for the free lesson, and you can start without an account.",
  heroVisual: "platform",
  welcome: {
    heading: "Your next step towards working with law firms",
    body: [
      "Having previously expressed an interest in working with Legal Virtual Assistants, you are invited to explore a new professional development opportunity through our collaboration with the Academy of Legal Assistants.",
      "Our partner law firms will be able to use the Academy's directory to identify certified professionals based on their experience, specialist skills and availability.",
      "Certification gives you an opportunity to demonstrate your competence and develop a stronger professional presence within the legal sector. It is optional, and it is not a condition of being considered for Legal Virtual Assistants opportunities.",
    ],
  },
  programme: {
    heading: "Developed around the needs of law firms in 2027",
    body: [
      "The Academy has worked with its partners to build an intensive certification programme around the practical skills, competencies and professional standards law firms expect from legal support professionals in 2027.",
      "The programme was developed by legal support professionals with decades of experience as legal assistants at international law firms, including Bird & Bird, Herbert Smith Freehills Kramer and K&L Gates, as well as in conjunction with partner company Legal Virtual Assistants.",
      "Certification is earned. Candidates pass a graded assessment in every module, complete simulated assignments at fictional law firms and pass a final examination. Nobody is certified for attending or for paying.",
    ],
  },
  directory: {
    heading: "How law firms will find you",
    body: [
      "Firms search the Academy's directory by practice area, software, location and availability, then send an enquiry through the platform. Try the search below as a firm would see it.",
    ],
  },
  learning: {
    heading: "What studying with the Academy looks like",
    body: [
      "Lessons are built around the work itself: an inbox to triage, a letter to check before it goes, a caller who wants information they should not have. Try three moments from the free lesson below. Each answer is marked when you choose it.",
    ],
  },
  pathway: {
    heading: "From the free lesson to a verified profile",
    body: ["Every step below uses the Academy's current rules. Certification is earned once; active status is maintained each year."],
  },
  benefits: {
    heading: "What certification changes for you",
    intro: "Certification does not guarantee work. It changes what you can show a firm before the first conversation.",
    items: [
      { title: "A profile firms are already searching", body: "Legal Virtual Assistants' partner law firms will use the Academy's directory to find support. Certified profiles appear before Registered ones in search results and can show your practice areas, software, availability and employment history." },
      { title: "Competence a firm can check", body: "Your credential ID links to a verification page where the Academy confirms your status. A firm does not have to take a CV line on trust." },
      { title: "A clear difference from general virtual assistance", body: "Many virtual assistants offer diary and inbox support. Certification shows that you understand confidentiality, conflicts, client care, matter management and the procedure behind the documents you prepare." },
      { title: "Room to specialise", body: "Six practice area modules cover litigation, corporate and commercial, property and conveyancing, employment, private client and family, and further areas. Your profile can show the areas you work in." },
      { title: "Credentials you can share", body: "Add the certification to your CV, your LinkedIn profile and your own website, with a link to its verification page and a digital badge." },
    ],
  },
  pricing: {
    heading: "Pricing and payment options",
    body: ["Prices are the same for every candidate. You can see everything before you try the free lesson, and you do not need to finish it to enrol."],
  },
  evidence: { heading: "What candidates say", items: [] },
  faq: {
    heading: "Questions from candidates",
    items: [
      { q: "Will certification help me find work with law firms?", a: "It gives you something a firm can check. Legal Virtual Assistants' partner law firms will be able to search the Academy's directory, where certified profiles appear first and show more detail, and every certificate can be verified with the Academy. Whether a firm contacts you, and whether you are engaged, depends on the firm and on your experience." },
      COMMON_FAQ.noExperience, COMMON_FAQ.overseas, COMMON_FAQ.difficulty, COMMON_FAQ.duration, COMMON_FAQ.alongside, COMMON_FAQ.retake,
      COMMON_FAQ.profile, COMMON_FAQ.contact, COMMON_FAQ.instalments, COMMON_FAQ.verification, COMMON_FAQ.guarantee,
      { q: "Can I still be considered for Legal Virtual Assistants opportunities without certification?", a: "Yes. Certification is optional and is not a condition of being considered for Legal Virtual Assistants opportunities. Legal Virtual Assistants decides how it considers candidates. Certification is one way to show its partner firms, and others, what you know." },
    ],
  },
  closing: {
    heading: "Start with the free lesson",
    body: "Spend about {freeMinutes} minutes at a fictional law firm, see how you score in each competency and decide afterwards whether certification is right for you.",
  },
  sections: defaultSections(),
  campaign: "welcome-lva",
  seo: { title: "Legal Virtual Assistants and the Academy of Legal Assistants", description: "An invitation for Legal Virtual Assistants candidates: try a free lesson and see how ALA certification and the Academy directory work." },
};

/** A neutral starting point for any other campaign (associations, affiliates, graduates, overseas VAs, paid traffic). */
const BLANK_TEMPLATE: CampaignConfig = {
  ...LVA_TEMPLATE,
  partner: { name: "", logo: null, url: null },
  eyebrow: "",
  headline: "Professional certification for legal assistants",
  intro: ["Study online for the ALA Certified Legal Assistant designation: graded assessments, law firm simulations and a final examination, for England and Wales."],
  welcome: { heading: "Why you are seeing this page", body: ["Replace this text with a short explanation of why this audience has been invited."] },
  programme: { heading: "What the certification covers", body: [LVA_TEMPLATE.programme.body[2]!] },
  benefits: { ...LVA_TEMPLATE.benefits, items: LVA_TEMPLATE.benefits.items.filter((i) => !i.body.includes("Legal Virtual Assistants")) },
  faq: { heading: "Frequently asked questions", items: Object.values(COMMON_FAQ) },
  sections: defaultSections().map((s) => (s.id === "welcome" ? { ...s, visible: false } : s)),
  campaign: null,
  seo: { title: "ALA certification", description: "Try a free lesson and see how ALA certification and the Academy directory work." },
};

export const TEMPLATES: Record<string, { label: string; slug: string; name: string; config: CampaignConfig; experiment: Experiment }> = {
  "legal-virtual-assistants": {
    label: "Legal Virtual Assistants candidates",
    slug: "legal-virtual-assistants",
    name: "Legal Virtual Assistants candidates",
    config: LVA_TEMPLATE,
    experiment: {
      ...DEFAULT_EXPERIMENT,
      name: "Hero headline",
      variants: [
        { id: "a", label: "Headline A", weight: 1, overrides: { headline: "Become the legal assistant law firms are looking for." } },
        { id: "b", label: "Headline B", weight: 1, overrides: { headline: "Develop the skills UK law firms expect from legal assistants in 2027." } },
        { id: "c", label: "Headline C", weight: 1, overrides: { headline: "Put your legal support expertise in front of law firms." } },
      ],
    },
  },
  blank: { label: "Blank campaign", slug: "", name: "", config: BLANK_TEMPLATE, experiment: DEFAULT_EXPERIMENT },
};

// ------------------------------------------------------------------ validation

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : "");
const paras = (v: unknown, maxEach = 900, maxN = 8) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/\n\s*\n/) : []).map((x) => str(x, maxEach)).filter(Boolean).slice(0, maxN);
const block = (v: any, fb: Block): Block => ({ heading: str(v?.heading, 120) || fb.heading, body: v?.body === undefined ? fb.body : paras(v.body) });
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
const LOGO_RE = /^\/(?!\/)[A-Za-z0-9/_.-]{1,200}$/;
const httpsUrl = (v: unknown) => { const s = str(v, 300); try { const u = new URL(s); return u.protocol === "https:" ? u.toString() : null; } catch { return null; } };
const cleanCampaignId = (v: unknown) => { const s = str(v, 40).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, ""); return s || null; };

/** Validate and normalise a configuration (from the editor or stored JSON). Unknown fields are dropped. */
export function normaliseConfig(input: any, base: CampaignConfig = BLANK_TEMPLATE): { ok: true; config: CampaignConfig } | { ok: false; errors: string[] } {
  const i = input && typeof input === "object" ? input : {};
  const errors: string[] = [];
  const order: SectionId[] = [];
  const vis = new Map<SectionId, boolean>();
  for (const s of Array.isArray(i.sections) ? i.sections : base.sections) {
    const id = (typeof s === "string" ? s : s?.id) as SectionId;
    if (SECTION_IDS.includes(id) && !order.includes(id)) { order.push(id); vis.set(id, typeof s === "string" ? true : s?.visible !== false && s?.visible !== "false"); }
  }
  for (const id of SECTION_IDS) if (!order.includes(id)) { order.push(id); vis.set(id, false); }
  const c: CampaignConfig = {
    partner: {
      name: str(i.partner?.name ?? base.partner.name, 80),
      logo: i.partner?.logo && LOGO_RE.test(str(i.partner.logo, 200)) ? str(i.partner.logo, 200) : null,
      url: i.partner?.url ? httpsUrl(i.partner.url) : null,
    },
    eyebrow: str(i.eyebrow ?? base.eyebrow, 80),
    headline: str(i.headline ?? base.headline, 140),
    intro: i.intro === undefined ? base.intro : paras(i.intro, 600, 4),
    primaryCta: str(i.primaryCta ?? base.primaryCta, 40) || "Try your first lesson free",
    secondaryCta: str(i.secondaryCta ?? base.secondaryCta, 40),
    freeNote: str(i.freeNote ?? base.freeNote, 200),
    heroVisual: HERO_VISUALS.includes(i.heroVisual) ? i.heroVisual : base.heroVisual,
    welcome: block(i.welcome, base.welcome),
    programme: block(i.programme, base.programme),
    directory: block(i.directory, base.directory),
    learning: block(i.learning, base.learning),
    pathway: block(i.pathway, base.pathway),
    benefits: {
      heading: str(i.benefits?.heading, 120) || base.benefits.heading,
      intro: i.benefits?.intro === undefined ? base.benefits.intro : str(i.benefits.intro, 400),
      items: (Array.isArray(i.benefits?.items) ? i.benefits.items : base.benefits.items).map((x: any) => ({ title: str(x?.title, 100), body: str(x?.body, 600) })).filter((x: { title: string; body: string }) => x.title && x.body).slice(0, 8),
    },
    pricing: block(i.pricing, base.pricing),
    evidence: {
      heading: str(i.evidence?.heading, 120) || base.evidence.heading,
      items: (Array.isArray(i.evidence?.items) ? i.evidence.items : base.evidence.items)
        .map((x: any) => ({ quote: str(x?.quote, 600), name: str(x?.name, 80), role: str(x?.role, 120), approved: x?.approved === true || x?.approved === "true", note: str(x?.note, 200) }))
        .filter((x: EvidenceItem) => x.quote && x.name).slice(0, 6),
    },
    faq: {
      heading: str(i.faq?.heading, 120) || base.faq.heading,
      items: (Array.isArray(i.faq?.items) ? i.faq.items : base.faq.items).map((x: any) => ({ q: str(x?.q, 200), a: str(x?.a, 1200) })).filter((x: { q: string; a: string }) => x.q && x.a).slice(0, 20),
    },
    closing: { heading: str(i.closing?.heading, 120) || base.closing.heading, body: str(i.closing?.body ?? base.closing.body, 400) },
    sections: order.map((id) => ({ id, visible: !!vis.get(id) })),
    campaign: i.campaign === undefined ? base.campaign : cleanCampaignId(i.campaign),
    seo: { title: str(i.seo?.title ?? base.seo.title, 70), description: str(i.seo?.description ?? base.seo.description, 160) },
  };
  if (c.headline.length < 6) errors.push("A headline is required.");
  if (!c.intro.length) errors.push("Introductory copy is required.");
  if (i.partner?.logo && !c.partner.logo) errors.push("The partner logo must be a path on this site, such as /partners/name.svg.");
  if (i.partner?.url && !c.partner.url) errors.push("The partner website must be an https address.");
  return errors.length ? { ok: false, errors } : { ok: true, config: c };
}

/** Validate an experiment definition. Variant ids are a-z; weights 0 to 100 (0 pauses a variant). */
export function normaliseExperiment(input: any): { ok: true; experiment: Experiment } | { ok: false; errors: string[] } {
  const i = input && typeof input === "object" ? input : {};
  const errors: string[] = [];
  const seen = new Set<string>();
  const variants: Variant[] = [];
  for (const v of Array.isArray(i.variants) ? i.variants : []) {
    const id = str(v?.id, 2).toLowerCase();
    if (!/^[a-z]$/.test(id) || seen.has(id)) { errors.push(`Variant id "${id || "?"}" must be a single letter, used once.`); continue; }
    seen.add(id);
    const o = v?.overrides ?? {};
    const ov: VariantOverrides = {};
    if (str(o.headline, 140)) ov.headline = str(o.headline, 140);
    if (o.intro !== undefined && paras(o.intro, 600, 4).length) ov.intro = paras(o.intro, 600, 4);
    if (str(o.primaryCta, 40)) ov.primaryCta = str(o.primaryCta, 40);
    if (str(o.secondaryCta, 40)) ov.secondaryCta = str(o.secondaryCta, 40);
    if (HERO_VISUALS.includes(o.heroVisual)) ov.heroVisual = o.heroVisual;
    const ord = (Array.isArray(o.order) ? o.order : typeof o.order === "string" ? o.order.split(/[\s,]+/) : []).filter((x: string) => SECTION_IDS.includes(x as SectionId));
    if (ord.length) ov.order = [...new Set(ord)] as SectionId[];
    const w = Math.max(0, Math.min(100, Math.round(Number(v?.weight ?? 1)) || 0));
    variants.push({ id, label: str(v?.label, 60) || `Variant ${id.toUpperCase()}`, weight: w, overrides: ov });
  }
  const status = ["off", "running", "paused", "ended"].includes(i.status) ? i.status : "off";
  if (status === "running" && variants.filter((v) => v.weight > 0).length < 2) errors.push("A running experiment needs at least two variants with a weight above zero.");
  const num = (v: unknown, d: number, min: number, max: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d; };
  const e: Experiment = {
    status, name: str(i.name, 80), variants,
    startedAt: typeof i.startedAt === "number" ? i.startedAt : null,
    endedAt: typeof i.endedAt === "number" ? i.endedAt : null,
    minVisitorsPerVariant: num(i.minVisitorsPerVariant, DEFAULT_EXPERIMENT.minVisitorsPerVariant, 50, 100000),
    minPurchasesPerVariant: num(i.minPurchasesPerVariant, DEFAULT_EXPERIMENT.minPurchasesPerVariant, 3, 10000),
    minDays: num(i.minDays, DEFAULT_EXPERIMENT.minDays, 7, 365),
  };
  return errors.length ? { ok: false, errors } : { ok: true, experiment: e };
}

// ------------------------------------------------------------------ variants

/** 32-bit FNV-1a: a stable, uniform bucket for a visitor (no randomness, so a page reload keeps the variant). */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** The variant for a visitor: a remembered one if still live, else a weighted deterministic bucket. "a" with no experiment. */
export function chooseVariant(exp: Experiment | null, key: string, remembered?: string | null): string {
  const live = exp && exp.status === "running" ? exp.variants.filter((v) => v.weight > 0) : [];
  if (!live.length) return exp?.status === "ended" || exp?.status === "paused" ? (exp.variants[0]?.id ?? "a") : "a";
  if (remembered && live.some((v) => v.id === remembered)) return remembered;
  const total = live.reduce((a, v) => a + v.weight, 0);
  let b = fnv1a(key) % total;
  for (const v of live) { if (b < v.weight) return v.id; b -= v.weight; }
  return live[0]!.id;
}

/** The configuration a visitor sees in a variant, with its section order applied. */
export function applyVariant(c: CampaignConfig, exp: Experiment | null, variantId: string): CampaignConfig {
  const v = exp?.variants.find((x) => x.id === variantId);
  if (!v) return c;
  const o = v.overrides;
  let sections = c.sections;
  if (o.order?.length) {
    const byId = new Map(c.sections.map((s) => [s.id, s]));
    sections = [...o.order.map((id) => byId.get(id)!).filter(Boolean), ...c.sections.filter((s) => !o.order!.includes(s.id))];
  }
  return { ...c, headline: o.headline ?? c.headline, intro: o.intro ?? c.intro, primaryCta: o.primaryCta ?? c.primaryCta, secondaryCta: o.secondaryCta ?? c.secondaryCta, heroVisual: o.heroVisual ?? c.heroVisual, sections };
}

// ------------------------------------------------------------------ campaign context in URLs

/** Campaign context carried in links (?cx=slug~variant). Holds no personal data. */
export const encodeContext = (slug: string, variant: string) => `${slug}~${variant}`;
export function decodeContext(v: unknown): { slug: string; variant: string } | null {
  if (typeof v !== "string" || v.length > 70) return null;
  const m = /^([a-z0-9-]{1,60})~([a-z])$/.exec(v);
  return m ? { slug: m[1]!, variant: m[2]! } : null;
}

// ------------------------------------------------------------------ placeholders

export function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{([a-zA-Z]+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all));
}

// ------------------------------------------------------------------ experiment statistics

export interface ArmStats { id: string; label: string; visitors: number; lessonStarts: number; registrations: number; purchases: number; revenuePence: number }

/** Two-sided p-value for a difference between two proportions (pooled z-test). */
export function twoProportionP(x1: number, n1: number, x2: number, n2: number): number {
  if (n1 <= 0 || n2 <= 0) return 1;
  const p = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!se) return 1;
  const z = Math.abs(x1 / n1 - x2 / n2) / se;
  return 2 * (1 - normalCdf(z));
}

/** Standard normal CDF (Abramowitz and Stegun 7.1.26, accurate to about 1e-7). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp(-z * z / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

export interface Verdict { status: "insufficient" | "no-difference" | "leading"; leader: string | null; p: number | null; reasons: string[] }

/**
 * Whether a result can be called on the primary metric (paid enrolments per visitor), comparing each
 * variant with the first (control). A result is never called before the minimum visitors, enrolments
 * and days are reached, and never automatically applied: an administrator decides what to do with it.
 * With several variants the threshold is Bonferroni-adjusted.
 */
export function experimentVerdict(exp: Experiment, arms: ArmStats[], now = Date.now()): Verdict {
  const reasons: string[] = [];
  if (arms.length < 2) return { status: "insufficient", leader: null, p: null, reasons: ["At least two variants are needed."] };
  const days = exp.startedAt ? (now - exp.startedAt) / 86_400_000 : 0;
  if (days < exp.minDays) reasons.push(`The experiment has run for ${Math.floor(days)} of the minimum ${exp.minDays} days.`);
  for (const a of arms) {
    if (a.visitors < exp.minVisitorsPerVariant) reasons.push(`${a.label} has ${a.visitors} of the minimum ${exp.minVisitorsPerVariant} visitors.`);
    if (a.purchases < exp.minPurchasesPerVariant) reasons.push(`${a.label} has ${a.purchases} of the minimum ${exp.minPurchasesPerVariant} paid enrolments.`);
  }
  if (reasons.length) return { status: "insufficient", leader: null, p: null, reasons };
  const [control, ...others] = arms;
  const alpha = 0.05 / others.length;
  let best: { id: string; p: number; rate: number } | null = null;
  const cRate = control!.purchases / control!.visitors;
  for (const a of others) {
    const p = twoProportionP(a.purchases, a.visitors, control!.purchases, control!.visitors);
    const rate = a.purchases / a.visitors;
    if (p < alpha && (!best || rate > best.rate)) best = { id: a.id, p, rate };
  }
  if (!best) return { status: "no-difference", leader: null, p: null, reasons: ["No variant differs from the control on paid enrolment rate at 95% confidence."] };
  const leader = best.rate > cRate ? best.id : control!.id;
  return { status: "leading", leader, p: best.p, reasons: [] };
}
