/**
 * Campaign landing page behaviour. Progressive: without this script every section is readable,
 * links work and the directory shows its first profile.
 *
 * - Interaction beacons (CTA clicks, pricing seen, directory and demo use) go to /api/campaign/event
 *   with the campaign context only. No personal data and nothing typed on the page is sent.
 * - The directory explorer filters fictional profiles in the browser.
 * - The profile preview updates as the visitor types; what they type stays in the page.
 */
const root = document.querySelector<HTMLElement>("[data-cw]");
const cx = root?.dataset.cw ?? "";
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const sent = new Set<string>();

function beacon(event: string) {
  if (!cx || sent.has(event)) return;
  sent.add(event);
  const body = JSON.stringify({ cx, event });
  try {
    if (navigator.sendBeacon && navigator.sendBeacon("/api/campaign/event", new Blob([body], { type: "application/json" }))) return;
  } catch { /* fall back to fetch */ }
  fetch("/api/campaign/event", { method: "POST", headers: { "content-type": "application/json" }, body, credentials: "same-origin", keepalive: true }).catch(() => {});
}

if (root) {
  // ------------------------------------------------------------ CTA clicks and section views
  root.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>("[data-cw-track]");
    if (a?.dataset.cwTrack) beacon(a.dataset.cwTrack);
  });
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) { beacon((en.target as HTMLElement).dataset.cwSeen!); io.unobserve(en.target); }
    }, { threshold: 0.3 });
    root.querySelectorAll<HTMLElement>("[data-cw-seen]").forEach((el) => io.observe(el));
  }
  root.querySelector("[data-demo]")?.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("button")) beacon("demo_used"); });

  // ------------------------------------------------------------ sticky CTA on small screens, once the hero has scrolled away
  const sticky = root.querySelector<HTMLElement>("[data-cw-sticky]");
  const hero = root.querySelector<HTMLElement>(".cw-hero");
  const closing = root.querySelector<HTMLElement>(".cw-closing");
  if (sticky && hero && "IntersectionObserver" in window) {
    let heroOut = false, closingIn = false;
    const paint = () => { sticky.hidden = !(heroOut && !closingIn); };
    new IntersectionObserver(([en]) => { heroOut = !en!.isIntersecting; paint(); }, { threshold: 0 }).observe(hero);
    if (closing) new IntersectionObserver(([en]) => { closingIn = en!.isIntersecting; paint(); }, { threshold: 0 }).observe(closing);
  }

  // ------------------------------------------------------------ directory explorer
  const dx = root.querySelector<HTMLElement>("[data-dx]");
  if (dx) {
    type P = { n: string; t: "free" | "certified" | "active"; a: string[]; v: string };
    const people = JSON.parse(dx.querySelector("[data-dx-json]")?.textContent || "[]") as P[];
    const area = dx.querySelector<HTMLSelectElement>("[data-dx-area]")!;
    const avail = dx.querySelector<HTMLSelectElement>("[data-dx-avail]")!;
    const count = dx.querySelector<HTMLElement>("[data-dx-count]")!;
    const empty = dx.querySelector<HTMLElement>("[data-dx-empty]")!;
    const rows = [...dx.querySelectorAll<HTMLElement>("[data-dx-row]")];
    const openers = [...dx.querySelectorAll<HTMLButtonElement>("[data-dx-open]")];
    const cards = [...dx.querySelectorAll<HTMLElement>("[data-dx-card]")];
    const open = (i: number) => {
      cards.forEach((c, k) => (c.hidden = k !== i));
      openers.forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
      if (!reduced) cards[i]?.animate?.([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "cubic-bezier(.2,.7,.2,1)" });
    };
    const apply = () => {
      const st = dx.querySelector<HTMLInputElement>("[data-dx-status]:checked")?.value ?? "";
      let shown = 0, firstShown = -1;
      people.forEach((p, i) => {
        const ok = (!st || (st === "certified" ? p.t !== "free" : p.t === "active"))
          && (!area.value || (p.t !== "free" && p.a.includes(area.value)))
          && (!avail.value || (p.t !== "free" && p.v === avail.value));
        rows[i]!.hidden = !ok;
        if (ok) { shown++; if (firstShown < 0) firstShown = i; }
      });
      count.innerHTML = `<b>${shown}</b> ${shown === 1 ? "professional matches" : "professionals match"} your search`;
      empty.hidden = shown > 0;
      const current = openers.findIndex((b) => b.getAttribute("aria-pressed") === "true");
      if (firstShown >= 0 && (current < 0 || rows[current]!.hidden)) open(firstShown);
      beacon("directory_used");
    };
    dx.querySelector("form")?.addEventListener("submit", (e) => e.preventDefault());
    [area, avail].forEach((s) => s.addEventListener("change", apply));
    dx.querySelectorAll("[data-dx-status]").forEach((r) => r.addEventListener("change", apply));
    openers.forEach((b, i) => b.addEventListener("click", () => { open(i); beacon("directory_used"); if (window.innerWidth < 900) dx.querySelector("#dx-profile")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" }); }));
    dx.querySelectorAll<HTMLButtonElement>("[data-dx-enquire]").forEach((b) => b.addEventListener("click", () => {
      const note = b.parentElement?.querySelector<HTMLElement>("[data-dx-enq-note]");
      if (note) note.hidden = false;
    }));
  }

  // ------------------------------------------------------------ profile preview
  const pc = root.querySelector<HTMLElement>("[data-pc]");
  if (pc) {
    const name = pc.querySelector<HTMLInputElement>("[data-pc-name]")!;
    const years = pc.querySelector<HTMLInputElement>("[data-pc-years]")!;
    const area = pc.querySelector<HTMLSelectElement>("[data-pc-area]")!;
    const set = (sel: string, v: string) => pc.querySelectorAll<HTMLElement>(sel).forEach((el) => (el.textContent = v));
    const paint = () => {
      const n = name.value.trim().slice(0, 60) || "Your name";
      set("[data-pc-display]", n);
      set("[data-pc-initials]", (n.match(/\b\p{L}/gu) ?? ["Y"]).slice(0, 2).join("").toUpperCase());
      const y = Math.max(0, Math.min(60, Math.round(Number(years.value) || 0)));
      set("[data-pc-y]", String(y));
      set("[data-pc-area-t]", area.value);
      set("[data-pc-area-c]", area.value);
      set("[data-pc-area-l]", area.value.toLowerCase());
      set("[data-pc-area-l2]", area.value.toLowerCase());
    };
    pc.querySelector("form")?.addEventListener("submit", (e) => e.preventDefault());
    [name, years].forEach((el) => el.addEventListener("input", paint));
    area.addEventListener("change", paint);
    [name, years, area].forEach((el) => el.addEventListener("change", () => beacon("profile_preview"), { once: true }));
  }
}
