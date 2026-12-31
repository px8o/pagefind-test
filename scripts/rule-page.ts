import type { Model, Rule, Scope, Variant } from "./model";
import type {
  EffectiveDates,
  EffectiveEntry,
  FrrDocumentInfo,
  RuleNotification,
  TimeframeType,
} from "../rules/tools/rules/types";

// The v34 JSON contains administrative_actions in addition to the upstream types.
type Entry = Variant["entry"] & { administrative_actions?: string[] };
type WriteText = (source: string) => string;
type Index = Model["document"]["info"]["enriched"]["index"];
const typeName = (type: string) => (type === "rev5" ? "Rev5" : type);
const unique = (values: string[]) => [...new Set(values)];
const paragraphs = (parts: (string | undefined)[]) => parts.filter(Boolean).join("\n\n");

// Source strings are data, not arbitrary Markdown. Preserve the limited inline
// emphasis and HTTPS links used by the rules, and link only real FRR targets.
function plain(value: string) {
  return value.replace(/[\r\n]+/g, " ").replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("|", "&#124;")
    .replace(/([\\`*_[\]{}])/g, "\\$1");
}

function link(label: string, url?: string) {
  return url && /^https:\/\/[^\s<>"\\]+$/i.test(url)
    ? `[${plain(label)}](${url.replaceAll("(", "%28").replaceAll(")", "%29")})`
    : plain(label);
}

function writer(index: Index, self: string): WriteText {
  return (source) => {
    const token = /\[([^\]\n]+)\]\((https:\/\/[^)\s]+)\)|\*\*([^*\n]+)\*\*|\b_([^_\n]+)_\b|\b(?:[A-Z][A-Z0-9]+(?:-[A-Z0-9]+){2,}|MUST(?: NOT)?|SHOULD(?: NOT)?|MAY)\b/g;
    let out = "", cursor = 0;
    for (const match of source.matchAll(token)) {
      const [word, label, url, strong, emphasis] = match;
      out += plain(source.slice(cursor, match.index));
      if (label) out += link(label, url);
      else if (strong) out += `**${plain(strong)}**`;
      else if (emphasis) out += `_${plain(emphasis)}_`;
      else if (!word.includes("-")) out += `**${word}**`;
      else if (word !== self && index[word]?.kind === "FRR") out += `[${word}](../${word}/index.md)`;
      else out += word;
      cursor = match.index + word.length;
    }
    return out + plain(source.slice(cursor));
  };
}

function details(title: string, body: string, kind = "info") {
  if (!body) return "";
  return `??? ${kind} "${title}"\n\n` + body.split("\n").map((line) => line ? "    " + line : "").join("\n");
}

function list(items: string[] | undefined, write: WriteText, numbered = false) {
  return items?.map((item, i) => `${numbered ? i + 1 + "." : "-"} ${write(item)}`).join("\n") ?? "";
}

function duration(value: number, unit: TimeframeType) {
  const units = unit === "bizdays" ? "business days" : unit;
  return value + " " + (value === 1 ? units.replace(/s$/, "") : units);
}

function timeframes(entry: Entry) {
  const { timeframe_num: n, timeframe_type: unit, timeframe_num_min: min, timeframe_num_max: max } = entry;
  const parts: string[] = [];
  if (unit && n != null) parts.push("**Timeframe** · " + duration(n, unit));
  if (unit && min != null && max != null) parts.push(`**Timeframe** · ${min}–${duration(max, unit)}`);
  if (entry.pain_timeframes) {
    const rows = ["| PAIN | Activity | Timeframe |", "| --- | --- | --- |"];
    for (const [level, activities] of Object.entries(entry.pain_timeframes)) {
      for (const value of Object.values(activities)) {
        rows.push(`| N${level} | ${plain(value.description)} | ${duration(value.timeframe_num, value.timeframe_type)} |`);
      }
    }
    parts.push(rows.join("\n"));
  }
  return paragraphs(parts);
}

function dates(d: EffectiveDates) {
  return [
    `- Obtain · ${d.obtain}`,
    `- Maintain · ${d.maintain}`,
    `- Default grace date · ${d.grace.default}`,
    `- Grace until next assessment · ${d.grace.until_next_assessment ? "Yes" : "No"}`,
    ...(d.grace.expires ? [`- Grace expires · ${d.grace.expires}`] : []),
  ].join("\n");
}

function schedule(info: FrrDocumentInfo, entry: Entry, types: string[], write: WriteText, title = "Effective dates") {
  const parts: string[] = [], warnings: string[] = [];
  const add = (label: string, effective?: EffectiveEntry) => {
    if (!effective) return;
    if (effective.warnings) warnings.push(...effective.warnings.map(write));
    const content = paragraphs([
      effective.date && dates(effective.date),
      list(effective.comments, write),
      effective.signup_url && link("Sign up", effective.signup_url),
    ]);
    if (content) parts.push(`**${label}**\n\n${content}`);
  };
  if (entry.effective_date) add("Rule dates", { date: entry.effective_date });
  if (info.effective) add("Ruleset dates", info.effective);
  else for (const type of types) {
    if (type === "20x" || type === "rev5") add(typeName(type) + " ruleset dates", info[type]?.effective);
  }
  return paragraphs([...warnings, details(title, paragraphs(parts))]);
}

function notification(n: RuleNotification, write: WriteText) {
  const label = `**${plain(n.party)}** · ${plain(n.method)}${n.optional ? " (optional)" : ""}`;
  let target = write(n.name);
  if (n.url || n.target.startsWith("https://")) target = link(n.name, n.url ?? n.target);
  else if (n.method === "email" && /^[\w.+-]+@[\w.-]+$/.test(n.target)) {
    target = `[${plain(n.name)}](mailto:${n.target})`;
  } else if (n.name !== n.target) target += ` (${write(n.target)})`;
  return paragraphs([`${label} · ${target}`, list(n.notes, write)]);
}

function supporting(entry: Entry, write: WriteText, index: Index, self: string) {
  const sections: string[] = [];
  for (const [type, items] of Object.entries(entry.artifacts ?? {})) {
    const title = type === "all" ? "Artifacts" : typeName(type) + " artifacts";
    sections.push(`**${title}**\n\n${list(items, write)}`);
  }
  if (entry.schema) sections.push("**JSON schema** · " + link(entry.schema.name, entry.schema.url));
  if (entry.reference) sections.push("**Reference** · " + link(entry.reference, entry.reference_url));
  if (entry.controls?.length) {
    const mapped = index[self]?.controls;
    if (mapped?.length) sections.push("**Mapped controls** · " + mapped.map(plain).join(", "));
    sections.push("**OSCAL identifiers** · " + entry.controls.map(plain).join(", "));
  }
  if (entry.examples) {
    for (const example of entry.examples) {
      sections.push(paragraphs([
        "**" + plain(example.id) + "**",
        "**Key tests**",
        list(example.key_tests, write),
        "**Examples**",
        list(example.examples, write),
      ]));
    }
  }
  const contents = [
    entry.artifacts && "artifacts",
    entry.schema && "JSON schema",
    entry.reference && "reference",
    entry.controls?.length && "controls",
    entry.examples?.length && "examples",
  ].filter(Boolean).join(", ");
  return details(contents.replace(/^./, c => c.toUpperCase()), paragraphs(sections), "example");
}

function definitions(ids: string[], document: Model["document"], write: WriteText, index: Index, title = "Defined terms") {
  const bodies = ids.map((id) => {
    const bucket = index[id]?.path.split("/")[3];
    const d = (bucket === "all" || bucket === "20x" || bucket === "rev5")
      ? document.FRD.data[bucket]?.[id] : undefined;
    if (!d) throw Error("Missing enriched definition " + id);
    const aliases = unique([...(d.acronym ? [d.acronym] : []), ...d.alts])
      .filter((s) => s.toLowerCase() !== d.term.toLowerCase());
    return paragraphs([
      `**${plain(d.term)}** · ${plain(id)}`,
      write(d.definition),
      aliases.length ? "**Also called** · " + aliases.map(plain).join(", ") : "",
      list(d.notes, write),
      d.reference && link(d.reference, d.reference_url ?? d.referenceurl),
    ]);
  });
  return details(`${title} (${bodies.length})`, bodies.join("\n\n---\n\n"), "question");
}

// Keep path, party and framework paired. Combining labels independently would
// incorrectly suggest, for example, that every pathway supports every class.
function applicability(scopes: Scope[]) {
  const routes = new Map<string, string[]>(), classes = new Map<string, string[]>();
  for (const s of scopes) {
    const type = typeName(s.type);
    const key = [s.party, s.path, type].filter(Boolean).join(" · ");
    if (!routes.has(key)) routes.set(key, []);
    if (s.grade) {
      routes.get(key)!.push(s.grade);
      if (!classes.has(type)) classes.set(type, []);
      classes.get(type)!.push(s.grade);
    }
  }
  const label = (route: string, grades: string[]) =>
    plain(route) + (grades.length ? " " + unique(grades).sort().join(", ") : "");
  const heading = [...classes].map(([type, grades]) => label(type, grades)).join(" · ");
  const audiences = unique(scopes.map((s) => [s.party, s.path].filter(Boolean).join(" · ")));
  return {
    heading: heading || "Profile-independent responsibility",
    routes: audiences.length === 1
      ? plain(audiences[0]!)
      : [...routes].map(([key, grades]) => label(key, grades)).join("  \n"),
  };
}

// Class tabs can share a statement even when the supporting list changes.
// Compare complete Markdown fields, including labels, links and list order.
function fields(rule: Rule, document: Model["document"]) {
  const index: Index = document.info.enriched.index;
  const info = document.FRR[rule.set]!.info;
  const write = writer(index, rule.id);
  const versions = rule.variants;
  function common(select: (v: Variant) => string[]) {
    const values = versions.map(select);
    return unique(values[0]!).filter(id => values.every(set => set.includes(id)));
  }
  const types = (v: Variant) => v.scopes.map(s => s.type);
  const allTypes = unique(versions.flatMap(types));
  const sharedTerms = common(v => v.entry.enriched?.terms ?? []);
  const sharedLinks = common(v => v.entry.enriched?.related ?? []);
  const related = (ids: string[], title = "Related rules and indicators") => details(title,
    ids.map(id => `- ${write(id)} · ${plain(index[id]?.name ?? id)}`).join("\n"), "abstract");

  return versions.map((v) => {
    const e: Entry = v.entry;
    const changes = e.updated.map((item) =>
      `- **${plain(item.version)}** · ${write(item.comment)}${item.issue ? " · " + link("Source issue", item.issue) : ""}`);
    const controls = Object.entries(e.rev5_controls_list ?? {}).map(([family, ids]) =>
      `- **${plain(family)}** · ${ids.map(plain).join(", ")}`);
    const designation = e.designation && index["FRD-" + e.designation]?.name;
    const actions = e.administrative_actions ?? e.corrective_actions;
    const terms = (e.enriched?.terms ?? []).filter(id => !sharedTerms.includes(id));
    const links = (e.enriched?.related ?? []).filter(id => !sharedLinks.includes(id));
    // Framework dates belong to the whole rule. Keep them outside class
    // panels, with the framework explicitly named when both are present.
    let dates = schedule(info, e, allTypes, write);
    if (versions.length > 1 && !info.effective && allTypes.length > 1) {
      const general = schedule(info, e, [], write, "Rule dates");
      const calendars = allTypes.map(type => {
        const text = schedule(info, { ...e, effective_date: undefined }, [type], write, typeName(type) + " effective dates");
        return text && paragraphs(['<div markdown="1" data-calendar="' + type + '">', text, '</div>']);
      });
      dates = paragraphs([general, ...calendars]);
    }
    return {
      statement: write(e.statement) + "\n{: .statement }",
      numbered: list(e.following_information, write, true),
      bullets: list(e.following_information_bullets, write),
      timing: timeframes(e),
      danger: e.danger && `!!! danger "Warning"\n\n    ${write(e.danger)}`,
      actions: actions?.length ? "**Administrative actions**\n\n" + list(actions, write) : "",
      controls: controls.length ? details("Rev5 controls by family", controls.join("\n"), "abstract") : "",
      designation: e.designation && `**Designation** · ${designation ? plain(designation) + " · " : ""}${e.designation}`,
      notes: details("Notes", list(e.notes, write), "note"),
      notifications: e.notification?.length
        ? details("Notifications", paragraphs(e.notification.map((n) => notification(n, write))), "warning")
        : "",
      supporting: supporting(e, write, index, rule.id),
      otherLinks: related(links, "Additional related rules and indicators"),
      links: related(sharedLinks),
      otherTerms: definitions(terms, document, write, index, "Additional defined terms"),
      terms: definitions(sharedTerms, document, write, index),
      dates,
      history: details("Change history", changes.join("\n"), "quote"),
    };
  });
}

// Combine paths only when they cover the same grades in a framework.
function scopeLine(scopes: Scope[]) {
  const lines: string[] = [];
  for (const party of unique(scopes.map(s => s.party))) {
    const selected = scopes.filter(s => s.party === party);
    const parts: string[] = [plain(party)];
    for (const type of unique(selected.map(s => s.type))) {
      const routes = selected.filter(s => s.type === type);
      const groups = new Map<string, string[]>();
      for (const path of unique(routes.map(s => s.path))) {
        const grades = unique(routes.filter(s => s.path === path).map(s => s.grade)).sort().join(", ");
        if (!groups.has(grades)) groups.set(grades, []);
        if (path) groups.get(grades)!.push(plain(path));
      }
      for (const [grades, paths] of groups) {
        const label = [typeName(type), grades].filter(Boolean).join(" ");
        parts.push(plain(label) + (paths.length ? " (" + paths.join(" and ") + ")" : ""));
      }
    }
    lines.push(parts.filter(Boolean).join(" · "));
  }
  return lines.join("  \n");
}

function tabLabel(v: Variant, peers: Variant[]) {
  const grades = unique(v.scopes.map(s => s.grade)).sort();
  // If a future draft gives two frameworks different wording at the same
  // grade, class alone could not identify that choice.
  if (!grades[0] || peers.some(p => p !== v && p.scopes.some(s => grades.includes(s.grade))))
    return applicability(v.scopes).heading;
  return (grades.length > 1 ? "Classes " : "Class ") + grades.join(", ");
}

/** Native Markdown on the permanent page is also the source of the combined reader. */
export function ruleBody(rule: Rule, document: Model["document"]): string {
  const rows = fields(rule, document);
  const first = rows[0]!;
  if (rows.length === 1) {
    const v = rule.variants[0]!;
    const { heading, routes } = applicability(v.scopes);
    return paragraphs([
      `<div markdown="1" data-rule-body="${rule.id}" data-variant="${v.id}" id="${v.id}" data-force="${v.entry.force}">`,
      "## " + heading + " { .rule-scope }", routes + "\n{: .rule-scope }",
      ...Object.values(first), "</div>",
    ]);
  }

  const keys = Object.keys(first) as (keyof typeof first)[];
  const changed = keys.filter(k => rows.some(row => row[k] !== first[k]));
  if (!changed.length) throw Error("No presentation difference for " + rule.id);
  const shared = keys.filter(k => !changed.includes(k));
  const before = shared.filter(k => keys.indexOf(k) < keys.indexOf(changed[0]!));
  const after = shared.filter(k => !before.includes(k));
  const tabs = rows.map((row, i) => {
    const label = tabLabel(rule.variants[i]!, rule.variants);
    const differences = paragraphs(changed.map(k => row[k])) || "No additional requirements for this class.";
    return `=== "${label}"\n\n` + differences.split("\n").map(line => line ? "    " + line : "").join("\n");
  });
  const scope = scopeLine(rule.variants.flatMap(v => v.scopes));
  return paragraphs([
    `<div markdown="1" data-rule-body="${rule.id}">`,
    scope + "\n{: .rule-scope }",
    ...before.map(k => first[k]),
    ...tabs,
    ...after.map(k => first[k]),
    "</div>",
  ]);
}
