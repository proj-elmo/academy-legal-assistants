/**
 * Live filtering for the Insights library. The form is a plain GET form; with JavaScript, changes
 * fetch /api/insights/search and swap the results region in place, and the URL is updated with
 * history.replaceState so it stays shareable. Links inside the results (chips, pagination) are
 * handled the same way.
 */
export function initLibrary() {
  const root = document.querySelector<HTMLElement>("[data-library]");
  const form = root?.querySelector<HTMLFormElement>("[data-lib-form]");
  const results = root?.querySelector<HTMLElement>("[data-lib-results]");
  if (!root || !form || !results) return;
  root.classList.add("is-live");
  let ctrl: AbortController | null = null;
  let timer = 0;

  const paramsFromForm = (): URLSearchParams => {
    const p = new URLSearchParams();
    const fd = new FormData(form);
    for (const [k, v] of fd.entries()) { const s = String(v).trim(); if (s) p.append(k, s); }
    return p;
  };
  const syncForm = (p: URLSearchParams) => {
    const q = form.querySelector<HTMLInputElement>("[name=q]");
    if (q && document.activeElement !== q) q.value = p.get("q") ?? "";
    form.querySelectorAll<HTMLSelectElement>("select").forEach((s) => { s.value = p.get(s.name) ?? ""; });
    const tags = new Set(p.getAll("tag"));
    form.querySelectorAll<HTMLInputElement>("input[name=tag]").forEach((c) => { c.checked = tags.has(c.value); });
    const rel = form.querySelector<HTMLOptionElement>("select[name=sort] option[value=relevance]");
    if (rel) rel.disabled = !p.get("q");
  };

  async function load(p: URLSearchParams, opts: { scroll?: boolean } = {}) {
    ctrl?.abort();
    ctrl = new AbortController();
    results!.setAttribute("aria-busy", "true");
    root!.classList.add("is-loading");
    try {
      const r = await fetch(`/api/insights/search?${p.toString()}`, { signal: ctrl.signal, headers: { accept: "application/json" } });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { html: string; url: string };
      results!.innerHTML = j.html;
      history.replaceState(null, "", `${j.url}#library`);
      syncForm(new URLSearchParams(j.url.split("?")[1] ?? ""));
      if (opts.scroll) root!.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      // Fall back to a normal page load.
      location.href = `/insights?${p.toString()}#library`;
    } finally {
      results!.setAttribute("aria-busy", "false");
      root!.classList.remove("is-loading");
    }
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); load(paramsFromForm()); });
  form.addEventListener("change", (e) => {
    if ((e.target as HTMLElement).matches("input[type=search]")) return;
    load(paramsFromForm());
  });
  form.querySelector<HTMLInputElement>("input[type=search]")?.addEventListener("input", () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => load(paramsFromForm()), 350);
  });
  root.addEventListener("click", (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>("a[data-lib-link]");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const u = new URL(a.href);
    syncForm(u.searchParams);
    load(u.searchParams, { scroll: !!a.closest(".ins-pagination") });
  });
}
