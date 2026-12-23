import { scoreActivity } from "~/lib/engine/scoring";
import { announce, emitAttempted, h, lessonId, pct, postJson } from "./util";
import { match } from "./kinds/match";
import { sequence, prioritise } from "./kinds/order";
import { classify } from "./kinds/classify";
import { spotError } from "./kinds/spot-error";
import { compare } from "./kinds/compare";
import { fillBlank } from "./kinds/fill-blank";
import { branching } from "./kinds/branching";
import { emailCompose } from "./kinds/email-compose";
import { decisionTree } from "./kinds/decision-tree";

/**
 * Activity host. Each kind renders into `host.body` and exposes:
 *  - response(force): the response object in the format scoring.ts expects, or a message
 *    string when incomplete (force = true returns a partial response, e.g. when time runs out);
 *  - reveal(score): per-item feedback, locking inputs; reset(): reshuffle and unlock.
 * Self-driven kinds (branching, decision-tree) call host.finish(response) themselves.
 * The browser score is for instant feedback only; the server re-scores from the content.
 */
export interface Host {
  a: any;
  body: HTMLElement;
  finish(response: any): Promise<void>;
  setCheckable(on: boolean): void;
}
export interface KindApi {
  response(force?: boolean): any;
  reveal(score: number): void;
  reset(): void;
  selfSubmit?: boolean;
}
type Factory = (host: Host) => KindApi;

const KINDS: Record<string, Factory> = {
  match, sequence, prioritise, classify, "spot-error": spotError, compare, "fill-blank": fillBlank, branching, "email-compose": emailCompose, "decision-tree": decisionTree,
};

export function initActivities(root: ParentNode) {
  root.querySelectorAll<HTMLElement>("section.act[data-activity]").forEach((section) => {
    const json = section.querySelector<HTMLScriptElement>("[data-act-json]");
    const mount = section.querySelector<HTMLElement>("[data-act-mount]");
    if (!json || !mount) return;
    let a: any;
    try { a = JSON.parse(json.textContent || "{}"); } catch { return; }
    const factory = KINDS[a.kind];
    if (!factory) {
      mount.replaceChildren(h("p", { class: "notice" }, "This activity type is not available."));
      return;
    }
    mountActivity(section, mount, a, factory);
  });
}

