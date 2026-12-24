/**
 * /learning-experience hero: counts the sample dashboard's figures between the steps of the hero
 * sequence. The sequence itself (step classes s1…sN, pause, stopping off screen) is driven by
 * scripts/partnerships/page.ts; this script only watches the stage's classes.
 *
 * Each figure carries data-tw, a JSON list of [step, value] pairs. The markup holds the final value,
 * so without this script, or with reduced motion (when the stage is never animated), the dashboard
 * shows its finished state.
 */
const stage = document.querySelector<HTMLElement>("[data-ld]");
const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

if (stage && !still) {
  const fmt = new Intl.NumberFormat("en-GB");
  const figs = [...stage.querySelectorAll<Element>("[data-tw]")].map((el) => ({
    el,
    pairs: (JSON.parse(el.getAttribute("data-tw") || "[]") as [number, number][]).sort((a, b) => a[0] - b[0]),
    shown: NaN,
    raf: 0,
  }));
  const stepOf = () => {
    let s = 0;
    for (let i = 1; stage.classList.contains(`s${i}`); i++) s = i;
    return s;
  };
  let last = -1;
  const sync = () => {
    if (!stage.classList.contains("is-anim")) return;
    const step = stepOf();
    if (step === last) return;
    const forward = step > last && last >= 0;
    last = step;
    for (const f of figs) {
      let to = f.pairs[0]?.[1] ?? 0;
      for (const [at, v] of f.pairs) if (step >= at) to = v;
      if (to === f.shown) continue;
      cancelAnimationFrame(f.raf);
      const from = Number.isFinite(f.shown) ? f.shown : to;
      f.shown = to;
      if (!forward || from === to) { f.el.textContent = fmt.format(to); continue; }
      const t0 = performance.now(), dur = 900;
      const run = (t: number) => {
        const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
        f.el.textContent = fmt.format(Math.round(from + (to - from) * e));
        if (p < 1) f.raf = requestAnimationFrame(run);
      };
      f.raf = requestAnimationFrame(run);
    }
  };
  new MutationObserver(sync).observe(stage, { attributes: true, attributeFilter: ["class"] });
  sync();
}
