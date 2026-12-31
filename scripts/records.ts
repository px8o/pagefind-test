import * as pagefind from "pagefind";
import type { Model, Rule, Variant } from "./model";

// MKT-CSO-PMI's v34 history explicitly documents the move and consolidation.
export const aliases: Record<string, string> = {
  "CDS-CSO-PUB": "MKT-CSO-PMI",
  "CDS-CSO-SVC": "MKT-CSO-PMI",
  "CCM-OCR-NRD": "MKT-CSO-PMI",
  "CCM-QTR-NRD": "MKT-CSO-PMI",
};
const unique = (xs: string[]) => [...new Set(xs.filter(Boolean))];
const plain = (obj: unknown): string => {
  if (Array.isArray(obj)) return obj.map(plain).join(" ");
  if (obj && typeof obj === "object") return Object.values(obj).map(plain).join(" ");
  return typeof obj === "string" && !/^https?:/.test(obj) ? obj : "";
};

function record(rule: Rule, v: Variant, inventory: Record<string, any>, i: number, version: string) {
  const e = v.entry;
  const item = inventory[rule.id];
  const terms: string[] = e.enriched?.terms ?? [];
  const related: string[] = e.enriched?.related ?? [];
  const references = [...terms, ...related].map((id) =>
    [id, inventory[id]?.name, ...(inventory[id]?.alts ?? [])].join(" ")).join(" ");
  const facets: Record<string, string[]> = {
    type: unique(v.scopes.map(s => s.type)),
    class: unique(v.scopes.map(s => s.grade)),
    path: unique(v.scopes.map(s => s.path)),
    affects: unique(v.scopes.map(s => s.party)),
    force: [e.force], ruleset: [rule.set], subset: [rule.subset],
    tag: item.category ? [item.category] : [],
    term: terms.map(id => inventory[id]?.name ?? id),
    control: item.controls ?? [],
    has: [
      e.notification?.length && "Notification", e.artifacts && "Artifacts",
      e.schema && "JSON schema", (e.timeframe_type || e.pain_timeframes) && "Timeframes",
      terms.length && "Definitions", related.length && "Related rules",
      rule.variants.length > 1 && "Variations",
    ].filter(Boolean) as string[],
  };
  const scopes = unique(v.scopes.map(s => [s.type, s.grade, s.path, s.party].join("|")));
  const codes = [rule.id, ...Object.keys(aliases).filter(key => aliases[key] === rule.id)];
  const entry: pagefind.CustomRecord = {
    language: "en",
    url: `/pagefind-test/rules/${rule.id}/?variant=${encodeURIComponent(v.id)}#${v.id}`,
    content: [rule.name, ...codes, ...codes.map(c => c.replaceAll("-", "")), rule.setName,
      rule.subsetName, rule.description, plain(e), references, ...Object.values(facets).flat()]
      .join(" ").replace(/\s+/g, " "),
    meta: { version, title: rule.name, rule: rule.id, variant: v.id, force: e.force, source: item.path },
    filters: { ...facets, scope: scopes, identifier: codes, variation: [v.id] },
    sort: { order: String(i + 1) },
  };
  return { entry, variant: { id: v.id, facets, scopes } };
}

export async function indexRules(model: Model) {
  const { index, errors } = await pagefind.createIndex();
  if (!index || errors.length) throw Error(errors.join("\n") || "Pagefind unavailable");
  try {
    const rules = [];
    for (const [i, rule] of model.rules.entries()) {
      const variants = [];
      for (const v of rule.variants) {
        const { entry, variant } = record(rule, v, model.document.info.enriched.index, i, String(model.document.info.version));
        const added = await index.addCustomRecord(entry);
        if (added.errors.length) throw Error(added.errors.join("\n"));
        variants.push(variant);
      }
      const { id, name, set, setName, subset, subsetName } = rule;
      rules.push({ id, name, set, setName, subset, subsetName, variants });
    }
    const result = await index.getFiles();
    if (result.errors.length) throw Error(result.errors.join("\n"));
    for (const file of result.files) await Bun.write("html/pagefind/" + file.path, file.content);
    await Bun.write("html/reader/catalog.json", JSON.stringify({ rules, aliases, profiles: Object.keys(model.profiles) }));
  } finally {
    await index.deleteIndex();
    await pagefind.close();
  }
}

// Each Zensical page starts its radio numbers at 1. Give the native controls
// stable version anchors and rule-specific group names before combining pages.
function bindTabs(html: string, rule: Rule) {
  if (rule.variants.length === 1) return html;
  let radios = 0, labels = 0, panels = 0;
  const root = "[data-rule-body] .tabbed-set";
  const annotated = new HTMLRewriter()
    .on(root + ' input[type="radio"]', { element(el) {
      el.setAttribute("name", "__tabbed_" + rule.id);
      el.setAttribute("id", rule.variants[radios++]!.id);
    } })
    .on(root + " .tabbed-labels label", { element(el) {
      el.setAttribute("for", rule.variants[labels++]!.id);
    } })
    .on(root + " .tabbed-block", { element(el) {
      const variant = rule.variants[panels++]!;
      el.setAttribute("data-variant", variant.id);
      el.setAttribute("data-force", variant.entry.force);
    } })
    .transform(html);
  if ([radios, labels, panels].some(n => n !== rule.variants.length))
    throw Error(`${rule.id}: incomplete Zensical tabs (${radios}/${labels}/${panels})`);
  return annotated;
}

// Package each complete body once. Pagefind still indexes its individual
// versions, and a profile can remove irrelevant panels without losing shared text.
export async function packageSections(rules: Rule[]) {
  const chunks = new Map<string, Record<string, string>>();
  for (const rule of rules) {
    const path = `html/rules/${rule.id}/index.html`;
    const source = await Bun.file(path).text();
    const html = bindTabs(source, rule);
    if (source !== html) await Bun.write(path, html);
    const chunk = chunks.get(rule.set) ?? {};
    let depth = 0, start = 0;
    for (const token of html.matchAll(/<\/?div\b[^>]*>/gi)) {
      const tag = token[0];
      if (!depth) {
        if (!tag.includes(`data-rule-body="${rule.id}"`)) continue;
        start = token.index!;
      }
      depth += tag.startsWith("</") ? -1 : 1;
      if (!depth) {
        chunk[rule.id] = html.slice(start, token.index! + tag.length);
        break;
      }
    }
    if (!chunk[rule.id]) throw Error(`Missing Zensical body for ${rule.id}`);
    chunks.set(rule.set, chunk);
  }
  for (const [set, chunk] of chunks)
    await Bun.write(`html/reader/${set}.json`, JSON.stringify(chunk));
}
