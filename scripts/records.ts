import * as pagefind from "pagefind";
import type { ExplorerRule, ExplorerVariant } from "./explorer-data";
import type { RulesDocument } from "../rules/tools/src/types";

export function release({ info }: RulesDocument) {
  return `${info.meta.baseline}.v${info.version}`;
}

function text(value: unknown): string {
  if (value == null || typeof value === "boolean") return "";
  if (typeof value === "object") return Object.values(value).map(text).join(" ");
  return String(value).replace(/https?:\/\/\S+/g, "");
}

export function facets({ filters, entry }: ExplorerVariant, rule: ExplorerRule) {
  const has = [
    entry.notification?.length && "Notification",
    entry.artifacts && "Artifacts",
    entry.schema && "JSON schema",
    (entry.timeframe_type || entry.pain_timeframes) && "Timeframes",
    rule.variants.length > 1 && "Variations",
  ].filter((v): v is string => !!v);
  return { ...filters, has };
}

export function records(rules: ExplorerRule[], document: RulesDocument): pagefind.CustomRecord[] {
  return rules.flatMap((rule, order) =>
    rule.variants.map((v) => {
      const { updated, ...entry } = v.entry;
      const content = [
        rule.id,
        rule.id.replaceAll("-", ""),
        rule.ruleset,
        rule.subset,
        rule.rulesetName,
        rule.subsetName,
        rule.subsetDescription,
        text(entry),
        ...v.filters.type,
        ...v.filters.path,
        text(updated),
      ]
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      return {
        language: "en",
        url: "/explorer/?variant=" + encodeURIComponent(v.id) + "#" + rule.id,
        content,
        meta: {
          title: rule.name,
          rule_id: rule.id,
          variation_id: v.id,
          release: release(document),
          updated: document.info.last_updated,
          ruleset: rule.rulesetName,
          subset: rule.subsetName,
          force: entry.force,
        },
        filters: {
          ...facets(v, rule),
          identifier: [rule.id],
          // Result facet counts identify visible HTML without calling result.data().
          variation: [v.id],
        },
        sort: { order: String(order + 1) },
      };
    }),
  );
}

export async function buildIndex(pages: pagefind.CustomRecord[]) {
  const { index, errors } = await pagefind.createIndex();
  if (!index || errors.length) throw new Error(errors.join("\n") || "Pagefind unavailable");
  try {
    for (const page of pages) {
      const { errors } = await index.addCustomRecord(page);
      if (errors.length) throw new Error(`${page.url}: ${errors.join("\n")}`);
    }
    const result = await index.getFiles();
    if (result.errors.length) throw new Error(result.errors.join("\n"));
    return result.files;
  } finally {
    await index.deleteIndex();
    await pagefind.close();
  }
}
