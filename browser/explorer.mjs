// Run after building and starting the preview server. All browser requests stay on that origin.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://127.0.0.1:4178/pagefind-test/";
const explorer = new URL("explorer/", base.endsWith("/") ? base : base + "/");
const root = new URL("../", import.meta.url);
const source = JSON.parse(readFileSync(new URL("rules/fedramp-consolidated-rules.json", root)));
const entries = ({ FRR }) =>
  Object.values(FRR).flatMap(({ data }) =>
    Object.values(data).flatMap((bucket) => Object.values(bucket).flatMap(Object.entries)),
  );
const allRules = entries(source);
const ids = (rows) => rows.map(([id]) => id).sort();
const normalize = (text) => text.replace(/\s+/g, " ").trim();
const pick = (name, value) => `#filters input[name="${name}"][value="${value}"]`;
const articles = "article[data-rule]";
const ready = "#explorer[data-ready]";
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });

async function openPage(options = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, ...options });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === explorer.origin ? route.continue() : route.abort();
  });
  return page;
}

async function visibleIds(page) {
  return page.locator(articles + ":visible").evaluateAll((rows) => rows.map((r) => r.id).sort());
}

async function reveal(page, selector) {
  const field = page.locator(selector);
  for (const detail of await field.locator("xpath=ancestor::details").all()) {
    if (!(await detail.evaluate((el) => el.open))) await detail.locator(":scope > summary").click();
  }
  return field;
}

