/** Small DOM helpers for the lesson runtime (no framework). */
type Attrs = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, "").toLowerCase(), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (k === "text") el.textContent = String(v);
    else if (k === "html") el.innerHTML = String(v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of (children as unknown[]).flat(Infinity) as Child[]) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return el;
}

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let uid = 0;
export const nextId = (p = "x") => `${p}-${++uid}`;

/** Fisher–Yates shuffle of indexes 0..n-1 that avoids returning the identity order when n > 1. */
export function shuffledIndexes(n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let tries = 0; tries < 8; tries++) {
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    if (n < 2 || a.some((x, i) => x !== i)) break;
  }
  return a;
}

export async function postJson<T = any>(url: string, body: unknown): Promise<T & { ok: boolean; error?: string }> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ...(data as object), ok: false, error: (data as any).error ?? `Request failed (${r.status})` } as any;
    return data as any;
  } catch {
    return { ok: false, error: "Network problem. Your answer was not saved; please try again." } as any;
  }
}

/** Polite screen-reader announcement through a shared live region. */
export function announce(msg: string) {
  let r = document.getElementById("learn-live");
  if (!r) {
    r = h("div", { id: "learn-live", class: "sr-only", "aria-live": "polite", "aria-atomic": "true" });
    document.body.append(r);
  }
  r.textContent = "";
  window.setTimeout(() => (r!.textContent = msg), 30);
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;

export type Attempted = { type: "check" | "activity"; id: string; xp?: number; achievements?: { title: string }[] };
export function emitAttempted(d: Attempted) {
  document.dispatchEvent(new CustomEvent<Attempted>("learn:attempted", { detail: d }));
}

export function lessonId(): string {
  return (document.querySelector("[data-lesson]") as HTMLElement | null)?.dataset.lesson ?? "";
}
