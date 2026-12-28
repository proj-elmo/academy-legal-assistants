/**
 * Facts shared by the campaign landing page and the campaign results block. Every figure is read
 * from settings or counted from content, so a change in the admin settings or the curriculum is
 * reflected without editing any campaign.
 */
import { COMPETENCIES, COURSE, MODULES, contentStats, simulations } from "~/lib/content";
import { getSettings, type Settings } from "~/lib/server/settings";
import { fmtMoney } from "~/lib/server/time";
import { instalmentSchedule } from "~/lib/engine/pricing";
import { instalmentsOffered } from "~/lib/server/payments";
import { LESSON } from "~/lib/server/free-lesson";
import { FIELD_LABEL } from "~/components/directory-story/data";

export const hm = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} hours${min % 60 ? ` ${min % 60} minutes` : ""}`.replace(/^1 hours/, "1 hour") : `${min} minutes`);

const listJoin = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export interface CampaignFacts {
  s: Settings;
  stats: Awaited<ReturnType<typeof contentStats>>;
  certSims: number;
  money: (p: number) => string;
  price: { certification: string; complete: string; monthly: string; annual: string };
  instalments: { offered: boolean; n: number; schedule: string[]; first: string; rest: string; plan: string };
  months: number;
  monthsText: string;
  certifiedFields: string[];
  vars: Record<string, string | number>;
  stages: { title: string; modules: { number: number; title: string; slug: string }[] }[];
  competencyGroups: { group: string; items: { id: string; label: string }[] }[];
  freeMinutes: number;
}

export async function campaignFacts(): Promise<CampaignFacts> {
  const s = await getSettings();
  const stats = await contentStats();
  const certSims = (await simulations()).filter((x) => x.certification).length;
  const p = s.pricing;
  const money = (v: number) => fmtMoney(v, p.currency);
  const n = Math.max(1, Math.floor(p.completeInstalments || 1));
  const sched = instalmentSchedule(p.completePence, n).map(money);
  const offered = n > 1 && instalmentsOffered(p, "complete");
  const same = sched.every((x) => x === sched[0]);
  const plan = offered ? (same ? `${n} monthly payments of ${sched[0]}` : `${sched[0]} today, then ${n - 1} monthly payments of ${sched[sched.length - 1]}`) : "";
  const months = p.completeIncludedMonths || 12;
  const monthsText = months === 12 ? "twelve months" : `${months} months`;
  const a = s.assessment;
  const ent = new Set(s.entitlements.certified ?? []);
  const certifiedFields = ["photo", "headline", "bio", "employment", "practiceAreas", "skills", "software", "qualifications", "languages", "location", "availability", "certification"]
    .filter((k) => ent.has(k)).map((k) => FIELD_LABEL[k]!.toLowerCase().replace(/^credential id with a link to its verification page$/, "your credential ID"));
  const examAttemptsRule = a.examMaxAttempts > 0 ? `you may sit the examination up to ${a.examMaxAttempts} times in total.` : "there is no limit on the number of attempts.";
  const vars: Record<string, string | number> = {
    lessons: stats.lessons, modules: stats.modules, hours: stats.hours, simulations: stats.simulations, certSims,
    moduleQuestions: a.moduleQuestionCount, modulePass: a.modulePassPercent, moduleAttempts: a.moduleDailyAttemptLimit,
    simPass: a.simulationPassPercent, examQuestions: a.examQuestionCount, examPass: a.examPassPercent, examTime: hm(a.examMinutes),
    examCooldown: a.examCooldownDays, examAttemptsRule,
    certification: money(p.certificationPence), complete: money(p.completePence), monthly: money(p.monthlyPence), annual: money(p.annualPence),
    instalments: n, instalmentPlan: plan || `one payment of ${money(p.completePence)}`, months, monthsText,
    cpdUnits: s.cpd.unitsRequired, certifiedFields: listJoin(certifiedFields), freeMinutes: LESSON.estimatedMinutes,
    jurisdiction: COURSE.jurisdiction,
  };
  const stages = COURSE.stages.map((st) => ({
    title: st.title,
    modules: st.modules.map((id) => MODULES.find((m) => m.id === id)).filter(Boolean).map((m) => ({ number: m!.number, title: m!.title, slug: m!.slug })),
  }));
  const groups = [...new Set(COMPETENCIES.map((c) => (c as { group?: string }).group ?? "Competencies"))];
  const competencyGroups = groups.map((g) => ({ group: g, items: COMPETENCIES.filter((c) => ((c as { group?: string }).group ?? "Competencies") === g).map((c) => ({ id: c.id, label: c.label })) }));
  return {
    s, stats, certSims, money,
    price: { certification: money(p.certificationPence), complete: money(p.completePence), monthly: money(p.monthlyPence), annual: money(p.annualPence) },
    instalments: { offered, n, schedule: sched, first: sched[0]!, rest: sched[sched.length - 1]!, plan },
    months, monthsText, certifiedFields, vars, stages, competencyGroups, freeMinutes: LESSON.estimatedMinutes,
  };
}