async function desktop() {
  const page = await openPage();
  const errors = [];
  const requests = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  const visit = async (suffix = "") => {
    await page.goto(explorer.href + suffix);
    await page.waitForSelector(ready);
  };
  const wait = (key, value) => page.waitForURL((url) => url.searchParams.get(key) === value);
  const check = async (name, value) => {
    await (await reveal(page, pick(name, value))).check();
    await page.waitForURL((url) => url.searchParams.getAll(name).includes(value));
  };
  const clear = async () => {
    await page.locator("#clear-all").click();
    await page.waitForURL((url) => !url.search);
    assert.deepEqual(await visibleIds(page), ids(allRules));
  };
  const search = async (text) => {
    await page.locator("#rule-search").fill(text);
    await wait("q", text || null);
  };

  await visit();
  assert.deepEqual(await visibleIds(page), ids(allRules));
  assert(
    requests.some((path) => path.endsWith("/pagefind-entry.json")),
    "Real Pagefind index loaded",
  );

  // Re-export independently. For every class, compare IDs, displayed force and full statement,
  // then repeat the membership check with each force to catch cross-variation matches.
  for (const [type, classes] of Object.entries(source.info.meta.profiles)) {
    for (const key of classes) {
      const grade = key.toUpperCase();
      const profile = `${type}-${grade}`;
      const expected = entries(
        JSON.parse(execFileSync("bun", ["rules/tools/export-profile.ts", type, grade], { cwd: root })),
      );
      await (await reveal(page, "#provider-profile")).selectOption(profile);
      await wait("class", grade);
      await wait("type", type);
      await wait("affects", "Providers");
      assert(await page.locator("[data-framework]").evaluateAll((blocks, type) =>
        blocks.every(el => el.hidden === (type !== el.dataset.framework)), type));
      const rows = await page
        .locator(articles + ":visible")
        .evaluateAll((els) =>
          els.map((el) => [
            el.id,
            [...el.querySelectorAll("[data-variant]")]
              .filter((v) => v.getClientRects().length)
              .map((v) => ({ force: v.dataset.force, text: v.querySelector(".statement").innerText })),
          ]),
        );
      assert.deepEqual(ids(rows), ids(expected), profile);
      assert.equal(parseInt(await page.locator("#result-count").innerText()), rows.length);
      const rendered = new Map(rows);
      for (const [id, rule] of expected) {
        const [variant, ...others] = rendered.get(id);
        assert.equal(others.length, 0, `${profile} ${id} duplication`);
        assert.equal(variant?.force, rule.force, `${profile} ${id} force`);
        assert.equal(normalize(variant.text), normalize(rule.statement), `${profile} ${id} statement`);
      }
      for (const force of new Set(expected.map(([, rule]) => rule.force))) {
        await check("force", force);
        assert.deepEqual(
          await visibleIds(page),
          ids(expected.filter(([, rule]) => rule.force === force)),
          `${profile} ${force}`,
        );
        await page.locator(pick("force", force)).uncheck();
        await wait("force", null);
      }
      console.log(`${profile} verified ${rows.length} rules`);
      await clear();
    }
  }

  // The requested UTC and PSM regressions are also covered above, including excluded classes.
  const target = "CDS-CSO-UTC";
  const [set, subset] = target.split("-");
  await page.locator("#provider-profile").selectOption("20x-B");
  await wait("class", "B");
  assert(await page.locator(pick("class", "D")).isDisabled(), "Class D unavailable with 20x");
  await check("ruleset", set);
  await check("subset", `${set}-${subset}`);
  assert(
    await page
      .locator('#filters input[name="subset"]:enabled')
      .evaluateAll((options, prefix) => options.every((box) => box.value.startsWith(prefix)), set + "-"),
  );
  await check("force", "MUST");
  await search(target);
  assert.deepEqual(await visibleIds(page), [target]);
  assert.equal(await page.locator("section.ruleset:visible").count(), 1);
  assert.equal(await page.locator("section.subset:visible").count(), 1);
  await page.locator("#expand").click();
  assert(await page.locator("#" + target + " details.support[open]:visible").isVisible());
  await page.locator("#expand").click();
  await page.locator('#remove-filters button[data-key="force"]').click();
  await wait("force", null);
  assert.equal(await page.locator("#rule-search").inputValue(), target);
  await search("");
  assert.equal(new URL(page.url()).searchParams.get("ruleset"), set);
  const bookmark = new URL(page.url()).search;
  const filtered = await visibleIds(page);
  assert(filtered.includes("CDS-CSO-PSM"));
  await clear();
  await visit(bookmark + "#" + target);
  assert.deepEqual(await visibleIds(page), filtered);
  await page.waitForFunction((id) => {
    const rect = document.getElementById(id).getBoundingClientRect();
    return rect.top < innerHeight && rect.bottom > 0;
  }, target);
  await page.reload();
  await page.waitForSelector(ready);
  assert.deepEqual(await visibleIds(page), filtered);
  await clear();

  for (const prefix of ["CDS-CSO", "CDS-CSO-U", "VDR"]) {
    await search(prefix);
    assert.deepEqual(
      await visibleIds(page),
      ids(allRules.filter(([id]) => id.startsWith(prefix))),
      prefix,
    );
  }
  for (const term of [
    "trust center",
    '"trust center"',
    "incident reporting",
    "machine-readable",
    "vulnerability",
    "independent assessment",
  ]) {
    await search(term);
    const matches = await visibleIds(page);
    assert(matches.length && matches.length < allRules.length, term);
  }
  await search("xyzzynotaword");
  await page.waitForSelector("#no-results");
  assert.deepEqual(await visibleIds(page), []);
  await clear();

  const pathCount = Number(await page.locator(pick("path", "Agency") + " ~ small").textContent());
  await check("path", "Agency");
  assert.equal((await visibleIds(page)).length, pathCount);
  assert(
    await page
      .locator("[data-variant]:visible .conditions")
      .evaluateAll((els) => els.length > 0 && els.every((el) => el.innerText.includes("Agency"))),
  );
  await clear();
  await visit("?type=20x&class=D");
  await page.waitForSelector("#no-results");
  assert.deepEqual(await visibleIds(page), [], "Flat type and class values would incorrectly match");
  await visit("?affects=Agencies#" + target);
  assert(await page.locator("#" + target).isVisible(), "Conflicting filters cannot hide a permalink");
  await visit("?class=outdated");
  assert.deepEqual(await visibleIds(page), ids(allRules));
  await check("affects", "Assessors");
  const assessors = allRules.filter(([, rule]) => rule.affects.includes("Assessors"));
  assert.deepEqual(await visibleIds(page), ids(assessors));
  await check("affects", "Agencies");
  const combined = allRules.filter(([, rule]) =>
    rule.affects.some((party) => ["Agencies", "Assessors"].includes(party)),
  );
  assert.deepEqual(await visibleIds(page), ids(combined));
  await page.goBack();
  const countIs = (n) => parseInt(document.querySelector("#result-count")?.textContent) === n;
  await page.waitForFunction(countIs, assessors.length);
  assert.deepEqual(await visibleIds(page), ids(assessors));
  await page.goForward();
  await page.waitForFunction(countIs, combined.length);
  assert.deepEqual(await visibleIds(page), ids(combined));
  await clear();

  for (const scheme of ["slate", "default"]) {
    for (
      let i = 0;
      i < 3 && (await page.locator("body").getAttribute("data-md-color-scheme")) !== scheme;
      i++
    ) {
      await page.locator('[data-md-component="palette"] label:visible').first().click();
    }
    assert.equal(await page.locator("body").getAttribute("data-md-color-scheme"), scheme);
  }
  await page.evaluate(() => {
    window.sameDocument = true;
  });
  await page.locator('a[href$="about/"]:visible').first().click();
  await page.waitForSelector("#explorer", { state: "detached" });
  await page.locator('a[href$="explorer/"]:visible').first().click();
  await page.waitForSelector(ready);
  assert(await page.evaluate(() => window.sameDocument), "Zensical navigation stayed in one document");
  await search("CDS-CSO-PSM");
  assert((await visibleIds(page)).includes("CDS-CSO-PSM"));
  assert.deepEqual(errors, []);
  assert(!requests.some((path) => path.endsWith(".pf_fragment")), "No fragment downloads needed");
  await page.close();
}

