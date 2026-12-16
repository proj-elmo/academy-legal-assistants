import { announce, h } from "../util";
import type { Host, KindApi } from "../activities";

interface QNode { text: string; options: { label: string; next: string }[] }
interface ONode { outcome: string; tone?: "ok" | "caution" | "escalate" }
type DNode = QNode | ONode;
const isOutcome = (n: DNode | undefined): n is ONode => !!n && "outcome" in n;
const TONE: Record<string, string> = { ok: "Proceed", caution: "Proceed with care", escalate: "Escalate to your supervisor" };

/**
 * decision-tree → { outcomes: string[] } (outcome node reached for each practice scenario),
 * or { explored: true } when the tree has no scenarios.
 */
export function decisionTree(host: Host): KindApi {
  const nodes: Record<string, DNode> = host.a.nodes ?? {};
  const start: string = host.a.start;
  const scenarios: { text: string; expected: string }[] = host.a.scenarios ?? [];
  let outcomes: string[] = [];

  /** A walker renders the tree one question at a time with a breadcrumb trail and Back. */
  const walker = (onOutcome: (id: string) => void, label: string) => {
    const wrap = h("div", { class: "dt-walk", role: "group", "aria-label": label });
    let trail: { id: string; choice: string }[] = [];
    const paint = (id: string, focus = true) => {
      const n = nodes[id];
      const crumbs = trail.length
        ? h("ol", { class: "dt-trail", "aria-label": "Your answers so far" }, trail.map((t) => h("li", {}, h("span", {}, (nodes[t.id] as QNode).text), h("strong", {}, t.choice))))
        : "";
      if (isOutcome(n)) {
        const card = h("div", { class: `dt-outcome tone-${n.tone ?? "ok"}`, tabindex: "-1" },
          h("span", { class: "dt-tone" }, TONE[n.tone ?? "ok"] ?? "Outcome"),
          h("p", {}, n.outcome),
        );
        wrap.replaceChildren(crumbs, card);
        if (focus) card.focus();
        announce(`${TONE[n.tone ?? "ok"]}. ${n.outcome}`);
        onOutcome(id);
        return;
      }
      if (!n) return;
      const qEl = h("p", { class: "dt-q", tabindex: "-1" }, n.text);
      wrap.replaceChildren(
        crumbs,
        h("div", { class: "dt-node" },
          qEl,
          h("div", { class: "dt-opts" },
            n.options.map((o) => h("button", { type: "button", class: "btn btn-outline btn-sm", onclick: () => { trail.push({ id, choice: o.label }); paint(o.next); } }, o.label)),
            trail.length ? h("button", { type: "button", class: "btn btn-ghost btn-sm", onclick: () => { const last = trail.pop()!; paint(last.id); } }, "← Back") : "",
          ),
        ),
      );
      if (focus) qEl.focus();
    };
    const restart = (focus = false) => { trail = []; paint(start, focus); };
    restart(false);
    return { el: wrap, restart };
  };

  const render = () => {
    outcomes = [];
    if (!scenarios.length) {
      const w = walker(() => void host.finish({ explored: true }), "Decision tree");
      host.body.replaceChildren(h("p", { class: "act-sub" }, "Work through the questions"), w.el);
      return;
    }
    // 1) free exploration, 2) test each scenario against the tree.
    let explorer: ReturnType<typeof walker>;
    explorer = walker(() => {
      explorerFoot.replaceChildren(h("button", { type: "button", class: "btn btn-ghost btn-sm", onclick: () => { explorer.restart(true); explorerFoot.replaceChildren(); } }, "↺ Start the tree again"));
    }, "Explore the decision tree");
    const explorerFoot = h("div", { class: "dt-foot" });
    const testArea = h("div", { class: "dt-test" });
    host.body.replaceChildren(
      h("details", { class: "dt-explore" }, h("summary", {}, "Explore the tree freely (optional)"), explorer.el, explorerFoot),
      h("p", { class: "act-sub" }, `Test the tree: ${scenarios.length} practice scenarios`),
      testArea,
    );
    const runScenario = (i: number, focus: boolean) => {
      const s = scenarios[i];
      const fb = h("div", { class: "dt-sfb", "aria-live": "polite" });
      const w = walker((reached) => {
        outcomes[i] = reached;
        const ok = reached === s.expected;
        const exp = nodes[s.expected] as ONode | undefined;
        fb.replaceChildren(
          h("p", { class: ok ? "dt-ok" : "dt-bad" }, h("strong", {}, ok ? "Correct outcome." : "Not the expected outcome."), ok || !exp ? "" : ` The tree should lead to: ${exp.outcome}`),
          i < scenarios.length - 1
            ? h("button", { type: "button", class: "btn btn-sm", onclick: () => runScenario(i + 1, true) }, "Next scenario")
            : h("p", { class: "small muted" }, "All scenarios tested."),
        );
        if (i === scenarios.length - 1) void host.finish({ outcomes: [...outcomes] });
      }, `Scenario ${i + 1}`);
      const head = h("p", { class: "dt-scn", tabindex: "-1" }, h("span", { class: "dt-scn-n" }, `Scenario ${i + 1} of ${scenarios.length}`), s.text);
      testArea.replaceChildren(head, w.el, fb);
      if (focus) head.focus();
    };
    runScenario(0, false);
  };
  render();

  return { selfSubmit: true, response: () => (scenarios.length ? { outcomes: [...outcomes] } : { explored: true }), reveal() {}, reset: render };
}
