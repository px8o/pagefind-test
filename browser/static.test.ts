import { expect, test } from "bun:test";
import packageJson from "../package.json";
import { loadModel, type Rule } from "../scripts/model";
import { aliases } from "../scripts/records";

const base = "https://px8.org/pagefind-test/";
const { rules, profiles } = loadModel();
const sets = [...new Set(rules.map((rule) => rule.set))];
const page = (path: string) => Bun.file("html/" + path + "index.html").text();
const permalink = (id: string) => base + "rules/" + id + "/";
const sitemap = await Bun.file("html/sitemap.xml").text();
const locations = [...sitemap.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1]);

// Examine the response a crawler gets without executing any client scripts.
function inspect(html: string, url: string) {
  const links = new Set<string>(), canonical: string[] = [], variants: string[] = [];
  let title = "", heading = "", robots = "", refresh = "";
  new HTMLRewriter()
    .on("title", { text(chunk) { title += chunk.text; } })
    .on("h1", { text(chunk) { heading += chunk.text; } })
    .on('link[rel="canonical"]', { element(el) { canonical.push(el.getAttribute("href")!); } })
    .on("meta", { element(el) {
      const content = el.getAttribute("content") ?? "";
      if (el.getAttribute("name")?.toLowerCase() === "robots") robots += " " + content;
      if (el.getAttribute("http-equiv")?.toLowerCase() === "refresh") refresh = content;
    } })
    .on("a[href]", { element(el) {
      if (el.getAttribute("rel")?.includes("nofollow")) return;
      const target = new URL(el.getAttribute("href")!, url);
      target.hash = "";
      links.add(target.href);
    } })
    .on("[data-variant]", { element(el) { variants.push(el.getAttribute("data-variant")!); } })
    .transform(html);
  return { links, canonical, variants, title, heading, robots, refresh };
}

function normalize(text: string) {
  return text.replace(/&#(?:x([a-f0-9]+)|(\d+));/gi, (_, hex, dec) =>
    String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)))
    .replaceAll("&gt;", ">").replaceAll("&lt;", "<").replaceAll("&amp;", "&")
    .replaceAll("&apos;", "'").replaceAll("&quot;", '"').replaceAll("&nbsp;", " ")
    .replaceAll("’", "'").replace(/\s+/g, " ").trim();
}

// Preserve the boundary between paragraphs even if they include links or emphasis.
function texts(html: string, selector: string) {
  const values: string[] = [];
  new HTMLRewriter().on(selector, {
    element() { values.push(""); },
    text(chunk) { values[values.length - 1] += chunk.text; },
  }).transform(html);
  return values.map(normalize);
}

function checkBody(rule: Rule, body: string) {
  const ids = rule.variants.map((v) => v.id);
  const tabbed = ids.length > 1;
  const wrappers: string[] = [], anchors: string[] = [], labels: string[] = [];
  const panels: string[] = [], forces: string[] = [];
  let tabSets = 0;
  new HTMLRewriter()
    .on("div[data-rule-body]", { element(el) { wrappers.push(el.getAttribute("data-rule-body")!); } })
    .on(".tabbed-set", { element() { tabSets++; } })
    .on('.tabbed-set input[type="radio"]', { element(el) { anchors.push(el.getAttribute("id")!); } })
    .on(".tabbed-set label[for]", { element(el) { labels.push(el.getAttribute("for")!); } })
    .on(tabbed ? ".tabbed-set .tabbed-block" : "div[data-variant]", { element(el) {
      panels.push(el.getAttribute("data-variant")!);
      forces.push(el.getAttribute("data-force")!);
      if (!tabbed) anchors.push(el.getAttribute("id")!);
    } })
    .transform(body);
  expect(wrappers, rule.id).toEqual([rule.id]);
  expect(tabSets, rule.id).toBe(tabbed ? 1 : 0);
  expect(anchors, rule.id).toEqual(ids);
  expect(labels, rule.id).toEqual(tabbed ? ids : []);
  expect(panels, rule.id).toEqual(ids);
  expect(forces, rule.id).toEqual(rule.variants.map((v) => v.entry.force));
  if (tabbed) {
    const names = texts(body, ".tabbed-set label[for]").filter(Boolean);
    expect(new Set(names).size, rule.id).toBe(ids.length);
    expect(texts(body, ".tabbed-block").filter(Boolean), rule.id).toHaveLength(ids.length);
  }

  const statements = rule.variants.map((v) => normalize(v.entry.statement));
  const shared = new Set(statements).size === 1;
  expect(texts(body, ".statement"), rule.id).toEqual(shared ? [statements[0]] : statements);
  if (shared) {
    expect(texts(body, ".tabbed-set .statement"), rule.id).toEqual([]);
  } else {
    for (const [i, id] of ids.entries()) {
      const selector = '.tabbed-block[data-variant="' + id + '"] .statement';
      expect(texts(body, selector), id).toEqual([statements[i]]);
    }
  }

  const summaries = texts(body, "details summary");
  const inTabs = texts(body, ".tabbed-set details summary");
  const sharedSections = ["Change history"];
  const notes = rule.variants.map((v) => JSON.stringify(v.entry.notes ?? []));
  if (new Set(notes).size === 1) {
    if (notes[0] !== "[]") sharedSections.push("Notes");
  } else {
    for (const [i, id] of ids.entries()) {
      const selector = '.tabbed-block[data-variant="' + id + '"] details summary';
      expect(texts(body, selector).includes("Notes"), id).toBe(notes[i] !== "[]");
    }
  }
  for (const title of sharedSections) {
    expect(summaries.filter((s) => s === title), rule.id + " " + title).toHaveLength(1);
    expect(inTabs, rule.id).not.toContain(title);
  }
}

