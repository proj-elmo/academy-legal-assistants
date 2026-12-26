import { describe, it, expect } from "vitest";
import { simulations } from "~/lib/content";
import { clientView, safeRubric, RUBRIC_WITHHELD } from "~/lib/server/simulation";

describe("simulation rubrics shown during an attempt", () => {
  it("withholds rubrics that name an option id", () => {
    const t = { rubric: "Full marks for o2 only.", options: [{ id: "o1" }, { id: "o2" }] };
    expect(safeRubric(t)).toBe(RUBRIC_WITHHELD);
    expect(safeRubric({ rubric: "Marks for the correct deadline and a clear reason.", options: [{ id: "o2" }] })).toBe("Marks for the correct deadline and a clear reason.");
  });

  it("no client view of any simulation names a task's own ids in its rubric", async () => {
    let withheld = 0;
    for (const sim of await simulations()) {
      const view = clientView(sim, 12345, Date.UTC(2027, 0, 4, 9));
      for (const t of view.tasks as any[]) {
        if (t.rubric === RUBRIC_WITHHELD) { withheld++; continue; }
        const src = (sim as any).tasks.find((x: any) => x.id === t.id);
        const ids = [...(src.options ?? []), ...(src.items ?? []), ...(src.segments ?? []), ...(src.entries ?? [])].map((x: any) => x.id);
        for (const id of ids) expect(new RegExp(`(^|[^A-Za-z0-9_-])${id}($|[^A-Za-z0-9_-])`).test(t.rubric ?? ""), `${sim.id}/${t.id} names ${id}`).toBe(false);
      }
    }
    expect(withheld).toBeGreaterThan(0);
    console.log("rubrics withheld during attempts:", withheld);
  });
});
