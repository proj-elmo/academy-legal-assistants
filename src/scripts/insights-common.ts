/** Shared client helpers for ALA Insights pages: analytics beacons, ALA Briefing sign-up, copy-link buttons. */

const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|ecosia|baidu|yandex|qwant|startpage|brave|search\.aol|ask)\./i;

/** Send an Insights analytics event (first-party; ignored for previews and bots on the server). */
export function beacon(name: string, articleId: string | undefined, props: Record<string, unknown> = {}) {
  if (!articleId) return;
  const body = JSON.stringify({ name, articleId, ...props });
  try {
    if (navigator.sendBeacon && navigator.sendBeacon("/api/insights/event", new Blob([body], { type: "application/json" }))) return;
  } catch { /* fall through */ }
  fetch("/api/insights/event", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
}

/** Whether this is the first page of the browser session, and whether it arrived from a search engine. */
export function landingInfo(): { landing: boolean; organic: boolean; referrer: string | null } {
  let landing = false;
  try {
    landing = !sessionStorage.getItem("ala_ins_seen");
    sessionStorage.setItem("ala_ins_seen", "1");
  } catch { /* storage unavailable */ }
  let host = "", external: string | null = null;
  try {
    if (document.referrer) {
      const u = new URL(document.referrer);
      if (u.origin !== location.origin) { host = u.hostname; external = u.origin + u.pathname; landing = true; }
    }
  } catch { /* ignore */ }
  return { landing, organic: landing && SEARCH.test(host + "."), referrer: external };
}

export function initBriefingForms(root: ParentNode = document) {
  root.querySelectorAll<HTMLFormElement>("[data-briefing-form]").forEach((form) => {
    const status = form.querySelector<HTMLElement>("[data-briefing-status]")!;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const email = String(fd.get("email") ?? "").trim();
      const consent = !!fd.get("consent");
      status.classList.remove("is-ok", "is-bad");
      if (!email || !/^\S+@\S+\.\S+$/.test(email)) { status.textContent = "Enter a valid email address."; status.classList.add("is-bad"); form.querySelector<HTMLInputElement>("input[type=email]")?.focus(); return; }
      if (!consent) { status.textContent = "Tick the box to confirm you would like to receive ALA Briefing."; status.classList.add("is-bad"); return; }
      const body: Record<string, unknown> = { email, consent: true, topics: fd.getAll("topics"), source: fd.get("source"), articleId: fd.get("articleId") ?? undefined, website: fd.get("website") ?? "" };
      const ts = fd.get("cf-turnstile-response");
      if (ts) body["cf-turnstile-response"] = ts;
      const btn = form.querySelector<HTMLButtonElement>("button[type=submit]");
      if (btn) btn.disabled = true;
      status.textContent = "Sending…";
      try {
        const r = await fetch("/api/newsletter/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
        if (r.ok && j.ok) {
          status.textContent = j.message ?? "Check your inbox to confirm your subscription.";
          status.classList.add("is-ok");
          form.classList.add("is-done");
          form.querySelector<HTMLInputElement>("input[type=email]")!.value = "";
        } else {
          status.textContent = j.error ?? "The request could not be completed. Try again.";
          status.classList.add("is-bad");
          // A security-check token is single-use: fetch a fresh one so the visitor can retry.
          const w = form.querySelector(".cf-turnstile");
          if (w) (window as any).turnstile?.reset(w);
        }
      } catch {
        status.textContent = "The server could not be reached. Try again.";
        status.classList.add("is-bad");
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  });
}

export function initCopyLinks(root: ParentNode = document) {
  root.querySelectorAll<HTMLButtonElement>("[data-copy-link]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const url = btn.dataset.copyLink ?? location.href;
      const label = btn.querySelector<HTMLElement>("[data-copy-label]");
      const live = btn.parentElement?.querySelector<HTMLElement>("[data-copy-status]");
      let ok = false;
      try { await navigator.clipboard.writeText(url); ok = true; } catch {
        const ta = document.createElement("textarea");
        ta.value = url; ta.setAttribute("readonly", ""); ta.style.position = "absolute"; ta.style.left = "-9999px";
        document.body.append(ta); ta.select();
        try { ok = document.execCommand("copy"); } catch { ok = false; }
        ta.remove();
      }
      if (label) label.textContent = ok ? "Link copied" : "Copy failed";
      if (live) live.textContent = ok ? "Link copied to the clipboard." : "The link could not be copied.";
      setTimeout(() => { if (label) label.textContent = "Copy link"; }, 2400);
    });
  });
}

export const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
