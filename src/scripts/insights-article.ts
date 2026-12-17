/** Article page enhancements: reading progress, table of contents highlight, process walk-through, exercises, sharing and reader analytics. */
import { beacon, initBriefingForms, initCopyLinks, landingInfo } from "./insights-common";
import { initExercises } from "./insights-exercise";
import { initDiagrams } from "./learn/diagrams";

const art = document.querySelector<HTMLElement>("[data-ins-slug]");
const body = document.querySelector<HTMLElement>("[data-article-body]");
const articleId = art?.dataset.insArticle; // absent on previews: nothing is recorded
const bar = document.querySelector<HTMLElement>("[data-progress-bar]");

initExercises();
initBriefingForms();
initCopyLinks();
initDiagrams(document);

// Reading progress (through the article body) and read-depth events.
let sent50 = false, sent90 = false;
function progress() {
  if (!body) return;
  const r = body.getBoundingClientRect();
  const total = r.height - window.innerHeight * 0.6;
  const p = total <= 0 ? 1 : Math.min(1, Math.max(0, -r.top / total));
  if (bar) bar.style.transform = `scaleX(${p})`;
  if (p >= 0.5 && !sent50) { sent50 = true; beacon("read_50", articleId); }
  if (p >= 0.9 && !sent90) { sent90 = true; beacon("read_90", articleId); }
}
let ticking = false;
window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { progress(); ticking = false; }); } }, { passive: true });
window.addEventListener("resize", progress);
progress();

// Table of contents: highlight the section being read.
const tocLinks = [...document.querySelectorAll<HTMLAnchorElement>("[data-toc-link]")];
if (tocLinks.length && "IntersectionObserver" in window) {
  const heads = tocLinks.map((a) => document.getElementById(a.dataset.tocLink!)).filter(Boolean) as HTMLElement[];
  const setActive = () => {
    let cur = heads[0];
    for (const h of heads) if (h.getBoundingClientRect().top < 140) cur = h;
    tocLinks.forEach((a) => {
      const on = a.dataset.tocLink === cur?.id;
      a.classList.toggle("is-active", on);
      if (on) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
    });
  };
  const io = new IntersectionObserver(setActive, { rootMargin: "-120px 0px -60% 0px" });
  heads.forEach((h) => io.observe(h));
  window.addEventListener("scroll", () => requestAnimationFrame(setActive), { passive: true });
  setActive();
}

// Process diagrams: optional step-by-step walk-through.
document.querySelectorAll<HTMLElement>("[data-process]").forEach((fig) => {
  const steps = [...fig.querySelectorAll<HTMLElement>(".pr-step")];
  const ctl = fig.querySelector<HTMLElement>("[data-process-ctl]");
  if (!ctl || steps.length < 3) return;
  ctl.hidden = false;
  let cur = -1;
  const prev = ctl.querySelector<HTMLButtonElement>("[data-process-prev]")!;
  const next = ctl.querySelector<HTMLButtonElement>("[data-process-next]")!;
  const paint = () => {
    fig.classList.toggle("is-walking", cur >= 0);
    steps.forEach((s, i) => { s.classList.toggle("is-current", i === cur); s.classList.toggle("is-past", cur >= 0 && i < cur); });
    prev.disabled = cur <= 0;
    next.textContent = cur < 0 ? "Walk through" : cur >= steps.length - 1 ? "Show all" : "Next step";
  };
  next.addEventListener("click", () => { cur = cur >= steps.length - 1 ? -1 : cur + 1; paint(); });
  prev.addEventListener("click", () => { cur = Math.max(0, cur - 1); paint(); });
  paint();
});

// Reader analytics (first-party): view, engaged time, link clicks.
if (articleId) {
  const li = landingInfo();
  beacon("view", articleId, { landing: li.landing, organic: li.organic, referrer: li.referrer });
  let engaged = 0, last = Date.now(), active = true, lastInput = Date.now();
  const tick = () => {
    const now = Date.now();
    if (active && document.visibilityState === "visible" && now - lastInput < 30_000) engaged += (now - last) / 1000;
    last = now;
  };
  ["scroll", "keydown", "pointermove", "pointerdown", "touchstart"].forEach((ev) => window.addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true }));
  setInterval(tick, 5000);
  let flushed = 0;
  const flush = () => {
    tick();
    const s = Math.round(engaged - flushed);
    if (s >= 2) { flushed += s; beacon("engaged", articleId, { seconds: s }); }
  };
  document.addEventListener("visibilitychange", () => { active = document.visibilityState === "visible"; if (!active) flush(); else last = Date.now(); });
  window.addEventListener("pagehide", flush);
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || !art?.contains(a) && !a.closest(".ins-related")) return;
    const href = a.getAttribute("href") ?? "";
    if (href.startsWith("#") || href.startsWith("mailto:")) return;
    beacon("link_click", articleId, { href: a.href });
  });
}
