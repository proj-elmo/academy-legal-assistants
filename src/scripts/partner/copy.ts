/**
 * Organisation dashboards: copy a read-only link or code to the clipboard.
 * Buttons carry data-copy="<input id>"; the result is announced in the button label.
 */
export function initCopy(root: ParentNode = document) {
  root.querySelectorAll<HTMLButtonElement>("button[data-copy]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const el = document.getElementById(btn.dataset.copy ?? "") as HTMLInputElement | null;
      if (!el) return;
      const label = btn.dataset.label ?? btn.textContent ?? "Copy";
      btn.dataset.label = label;
      try {
        await navigator.clipboard.writeText(el.value);
        btn.textContent = "Copied";
      } catch {
        el.focus();
        el.select();
        btn.textContent = "Press Ctrl+C";
      }
      window.setTimeout(() => { btn.textContent = label; }, 2000);
    });
  });
  // Selecting a read-only field selects all of it, for manual copying.
  root.querySelectorAll<HTMLInputElement>("input[readonly]").forEach((i) => i.addEventListener("focus", () => i.select()));
}

/** Confirm destructive form submissions (forms carry data-confirm="message"). */
export function initConfirm(root: ParentNode = document) {
  root.querySelectorAll<HTMLFormElement>("form[data-confirm]").forEach((f) => {
    f.addEventListener("submit", (e) => {
      if (!window.confirm(f.dataset.confirm ?? "Are you sure?")) e.preventDefault();
    });
  });
}

initCopy();
initConfirm();
