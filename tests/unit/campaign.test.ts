import { describe, expect, it } from "vitest";
import {
  DEFAULT_EXPERIMENT, CANDIDATE_TEMPLATE, SECTION_IDS, TEMPLATES, applyVariant, chooseVariant, decodeContext, encodeContext,
  experimentVerdict, fill, templateFor, normalCdf, normaliseConfig, normaliseExperiment, twoProportionP, type ArmStats, type Experiment,
} from "~/lib/engine/campaign";

const lva = TEMPLATES["legal-support-candidates"]!;
const running: Experiment = { ...lva.experiment, status: "running", startedAt: Date.now() - 30 * 86_400_000 };

describe("campaign configuration", () => {
  it("accepts the candidate template unchanged, with no partner", () => {
    const r = normaliseConfig(CANDIDATE_TEMPLATE, CANDIDATE_TEMPLATE);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.headline).toBe("Become the legal assistant law firms are looking for.");
      expect(r.config.faq.items).toHaveLength(12);
      expect(r.config.partner).toEqual({ name: "", logo: null, url: null });
      expect(JSON.stringify(r.config)).not.toMatch(/Legal Virtual Assistants/);
      expect(r.config.sections.map((s) => s.id).sort()).toEqual([...SECTION_IDS].sort());
    }
  });

  it("keeps every section once, hiding any that were left out", () => {
    const r = normaliseConfig({ ...CANDIDATE_TEMPLATE, sections: [{ id: "pricing", visible: true }, { id: "pricing", visible: false }, { id: "nope" }] }, CANDIDATE_TEMPLATE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.config.sections[0]).toEqual({ id: "pricing", visible: true });
    expect(r.config.sections).toHaveLength(SECTION_IDS.length);
    expect(r.config.sections.filter((s) => s.visible)).toHaveLength(1);
  });

  it("refuses off-site logos and non-https partner links, and requires a headline", () => {
    const r = normaliseConfig({ ...CANDIDATE_TEMPLATE, headline: "", partner: { name: "X", logo: "https://evil.example/logo.png", url: "http://x.example" } }, CANDIDATE_TEMPLATE);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.join(" ")).toMatch(/headline/);
    expect(r.errors.join(" ")).toMatch(/logo/);
    expect(r.errors.join(" ")).toMatch(/https/);
  });

  it("drops evidence without a quote or a name and treats approval strictly", () => {
    const r = normaliseConfig({ ...CANDIDATE_TEMPLATE, evidence: { heading: "H", items: [{ quote: "Q", name: "" }, { quote: "Q", name: "N", approved: "yes" }, { quote: "Q2", name: "N2", approved: true }] } }, CANDIDATE_TEMPLATE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.config.evidence.items.map((x) => x.approved)).toEqual([false, true]);
  });
});

