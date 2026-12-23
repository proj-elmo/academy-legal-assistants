import { announceAchievements, el, isTyping, post, renderQuestion, type EQ, type Marked } from "./question";

const host = document.querySelector<HTMLElement>("[data-daily]");
const dataEl = document.getElementById("daily-data");
if (host && dataEl) {
  const { question } = JSON.parse(dataEl.textContent || "{}") as { question: EQ | null };
  const slot = host.querySelector<HTMLElement>("[data-q]");
  if (question && slot) {
    const r = renderQuestion(question, "dq");
    slot.append(r.root);
    const err = el("p", { class: "small", role: "alert", style: "color:var(--bad);margin:.75rem 0 0" });
    const actions = el("div", { class: "en-q-actions" });
    const btn = el("button", { type: "button", class: "btn" }, "Submit answer");
    actions.append(el("span", { class: "en-kbd hide-sm" }, "One attempt per day"), btn);
    slot.append(err, actions);
    let done = false;
    btn.addEventListener("click", async () => {
      if (done) return;
      const resp = r.response();
      if (!resp) { err.textContent = "Choose an answer first."; return; }
      btn.disabled = true;
      err.textContent = "";
      try {
        const m = await post<Marked & { already: boolean; streak?: number; unlocked: any[] }>("/api/practice/daily", { response: resp });
        done = true;
        r.lock();
        r.feedback(m);
        actions.innerHTML = "";
        const note = el("p", { class: "small muted", style: "margin:0" });
        note.innerHTML = m.already
          ? "You had already answered today's challenge. Your first answer stands."
          : `${m.xp ? `<span class="en-xp">+${m.xp} XP</span> ` : ""}${m.streak ? `Study streak: ${m.streak} day${m.streak === 1 ? "" : "s"}. ` : ""}Come back tomorrow for the next scenario.`;
        actions.append(note, Object.assign(el("a", { class: "btn btn-outline btn-sm", href: "/revision" }), { textContent: "Start a revision session" }));
        announceAchievements(m.unlocked);
        document.querySelector("[data-today-dot]")?.classList.add(m.correct ? "correct" : "incorrect");
      } catch (e) {
        err.textContent = (e as Error).message;
        btn.disabled = false;
      }
    });
    document.addEventListener("keydown", (e) => {
      if (done || isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[1-9]$/.test(e.key)) r.select(Number(e.key) - 1);
    });
  }

  // Countdown to the next Europe/London day.
  const cd = document.querySelector<HTMLElement>("[data-countdown]");
  if (cd) {
    const end = Date.now() + Number(cd.dataset.ms || 0);
    const tick = () => {
      const s = Math.max(0, Math.floor((end - Date.now()) / 1000));
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
      cd.textContent = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
      if (s === 0) { cd.textContent = "Ready now"; clearInterval(t); }
    };
    tick();
    const t = setInterval(tick, 1000);
  }
}
