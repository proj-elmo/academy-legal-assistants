export {};
/**
 * Graded paper runner (module, exam, revalidation). One question per screen, navigator,
 * local flags, debounced autosave, server-authoritative countdown with auto-submit.
 * The browser never has answers: it only collects responses and posts them.
 */
interface Boot {
  id: string; kind: string; deadline: number | null; now: number; resultUrl: string;
  answers: Record<string, string[]>; questions: { id: string; format: string }[];
}

const root = document.querySelector<HTMLElement>("[data-paper]");
const dataEl = document.getElementById("paper-data");
if (root && dataEl) init(JSON.parse(dataEl.textContent || "{}") as Boot, root);

function init(boot: Boot, root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(s: string, el: ParentNode = root) => el.querySelector<T>(s) as T;
  const $$ = <T extends Element = HTMLElement>(s: string, el: ParentNode = root) => Array.from(el.querySelectorAll<T>(s));
  const cards = $$<HTMLElement>("[data-q]");
  const navBtns = $$<HTMLButtonElement>("[data-goto]");
  const saveEl = $("[data-save]");
  const alertEl = $("[data-alert]");
  const answers: Record<string, string[]> = { ...boot.answers };
  const touchedOrder = new Set<string>(Object.keys(boot.answers).filter((k) => boot.questions.find((q) => q.id === k)?.format === "order"));
  const flagKey = `ala-flags-${boot.id}`;
  const posKey = `ala-pos-${boot.id}`;
  let flags = new Set<string>();
  try { flags = new Set(JSON.parse(localStorage.getItem(flagKey) || "[]")); } catch { /* ignore */ }
  let cur = 0;
  try { cur = Math.min(cards.length - 1, Math.max(0, Number(sessionStorage.getItem(posKey) || 0))); } catch { /* ignore */ }
  let dirty: Record<string, string[]> = {};
  let saveTimer: number | undefined;
  let submitting = false;
  const offset = boot.now - Date.now(); // server clock minus client clock

  // ---------------------------------------------------------------- restore answers into the DOM
  cards.forEach((card) => {
    const qid = card.dataset.qid!;
    const fmt = card.dataset.format!;
    const a = answers[qid] ?? [];
    if (fmt === "mcq" || fmt === "tf" || fmt === "msq") {
      $$<HTMLInputElement>("input", card).forEach((inp) => (inp.checked = a.includes(inp.value)));
    } else if (fmt === "order" && a.length) {
      const ol = $("[data-order]", card);
      for (const id of a) { const li = ol.querySelector(`li[data-id="${CSS.escape(id)}"]`); if (li) ol.appendChild(li); }
    } else if (fmt === "match") {
      const map = new Map(a.map((p) => p.split(":") as [string, string]));
      $$<HTMLSelectElement>("select", card).forEach((s) => (s.value = map.get(s.dataset.left!) ?? ""));
    } else if (fmt === "fill") {
      $<HTMLInputElement>("input", card).value = a[0] ?? "";
    }
    if (fmt === "order") renumber(card);
  });

  function renumber(card: HTMLElement) {
    const items = $$<HTMLLIElement>("li", card);
    items.forEach((li, i) => {
      (li.querySelector(".pq-pos") as HTMLElement).textContent = String(i + 1);
      (li.querySelector("[data-up]") as HTMLButtonElement).disabled = i === 0;
      (li.querySelector("[data-down]") as HTMLButtonElement).disabled = i === items.length - 1;
    });
  }

  function read(card: HTMLElement): string[] | null {
    const fmt = card.dataset.format!;
    if (fmt === "mcq" || fmt === "tf" || fmt === "msq") return $$<HTMLInputElement>("input:checked", card).map((i) => i.value);
    if (fmt === "order") return touchedOrder.has(card.dataset.qid!) ? $$<HTMLLIElement>("li", card).map((li) => li.dataset.id!) : [];
    if (fmt === "match") return $$<HTMLSelectElement>("select", card).filter((s) => s.value).map((s) => `${s.dataset.left}:${s.value}`);
    if (fmt === "fill") return [($<HTMLInputElement>("input", card).value || "").trim()].filter(Boolean);
    return null;
  }

  const isAnswered = (qid: string) => (answers[qid] ?? []).length > 0;

  function capture(card: HTMLElement) {
    const v = read(card);
    if (!v) return;
    answers[card.dataset.qid!] = v;
    dirty[card.dataset.qid!] = v;
    paintNav();
    scheduleSave();
  }

  // ---------------------------------------------------------------- navigation
  function paintNav() {
    navBtns.forEach((b, i) => {
      const qid = cards[i].dataset.qid!;
      const ans = isAnswered(qid), fl = flags.has(qid);
      b.classList.toggle("is-answered", ans);
      b.classList.toggle("is-flagged", fl);
      b.classList.toggle("is-current", i === cur);
      if (i === cur) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      b.setAttribute("aria-label", `Question ${i + 1}${ans ? ", answered" : ", not answered"}${fl ? ", flagged" : ""}`);
    });
    const n = boot.questions.filter((q) => isAnswered(q.id)).length;
    $("[data-count]").textContent = `${n} of ${cards.length} answered`;
    const flagBtn = $<HTMLButtonElement>("[data-flag]");
    const on = flags.has(cards[cur].dataset.qid!);
    flagBtn.setAttribute("aria-pressed", String(on));
    flagBtn.textContent = on ? "⚑ Flagged" : "⚑ Flag for review";
    $<HTMLButtonElement>("[data-prev]").disabled = cur === 0;
    const next = $<HTMLButtonElement>("[data-next]");
    next.textContent = cur === cards.length - 1 ? "Review and submit" : "Next →";
  }

  function go(i: number, focus = true) {
    if (i < 0 || i >= cards.length) return;
    cur = i;
    cards.forEach((c, k) => (c.hidden = k !== cur));
    try { sessionStorage.setItem(posKey, String(cur)); } catch { /* ignore */ }
    paintNav();
    if (focus) (cards[cur].querySelector(".pq-num") as HTMLElement)?.focus();
    root.classList.remove("nav-open");
    $("[data-navtoggle]").setAttribute("aria-expanded", "false");
  }

  navBtns.forEach((b) => b.addEventListener("click", () => go(Number(b.dataset.goto))));
  $("[data-prev]").addEventListener("click", () => go(cur - 1));
  $("[data-next]").addEventListener("click", () => (cur === cards.length - 1 ? openReview() : go(cur + 1)));
  $("[data-flag]").addEventListener("click", toggleFlag);
  $("[data-navtoggle]").addEventListener("click", (e) => {
    const open = root.classList.toggle("nav-open");
    (e.currentTarget as HTMLElement).setAttribute("aria-expanded", String(open));
  });
  function toggleFlag() {
    const qid = cards[cur].dataset.qid!;
    if (flags.has(qid)) flags.delete(qid); else flags.add(qid);
    try { localStorage.setItem(flagKey, JSON.stringify([...flags])); } catch { /* ignore */ }
    paintNav();
  }
  document.addEventListener("keydown", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowRight") { e.preventDefault(); go(cur + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(cur - 1); }
    else if (e.key.toLowerCase() === "f" || e.code === "KeyF") { e.preventDefault(); toggleFlag(); }
  });

  // ---------------------------------------------------------------- inputs
  cards.forEach((card) => {
    card.addEventListener("change", () => capture(card));
    if (card.dataset.format === "fill") card.addEventListener("input", () => capture(card));
    if (card.dataset.format === "order") {
      const ol = $("[data-order]", card);
      card.addEventListener("click", (e) => {
        const t = (e.target as HTMLElement).closest("button");
        if (!t) return;
        if (t.hasAttribute("data-keep")) { touchedOrder.add(card.dataset.qid!); capture(card); announce("Order confirmed."); return; }
        const li = t.closest("li");
        if (!li) return;
        const up = t.hasAttribute("data-up");
        if (up && li.previousElementSibling) ol.insertBefore(li, li.previousElementSibling);
        else if (!up && li.nextElementSibling) ol.insertBefore(li.nextElementSibling, li);
        else return;
        touchedOrder.add(card.dataset.qid!);
        renumber(card);
        capture(card);
        const btn = li.querySelector<HTMLButtonElement>(up ? "[data-up]" : "[data-down]")!;
        (btn.disabled ? li.querySelector<HTMLButtonElement>(up ? "[data-down]" : "[data-up]")! : btn).focus();
        const items = $$("li", card);
        announce(`Moved to position ${items.indexOf(li) + 1} of ${items.length}.`);
      });
    }
  });

  function announce(msg: string) {
    alertEl.textContent = "";
    window.setTimeout(() => (alertEl.textContent = msg), 30);
  }

  // ---------------------------------------------------------------- autosave
  function scheduleSave() {
    saveEl.textContent = "Saving…";
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => save(), 1200);
  }
  async function save(keepalive = false): Promise<boolean> {
    window.clearTimeout(saveTimer);
    if (!Object.keys(dirty).length) { saveEl.textContent = "All answers saved"; return true; }
    const batch = dirty;
    dirty = {};
    try {
      const r = await fetch("/api/assessment/save", {
        method: "POST", headers: { "content-type": "application/json" }, keepalive,
        body: JSON.stringify({ id: boot.id, answers: batch }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { saveEl.textContent = "All answers saved"; saveEl.classList.remove("is-bad"); return true; }
      if (j.closed && j.url) { location.href = j.url; return false; }
      if (j.timeUp) { finish(true); return false; }
      throw new Error(j.error || "Save failed");
    } catch {
      dirty = { ...batch, ...dirty };
      saveEl.textContent = "Not saved. Retrying…";
      saveEl.classList.add("is-bad");
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => save(), 5000);
      return false;
    }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") save(true); });
  window.addEventListener("pagehide", () => save(true));
  window.addEventListener("beforeunload", (e) => { if (Object.keys(dirty).length && !submitting) e.preventDefault(); });

  // ---------------------------------------------------------------- timer
  const clock = root.querySelector<HTMLElement>("[data-clock]");
  if (boot.deadline && clock) {
    const warned = new Set<number>();
    const tick = () => {
      const left = boot.deadline! - (Date.now() + offset);
      const s = Math.max(0, Math.floor(left / 1000));
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
      clock.textContent = `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(sec).padStart(2, "0")}`;
      clock.parentElement!.classList.toggle("is-low", s <= 600);
      clock.parentElement!.classList.toggle("is-critical", s <= 60);
      clock.setAttribute("aria-label", `${h ? `${h} hours ` : ""}${m} minutes ${sec} seconds remaining`);
      for (const mins of [10, 5, 1]) {
        if (s <= mins * 60 && s > (mins * 60 - 30) && !warned.has(mins)) {
          warned.add(mins);
          announce(`${mins} minute${mins === 1 ? "" : "s"} remaining.`);
        } else if (s <= mins * 60) warned.add(mins);
      }
      if (s <= 0) { finish(true); return; }
      window.setTimeout(tick, 1000 - ((Date.now() + offset) % 1000) + 5);
    };
    tick();
  }

  // ---------------------------------------------------------------- review & submit
  const dialog = $<HTMLDialogElement>("[data-dialog]");
  $("[data-review]").addEventListener("click", openReview);
  function openReview() {
    const unanswered = cards.map((c, i) => ({ i, qid: c.dataset.qid! })).filter((x) => !isAnswered(x.qid));
    const flagged = cards.map((c, i) => ({ i, qid: c.dataset.qid! })).filter((x) => flags.has(x.qid));
    $("[data-dlg-summary]").textContent = `You have answered ${cards.length - unanswered.length} of ${cards.length} questions.`;
    const lists = $("[data-dlg-lists]");
    lists.innerHTML = "";
    const block = (title: string, items: { i: number }[]) => {
      if (!items.length) return;
      const p = document.createElement("p");
      p.className = "small";
      p.innerHTML = `<strong>${title} (${items.length}):</strong> `;
      items.forEach((x, k) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "linklike"; b.textContent = String(x.i + 1);
        b.setAttribute("aria-label", `Go to question ${x.i + 1}`);
        b.addEventListener("click", () => { dialog.close(); go(x.i); });
        p.append(b, k < items.length - 1 ? ", " : "");
      });
      lists.appendChild(p);
    };
    block("Unanswered", unanswered);
    block("Flagged for review", flagged);
    dialog.showModal();
  }
  dialog.addEventListener("close", () => { if (dialog.returnValue === "submit") finish(false); });

  async function finish(timedOut: boolean) {
    if (submitting) return;
    submitting = true;
    const ov = $("[data-overlay]");
    $("[data-overlay-text]").textContent = timedOut ? "Time is up. Submitting your saved answers…" : "Submitting for marking…";
    ov.hidden = false;
    if (timedOut) announce("Time is up. Your answers are being submitted.");
    // Send every answer once more so nothing is lost; the server ignores late answers.
    for (const c of cards) { const v = read(c); if (v && v.length) answers[c.dataset.qid!] = v; }
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const r = await fetch("/api/assessment/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: boot.id, answers }) });
        const j = await r.json();
        if (j.url) { try { localStorage.removeItem(flagKey); sessionStorage.removeItem(posKey); } catch { /* ignore */ } location.href = j.url; return; }
      } catch { /* retry */ }
      await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
    }
    $("[data-overlay-text]").textContent = "The server could not be reached. Your saved answers are kept. Reload the page to try again.";
    submitting = false;
  }

  go(cur, false);
}