describe("experiments", () => {
  it("validates variants and refuses a running test with fewer than two live variants", () => {
    expect(normaliseExperiment({ status: "running", variants: [{ id: "a", weight: 1 }, { id: "b", weight: 0 }] }).ok).toBe(false);
    expect(normaliseExperiment({ variants: [{ id: "aa" }] }).ok).toBe(false);
    const r = normaliseExperiment({ status: "running", variants: [{ id: "a" }, { id: "b", overrides: { order: "directory, nope, welcome", heroVisual: "certificate" } }] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.experiment.variants[1]!.overrides).toEqual({ order: ["directory", "welcome"], heroVisual: "certificate" });
  });

  it("assigns a stable variant per visitor, spread across the live variants", () => {
    expect(chooseVariant(running, "visitor-1")).toBe(chooseVariant(running, "visitor-1"));
    const counts: Record<string, number> = {};
    for (let i = 0; i < 3000; i++) { const v = chooseVariant(running, `v${i}`); counts[v] = (counts[v] ?? 0) + 1; }
    for (const id of ["a", "b", "c"]) expect(counts[id]).toBeGreaterThan(800);
  });

  it("keeps a remembered variant while it is live, and shows one version when the test is not running", () => {
    expect(chooseVariant(running, "x", "c")).toBe("c");
    expect(chooseVariant({ ...running, status: "off" }, "x", "c")).toBe("a");
    expect(chooseVariant({ ...running, status: "paused" }, "x")).toBe("a");
    expect(chooseVariant(null, "x")).toBe("a");
  });

  it("applies a variant's overrides and section order, leaving visibility to the campaign", () => {
    const exp = { ...running, variants: [...running.variants, { id: "d", label: "D", weight: 1, overrides: { order: ["pricing" as const], primaryCta: "Start" } }] };
    const c = applyVariant(CANDIDATE_TEMPLATE, exp, "d");
    expect(c.sections[0]!.id).toBe("pricing");
    expect(c.sections).toHaveLength(CANDIDATE_TEMPLATE.sections.length);
    expect(c.primaryCta).toBe("Start");
    expect(applyVariant(CANDIDATE_TEMPLATE, exp, "b").headline).toBe(lva.experiment.variants[1]!.overrides.headline);
    expect(applyVariant(CANDIDATE_TEMPLATE, exp, "z")).toBe(CANDIDATE_TEMPLATE);
  });
});

describe("template aliases", () => {
  it("resolves campaigns created from the renamed template", () => {
    expect(templateFor("legal-virtual-assistants")).toBe(lva);
    expect(templateFor("legal-support-candidates")).toBe(lva);
    expect(templateFor("nope")).toBeUndefined();
    expect(templateFor(null)).toBeUndefined();
  });
});

describe("campaign context and placeholders", () => {
  it("round-trips the context and refuses anything else", () => {
    expect(decodeContext(encodeContext("legal-assistant-certification", "b"))).toEqual({ slug: "legal-assistant-certification", variant: "b" });
    for (const bad of ["", "x", "slug~ab", "Slug~a", "a@b.com~a", null, 42, `${"a".repeat(61)}~a`]) expect(decodeContext(bad)).toBeNull();
  });

  it("fills known placeholders and leaves unknown ones visible", () => {
    expect(fill("Pass mark {examPass}%, {unknown}", { examPass: 75 })).toBe("Pass mark 75%, {unknown}");
  });

  it("uses only placeholders the page supplies", () => {
    const known = new Set(["lessons", "modules", "hours", "simulations", "certSims", "moduleQuestions", "modulePass", "moduleAttempts", "simPass", "examQuestions", "examPass", "examTime", "examCooldown", "examAttemptsRule", "certification", "complete", "monthly", "annual", "instalments", "instalmentPlan", "months", "monthsText", "cpdUnits", "certifiedFields", "freeMinutes", "jurisdiction"]);
    const used = JSON.stringify(CANDIDATE_TEMPLATE).match(/\{([a-zA-Z]+)\}/g) ?? [];
    for (const u of used) expect(known.has(u.slice(1, -1)), u).toBe(true);
  });
});

describe("experiment verdicts", () => {
  const arm = (id: string, visitors: number, purchases: number): ArmStats => ({ id, label: id.toUpperCase(), visitors, lessonStarts: 0, registrations: 0, purchases, revenuePence: purchases * 17900 });
  const exp2: Experiment = { ...DEFAULT_EXPERIMENT, status: "running", variants: [], startedAt: Date.now() - 30 * 86_400_000 };

  it("never calls a result before the minimum days, visitors and enrolments", () => {
    expect(experimentVerdict({ ...exp2, startedAt: Date.now() - 86_400_000 }, [arm("a", 5000, 100), arm("b", 5000, 300)]).status).toBe("insufficient");
    expect(experimentVerdict(exp2, [arm("a", 200, 50), arm("b", 200, 90)]).status).toBe("insufficient");
    expect(experimentVerdict(exp2, [arm("a", 5000, 5), arm("b", 5000, 9)]).status).toBe("insufficient");
  });

  it("reports no difference when the gap could be chance, and a leader when it is clear", () => {
    expect(experimentVerdict(exp2, [arm("a", 2000, 40), arm("b", 2000, 44)]).status).toBe("no-difference");
    const v = experimentVerdict(exp2, [arm("a", 4000, 40), arm("b", 4000, 100)]);
    expect(v.status).toBe("leading");
    expect(v.leader).toBe("b");
  });

  it("corrects for several variants", () => {
    // p is about 0.03: significant for one comparison, not for two.
    const arms = [arm("a", 3000, 60), arm("b", 3000, 85)];
    const p = twoProportionP(85, 3000, 60, 3000);
    expect(p).toBeGreaterThan(0.025);
    expect(p).toBeLessThan(0.05);
    expect(experimentVerdict(exp2, arms).status).toBe("leading");
    expect(experimentVerdict(exp2, [...arms, arm("c", 3000, 60)]).status).toBe("no-difference");
  });

  it("has an accurate normal distribution", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.959964)).toBeCloseTo(0.975, 5);
    expect(normalCdf(-1.644854)).toBeCloseTo(0.05, 5);
  });
});
