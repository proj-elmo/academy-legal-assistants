import { announce, emitAttempted, h, lessonId, postJson } from "./util";

/** Inline knowledge checks: marked on the server (markPractice) so attempts are recorded. */
export function initChecks(root: ParentNode) {
  root.querySelectorAll<HTMLFormElement>("form[data-check]").forEach((form) => {
    const qid = form.dataset.check!;
    const submit = form.querySelector<HTMLButtonElement>("[data-cq-submit]")!;
    const retry = form.querySelector<HTMLButtonElement>("[data-cq-retry]")!;
    const fb = form.querySelector<HTMLElement>("[data-cq-feedback]")!;
    const inputs = [...form.querySelectorAll<HTMLInputElement>("input")];
    const opts = [...form.querySelectorAll<HTMLElement>("[data-opt]")];

    const reset = () => {
      inputs.forEach((i) => { i.checked = false; i.disabled = false; });
      opts.forEach((o) => { o.classList.remove("is-right", "is-wrong", "is-missed"); o.querySelector(".cq-mark")!.textContent = ""; });
      fb.replaceChildren();
      form.classList.remove("is-correct", "is-incorrect");
      submit.hidden = false;
      submit.disabled = false;
      retry.hidden = true;
      inputs[0]?.focus();
    };

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const response = inputs.filter((i) => i.checked).map((i) => i.value);
      if (!response.length) {
        fb.replaceChildren(h("p", { class: "cq-msg" }, "Choose an answer first."));
        return;
      }
      submit.disabled = true;
      submit.textContent = "Checking…";
      const r = await postJson<{ correct: boolean; answer: string[]; explanation: string; xp: number }>("/api/learn/check", { lesson: lessonId(), question: qid, response });
      submit.textContent = "Check answer";
      if (!r.ok) {
        submit.disabled = false;
        fb.replaceChildren(h("p", { class: "cq-msg cq-err" }, r.error ?? "Your answer could not be checked. Try again."));
        return;
      }
      const answer = new Set(r.answer);
      inputs.forEach((i) => (i.disabled = true));
      opts.forEach((o) => {
        const id = o.dataset.opt!;
        const chosen = response.includes(id);
        const mark = o.querySelector(".cq-mark")!;
        if (answer.has(id) && chosen) { o.classList.add("is-right"); mark.textContent = "Correct"; }
        else if (answer.has(id)) { o.classList.add("is-missed"); mark.textContent = "Correct answer"; }
        else if (chosen) { o.classList.add("is-wrong"); mark.textContent = "Not correct"; }
      });
      form.classList.add(r.correct ? "is-correct" : "is-incorrect");
      fb.replaceChildren(
        h("p", { class: "cq-verdict" }, r.correct ? "Correct." : "Incorrect.", r.xp ? h("span", { class: "xp-chip" }, `+${r.xp} XP`) : null),
        h("p", { class: "cq-expl" }, r.explanation),
      );
      announce(`${r.correct ? "Correct" : "Incorrect"}. ${r.explanation}`);
      submit.hidden = true;
      retry.hidden = false;
      form.querySelector("[data-cq-prev]")?.remove();
      emitAttempted({ type: "check", id: qid, xp: r.xp });
    });
    retry.addEventListener("click", reset);
  });
}
