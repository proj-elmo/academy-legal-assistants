import { DEFAULT_SETTINGS, PROFILE_FEATURES, saveSetting, type Settings } from "./settings";
import { run } from "./db";
import { clearSettingsCache } from "./settings";
import { isValidEmail } from "./security";
import { Invalid, intIn, poundsToPence, str, asList } from "./admin";

/**
 * Field specifications for the settings editor. The same spec renders the form and
 * validates the POST, so every configurable value has explicit bounds.
 */
export type FieldSpec =
  | { key: string; label: string; kind: "int"; min: number; max: number; hint?: string; suffix?: string }
  | { key: string; label: string; kind: "money"; min: number; max: number; hint?: string }
  | { key: string; label: string; kind: "bool"; hint?: string }
  /** Comma-separated whole numbers (stored as number[]). */
  | { key: string; label: string; kind: "intlist"; min: number; max: number; maxItems: number; order: "asc" | "desc"; hint?: string; suffix?: string };

export const EDITABLE_SECTIONS = ["pricing", "assessment", "revalidation", "cpd", "funnel", "entitlements", "site", "limits"] as const;
export type EditableSection = (typeof EDITABLE_SECTIONS)[number];

export const SECTION_TITLES: Record<EditableSection, string> = {
  pricing: "Pricing",
  assessment: "Assessment",
  revalidation: "Annual revalidation",
  cpd: "Annual CPD",
  funnel: "Conversion follow-ups",
  entitlements: "Directory entitlements",
  site: "Site copy",
  limits: "Limits & safeguards",
};

export const FIELDS: Partial<Record<EditableSection, FieldSpec[]>> = {
  pricing: [
    { key: "certificationPence", label: "ALA Certification (one-off)", kind: "money", min: 1, max: 5000, hint: "Programme enrolment, including the final examination." },
    { key: "completePence", label: "ALA Complete (total)", kind: "money", min: 1, max: 5000, hint: "Certification plus the included months of membership. Instalments always total this amount." },
    { key: "completeInstalments", label: "ALA Complete instalments", kind: "int", min: 1, max: 12, hint: "Equal interest-free monthly payments; 1 turns instalments off." },
    { key: "completeIncludedMonths", label: "Membership months included with ALA Complete", kind: "int", min: 0, max: 36, suffix: "months", hint: "Start on certification." },
    { key: "monthlyPence", label: "Active Verification — monthly", kind: "money", min: 1, max: 500 },
    { key: "annualPence", label: "Active Verification — annual", kind: "money", min: 1, max: 5000 },
  ],
  assessment: [
    { key: "modulePassPercent", label: "Module pass mark", kind: "int", min: 1, max: 100, suffix: "%" },
    { key: "moduleQuestionCount", label: "Module questions", kind: "int", min: 5, max: 100 },
    { key: "moduleDailyAttemptLimit", label: "Module attempts per 24h", kind: "int", min: 1, max: 50 },
    { key: "examQuestionCount", label: "Exam questions", kind: "int", min: 20, max: 300 },
    { key: "examPassPercent", label: "Exam pass mark", kind: "int", min: 1, max: 100, suffix: "%" },
    { key: "examMinutes", label: "Exam duration", kind: "int", min: 10, max: 600, suffix: "min" },
    { key: "examCooldownDays", label: "Waiting period after a fail", kind: "int", min: 0, max: 365, suffix: "days" },
    { key: "examMaxAttempts", label: "Maximum exam attempts", kind: "int", min: 0, max: 50, hint: "0 = unlimited" },
    { key: "simulationPassPercent", label: "Simulation pass mark", kind: "int", min: 1, max: 100, suffix: "%" },
    { key: "selfDeclaredExtraTime", label: "Allow learners to self-declare 25% / 50% extra time", kind: "bool" },
  ],
  revalidation: [
    { key: "questionCount", label: "Revalidation questions", kind: "int", min: 5, max: 200 },
    { key: "passPercent", label: "Revalidation pass mark", kind: "int", min: 1, max: 100, suffix: "%" },
    { key: "minutes", label: "Revalidation duration", kind: "int", min: 5, max: 600, suffix: "min" },
    { key: "windowDays", label: "Window opens before expiry", kind: "int", min: 1, max: 365, suffix: "days" },
    { key: "pastDueGraceDays", label: "Past-due grace before badge hides", kind: "int", min: 0, max: 90, suffix: "days" },
  ],
  cpd: [
    { key: "unitsRequired", label: "CPD units required per annual period", kind: "int", min: 1, max: 20 },
    { key: "passPercent", label: "CPD assessment pass mark", kind: "int", min: 1, max: 100, suffix: "%" },
    { key: "questionCount", label: "Questions per CPD assessment", kind: "int", min: 3, max: 50 },
    { key: "reminderDays", label: "Renewal reminders (days before period end)", kind: "intlist", min: 1, max: 365, maxItems: 6, order: "desc", hint: "Comma-separated, e.g. 90, 30, 7" },
  ],
  funnel: [
    { key: "abandonedCheckoutHours", label: "Abandoned checkout email after", kind: "int", min: 1, max: 336, suffix: "hours", hint: "One email, marketing consent only." },
    { key: "followUpDays", label: "Free-lesson follow-ups (days after completion)", kind: "intlist", min: 0, max: 90, maxItems: 3, order: "asc", hint: "Up to three, comma-separated, e.g. 1, 4, 10. Marketing consent only." },
  ],
  limits: [
    { key: "emailsPerDay", label: "Outbound emails per day (hard cap)", kind: "int", min: 10, max: 1_000_000, hint: "Sign-in links are always sent." },
    { key: "enquiriesPerProfilePerDay", label: "Enquiries per profile per day", kind: "int", min: 1, max: 1000 },
    { key: "photoMaxBytes", label: "Profile photo maximum size", kind: "int", min: 50_000, max: 10_000_000, suffix: "bytes" },
    { key: "analyticsRetentionDays", label: "Analytics retention", kind: "int", min: 30, max: 3650, suffix: "days" },
  ],
};

