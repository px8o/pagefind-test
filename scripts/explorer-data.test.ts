import { expect, test } from "bun:test";
import {
  getApplicableClasses,
  getRuleSubsets,
  resolveClassContent,
} from "../rules/tools/src/class-content";
import { collectProfile } from "../rules/tools/src/reports/profile";
import { visitRequirements } from "../rules/tools/src/traversal";
import type { Requirement, RulesDocument } from "../rules/tools/src/types";
import { explorerData } from "./explorer-data";
import { loadData, loadProfiles } from "./profiles";
import { records } from "./records";

const { document, rules } = loadData();
const profiles = loadProfiles(document);
const byId = new Map(rules.map((rule) => [rule.id, rule]));
const rows = rules.flatMap((rule) =>
  rule.variants.map(({ filters, entry, id }) => ({ rule, filters, entry, id })),
);

test("source order, unique IDs and coherent facet membership survive grouping", () => {
  const sourceIds: string[] = [];
  visitRequirements(document, ({ id, location, requirement }) => {
    sourceIds.push(id);
    const rule = byId.get(id)!;
    const [, set, , , subset] = location.split(".");
    expect(rule.ruleset).toBe(set!);
    expect(rule.subset).toBe(`${set}-${subset}`);
    const declarations = getRuleSubsets(document, location);
    expect(rule.subsetName).toBe(declarations.at(-1)!.name);
    const paths = declarations.flatMap((item) => item.applicability.paths);
    const ids = new Set<string>();
    for (const { filters, entry } of rule.variants) {
      expect(entry).not.toHaveProperty("varies_by_class");
      expect(entry).not.toHaveProperty("applicable");
      expect(filters.ruleset).toEqual([rule.ruleset]);
      expect(filters.subset).toEqual([rule.subset]);
      expect(filters.affects).toEqual(requirement.affects);
      expect(filters.force).toEqual([entry.force]);
      expect(filters.path).toEqual([...new Set(paths)]);
      const matches = profiles.filter((p) => filters.profile.includes(p.id));
      for (const pair of filters.profile) {
        expect(ids.has(pair), `${id} has multiple matches in ${pair}`).toBe(false);
        ids.add(pair);
      }
      expect(matches.map((p) => p.id)).toEqual(filters.profile);
      expect(filters.class).toEqual([...new Set(matches.map((p) => p.className))]);
      if (matches.length) expect(filters.type).toEqual([...new Set(matches.map((p) => p.type))]);
    }
  });
  expect(rules.map((r) => r.id)).toEqual(sourceIds);
  expect(new Set(rows.map((v) => v.id)).size).toBe(rows.length);
});

test("each Pagefind record points to its rendered variant with all paired facets", () => {
  const pages = records(rules, document);
  expect(pages).toHaveLength(rows.length);
  expect(new Set(pages.map(({ url }) => url)).size).toBe(rows.length);
  for (const [index, { rule, id, filters, entry }] of rows.entries()) {
    const record = pages[index]!;
    expect(record.meta).toMatchObject({
      rule_id: rule.id,
      variation_id: id,
      force: entry.force,
      release: `${document.info.meta.baseline}.v${document.info.version}`,
    });
    expect(record.filters).toMatchObject({ ...filters, variation: [id], identifier: [rule.id] });
    expect(record.url).toEndWith(`#${rule.id}`);
    expect(new URL(record.url, "https://example.org").searchParams.get("variant")).toBe(id);
    expect(Number(record.sort?.order)).toBe(rules.indexOf(rule) + 1);
    expect(record.content).toContain(rule.id);
    const statement = entry.statement
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    expect(record.content, id).toContain(statement);
  }
});

// Check whole objects including histories, dates, artifacts, controls,
// supporting information and timeframes, not just quantities or statements.
for (const profile of profiles) {
  test(`${profile.id} Providers matches every record from the exporter and its selector`, () => {
    const actual = rows.filter(
      ({ filters }) => filters.affects.includes("Providers") && filters.profile.includes(profile.id),
    );
    const selected = collectProfile(
      document,
      profile.type === "rev5" ? "Rev5" : "20x",
      profile.className,
    );
    expect(actual.map(({ rule, entry }) => [rule.id, entry.force])).toEqual(
      selected.map(({ id, force }) => [id, force]),
    );
    const expected = new Map<string, Requirement>();
    for (const [set, section] of Object.entries(profile.rules)) {
      for (const bucket of Object.values(section.data)) {
        for (const [subset, entries] of Object.entries(bucket)) {
          for (const [id, entry] of Object.entries(entries)) {
            expected.set(`${set}/${set}-${subset}/${id}`, entry);
          }
        }
      }
    }
    expect(actual.length).toBe(expected.size);
    for (const { rule, entry } of actual) {
      const path = `${rule.ruleset}/${rule.subset}/${rule.id}`;
      expect<Requirement>(entry, path).toEqual(expected.get(path)!);
    }
  });
}

