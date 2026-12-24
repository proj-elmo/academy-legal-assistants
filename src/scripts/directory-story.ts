import { onVisible, reduced } from "./partnerships/util";

/**
 * Step sequences for the directory story (About page and /get-matched). Any element with
 * data-ds plays its steps in order by adding cumulative classes s1…sN and data-step="n".
 * Buttons with data-ds-go="n" inside the same figure jump to a step and stop the automatic
 * sequence; a data-ds-pause button pauses and resumes it. Without this script, or with reduced
 * motion, the composition shows its finished state (or data-ds-still) and nothing moves on its
 * own, although the step buttons still work.
 *
 * The directory illustration (data-dd) also moves to the next practice area on each loop.
 */
const still = reduced();

interface Person { name: string; initials: string; tier: "free" | "certified" | "active"; headline?: string; areas?: string[]; software?: string[] }
interface Scenario { area: string; url: string; before: Person[]; match: number[]; meta: string[]; sender: { name: string; firm: string }; requirement: string; message: string }
const TIER = { active: "Active ALA Certified", certified: "ALA Certified", free: "Registered" } as const;

function directoryFiller(root: HTMLElement) {
  const raw = root.querySelector<HTMLScriptElement>("[data-dd-json]")?.textContent;
  if (!raw) return null;
  const data = JSON.parse(raw) as { people: Scenario[] };
  let n = 0;
  const set = (sel: string, text: string) => root.querySelectorAll<HTMLElement>(sel).forEach((e) => { e.textContent = text; });
  return () => {
    n = (n + 1) % data.people.length;
    const s = data.people[n]!;
    const pick = s.before[s.match[0]!]!;
    set('[data-f="area"]', s.area);
    set('[data-f="url"]', s.url);
    root.querySelectorAll<HTMLElement>("[data-row]").forEach((row) => {
      const i = Number(row.dataset.row);
      const p = s.before[i];
      if (!p) return;
      row.className = `dd-row dd-t-${p.tier}${s.match.includes(i) ? " is-match" : ""}${i === s.match[0] ? " is-pick" : ""}`;
      const q = (k: string) => row.querySelector<HTMLElement>(`[data-r="${k}"]`)!;
      q("initials").textContent = p.initials;
      q("name").textContent = p.name;
      q("tier").textContent = TIER[p.tier];
      q("tier").className = `tag pro-tier pro-tier-${p.tier}`;
      q("headline").textContent = p.headline ?? "";
      q("meta").textContent = s.meta[i] ?? "";
      q("note").textContent = p.tier === "free" ? "Self-declared details. Nothing on this profile has been assessed." : "";
    });
    set('[data-p="initials"]', pick.initials);
    set('[data-p="name"]', pick.name);
    set('[data-p="first"]', pick.name.split(" ")[0]!);
    set('[data-p="headline"]', pick.headline ?? "");
    set('[data-p="meta"]', s.meta[s.match[0]!] ?? "");
    set('[data-p="tier"]', TIER[pick.tier]);
    const chips = root.querySelector<HTMLElement>('[data-p="chips"]');
    if (chips) chips.replaceChildren(...[...(pick.areas ?? []), ...(pick.software ?? [])].map((c) => { const i = document.createElement("i"); i.textContent = c; return i; }));
    set('[data-e="sender"]', s.sender.name);
    set('[data-e="firm"]', s.sender.firm);
    set('[data-e="requirement"]', s.requirement);
    set('[data-e="message"]', s.message);
  };
}

