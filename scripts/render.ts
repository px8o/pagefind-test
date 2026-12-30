import { readFileSync } from "node:fs";
import { type ExplorerRule, type ExplorerVariant } from "./explorer-data";
import { ruleHistory, setDetails, statementHtml, statementList, variantDetails } from "./details";
import type { RulesDocument } from "../rules/tools/src/types";
import { facets, release } from "./records";

const esc = Bun.escapeHTML;
const label = (value: string) => (value === "rev5" ? "Rev5" : value);
const headings = {
  type: "Certification type",
  class: "Certification class",
  affects: "Affected party",
  force: "Force",
  path: "Certification path",
  ruleset: "Ruleset",
  subset: "Subset",
  has: "Rule features",
  status: "Ruleset status",
  tag: "Category",
};
type Facet = keyof typeof headings;

function icons() {
  const directory = Array.from(
    new Bun.Glob(".venv/lib/python*/site-packages/zensical_ui/templates/.icons/lucide").scanSync({
      onlyFiles: false,
    }),
  )[0];
  if (!directory) throw new Error("Install Zensical in .venv first");
  const names = [
    "link",
    "search",
    "sliders-horizontal",
    "list",
    "chevron-down",
    "chevron-right",
    "circle-help",
    "copy",
    "arrow-up-right",
    "chevrons-up-down",
    "book-open",
    "x",
  ];
  return `<svg aria-hidden="true" width="0" height="0" class="symbols">${names
    .map((name) => {
      const svg = readFileSync(`${directory}/${name}.svg`, "utf8");
      return svg.replace("<svg ", `<symbol id="i-${name}" `).replace("</svg>", "</symbol>");
    })
    .join("")}</svg>`;
}
const icon = (name: string) =>
  `<svg aria-hidden="true" class="ui-icon"><use href="#i-${name}"></use></svg>`;
const details = (summary: string, html: string, kind = "support") =>
  html
    ? `<details class="${kind}"><summary>${icon("chevron-right")}${summary}</summary><div class="note-body">${html}</div></details>`
    : "";

function filters(rules: ExplorerRule[], document: RulesDocument) {
  const rows = rules.flatMap((rule) => rule.variants.map((v) => facets(v, rule)));
  const profiles = Object.entries(document.info.meta.profiles).flatMap(([type, keys]) =>
    keys.map(
      (key) =>
        `<option value="${type}-${key.toUpperCase()}">${label(type)} · Class ${key.toUpperCase()}</option>`,
    ),
  );
  const names = new Map(
    rules.flatMap(
      (r) =>
        [
          [r.ruleset, r.rulesetName],
          [r.subset, r.subsetName],
        ] as const,
    ),
  );
  const groups = (Object.keys(headings) as Facet[]).map((key) => {
    const values = [...new Set(rows.flatMap((v) => v[key]))];
    if (!values.length) return "";
    if (key === "affects")
      values.sort((a, b) => Number(b === "Providers") - Number(a === "Providers") || a.localeCompare(b));
    if (key === "force") {
      const order = ["MUST", "MUST NOT", "SHOULD", "SHOULD NOT", "MAY"];
      values.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    }
    const choices = values
      .map((value) => {
        const name = names.get(value);
        return `<label><input type="checkbox" name="${key}" value="${esc(value)}"><span>${name ? `<b>${esc(value)}</b> ${esc(name)}` : esc(label(value))}</span><small></small></label>`;
      })
      .join("");
    return `<details class="facet ${key === "subset" || key === "ruleset" ? key + "-choices" : key}" ${["type", "class", "affects", "force", "path"].includes(key) ? "open" : ""}>
      <summary>${headings[key]}${icon("chevron-down")}</summary>
      <div class="options" role="group" aria-label="${headings[key]}">${choices}</div>
    </details>`;
  });
  return `<details id="filters" class="rail" open inert>
    <summary>${icon("sliders-horizontal")} Filters <span id="chosen"></span>${icon("chevron-down")}</summary>
    <div class="filter-inner">
      <label for="provider-profile">Provider profile</label>
      <select id="provider-profile"><option value="">All profiles</option>${profiles.join("")}</select>
      ${groups.join("")}
      <button id="show-results" type="button">View results</button>
    </div></details>`;
}

function coverage(variant: ExplorerVariant) {
  const { type, profile } = variant.filters;
  if (!profile.length) return [...type.map(label), "Class independent"].join(" · ");
  return type
    .map((t) => {
      const classes = profile.filter((p) => p.startsWith(t + "-")).map((p) => p.split("-")[1]);
      return `<span data-type="${esc(t)}">${esc(label(t))} ${classes.join(", ")}</span>`;
    })
    .join("");
}

