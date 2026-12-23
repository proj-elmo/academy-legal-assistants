/**
 * Affiliate dashboard behaviour (progressive enhancement: every form also works without JavaScript).
 * - [data-copy="<element id>"] or [data-copy-text="..."] copies to the clipboard and announces it.
 * - [data-link-builder] builds a referral URL live from a destination and campaign.
 * - form[data-af-api] posts JSON to its action and reloads (or shows the error) instead of a full form post.
 * - [data-res-filter] filters the resource library by category, channel and size.
 */

const live = (() => {
  let el = document.getElementById("af-live");
  if (!el) {
    el = document.createElement("p");
    el.id = "af-live";
    el.className = "sr-only";
    el.setAttribute("aria-live", "polite");
    document.body.append(el);
  }
  return el;
})();
const announce = (m: string) => { live.textContent = ""; window.setTimeout(() => { live.textContent = m; }, 30); };

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.append(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
}

document.addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-copy],[data-copy-text]");
  if (!b) return;
  let text = b.dataset.copyText ?? "";
  if (b.dataset.copy) {
    const src = document.getElementById(b.dataset.copy) as HTMLInputElement | HTMLTextAreaElement | HTMLElement | null;
    text = src ? ("value" in src ? src.value : src.textContent ?? "") : "";
  }
  if (!text) return;
  try {
    await copyText(text);
    const was = b.dataset.label ?? b.textContent ?? "Copy";
    b.dataset.label = was;
    b.textContent = "Copied";
    b.classList.add("is-copied");
    announce("Copied to the clipboard");
    window.setTimeout(() => { b.textContent = was; b.classList.remove("is-copied"); }, 1800);
  } catch {
    announce("Copy failed: select the text and copy it manually");
  }
});

// ------------------------------------------------------------------ link builder
for (const host of document.querySelectorAll<HTMLElement>("[data-link-builder]")) {
  const base = host.dataset.base ?? "";
  const dest = host.querySelector<HTMLSelectElement>("[data-lb-dest]");
  const camp = host.querySelector<HTMLInputElement>("[data-lb-campaign]");
  const out = host.querySelector<HTMLInputElement>("[data-lb-out]");
  const clean = (c: string) => c.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const update = () => {
    if (!out) return;
    const u = new URL(base);
    const d = dest?.value ?? "/";
    if (d && d !== "/") u.searchParams.set("to", d);
    const c = clean(camp?.value ?? "");
    if (c) u.searchParams.set("c", c);
    out.value = u.toString();
  };
  dest?.addEventListener("change", update);
  camp?.addEventListener("input", update);
  update();
}

// ------------------------------------------------------------------ JSON forms
for (const form of document.querySelectorAll<HTMLFormElement>("form[data-af-api]")) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = form.querySelector<HTMLElement>("[data-af-error]");
    const btn = (e as SubmitEvent).submitter as HTMLButtonElement | null;
    const data: Record<string, unknown> = {};
    new FormData(form).forEach((v, k) => { data[k] = v; });
    for (const cb of form.querySelectorAll<HTMLInputElement>("input[type=checkbox][name]")) data[cb.name] = cb.checked;
    if (btn?.name) data[btn.name] = btn.value;
    if (btn) btn.disabled = true;
    if (err) err.textContent = "";
    try {
      const r = await fetch(form.getAttribute("action") ?? location.pathname, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(data) });
      const j = await r.json().catch(() => ({ ok: false, error: "The request could not be completed. Try again." }));
      if (!r.ok || j.ok === false) throw new Error(j.error || "The request could not be completed. Try again.");
      const next = form.dataset.afNext;
      if (next === "stay") {
        announce(j.message || "Saved");
        if (err) { err.textContent = j.message || "Saved"; err.classList.add("is-ok"); }
        if (btn) btn.disabled = false;
      } else {
        window.location.assign(next || window.location.pathname + window.location.search);
      }
    } catch (x) {
      if (err) { err.classList.remove("is-ok"); err.textContent = (x as Error).message; }
      announce((x as Error).message);
      if (btn) btn.disabled = false;
    }
  });
}

// ------------------------------------------------------------------ resource filters
const lib = document.querySelector<HTMLElement>("[data-res-filter]");
if (lib) {
  const chips = [...lib.querySelectorAll<HTMLButtonElement>("[data-res-cat]")];
  const channel = lib.querySelector<HTMLSelectElement>("[data-res-channel]");
  const size = lib.querySelector<HTMLSelectElement>("[data-res-size]");
  const items = [...document.querySelectorAll<HTMLElement>("[data-res]")];
  const groups = [...document.querySelectorAll<HTMLElement>("[data-res-group]")];
  const count = lib.querySelector<HTMLElement>("[data-res-count]");
  let cat = "";
  const apply = () => {
    let n = 0;
    for (const it of items) {
      const ok = (!cat || it.dataset.cat === cat) && (!channel?.value || it.dataset.channel === channel.value) && (!size?.value || it.dataset.size === size.value);
      it.hidden = !ok;
      if (ok) n++;
    }
    for (const g of groups) g.hidden = ![...g.querySelectorAll<HTMLElement>("[data-res]")].some((x) => !x.hidden);
    if (count) count.textContent = `${n} ${n === 1 ? "resource" : "resources"} shown`;
  };
  chips.forEach((c) => c.addEventListener("click", () => {
    cat = c.dataset.resCat ?? "";
    chips.forEach((x) => x.setAttribute("aria-pressed", String(x === c)));
    apply();
  }));
  channel?.addEventListener("change", apply);
  size?.addEventListener("change", apply);
}

for (const b of document.querySelectorAll<HTMLButtonElement>("[data-print]")) b.addEventListener("click", () => window.print());
