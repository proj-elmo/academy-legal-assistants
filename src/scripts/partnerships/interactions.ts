import { initDiagrams } from "~/scripts/learn/diagrams";
import { el, postJson } from "./util";

/** Section B demonstrations: a real lesson diagram, server-marked sequencing and a letter check. */
initDiagrams(document.querySelector(".ps-interact") ?? document);

// ------------------------------------------------------------ sequencing
const seq = document.querySelector<HTMLElement>("[data-seq]");
if (seq) {
  const list = seq.querySelector<HTMLOListElement>("[data-seq-list]")!;
  const checkBtn = seq.querySelector<HTMLButtonElement>("[data-seq-check]")!;
  const resetBtn = seq.querySelector<HTMLButtonElement>("[data-seq-reset]")!;
  const out = seq.querySelector<HTMLElement>("[data-seq-result]")!;
  const initial = [...list.children].map((li) => (li as HTMLElement).dataset.id!);
  const number = () => [...list.children].forEach((li, i) => {
    (li.querySelector(".ps-seq-n") as HTMLElement).textContent = String(i + 1);
    li.querySelector<HTMLButtonElement>('[data-move="-1"]')!.disabled = i === 0 || !!seq.dataset.locked;
    li.querySelector<HTMLButtonElement>('[data-move="1"]')!.disabled = i === list.children.length - 1 || !!seq.dataset.locked;
  });
  list.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-move]");
    if (!b || seq.dataset.locked) return;
    const li = b.closest("li")!;
    const dir = Number(b.dataset.move);
    if (dir < 0 && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
    else if (dir > 0 && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
    li.classList.remove("is-moved"); void (li as HTMLElement).offsetWidth; li.classList.add("is-moved");
    number();
    const again = li.querySelector<HTMLButtonElement>(`[data-move="${dir}"]`);
    (again && !again.disabled ? again : li.querySelector<HTMLButtonElement>("[data-move]:not(:disabled)"))?.focus();
  });
  checkBtn.addEventListener("click", async () => {
    const order = [...list.children].map((li) => (li as HTMLElement).dataset.id);
    checkBtn.disabled = true;
    const r = await postJson<{ score: number; inPlace: number; total: number; feedback: string }>("/api/partners/demo", { kind: "sequence", order });
    checkBtn.disabled = false;
    out.hidden = false;
    if (!r.ok) { out.className = "ps-result is-err"; out.textContent = r.error ?? "The request could not be completed. Try again."; return; }
    seq.dataset.locked = "1";
    number();
    const band = r.score >= 0.999 ? "correct" : r.score >= 0.6 ? "partial" : "incorrect";
    out.className = `ps-result is-${band}`;
    out.replaceChildren(
      el("p", "ps-result-v", `${Math.round(r.score * 100)}%`),
      el("p", "ps-result-l", `${r.inPlace} of ${r.total} stages in exactly the right place. Partial credit is given for stages in the right relative order.`),
      el("p", "", r.feedback),
    );
    checkBtn.hidden = true;
    resetBtn.hidden = false;
  });
  resetBtn.addEventListener("click", () => {
    delete seq.dataset.locked;
    const byId = new Map([...list.children].map((li) => [(li as HTMLElement).dataset.id!, li]));
    initial.forEach((id) => list.append(byId.get(id)!));
    out.hidden = true;
    checkBtn.hidden = false;
    resetBtn.hidden = true;
    number();
  });
  number();
}

// ------------------------------------------------------------ document check
const doc = document.querySelector<HTMLElement>("[data-doc]");
if (doc) {
  const segs = [...doc.querySelectorAll<HTMLButtonElement>("[data-seg]")];
  const count = doc.querySelector<HTMLElement>("[data-doc-count]")!;
  const btn = doc.querySelector<HTMLButtonElement>("[data-doc-check]")!;
  const out = doc.querySelector<HTMLElement>("[data-doc-result]")!;
  const selected = () => segs.filter((s) => s.getAttribute("aria-pressed") === "true");
  segs.forEach((s) => s.addEventListener("click", () => {
    if (doc.dataset.locked) return;
    s.setAttribute("aria-pressed", String(s.getAttribute("aria-pressed") !== "true"));
    const n = selected().length;
    count.textContent = String(n);
    btn.disabled = n === 0;
  }));
  btn.addEventListener("click", async () => {
    if (doc.dataset.locked) {
      delete doc.dataset.locked;
      segs.forEach((s) => { s.setAttribute("aria-pressed", "false"); s.classList.remove("is-hit", "is-miss"); s.disabled = false; });
      count.textContent = "0";
      btn.textContent = "Send corrections";
      btn.disabled = true;
      out.hidden = true;
      return;
    }
    btn.disabled = true;
    const r = await postJson<{ score: number; hits: number; wrong: number; total: number; found: { segment: string; label: string; explain: string }[] }>("/api/partners/demo", { kind: "document", selected: selected().map((s) => s.dataset.seg) });
    btn.disabled = false;
    out.hidden = false;
    if (!r.ok) { out.className = "ps-result is-err"; out.textContent = r.error ?? "The request could not be completed. Try again."; return; }
    doc.dataset.locked = "1";
    const hit = new Set(r.found.map((f) => f.segment));
    segs.forEach((s) => {
      s.disabled = true;
      if (s.getAttribute("aria-pressed") === "true") s.classList.add(hit.has(s.dataset.seg!) ? "is-hit" : "is-miss");
    });
    const band = r.score >= 0.999 ? "correct" : r.score > 0.4 ? "partial" : "incorrect";
    out.className = `ps-result is-${band}`;
    const ul = el("ul", "ps-found");
    r.found.forEach((f) => { const li = el("li"); li.append(el("strong", "", f.label), el("span", "", f.explain)); ul.append(li); });
    const missed = r.total - r.hits;
    out.replaceChildren(
      el("p", "ps-result-v", `${Math.round(r.score * 100)}%`),
      el("p", "ps-result-l", `You found ${r.hits} of ${r.total} errors${r.wrong ? `, and selected ${r.wrong} passage${r.wrong === 1 ? "" : "s"} that ${r.wrong === 1 ? "was" : "were"} correct` : ""}.${missed ? ` ${missed} more ${missed === 1 ? "is" : "are"} explained in the free lesson.` : ""}`),
      ul,
    );
    btn.textContent = "Try again";
  });
}