async function mobile() {
  const page = await openPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await page.goto(explorer.href);
  await page.waitForSelector(ready);
  const toggle = page.locator("#filters > summary");
  await toggle.focus();
  await page.keyboard.press("Enter");
  const profile = page.locator("#provider-profile");
  await profile.waitFor();
  for (let i = 0; i < 10 && !(await profile.evaluate((el) => el.matches(":focus"))); i++)
    await page.keyboard.press("Tab");
  assert(await profile.evaluate((el) => el.matches(":focus")));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.searchParams.has("class"));
  await toggle.press("Space");
  assert(!(await profile.isVisible()));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole("link", { name: "Docs – project documentation" }).click();
  const jumps = page.getByRole("navigation", { name: "Quick links" });
  await jumps.getByRole("link", { name: "Screenshots" }).click();
  const captures = await page.locator("#screens img").all();
  assert.equal(captures.length, 5);
  for (const image of captures) {
    await image.scrollIntoViewIfNeeded();
    await image.evaluate((node) => node.decode());
    assert(await image.evaluate((node) => node.naturalWidth > 0 && node.clientWidth <= innerWidth));
  }
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await jumps.getByRole("link", { name: "Local review" }).click();
  await page.waitForURL(/#maintenance$/);
  await jumps.getByRole("link", { name: "Evaluation" }).click();
  await page.waitForURL(/#evaluation$/);
  assert.equal(await page.locator("#evaluation h3").count(), 10);
  await page.close();
}

async function fallback(javaScriptEnabled) {
  const page = await openPage({ javaScriptEnabled });
  if (javaScriptEnabled) await page.route("**/pagefind-entry.json*", (route) => route.abort());
  await page.goto(explorer.href);
  if (javaScriptEnabled) await page.waitForSelector("#search-error");
  assert.deepEqual(await visibleIds(page), ids(allRules));
  await page.close();
}

try {
  await desktop();
  await mobile();
  await fallback(false);
  await fallback(true);
  console.log(
    "Passed search, facets, links, history, instant navigation, themes, mobile keyboard and static fallbacks",
  );
} finally {
  await browser.close();
}
