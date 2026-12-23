import { announceAchievements, el, esc, isTyping, post, renderQuestion, type EQ, type Marked, type Rendered } from "./question";

const host = document.querySelector<HTMLElement>("[data-revision]");
const dataEl = document.getElementById("revision-data");
if (host && dataEl) {
  const { questions, xpRevision } = JSON.parse(dataEl.textContent || "{}") as { questions: EQ[]; xpRevision: number };
  const results: { q: EQ; correct: boolean }[] = [];
  let i = 0;
  let xp = 0;
  let cur: Rendered | null = null;
  let state: "answer" | "next" | "busy" = "answer";
  const stage = host.querySelector<HTMLElement>("[data-stage]")!;
  const steps = host.querySelector<HTMLElement>("[data-steps]")!;
  steps.innerHTML = questions.map(() => "<i></i>").join("");

  const paintSteps = () => [...steps.children].forEach((s, k) => {
    s.className = k < results.length ? (results[k].correct ? "ok" : "bad") : k === i ? "cur" : "";
  });

  const show = () => {
    const q = questions[i];
    state = "answer";
    paintSteps();
    stage.innerHTML = "";
    const card = el("section", { class: "en-q", "aria-label": `Question ${i + 1} of ${questions.length}` });
    card.append(el("div", { class: "en-q-meta" }, `<span>Question ${i + 1} of ${questions.length}</span><span>${esc(q.competencyLabel)} · ${"●".repeat(q.difficulty)}${"○".repeat(3 - q.difficulty)}<span class="sr-only"> difficulty ${q.difficulty} of 3</span></span>`));
    cur = renderQuestion(q, `rq${i}`);
    card.append(cur.root);
    const err = el("p", { class: "small", role: "alert", style: "color:var(--bad);margin:.75rem 0 0" });
    const actions = el("div", { class: "en-q-actions" });
    const btn = el("button", { type: "button", class: "btn" }, "Check answer");
    actions.append(el("span", { class: "en-kbd hide-sm" }, q.options && q.format !== "order" && q.format !== "match" ? "Keys <kbd>1</kbd> to <kbd>9</kbd> select · <kbd>Enter</kbd> checks" : "<kbd>Enter</kbd> checks"), btn);
    card.append(err, actions);
    stage.append(card);
    const h = card.querySelector<HTMLElement>(".en-q-stem");
    h?.setAttribute("tabindex", "-1");
    if (i > 0) h?.focus({ preventScroll: false });

    btn.addEventListener("click", async () => {
      if (state === "next") return next();
      if (state !== "answer") return;
      const r = cur!.response();
      if (!r) { err.textContent = "Choose or enter an answer first."; return; }
      err.textContent = "";
      state = "busy";
      btn.disabled = true;
      try {
        const m = await post<Marked & { ok: boolean }>("/api/practice/revision", { questionId: q.id, response: r });
        cur!.lock();
        cur!.feedback(m);
        xp += m.xp ?? 0;
        results.push({ q, correct: m.correct });
        paintSteps();
        btn.textContent = i + 1 < questions.length ? "Next question" : "View summary";
        state = "next";
      } catch (e) {
        err.textContent = (e as Error).message;
        state = "answer";
      } finally {
        btn.disabled = false;
        if (state === "next") btn.focus({ preventScroll: true });
      }
    });
  };

  const next = () => {
    i++;
    if (i < questions.length) show();
    else finish();
  };

  const finish = async () => {
    paintSteps();
    stage.innerHTML = `<section class="en-card en-summary" aria-live="polite"><p class="muted">Saving your session…</p></section>`;
    const comps = [...new Set(results.map((r) => r.q.competency))];
    let s: any = { xp: 0, mastery: [], unlocked: [], answeredToday: results.length, needed: 5, alreadyAwarded: false };
    try { s = await post("/api/practice/revision", { action: "complete", competencies: comps }); } catch { /* summary still useful */ }
    const correct = results.filter((r) => r.correct).length;
    const byComp = comps.map((c) => {
      const rs = results.filter((r) => r.q.competency === c);
      const m = s.mastery.find((x: any) => x.id === c);
      return { label: rs[0].q.competencyLabel, id: c, n: rs.length, ok: rs.filter((r) => r.correct).length, mastery: m?.mastery ?? null };
    }).sort((a, b) => a.ok / a.n - b.ok / b.n);
    const total = xp + (s.xp ?? 0);
    const xpNote = s.xp
      ? `Daily revision completed: +${s.xp} XP.`
      : s.alreadyAwarded ? "You have already earned today's revision XP. Further practice still updates your spaced-repetition schedule."
      : `Answer at least ${s.needed} revision questions in a day to earn the daily revision XP (${xpRevision}).`;
    const weakest = byComp[0];
    stage.innerHTML = `<section class="en-card en-summary" tabindex="-1">
      <p class="en-label">Session complete</p>
      <div class="row" style="align-items:baseline;gap:1rem"><span class="score">${correct}/${results.length}</span><span class="muted">answered correctly</span>${total ? `<span class="en-xp">+${total} XP</span>` : ""}</div>
      <p class="small muted" style="margin-top:.6rem">${esc(xpNote)}</p>
      <h3 style="margin-top:1.4rem">By competency</h3>
      <ul class="en-list">${byComp.map((c) => `<li><span><span class="t">${esc(c.label)}</span><br><span class="s">${c.ok} of ${c.n} correct${c.mastery !== null ? ` · mastery now ${c.mastery}%` : ""}</span></span><a class="btn btn-outline btn-sm" href="/revision?focus=${encodeURIComponent(c.id)}">Focus</a></li>`).join("")}</ul>
      <div class="btn-row" style="margin-top:1.4rem">
        <a class="btn" href="/revision${weakest && weakest.ok < weakest.n ? `?focus=${encodeURIComponent(weakest.id)}` : ""}">${weakest && weakest.ok < weakest.n ? `Revise ${esc(weakest.label.toLowerCase())}` : "Start another session"}</a>
        <a class="btn btn-outline" href="/flashcards">Flashcards</a>
        <a class="btn btn-ghost" href="/dashboard">Back to dashboard</a>
      </div></section>`;
    stage.querySelector<HTMLElement>(".en-summary")?.focus();
    announceAchievements(s.unlocked);
  };

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const btn = stage.querySelector<HTMLButtonElement>(".en-q-actions .btn");
    if (e.key === "Enter" && btn && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLSelectElement) && !(e.target instanceof HTMLAnchorElement)) { e.preventDefault(); btn.click(); return; }
    if (isTyping(e) || state !== "answer" || !cur) return;
    if (/^[1-9]$/.test(e.key)) { cur.select(Number(e.key) - 1); }
  });

  if (questions.length) show();
}
