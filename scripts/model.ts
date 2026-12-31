import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  getRuleScope,
  resolveClassContent,
  resolveSubsetProfiles,
} from "../rules/tools/rules/class-content";
import { enrich } from "../rules/tools/rules/enrichment";
import { visitRequirements } from "../rules/tools/rules/traversal";
import type {
  CertificationType, ClassKey, Force, Requirement, RulesDocument,
} from "../rules/tools/rules/types";
import type { datasetEnrichment } from "../rules/tools/rules/dataset-enrichment";

// Preserve correlations. A rule shared by 20x Program and Rev5 Agency
// must never answer a query for 20x Agency.
export interface Scope {
  type: string;
  grade: string;
  path: string;
  party: string;
}

export interface Variant {
  id: string;
  entry: Omit<Requirement, "varies_by_class"> & {
    force: Force;
    statement: string;
    enriched?: { terms?: string[]; related?: string[] };
  };
  scopes: Scope[];
}

export interface Rule {
  id: string;
  name: string;
  set: string;
  setName: string;
  subset: string;
  subsetName: string;
  description: string;
  variants: Variant[];
}

type Inventory = ReturnType<typeof datasetEnrichment>;
type Consolidated = RulesDocument & { info: { enriched: Inventory; adopt_by?: string } };
type Profile = Pick<Consolidated, "info" | "FRR"> & Partial<Pick<RulesDocument, "KSI" | "CTL">>;

export interface Model {
  document: Consolidated;
  profiles: Record<string, Profile>;
  rules: Rule[];
}

const cli = fileURLToPath(new URL("../rules/tools/export-profile.ts", import.meta.url));

// Each invocation validates the original dataset and control metadata. Never
// fabricate enrichment or fall back to an unfiltered document on failure.
function exported<T>(...args: string[]): T {
  const result = Bun.spawnSync([process.execPath, cli, ...args, "--enriched"], {
    stdout: "pipe", stderr: "pipe",
  });
  if (result.exitCode !== 0)
    throw Error(`Export failed for ${args.join(" ")}: ${result.stderr.toString()}`);
  const output = JSON.parse(result.stdout.toString());
  if (!output.info?.enriched?.index || !output.FRR)
    throw Error(`Incomplete enriched export for ${args.join(" ")}`);
  return output;
}

function entries(document: Pick<RulesDocument, "FRR">) {
  const index = new Map<string, { location: string; requirement: Requirement }>();
  visitRequirements(document, ({ id, location, requirement }) => {
    if (index.has(id)) throw Error(`Duplicate rule ${id}`);
    index.set(id, { location, requirement });
  });
  return index;
}

// The CLI's class-specific exports are for providers. Use the upstream
// resolver for other parties. Recompute references if a class changes their
// text, since the consolidated export annotates the union of all classes.
function otherParty(document: Consolidated, id: string, rule: Requirement, key: ClassKey) {
  if (!rule.varies_by_class) return rule;
  const { enriched: _allClasses, ...base } = rule as Requirement & { enriched?: unknown };
  const effective = resolveClassContent(base, key);
  const { ruleset, subset } = document.info.enriched.index[id]!;
  const set = document.FRR[ruleset!]!;
  const projection = {
    info: document.info,
    FRR: { [ruleset!]: { info: set.info, data: { all: { [subset!]: { [id]: effective } } } } },
  };
  return enrich(document, projection).FRR[ruleset!]!.data.all[subset!]![id]!;
}

function include(rule: Rule, entry: Requirement | undefined, scope: Scope) {
  if (!entry?.statement || !entry.force || entry.varies_by_class || !entry.affects.some((party) => party === scope.party))
    throw Error(`Missing or unresolved ${rule.id} for ${JSON.stringify(scope)}`);
  let variant = rule.variants.find((item) => isDeepStrictEqual(item.entry, entry));
  if (!variant) {
    const suffix = scope.type ? `${scope.type}-${scope.grade}` : "general";
    variant = { id: `${rule.id}-${suffix}`, entry: entry as Variant["entry"], scopes: [] };
    rule.variants.push(variant);
  }
  if (!variant.scopes.some((item) => isDeepStrictEqual(item, scope))) variant.scopes.push(scope);
}

export function loadModel(): Model {
  const document = exported<Consolidated>("consolidated");
  const profiles: Model["profiles"] = {};
  const projections = new Map<string, ReturnType<typeof entries>>();
  // The declarations allow broader pilot coverage. Only the profile pairs
  // published in this particular consolidated dataset are available here.
  for (const [type, grades] of Object.entries(document.info.meta.profiles)) {
    for (const grade of grades) {
      const name = `${type}-${grade.toUpperCase()}`;
      const profile = exported<Profile>(type, grade);
      profiles[name] = profile;
      projections.set(name, entries(profile));
    }
  }
  if (!projections.size) throw Error("No available provider exports");

  const source = entries(document);
  const rules: Rule[] = [];
  for (const [set, { info }] of Object.entries(document.FRR)) {
    // A single display_order can interleave all, 20x and rev5 data buckets.
    for (const section of [info, info["20x"], info.rev5, info["A-130"]]) {
      for (const [key, declaration] of Object.entries(section?.subsets ?? {})) {
        for (const id of declaration.display_order) {
          const row = source.get(id);
          if (!row) throw Error(`Unknown or repeated display_order ID ${id}`);
          const { location, requirement } = row;
          const target = getRuleScope(document, location);
          if (location.split(".")[1] !== set || !target.subsets.includes(declaration))
            throw Error(`Incorrect subset declaration for ${id}`);
          const rule: Rule = {
            id, name: requirement.name, set, setName: info.name, subset: `${set}-${key}`,
            subsetName: declaration.name, description: declaration.description, variants: [],
          };
          for (const subset of target.subsets) {
            const { stakeholder: party, profiles: paths } = subset.applicability;
            if (!Object.keys(paths).length)
              include(rule, requirement, { party, type: "", grade: "", path: "" });
            for (const rawType of Object.keys(paths) as CertificationType[]) {
              if (target.type && target.type !== rawType) continue;
              const type = rawType === "Rev5" ? "rev5" : rawType;
              for (const { path, classes } of resolveSubsetProfiles(requirement, subset, rawType)) {
                for (const grade of classes) {
                  const projection = projections.get(`${type}-${grade}`);
                  if (!projection) continue;
                  const entry = party === "Providers"
                    ? projection.get(id)?.requirement
                    : otherParty(document, id, requirement, grade.toLowerCase() as ClassKey);
                  include(rule, entry, { party, type, grade, path });
                }
              }
            }
          }
          if (!rule.variants.length) throw Error(`No applicable scope for ${id}`);
          rules.push(rule);
          source.delete(id);
        }
      }
    }
  }
  if (source.size) throw Error(`Rules absent from display_order: ${[...source.keys()].join(", ")}`);
  return { document, profiles, rules };
}
