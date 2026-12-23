import { el, postJson } from "./util";

/**
 * The embedded exercise. Each choice is posted to /api/partners/demo, which marks it on the
 * server and returns the credit and explanation; the competency indicator then updates.
 */
interface Mark { credit: number; verdict: "correct" | "partial" | "incorrect"; feedback: string }
const root = document.querySelector<HTMLElement>("[data-demo]");
if (root) {
  const steps = [...root.querySelectorAll<HTMLElement>("[data-step]")];
  const done = root.querySelector<HTMLElement>("[data-done]")!;
  const ring = root.querySelector<SVGCircleElement>("[data-ring]")!;
  const overall = root.querySelector<HTMLElement>("[data-overall]")!;
  const live = root.querySelector<HTMLElement>("[data-live]")!;
  const R = 50, C = 2 * Math.PI * R;
  ring.style.strokeDasharray = String(C);
  ring.style.strokeDashoffset = String(C);
  const credits = new Map<string, number>();
  const VERDICT = { correct: "Well judged", partial: "Partly right", incorrect: "Not the best course" } as const;

  const paintOverall = () => {
    const vals = [...credits.values()];
    if (!vals.length) { overall.textContent = "–"; ring.style.strokeDashoffset = String(C); return; }
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    overall.textContent = `${Math.round(avg * 100)}%`;
    ring.style.strokeDashoffset = String(C * (1 - avg));
  };
  const paintComp = (step: string, credit: number | null) => {
    const li = root.querySelector<HTMLElement>(`[data-comp="${step}"]`);
    if (!li) return;
    li.querySelector<HTMLElement>(".b i")!.style.width = credit === null ? "0" : `${Math.round(credit * 100)}%`;
    li.querySelector<HTMLElement>("[data-v]")!.textContent = credit === null ? "Not yet assessed" : `${Math.round(credit * 100)}%`;
    li.classList.toggle("is-set", credit !== null);
    li.classList.remove("is-pulse");
    if (credit !== null) { void li.offsetWidth; li.classList.add("is-pulse"); }
  };
  const setDot = (id: string, cls: string) => {
    root.querySelectorAll<HTMLElement>("[data-step-dot]").forEach((d) => d.classList.remove("is-now"));
    root.querySelector<HTMLElement>(`[data-step-dot="${id}"]`)?.classList.add(cls);
  };
  const go = (i: number) => {
    steps.forEach((s, j) => (s.hidden = j !== i));
    done.hidden = true;
    if (steps[i]) {
      setDot(steps[i].dataset.step!, "is-now");
      steps[i].querySelector<HTMLElement>(".ps-ex-q")?.focus({ preventScroll: false });
    }
  };

  steps.forEach((s, i) => {
    const id = s.dataset.step!;
    const opts = [...s.querySelectorAll<HTMLButtonElement>("[data-choice]")];
    const fb = s.querySelector<HTMLElement>("[data-fb]")!;
    const nextWrap = s.querySelector<HTMLElement>("[data-next-wrap]")!;
    opts.forEach((b) => b.addEventListener("click", async () => {
      if (s.dataset.answered) return;
      s.dataset.answered = "1";
      opts.forEach((o) => { o.disabled = true; o.setAttribute("aria-pressed", String(o === b)); });
      b.classList.add("is-chosen");
      fb.hidden = false;
      fb.className = "ps-ex-fb";
      fb.textContent = "Marking…";
      const r = await postJson<Mark>("/api/partners/demo", { kind: "judgement", step: id, choice: b.dataset.choice });
      if (!r.ok) {
        delete s.dataset.answered;
        opts.forEach((o) => { o.disabled = false; o.removeAttribute("aria-pressed"); });
        b.classList.remove("is-chosen");
        fb.className = "ps-ex-fb is-err";
        fb.textContent = r.error ?? "The request could not be completed. Try again.";
        return;
      }
      b.classList.add(`is-${r.verdict}`);
      fb.className = `ps-ex-fb is-${r.verdict}`;
      fb.replaceChildren(el("strong", "", `${VERDICT[r.verdict]} · ${Math.round(r.credit * 100)}%`), el("span", "", r.feedback));
      credits.set(id, r.credit);
      paintComp(id, r.credit);
      paintOverall();
      root.querySelector<HTMLElement>(`[data-step-dot="${id}"]`)?.classList.add("is-done");
      live.textContent = `${VERDICT[r.verdict]}. Competency indicator updated to ${Math.round(r.credit * 100)} per cent.`;
      nextWrap.hidden = false;
    }));
    s.querySelector<HTMLButtonElement>("[data-next]")?.addEventListener("click", () => go(i + 1));
    s.querySelector<HTMLButtonElement>("[data-finish]")?.addEventListener("click", () => {
      steps.forEach((x) => (x.hidden = true));
      const vals = [...credits.values()];
      root.querySelector<HTMLElement>("[data-total]")!.textContent = String(Math.round((vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length)) * 100));
      done.hidden = false;
      done.focus();
    });
  });

  root.querySelector<HTMLButtonElement>("[data-restart]")?.addEventListener("click", () => {
    credits.clear();
    steps.forEach((s) => {
      delete s.dataset.answered;
      s.querySelectorAll<HTMLButtonElement>("[data-choice]").forEach((o) => { o.disabled = false; o.className = "ps-ex-opt"; o.removeAttribute("aria-pressed"); });
      const fb = s.querySelector<HTMLElement>("[data-fb]")!;
      fb.hidden = true;
      s.querySelector<HTMLElement>("[data-next-wrap]")!.hidden = true;
      paintComp(s.dataset.step!, null);
    });
    root.querySelectorAll<HTMLElement>("[data-step-dot]").forEach((d) => d.classList.remove("is-done"));
    paintOverall();
    go(0);
  });
}
