import { h, nextId, shuffledIndexes } from "../util";
import type { Host, KindApi } from "../activities";

interface Opt { text: string; correct: boolean; why?: string }
interface Part { label: string; multi?: boolean; options: Opt[] }

/** email-compose → { picks: number[][] } where picks[partIndex] = chosen model option indexes. */
export function emailCompose(host: Host): KindApi {
  const parts: Part[] = host.a.parts ?? [];
  let groups: { fs: HTMLElement; inputs: { el: HTMLInputElement; oi: number }[] }[] = [];
  const preview = h("div", { class: "ec-preview", "aria-live": "off" });

  const picks = () => groups.map((g) => g.inputs.filter((x) => x.el.checked).map((x) => x.oi));
  const paint = () => {
    const p = picks();
    const lines = parts.map((part, i) => ({ label: part.label, text: p[i].map((oi) => part.options[oi].text) }));
    const subj = lines.find((l) => /subject/i.test(l.label));
    preview.replaceChildren(
      h("div", { class: "ec-bar" }, h("span", {}, "Draft email")),
      subj ? h("p", { class: "ec-subj" }, h("span", { class: "ec-k" }, "Subject"), subj.text[0] ?? h("span", { class: "ec-empty" }, "Not chosen yet")) : "",
      h("div", { class: "ec-body" },
        lines.filter((l) => l !== subj).flatMap((l) =>
          l.text.length ? l.text.map((t) => h("p", {}, t)) : [h("p", { class: "ec-empty" }, `[${l.label}]`)],
        ),
      ),
    );
  };
  const render = () => {
    groups = parts.map((part, pi) => {
      const name = nextId("ec");
      const order = shuffledIndexes(part.options.length);
      const inputs: { el: HTMLInputElement; oi: number }[] = [];
      const fs = h("fieldset", { class: "ec-part" },
        h("legend", {}, part.label, part.multi ? h("span", { class: "ec-multi" }, " · choose all that are suitable") : ""),
        order.map((oi) => {
          const el = h("input", { type: part.multi ? "checkbox" : "radio", name, value: String(oi) }) as HTMLInputElement;
          el.addEventListener("change", paint);
          inputs.push({ el, oi });
          return h("label", { class: "ec-opt", "data-oi": oi }, el, h("span", { class: "ec-text" }, part.options[oi].text), h("span", { class: "ec-why", hidden: true }));
        }),
      );
      void pi;
      return { fs, inputs };
    });
    host.body.replaceChildren(
      host.a.briefHtml ? h("div", { class: "ec-brief" }, h("span", { class: "act-sub" }, "Brief"), h("div", { class: "prose", html: host.a.briefHtml })) : "",
      h("div", { class: "ec-grid" }, h("div", { class: "ec-parts" }, groups.map((g) => g.fs)), preview),
    );
    paint();
  };
  render();

  return {
    response(force) {
      const p = picks();
      if (!force && parts.some((part, i) => !part.multi && p[i].length !== 1)) return "Choose an option for every part of the email first.";
      if (!force && parts.some((part, i) => part.multi && p[i].length === 0)) return "Choose at least one option for each part that allows several.";
      return { picks: p };
    },
    reveal() {
      groups.forEach((g, pi) => {
        const part = parts[pi];
        let partOk = true;
        g.inputs.forEach(({ el, oi }) => {
          el.disabled = true;
          const o = part.options[oi];
          const label = el.closest("label")!;
          const why = label.querySelector<HTMLElement>(".ec-why")!;
          if (el.checked && o.correct) label.classList.add("is-right");
          else if (el.checked) { label.classList.add("is-wrong"); partOk = false; }
          else if (o.correct) { label.classList.add("is-missed"); partOk = false; }
          if (el.checked || o.correct) {
            why.hidden = false;
            why.textContent = `${o.correct ? (el.checked ? "Correct choice. " : "The better choice. ") : "Not the best choice. "}${o.why ?? ""}`;
          }
        });
        g.fs.classList.add(partOk ? "is-right" : "is-wrong");
      });
    },
    reset: render,
  };
}
