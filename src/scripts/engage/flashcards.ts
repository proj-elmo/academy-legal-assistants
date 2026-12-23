import { announceAchievements, esc, isTyping, post } from "./question";

interface Card { id: string; front: string; back: string; module: string; moduleNumber: number; competency: string | null; isNew: boolean }

const host = document.querySelector<HTMLElement>("[data-flashcards]");
const dataEl = document.getElementById("flashcard-data");
if (host && dataEl) {
  const { cards, sessionMin, xpSession, reviewedToday } = JSON.parse(dataEl.textContent || "{}") as { cards: Card[]; sessionMin: number; xpSession: number; reviewedToday: number };
  const stage = host.querySelector<HTMLElement>("[data-stage]")!;
  const startBtn = host.querySelector<HTMLButtonElement>("[data-start]");
  const intro = host.querySelector<HTMLElement>("[data-intro]");
  let i = 0;
  let flipped = false;
  let busy = false;
  let xp = 0;
  let reviewed = reviewedToday;
  const tally = [0, 0, 0, 0];
  const unlocked: any[] = [];
  const labels = ["Again", "Hard", "Good", "Easy"];
  const hints = ["See tomorrow", "Shorter gap", "Normal gap", "Longer gap"];

  const render = () => {
    const c = cards[i];
    flipped = false;
    stage.innerHTML = `
      <div class="row between small muted" style="margin-bottom:.6rem"><span>Card ${i + 1} of ${cards.length}</span><span>${c.isNew ? "New card · " : ""}Module ${c.moduleNumber}</span></div>
      <div class="progress" style="margin-bottom:1rem"><span style="width:${(i / cards.length) * 100}%"></span></div>
      <div class="en-fc" data-card>
        <div class="en-fc-inner">
          <div class="en-fc-face en-fc-front" aria-hidden="false"><span class="en-label">Prompt</span>${c.competency ? `<span class="tag tag-muted">${esc(c.competency)}</span>` : ""}<p>${esc(c.front)}</p></div>
          <div class="en-fc-face en-fc-back" aria-hidden="true"><span class="en-label">Answer</span><p class="q">${esc(c.front)}</p><p>${esc(c.back)}</p></div>
        </div>
      </div>
      <div data-controls style="margin-top:1rem">
        <button type="button" class="btn" data-flip style="width:100%">Show answer <span class="hide-sm" style="opacity:.7;font-weight:400">&nbsp;(Space)</span></button>
      </div>
      <p class="sr-only" aria-live="polite" data-live></p>`;
    stage.querySelector<HTMLButtonElement>("[data-flip]")!.addEventListener("click", flip);
    stage.querySelector<HTMLButtonElement>("[data-flip]")!.focus({ preventScroll: true });
  };

  const flip = () => {
    if (flipped) return;
    flipped = true;
    const card = stage.querySelector<HTMLElement>("[data-card]")!;
    card.classList.add("is-flipped");
    card.querySelector(".en-fc-front")!.setAttribute("aria-hidden", "true");
    card.querySelector(".en-fc-back")!.setAttribute("aria-hidden", "false");
    stage.querySelector<HTMLElement>("[data-live]")!.textContent = `Answer: ${cards[i].back}`;
    const ctl = stage.querySelector<HTMLElement>("[data-controls]")!;
    ctl.innerHTML = `<p class="small muted center" style="margin:0 0 .25rem">How well did you recall it?</p><div class="en-grades" role="group" aria-label="Grade your recall">${labels
      .map((l, g) => `<button type="button" data-g="${g}"><span>${l}</span><small><kbd>${g + 1}</kbd> ${hints[g]}</small></button>`)
      .join("")}</div><p class="small" role="alert" data-err style="color:var(--bad);margin:.5rem 0 0"></p>`;
    ctl.querySelectorAll<HTMLButtonElement>("[data-g]").forEach((b) => b.addEventListener("click", () => grade(Number(b.dataset.g))));
    ctl.querySelector<HTMLButtonElement>('[data-g="2"]')!.focus({ preventScroll: true });
  };

  const grade = async (g: number) => {
    if (!flipped || busy) return;
    busy = true;
    try {
      const r = await post<any>("/api/practice/flashcard", { cardId: cards[i].id, grade: g });
      xp += r.xp ?? 0;
      reviewed = r.reviewedToday ?? reviewed + 1;
      tally[g]++;
      if (r.unlocked?.length) unlocked.push(...r.unlocked);
      i++;
      if (i < cards.length) render();
      else finish();
    } catch (e) {
      const err = stage.querySelector<HTMLElement>("[data-err]");
      if (err) err.textContent = (e as Error).message;
    } finally {
      busy = false;
    }
  };

  const finish = () => {
    const done = tally.reduce((a, b) => a + b, 0);
    stage.innerHTML = `<section class="en-card en-summary" tabindex="-1">
      <p class="en-label">Session complete</p>
      <div class="row" style="align-items:baseline;gap:1rem"><span class="score">${done}</span><span class="muted">cards reviewed</span>${xp ? `<span class="en-xp">+${xp} XP</span>` : ""}</div>
      <ul class="en-list" style="margin-top:1rem">${labels.map((l, g) => `<li><span class="t">${l}</span><span class="s">${tally[g]}</span></li>`).join("")}</ul>
      <p class="small muted" style="margin-top:1rem">${xp ? `Daily flashcard review complete: ${xp} XP.` : reviewed >= sessionMin ? "You have already earned today's flashcard XP. Further reviews still adjust your schedule." : `Review ${sessionMin - reviewed} more card${sessionMin - reviewed === 1 ? "" : "s"} today to earn the daily flashcard XP (${xpSession}).`} Cards marked “Again” return tomorrow.</p>
      <div class="btn-row" style="margin-top:1.2rem"><a class="btn" href="/flashcards">Back to decks</a><a class="btn btn-outline" href="/revision">Start a revision session</a></div>
    </section>`;
    stage.querySelector<HTMLElement>(".en-summary")?.focus();
    announceAchievements(unlocked);
  };

  startBtn?.addEventListener("click", () => {
    if (!cards.length) return;
    intro?.setAttribute("hidden", "");
    stage.hidden = false;
    document.querySelector("[data-decks]")?.setAttribute("hidden", "");
    render();
  });

  document.addEventListener("keydown", (e) => {
    if (stage.hidden || isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!stage.querySelector("[data-card]")) return;
    if ((e.key === " " || e.key === "Enter") && !flipped) { e.preventDefault(); flip(); return; }
    if (flipped && /^[1-4]$/.test(e.key)) { e.preventDefault(); grade(Number(e.key) - 1); }
  });
}
