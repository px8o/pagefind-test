import { expect, test } from "bun:test";
import { loadData } from "../scripts/profiles";
import { release } from "../scripts/records";
import { existsSync } from "node:fs";
import path from "node:path";

import packageJson from "../package.json";
const { document, rules } = loadData();
const html = await Bun.file("html/explorer/index.html").text();
const variants = rules.flatMap((rule) => rule.variants);
const entry = await Bun.file("html/pagefind/pagefind-entry.json").json();

test("static explorer and dedicated index agree on source, anchors and coverage", () => {
  expect(html).toContain('data-release="' + release(document) + '"');
  const anchors = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) expect(anchors.has(target)).toBe(true);
  const rendered = [...html.matchAll(/data-rule="([^"]+)"/g)].map((m) => m[1]);
  expect(rendered).toEqual(rules.map((r) => r.id));
  expect([...html.matchAll(/data-variant="([^"]+)"/g)].map((m) => m[1])).toEqual(
    variants.map((v) => v.id),
  );
  expect(entry.languages.en.page_count).toBe(variants.length);
  expect(entry.version).toBe(packageJson.dependencies.pagefind);
  expect(existsSync("html/pagefind/wasm.en.pagefind")).toBe(true);
  expect(existsSync("html/pagefind/pagefind." + entry.languages.en.hash + ".pf_meta")).toBe(true);
});

test("all local navigation, scripts, fonts and styles resolve under the mounted project", async () => {
  for (const page of ["index.html", "about/index.html", "explorer/index.html", "documentation/index.html"]) {
    const source = await Bun.file("html/" + page).text();
    if (page === "documentation/index.html") {
      expect(source).toContain('href="../explorer/"');
      const assessment = source.split('<section id="evaluation">')[1]!.split("</section>")[0]!;
      expect(assessment.match(/<h3>\d+\. /g)).toHaveLength(10);
      expect(source.match(/<a class="capture" href="screens\//g)).toHaveLength(5);
      expect(source).toContain("bun run preview");
      expect(source).toContain("http://127.0.0.1:4178/pagefind-test/explorer/");
      expect(source).not.toContain("{{");
      for (const [, target] of source.matchAll(/href="#([^"]+)"/g)) {
        expect(source).toContain('id="' + target + '"');
      }
    } else {
      expect(source).toContain('class="top-link docs-link"');
    }
    expect(source).not.toMatch(/<(?:img|script)\b[^>]*src="(?:https?:)?\/\//i);
    for (const [, ref] of source.matchAll(/\s(?:src|href)="([^"]+)"/g)) {
      if (ref!.startsWith("#") || /^(https?:|mailto:)/.test(ref!)) continue;
      const url = new URL(ref!, "https://example.org/test/" + page);
      expect(url.pathname.startsWith("/test/"), ref).toBe(true);
      const file = path.join(
        "html",
        url.pathname.slice(6),
        url.pathname.endsWith("/") ? "index.html" : "",
      );
      expect(existsSync(file), file).toBe(true);
    }
  }
  expect(html).not.toContain("fedramp-consolidated-rules.json");
  expect(html).not.toContain("fonts.googleapis.com");
  expect(html).toContain("Unofficial preview");
});
