/** Accessible question renderer for revision and daily challenge (all six formats). No answers live in the browser until marked. */

export interface EQ {
  id: string; format: "mcq" | "msq" | "tf" | "order" | "match" | "fill"; stem: string; competency: string; competencyLabel: string; difficulty: number;
  options?: { id: string; text: string }[]; targets?: { id: string; text: string }[];
}
export interface Marked { correct: boolean; answer: string[]; answerText: string[]; explanation: string; xp?: number }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export { esc };

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (html) e.innerHTML = html;
  return e;
}

export interface Rendered { root: HTMLElement; response(): string[] | null; lock(): void; feedback(m: Marked): void; select(n: number): void }

export function renderQuestion(q: EQ, uid: string): Rendered {
  const root = el("div", { class: "en-q-body" });
  const stemId = `${uid}-stem`;
  root.append(el("p", { class: "en-q-stem", id: stemId }, esc(q.stem)));
  let response: () => string[] | null = () => null;
  let lock = () => {};
  let select = (_n: number) => {};
  let mark = (_m: Marked) => {};

  if (q.format === "mcq" || q.format === "tf" || q.format === "msq") {
    const multi = q.format === "msq";
    const fs = el("fieldset", { "aria-labelledby": stemId });
    if (multi) fs.append(el("p", { class: "small muted", style: "margin:-.5rem 0 .75rem" }, "Select all that apply."));
    const opts = q.options ?? [];
    opts.forEach((o, i) => {
      const lab = el("label", { class: "en-opt" });
      const inp = el("input", { type: multi ? "checkbox" : "radio", name: `${uid}-o`, value: o.id });
      lab.append(inp, el("span", {}, esc(o.text)));
      if (i < 9) lab.append(el("span", { class: "k", "aria-hidden": "true" }, String(i + 1)));
      fs.append(lab);
    });
    root.append(fs);
    const inputs = () => [...fs.querySelectorAll<HTMLInputElement>("input")];
    response = () => { const v = inputs().filter((i) => i.checked).map((i) => i.value); return v.length ? v : null; };
    lock = () => inputs().forEach((i) => { i.disabled = true; i.closest("label")!.classList.add("is-locked"); });
    select = (n) => { const i = inputs()[n]; if (!i || i.disabled) return; i.checked = multi ? !i.checked : true; i.focus(); };
    mark = (m) => inputs().forEach((i) => {
      const lab = i.closest("label")!;
      if (m.answer.includes(i.value)) lab.classList.add("is-right");
      else if (i.checked) lab.classList.add("is-wrong");
    });
  } else if (q.format === "fill") {
    const id = `${uid}-fill`;
    const wrap = el("div", { class: "field" });
    wrap.append(el("label", { for: id }, "Your answer"));
    const inp = el("input", { type: "text", id, autocomplete: "off", spellcheck: "false" });
    wrap.append(inp);
    root.append(wrap);
    response = () => (inp.value.trim() ? [inp.value.trim()] : null);
    lock = () => { inp.readOnly = true; };
    mark = (m) => { inp.style.borderColor = m.correct ? "var(--ok)" : "var(--bad)"; };
  } else if (q.format === "order") {
    root.append(el("p", { class: "small muted", style: "margin:-.5rem 0 .75rem" }, "Use the arrow buttons to put the items in order, first at the top."));
    const ol = el("ol", { class: "en-order", "aria-labelledby": stemId });
    const live = el("p", { class: "sr-only", "aria-live": "polite" });
    const refresh = () => {
      const items = [...ol.children] as HTMLElement[];
      items.forEach((li, i) => {
        (li.querySelector("[data-up]") as HTMLButtonElement).disabled = i === 0;
        (li.querySelector("[data-down]") as HTMLButtonElement).disabled = i === items.length - 1;
      });
    };
    for (const o of q.options ?? []) {
      const li = el("li", { "data-id": o.id });
      li.append(el("span", {}, esc(o.text)));
      const up = el("button", { type: "button", "data-up": "", "aria-label": `Move up: ${o.text}` }, "↑");
      const down = el("button", { type: "button", "data-down": "", "aria-label": `Move down: ${o.text}` }, "↓");
      up.addEventListener("click", () => { if (li.previousElementSibling) { ol.insertBefore(li, li.previousElementSibling); refresh(); up.disabled ? down.focus() : up.focus(); live.textContent = `${o.text} moved to position ${[...ol.children].indexOf(li) + 1}`; } });
      down.addEventListener("click", () => { if (li.nextElementSibling) { ol.insertBefore(li.nextElementSibling, li); refresh(); down.disabled ? up.focus() : down.focus(); live.textContent = `${o.text} moved to position ${[...ol.children].indexOf(li) + 1}`; } });
      li.append(up, down);
      ol.append(li);
    }
    root.append(ol, live);
    refresh();
    response = () => [...ol.children].map((li) => (li as HTMLElement).dataset.id!);
    lock = () => ol.querySelectorAll("button").forEach((b) => (b.disabled = true));
    mark = (m) => [...ol.children].forEach((li, i) => {
      (li as HTMLElement).style.borderColor = (li as HTMLElement).dataset.id === m.answer[i] ? "var(--ok)" : "var(--bad)";
    });
  } else if (q.format === "match") {
    const box = el("div", { class: "en-match" });
    const sels: HTMLSelectElement[] = [];
    (q.options ?? []).forEach((o, i) => {
      const row = el("div");
      const sid = `${uid}-m${i}`;
      row.append(el("label", { for: sid }, esc(o.text)));
      const sel = el("select", { id: sid, "data-o": o.id });
      sel.append(el("option", { value: "" }, "Choose…"));
      for (const t of q.targets ?? []) sel.append(el("option", { value: t.id }, esc(t.text)));
      row.append(sel);
      box.append(row);
      sels.push(sel);
    });
    root.append(box);
    response = () => (sels.every((s) => s.value) ? sels.map((s) => `${s.dataset.o}:${s.value}`) : null);
    lock = () => sels.forEach((s) => (s.disabled = true));
    mark = (m) => sels.forEach((s) => { s.style.borderColor = m.answer.includes(`${s.dataset.o}:${s.value}`) ? "var(--ok)" : "var(--bad)"; });
  }

  const feedback = (m: Marked) => {
    mark(m);
    const fb = el("div", { class: `en-feedback ${m.correct ? "ok" : "bad"}`, role: "status", tabindex: "-1" });
    let html = `<h3>${m.correct ? "Correct" : "Incorrect"}</h3>`;
    if (!m.correct && m.answerText.length) {
      html += m.answerText.length > 1 || q.format === "order"
        ? `<p><strong>${q.format === "order" ? "Correct order" : "Correct answer"}:</strong></p><${q.format === "order" ? "ol" : "ul"}>${m.answerText.map((a) => `<li>${esc(a)}</li>`).join("")}</${q.format === "order" ? "ol" : "ul"}>`
        : `<p><strong>Correct answer:</strong> ${esc(m.answerText[0])}</p>`;
    }
    if (m.explanation) html += `<p>${esc(m.explanation)}</p>`;
    fb.innerHTML = html;
    root.append(fb);
    fb.focus({ preventScroll: true });
    fb.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return { root, response, lock, feedback, select };
}

export async function post<T = any>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  const j: any = await r.json().catch(() => ({ ok: false, error: "Unexpected response" }));
  if (!r.ok || j.ok === false) throw new Error(j.error || "Your answer could not be checked. Try again.");
  return j as T;
}

/** Quiet, single notification for newly unlocked achievements (no confetti). */
export function announceAchievements(list: { title: string; description: string }[]) {
  if (!list?.length) return;
  const a = list[0];
  const t = el("div", { class: "en-toast", role: "status" });
  t.innerHTML = `<svg width="44" height="44" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" fill="#F6EDD3" stroke="#9A7A2E" stroke-width="2"/><path d="M32 20l3.5 7.5 8 1-6 5.5 1.6 8L32 38l-7.1 4 1.6-8-6-5.5 8-1z" fill="none" stroke="#14261F" stroke-width="2" stroke-linejoin="round"/></svg><div><strong>Professional achievement: ${esc(a.title)}</strong><span>${esc(a.description)}${list.length > 1 ? ` (and ${list.length - 1} more)` : ""}</span></div>`;
  document.body.append(t);
  setTimeout(() => t.remove(), 6500);
}

export function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  return !!t && (t.tagName === "INPUT" && (t as HTMLInputElement).type === "text" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}
