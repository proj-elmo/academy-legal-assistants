/**
 * Affiliate application form: inline validation before submit, mirroring validateApplication on the
 * server (which remains authoritative). Errors are written into each field's message slot and linked
 * with aria-describedby; focus moves to the first invalid field.
 */
const form = document.querySelector<HTMLFormElement>("[data-af-apply]");

if (form) {
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
  const val = (name: string) => (field(name)?.value ?? "").trim();
  const checked = (name: string) => !!(field(name) as HTMLInputElement | null)?.checked;

  const rules: [string, () => string | null][] = [
    ["name", () => (val("name").length < 2 ? "Enter your full name." : null)],
    ["email", () => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val("email")) ? null : "Enter a valid email address.")],
    ["country", () => (val("country") ? null : "Choose your country of residence.")],
    ["website", () => (!val("website") && !val("channel") ? "Give a website or your main promotional channel." : null)],
    ["audienceType", () => (val("audienceType") ? null : "Choose the type of audience you reach.")],
    ["methods", () => (val("methods").length < 10 ? "Briefly describe how you intend to promote the Academy." : null)],
    ["acceptTerms", () => (checked("acceptTerms") ? null : "You must accept the affiliate terms to apply.")],
  ];

  const show = (name: string, msg: string | null) => {
    const el = field(name);
    const slot = form.querySelector<HTMLElement>(`[data-err="${name}"]`);
    if (!el || !slot) return;
    slot.textContent = msg ?? "";
    const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((x) => x && x !== slot.id);
    if (msg) { el.setAttribute("aria-invalid", "true"); ids.push(slot.id); } else el.removeAttribute("aria-invalid");
    if (ids.length) el.setAttribute("aria-describedby", ids.join(" ")); else el.removeAttribute("aria-describedby");
  };

  const check = (name: string) => { const r = rules.find(([n]) => n === name); if (r) show(name, r[1]()); };

  // Re-check a field once the person leaves it, and clear its error as soon as it becomes valid.
  form.addEventListener("focusout", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name && t.value) check(t.name);
    if (t.name === "channel") check("website");
  });
  form.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.getAttribute("aria-invalid") === "true") check(t.name);
    if (t.name === "channel" && field("website")?.getAttribute("aria-invalid")) check("website");
  });
  form.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.type === "checkbox" || t.tagName === "SELECT") check(t.name);
  });

  form.addEventListener("submit", (e) => {
    let first: string | null = null;
    for (const [name, rule] of rules) {
      const msg = rule();
      show(name, msg);
      if (msg && !first) first = name;
    }
    const banner = form.querySelector<HTMLElement>("[data-form-error]");
    if (first) {
      e.preventDefault();
      if (banner) { banner.textContent = "Please correct the highlighted fields."; banner.hidden = false; }
      field(first)?.focus();
      return;
    }
    if (banner) banner.hidden = true;
    const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); }
  });
  // Returning with the back button restores the page from cache: make the button usable again.
  window.addEventListener("pageshow", () => {
    const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (btn) { btn.disabled = false; btn.removeAttribute("aria-busy"); }
  });
}
