export {};
/**
 * "Your First Day at a Law Firm" — browser runtime.
 *
 * The page carries only presentational content. Every response is posted to /api/free/answer,
 * marked on the server and returned with its feedback, so no answer key ever reaches this file.
 * UI progress (current scene, name, rooms visited, unsent selections) is kept in localStorage so
 * a reload resumes where the visitor left off; the server copy is authoritative for scores.
 */
import { h, postJson, reducedMotion } from "../learn/util";
import { radarSvg } from "./radar";

// ------------------------------------------------------------ types

type Verdict = "correct" | "partial" | "incorrect";
type Ex = "orientation" | "inbox" | "document" | "call" | "quiz";
interface ItemFb { item: string; credit: number; verdict: Verdict; response: unknown; explain?: string; best?: string[]; bestLabel?: string; key?: string[] | Record<string, string> }
interface DocFb { credit: number; verdict: Verdict; selected: string[]; errors: { segment: string; label: string; explain: string; found: boolean }[]; falseFlags: string[] }
interface PNode { id: string; speaker: string; lines: string[]; choices: { id: string; text: string }[] }
interface StepFb { node: string; choice: string; choiceText: string; credit: number; verdict: Verdict; feedback: string; next: PNode | null }
interface ExState { done: boolean; score?: number; items: Record<string, ItemFb> }
interface Resume { orientation?: ExState; inbox?: ExState; quiz?: ExState; document?: { done: boolean; score?: number; result: DocFb } | null; call?: { done: boolean; score?: number; steps: StepFb[] } }
interface Summary {
  score: number; xp: number; maxXp: number;
  competencies: { id: string; label: string; short: string; score: number }[];
  badges: { id: string; title: string; earned: boolean }[];
  strength: { label: string; score: number } | null;
  focus: { label: string; tip: string; modules: { number: number; title: string; slug: string }[] } | null;
}
interface Lesson {
  scenes: { id: string; clock: string; title: string }[];
  rooms: { id: string; label: string }[];
  xp: Record<Ex, number>; completionXp: number; maxXp: number;
  orientation: { items: { id: string }[] };
  inbox: { items: { id: string }[]; actions: { id: string; label: string }[] };
  quiz: { items: { id: string; format: string; right?: { id: string; text: string }[]; items?: { id: string; text: string }[]; options?: { id: string; text: string }[] }[] };
  call: { caller: string; start: PNode | null };
}
interface Boot { lesson: Lesson; started: boolean; completed: boolean; resume: Resume; summary: Summary | null; signedIn: boolean; firstName: string; cx?: string | null }

const root = document.querySelector<HTMLElement>("[data-fd]");
const bootEl = document.getElementById("fd-boot");
if (root && bootEl) init(JSON.parse(bootEl.textContent || "{}") as Boot, root);

