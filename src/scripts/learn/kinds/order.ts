import { announce, h, shuffledIndexes } from "../util";
import type { Host, KindApi } from "../activities";

/**
 * Keyboard-operable reorderable list (no drag needed): each item has Move up / Move down
 * buttons; focus follows the moved item and the new position is announced.
 * Response: { order: number[] } = model indexes in the learner's order.
 */
function reorder(host: Host, texts: string[], opts: { whys?: string[]; context?: string; topLabel: string; bottomLabel: string }): KindApi {
  let order: number[] = [];
  let locked = false;
  const list = h("ol", { class: "o-list" });
  const model = h("div", { class: "o-model", hidden: true });

  const paint = (focusIdx?: number, which?: "up" | "down") => {
    list.replaceChildren(
      ...order.map((mi, pos) => {
        const up = h("button", { type: "button", class: "o-btn", "aria-label": `Move up: ${texts[mi]}`, disabled: locked || pos === 0, onclick: () => move(pos, -1) }, "↑");
        const down = h("button", { type: "button", class: "o-btn", "aria-label": `Move down: ${texts[mi]}`, disabled: locked || pos === order.length - 1, onclick: () => move(pos, 1) }, "↓");
        const li = h("li", { class: "o-item", "data-mi": mi },
          h("span", { class: "o-pos", "aria-hidden": "true" }, String(pos + 1)),
          h("span", { class: "o-text" }, texts[mi]),
          h("span", { class: "o-ctrl" }, up, down),
        );
        if (focusIdx === pos) queueMicrotask(() => {
          const target = which === "up" ? (pos === 0 ? down : up) : pos === order.length - 1 ? up : down;
          target.focus();
        });
        return li;
      }),
    );
  };
  const move = (pos: number, d: number) => {
    const np = pos + d;
    if (np < 0 || np >= order.length) return;
    [order[pos], order[np]] = [order[np], order[pos]];
    paint(np, d < 0 ? "up" : "down");
    announce(`Moved to position ${np + 1} of ${order.length}`);
  };
  const render = () => {
    locked = false;
    order = shuffledIndexes(texts.length);
    model.hidden = true;
    paint();
  };
  host.body.replaceChildren(
    opts.context ? h("div", { class: "o-context" }, h("span", { class: "act-sub" }, "Situation"), h("p", {}, opts.context)) : "",
    h("p", { class: "o-ends" }, h("span", {}, `Top: ${opts.topLabel}`), h("span", {}, `Bottom: ${opts.bottomLabel}`)),
    list,
    model,
  );
  render();

  return {
    response: () => ({ order: [...order] }),
    reveal() {
      locked = true;
      paint();
      [...list.children].forEach((li, pos) => {
        const mi = Number((li as HTMLElement).dataset.mi);
        const off = Math.abs(mi - pos);
        li.classList.add(off === 0 ? "is-right" : off === 1 ? "is-near" : "is-wrong");
        li.append(h("span", { class: "o-flag" }, off === 0 ? "Correct position" : `Should be ${mi + 1}`));
      });
      model.hidden = false;
      model.replaceChildren(
        h("p", { class: "act-sub" }, "Model order"),
        h("ol", { class: "o-model-list" }, texts.map((t, i) => h("li", {}, h("strong", {}, t), opts.whys?.[i] ? h("span", { class: "o-why" }, opts.whys[i]) : ""))),
      );
    },
    reset: render,
  };
}

export function sequence(host: Host): KindApi {
  return reorder(host, host.a.items ?? [], { topLabel: "first step", bottomLabel: "last step" });
}

export function prioritise(host: Host): KindApi {
  const items: { text: string; why?: string }[] = host.a.items ?? [];
  return reorder(host, items.map((i) => i.text), { whys: items.map((i) => i.why ?? ""), context: host.a.context, topLabel: "do first", bottomLabel: "do last" });
}
