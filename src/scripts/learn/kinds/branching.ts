import { announce, h, shuffledIndexes } from "../util";
import type { Host, KindApi } from "../activities";

interface Choice { text: string; next: string; score: number; feedback?: string }
interface BNode { speaker?: string; text: string; choices?: Choice[]; end?: boolean }

/** branching → { path: number[] } (model choice indexes taken from the start node). */
export function branching(host: Host): KindApi {
  const nodes: Record<string, BNode> = host.a.nodes ?? {};
  const start: string = host.a.start;
  let path: number[] = [];
  const log = h("ol", { class: "br-log", "aria-label": "Conversation so far" });
  const stage = h("div", { class: "br-stage" });

  const showNode = (id: string, focus: boolean) => {
    const n = nodes[id];
    if (!n) return;
    const turn = h("li", { class: `br-turn ${n.end ? "br-end" : "br-them"}` },
      n.end ? h("span", { class: "br-who" }, "Outcome") : h("span", { class: "br-who" }, n.speaker ?? "Scenario"),
      h("p", { tabindex: "-1" }, n.text),
    );
    log.append(turn);
    if (focus) (turn.querySelector("p") as HTMLElement).focus({ preventScroll: false });
    if (n.end || !n.choices?.length) {
      stage.replaceChildren();
      void host.finish({ path: [...path] });
      return;
    }
    const order = shuffledIndexes(n.choices.length);
    stage.replaceChildren(
      h("p", { class: "act-sub", id: `${host.a.id}-q-${path.length}` }, "How do you respond?"),
      h("div", { class: "br-choices", role: "group", "aria-labelledby": `${host.a.id}-q-${path.length}` },
        order.map((ci) => h("button", { type: "button", class: "br-choice", onclick: () => choose(id, ci) }, n.choices![ci].text)),
      ),
    );
  };
  const choose = (id: string, ci: number) => {
    const c = nodes[id].choices![ci];
    path.push(ci);
    const best = Math.max(...nodes[id].choices!.map((x) => x.score));
    const tone = c.score >= best ? "good" : c.score > 0 ? "part" : "poor";
    const toneLabel = tone === "good" ? "Strong response" : tone === "part" ? "Partly effective" : "Risky response";
    log.append(h("li", { class: "br-turn br-you" },
      h("span", { class: "br-who" }, "You"),
      h("p", {}, c.text),
      c.feedback ? h("p", { class: `br-fb br-${tone}` }, h("strong", {}, `${toneLabel}. `), c.feedback) : "",
    ));
    announce(`${toneLabel}. ${c.feedback ?? ""}`);
    showNode(c.next, true);
  };
  const render = () => {
    path = [];
    log.replaceChildren();
    showNode(start, false);
  };
  host.body.replaceChildren(log, stage);
  render();

  return { selfSubmit: true, response: () => ({ path: [...path] }), reveal() {}, reset: render };
}