function init(boot: Boot, root: HTMLElement) {
  const L = boot.lesson;
  const $ = <T extends Element = HTMLElement>(s: string, el: ParentNode = root) => el.querySelector<T>(s) as T;
  const $$ = <T extends Element = HTMLElement>(s: string, el: ParentNode = root) => Array.from(el.querySelectorAll<T>(s));
  const RM = reducedMotion();
  const ORDER = ["intro", "orientation", "inbox", "document", "call", "quiz", "results"] as const;
  type Scene = (typeof ORDER)[number];
  const EXS: Ex[] = ["orientation", "inbox", "document", "call", "quiz"];
  const live = $("[data-live]");
  const say = (m: string) => { live.textContent = ""; window.setTimeout(() => (live.textContent = m), 40); };

  // ------------------------------------------------------------ local UI state
  const KEY = "ala-first-day-v1";
  interface Store { scene: Scene; name: string; visited: string[]; mail: string | null; quizIdx: number; flags: string[]; order: Record<string, string[]> }
  const fresh = (): Store => ({ scene: "intro", name: "", visited: [], mail: null, quizIdx: 0, flags: [], order: {} });
  let store: Store = fresh();
  try { store = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { /* private mode */ }
  if (!boot.started) store = { ...fresh(), name: store.name };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* ignore */ } };

  const R: Resume = boot.resume || {};
  let summary: Summary | null = boot.summary;
  const done = (e: Ex) => !!(R[e] && (R[e] as { done: boolean }).done);
  const firstName = () => (store.name || boot.firstName || "").trim();

  // ------------------------------------------------------------ XP
  let xpShown = 0;
  function xpNow(): number {
    if (summary) return summary.xp;
    let x = 0;
    for (const e of EXS) {
      const st = R[e] as { done?: boolean; score?: number } | null | undefined;
      if (!st) continue;
      if (st.done && typeof st.score === "number") { x += Math.round(st.score * L.xp[e]); continue; }
      if (e === "call") x += ((st as Resume["call"])!.steps || []).reduce((a, s) => a + s.credit, 0) * (L.xp.call / 3);
      else if (e !== "document") {
        const n = (L as any)[e].items.length as number;
        x += Object.values((st as ExState).items || {}).reduce((a, f) => a + f.credit, 0) * (L.xp[e] / n);
      }
    }
    return Math.round(x);
  }
  const xpEl = $("[data-xp]");
  function refreshXp(animate = true) {
    const target = xpNow();
    const gain = target - xpShown;
    if (gain > 0 && animate && !RM) {
      const f = h("span", { class: "fd-xp-float", "aria-hidden": "true", text: `+${gain}` });
      xpEl.parentElement!.append(f);
      f.addEventListener("animationend", () => f.remove());
      xpEl.parentElement!.animate([{ transform: "scale(1)" }, { transform: "scale(1.12)" }, { transform: "scale(1)" }], { duration: 420, easing: "cubic-bezier(.2,.7,.2,1)" });
    }
    countTo(xpEl, xpShown, target, animate ? 600 : 0);
    xpShown = target;
  }
  function countTo(el: HTMLElement, from: number, to: number, ms: number, fmt = (n: number) => String(Math.round(n))) {
    if (RM || ms <= 0 || from === to) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ------------------------------------------------------------ scenes and navigation
  const sceneEl = (id: Scene) => $(`[data-scene="${id}"]`);
  const bar = $("[data-bar]");
  const reachable = (id: Scene): boolean => {
    if (id === "intro") return true;
    if (!boot.started) return false;
    const i = ORDER.indexOf(id);
    if (id === "results") return !!summary;
    return EXS.slice(0, i - 1).every(done);
  };
  function furthest(): Scene {
    if (summary) return "results";
    for (const e of EXS) if (!done(e)) return e;
    return "quiz";
  }
  let current: Scene = "intro";
  const entered = new Set<Scene>();

  function go(id: Scene, focus = true) {
    if (!reachable(id)) id = furthest();
    const prev = current;
    current = id;
    store.scene = id;
    save();
    for (const s of ORDER) {
      const el = sceneEl(s);
      el.hidden = s !== id;
    }
    const el = sceneEl(id);
    if (!RM && prev !== id) el.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 460, easing: "cubic-bezier(.2,.7,.2,1)" });
    bar.hidden = id === "intro";
    document.body.classList.toggle("fd-in-lesson", id !== "intro");
    const sc = L.scenes.find((s) => s.id === id);
    if (sc) $("[data-clock]").textContent = sc.clock;
    $$<HTMLButtonElement>("[data-step]").forEach((b) => {
      const s = b.dataset.step as Scene;
      b.disabled = !reachable(s);
      b.classList.toggle("is-done", s !== "results" ? done(s as Ex) : !!summary);
      if (s === id) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
    });
    const idx = ORDER.indexOf(id);
    $("[data-progress]").style.width = `${Math.round((Math.max(0, idx - 1) + (summary ? 1 : 0)) / 6 * 100)}%`;
    if (prev !== id || focus) window.scrollTo({ top: root.getBoundingClientRect().top + window.scrollY - 8, behavior: RM ? "auto" : "smooth" });
    const heading = el.querySelector<HTMLElement>("h1, h2");
    if (focus && heading) heading.focus({ preventScroll: true });
    onEnter(id, !entered.has(id));
    entered.add(id);
  }
  $$<HTMLButtonElement>("[data-step]").forEach((b) => b.addEventListener("click", () => go(b.dataset.step as Scene)));

  function updateNext(ex: Ex) {
    const el = sceneEl(ex);
    const btn = $<HTMLButtonElement>("[data-next]", el);
    const ok = done(ex);
    btn.disabled = !ok;
    const hint = $("[data-next-hint]", el);
    if (hint) hint.hidden = ok;
    if (ok && !RM && !btn.dataset.pulsed) { btn.dataset.pulsed = "1"; btn.classList.add("is-ready"); }
  }
  for (const ex of EXS) {
    $<HTMLButtonElement>("[data-next]", sceneEl(ex)).addEventListener("click", async (ev) => {
      const b = ev.currentTarget as HTMLButtonElement;
      if (ex === "quiz") {
        b.disabled = true;
        const r = await postJson<{ summary: Summary }>("/api/free/complete", {});
        b.disabled = false;
        if (!r.ok) return say(r.error || "Something went wrong.");
        summary = r.summary;
        go("results");
        return;
      }
      go(ORDER[ORDER.indexOf(ex) + 1]);
    });
  }

  // ------------------------------------------------------------ intro
  const nameInput = $<HTMLInputElement>("[data-name-input]");
  const passName = $("[data-pass-name]");
  const passInitial = $("[data-pass-initial]");
  function paintName() {
    const n = firstName();
    passName.textContent = n || "New starter";
    passInitial.textContent = n ? n[0].toUpperCase() : "?";
    $$("[data-fd-name]").forEach((el) => (el.textContent = n || "Your Name"));
    $$("[data-fd-initials]").forEach((el) => (el.textContent = n ? n.slice(0, 1).toUpperCase() : "Y"));
  }
  nameInput.value = store.name;
  nameInput.addEventListener("input", () => {
    store.name = nameInput.value.replace(/[^\p{L}\p{M}' -]/gu, "").slice(0, 40);
    save();
    paintName();
    if (!RM) passName.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 200 });
  });
  paintName();
  const beginLabel = $("[data-begin-label]");
  if (boot.started) {
    beginLabel.textContent = summary ? "See your results" : "Continue your day";
    $$<HTMLButtonElement>("[data-restart]").forEach((b) => (b.hidden = false));
  }
  $<HTMLFormElement>("[data-begin-form]").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $<HTMLButtonElement>("[data-begin]");
    if (!boot.started) {
      btn.disabled = true;
      const r = await postJson("/api/free/start", boot.cx ? { cx: boot.cx } : {});
      btn.disabled = false;
      if (!r.ok) return say(r.error || "Something went wrong. Please try again.");
      boot.started = true;
    }
    go(furthest());
  });
  $$<HTMLButtonElement>("[data-restart]").forEach((b) => b.addEventListener("click", async () => {
    if (!window.confirm("Start the lesson again from the beginning? Your current answers in this browser will be replaced.")) return;
    const r = await postJson("/api/free/start", boot.cx ? { restart: true, cx: boot.cx } : { restart: true });
    if (!r.ok) return say(r.error || "Something went wrong.");
    store = { ...fresh(), name: store.name };
    save();
    window.location.reload();
  }));

  // ------------------------------------------------------------ shared feedback rendering
  const VERDICT: Record<Verdict, string> = { correct: "Correct", partial: "Partly correct", incorrect: "Incorrect" };
  const ICON: Record<Verdict, string> = { correct: "✓", partial: "◐", incorrect: "✕" };
  function fbBox(el: HTMLElement, v: Verdict, xp: number, body: (Node | string)[], animate: boolean) {
    el.hidden = false;
    el.classList.remove("is-correct", "is-partial", "is-incorrect");
    el.classList.add("fd-fb", `is-${v}`);
    el.replaceChildren(
      h("p", { class: "fd-fb-h" }, h("span", { class: "fd-fb-i", "aria-hidden": "true", text: ICON[v] }), VERDICT[v], xp > 0 ? h("span", { class: "fd-fb-xp", text: `+${xp} XP` }) : null),
      ...body,
    );
    if (animate && !RM) el.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: "cubic-bezier(.2,.7,.2,1)" });
  }
  async function answer<T>(exercise: Ex, item: string, response: unknown): Promise<(T & { ok: boolean; error?: string; exerciseDone?: boolean; exerciseScore?: number | null; feedback: T }) | null> {
    const r = await postJson<{ feedback: T; exerciseDone: boolean; exerciseScore: number | null }>("/api/free/answer", { exercise, item, response });
    if (!r.ok) { say(r.error || "Your answer could not be saved. Please try again."); return null; }
    return r as any;
  }
  const itemXp = (e: Ex, credit: number) => Math.round(credit * (L.xp[e] / ((L as any)[e].items.length as number)));
  function markExercise(e: Ex, isDone: boolean, score: number | null | undefined) {
    if (!isDone) return;
    const st = (R[e] ??= { done: true, items: {} } as any) as { done: boolean; score?: number };
    st.done = true;
    if (typeof score === "number") st.score = score;
    updateNext(e);
    $$<HTMLButtonElement>("[data-step]").forEach((b) => { const s = b.dataset.step as Scene; b.disabled = !reachable(s); b.classList.toggle("is-done", s !== "results" && done(s as Ex)); });
  }

  // ------------------------------------------------------------ 1. orientation
  const roomCards = $$("[data-room-card]");
  function openRoom(id: string, focusCard = false) {
    $("[data-room-empty]").hidden = true;
    roomCards.forEach((c) => (c.hidden = c.dataset.roomCard !== id));
    const card = roomCards.find((c) => c.dataset.roomCard === id);
    if (card && !RM) card.animate([{ opacity: 0, transform: "translateX(10px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: "cubic-bezier(.2,.7,.2,1)" });
    $$<HTMLButtonElement>(".fp-chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.room === id)));
    $$(".fp-room").forEach((g) => g.classList.toggle("is-on", g.dataset.roomShape === id));
    if (!store.visited.includes(id)) { store.visited.push(id); save(); }
    paintVisited();
    if (focusCard && card && window.matchMedia("(max-width: 900px)").matches) card.scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "nearest" });
  }
  function paintVisited() {
    $("[data-visited]").textContent = String(store.visited.length);
    $$(".fp-room").forEach((g) => g.classList.toggle("is-visited", store.visited.includes(g.dataset.roomShape!)));
    $$(".fp-chip").forEach((b) => b.classList.toggle("is-visited", store.visited.includes(b.dataset.room!)));
  }
  $$<HTMLButtonElement>("[data-room]").forEach((b) => b.addEventListener("click", () => openRoom(b.dataset.room!, true)));
  paintVisited();

  function applyOpt(e: "orientation" | "inbox", itemEl: HTMLElement, fb: ItemFb, animate: boolean) {
    const btns = $$<HTMLButtonElement>("[data-choice]", itemEl);
    btns.forEach((b) => {
      b.setAttribute("aria-disabled", "true");
      b.classList.add("is-locked");
      const chosen = b.dataset.choice === String(fb.response);
      if (chosen) { b.classList.add("is-chosen", `is-${fb.verdict}`); b.setAttribute("aria-pressed", "true"); }
      if (fb.best?.includes(b.dataset.choice!)) b.classList.add("is-best");
    });
    const body: (Node | string)[] = [h("p", { text: fb.explain ?? "" })];
    if (fb.verdict !== "correct" && fb.bestLabel) body.push(h("p", { class: "small" }, h("strong", { text: "Best answer: " }), fb.bestLabel));
    fbBox($("[data-fb]", itemEl), fb.verdict, itemXp(e, fb.credit), body, animate);
  }
  $$("[data-ex='orientation'] [data-item]").forEach((itemEl) => {
    const id = itemEl.dataset.item!;
    $$<HTMLButtonElement>("[data-choice]", itemEl).forEach((b) => b.addEventListener("click", async () => {
      if (b.getAttribute("aria-disabled") === "true" || R.orientation?.items?.[id]) return;
      $$<HTMLButtonElement>("[data-choice]", itemEl).forEach((x) => x.setAttribute("aria-disabled", "true"));
      const r = await answer<ItemFb>("orientation", id, b.dataset.choice);
      if (!r) { $$<HTMLButtonElement>("[data-choice]", itemEl).forEach((x) => x.removeAttribute("aria-disabled")); return; }
      (R.orientation ??= { done: false, items: {} }).items[id] = r.feedback;
      applyOpt("orientation", itemEl, r.feedback, true);
      say(`${VERDICT[r.feedback.verdict]}. ${r.feedback.explain ?? ""}`);
      markExercise("orientation", !!r.exerciseDone, r.exerciseScore);
      refreshXp();
    }));
  });

  // ------------------------------------------------------------ 2. inbox
  const mailGrid = $(".fd-mail-grid");
  const mailIds = L.inbox.items.map((m) => m.id);
  const actionLabel = (id: string) => L.inbox.actions.find((a) => a.id === id)?.label ?? id;
  function openMail(id: string, focus = true) {
    store.mail = id; save();
    $("[data-mail-empty]").hidden = true;
    $$("[data-reader] [data-item]").forEach((a) => (a.hidden = a.dataset.item !== id));
    $$<HTMLButtonElement>("[data-open]").forEach((b) => {
      const on = b.dataset.open === id;
      b.classList.toggle("is-selected", on);
      if (on) { b.setAttribute("aria-current", "true"); b.classList.remove("is-unread"); } else b.removeAttribute("aria-current");
    });
    mailGrid.classList.add("is-reading");
    const art = $(`#mail-${id}`);
    if (!RM) art.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
    if (focus) $<HTMLElement>("h3", art).focus({ preventScroll: !window.matchMedia("(max-width: 760px)").matches });
  }
  $$<HTMLButtonElement>("[data-open]").forEach((b) => b.addEventListener("click", () => openMail(b.dataset.open!)));
  $$<HTMLButtonElement>("[data-back]").forEach((b) => b.addEventListener("click", () => {
    mailGrid.classList.remove("is-reading");
    $<HTMLButtonElement>(`[data-open="${store.mail}"]`)?.focus();
  }));
  function paintTriaged() {
    const n = Object.keys(R.inbox?.items ?? {}).length;
    $("[data-triaged]").textContent = String(n);
  }
  function applyMail(id: string, fb: ItemFb, animate: boolean) {
    const art = $(`#mail-${id}`);
    applyOpt("inbox", art, fb, animate);
    const status = $(`[data-open="${id}"] [data-status]`);
    status.className = `fd-mail-status is-${fb.verdict}`;
    status.textContent = `${ICON[fb.verdict]} ${actionLabel(String(fb.response))}`;
    $(`[data-open="${id}"]`).classList.remove("is-unread");
    const remaining = mailIds.filter((m) => !R.inbox?.items?.[m]);
    const nb = $<HTMLButtonElement>("[data-next-mail]", art);
    nb.hidden = remaining.length === 0;
    paintTriaged();
  }
  $$("[data-reader] [data-item]").forEach((art) => {
    const id = art.dataset.item!;
    $$<HTMLButtonElement>("[data-choice]", art).forEach((b) => b.addEventListener("click", async () => {
      if (b.getAttribute("aria-disabled") === "true" || R.inbox?.items?.[id]) return;
      $$<HTMLButtonElement>("[data-choice]", art).forEach((x) => x.setAttribute("aria-disabled", "true"));
      const r = await answer<ItemFb>("inbox", id, b.dataset.choice);
      if (!r) { $$<HTMLButtonElement>("[data-choice]", art).forEach((x) => x.removeAttribute("aria-disabled")); return; }
      (R.inbox ??= { done: false, items: {} }).items[id] = r.feedback;
      applyMail(id, r.feedback, true);
      say(`${VERDICT[r.feedback.verdict]}. ${r.feedback.explain ?? ""}`);
      markExercise("inbox", !!r.exerciseDone, r.exerciseScore);
      refreshXp();
    }));
    $<HTMLButtonElement>("[data-next-mail]", art).addEventListener("click", () => {
      const start = mailIds.indexOf(id);
      const next = [...mailIds.slice(start + 1), ...mailIds.slice(0, start)].find((m) => !R.inbox?.items?.[m]);
      if (next) openMail(next);
    });
  });

  // ------------------------------------------------------------ 3. document review
  const segs = $$<HTMLButtonElement>("[data-seg]");
  const docSubmit = $<HTMLButtonElement>("[data-doc-submit]");
  function paintFlags() {
    const set = new Set(store.flags);
    segs.forEach((s) => s.setAttribute("aria-pressed", String(set.has(s.dataset.seg!))));
    $("[data-flag-count]").textContent = String(set.size);
    docSubmit.disabled = set.size === 0 || !!R.document;
    $("[data-doc-hint]").hidden = set.size > 0 || !!R.document;
  }
  segs.forEach((s) => s.addEventListener("click", () => {
    if (R.document) return;
    const id = s.dataset.seg!;
    store.flags = store.flags.includes(id) ? store.flags.filter((x) => x !== id) : [...store.flags, id];
    save();
    paintFlags();
    if (!RM && store.flags.includes(id)) s.animate([{ transform: "scale(.98)" }, { transform: "scale(1)" }], { duration: 180 });
  }));
  function applyDoc(fb: DocFb, animate: boolean) {
    const sel = new Set(fb.selected);
    segs.forEach((s) => { s.setAttribute("aria-disabled", "true"); s.classList.add("is-locked"); s.setAttribute("aria-pressed", String(sel.has(s.dataset.seg!))); });
    fb.errors.forEach((e, i) => {
      const s = segs.find((x) => x.dataset.seg === e.segment);
      if (!s) return;
      s.classList.add(e.found ? "is-found" : "is-missed");
      s.dataset.n = String(i + 1);
      s.style.setProperty("--d", `${i * 120}ms`);
      s.setAttribute("aria-describedby", `docnote-${i + 1}`);
    });
    fb.falseFlags.forEach((id) => segs.find((x) => x.dataset.seg === id)?.classList.add("is-false"));
    const found = fb.errors.filter((e) => e.found).length;
    const box = $("[data-doc-fb]");
    fbBox(box, fb.verdict, Math.round(fb.credit * L.xp.document), [
      h("p", { text: `You found ${found} of ${fb.errors.length} errors${fb.falseFlags.length ? ` and selected ${fb.falseFlags.length} ${fb.falseFlags.length === 1 ? "passage" : "passages"} that ${fb.falseFlags.length === 1 ? "was" : "were"} correct` : ""}.` }),
      h("ol", { class: "fd-doc-notes" }, ...fb.errors.map((e, i) => h("li", { id: `docnote-${i + 1}`, class: e.found ? "is-found" : "is-missed" },
        h("span", { class: "n", text: String(i + 1) }),
        h("div", {}, h("strong", { text: `${e.label} ` }), h("span", { class: "tag " + (e.found ? "tag-ok" : "tag-bad"), text: e.found ? "Found" : "Missed" }), h("p", { text: e.explain })),
      ))),
      fb.falseFlags.length ? h("p", { class: "small muted", text: "Passages struck through were correct as written. Over-flagging costs a little time; missing an error costs more." }) : null,
    ].filter(Boolean) as Node[], animate);
    docSubmit.disabled = true;
    $("[data-doc-hint]").hidden = true;
  }
  docSubmit.addEventListener("click", async () => {
    if (!store.flags.length || R.document) return;
    docSubmit.disabled = true;
    const r = await answer<DocFb>("document", "doc", store.flags);
    if (!r) { docSubmit.disabled = false; return; }
    R.document = { done: true, score: r.feedback.credit, result: r.feedback };
    applyDoc(r.feedback, true);
    say(`${r.feedback.errors.filter((e) => e.found).length} of ${r.feedback.errors.length} errors found.`);
    markExercise("document", true, r.exerciseScore);
    refreshXp();
    $("[data-doc-fb]").scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "start" });
  });
  paintFlags();

  // ------------------------------------------------------------ 4. phone call
  const transcript = $("[data-transcript]");
  const replies = $("[data-replies]");
  let timer = 0, callStart = 0;
  const callTimer = $("[data-call-timer]");
  const fmtT = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  function startTimer(offset = 0) {
    if (timer) return;
    callStart = Date.now() - offset * 1000;
    timer = window.setInterval(() => (callTimer.textContent = fmtT(Math.floor((Date.now() - callStart) / 1000))), 1000);
  }
  function endCall() {
    window.clearInterval(timer); timer = 0;
    $("[data-call-state]").textContent = "Call ended";
    $("[data-call-live]").classList.add("is-ended");
    $("[data-call-live]").lastChild!.textContent = "Ended";
    replies.replaceChildren();
  }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, RM ? 0 : ms));
  async function bubble(who: "caller" | "you" | "narrator", text: string, animate: boolean) {
    if (animate && who === "caller" && !RM) {
      const typing = h("li", { class: "fd-bub is-caller is-typing", "aria-hidden": "true" }, h("span", {}, h("i"), h("i"), h("i")));
      transcript.append(typing);
      scrollCall();
      await wait(Math.min(1400, 450 + text.length * 9));
      typing.remove();
    }
    const li = h("li", { class: `fd-bub is-${who}` }, who === "narrator" ? null : h("span", { class: "who", text: who === "you" ? "You" : L.call.caller }), h("p", { text }));
    transcript.append(li);
    if (animate && !RM) li.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: "cubic-bezier(.2,.7,.2,1)" });
    scrollCall();
  }
  const scrollCall = () => { transcript.scrollTop = transcript.scrollHeight; };
  function stepFeedback(fb: StepFb, animate: boolean) {
    const li = h("li", { class: `fd-bub is-fb is-${fb.verdict}` }, h("p", { class: "fd-fb-h" }, h("span", { class: "fd-fb-i", "aria-hidden": "true", text: ICON[fb.verdict] }), VERDICT[fb.verdict]), h("p", { text: fb.feedback }));
    transcript.append(li);
    if (animate && !RM) li.animate([{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }], { duration: 300 });
    scrollCall();
  }
  async function showNode(n: PNode, animate: boolean) {
    for (const line of n.lines) await bubble(n.speaker === "Narrator" ? "narrator" : "caller", line, animate);
    replies.replaceChildren(...n.choices.map((c) => h("button", {
      type: "button", class: "fd-reply", "data-reply": c.id, onclick: () => choose(n, c.id, c.text),
    }, c.text)));
    if (animate && !RM) $$(".fd-reply", replies).forEach((b, i) => b.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: i * 70, fill: "backwards" }));
    if (animate) say("Choose your reply.");
  }
  let choosing = false;
  async function choose(n: PNode, choiceId: string, text: string) {
    if (choosing) return;
    choosing = true;
    $$<HTMLButtonElement>(".fd-reply", replies).forEach((b) => { b.disabled = true; b.classList.toggle("is-picked", b.dataset.reply === choiceId); });
    const r = await answer<StepFb>("call", n.id, choiceId);
    choosing = false;
    if (!r) { $$<HTMLButtonElement>(".fd-reply", replies).forEach((b) => (b.disabled = false)); return; }
    replies.replaceChildren();
    await bubble("you", text.replace(/^"|"$/g, ""), true);
    const fb = r.feedback;
    (R.call ??= { done: false, steps: [] }).steps.push(fb);
    stepFeedback(fb, true);
    say(`${VERDICT[fb.verdict]}. ${fb.feedback}`);
    refreshXp();
    if (fb.next) { await wait(500); await showNode(fb.next, true); }
    else { endCall(); markExercise("call", true, r.exerciseScore); refreshXp(); }
  }
  function rebuildCall(animate: boolean) {
    transcript.replaceChildren();
    const steps = R.call?.steps ?? [];
    if (!L.call.start) return;
    let node: PNode | null = L.call.start;
    for (const s of steps) {
      if (!node) break;
      for (const line of node.lines) void bubble(node.speaker === "Narrator" ? "narrator" : "caller", line, false);
      void bubble("you", s.choiceText.replace(/^"|"$/g, ""), false);
      stepFeedback(s, false);
      node = s.next;
    }
    if (R.call?.done) { endCall(); callTimer.textContent = "—"; }
    else if (node) { startTimer(); void showNode(node, animate && steps.length === 0); }
  }

  // ------------------------------------------------------------ 5. quiz
  const qCards = $$("[data-ex='quiz'] [data-item]");
  const qIds = qCards.map((c) => c.dataset.item!);
  function showQuestion(i: number, focus: boolean) {
    store.quizIdx = Math.max(0, Math.min(qIds.length - 1, i));
    save();
    qCards.forEach((c, k) => (c.hidden = k !== store.quizIdx));
    const card = qCards[store.quizIdx];
    if (!RM) card.animate([{ opacity: 0, transform: "translateX(16px)" }, { opacity: 1, transform: "none" }], { duration: 340, easing: "cubic-bezier(.2,.7,.2,1)" });
    $$("[data-dot]").forEach((d, k) => d.classList.toggle("is-current", k === store.quizIdx));
    if (focus) $<HTMLElement>("h3", card).focus();
  }
  function paintOrder(card: HTMLElement) {
    const ol = $("[data-order]", card);
    if (!ol) return;
    const id = card.dataset.item!;
    const order = store.order[id];
    if (order) order.forEach((oid) => { const li = $(`[data-oid="${oid}"]`, ol); if (li) ol.append(li); });
    $$("li", ol).forEach((li, k, arr) => {
      $(".fd-order-n", li).textContent = String(k + 1);
      const [up, down] = $$<HTMLButtonElement>("[data-move]", li);
      up.disabled = k === 0 || !!R.quiz?.items?.[id];
      down.disabled = k === arr.length - 1 || !!R.quiz?.items?.[id];
    });
  }
  function quizResponse(card: HTMLElement): unknown {
    const f = card.dataset.format;
    if (f === "single" || f === "truefalse") { const c = $<HTMLInputElement>("input:checked", card); return c ? [c.value] : null; }
    if (f === "multi") { const v = $$<HTMLInputElement>("input:checked", card).map((c) => c.value); return v.length ? v : null; }
    if (f === "match") {
      const out: Record<string, string> = {};
      for (const s of $$<HTMLSelectElement>("[data-match]", card)) { if (!s.value) return null; out[s.dataset.match!] = s.value; }
      return out;
    }
    if (f === "order") return $$("[data-oid]", card).map((li) => li.dataset.oid!);
    return null;
  }
  function applyQuiz(card: HTMLElement, fb: ItemFb, animate: boolean) {
    const f = card.dataset.format;
    const key = fb.key;
    if (f === "single" || f === "truefalse" || f === "multi") {
      const resp = new Set((fb.response as string[]) ?? []);
      const k = new Set(key as string[]);
      $$<HTMLLabelElement>(".fd-choice", card).forEach((lab) => {
        const inp = $<HTMLInputElement>("input", lab);
        inp.checked = resp.has(inp.value);
        inp.disabled = true;
        lab.classList.add("is-locked");
        if (k.has(inp.value)) lab.classList.add("is-key");
        if (resp.has(inp.value) && !k.has(inp.value)) lab.classList.add("is-wrong");
      });
    } else if (f === "match") {
      const resp = (fb.response ?? {}) as Record<string, string>;
      const k = key as Record<string, string>;
      const q = L.quiz.items.find((x) => x.id === card.dataset.item);
      $$<HTMLSelectElement>("[data-match]", card).forEach((s) => {
        const lid = s.dataset.match!;
        s.value = resp[lid] ?? "";
        s.disabled = true;
        const row = s.closest<HTMLElement>(".fd-match-row")!;
        const ok = resp[lid] === k[lid];
        row.classList.add(ok ? "is-key" : "is-wrong");
        row.querySelector(".fd-match-fix")?.remove();
        if (!ok) row.append(h("p", { class: "fd-match-fix small" }, h("strong", { text: "Answer: " }), q?.right?.find((r) => r.id === k[lid])?.text ?? ""));
      });
    } else if (f === "order") {
      const resp = (fb.response as string[]) ?? [];
      store.order[card.dataset.item!] = resp;
      paintOrder(card);
      const k = key as string[];
      $$("[data-oid]", card).forEach((li, idx) => li.classList.add(k[idx] === li.dataset.oid ? "is-key" : "is-wrong"));
      const q = L.quiz.items.find((x) => x.id === card.dataset.item);
      if (fb.verdict !== "correct") {
        card.querySelector(".fd-order-fix")?.remove();
        $("[data-order]", card).after(h("div", { class: "fd-order-fix small" }, h("strong", { text: "Correct order: " }), k.map((id) => q?.items?.find((x) => x.id === id)?.text ?? id).join(" → ")));
      }
    }
    $<HTMLButtonElement>("[data-check]", card).hidden = true;
    const idx = qIds.indexOf(card.dataset.item!);
    const next = $<HTMLButtonElement>("[data-qnext]", card);
    next.hidden = false;
    $(`[data-dot="${card.dataset.item}"]`).className = `is-${fb.verdict}${idx === store.quizIdx ? " is-current" : ""}`;
    fbBox($("[data-fb]", card), fb.verdict, itemXp("quiz", fb.credit), [h("p", { text: fb.explain ?? "" })], animate);
  }
  qCards.forEach((card, i) => {
    const id = card.dataset.item!;
    paintOrder(card);
    $$<HTMLButtonElement>("[data-move]", card).forEach((b) => b.addEventListener("click", () => {
      const li = b.closest<HTMLElement>("li")!;
      const ol = li.parentElement!;
      const dir = Number(b.dataset.move);
      const sib = dir < 0 ? li.previousElementSibling : li.nextElementSibling;
      if (!sib) return;
      if (dir < 0) ol.insertBefore(li, sib); else ol.insertBefore(sib, li);
      store.order[id] = $$("[data-oid]", ol).map((x) => x.dataset.oid!);
      save();
      paintOrder(card);
      const again = $<HTMLButtonElement>(`[data-move="${dir}"]`, li);
      (again.disabled ? $<HTMLButtonElement>(`[data-move="${-dir}"]`, li) : again).focus();
      if (!RM) li.animate([{ background: "var(--gold-100)" }, { background: "transparent" }], { duration: 500 });
      say(`${$(".fd-order-t", li).textContent} moved to position ${$$("[data-oid]", ol).indexOf(li) + 1}.`);
    }));
    $<HTMLButtonElement>("[data-check]", card).addEventListener("click", async (ev) => {
      const btn = ev.currentTarget as HTMLButtonElement;
      const resp = quizResponse(card);
      if (!resp) return say(card.dataset.format === "match" ? "Choose a meaning for every term first." : "Choose an answer first.");
      btn.disabled = true;
      const r = await answer<ItemFb>("quiz", id, resp);
      btn.disabled = false;
      if (!r) return;
      (R.quiz ??= { done: false, items: {} }).items[id] = r.feedback;
      applyQuiz(card, r.feedback, true);
      say(`${VERDICT[r.feedback.verdict]}. ${r.feedback.explain ?? ""}`);
      markExercise("quiz", !!r.exerciseDone, r.exerciseScore);
      refreshXp();
      $<HTMLButtonElement>("[data-qnext]", card).focus({ preventScroll: true });
    });
    $<HTMLButtonElement>("[data-qnext]", card).addEventListener("click", () => {
      const nextUn = qIds.findIndex((q) => !R.quiz?.items?.[q]);
      if (i < qIds.length - 1) showQuestion(i + 1, true);
      else if (nextUn >= 0) showQuestion(nextUn, true);
      else { const nb = $<HTMLButtonElement>("[data-next]", sceneEl("quiz")); nb.scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "center" }); nb.focus({ preventScroll: true }); }
    });
  });

  // ------------------------------------------------------------ results
  let resultsPainted = false;
  function paintResults() {
    if (!summary || resultsPainted) return;
    resultsPainted = true;
    const s = summary;
    const n = firstName();
    $("[data-results-greet]").textContent = n ? `Lesson complete, ${n}.` : "Lesson complete.";
    const ring = $<SVGCircleElement>("[data-ring]");
    const C = 2 * Math.PI * 52;
    ring.style.strokeDasharray = String(C);
    ring.style.strokeDashoffset = String(C);
    requestAnimationFrame(() => requestAnimationFrame(() => (ring.style.strokeDashoffset = String(C * (1 - s.score)))));
    countTo($("[data-score]"), 0, Math.round(s.score * 100), 1100);
    countTo($("[data-xp-total]"), 0, s.xp, 1300);
    $$("[data-xp-total-2]").forEach((el) => (el.textContent = String(s.xp)));
    const earned = s.badges.filter((b) => b.earned);
    countTo($("[data-badge-count]"), 0, earned.length, 800);
    $$("[data-badge]").forEach((el) => {
      const b = s.badges.find((x) => x.id === el.dataset.badge);
      const on = !!b?.earned;
      el.classList.toggle("is-earned", on);
      $("[data-badge-state]", el).textContent = on ? "Unlocked" : "Locked";
    });
    $("[data-radar]").innerHTML = radarSvg(s.competencies.map((c) => ({ short: c.short, label: c.label, score: c.score })));
    $("[data-bars]").replaceChildren(...s.competencies.map((c, i) => h("li", { style: `--i:${i}` },
      h("span", { class: "l", text: c.label }),
      h("span", { class: "b", "aria-hidden": "true" }, h("span", { style: `--w:${Math.round(c.score * 100)}%` })),
      h("span", { class: "v", text: `${Math.round(c.score * 100)}%` }),
    )));
    if (s.strength) { $("[data-strength]").hidden = false; $("[data-strength-t]").textContent = `${s.strength.label} · ${Math.round(s.strength.score * 100)}%`; }
    if (s.focus) {
      $("[data-focus]").hidden = false;
      $("[data-focus-t]").textContent = s.focus.label;
      $("[data-focus-tip]").textContent = s.focus.tip;
      $("[data-focus-mods]").replaceChildren("Covered in ", ...s.focus.modules.flatMap((m, i) => [i ? " and " : "", h("a", { href: `/curriculum#${m.slug}`, text: `Module ${m.number}: ${m.title}` })]), ".");
    }
    $("[data-full-anon]").hidden = boot.signedIn;
    $("[data-full-user]").hidden = !boot.signedIn;
    root.classList.add("fd-results-in");
    say(`Lesson complete. You scored ${Math.round(s.score * 100)} per cent, earned ${s.xp} XP and unlocked ${earned.length} of ${s.badges.length} achievements.`);
    refreshXp();
  }

  // ------------------------------------------------------------ scene entry hooks
  function onEnter(id: Scene, first: boolean) {
    if (id === "orientation" && first && !store.visited.length && window.matchMedia("(min-width: 901px)").matches) {
      /* leave the panel empty on first visit so the pulsing pin invites a click */
    }
    if (id === "inbox") {
      const target = store.mail ?? mailIds.find((m) => !R.inbox?.items?.[m]) ?? mailIds[0];
      if (window.matchMedia("(min-width: 761px)").matches || store.mail) openMail(target, false);
    }
    if (id === "call" && first) rebuildCall(true);
    if (id === "quiz") {
      const firstUn = qIds.findIndex((q) => !R.quiz?.items?.[q]);
      showQuestion(first ? (R.quiz?.items?.[qIds[store.quizIdx]] && firstUn >= 0 ? firstUn : store.quizIdx) : store.quizIdx, false);
    }
    if (id === "results") paintResults();
  }

  // ------------------------------------------------------------ restore from server state
  for (const [id, fb] of Object.entries(R.orientation?.items ?? {})) { const el = $(`[data-ex='orientation'] [data-item="${id}"]`); if (el) applyOpt("orientation", el, fb, false); }
  for (const [id, fb] of Object.entries(R.inbox?.items ?? {})) applyMail(id, fb, false);
  paintTriaged();
  if (R.document?.result) applyDoc(R.document.result, false);
  for (const [id, fb] of Object.entries(R.quiz?.items ?? {})) { const c = qCards.find((x) => x.dataset.item === id); if (c) applyQuiz(c, fb, false); }
  EXS.forEach(updateNext);
  refreshXp(false);

  // Resume: completed → results; started → last scene; otherwise the cover.
  if (summary && (store.scene === "intro" || !reachableScene(store.scene))) go("results", false);
  else if (boot.started && store.scene !== "intro") go(reachableScene(store.scene) ? store.scene : furthest(), false);
  else go("intro", false);
  function reachableScene(s: Scene) { return ORDER.includes(s) && reachable(s); }
}