document.querySelectorAll<HTMLElement>("[data-ds]").forEach((root) => {
  const STEPS = Number(root.dataset.dsSteps) || 5;
  const HOLD = Number(root.dataset.dsHold) || 0;
  const STILL = Number(root.dataset.dsStill) || STEPS;
  // data-ds-from: the step a loop restarts at (0 shows the starting composition); data-ds-ms: a fixed time per step.
  const FROM = Number(root.dataset.dsFrom) || 0;
  const MS = Number(root.dataset.dsMs) || 0;
  const scope = root.closest("figure, section") ?? root;
  const goBtns = [...scope.querySelectorAll<HTMLButtonElement>("[data-ds-go]")];
  const pauseBtn = scope.querySelector<HTMLButtonElement>("[data-ds-pause]");
  const next = root.hasAttribute("data-dd") ? directoryFiller(root) : null;
  let step = STILL, timer = 0, paused = false, visible = false;

  const apply = () => {
    for (let i = 1; i <= STEPS; i++) root.classList.toggle(`s${i}`, step >= i);
    root.dataset.step = String(step);
    goBtns.forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.dsGo) === step)));
  };
  const setPaused = (p: boolean) => {
    paused = p;
    root.classList.toggle("is-paused", p);
    if (pauseBtn) {
      pauseBtn.setAttribute("aria-pressed", String(p));
      pauseBtn.textContent = p ? "Play animation" : "Pause animation";
    }
  };
  goBtns.forEach((b) => b.addEventListener("click", () => {
    window.clearTimeout(timer);
    if (!still) setPaused(true);
    step = Number(b.dataset.dsGo);
    apply();
  }));

  if (still) { apply(); return; }

  const delay = () => MS || (step === 0 ? 1100 : step === STEPS ? 4600 : step === HOLD ? 2600 : 1900);
  const tick = () => {
    if (paused || !visible) return;
    if (step >= STEPS) {
      step = FROM;
      next?.();
    } else step++;
    apply();
    timer = window.setTimeout(tick, delay());
  };
  root.classList.add("is-anim");
  step = FROM;
  apply();
  onVisible(root, () => {
    visible = true;
    timer = window.setTimeout(tick, 700);
    if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => {
      const was = visible;
      visible = !!e?.isIntersecting;
      if (visible && !was && !paused) { window.clearTimeout(timer); timer = window.setTimeout(tick, 500); }
    }).observe(root);
  }, 0.3);
  if (pauseBtn) {
    pauseBtn.hidden = false;
    pauseBtn.addEventListener("click", () => {
      setPaused(!paused);
      window.clearTimeout(timer);
      if (!paused) timer = window.setTimeout(tick, 300);
    });
  }
});

// ------------------------------------------------------------ what firms see at each status
document.querySelectorAll<HTMLElement>("[data-tiers]").forEach((root) => {
  const raw = root.querySelector<HTMLScriptElement>("[data-tiers-json]")?.textContent;
  if (!raw) return;
  const ent = JSON.parse(raw) as Record<string, string[]>;
  const btns = [...root.querySelectorAll<HTMLButtonElement>("[data-tier]")];
  const card = root.querySelector<HTMLElement>("[data-tier-card]");
  let auto = 0;
  const show = (tier: string) => {
    const f = new Set(ent[tier] ?? []);
    btns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tier === tier)));
    root.querySelectorAll<HTMLElement>("[data-feat]").forEach((e) => { e.hidden = !f.has(e.dataset.feat!); });
    root.querySelectorAll<HTMLElement>("[data-tier-tag]").forEach((e) => { e.hidden = e.dataset.tierTag !== tier; });
    root.querySelectorAll<HTMLElement>("[data-tier-note]").forEach((e) => { e.hidden = e.dataset.tierNote !== tier; });
    root.querySelectorAll<HTMLElement>("[data-tier-only]").forEach((e) => { e.hidden = e.dataset.tierOnly !== tier; });
    if (card) {
      card.dataset.tierCard = tier;
      if (!still) { card.classList.remove("is-swap"); void card.offsetWidth; card.classList.add("is-swap"); }
    }
  };
  btns.forEach((b) => b.addEventListener("click", () => { window.clearTimeout(auto); auto = -1; show(b.dataset.tier!); }));
  if (still) return;
  // Play the three statuses once, from Registered upwards, the first time the card is seen.
  show("free");
  onVisible(root, () => {
    const order = ["certified", "active"];
    const nextTier = () => {
      if (auto === -1) return;
      const t = order.shift();
      if (!t) return;
      show(t);
      auto = window.setTimeout(nextTier, 2200);
    };
    auto = window.setTimeout(nextTier, 1600);
  }, 0.45);
});
