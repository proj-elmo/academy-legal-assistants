import { postJson } from "./util";

/** Partnership enquiry form: client-side checks mirror the server, which re-validates everything. */
const form = document.querySelector<HTMLFormElement>("[data-enq]");
if (form) {
  const ok = document.querySelector<HTMLElement>("[data-enq-ok]")!;
  const errBox = form.querySelector<HTMLElement>("[data-enq-error]")!;
  const submit = form.querySelector<HTMLButtonElement>("[data-enq-submit]")!;
  const fieldFor: Record<string, string> = { org: "pe-org", website: "pe-web", name: "pe-name", email: "pe-email", type: "pe-type", size: "pe-size", coverage: "pe-cov" };
  const clear = () => {
    errBox.hidden = true;
    form.querySelectorAll<HTMLElement>("[data-err]").forEach((e) => { e.hidden = true; e.textContent = ""; });
    form.querySelectorAll("[aria-invalid]").forEach((e) => { e.removeAttribute("aria-invalid"); e.removeAttribute("aria-describedby"); });
  };
  const show = (errors: Record<string, string>, summary?: string) => {
    let first: HTMLElement | null = null;
    for (const [k, msg] of Object.entries(errors)) {
      const p = form.querySelector<HTMLElement>(`[data-err="${k}"]`);
      if (p) { p.textContent = msg; p.hidden = false; }
      const input = k === "models" ? form.querySelector<HTMLInputElement>('input[name="models"]') : document.getElementById(fieldFor[k] ?? "");
      if (input) {
        if (k !== "models") { input.setAttribute("aria-invalid", "true"); input.setAttribute("aria-describedby", p?.id ?? ""); }
        first ??= input as HTMLElement;
      }
    }
    const n = Object.keys(errors).length;
    errBox.textContent = summary ?? `Please check ${n === 1 ? "one field" : `${n} fields`} below.`;
    errBox.hidden = false;
    (first ?? errBox).focus();
  };
  const val = (n: string) => String((form.elements.namedItem(n) as HTMLInputElement | null)?.value ?? "").trim();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clear();
    const errors: Record<string, string> = {};
    if (val("org").length < 2) errors.org = "Enter your organisation's name.";
    if (val("name").length < 2) errors.name = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(val("email"))) errors.email = "Enter a valid email address so we can reply.";
    if (!val("type")) errors.type = "Choose the type of organisation.";
    if (!val("size")) errors.size = "Choose an approximate audience size.";
    if (!val("coverage")) errors.coverage = "Choose your geographic coverage.";
    const models = [...form.querySelectorAll<HTMLInputElement>('input[name="models"]:checked')].map((i) => i.value);
    if (!models.length) errors.models = "Choose at least one partnership model, or “Not sure yet”.";
    if (Object.keys(errors).length) { show(errors); return; }

    const data: Record<string, unknown> = { org: val("org"), website: val("website"), name: val("name"), title: val("title"), email: val("email"), type: val("type"), size: val("size"), coverage: val("coverage"), models, message: val("message"), fax: val("fax") };
    const ts = form.querySelector<HTMLInputElement>('[name="cf-turnstile-response"]');
    if (ts) data["cf-turnstile-response"] = ts.value;
    submit.disabled = true;
    submit.setAttribute("aria-busy", "true");
    const r = await postJson<{ errors?: Record<string, string> }>("/api/partners/enquiry", data);
    submit.disabled = false;
    submit.removeAttribute("aria-busy");
    if (!r.ok) { if (r.errors && Object.keys(r.errors).length) show(r.errors, r.error); else { errBox.textContent = r.error ?? "Your enquiry could not be sent. Please try again."; errBox.hidden = false; errBox.focus(); } return; }
    form.hidden = true;
    ok.hidden = false;
    ok.focus();
  });
}
