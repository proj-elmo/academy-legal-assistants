import { h, nextId, shuffledIndexes } from "../util";
import type { Host, KindApi } from "../activities";

const LETTERS = "ABCDEFGHIJKL";

/** match → { pairs: number[] } where pairs[leftIndex] = model index of the chosen right item. */
export function match(host: Host): KindApi {
  const pairs: { left: string; right: string }[] = host.a.pairs ?? [];
  let rightOrder: number[] = [];
  let leftOrder: number[] = [];
  let selects: HTMLSelectElement[] = []; // indexed by model left index
  const rows: HTMLElement[] = [];

  const render = () => {
    rightOrder = shuffledIndexes(pairs.length);
    leftOrder = shuffledIndexes(pairs.length);
    selects = [];
    rows.length = 0;
    const letterOf = (modelRight: number) => LETTERS[rightOrder.indexOf(modelRight)];
    const listId = nextId("m-list");
    const defs = h("ol", { class: "m-defs", id: listId, "aria-label": "Descriptions" },
      rightOrder.map((ri, k) => h("li", {}, h("span", { class: "m-letter", "aria-hidden": "true" }, LETTERS[k]), h("span", { class: "sr-only" }, `${LETTERS[k]}: `), pairs[ri].right)),
    );
    const terms = h("ul", { class: "m-terms" },
      leftOrder.map((li) => {
        const id = nextId("m-sel");
        const sel = h("select", { id, "aria-describedby": listId },
          h("option", { value: "" }, "Choose…"),
          rightOrder.map((ri, k) => h("option", { value: String(ri) }, `${LETTERS[k]} — ${trim(pairs[ri].right, 70)}`)),
        ) as HTMLSelectElement;
        sel.addEventListener("change", () => row.classList.toggle("is-set", sel.value !== ""));
        selects[li] = sel;
        const fb = h("p", { class: "m-fb", hidden: true });
        const row = h("li", { class: "m-row" }, h("label", { for: id, class: "m-term" }, pairs[li].left), sel, fb);
        rows[li] = row;
        void letterOf;
        return row;
      }),
    );
    host.body.replaceChildren(h("div", { class: "m-wrap" }, h("div", {}, h("p", { class: "act-sub" }, "Descriptions"), defs), h("div", {}, h("p", { class: "act-sub" }, "Match each item to a description"), terms)));
  };
  render();

  return {
    response(force) {
      const vals = pairs.map((_, i) => (selects[i].value === "" ? undefined : Number(selects[i].value)));
      if (!force && vals.some((v) => v === undefined)) return "Choose a description for every item first.";
      return { pairs: vals.map((v) => (v === undefined ? -1 : v)) };
    },
    reveal() {
      pairs.forEach((p, i) => {
        const sel = selects[i];
        sel.disabled = true;
        const ok = Number(sel.value) === i && sel.value !== "";
        const row = rows[i];
        row.classList.add(ok ? "is-right" : "is-wrong");
        const fb = row.querySelector<HTMLElement>(".m-fb")!;
        fb.hidden = false;
        fb.textContent = ok ? "Correct." : `Correct match: ${LETTERS[rightOrder.indexOf(i)]} — ${p.right}`;
      });
    },
    reset: render,
  };
}

const trim = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
