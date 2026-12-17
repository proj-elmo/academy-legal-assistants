/**
 * Insights exercises: collect the reader's response, post it to /api/insights/exercise (marked on
 * the server), then show the marking, feedback and model answer. No answers are in the page.
 */
import { beacon } from "./insights-common";

interface MarkResult {
  score: number; max: number; correct: boolean; feedback: string;
  items?: Record<string, { correct: boolean; note?: string; expected?: string }>;
  explanation?: string; solution?: any;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function response(root: HTMLElement): unknown {
  const kind = root.dataset.kind;
  const form = root.querySelector<HTMLFormElement>("[data-ex-form]")!;
  switch (kind) {
    case "choice": return { choice: form.querySelector<HTMLInputElement>("input[type=radio]:checked")?.value ?? "" };
    case "multi": return { choices: [...form.querySelectorAll<HTMLInputElement>("input[type=checkbox]:checked")].map((i) => i.value) };
    case "doc-review": return { lines: [...form.querySelectorAll<HTMLInputElement>("input[type=checkbox]:checked")].map((i) => i.value) };
    case "sequence": return { order: [...form.querySelectorAll<HTMLElement>("[data-seq] > li")].map((li) => li.dataset.id) };
    case "sort": return { placement: Object.fromEntries([...form.querySelectorAll<HTMLSelectElement>("select")].map((s) => [s.name, s.value])) };
  }
  return {};
}

function incomplete(root: HTMLElement): string | null {
  const r = response(root) as any;
  switch (root.dataset.kind) {
    case "choice": return r.choice ? null : "Choose an answer first.";
    case "multi": case "doc-review": return (r.choices ?? r.lines).length ? null : "Select at least one first.";
    case "sort": return Object.values(r.placement).some((v) => !v) ? "Place every item first." : null;
  }
  return null;
}

function paint(root: HTMLElement, res: MarkResult) {
  const form = root.querySelector<HTMLFormElement>("[data-ex-form]")!;
  root.classList.add("is-marked");
  root.classList.toggle("is-correct", res.correct);
  form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("input, select, .ex-move").forEach((el) => (el.disabled = true));
  const kind = root.dataset.kind;
  const items = res.items ?? {};
  const mark = (el: Element | null, ok: boolean | null, note?: string) => {
    if (!el) return;
    el.classList.remove("is-right", "is-wrong", "is-missed");
    if (ok === true) el.classList.add("is-right");
    if (ok === false) el.classList.add("is-wrong");
    const n = el.querySelector<HTMLElement>("[data-note]");
    if (n && note) { n.hidden = false; n.textContent = note; }
  };
  if (kind === "choice") {
    const pick = (response(root) as any).choice;
    const answer = res.solution?.answer;
    const fb = res.solution?.feedback ?? {};
    form.querySelectorAll<HTMLElement>("[data-opt]").forEach((el) => {
      const id = el.dataset.opt!;
      if (id === answer) mark(el, true, id === pick ? undefined : "The best response.");
      else if (id === pick) mark(el, false);
      const n = el.querySelector<HTMLElement>("[data-note]");
      if (n && fb[id] && (id === pick || id === answer)) { n.hidden = false; n.textContent = fb[id]; }
    });
  } else if (kind === "multi" || kind === "doc-review") {
    const want = new Set<string>(res.solution?.answers ?? res.solution?.issues ?? []);
    form.querySelectorAll<HTMLElement>("[data-opt]").forEach((el) => {
      const id = el.dataset.opt!;
      const chosen = !!el.querySelector<HTMLInputElement>("input")?.checked;
      const it = items[id];
      if (chosen) mark(el, want.has(id), it?.note);
      else if (want.has(id)) { el.classList.add("is-missed"); mark(el, null, it?.note ?? "Missed: this one should have been selected."); }
    });
  } else if (kind === "sequence") {
    form.querySelectorAll<HTMLElement>("[data-seq] > li").forEach((li) => { const it = items[li.dataset.id!]; mark(li, it?.correct ?? false, it && !it.correct ? `Belongs at position ${it.expected}.` : undefined); });
  } else if (kind === "sort") {
    form.querySelectorAll<HTMLElement>(".ex-sort-item").forEach((row) => { const it = items[row.dataset.id!]; mark(row, it?.correct ?? false, it && !it.correct ? `Belongs in: ${it.expected}` : undefined); });
  }
  const out = root.querySelector<HTMLElement>("[data-ex-result]")!;
  out.innerHTML = `<p class="ex-score"><span class="ex-score-n">${res.score}<span>/${res.max}</span></span><span>${esc(res.feedback)}</span></p>${res.explanation ? `<div class="ex-explain"><p class="ex-explain-h">Why</p><p>${esc(res.explanation)}</p></div>` : ""}`;
  out.focus({ preventScroll: false });
  root.querySelector<HTMLElement>("[data-ex-submit]")!.hidden = true;
  root.querySelector<HTMLElement>("[data-ex-reset]")!.hidden = false;
}

function reset(root: HTMLElement) {
  const form = root.querySelector<HTMLFormElement>("[data-ex-form]")!;
  root.classList.remove("is-marked", "is-correct");
  form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("input, select, .ex-move").forEach((el) => (el.disabled = false));
  form.querySelectorAll("input[type=radio], input[type=checkbox]").forEach((i) => ((i as HTMLInputElement).checked = false));
  form.querySelectorAll("select").forEach((s) => ((s as HTMLSelectElement).value = ""));
  form.querySelectorAll(".is-right, .is-wrong, .is-missed").forEach((el) => el.classList.remove("is-right", "is-wrong", "is-missed"));
  form.querySelectorAll<HTMLElement>("[data-note]").forEach((n) => { n.hidden = true; n.textContent = ""; });
  root.querySelector<HTMLElement>("[data-ex-result]")!.innerHTML = "";
  root.querySelector<HTMLElement>("[data-ex-submit]")!.hidden = false;
  root.querySelector<HTMLElement>("[data-ex-reset]")!.hidden = true;
}

export function initExercises(scope: ParentNode = document) {
  scope.querySelectorAll<HTMLElement>("[data-exercise]").forEach((root) => {
    if (root.dataset.ready) return;
    root.dataset.ready = "1";
    const id = root.dataset.exercise!;
    const articleId = root.dataset.article;
    const form = root.querySelector<HTMLFormElement>("[data-ex-form]")!;
    let started = false;
    const start = () => { if (started) return; started = true; if (!root.dataset.preview) beacon("exercise_start", articleId, { exerciseId: id }); };
    form.addEventListener("change", start);
    // Sequence: move items with buttons (keyboard accessible); focus follows the moved item.
    root.querySelectorAll<HTMLButtonElement>("[data-move]").forEach((b) => b.addEventListener("click", () => {
      start();
      const li = b.closest("li")!;
      const dir = Number(b.dataset.move);
      const sib = dir < 0 ? li.previousElementSibling : li.nextElementSibling;
      if (!sib) return;
      if (dir < 0) sib.before(li); else sib.after(li);
      b.focus();
      const pos = [...li.parentElement!.children].indexOf(li) + 1;
      const out = root.querySelector<HTMLElement>("[data-ex-result]")!;
      out.textContent = `Moved to position ${pos}.`;
    }));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const out = root.querySelector<HTMLElement>("[data-ex-result]")!;
      const warn = incomplete(root);
      if (warn) { out.textContent = warn; return; }
      start();
      const btn = root.querySelector<HTMLButtonElement>("[data-ex-submit]")!;
      btn.disabled = true;
      out.textContent = "Checking…";
      try {
        const r = await fetch("/api/insights/exercise", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, response: response(root), preview: root.dataset.preview, path: location.pathname }) });
        const j = (await r.json()) as { ok: boolean; result?: MarkResult; error?: string };
        if (!r.ok || !j.result) { out.textContent = j.error ?? "This exercise could not be checked. Please try again."; return; }
        paint(root, j.result);
      } catch {
        out.textContent = "We could not reach the server. Please try again.";
      } finally {
        btn.disabled = false;
      }
    });
    root.querySelector<HTMLButtonElement>("[data-ex-reset]")!.addEventListener("click", () => reset(root));
  });
}