test("non-provider audiences retain framework scope, class exclusions and class independence", () => {
  visitRequirements(document, ({ id, location, requirement }) => {
    if (requirement.affects.includes("Providers")) return;
    const rule = byId.get(id)!;
    const subsets = getRuleSubsets(document, location);
    const classes = getApplicableClasses(requirement, subsets);
    if (!classes.size) {
      expect(rule.variants).toHaveLength(1);
      expect(rule.variants[0]!.filters.profile).toEqual([]);
      expect(rule.variants[0]!.filters.class).toEqual([]);
      expect<Requirement>(rule.variants[0]!.entry).toEqual(requirement);
      return;
    }
    const types = subsets.flatMap((s) => s.applicability.types.map((t) => t.toLowerCase()));
    const bucket = location.split(".")[3];
    for (const profile of profiles) {
      const applicable =
        (bucket === "all" || bucket === profile.type) &&
        types.includes(profile.type) &&
        classes.has(profile.className);
      const match = rule.variants.find((v) => v.filters.profile.includes(profile.id));
      expect<Requirement | undefined>(match?.entry, `${id} / ${profile.id}`).toEqual(
        applicable ? resolveClassContent(requirement, profile.key) : undefined,
      );
    }
  });
});

test("CR26.v33 trust center and per-service forces cannot leak across classes", () => {
  const { meta, version } = document.info;
  if (`${meta.baseline}.v${version}` !== "CR26.v33") return;
  function forces(id: string, profile: string) {
    return byId
      .get(id)!
      .variants.filter(({ filters }) => filters.profile.includes(profile))
      .flatMap(({ filters }) => filters.force);
  }
  expect(forces("CDS-CSO-UTC", "20x-A")).toEqual(["MAY"]);
  expect(forces("CDS-CSO-UTC", "20x-B")).toEqual(["MUST"]);
  expect(forces("CDS-CSO-PSM", "20x-A")).toEqual([]);
  expect(forces("CDS-CSO-PSM", "20x-B")).toEqual(["MAY"]);
  expect(forces("CDS-CSO-PSM", "rev5-D")).toEqual(["MUST"]);
});

test("sparse overrides replace entire values, retain inherited fields and split on supporting content", () => {
  const common: Requirement = {
    name: "Evidence",
    affects: ["Assessors"],
    updated: [],
    statement: "Supply evidence.",
    force: "MAY",
    timeframe_num: 5,
    timeframe_type: "days",
    notes: ["Common note"],
    artifacts: { all: ["Common evidence"], rev5: ["Legacy evidence"] },
    varies_by_class: {
      a: { applicable: true, notes: [], artifacts: { all: ["Alternative evidence"] } },
      b: { timeframe_num: 3 },
      d: { applicable: false },
    },
  };
  const source: RulesDocument = {
    ...document,
    FRR: {
      SYN: {
        info: {
          name: "Synthetic",
          short_name: "SYN",
          web_name: "synthetic",
          purpose: "Test overrides",
          status: "stable",
          effective: { is: "required" },
          subsets: {
            ONE: {
              name: "Evidence",
              description: "",
              applicability: {
                types: ["20x", "Rev5"],
                paths: ["Program"],
                classes: ["B", "C", "D"],
                affects: ["Assessors"],
              },
            },
          },
        },
        data: {
          all: {
            ONE: {
              "SYN-ONE-ONE": common,
              "SYN-ONE-TWO": {
                ...common,
                varies_by_class: {
                  b: { applicable: false },
                  c: { applicable: false },
                  d: { applicable: false },
                },
              },
            },
          },
          rev5: { ONE: { "SYN-ONE-REV": common } },
        },
      },
    },
  };
  const before = structuredClone(source);
  const resolved = explorerData(source, profiles);
  expect(source).toEqual(before);
  expect(resolved.map((r) => r.id)).toEqual(["SYN-ONE-ONE", "SYN-ONE-REV"]);
  const variants = resolved[0]!.variants;
  expect(variants.map((v) => v.filters.profile)).toEqual([
    ["20x-A"],
    ["20x-B", "rev5-B"],
    ["20x-C", "rev5-C"],
  ]);
  expect(variants[0]!.entry.artifacts).toEqual({ all: ["Alternative evidence"] });
  expect(variants[0]!.entry.notes).toEqual([]);
  expect(variants[1]!.entry).toMatchObject({
    timeframe_num: 3,
    timeframe_type: "days",
    notes: ["Common note"],
  });
  expect(variants[2]!.entry.timeframe_num).toBe(5);
  expect(resolved[1]!.variants.flatMap((v) => v.filters.profile)).toEqual(["rev5-B", "rev5-C"]);
});
