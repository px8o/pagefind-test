import { isDeepStrictEqual } from "node:util";
import {
  getApplicableClasses,
  getRuleSubsets,
  resolveClassContent,
} from "../rules/tools/src/class-content";
import { visitRequirements } from "../rules/tools/src/traversal";
import type {
  ApplicabilityKey,
  ClassKey,
  ClassName,
  Force,
  Requirement,
  RuleNotification,
  RulesDocument,
} from "../rules/tools/src/types";

export interface ExplorerVariant {
  id: string;
  entry: Omit<Requirement, "varies_by_class" | "notification"> & {
    statement: string;
    force: Force;
    // The pinned JSON schema includes notification notes that its TypeScript
    // declaration omits. Keep the original objects, including those notes.
    notification?: Array<RuleNotification & { note?: string }>;
  };
  filters: Record<
    | "type"
    | "class"
    | "profile"
    | "affects"
    | "path"
    | "force"
    | "ruleset"
    | "subset"
    | "status"
    | "tag",
    string[]
  >;
}

export interface ExplorerRule {
  id: string;
  name: string;
  ruleset: string;
  rulesetName: string;
  info: RulesDocument["FRR"][string]["info"];
  subset: string;
  subsetName: string;
  subsetDescription: string;
  variants: ExplorerVariant[];
}

export interface ProviderProfile {
  type: string;
  key: ClassKey;
  className: ClassName;
  id: string;
  rules: RulesDocument["FRR"];
}

/** One ordered rulebook for both the static renderer and Pagefind. */
export function explorerData(
  document: RulesDocument,
  profiles: readonly ProviderProfile[],
): ExplorerRule[] {
  const result: ExplorerRule[] = [];
  const seen = new Set<string>();

  visitRequirements(document, ({ id, location, requirement }) => {
    if (seen.has(id)) throw new Error(`Duplicate explorer rule ${id}`);
    seen.add(id);
    const [, ruleset, , bucket, key] = location.split(".");
    if (!ruleset || !key) throw new Error(`Invalid rule location ${location}`);
    const info = document.FRR[ruleset]!.info;
    const subset = `${ruleset}-${key}`;
    const declarations = getRuleSubsets(document, location);
    const section = declarations.at(-1);
    if (!section) throw new Error(`Missing subset for ${location}`);
    const coverage = declarations.map((item) => item.applicability);
    const types = [...new Set(coverage.flatMap((a) => a.types.map((t) => t.toLowerCase())))].filter(
      (type) => bucket === "all" || bucket === type,
    );
    const paths = [...new Set(coverage.flatMap((a) => a.paths))];
    const classes = getApplicableClasses(requirement, declarations);
    const variants: ExplorerVariant[] = [];

    const add = (entry: Requirement, profile?: ProviderProfile) => {
      if (!entry.force || !entry.statement || entry.varies_by_class) {
        throw new Error(`Unresolved explorer content at ${location} (${profile?.id ?? "general"})`);
      }
      const defaults = document.info.default_artifacts?.FRR;
      const content = {
        ...entry,
        force: entry.force,
        statement: entry.statement,
        ...(!entry.artifacts && defaults?.length && { artifacts: { all: defaults } }),
      };
      // Compare the entire resolved value, including nested metadata. Keep
      // pair IDs for matching even when two profiles share every field.
      let variant = variants.find((item) => isDeepStrictEqual(item.entry, content));
      if (!variant) {
        variant = {
          id: `${id}-${profile?.id ?? "general"}`,
          entry: content,
          filters: {
            type: profile ? [] : types,
            class: [],
            profile: [],
            affects: entry.affects,
            path: paths,
            ruleset: [ruleset],
            subset: [subset],
            force: [entry.force],
            status: [info.status],
            tag: info.tag ? [info.tag] : [],
          },
        };
        variants.push(variant);
      }
      if (profile) {
        const filters = variant.filters;
        filters.profile.push(profile.id);
        if (!filters.type.includes(profile.type)) filters.type.push(profile.type);
        if (!filters.class.includes(profile.className)) filters.class.push(profile.className);
      }
    };

    // Empty class lists without membership flags describe independent
    // audiences. An explicit removal of the last class does not.
    const independent =
      !coverage.some((a) => a.classes.length) &&
      !Object.values(requirement.varies_by_class ?? {}).some((v) => v.applicable !== undefined);
    if (independent) {
      const { varies_by_class, ...common } = requirement;
      add(common);
    } else {
      for (const profile of profiles) {
        if (requirement.affects.includes("Providers")) {
          const exported = profile.rules[ruleset]?.data[bucket as ApplicabilityKey]?.[key]?.[id];
          if (exported) add(exported, profile);
        } else if (types.includes(profile.type) && classes.has(profile.className)) {
          add(resolveClassContent(requirement, profile.key), profile);
        }
      }
    }
    if (variants.length)
      result.push({
        id,
        name: requirement.name,
        ruleset,
        rulesetName: info.name,
        info,
        subset,
        subsetName: section.name,
        subsetDescription: section.description,
        variants,
      });
  });
  return result;
}