function mountActivity(section: HTMLElement, mount: HTMLElement, a: any, factory: Factory) {
  const body = h("div", { class: "act-body" });
  const checkBtn = h("button", { class: "btn btn-sm", type: "button" }, "Check answers");
  const retryBtn = h("button", { class: "btn btn-outline btn-sm", type: "button", hidden: true }, "Try again");
  const msg = h("p", { class: "act-msg", "aria-live": "polite" });
  const result = h("div", { class: "act-result", hidden: true, tabindex: "-1" });
  const actions = h("div", { class: "act-actions" }, checkBtn, retryBtn, msg);
  let timerEl: HTMLElement | null = null;
  let timer = 0;
  let submitted = false;

  const showResult = async (response: any) => {
    const score = scoreActivity(a, response);
    submitted = true;
    stopTimer();
    const band = score >= 0.999 ? "full" : score >= 0.7 ? "pass" : "low";
    const verdict = band === "full" ? "Every item is correct. Read the explanations to see how each point applies in practice." : band === "pass" ? "Most items are correct. Read the explanation for each item marked below." : "Revision recommended. Read the explanation for each item, then try again.";
    result.className = `act-result act-${band}`;
    result.replaceChildren(
      h("div", { class: "act-score" },
        h("span", { class: "act-score-v" }, pct(score)),
        h("span", { class: "act-score-l" }, verdict),
      ),
      h("div", { class: "progress" }, h("span", { style: `width:${Math.round(score * 100)}%` })),
      ...(a.feedback ? [h("p", { class: "act-feedback" }, a.feedback)] : []),
      h("p", { class: "act-saved small muted", "data-saved": "" }, "Saving your result…"),
    );
    result.hidden = false;
    checkBtn.hidden = true;
    retryBtn.hidden = false;
    msg.textContent = "";
    announce(`Score ${pct(score)}. ${verdict}`);
    if (!api.selfSubmit) result.focus({ preventScroll: true });
    const saved = result.querySelector<HTMLElement>("[data-saved]")!;
    const r = await postJson<{ score: number; best: number; xp: number; achievements: { title: string }[] }>("/api/learn/activity", { lesson: lessonId(), activity: a.id, response });
    if (!r.ok) { saved.textContent = r.error ?? "Your result could not be saved."; saved.classList.add("act-err"); return; }
    saved.replaceChildren(
      `Result recorded. Best score ${pct(r.best)}.`,
      r.xp ? h("span", { class: "xp-chip" }, `+${r.xp} XP`) : "",
    );
    emitAttempted({ type: "activity", id: a.id, xp: r.xp, achievements: r.achievements });
  };

  const host: Host = {
    a, body,
    finish: async (response) => {
      retryBtn.hidden = false;
      await showResult(response);
    },
    setCheckable: (on) => { checkBtn.disabled = !on; },
  };
  const api = factory(host);
  if (api.selfSubmit) checkBtn.hidden = true;

  checkBtn.addEventListener("click", () => {
    const r = api.response(false);
    if (typeof r === "string") { msg.textContent = r; return; }
    api.reveal(scoreActivity(a, r));
    retryBtn.hidden = false;
    void showResult(r);
  });
  retryBtn.addEventListener("click", () => {
    submitted = false;
    result.hidden = true;
    retryBtn.hidden = true;
    checkBtn.hidden = !!api.selfSubmit;
    msg.textContent = "";
    api.reset();
    if (a.timeLimitSeconds && !untimed) startTimer();
    (body.querySelector<HTMLElement>("button, select, input") ?? body).focus();
  });

  // ------------------------------------------------ optional timed challenge
  const limit = Number(a.timeLimitSeconds) || 0;
  let untimed = false;
  const stopTimer = () => { window.clearInterval(timer); timer = 0; timerEl?.classList.remove("is-low"); };
  const startTimer = () => {
    if (!limit || !timerEl) return;
    let left = limit;
    const paint = () => {
      const m = Math.floor(left / 60), s = left % 60;
      timerEl!.textContent = `Time left ${m}:${String(s).padStart(2, "0")}`;
      timerEl!.classList.toggle("is-low", left <= 15);
    };
    paint();
    window.clearInterval(timer);
    timer = window.setInterval(() => {
      left--;
      paint();
      if (left === 30) announce("30 seconds left");
      if (left <= 0) {
        stopTimer();
        timerEl!.textContent = "Time is up";
        if (submitted) return;
        const r = api.response(true);
        api.reveal(scoreActivity(a, r));
        retryBtn.hidden = false;
        void showResult(r);
      }
    }, 1000);
  };

  if (limit) {
    timerEl = h("span", { class: "act-timer", role: "timer", "aria-live": "off" });
    const untimedBox = h("input", { type: "checkbox", id: `${a.id}-untimed` }) as HTMLInputElement;
    const start = h("div", { class: "act-start" },
      h("p", {}, `This is a timed exercise. You have ${Math.round(limit / 6) / 10} minutes once you start. The time limit reflects the pace of a busy department, but only your score is recorded.`),
      h("label", { class: "check", for: `${a.id}-untimed` }, untimedBox, h("span", {}, "Turn off the time limit (for accessibility reasons, or if you prefer to work without one)")),
      h("button", {
        class: "btn btn-sm", type: "button",
        onclick: () => {
          untimed = untimedBox.checked;
          start.remove();
          wrap.hidden = false;
          if (!untimed) { actions.prepend(timerEl!); startTimer(); }
          (body.querySelector<HTMLElement>("button, select, input") ?? body).focus();
        },
      }, "Start the exercise"),
    );
    const wrap = h("div", { hidden: true }, body, actions, result);
    mount.replaceChildren(start, wrap);
  } else {
    mount.replaceChildren(body, actions, result);
  }
  section.classList.add("is-ready");
}
