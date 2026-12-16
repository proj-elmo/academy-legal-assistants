import { announce, emitAttempted, h, postJson, reducedMotion, type Attempted } from "./util";
import { initChecks } from "./checks";
import { initActivities } from "./activities";
import { initDiagrams } from "./diagrams";

const root = document.querySelector<HTMLElement>("article.lesson[data-lesson]");
if (root) init(root);

function init(root: HTMLElement) {
  const lesson = root.dataset.lesson!;
  const enrolled = root.dataset.enrolled === "1";
  let completed = root.dataset.completed === "1";
  const minutes = Number(root.dataset.minutes) || 20;
  const blocks = [...root.querySelectorAll<HTMLElement>("[data-block]")];
  const required = JSON.parse(root.dataset.required || '{"checks":[],"activities":[]}') as { checks: string[]; activities: string[] };
  const done = JSON.parse(root.dataset.done || '{"checks":[],"activities":[]}') as { checks: string[]; activities: string[] };
  const titles = JSON.parse(root.dataset.titles || "{}") as Record<string, string>;
  const doneSet = new Set([...done.checks, ...done.activities]);

  initDiagrams(root);
  initChecks(root);
  initActivities(root);
  initFlashcards(root);

  postJson("/api/learn/progress", { lesson, action: "start" });

  // ------------------------------------------------ reading progress + time left
  const bar = document.querySelector<HTMLElement>("[data-read-bar]");
  const railBar = root.querySelector<HTMLElement>("[data-rail-bar]");
  const railPct = root.querySelector<HTMLElement>("[data-rail-pct]");
  const timeLeft = root.querySelector<HTMLElement>("[data-time-left]");
  const body = root.querySelector<HTMLElement>(".lesson-body")!;
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const r = body.getBoundingClientRect();
      const total = r.height - window.innerHeight * 0.6;
      const p = Math.max(0, Math.min(1, (-r.top + window.innerHeight * 0.2) / Math.max(1, total)));
      if (bar) bar.style.width = `${p * 100}%`;
      if (railBar) railBar.style.width = `${p * 100}%`;
      if (railPct) railPct.textContent = `${Math.round(p * 100)}%`;
      if (timeLeft) {
        const left = Math.round(minutes * (1 - p));
        timeLeft.textContent = p < 0.03 ? `About ${minutes} min` : left <= 1 ? "Less than a minute left" : `About ${left} min left`;
      }
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  onScroll();

  // ------------------------------------------------ position tracking (resume)
  let current = 0;
  let saved = Number(root.dataset.position) || 0;
  let saveTimer = 0;
  const railLinks = new Map([...root.querySelectorAll<HTMLAnchorElement>("[data-rail]")].map((a) => [Number(a.dataset.rail), a]));
  const visible = new Set<number>();
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const i = Number((e.target as HTMLElement).dataset.block);
        if (e.isIntersecting) visible.add(i);
        else visible.delete(i);
      }
      if (!visible.size) return;
      current = Math.min(...visible);
      let active = -1;
      for (const k of railLinks.keys()) if (k <= current) active = k;
      railLinks.forEach((a, k) => (k === active ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
      if (current !== saved) {
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
          saved = current;
          postJson("/api/learn/progress", { lesson, action: "position", position: current });
        }, 2500);
      }
    },
    { rootMargin: "-20% 0px -55% 0px" },
  );
  blocks.forEach((b) => io.observe(b));

  const resume = root.querySelector<HTMLElement>("[data-resume]");
  if (resume && !completed && saved > 1 && saved < blocks.length - 1 && !location.hash) {
    resume.hidden = false;
    resume.querySelector("[data-resume-go]")?.addEventListener("click", () => {
      const target = blocks[saved];
      resume.hidden = true;
      target?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
      const focusable = target?.querySelector<HTMLElement>("h2, h3, button, a, input, select") ?? target;
      if (focusable) { if (!focusable.hasAttribute("tabindex") && !/^(BUTTON|A|INPUT|SELECT)$/.test(focusable.tagName)) focusable.setAttribute("tabindex", "-1"); focusable.focus({ preventScroll: true }); }
    });
    resume.querySelector("[data-resume-dismiss]")?.addEventListener("click", () => (resume.hidden = true));
  }

  // ------------------------------------------------ completion gating
  const btn = root.querySelector<HTMLButtonElement>("[data-complete]");
  const status = root.querySelector<HTMLElement>("[data-finish-status]");
  const missingList = root.querySelector<HTMLElement>("[data-finish-missing]");
  const outstanding = () => [...required.checks, ...required.activities].filter((id) => !doneSet.has(id));
  const anchorFor = (id: string) => (required.checks.includes(id) ? `#chk-${id}` : `#act-${id}`);
  const refresh = () => {
    if (!btn || !status || !missingList) return;
    const left = outstanding();
    missingList.replaceChildren();
    if (completed) {
      btn.disabled = true;
      btn.textContent = "Completed";
      status.textContent = "You have completed this lesson. You can revisit the activities at any time.";
      return;
    }
    btn.disabled = left.length > 0;
    if (left.length) {
      status.textContent = `Attempt ${left.length === 1 ? "the remaining item" : `the ${left.length} remaining items`} to finish the lesson. You do not need full marks.`;
      for (const id of left) missingList.append(h("li", {}, h("a", { href: anchorFor(id) }, titles[id] ?? id)));
    } else status.textContent = "Every check and activity has been attempted. You can mark this lesson complete.";
  };
  refresh();
  document.addEventListener("learn:attempted", (e) => {
    const d = (e as CustomEvent<Attempted>).detail;
    const wasNew = !doneSet.has(d.id);
    doneSet.add(d.id);
    if (wasNew) refresh();
    if (d.achievements?.length) toast(`Achievement unlocked: ${d.achievements.map((a) => a.title).join(", ")}`);
  });

  btn?.addEventListener("click", async () => {
    if (!enrolled || btn.disabled) return;
    btn.disabled = true;
    btn.textContent = "Saving…";
    const r = await postJson<any>("/api/learn/progress", { lesson, action: "complete" });
    if (!r.ok) {
      btn.textContent = "Mark lesson complete";
      btn.disabled = false;
      if (status) status.textContent = r.error ?? "Could not save. Please try again.";
      if (r.missing) {
        for (const id of [...(r.missing.checks ?? []), ...(r.missing.activities ?? [])]) doneSet.delete(id);
        refresh();
      }
      return;
    }
    completed = true;
    refresh();
    celebrate(root, r);
  });

  void emitAttempted; // re-exported for kinds
}

