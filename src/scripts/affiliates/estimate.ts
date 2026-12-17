/**
 * Earnings estimate for the public affiliate calculator. Pure: used on the server (the figures shown
 * before JavaScript runs) and in the browser. Prices are VAT-inclusive and commission is calculated on
 * the amount net of VAT, exactly as the commission ledger does (see src/lib/engine/commission.ts).
 */
import { netOfVat } from "../../lib/engine/commission";

export interface EstimateConfig {
  certificationPence: number;
  completePence: number;
  completeInstalments: number;
  vatRatePercent: number;
  currency: string;
  tiers: { id: string; name: string; percent: number; minMonthlyEnrolments: number }[];
}

export interface EstimateInput {
  /** Visitors referred each month. */
  visitors: number;
  /** Share of referred visitors who enrol, in percent. */
  conversionPercent: number;
  /** Share of enrolments that are ALA Certification (the rest are ALA Complete), in percent. */
  certificationShare: number;
  /** Share of ALA Complete enrolments paid in instalments, in percent. */
  instalmentShare: number;
  /** Commission rate, in percent. */
  ratePercent: number;
}

export interface Estimate {
  enrolments: number;
  perCertificationPence: number;
  perCompletePence: number;
  /** Commission accrued in a month once instalment plans from earlier months are running. */
  monthlyPence: number;
  /** Commission accrued in the first month, when only the first instalment of each plan has been collected. */
  firstMonthPence: number;
  annualPence: number;
  /** The tier this volume would qualify for. */
  qualifyingTier: { id: string; name: string; percent: number } | null;
}

const clamp = (n: number, lo: number, hi: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo);

export function estimate(c: EstimateConfig, i: EstimateInput): Estimate {
  const visitors = clamp(i.visitors, 0, 1_000_000);
  const conv = clamp(i.conversionPercent, 0, 100) / 100;
  const cert = clamp(i.certificationShare, 0, 100) / 100;
  const inst = c.completeInstalments > 1 ? clamp(i.instalmentShare, 0, 100) / 100 : 0;
  const rate = clamp(i.ratePercent, 0, 100) / 100;
  const n = Math.max(1, c.completeInstalments);

  const enrolments = visitors * conv;
  const perCertificationPence = netOfVat(c.certificationPence, c.vatRatePercent) * rate;
  const perCompletePence = netOfVat(c.completePence, c.vatRatePercent) * rate;
  const avg = cert * perCertificationPence + (1 - cert) * perCompletePence;
  const avgFirst = cert * perCertificationPence + (1 - cert) * ((1 - inst) * perCompletePence + (inst * perCompletePence) / n);

  const sorted = [...c.tiers].sort((a, b) => a.minMonthlyEnrolments - b.minMonthlyEnrolments);
  let qualifyingTier: Estimate["qualifyingTier"] = null;
  for (const t of sorted) if (enrolments >= t.minMonthlyEnrolments) qualifyingTier = { id: t.id, name: t.name, percent: t.percent };

  const monthlyPence = enrolments * avg;
  return {
    enrolments,
    perCertificationPence,
    perCompletePence,
    monthlyPence,
    firstMonthPence: enrolments * avgFirst,
    annualPence: monthlyPence * 12,
    qualifyingTier,
  };
}

/** Whole-pound estimates: an estimate shown to the penny would suggest a precision it does not have. */
export const fmtEstimate = (pence: number, currency = "gbp") =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(Math.round(pence / 100));

export const fmtCount = (n: number) => (n >= 10 || Number.isInteger(n) ? Math.round(n).toLocaleString("en-GB") : n.toFixed(1));
