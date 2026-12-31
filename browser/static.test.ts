import { expect, test } from "bun:test";
import packageJson from "../package.json";
import { loadModel } from "../scripts/model";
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
    const variants = members.flatMap((r) => r.variants.map((v) => v.id));
    expect(Object.keys(chunk).sort()).toEqual(variants.sort());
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
      for (const variant of rule.variants) {
        const fragment = chunk[variant.id]!;
        expect(source.includes(fragment), variant.id).toBe(true);
        let statement = "";
        const anchors: string[] = [];
        new HTMLRewriter()
          .on("[data-variant]", { element(el) { anchors.push(el.getAttribute("id")!); } })
          .on(".statement", { text(chunk) { statement += chunk.text; } })
          .transform(fragment);
        expect(anchors).toEqual([variant.id]);
        expect(normalize(statement), variant.id).toBe(normalize(variant.entry.statement));
      }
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
