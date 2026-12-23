import { h } from "../util";
import type { Host, KindApi } from "../activities";

/** compare → { selected: number[] } row indexes flagged as changed. */
export function compare(host: Host): KindApi {
  const rows: { left: string; right: string; changed: boolean; why?: string }[] = host.a.rows ?? [];
  let btns: HTMLButtonElement[] = [];
  let trs: HTMLElement[] = [];

  const render = () => {
    btns = [];
    trs = [];
    const table = h("table", { class: "cmp-table" },
      h("caption", { class: "sr-only" }, `${host.a.leftTitle} compared with ${host.a.rightTitle}. Mark each row whose meaning has changed.`),
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, host.a.leftTitle ?? "Before"), h("th", { scope: "col" }, host.a.rightTitle ?? "After"), h("th", { scope: "col", class: "cmp-c" }, "Changed?"))),
      h("tbody", {},
        rows.map((r, i) => {
          const b = h("button", {
            type: "button", class: "cmp-toggle", "aria-pressed": "false", "aria-label": `Row ${i + 1} changed`,
            onclick: () => {
              const on = b.getAttribute("aria-pressed") !== "true";
              b.setAttribute("aria-pressed", String(on));
              b.textContent = on ? "Changed" : "Mark";
              tr.classList.toggle("is-flagged", on);
            },
          }, "Mark") as HTMLButtonElement;
          const tr = h("tr", {}, h("td", { "data-h": host.a.leftTitle ?? "Before" }, r.left), h("td", { "data-h": host.a.rightTitle ?? "After" }, r.right), h("td", { class: "cmp-c" }, b));
          btns.push(b);
          trs.push(tr);
          return tr;
        }),
      ),
    );
    host.body.replaceChildren(h("div", { class: "cmp-wrap" }, table));
  };
  render();

  return {
    response: () => ({ selected: btns.map((b, i) => (b.getAttribute("aria-pressed") === "true" ? i : -1)).filter((i) => i >= 0) }),
    reveal() {
      rows.forEach((r, i) => {
        const on = btns[i].getAttribute("aria-pressed") === "true";
        btns[i].disabled = true;
        const tr = trs[i];
        if (r.changed && on) tr.classList.add("is-found");
        else if (r.changed) tr.classList.add("is-missed");
        else if (on) tr.classList.add("is-false");
        if (r.changed || on) {
          const label = r.changed ? (on ? "Change identified" : "Change missed") : "No change in meaning";
          tr.after(h("tr", { class: "cmp-why" }, h("td", { colspan: "3" }, h("strong", {}, `${label}. `), r.changed ? r.why ?? "" : "This clause reads the same in both versions.")));
        }
      });
    },
    reset: render,
  };
}
