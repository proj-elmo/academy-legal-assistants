import { all, run } from "./db";

/**
 * Operator-configurable settings. Defaults live here; overrides are stored in the
 * `settings` table and edited from the administration dashboard. Every commercial and
 * assessment parameter (prices, pass marks, time limits, entitlements) is configurable.
 */
export interface Settings {
  pricing: {
    currency: string;
    certificationPence: number;
    /** ALA Complete: certification plus the first months of membership and CPD access (from certification). */
    completePence: number;
    /** ALA Complete may be paid in this many equal, interest-free monthly instalments (1 disables instalments). */
    completeInstalments: number;
    /** Months of membership included with ALA Complete, starting on successful certification. */
    completeIncludedMonths: number;
    monthlyPence: number;
    annualPence: number;
  };
  cpd: {
    /** CPD units that must be passed in each annual certification period to keep Active status. */
    unitsRequired: number;
    passPercent: number;
    questionCount: number;
    /** Days before the period ends when renewal reminders are sent. */
    reminderDays: number[];
  };
  funnel: {
    /** Hours after an unfinished checkout before one recovery email (with marketing consent only). */
    abandonedCheckoutHours: number;
    /** Days after finishing the free lesson for the consented follow-up emails. */
    followUpDays: number[];
    /** Registered, not enrolled: the daily-then-tapering email flow in content/email/flows/registered (consent only). */
    registeredFlowEnabled: boolean;
  };
  /** Affiliate programme defaults. Organisations can override any of these in their own commercial terms. */
  affiliates: {
    enabled: boolean;
    /** Standard commission, percent of eligible net revenue. */
    standardPercent: number;
    /** Enhanced tiers. A tier applies when the affiliate's eligible enrolments in the last 30 days reach `minMonthlyEnrolments`, or when assigned. */
    tiers: { id: string; name: string; percent: number; minMonthlyEnrolments: number }[];
    /** Hard ceiling for any affiliate rate (tiers and individual overrides are clamped to it). */
    maxPercent: number;
    attributionDays: number;
    payoutThresholdPence: number;
    /** Days a commission is held before it can be approved (refund rights, settlement). */
    holdDays: number;
    /** Day of the month on which payout batches are prepared. */
    payoutDay: number;
    /** Commission on membership renewals by a referred member (0 = none). */
    renewalPercent: number;
    /** Commission on the first membership payment after ALA Complete's included year ends. */
    membershipPercent: number;
    /** Prices include VAT at this rate; commission is calculated on the amount net of VAT. 0 if not VAT registered. */
    vatRatePercent: number;
    /** last | first: which eligible referral wins when several apply. */
    attributionModel: "last" | "first";
    /** A partner's promotional code used at checkout takes precedence over a link referral. */
    codeTakesPrecedence: boolean;
    /** Low-risk applications are approved automatically once the email address is verified. */
    autoApproveLowRisk: boolean;
    /** Risk score at or above which an application waits for review. */
    reviewRiskScore: number;
    termsVersion: string;
    /** Discounts an affiliate may be given for their own promotional code (admin still issues each code). */
    allowedCodePercents: number[];
  };
  /** ALA Insights editorial platform and ALA Briefing newsletter. */
  insights: {
    enabled: boolean;
    /** Articles per page in the public library. */
    perPage: number;
    /** Review interval in days by format (0 = no scheduled review). Overrides the built-in defaults. */
    reviewDays: Record<string, number>;
    /** Agent tokens with the publish scope may publish approved articles only when "allowed". */
    agentPublish: "disabled" | "allowed";
    /** Minor linking amendments to published articles proposed by agents: applied directly or queued for approval. */
    linkAmendments: "approval" | "direct";
    /** Most newsletter emails sent per cron run, and per day (stays inside limits.emailsPerDay). */
    newsletterBatch: number;
    newsletterDailyCap: number;
    /** "worker": the daily cron runs the link audit, recommendations and conflict scan (needs Workers Paid CPU limits). "offline": run them with `insights-cli analyse` (free plan). */
    analysis: "worker" | "offline";
    /** Click depth from /insights beyond which a page is reported as deep. */
    maxClickDepth: number;
  };
  assessment: {
    modulePassPercent: number;
    moduleQuestionCount: number;
    moduleDailyAttemptLimit: number;
    examQuestionCount: number;
    examPassPercent: number;
    examMinutes: number;
    examCooldownDays: number;
    examMaxAttempts: number; // 0 = unlimited
    simulationPassPercent: number;
    selfDeclaredExtraTime: boolean; // allow learners to self-declare 25%/50% extra time
  };
  revalidation: {
    questionCount: number;
    passPercent: number;
    windowDays: number; // revalidation opens this many days before expiry
    pastDueGraceDays: number; // subscription past_due grace before badge hides
    minutes: number;
  };
  entitlements: Record<"free" | "certified" | "active", string[]>;
  site: {
    announcement: string;
    heroHeadline: string;
    heroSub: string;
    supportEmail: string;
    faqExtra: { q: string; a: string }[];
  };
  limits: {
    emailsPerDay: number;
    enquiriesPerProfilePerDay: number;
    photoMaxBytes: number;
    analyticsRetentionDays: number;
  };
  emailOverrides: Record<string, { subject?: string; intro?: string }>;
  /** Google Search Console property synced into the warehouse, e.g. "sc-domain:example.com" or "https://example.com/". */
  searchConsole: { property: string; enabled: boolean };
}

