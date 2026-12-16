/** Diagram nodes reveal their detail in the figure's live detail panel. */
export function initDiagrams(root: ParentNode) {
  root.querySelectorAll<HTMLElement>("[data-diagram]").forEach((fig) => {
    const panel = fig.querySelector<HTMLElement>("[data-dg-detail]");
    const nodes = [...fig.querySelectorAll<HTMLButtonElement>("[data-dg-node]")];
    if (!panel) return;
    nodes.forEach((btn) =>
      btn.addEventListener("click", () => {
        const open = btn.getAttribute("aria-expanded") === "true";
        nodes.forEach((n) => { n.setAttribute("aria-expanded", "false"); n.classList.remove("is-active"); });
        panel.replaceChildren();
        if (open) {
          const p = document.createElement("p");
          p.className = "dg-detail-hint";
          p.textContent = "Select an item in the diagram to see the detail.";
          panel.append(p);
          fig.classList.remove("has-detail");
          return;
        }
        btn.setAttribute("aria-expanded", "true");
        btn.classList.add("is-active");
        const t = document.createElement("p");
        t.className = "dg-detail-title";
        t.textContent = btn.dataset.label ?? "";
        const d = document.createElement("p");
        d.className = "dg-detail-text";
        d.textContent = btn.dataset.detail ?? "";
        panel.append(t, d);
        fig.classList.add("has-detail");
      }),
    );
  });
}