test("the project homepage links to the explorer and the full ruleset directory", async () => {
  const homepage = inspect(await page(""), base);
  expect(homepage.links.has(base + "explorer/")).toBe(true);
  for (const set of sets) expect(homepage.links.has(base + "rulesets/" + set + "/"), set).toBe(true);
});

for (const set of sets) {
  test(set + " has crawlable, canonical rule pages and matching reader sections", async () => {
    const directory = "rulesets/" + set + "/";
    const listing = inspect(await page(directory), base + directory);
    const chunk: Record<string, string> = await Bun.file("html/reader/" + set + ".json").json();
    const members = rules.filter((r) => r.set === set);
    expect(Object.keys(chunk).sort()).toEqual(members.map((r) => r.id).sort());
    for (const rule of members) {
      const url = permalink(rule.id);
      expect(listing.links.has(url), url).toBe(true);
      expect(locations.filter((loc) => loc === url)).toEqual([url]);
      const source = await page("rules/" + rule.id + "/");
      const rendered = inspect(source, url);
      expect(rendered.canonical).toEqual([url]);
      expect(rendered.robots, url).not.toMatch(/\b(?:noindex|none)\b/i);
      expect(rendered.title).toContain(rule.id);
      expect(rendered.heading).toContain(rule.id);
      expect(normalize(rendered.heading), url).toContain(normalize(rule.name));
      expect(rendered.variants).toEqual(rule.variants.map((v) => v.id));
      const body = chunk[rule.id]!;
      expect(source.includes(body), rule.id).toBe(true);
      checkBody(rule, body);
    }
  });
}

test("previous identifiers take crawlers and readers to the current rule", async () => {
  expect(aliases["CDS-CSO-PUB"]).toBe("MKT-CSO-PMI");
  for (const [previous, current] of Object.entries(aliases)) {
    const url = permalink(previous), target = permalink(current);
    const redirect = inspect(await page("rules/" + previous + "/"), url);
    expect(redirect.canonical).toEqual([target]);
    expect(redirect.links.has(target), previous).toBe(true);
    const destination = redirect.refresh.match(/^0\s*;\s*url\s*=\s*['"]?([^'"]+)/i)?.[1];
    expect(destination, previous).toBeTruthy();
    expect(new URL(destination!, url).href).toBe(target);
    expect(locations).not.toContain(url);
  }
});

test("reader catalog preserves Pagefind facet correlations and source ordering", async () => {
  const catalog = await Bun.file("html/reader/catalog.json").json();
  expect(catalog.aliases).toEqual(aliases);
  expect(catalog.profiles).toEqual(Object.keys(profiles));
  expect(catalog.rules).toHaveLength(rules.length);
  for (const [i, rule] of rules.entries()) {
    const item = catalog.rules[i];
    expect(item.id).toBe(rule.id);
    expect(item.set).toBe(rule.set);
    expect(item.variants).toHaveLength(rule.variants.length);
    for (const [j, variant] of rule.variants.entries()) {
      const indexed = item.variants[j];
      expect(indexed.id).toBe(variant.id);
      expect(indexed.facets.force).toEqual([variant.entry.force]);
      expect(indexed.scopes).toEqual(variant.scopes.map((s) =>
        [s.type, s.grade, s.path, s.party].join("|")));
    }
  }
});

test("Pagefind ships a matching English index and runtime for every variant", async () => {
  const entry = await Bun.file("html/pagefind/pagefind-entry.json").json();
  expect(entry.version).toBe(packageJson.dependencies.pagefind);
  expect(entry.languages.en.page_count).toBe(rules.flatMap((r) => r.variants).length);
  for (const asset of ["pagefind.js", "wasm.en.pagefind", "pagefind." + entry.languages.en.hash + ".pf_meta"]) {
    expect(Bun.file("html/pagefind/" + asset).size, asset).toBeGreaterThan(0);
  }
});