function article(rule: ExplorerRule, doc: RulesDocument) {
  const id = esc(rule.id);
  const history = ruleHistory(rule);
  const variants = rule.variants
    .map((v) => {
      const { force } = v.entry;
      const extra = variantDetails(v, doc);
      return `<div data-variant="${esc(v.id)}" data-force="${esc(force)}" data-facets="${esc(JSON.stringify(facets(v, rule)))}">
      <div class="conditions"><strong class="force">${esc(force)}</strong><b>${esc(v.filters.affects.join(", "))}</b>
        <span class="coverage">${coverage(v)}</span>${v.filters.path.length ? `<span>${esc(v.filters.path.join(" & "))}</span>` : ""}
      </div>
      <p class="statement">${statementHtml(v)}</p>${statementList(v)}
      ${v.entry.notification?.length ? '<div class="notice"><strong>Notification requirement</strong> · See supporting information below.</div>' : ""}
      ${details("Supporting information", extra)}
    </div>`;
    })
    .join("");
  return `<article id="${id}" data-rule="${id}" tabindex="-1">
    <header><h4>${esc(rule.name)}</h4><a class="rule-link" title="Permalink to ${id}" href="#${id}">${id} ${icon("link")}</a></header>
    ${variants}${details("Change history", history, "history")}
  </article>`;
}

export function render(rules: ExplorerRule[], doc: RulesDocument) {
  const grouped = Map.groupBy(rules, (r) => r.ruleset);
  const toc: string[] = [],
    content: string[] = [];
  for (const [id, items] of grouped) {
    const first = items[0]!;
    const name = esc(first.rulesetName);
    const links: string[] = [],
      sections: string[] = [];
    for (const [subset, children] of Map.groupBy(items, (r) => r.subset)) {
      const child = children[0]!;
      links.push(`<a href="#${subset}" data-for="${subset}">${esc(child.subsetName)}</a>`);
      sections.push(`<section class="subset" id="${subset}">
        <h3>${esc(child.subsetName)} <span>${subset}</span></h3>
        <p class="description">${esc(child.subsetDescription)}</p>
        ${children.map((rule) => article(rule, doc)).join("")}</section>`);
    }
    toc.push(`<div data-for="${id}"><a href="#${id}"><b>${id}</b> <span>${name}</span></a>
      <div class="subnav">${links.join("")}</div></div>`);
    content.push(`<section class="ruleset" id="${id}">
      <h2><span>${id}</span>${name}</h2>
      ${details("Purpose and effective dates", setDetails(first), "purpose")}
      ${sections.join("")}</section>`);
  }
  const version = esc(release(doc));
  return `---
title: Rules Explorer
description: Browse the ${version} rules for providers, agencies, assessors, advisors and FedRAMP. Search by rule ID, filter by profile or compare requirements across classes.
search:
  exclude: true
explorer: true
---
<div id="explorer" data-release="${version}">
${icons()}
<div class="intro">
  <div class="title-row"><h1>Rules Explorer</h1><a class="version" href="../about/">${version}</a></div>
  <p>Search the FedRAMP Consolidated Rules for 2026.</p>
  <div id="search-box" inert>
    ${icon("search")}<input id="rule-search" aria-label="Search rules" placeholder="Search by keyword, phrase, or rule ID…" type="search" maxlength="180" autocomplete="off"><kbd>/</kbd>
  </div>
</div>
${filters(rules, doc)}
<div class="reader">
  <noscript><p>All rules are shown. Use Find in your browser to search this page.</p></noscript>
  <p id="search-error" role="alert" hidden>Search is unavailable. All rules are shown. Use Find in your browser or reload to retry.</p>
  <div id="remove-filters"></div>
  <div class="toolbar">
    <span id="result-count" role="status" aria-atomic="true">${rules.length} rules in ${grouped.size} rulesets</span>
    <button type="button" id="clear-all" hidden>Clear all</button>
    <button type="button" id="expand" inert>${icon("chevrons-up-down")}<span>Expand details</span></button>
    <button type="button" id="share" inert>${icon("copy")}Copy link</button>
  </div>
  <div id="feedback" role="status"></div>
  <div id="no-results" hidden><h2>No matching rules</h2><p>Try a shorter phrase or remove a filter.</p><button type="button">Clear search and filters</button></div>
  <div id="results">${content.join("")}</div>
</div>
<details class="rail" id="outline" open>
  <summary class="outline-title">${icon("list")} On this page</summary>
  <nav class="toc" aria-label="Matching rulesets">${toc.join("")}</nav>
</details>
</div>`;
}
