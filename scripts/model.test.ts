import { expect, test } from "bun:test";
import { visitRequirements } from "../rules/tools/rules/traversal";
import type { Requirement } from "../rules/tools/rules/types";
import { loadModel } from "./model";

const { document, profiles, rules } = loadModel();
const byId = new Map(rules.map((rule) => [rule.id, rule]));

function scopes(id: string) {
  return byId.get(id)!.variants.flatMap((v) => v.scopes);
}

function effective(id: string, profile: string) {
  return byId.get(id)!.variants.find((v) =>
    v.scopes.some((s) => s.type + "-" + s.grade === profile)
  )?.entry;
}

test("every consolidated rule occurs once and every variant has distinct scope tuples", () => {
  const { index, summary } = document.info.enriched;
  const ids = Object.keys(index).filter((id) => index[id]!.kind === "FRR");
  expect(rules).toHaveLength(summary.rules.total);
  expect(rules.map((rule) => rule.id).sort()).toEqual(ids.sort());
  expect(Object.keys(profiles).sort()).toEqual([
    "20x-A", "20x-B", "20x-C", "rev5-B", "rev5-C", "rev5-D",
  ]);
  const anchors = new Set<string>();
  for (const rule of rules) {
    const seen = new Set<string>();
    for (const variant of rule.variants) {
      expect(variant.id).toMatch(/^[A-Za-z0-9-]+$/);
      expect(anchors.has(variant.id)).toBe(false);
      anchors.add(variant.id);
      expect(variant.entry).not.toHaveProperty("varies_by_class");
      expect(variant.scopes.length).toBeGreaterThan(0);
      for (const scope of variant.scopes) {
        const tuple = JSON.stringify(scope);
        expect(seen.has(tuple)).toBe(false);
        seen.add(tuple);
        expect(variant.entry.affects.some((party) => party === scope.party)).toBe(true);
        if (scope.type) expect(profiles).toHaveProperty(scope.type + "-" + scope.grade);
      }
    }
  }
});

for (const [name, profile] of Object.entries(profiles)) {
  test(name + " preserves the exact provider membership, effective content and enrichment", () => {
    const selected = rules.flatMap((rule) => rule.variants
      .filter((v) => v.scopes.some((s) =>
        s.party === "Providers" && s.type + "-" + s.grade === name))
      .map((v) => [rule.id, v.entry] as const));
    const actual = new Map<string, Requirement>(selected);
    expect(selected).toHaveLength(profile.info.enriched.summary.rules.total);
    expect(actual.size).toBe(selected.length);
    visitRequirements(profile, ({ id, requirement }) => {
      expect(actual.get(id)).toEqual(requirement);
      actual.delete(id);
    });
    expect(actual.size).toBe(0);
  });
}

test("a shared display order interleaves framework-specific rules without widening applicability", () => {
  expect(rules.filter((r) => r.subset === "VDR-TFR").map((r) => r.id))
    .toEqual(document.FRR.VDR!.info.subsets!.TFR!.display_order);
  expect(new Set(scopes("VDR-TFR-MVF").map((s) => s.type))).toEqual(new Set(["rev5"]));
  expect(new Set(scopes("VDR-TFR-MVX").map((s) => s.type))).toEqual(new Set(["20x"]));
  expect(scopes("FRC-APS-ATO")).toEqual(["B", "C", "D"].map((grade) =>
    ({ party: "Providers", type: "rev5", grade, path: "Agency" })));
});

test("rule-level inclusion and exclusion override inherited classes only on declared paths", () => {
  expect(scopes("CCM-OCR-AVL").filter((s) => s.grade === "A")).toEqual([
    { party: "Providers", type: "20x", path: "Program", grade: "A" },
  ]);
  expect(effective("CDS-CSO-PSM", "20x-A")).toBeUndefined();
  expect(effective("CDS-CSO-PSM", "20x-B")?.force).toBe("MAY");
  expect(effective("CDS-CSO-PSM", "rev5-D")?.force).toBe("MUST");
});

test("effective force, statements, notes, timeframes and lists remain class-specific", () => {
  const a = effective("CDS-CSO-UTC", "20x-A")!;
  const b = effective("CDS-CSO-UTC", "20x-B")!;
  expect(a.force).toBe("MAY");
  expect(a.statement).toStartWith("Providers MAY");
  expect(b.force).toBe("MUST");
  expect(a.notes).not.toEqual(b.notes);
  expect(effective("SDR-CSO-BAR", "20x-A")?.following_information).toHaveLength(3);
  expect(effective("SDR-CSO-BAR", "20x-B")?.following_information).toHaveLength(5);
  expect(["20x-A", "20x-B", "20x-C"].map((profile) => {
    const entry = effective("CPO-CSX-CPM", profile)!;
    return [entry.timeframe_num, entry.timeframe_type];
  })).toEqual([[3, "months"], [1, "months"], [2, "weeks"]]);
});

test("enriched term and related rule IDs survive grouping", () => {
  expect(effective("CDS-CSO-UTC", "20x-B")?.enriched?.terms).toContain("FRD-TRC");
  expect(effective("MKT-CSO-CRI", "rev5-C")?.enriched?.related).toContain("MKT-CSO-PMI");
});

test("independent and scoped non-provider rules are both preserved", () => {
  expect(rules.filter((r) => scopes(r.id).some((s) => !s.type))).toHaveLength(22);
  expect(scopes("MKT-IAS-LRQ")).toEqual([
    { party: "Assessors", type: "", grade: "", path: "" },
  ]);
  expect(byId.get("AFC-FRP-VRE")!.variants).toHaveLength(1);
  expect(scopes("AFC-FRP-VRE")).toHaveLength(9);
  expect(scopes("AFC-FRP-VRE").some((s) => s.type === "20x" && s.path === "Agency")).toBe(false);
  expect(scopes("AFC-FRP-VRE").every((s) => s.party === "FedRAMP")).toBe(true);
});
