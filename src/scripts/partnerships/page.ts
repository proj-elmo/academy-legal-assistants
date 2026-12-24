import { radarSvg } from "~/scripts/free/radar";
import { onVisible, reduced } from "./util";

/**
 * Partnerships page: scroll reveals, counters, the hero sequence, accessible tabs and the
 * progress timeline. Everything is progressive: without this script the page shows every
 * composition in its finished state.
 */
const root = document.documentElement;
const still = reduced();
if (!still) root.classList.add("ps-js");

// ------------------------------------------------------------ reveals
document.querySelectorAll<HTMLElement>("[data-reveal]").forEach((s) => onVisible(s, () => s.classList.add("is-in"), 0.12));

// ------------------------------------------------------------ counters
const fmt = new Intl.NumberFormat("en-GB");
document.querySelectorAll<HTMLElement>("[data-count]").forEach((n) => {
  const to = Number(n.dataset.count);
  if (still || !Number.isFinite(to) || to <= 0) return;
  n.style.minWidth = `${n.getBoundingClientRect().width}px`;
  onVisible(n, () => {
    const t0 = performance.now(), dur = 1400;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      n.textContent = fmt.format(Math.round(to * e));
      if (p < 1) requestAnimationFrame(step);
      else n.textContent = fmt.format(to);
    };
    n.textContent = "0";
    requestAnimationFrame(step);
  }, 0.6);
});

// ------------------------------------------------------------ hero sequence
const hs = document.querySelector<HTMLElement>("[data-hs]");
const pauseBtn = document.querySelector<HTMLButtonElement>("[data-hs-pause]");
if (hs && !still) {
  // Other pages reuse the sequence with their own composition: data-hs-steps sets the number of
  // steps, data-hs-hold the step that lingers longest, and data-at on a value the step it changes at.
  const STEPS = Number(hs.dataset.hsSteps) || 8;
  const HOLD = Number(hs.dataset.hsHold) || 3;
  let step = 0, timer = 0, paused = false, visible = true;
  const values = [...hs.querySelectorAll<HTMLElement>(".hs-v")];
  const apply = () => {
    for (let i = 1; i <= STEPS; i++) hs.classList.toggle(`s${i}`, step >= i);
    values.forEach((v) => {
      const show = v.dataset.at ? step >= Number(v.dataset.at) : (v.closest(".hs-comp") && step >= 6) || (v.closest(".hs-cred") && step >= 8);
      v.textContent = `${show ? v.dataset.to : v.dataset.from}${v.dataset.unit ?? "%"}`;
    });
  };
  const delay = () => (step === 0 ? 900 : step === STEPS ? 4200 : step === HOLD ? 2200 : 1500);
  const tick = () => {
    if (paused || !visible) return;
    step = step >= STEPS ? 0 : step + 1;
    apply();
    timer = window.setTimeout(tick, delay());
  };
  hs.classList.add("is-anim");
  apply();
  timer = window.setTimeout(tick, 600);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([e]) => {
      const was = visible;
      visible = e.isIntersecting;
      if (visible && !was && !paused) { window.clearTimeout(timer); timer = window.setTimeout(tick, 400); }
    }).observe(hs);
  }
  if (pauseBtn) {
    pauseBtn.hidden = false;
    pauseBtn.addEventListener("click", () => {
      paused = !paused;
      pauseBtn.setAttribute("aria-pressed", String(paused));
      pauseBtn.textContent = paused ? "Play animation" : "Pause animation";
      window.clearTimeout(timer);
      if (paused) { step = STEPS; apply(); } else timer = window.setTimeout(tick, 300);
    });
  }
}

