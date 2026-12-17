/** Shared helpers for the partnerships page scripts. */
export const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Calls fn once when el first comes into view (immediately if IntersectionObserver is missing). */
export function onVisible(el: Element, fn: () => void, threshold = 0.25) {
  if (!("IntersectionObserver" in window)) { fn(); return; }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); fn(); }
  }, { threshold });
  io.observe(el);
}

export async function postJson<T = Record<string, unknown>>(url: string, body: unknown): Promise<T & { ok: boolean; error?: string }> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
    const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (!r.ok) return { ...data, ok: false, error: (data.error as string) ?? `Request failed (${r.status})` } as T & { ok: boolean; error?: string };
    return data as T & { ok: boolean; error?: string };
  } catch {
    return { ok: false, error: "Network problem. Please try again." } as T & { ok: boolean; error?: string };
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