export const PROFILE_FEATURES = [
  "name", "experience", "enquiry", "photo", "bio", "headline", "location", "employment",
  "practiceAreas", "software", "skills", "qualifications", "languages", "availability", "hourlyRate",
  "experienceSummary", "certification", "activeBadge", "revalidationDate", "priorityListing",
] as const;

export const DEFAULT_SETTINGS: Settings = {
  pricing: { currency: "gbp", certificationPence: 14900, completePence: 17900, completeInstalments: 3, completeIncludedMonths: 12, monthlyPence: 999, annualPence: 9900 },
  cpd: { unitsRequired: 4, passPercent: 75, questionCount: 8, reminderDays: [90, 30, 7] },
  funnel: { abandonedCheckoutHours: 20, followUpDays: [1, 4, 10], registeredFlowEnabled: true },
  affiliates: {
    enabled: true,
    standardPercent: 25,
    tiers: [
      { id: "standard", name: "Standard", percent: 25, minMonthlyEnrolments: 0 },
      { id: "silver", name: "Enhanced", percent: 30, minMonthlyEnrolments: 10 },
      { id: "gold", name: "Premier", percent: 35, minMonthlyEnrolments: 25 },
    ],
    maxPercent: 35,
    attributionDays: 90,
    payoutThresholdPence: 5000,
    holdDays: 30,
    payoutDay: 5,
    renewalPercent: 0,
    membershipPercent: 0,
    vatRatePercent: 20,
    attributionModel: "last",
    codeTakesPrecedence: true,
    autoApproveLowRisk: true,
    reviewRiskScore: 40,
    termsVersion: "2026-12-draft",
    allowedCodePercents: [5, 10],
  },
  insights: {
    enabled: true,
    perPage: 12,
    reviewDays: {},
    agentPublish: "disabled",
    linkAmendments: "approval",
    newsletterBatch: 40, // ALA Briefing goes through Resend; its free plan allows 100 emails a day (UTC) and 3,000 a month
    newsletterDailyCap: 95, // leaves a few of Resend's 100 a day for test sends; raise only with a paid plan approved by the founder
    analysis: "offline",
    maxClickDepth: 3,
  },
  assessment: {
    modulePassPercent: 70,
    moduleQuestionCount: 15,
    moduleDailyAttemptLimit: 3,
    examQuestionCount: 100,
    examPassPercent: 75,
    examMinutes: 150,
    examCooldownDays: 7,
    examMaxAttempts: 0,
    simulationPassPercent: 60,
    selfDeclaredExtraTime: true,
  },
  revalidation: { questionCount: 30, passPercent: 75, windowDays: 45, pastDueGraceDays: 14, minutes: 60 },
  entitlements: {
    free: ["name", "experience", "enquiry"],
    certified: [
      "name", "experience", "enquiry", "photo", "bio", "headline", "location", "employment", "practiceAreas",
      "software", "skills", "qualifications", "languages", "availability", "hourlyRate", "experienceSummary", "certification",
    ],
    active: [
      "name", "experience", "enquiry", "photo", "bio", "headline", "location", "employment", "practiceAreas",
      "software", "skills", "qualifications", "languages", "availability", "hourlyRate", "experienceSummary", "certification",
      "activeBadge", "revalidationDate", "priorityListing",
    ],
  },
  site: {
    announcement: "",
    heroHeadline: "Professional certification for legal assistants",
    heroSub:
      "Develop the knowledge and practical skills needed to support law firms in England and Wales. You study online at your own pace, pass graded assessments and simulated law firm assignments, and earn the ALA Certified Legal Assistant designation.",
    supportEmail: "support@academyoflegalassistants.com",
    faqExtra: [],
  },
  limits: { emailsPerDay: 2000, enquiriesPerProfilePerDay: 10, photoMaxBytes: 1_500_000, analyticsRetentionDays: 400 },
  emailOverrides: {},
  searchConsole: { property: "sc-domain:academyoflegalassistants.com", enabled: true },
};

let cache: { at: number; value: Settings } | null = null;

function merge<T>(base: T, over: unknown): T {
  if (over === undefined || over === null) return base;
  if (typeof base !== "object" || Array.isArray(base) || base === null) return over as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) out[k] = merge((base as Record<string, unknown>)[k], v);
  return out as T;
}

export async function getSettings(): Promise<Settings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const rows = await all<{ key: string; value_json: string }>("SELECT key, value_json FROM settings");
  let s = structuredClone(DEFAULT_SETTINGS);
  for (const r of rows) {
    try {
      (s as unknown as Record<string, unknown>)[r.key] = merge((s as unknown as Record<string, unknown>)[r.key], JSON.parse(r.value_json));
    } catch {
      /* ignore malformed override */
    }
  }
  cache = { at: Date.now(), value: s };
  return s;
}

export async function saveSetting<K extends keyof Settings>(key: K, value: Settings[K], by?: string) {
  await run(
    "INSERT INTO settings (key, value_json, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
    key, JSON.stringify(value), Date.now(), by ?? null,
  );
  cache = null;
}

export function clearSettingsCache() {
  cache = null;
}
