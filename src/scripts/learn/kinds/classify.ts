import { h, nextId, shuffledIndexes } from "../util";
import type { Host, KindApi } from "../activities";

/** classify → { assign: string[] } where assign[modelIndex] = chosen category name. */
export function classify(host: Host): KindApi {
  const cats: string[] = host.a.categories ?? [];
  const items: { text: string; category: string; why?: string }[] = host.a.items ?? [];
  let groups: { fs: HTMLElement; inputs: HTMLInputElement[] }[] = [];

  const render = () => {
    const order = shuffledIndexes(items.length);
    groups = [];
    const list = h("ol", { class: "c-list" },
      order.map((mi, k) => {
        const name = nextId("c");
        const inputs: HTMLInputElement[] = [];
        const fs = h("fieldset", { class: "c-item" },
          h("legend", {}, h("span", { class: "c-n", "aria-hidden": "true" }, String(k + 1)), items[mi].text),
          h("div", { class: "c-cats", role: "presentation" },
            cats.map((c) => {
              const inp = h("input", { type: "radio", name, value: c }) as HTMLInputElement;
              inputs.push(inp);
              inp.addEventListener("change", () => fs.classList.add("is-set"));
              return h("label", { class: "chip" }, inp, h("span", {}, c));
            }),
          ),
          h("p", { class: "c-fb", hidden: true }),
        );
        groups[mi] = { fs, inputs };
        return h("li", {}, fs);
      }),
    );
    host.body.replaceChildren(list);
  };
  render();

  const chosen = (mi: number) => groups[mi].inputs.find((i) => i.checked)?.value;
  return {
    response(force) {
      const assign = items.map((_, i) => chosen(i));
      if (!force && assign.some((x) => x === undefined)) return "Choose a category for every item first.";
      return { assign: assign.map((x) => x ?? "") };
    },
    reveal() {
      items.forEach((it, i) => {
        const g = groups[i];
        const ok = chosen(i) === it.category;
        g.inputs.forEach((inp) => {
          inp.disabled = true;
          if (inp.value === it.category) inp.parentElement!.classList.add("is-answer");
        });
        g.fs.classList.add(ok ? "is-right" : "is-wrong");
        const fb = g.fs.querySelector<HTMLElement>(".c-fb")!;
        fb.hidden = false;
        fb.replaceChildren(h("strong", {}, ok ? "Correct. " : `Incorrect. This belongs in ${it.category}. `), it.why ?? "");
      });
    },
    reset: render,
  };
}