// ------------------------------------------------------------ tabs (WAI-ARIA pattern)
document.querySelectorAll<HTMLElement>("[data-tabs-root]").forEach((rootEl) => {
  const tabs = [...rootEl.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const select = (t: HTMLButtonElement, focus = false) => {
    tabs.forEach((x) => {
      const on = x === t;
      x.setAttribute("aria-selected", String(on));
      x.tabIndex = on ? 0 : -1;
      const p = document.getElementById(x.getAttribute("aria-controls") ?? "");
      if (p) p.hidden = !on;
    });
    if (focus) t.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => select(t));
    t.addEventListener("keydown", (e) => {
      const k = e.key;
      let j = -1;
      if (k === "ArrowRight" || k === "ArrowDown") j = (i + 1) % tabs.length;
      if (k === "ArrowLeft" || k === "ArrowUp") j = (i - 1 + tabs.length) % tabs.length;
      if (k === "Home") j = 0;
      if (k === "End") j = tabs.length - 1;
      if (j >= 0) { e.preventDefault(); select(tabs[j], true); }
    });
  });
});

// ------------------------------------------------------------ progress over time (demonstration data)
const prog = document.querySelector<HTMLElement>("[data-prog]");
const pjson = prog?.querySelector<HTMLScriptElement>("[data-prog-json]");
if (prog && pjson) {
  type D = { labels: { short: string; label: string }[]; series: number[][]; weeks: number[]; progress: number[]; modDone: number[]; simsDone: number[]; achWeek: number[]; msAt: number[]; rec: { comp: string; module: string }[] };
  const d = JSON.parse(pjson.textContent || "{}") as D;
  const radar = prog.querySelector<HTMLElement>("[data-radar]")!;
  const bars = [...prog.querySelectorAll<HTMLElement>("[data-skill] li")];
  const btns = [...prog.querySelectorAll<HTMLButtonElement>("[data-week]")];
  const q = <T extends HTMLElement>(s: string) => prog.querySelector<T>(s);
  let cur = d.series[d.series.length - 1].slice();
  let anim = 0;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const draw = (vals: number[]) => {
    radar.innerHTML = radarSvg(d.labels.map((l, i) => ({ ...l, score: vals[i] })), { size: 360 });
    bars.forEach((b, i) => {
      b.querySelector<HTMLElement>(".b i")!.style.width = pct(vals[i]);
      b.querySelector<HTMLElement>(".v")!.textContent = pct(vals[i]);
    });
  };
  const show = (w: number, animate = true) => {
    btns.forEach((b, i) => b.setAttribute("aria-pressed", String(i === w)));
    const target = d.series[w];
    q<HTMLElement>("[data-p-prog]")!.textContent = pct(d.progress[w]);
    q<HTMLElement>("[data-p-bar]")!.style.width = pct(d.progress[w]);
    q<HTMLElement>("[data-p-mod]")!.textContent = String(d.modDone[w]);
    q<HTMLElement>("[data-p-sim]")!.textContent = String(d.simsDone[w]);
    q<HTMLElement>("[data-rec-c]")!.textContent = d.rec[w].comp;
    q<HTMLElement>("[data-rec-m]")!.textContent = d.rec[w].module;
    prog.querySelectorAll<HTMLElement>("[data-ach]").forEach((a) => a.classList.toggle("is-on", Number(a.dataset.ach) <= w));
    prog.querySelectorAll<HTMLElement>("[data-miles] li").forEach((m, i) => m.classList.toggle("is-done", i <= d.msAt[w]));
    cancelAnimationFrame(anim);
    if (!animate || still) { cur = target.slice(); draw(cur); return; }
    const from = cur.slice(), t0 = performance.now(), dur = 700;
    const stepFn = (t: number) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      cur = from.map((v, i) => v + (target[i] - v) * e);
      draw(cur);
      if (p < 1) anim = requestAnimationFrame(stepFn);
    };
    anim = requestAnimationFrame(stepFn);
  };
  let auto = 0, user = false;
  btns.forEach((b, i) => b.addEventListener("click", () => { user = true; window.clearTimeout(auto); show(i); }));
  if (!still) {
    show(0, false);
    onVisible(prog, () => {
      let w = 0;
      const next = () => {
        if (user || w >= d.weeks.length - 1) return;
        w++;
        show(w);
        auto = window.setTimeout(next, 1700);
      };
      auto = window.setTimeout(next, 900);
    }, 0.35);
  }
}
