export {};
/**
 * Virtual law firm workspace: section navigation, reading pane, assignment panel with
 * interactive responses for every task kind, autosave and submit. Responses use the
 * id-based format expected by saveSimAnswers/submitSim. No answer data reaches the browser.
 */
interface Boot { attemptId: string; simId: string; fresh: boolean; startedAt: number; now: number; minutes: number; answers: Record<string, any> }

const desk = document.querySelector<HTMLElement>("[data-desk]");
const raw = document.getElementById("sim-data");
if (desk && raw) init(JSON.parse(raw.textContent || "{}") as Boot, desk);

function init(boot: Boot, desk: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(s: string, el: ParentNode = desk) => el.querySelector<T>(s) as T;
  const $$ = <T extends Element = HTMLElement>(s: string, el: ParentNode = desk) => Array.from(el.querySelectorAll<T>(s));
  const ws = $("[data-ws]");
  const reader = $("[data-reader]");
  const alertEl = $("[data-alert]");
  const saveEl = $("[data-save]");
  const announce = (m: string) => { alertEl.textContent = ""; setTimeout(() => (alertEl.textContent = m), 30); };
  const readKey = `ala-sim-read-${boot.attemptId}`;
  let read = new Set<string>();
  try { read = new Set(JSON.parse(localStorage.getItem(readKey) || "[]")); } catch { /* ignore */ }

  // ------------------------------------------------------------ workspace navigation
  let section = ws.dataset.first || "inbox";
  function showSection(key: string, focus = false) {
    section = key;
    $$<HTMLButtonElement>("[data-section]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.section === key)));
    $$<HTMLElement>("[data-pane]").forEach((p) => (p.hidden = p.dataset.pane !== key));
    const pane = $(`[data-pane="${key}"]`);
    const full = pane?.classList.contains("is-full");
    ws.classList.toggle("is-fullpane", !!full);
    ws.classList.remove("is-reading");
    if (!full) {
      const sel = pane?.querySelector<HTMLElement>("[data-open].is-selected");
      const firstItem = pane?.querySelector<HTMLElement>("[data-open]");
      if (sel) openItem(sel.dataset.open!, false);
      else if (firstItem && window.matchMedia("(min-width: 761px)").matches) openItem(firstItem.dataset.open!, false);
      else showEmpty();
    }
    if (focus) (pane?.querySelector("h2") as HTMLElement | null)?.setAttribute("tabindex", "-1"), (pane?.querySelector("h2") as HTMLElement | null)?.focus();
  }
  function showEmpty() {
    $$<HTMLElement>(".ws-art", reader).forEach((a) => (a.hidden = true));
    $("[data-empty]", reader).hidden = false;
  }
  function openItem(id: string, focus = true) {
    const art = document.getElementById(id);
    if (!art) return;
    const home = art.dataset.home!;
    if (home !== section) {
      // Attachments and references jump to the item's own section.
      section = home;
      $$<HTMLButtonElement>("[data-section]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.section === home)));
      $$<HTMLElement>("[data-pane]").forEach((p) => (p.hidden = p.dataset.pane !== home));
      ws.classList.remove("is-fullpane");
    }
    $$<HTMLElement>(".ws-art", reader).forEach((a) => (a.hidden = a !== art));
    $("[data-empty]", reader).hidden = true;
    $$<HTMLElement>(`[data-pane="${home}"] [data-open]`).forEach((b) => {
      const on = b.dataset.open === id;
      b.classList.toggle("is-selected", on);
      if (on) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
    if (id.startsWith("em-")) { read.add(id); markRead(); }
    ws.classList.add("is-reading");
    desk.classList.remove("show-tasks");
    $("[data-swap]").setAttribute("aria-pressed", "false");
    reader.scrollTop = 0;
    if (focus) art.focus({ preventScroll: true });
  }
  function markRead() {
    $$<HTMLElement>(".ws-mail").forEach((b) => b.classList.toggle("is-unread", !read.has(b.dataset.open!)));
    const n = $$(".ws-mail.is-unread").length;
    const badge = desk.querySelector<HTMLElement>("[data-unread]");
    if (badge) { badge.textContent = String(n); badge.hidden = n === 0; badge.setAttribute("aria-label", `${n} unread`); }
    try { localStorage.setItem(readKey, JSON.stringify([...read])); } catch { /* ignore */ }
  }
  $$<HTMLButtonElement>("[data-section]").forEach((b) => b.addEventListener("click", () => showSection(b.dataset.section!, false)));
  // Arrow keys move between rail buttons.
  $(".ws-rail").addEventListener("keydown", (e) => {
    const btns = $$<HTMLButtonElement>("[data-section]");
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const k = (e as KeyboardEvent).key;
    const next = k === "ArrowDown" || k === "ArrowRight" ? i + 1 : k === "ArrowUp" || k === "ArrowLeft" ? i - 1 : -99;
    if (next === -99) return;
    e.preventDefault();
    btns[(next + btns.length) % btns.length].focus();
  });
  desk.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-open]");
    if (t) { e.preventDefault(); openItem(t.dataset.open!); }
  });
  $("[data-back]").addEventListener("click", () => {
    ws.classList.remove("is-reading");
    const sel = $(`[data-pane="${section}"] [data-open].is-selected`);
    (sel as HTMLElement | null)?.focus();
  });
  markRead();
  linkRefs();
  showSection(section);

  // Turn workspace references in task text ("e3", "doc-1") into links that open the item.
  function linkRefs() {
    const roots = $$<HTMLElement>(".tp-instr, .tp-otext, .tp-opt > span, .tp-row legend, .tp-field label");
    const re = /\b(e\d{1,2}|doc-\d{1,2})\b/g;
    for (const r of roots) {
      const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      while (walker.nextNode()) nodes.push(walker.currentNode as Text);
      for (const tn of nodes) {
        const text = tn.nodeValue ?? "";
        if (!re.test(text)) continue;
        re.lastIndex = 0;
        const frag = document.createDocumentFragment();
        let last = 0;
        for (const m of text.matchAll(re)) {
          const target = m[1].startsWith("doc-") ? `doc-${m[1]}` : `em-${m[1]}`;
          if (!document.getElementById(target)) continue;
          frag.append(text.slice(last, m.index));
          const b = document.createElement("button");
          b.type = "button"; b.className = "tp-ref"; b.dataset.open = target; b.textContent = m[1];
          b.setAttribute("aria-label", `Open ${m[1]} in the workspace`);
          frag.append(b);
          last = (m.index ?? 0) + m[0].length;
        }
        frag.append(text.slice(last));
        tn.replaceWith(frag);
      }
    }
  }

  // ------------------------------------------------------------ assignment panel
  const tasks = $$<HTMLElement>("[data-task]");
  const steps = $$<HTMLButtonElement>("[data-step]");
  let cur = 0;
  const answers: Record<string, any> = { ...boot.answers };
  const touched = new Set<string>(Object.keys(boot.answers));

  function goTask(i: number, focus = true) {
    if (i < 0 || i >= tasks.length) return;
    cur = i;
    tasks.forEach((t, k) => (t.hidden = k !== i));
    steps.forEach((s, k) => (k === i ? s.setAttribute("aria-current", "step") : s.removeAttribute("aria-current")));
    $<HTMLButtonElement>("[data-tprev]").disabled = i === 0;
    $("[data-tnext]").textContent = i === tasks.length - 1 ? "Review and submit" : "Next task →";
    $(".tp-body").scrollTop = 0;
    if (focus) (tasks[i].querySelector(".tp-title") as HTMLElement).focus();
  }
  steps.forEach((s) => s.addEventListener("click", () => goTask(Number(s.dataset.step))));
  $("[data-tprev]").addEventListener("click", () => goTask(cur - 1));
  $("[data-tnext]").addEventListener("click", () => (cur === tasks.length - 1 ? openConfirm() : goTask(cur + 1)));

  function status(task: HTMLElement): "none" | "part" | "done" {
    const id = task.dataset.task!;
    const r = answers[id];
    if (!r || !touched.has(id)) return "none";
    const kind = task.dataset.kind!;
    const count = (o: Record<string, unknown> | undefined) => Object.values(o ?? {}).filter(Boolean).length;
    switch (kind) {
      case "prioritise": case "sequence": return r.order?.length ? "done" : "none";
      case "select": case "proofread": return r.selected?.length ? "done" : "none";
      case "choose": return r.choice ? "done" : "none";
      case "classify": { const n = $$("[data-item]", task).length, c = count(r.assign); return c === 0 ? "none" : c >= n ? "done" : "part"; }
      case "fields": { const n = $$("[data-field]", task).length, c = count(r.values); return c === 0 ? "none" : c >= n ? "done" : "part"; }
      case "schedule": { const n = $$("[data-slot-for]", task).length, c = count(r.slots); return c === 0 ? "none" : c >= n ? "done" : "part"; }
      case "reconcile": { const n = $$("[data-entry]", task).length, c = count(r.actions); return c === 0 ? "none" : c >= n ? "done" : "part"; }
      case "compose": { const n = $$("[data-part]", task).length, c = (r.picks ?? []).filter((p: number[]) => p?.length).length; return c === 0 ? "none" : c >= n ? "done" : "part"; }
      case "branching": return task.querySelector("[data-ended]") ? "done" : r.path?.length ? "part" : "none";
    }
    return "none";
  }
  function paint() {
    let n = 0;
    tasks.forEach((t, i) => {
      const st = status(t);
      if (st === "done") n++;
      steps[i].classList.toggle("is-done", st === "done");
      steps[i].classList.toggle("is-part", st === "part");
      steps[i].setAttribute("aria-label", `Task ${i + 1}: ${t.querySelector(".tp-title")?.textContent}${st === "done" ? " (answered)" : st === "part" ? " (partly answered)" : ""}`);
    });
    $("[data-tp-progress]").textContent = `${n} of ${tasks.length} tasks answered`;
  }

  // Read the DOM into the id-based response for a task.
  function collect(task: HTMLElement): any {
    const kind = task.dataset.kind!;
    switch (kind) {
      case "prioritise": case "sequence": return { order: $$<HTMLLIElement>("[data-order] li", task).map((li) => li.dataset.id) };
      case "select": return { selected: $$<HTMLInputElement>("input:checked", task).map((i) => i.value) };
      case "choose": return { choice: $<HTMLInputElement>("input:checked", task)?.value ?? null };
      case "classify": return { assign: Object.fromEntries($$<HTMLElement>("[data-item]", task).map((f) => [f.dataset.item, f.querySelector<HTMLInputElement>("input:checked")?.value ?? null]).filter((x) => x[1])) };
      case "proofread": return { selected: $$<HTMLElement>("[data-seg][aria-pressed='true']", task).map((b) => b.dataset.seg) };
      case "fields": return { values: Object.fromEntries($$<HTMLSelectElement>("[data-field]", task).filter((s) => s.value).map((s) => [s.dataset.field, s.value])) };
      case "schedule": return { slots: Object.fromEntries($$<HTMLSelectElement>("[data-slot-for]", task).filter((s) => s.value).map((s) => [s.dataset.slotFor, s.value])) };
      case "reconcile": return { actions: Object.fromEntries($$<HTMLSelectElement>("[data-entry]", task).filter((s) => s.value).map((s) => [s.dataset.entry, s.value])) };
      case "compose": return { picks: $$<HTMLElement>("[data-part]", task).map((p) => $$<HTMLInputElement>("input:checked", p).map((i) => Number(i.value))) };
      case "branching": return { path: branchState.get(task.dataset.task!) ?? [] };
    }
    return null;
  }
  function changed(task: HTMLElement) {
    const id = task.dataset.task!;
    answers[id] = collect(task);
    touched.add(id);
    dirty[id] = answers[id];
    paint();
    scheduleSave();
  }

  // Restore previous answers into the DOM.
  const branchState = new Map<string, number[]>();
  tasks.forEach((task) => {
    const id = task.dataset.task!;
    const kind = task.dataset.kind!;
    const r = answers[id] ?? {};
    if (kind === "prioritise" || kind === "sequence") {
      const ol = $("[data-order]", task);
      for (const oid of r.order ?? []) { const li = ol.querySelector(`li[data-id="${CSS.escape(oid)}"]`); if (li) ol.appendChild(li); }
      renumber(task);
    } else if (kind === "select") $$<HTMLInputElement>("input", task).forEach((i) => (i.checked = (r.selected ?? []).includes(i.value)));
    else if (kind === "choose") $$<HTMLInputElement>("input", task).forEach((i) => (i.checked = r.choice === i.value));
    else if (kind === "classify") $$<HTMLElement>("[data-item]", task).forEach((f) => f.querySelectorAll<HTMLInputElement>("input").forEach((i) => (i.checked = r.assign?.[f.dataset.item!] === i.value)));
    else if (kind === "proofread") $$<HTMLElement>("[data-seg]", task).forEach((b) => b.setAttribute("aria-pressed", String((r.selected ?? []).includes(b.dataset.seg))));
    else if (kind === "fields") $$<HTMLSelectElement>("[data-field]", task).forEach((s) => (s.value = r.values?.[s.dataset.field!] ?? ""));
    else if (kind === "schedule") $$<HTMLSelectElement>("[data-slot-for]", task).forEach((s) => (s.value = r.slots?.[s.dataset.slotFor!] ?? ""));
    else if (kind === "reconcile") $$<HTMLSelectElement>("[data-entry]", task).forEach((s) => (s.value = r.actions?.[s.dataset.entry!] ?? ""));
    else if (kind === "compose") $$<HTMLElement>("[data-part]", task).forEach((p, pi) => p.querySelectorAll<HTMLInputElement>("input").forEach((i) => (i.checked = (r.picks?.[pi] ?? []).includes(Number(i.value)))));
    else if (kind === "branching") { branchState.set(id, Array.isArray(r.path) ? r.path.map(Number) : []); renderBranch(task, false); }

    task.addEventListener("change", () => changed(task));
    task.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!b || !task.contains(b)) return;
      if (b.hasAttribute("data-seg")) { b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); changed(task); }
      else if (b.hasAttribute("data-keep")) { changed(task); announce("Order confirmed."); }
      else if (b.hasAttribute("data-up") || b.hasAttribute("data-down")) moveItem(task, b);
      else if (b.hasAttribute("data-choice")) {
        const path = branchState.get(id) ?? [];
        path.push(Number(b.dataset.choice));
        branchState.set(id, path);
        renderBranch(task, true);
        changed(task);
      }
    });
  });

  function renumber(task: HTMLElement) {
    const items = $$<HTMLLIElement>("[data-order] li", task);
    items.forEach((li, i) => {
      li.querySelector(".tp-pos")!.textContent = String(i + 1);
      li.querySelector<HTMLButtonElement>("[data-up]")!.disabled = i === 0;
      li.querySelector<HTMLButtonElement>("[data-down]")!.disabled = i === items.length - 1;
    });
  }
  function moveItem(task: HTMLElement, b: HTMLButtonElement) {
    const li = b.closest("li")!;
    const ol = li.parentElement!;
    const up = b.hasAttribute("data-up");
    if (up && li.previousElementSibling) ol.insertBefore(li, li.previousElementSibling);
    else if (!up && li.nextElementSibling) ol.insertBefore(li.nextElementSibling, li);
    else return;
    renumber(task);
    const same = li.querySelector<HTMLButtonElement>(up ? "[data-up]" : "[data-down]")!;
    (same.disabled ? li.querySelector<HTMLButtonElement>(up ? "[data-down]" : "[data-up]")! : same).focus();
    const items = $$("[data-order] li", task);
    announce(`Moved to position ${items.indexOf(li) + 1} of ${items.length}.`);
    changed(task);
  }

  function renderBranch(task: HTMLElement, focus: boolean) {
    const data = JSON.parse(task.querySelector("[data-nodes]")!.textContent || "{}") as { start: string; nodes: Record<string, { speaker?: string; text: string; end?: boolean; choices?: { text: string; next: string }[] }> };
    const convo = $("[data-convo]", task);
    const choices = $("[data-choices]", task);
    const path = branchState.get(task.dataset.task!) ?? [];
    convo.innerHTML = "";
    choices.innerHTML = "";
    const add = (who: string, text: string, me: boolean) => {
      const li = document.createElement("li");
      li.className = `tp-msg ${me ? "is-me" : "is-them"}`;
      const sp = document.createElement("span");
      sp.className = "tp-speaker"; sp.textContent = who;
      const tx = document.createElement("span");
      tx.textContent = text;
      li.append(sp, tx);
      convo.appendChild(li);
    };
    let curId = data.start;
    let k = 0;
    for (;;) {
      const n = data.nodes[curId];
      if (!n) break;
      add(n.speaker || (n.end ? "Outcome" : "Situation"), n.text, false);
      const ci = path[k];
      const c = ci !== undefined ? n.choices?.[ci] : undefined;
      if (!c) {
        if (n.end || !n.choices?.length) {
          const done = document.createElement("p");
          done.className = "tp-ended small"; done.dataset.ended = "1";
          done.textContent = "End of conversation. Your choices have been recorded.";
          choices.appendChild(done);
        } else {
          n.choices.forEach((ch, i) => {
            const b = document.createElement("button");
            b.type = "button"; b.className = "tp-choice"; b.dataset.choice = String(i);
            b.textContent = ch.text;
            choices.appendChild(b);
          });
          if (focus) choices.querySelector<HTMLButtonElement>("button")?.focus();
        }
        break;
      }
      add("You", c.text, true);
      curId = c.next;
      k++;
      if (k > 40) break;
    }
  }

  // ------------------------------------------------------------ autosave
  let dirty: Record<string, any> = {};
  let saveTimer: number | undefined;
  let submitting = false;
  function scheduleSave() {
    saveEl.textContent = "Saving…";
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => save(), 1200);
  }
  async function save(keepalive = false) {
    clearTimeout(saveTimer);
    if (!Object.keys(dirty).length) { saveEl.textContent = "Saved"; return true; }
    const batch = dirty;
    dirty = {};
    try {
      const r = await fetch("/api/sim/save", { method: "POST", keepalive, headers: { "content-type": "application/json" }, body: JSON.stringify({ attemptId: boot.attemptId, answers: batch }) });
      const j = await r.json().catch(() => ({}));
      if (j.closed) { location.reload(); return false; }
      if (!r.ok || !j.ok) throw new Error();
      saveEl.textContent = "Saved"; saveEl.classList.remove("is-bad");
      return true;
    } catch {
      dirty = { ...batch, ...dirty };
      saveEl.textContent = "Not saved — retrying"; saveEl.classList.add("is-bad");
      saveTimer = window.setTimeout(() => save(), 5000);
      return false;
    }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") save(true); });
  window.addEventListener("pagehide", () => save(true));
  window.addEventListener("beforeunload", (e) => { if (Object.keys(dirty).length && !submitting) e.preventDefault(); });

  // ------------------------------------------------------------ soft timer
  const clock = $("[data-clock]");
  const offset = boot.now - Date.now();
  const tick = () => {
    const s = Math.max(0, Math.floor((Date.now() + offset - boot.startedAt) / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    clock.textContent = `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`;
    clock.classList.toggle("is-over", s > boot.minutes * 60);
    clock.setAttribute("aria-label", `Time in workspace: ${h ? `${h} hours ` : ""}${m} minutes. Suggested ${boot.minutes} minutes.`);
  };
  tick();
  setInterval(tick, 1000);

  // ------------------------------------------------------------ bar buttons
  const briefDlg = $<HTMLDialogElement>("[data-brief]");
  $("[data-brief-open]").addEventListener("click", () => briefDlg.showModal());
  if (boot.fresh && !sessionStorage.getItem(`ala-sim-brief-${boot.attemptId}`)) {
    try { sessionStorage.setItem(`ala-sim-brief-${boot.attemptId}`, "1"); } catch { /* ignore */ }
    briefDlg.showModal();
  }
  $("[data-swap]").addEventListener("click", (e) => {
    const on = desk.classList.toggle("show-tasks");
    (e.currentTarget as HTMLElement).setAttribute("aria-pressed", String(on));
    if (on) (tasks[cur].querySelector(".tp-title") as HTMLElement).focus();
  });

  const confirmDlg = $<HTMLDialogElement>("[data-confirm-dlg]");
  $("[data-submit]").addEventListener("click", openConfirm);
  function openConfirm() {
    const rows = tasks.map((t, i) => ({ i, title: t.querySelector(".tp-title")?.textContent ?? "", st: status(t) }));
    const open = rows.filter((r) => r.st !== "done");
    $("[data-confirm-summary]").textContent = open.length ? `${tasks.length - open.length} of ${tasks.length} tasks are answered. These need attention:` : `All ${tasks.length} tasks are answered.`;
    const ul = $("[data-confirm-list]");
    ul.innerHTML = "";
    open.forEach((r) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button"; b.className = "linklike";
      b.textContent = `Task ${r.i + 1}: ${r.title}`;
      b.addEventListener("click", () => { confirmDlg.close(); desk.classList.add("show-tasks"); goTask(r.i); });
      li.append(b, document.createTextNode(r.st === "part" ? " — partly answered" : " — not answered"));
      ul.appendChild(li);
    });
    confirmDlg.showModal();
  }
  confirmDlg.addEventListener("close", async () => {
    if (confirmDlg.returnValue !== "submit" || submitting) return;
    submitting = true;
    saveEl.textContent = "Submitting…";
    const all: Record<string, any> = {};
    tasks.forEach((t) => { if (touched.has(t.dataset.task!)) all[t.dataset.task!] = collect(t); });
    for (let k = 0; k < 3; k++) {
      try {
        const r = await fetch("/api/sim/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ attemptId: boot.attemptId, answers: all }) });
        const j = await r.json();
        if (j.url) { try { localStorage.removeItem(readKey); } catch { /* ignore */ } location.href = j.url; return; }
      } catch { /* retry */ }
      await new Promise((res) => setTimeout(res, 1200 * (k + 1)));
    }
    submitting = false;
    saveEl.textContent = "Could not submit — try again";
    saveEl.classList.add("is-bad");
  });

  paint();
  goTask(0, false);
}
