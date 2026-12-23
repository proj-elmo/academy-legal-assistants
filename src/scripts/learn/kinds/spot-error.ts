import { h } from "../util";
import type { Host, KindApi } from "../activities";

/** spot-error → { selected: number[] } segment indexes flagged as containing an error. */
export function spotError(host: Host): KindApi {
  const segs: { text: string; error?: { fix: string; why: string } }[] = host.a.segments ?? [];
  const doc = host.a.document ?? {};
  let btns: HTMLButtonElement[] = [];
  const counter = h("p", { class: "se-count", "aria-live": "polite" });
  const notes = h("ol", { class: "se-notes", hidden: true });

  const count = () => {
    const n = btns.filter((b) => b.getAttribute("aria-pressed") === "true").length;
    const total = segs.filter((s) => s.error).length;
    counter.textContent = `${n} flagged · there ${total === 1 ? "is 1 error" : `are ${total} errors`} to find`;
  };
  const render = () => {
    btns = segs.map((s, i) =>
      h("button", {
        type: "button", class: "se-seg", "aria-pressed": "false", "data-i": i,
        onclick: (e: Event) => {
          const b = e.currentTarget as HTMLButtonElement;
          b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
          count();
        },
      }, s.text) as HTMLButtonElement,
    );
    // Paragraph breaks: greeting/sign-off lines are kept on their own line.
    const paper = h("div", { class: "se-doc" },
      doc.heading ? h("p", { class: "se-doc-h" }, doc.heading) : "",
      doc.meta ? h("p", { class: "se-doc-meta" }, doc.meta) : "",
      h("div", { class: "se-text" }, btns.flatMap((b, i) => [b, isLineEnd(segs[i].text) ? h("br") : " "])),
    );
    notes.hidden = true;
    notes.replaceChildren();
    host.body.replaceChildren(h("p", { class: "act-sub" }, "Select each passage that contains an error. Select again to clear it."), paper, counter, notes);
    count();
  };
  render();

  return {
    response: () => ({ selected: btns.map((b, i) => (b.getAttribute("aria-pressed") === "true" ? i : -1)).filter((i) => i >= 0) }),
    reveal() {
      let n = 0;
      notes.replaceChildren();
      btns.forEach((b, i) => {
        const s = segs[i];
        const on = b.getAttribute("aria-pressed") === "true";
        b.disabled = true;
        if (!s.error && !on) return;
        n++;
        const cls = s.error ? (on ? "is-found" : "is-missed") : "is-false";
        b.classList.add(cls);
        b.append(h("sup", { class: "se-ref", "aria-hidden": "true" }, String(n)));
        const label = s.error ? (on ? "Error found" : "Error missed") : "Flagged, but not an error";
        notes.append(h("li", { class: cls },
          h("span", { class: "se-label" }, `${n}. ${label}`),
          h("q", {}, s.text),
          s.error ? h("p", {}, h("strong", {}, "Correction: "), s.error.fix) : h("p", {}, "This passage was acceptable as written."),
          s.error ? h("p", { class: "muted" }, s.error.why) : "",
        ));
      });
      notes.hidden = false;
    },
    reset: render,
  };
}

const isLineEnd = (t: string) => /^(Dear |Yours |Kind regards|Best regards|Regards)/.test(t) || /,$/.test(t.trim()) && t.length < 40;
