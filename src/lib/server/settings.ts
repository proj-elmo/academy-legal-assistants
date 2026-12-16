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
}

export const PROFILE_FEATURES = [
  "name", "experience", "enquiry", "photo", "bio", "headline", "location", "employment",
  "practiceAreas", "software", "skills", "qualifications", "languages", "availability",
  "experienceSummary", "certification", "activeBadge", "revalidationDate", "priorityListing",
] as const;

export const DEFAULT_SETTINGS: Settings = {
  pricing: { currency: "gbp", certificationPence: 14900, completePence: 17900, completeInstalments: 3, completeIncludedMonths: 12, monthlyPence: 999, annualPence: 9900 },
  cpd: { unitsRequired: 4, passPercent: 75, questionCount: 8, reminderDays: [90, 30, 7] },
  funnel: { abandonedCheckoutHours: 20, followUpDays: [1, 4, 10] },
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
      "software", "skills", "qualifications", "languages", "availability", "experienceSummary", "certification",
    ],
    active: [
      "name", "experience", "enquiry", "photo", "bio", "headline", "location", "employment", "practiceAreas",
      "software", "skills", "qualifications", "languages", "availability", "experienceSummary", "certification",
      "activeBadge", "revalidationDate", "priorityListing",
    ],
  },
  site: {
    announcement: "",
    heroHeadline: "The professional standard for legal assistants.",
    heroSub:
      "A rigorous, practical certification for people who support solicitors and law firms in England and Wales — learned through interactive lessons and realistic law-firm simulations, and assessed on demonstrated competence.",
    supportEmail: "support@academyoflegalassistants.com",
    faqExtra: [],
  },
  limits: { emailsPerDay: 2000, enquiriesPerProfilePerDay: 10, photoMaxBytes: 1_500_000, analyticsRetentionDays: 400 },
  emailOverrides: {},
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