export function fieldValue(s: Settings, section: EditableSection, f: FieldSpec): string | boolean {
  const v = (s[section] as Record<string, unknown>)[f.key];
  if (f.kind === "bool") return !!v;
  if (f.kind === "money") return (Number(v) / 100).toFixed(2);
  if (f.kind === "intlist") return (Array.isArray(v) ? v : []).join(", ");
  return String(v);
}

/** Validate a POSTed section; returns the new value or throws Invalid. */
export function parseSection(section: EditableSection, b: Record<string, any>, current: Settings): Settings[EditableSection] {
  if (section === "entitlements") {
    const out = { free: [] as string[], certified: [] as string[], active: [] as string[] };
    for (const tier of ["free", "certified", "active"] as const) {
      const picked = new Set(asList(b[`ent_${tier}`]));
      out[tier] = PROFILE_FEATURES.filter((f) => picked.has(f));
      if (!out[tier].includes("name")) throw new Invalid(`The ${tier} tier must include "name".`);
    }
    return out;
  }
  if (section === "site") {
    const qs = asList(b.faq_q), as = asList(b.faq_a);
    const faqExtra: { q: string; a: string }[] = [];
    for (let i = 0; i < Math.max(qs.length, as.length); i++) {
      const q = str(qs[i], `FAQ question ${i + 1}`, 200), a = str(as[i], `FAQ answer ${i + 1}`, 2000);
      if (!q && !a) continue;
      if (!q || !a) throw new Invalid(`FAQ entry ${i + 1} needs both a question and an answer.`);
      faqExtra.push({ q, a });
    }
    if (faqExtra.length > 20) throw new Invalid("At most 20 extra FAQ entries.");
    const supportEmail = str(b.supportEmail, "Support email", 254, true);
    if (!isValidEmail(supportEmail)) throw new Invalid("Support email is not a valid address.");
    return {
      announcement: str(b.announcement, "Announcement", 300),
      heroHeadline: str(b.heroHeadline, "Hero headline", 140, true),
      heroSub: str(b.heroSub, "Hero sub-heading", 600, true),
      supportEmail,
      faqExtra,
    };
  }
  const specs = FIELDS[section] ?? [];
  const out: Record<string, unknown> = { ...(current[section] as Record<string, unknown>) };
  for (const f of specs) {
    if (f.kind === "bool") out[f.key] = b[f.key] === "on" || b[f.key] === "1" || b[f.key] === "true";
    else if (f.kind === "money") out[f.key] = poundsToPence(b[f.key], f.label, f.min, f.max);
    else if (f.kind === "intlist") {
      const parts = String(b[f.key] ?? "").split(/[\s,]+/).filter(Boolean);
      if (!parts.length) throw new Invalid(`${f.label} needs at least one value.`);
      if (parts.length > f.maxItems) throw new Invalid(`${f.label}: at most ${f.maxItems} values.`);
      const nums = [...new Set(parts.map((x) => intIn(x, f.label, f.min, f.max)))];
      out[f.key] = nums.sort((a, c) => (f.order === "asc" ? a - c : c - a));
    }
    else out[f.key] = intIn(b[f.key], f.label, f.min, f.max);
  }
  if (section === "pricing") {
    out.currency = "gbp";
    if ((out.annualPence as number) > (out.monthlyPence as number) * 12) throw new Invalid("The annual price should not exceed twelve monthly payments.");
    if ((out.completeInstalments as number) > 1 && (out.completePence as number) / (out.completeInstalments as number) < 100) throw new Invalid("Each ALA Complete instalment must be at least £1.00.");
  }
  if (section === "revalidation" && (out.questionCount as number) < 1) throw new Invalid("Revalidation needs questions.");
  return out as Settings[EditableSection];
}

export async function saveSection(section: EditableSection, value: Settings[EditableSection], by: string) {
  await saveSetting(section, value as never, by);
}

export async function resetSection(section: EditableSection | "emailOverrides") {
  await run("DELETE FROM settings WHERE key = ?", section);
  clearSettingsCache();
  return DEFAULT_SETTINGS[section];
}
