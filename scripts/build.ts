import { cp, rm } from "node:fs/promises";
import { loadModel, type Rule } from "./model";
import { aliases, indexRules, packageSections } from "./records";
import { ruleBody } from "./rule-page";
import { visitRequirements } from "../rules/tools/rules/traversal";

const escape = (text: string) => Bun.escapeHTML(text);
const label = (text: string) => escape(text).replaceAll("[", "&#91;").replaceAll("]", "&#93;").replaceAll("|", "&#124;");
const title = (r: Rule) => r.id + " · " + r.name;
const quoted = (s: string) => JSON.stringify(s);
const ruleLink = (r: Rule, base = "") => `[${label(title(r))}](${base}rules/${r.id}/index.md)`;
const sets = (rs: Rule[], key: "set" | "subset") => [...new Set(rs.map(r => r[key]))]
  .map(value => rs.filter(r => r[key] === value));

async function page(path: string, name: string, body: string, meta = "") {
  await Bun.write("src/" + path, `---\ntitle: ${quoted(name)}\n${meta}---\n\n# ${label(name)}\n\n${body.trim()}\n`);
}

const { rules, document, profiles } = loadModel();
const groups = sets(rules, "set");
const profileRows: string[] = [];
await Promise.all(["src", "html"].map(dir => rm(dir, { recursive: true, force: true })));
for (const [name, profile] of Object.entries(profiles)) {
  await Bun.write(`output/${name}.json`, JSON.stringify(profile));
  let count = 0;
  visitRequirements(profile, () => { count++; });
  const [type, grade] = name.split("-");
  profileRows.push(`| [${name}](../explorer/?type=${type}&class=${grade}&affects=Providers) | ${count} |`);
}

const book = ['"index.md"'];
const list = [];
for (const group of groups) {
  const { set, setName } = group[0]!;
  const setTitle = `${set} · ${setName}`;
  const file = `rulesets/${set}/index.md`;
  const pages = [quoted(file)];
  list.push(`| [${set}](${file}) | [${label(setName)}](${file}) | ${group.length} |`);
  const sections = sets(group,"subset").map(rs => {
    const { subset, subsetName, description } = rs[0]!;
    return `## ${label(subsetName)}\n\n${label(description || "")}\n\n${rs.map(r => "- " + ruleLink(r, "../../")).join("\n")}\n\n[Read ${subset} together](../../explorer/?subset=${subset})`;
  });
  await page(file, setTitle, `Unofficial v34 draft · ${group.length} rules · [Read this set in Explorer](../../explorer/?ruleset=${set})\n\n${sections.join("\n\n")}`);
  for (const r of group) {
    const path = `rules/${r.id}/index.md`;
    const former = Object.keys(aliases).filter(k => aliases[k] === r.id);
    const note = former.length ? `This draft moves ${former[0]} here and consolidates material from ${former.slice(1).join(", ")}.\n\n` : "";
    const description = "Unofficial FedRAMP v" + document.info.version + " draft. " + title(r) +
      (former.length ? " (formerly " + former[0] + ")" : "") + ". Read the requirements and applicability for " + r.setName + ".";
    await page(path, title(r), `Unofficial v34 draft · [${r.subset}](../../${file}) · [Read in Explorer](../../explorer/?subset=${r.subset}#${r.id})

${note}${ruleBody(r, document)}`, `description: ${quoted(description)}\n`);
    pages.push(`{ ${quoted(title(r))} = ${quoted(path)} }`);
  }
  book.push(`{ ${quoted(setTitle)} = [${pages.join(", ")}] }`);
}
const nav = `nav = [
  { "Rulebook" = [${book.join(", ")}] },
  { "Explorer" = "explorer/index.md" },
  { "Documentation" = "documentation/index.md" },
  { "About" = "about.md" }
]`;
await Bun.write(".site.toml", (await Bun.file("zensical.toml").text()).replace("# RULE_NAVIGATION", () => nav));

const pick = (id: string) => ruleLink(rules.find(r => r.id === id)!);
await page("index.md", "FedRAMP rulebook", `This unofficial preview covers **${rules.length} rules** in **${groups.length} rulesets** from the v34 working draft. Use the [official FedRAMP site](https://www.fedramp.gov/) for current guidance.

Open a rule to read its requirements for each class. To compare requirements or read a selection in sequence, choose a profile in Explorer.

[Explore rules](explorer/index.md){ .md-button .md-button--primary }
[Read the evaluation](documentation/index.md#evaluation){ .md-button }

## Find a rule

Use the search box above for a rule ID or phrase, or browse by ruleset below.

- ${pick("MKT-CSO-PMI")} (formerly CDS-CSO-PUB)
- ${pick("CDS-CSO-UTC")}
- ${pick("FRC-APS-ATO")}

## Rulesets

| ID | Ruleset | Rules |
| --- | --- | ---: |
${list.join("\n")}`);

const fallback = groups.map(rs => `<h2>${escape(rs[0]!.setName)}</h2><ul>${rs.map(r => `<li><a href="../rules/${r.id}/">${escape(title(r))}</a></li>`).join("")}</ul>`).join("\n");
await page("explorer/index.md", "Rules explorer", (await Bun.file("reader/explorer.md").text()).replace("<!-- DIRECTORY -->", () => fallback),
  "hide:\n  - navigation\n  - toc\nsearch:\n  exclude: true\n");
await cp("reader", "src/reader", { recursive: true, filter: src => !src.endsWith(".md") });
await cp("documentation/screens", "src/documentation/screens", { recursive: true });
await cp("about.md", "src/about.md");
const total = rules.reduce((n,r) => n + r.variants.length, 0);
const evaluation = await Bun.file("EVALUATION.md").text();
const docs = (await Bun.file("documentation/index.md").text())
  .replace("READER_MEASUREMENTS", process.env.GITHUB_ACTIONS ? "READER_MEASUREMENTS" : "See the [published measurements](https://px8.org/pagefind-test/documentation/#measurement) for the most recent hosted sample.")
  .replace("<!-- EVALUATION -->", () => evaluation)
  .replace("<!-- PROFILE_ROWS -->", () => profileRows.join("\n"))
  .replace("<!-- TOTAL -->", `${rules.length} rules across ${groups.length} rulesets, with ${total} distinct versions of their requirements`);
await page("documentation/index.md", "Prototype documentation", docs);

const built = Bun.spawnSync([".venv/bin/zensical", "build", "-f", ".site.toml", "--clean", "--strict"], { stdout: "inherit", stderr: "inherit" });
if (built.exitCode) throw Error("Zensical build failed");

for (const [old, id] of Object.entries(aliases)) {
  if (!rules.some(r => r.id === id) || rules.some(r => r.id === old)) throw Error(`Invalid alias ${old}`);
  await Bun.write(`html/rules/${old}/index.html`, `<!doctype html><html lang="en"><meta charset="utf-8">
<title>${old} moved to ${id}</title><link rel="canonical" href="https://px8.org/pagefind-test/rules/${id}/">
<meta http-equiv="refresh" content="0;url=../${id}/"><a href="../${id}/">Read ${id} in the unofficial v34 draft</a></html>`);
}
await packageSections(rules);
await indexRules({ rules, document, profiles });
console.log(`Built ${rules.length} native pages, ${groups.length} rulesets and ${total} Pagefind records`);
if (process.argv.includes("--dev")) await import("./preview");
