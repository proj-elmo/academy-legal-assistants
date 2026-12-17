/**
 * Affiliate earnings calculator: reads its configuration (real prices, VAT and tiers from settings)
 * from the component's data attribute and recomputes on every input. Without JavaScript the
 * server-rendered default estimate remains.
 */
import { estimate, fmtCount, fmtEstimate, type EstimateConfig, type EstimateInput } from "./estimate";

const fmtPence = (p: number, cur: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency: cur.toUpperCase() }).format(Math.round(p) / 100);

for (const root of document.querySelectorAll<HTMLElement>("[data-af-calc]")) {
  const cfg = JSON.parse(root.dataset.config ?? "{}") as EstimateConfig;
  const res = (k: string) => root.querySelector<HTMLElement>(`[data-res="${k}"]`);
  const out = (k: string) => root.querySelector<HTMLOutputElement>(`[data-out="${k}"]`);

  const read = (): EstimateInput => {
    const v = (k: string) => Number(root.querySelector<HTMLInputElement>(`input[type="range"][data-in="${k}"]`)?.value ?? 0);
    const rate = Number(root.querySelector<HTMLInputElement>('input[data-in="ratePercent"]:checked')?.value ?? cfg.tiers[0]?.percent ?? 0);
    return { visitors: v("visitors"), conversionPercent: v("conversionPercent"), certificationShare: v("certificationShare"), instalmentShare: v("instalmentShare"), ratePercent: rate };
  };

  const update = () => {
    const i = read();
    const e = estimate(cfg, i);
    const set = (el: HTMLElement | null, text: string) => { if (el && el.textContent !== text) el.textContent = text; };
    set(out("visitors"), i.visitors.toLocaleString("en-GB"));
    set(out("conversionPercent"), `${i.conversionPercent}%`);
    set(out("certificationShare"), `${i.certificationShare}%`);
    set(out("instalmentShare"), `${i.instalmentShare}%`);
    set(res("enrolments"), fmtCount(e.enrolments));
    set(res("monthly"), fmtEstimate(e.monthlyPence, cfg.currency));
    set(res("annual"), fmtEstimate(e.annualPence, cfg.currency));
    set(res("firstMonth"), fmtEstimate(e.firstMonthPence, cfg.currency));
    set(res("perCert"), fmtPence(e.perCertificationPence, cfg.currency));
    set(res("perComplete"), fmtPence(e.perCompletePence, cfg.currency));
    const note = res("tierNote");
    if (note) {
      note.textContent = "";
      if (e.qualifyingTier) {
        const strong = document.createElement("strong");
        strong.textContent = e.qualifyingTier.name;
        const chosen = i.ratePercent > e.qualifyingTier.percent ? ` The ${i.ratePercent}% rate you selected needs a higher volume.` : "";
        note.append("At this volume you would qualify for the ", strong, ` rate of ${e.qualifyingTier.percent}%.${chosen}`);
      }
    }
    // Range fill for browsers without accent styling of the track.
    root.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((r) => {
      const pct = ((Number(r.value) - Number(r.min)) / (Number(r.max) - Number(r.min))) * 100;
      r.style.setProperty("--fill", `${pct}%`);
    });
  };

  root.addEventListener("input", update);
  root.addEventListener("change", update);
  update();
}
