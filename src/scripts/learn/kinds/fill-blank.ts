import { h, nextId, shuffledIndexes } from "../util";
import type { Host, KindApi } from "../activities";

/** fill-blank → { blanks: Record<blankId, chosenText> }. */
export function fillBlank(host: Host): KindApi {
  const text: string = host.a.text ?? "";
  const blanks: { id: string; options: string[]; answer: string }[] = host.a.blanks ?? [];
  let sels = new Map<string, HTMLSelectElement>();

  const render = () => {
    sels = new Map();
    const parts = text.split(/(\[\[[^\]]+\]\])/g);
    let n = 0;
    const p = h("p", { class: "fb-text" },
      parts.map((part) => {
        const m = part.match(/^\[\[([^\]]+)\]\]$/);
        if (!m) return part;
        const b = blanks.find((x) => x.id === m[1]);
        if (!b) return "____";
        n++;
        const id = nextId("fb");
        const order = shuffledIndexes(b.options.length);
        const sel = h("select", { id, class: "fb-sel", "aria-label": `Gap ${n}` },
          h("option", { value: "" }, `Gap ${n}…`),
          order.map((oi) => h("option", { value: b.options[oi] }, b.options[oi])),
        ) as HTMLSelectElement;
        sel.addEventListener("change", () => sel.classList.toggle("is-set", sel.value !== ""));
        sels.set(b.id, sel);
        return h("span", { class: "fb-gap" }, sel);
      }),
    );
    host.body.replaceChildren(p);
  };
  render();

  return {
    response(force) {
      const out: Record<string, string> = {};
      for (const b of blanks) {
        const v = sels.get(b.id)?.value ?? "";
        if (!v && !force) return "Fill every gap first.";
        out[b.id] = v;
      }
      return { blanks: out };
    },
    reveal() {
      for (const b of blanks) {
        const sel = sels.get(b.id);
        if (!sel) continue;
        sel.disabled = true;
        const ok = sel.value === b.answer;
        const gap = sel.parentElement!;
        gap.classList.add(ok ? "is-right" : "is-wrong");
        gap.append(h("span", { class: "fb-ans" }, ok ? " ✓" : ` → ${b.answer}`));
      }
    },
    reset: render,
  };
}