function celebrate(root: HTMLElement, r: any) {
  const panel = root.querySelector<HTMLElement>("[data-celebrate]");
  if (!panel) return;
  const q = <T extends HTMLElement>(s: string) => panel.querySelector<T>(s);
  const xpEl = q("[data-cel-xp]"), lvl = q("[data-cel-level]"), nextEl = q("[data-cel-next]"), barEl = q("[data-cel-bar]"), ach = q("[data-cel-ach]"), modEl = q("[data-cel-module]");
  if (xpEl) xpEl.textContent = r.xpGained > 0 ? `+${r.xpGained} XP` : "Progress saved";
  const levelUp = r.level?.id !== r.levelBefore?.id;
  if (lvl) lvl.textContent = levelUp ? `New level: ${r.level.title}` : r.level.title;
  if (nextEl) nextEl.textContent = r.level.next ? `${r.level.next.min - r.level.xp} XP to ${r.level.next.title}` : "Highest level reached";
  if (barEl) {
    const from = levelUp ? 0 : r.levelBefore.progress;
    barEl.style.width = `${Math.round(from * 100)}%`;
    const to = `${Math.round(r.level.progress * 100)}%`;
    if (reducedMotion()) barEl.style.width = to;
    else requestAnimationFrame(() => requestAnimationFrame(() => (barEl.style.width = to)));
  }
  if (ach) {
    ach.replaceChildren(...(r.achievements ?? []).map((a: any) => h("li", { class: `cel-a tier-${a.tier}` }, h("strong", {}, a.title), h("span", {}, ` ${a.description}${a.xp ? ` (+${a.xp} XP)` : ""}`))));
  }
  if (modEl && r.module) modEl.textContent = `${r.module.completed} of ${r.module.total} lessons complete in ${r.module.title}.`;
  panel.hidden = false;
  if (!reducedMotion()) panel.classList.add("is-in");
  panel.focus({ preventScroll: true });
  panel.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" });
  announce(`Lesson complete. ${xpEl?.textContent ?? ""}`);
  const h2 = root.querySelector("#finish-h");
  if (h2) h2.textContent = "Lesson completed";
  const nextLink = root.querySelector<HTMLAnchorElement>("[data-next-link]");
  if (nextLink) { nextLink.classList.remove("btn-outline"); nextLink.classList.add("btn"); }
}

function initFlashcards(root: HTMLElement) {
  root.querySelectorAll<HTMLButtonElement>("[data-fc]").forEach((b) => {
    b.addEventListener("click", () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(on));
      b.querySelector<HTMLElement>(".fc-front")!.hidden = on;
      b.querySelector<HTMLElement>(".fc-back")!.hidden = !on;
      b.querySelector<HTMLElement>(".fc-turn")!.textContent = on ? "Show prompt" : "Turn over";
    });
  });
}

let toastTimer = 0;
export function toast(msg: string) {
  let t = document.querySelector<HTMLElement>(".learn-toast");
  if (!t) {
    t = h("div", { class: "learn-toast", role: "status" });
    document.body.append(t);
  }
  t.textContent = msg;
  t.classList.add("is-on");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t!.classList.remove("is-on"), 5000);
}
