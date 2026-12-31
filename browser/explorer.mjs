// Exercise the built site at its Pages mount. Keep every request on the preview origin.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const mount = process.argv[2] ?? "http://127.0.0.1:4178/pagefind-test/";
const site = new URL(mount.endsWith("/") ? mount : mount + "/");
const explorer = new URL("explorer/", site);
const json = (path) => JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
const source = json("rules/fedramp-consolidated-rules.json");
const entries = ({ FRR }) =>
  Object.values(FRR).flatMap(({ data }) =>
    Object.values(data).flatMap((bucket) => Object.values(bucket).flatMap(Object.entries)),
  );
const ids = (rows) => rows.map(([id]) => id).sort();
const all = entries(source);
const rules = new Map(all);
const profiles = Object.entries(source.info.meta.profiles).flatMap(([type, classes]) =>
  classes.map((key) => {
    const grade = key.toUpperCase();
    const name = type + "-" + grade;
    return {
      name,
      query: { type, class: grade, affects: "Providers" },
      rows: entries(json("output/" + name + ".json")),
    };
  }),
);
const forces = new Set(profiles.flatMap(({ rows }) => rows.map(([, rule]) => rule.force)));
const article = "#results article[data-rule]";
const ready = "#reader[data-ready]";
const oldId = "CDS-CSO-PUB";
const currentId = "MKT-CSO-PMI";
const target = "CDS-CSO-UTC";
const normalize = (text) => text.replace(/\s+/g, " ").trim();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const errors = [];

async function openPage(options = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, ...options });
  page.setDefaultTimeout(15000);
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === site.origin ? route.continue() : route.abort(),
  );
  return page;
}

async function visit(page, query = {}, hash = "") {
  const url = new URL(explorer);
  url.search = new URLSearchParams(query).toString();
  url.hash = hash;
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(ready);
}

async function reveal(page, selector) {
  const field = page.locator(selector);
  for (const detail of await field.locator("xpath=ancestor::details").all()) {
    if (!(await detail.evaluate((el) => el.open))) await detail.locator(":scope > summary").click();
  }
  return field;
}

async function matches(page) {
  await page.waitForSelector(ready);
  return page.locator(article + ":visible").evaluateAll((els) => els.map((el) => el.id).sort());
}

async function checkWidth(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert(overflow <= 1, page.url() + " overflows horizontally by " + overflow + "px");
}

async function checkTabLinks(scope) {
  const problems = await scope.evaluate((root) => {
    const issues = [], ids = new Map(), groups = new Set();
    for (const el of document.querySelectorAll("[id]")) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
    for (const el of root.querySelectorAll("[id]")) {
      if (ids.get(el.id) !== 1) issues.push("Duplicate ID " + el.id);
    }
    for (const set of root.querySelectorAll(".tabbed-set")) {
      const labels = [...set.querySelectorAll(".tabbed-labels label")];
      const panels = [...set.querySelectorAll(".tabbed-content > .tabbed-block")];
      const radios = [...set.querySelectorAll('input[type="radio"]')];
      const group = radios[0]?.name;
      if (!group || groups.has(group)) issues.push("Missing or reused radio group " + group);
      groups.add(group);
      if (panels.length < 2 || labels.length !== panels.length || radios.length !== panels.length)
        issues.push("Incorrect tab count in " + group);
      radios.forEach((input, i) => {
        if (input.name !== group || labels[i]?.control !== input || input.id !== panels[i]?.dataset.variant)
          issues.push("Incorrect tab association for " + input.id);
      });
    }
    return issues;
  });
  assert.deepEqual(problems, [], "Tab controls belong to one rule and one version");
}

async function ruleTabs(scope, id) {
  const base = rules.get(id);
  const versions = [{ ...base, ...base.varies_by_class.a }, base];
  const tabs = scope.locator(".tabbed-set");
  const labels = tabs.locator(".tabbed-labels label");
  const panels = tabs.locator(".tabbed-content > .tabbed-block[data-variant]");
  assert.equal(await tabs.count(), 1, id + " has one class selector");
  assert.equal(await panels.count(), 2, id + " has two class versions");
  const history = scope.locator("details > summary").filter({ hasText: "Change history" });
  assert.equal(await history.count(), 1, id + " shares its history");
  assert(await history.evaluate((el) => !el.closest(".tabbed-set")));
  if (id === currentId) {
    const statement = scope.locator(".statement");
    assert.equal(await statement.count(), 1, id + " shares its statement");
    assert.equal(normalize(await statement.textContent()), normalize(base.statement));
    assert(await statement.evaluate((el) => {
      const set = el.closest("article").querySelector(".tabbed-set");
      return !el.closest(".tabbed-set") && !!(el.compareDocumentPosition(set) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), id + " states the common requirement before the class lists");
  }
  for (const [i, expected] of versions.entries()) {
    const panel = panels.nth(i);
    assert.equal(await panel.getAttribute("data-force"), expected.force, id + " obligation");
    if (id === target) {
      assert.equal(normalize(await panel.locator(".statement").textContent()), normalize(expected.statement));
      for (const note of expected.notes)
        assert(normalize(await panel.textContent()).includes(normalize(note)), id + " class notes");
    } else {
      const items = await panel.locator("ol").first().locator(":scope > li").allTextContents();
      assert.deepEqual(items.map(normalize), expected.following_information.map(normalize), id + " class list");
    }
  }
  const active = async (i) => {
    await panels.nth(i).waitFor({ state: "visible" });
    await panels.nth(1 - i).waitFor({ state: "hidden" });
    assert(await tabs.locator('input[type="radio"]').nth(i).isChecked(), id + " selected class");
  };
  const select = async (i) => {
    const label = labels.nth(i);
    await label.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }));
    if (scope.page().viewportSize().width === 375) await label.tap();
    else await label.click();
    await active(i);
  };
  await active(0);
  return { active, select };
}

async function combinedTabs(page) {
  await checkTabLinks(page.locator("#results"));
  const trust = await ruleTabs(page.locator(article + "#" + target), target);
  const market = await ruleTabs(page.locator(article + "#" + currentId), currentId);
  await trust.select(1);
  await market.active(0);
  await market.select(1);
  await trust.active(1);
  await checkWidth(page);
  await trust.select(0);
  await market.active(1);
  await market.select(0);
}

async function standaloneTabs(page, id) {
  await page.goto(new URL("rules/" + id + "/", site).href);
  const rule = page.locator("main article").first();
  await checkTabLinks(rule);
  const tabs = await ruleTabs(rule, id);
  await tabs.select(1);
  await checkWidth(page);
  await tabs.select(0);
}

async function checkProfiles(page) {
  // Compare the actual reader with the working fork's exports, independent of the Pagefind index.
  for (const { name, query, rows } of profiles) {
    await visit(page, query);
    assert.deepEqual(await matches(page), ids(rows), name);
    assert.equal(await page.locator("#results .rule-scope, #results h5").count(), 0, name + " omits repeated applicability");
    const rendered = new Map(
      await page.locator(article).evaluateAll((els) =>
        els.map((el) => [
          el.id,
          {
            forces: [...el.querySelectorAll("[data-variant]")].map((v) => v.dataset.force),
            tabs: el.querySelectorAll(".tabbed-set").length,
            statements: [...el.querySelectorAll(".statement")]
              .filter((s) => s.getClientRects().length).map((s) => s.textContent),
          },
        ]),
      ),
    );
    for (const [id, rule] of rows) {
      const label = name + " " + id;
      const { forces: obligations, tabs, statements } = rendered.get(id);
      assert.deepEqual(obligations, [rule.force], label + " has one applicable obligation");
      assert.equal(tabs, 0, label + " needs no tabs for one version");
      assert.deepEqual(statements.map(normalize), [normalize(rule.statement)], label + " visible statement");
    }
    // Include empty intersections, which are easy to get wrong with flat, per-page facets.
    for (const force of forces) {
      await visit(page, { ...query, force });
      const expected = rows.filter(([, rule]) => rule.force === force);
      assert.deepEqual(await matches(page), ids(expected), name + " " + force);
      assert.deepEqual(
        await page.locator(article + " [data-variant]").evaluateAll((els) => els.map((el) => el.dataset.force)),
        expected.map(() => force),
        name + " shows only " + force + " variants",
      );
    }
    console.log(name + " verified " + rows.length + " rules and " + forces.size + " force intersections");
  }
}

async function interactions(page) {
  const waitForParam = async (key, value) => {
    await page.waitForURL((url) => url.searchParams.get(key) === value);
    await page.waitForSelector(ready);
  };
  const tick = async (name, value) => {
    const field = await reveal(page, '#filters input[name="' + name + '"][value="' + value + '"]');
    await field.check();
    await waitForParam(name, value);
  };
  const search = async (q) => {
    await page.locator("#rule-search").fill(q);
    await waitForParam("q", q);
  };
  const requests = [];
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  await visit(page);
  assert.deepEqual(await matches(page), ids(all));
  assert(requests.some((p) => p.endsWith("/pagefind-entry.json")), "Pagefind loaded its index");
  await checkWidth(page);
  await combinedTabs(page);

  const profile = profiles.find((p) => p.name === "20x-A");
  await (await reveal(page, "#provider-profile")).selectOption(profile.name);
  for (const [key, value] of Object.entries(profile.query)) await waitForParam(key, value);
  assert.deepEqual(await matches(page), ids(profile.rows));
  await tick("force", "MAY");
  const may = ids(profile.rows.filter(([, rule]) => rule.force === "MAY"));
  assert.deepEqual(await matches(page), may);
  await page.goBack();
  await waitForParam("force", null);
  assert.deepEqual(await matches(page), ids(profile.rows));
  await page.goForward();
  await waitForParam("force", "MAY");
  assert.deepEqual(await matches(page), may);

  await tick("ruleset", "CDS");
  await tick("subset", "CDS-CSO");
  assert.deepEqual(await matches(page), may.filter((id) => id.startsWith("CDS-CSO-")));
  await search(target);
  assert.deepEqual(await matches(page), [target]);
  await page.reload();
  assert.deepEqual(await matches(page), [target]);
  assert.equal(await page.locator("#rule-search").inputValue(), target);
  await (await reveal(page, "#clear-all")).click();
  await page.waitForURL((url) => !url.search);
  assert.deepEqual(await matches(page), ids(all));

  await search("trust center");
  const fullText = await matches(page);
  assert(fullText.includes(target) && fullText.length > 1 && fullText.length < all.length);
  await search("CDS-CSO-U");
  assert.deepEqual(await matches(page), ids(all).filter(id => id.startsWith("CDS-CSO-U")));
  await search("CDS-CSO");
  assert.deepEqual(await matches(page), ids(all).filter(id => id.startsWith("CDS-CSO-")));
  await search("VDR");
  assert.deepEqual(await matches(page), ids(all).filter(id => id.startsWith("VDR-")));
  await search("xyzzynotaword");
  assert.deepEqual(await matches(page), []);
  await search(oldId);
  assert.deepEqual(await matches(page), [currentId]);
  await visit(page, {}, oldId);
  await page.waitForFunction((id) => {
    const rect = document.getElementById(id)?.getBoundingClientRect();
    return rect && rect.top < innerHeight && rect.bottom > 0;
  }, currentId);

  await visit(page, [["ruleset","CDS"],["ruleset","MKT"],["force","MUST"],["force","MAY"]]);
  const expectedSets = ids(all).filter(id => /^(CDS|MKT)-/.test(id) &&
    [rules.get(id), ...Object.values(rules.get(id).varies_by_class ?? {})]
      .some(v => ["MUST","MAY"].includes(v.force)));
  assert.deepEqual(await matches(page), expectedSets);
  assert.equal(await page.locator("#results > h2").count(), 2);
  await visit(page, { force: "MUST" });
  const filtered = page.locator(article + "#" + target);
  assert.equal(await filtered.locator(".tabbed-set").count(), 0);
  assert.equal(await filtered.locator("[data-variant]").count(), 1);
  assert.equal(normalize(await filtered.locator(".statement:visible").textContent()), normalize(rules.get(target).statement));
  assert.equal(await page.locator(article + "#" + currentId + " .tabbed-block").count(), 2,
    "MUST leaves both Marketplace versions available");
  await filtered.locator("h4 a").click();
  await page.waitForURL(url => url.pathname.endsWith("/rules/" + target + "/") && !!url.hash);
  assert.equal(normalize(await page.locator("main article .statement:visible").textContent()),
    normalize(rules.get(target).statement), "The permanent page opens the version shown in a filtered reader");
  await visit(page, { q:target, type:"20x" });
  assert.equal(await filtered.locator(".rule-scope").count(), 0, "Keep class choices without the repeated scope");
  assert.deepEqual(await filtered.locator(".tabbed-labels label").allTextContents(), ["Class A", "Classes B, C"]);
  assert.equal(await filtered.locator('[data-calendar="20x"]').count(), 1);
  assert.equal(await filtered.locator('[data-calendar="rev5"]').count(), 0);
  const agencyRule = { q: "FRC-APS-ATO", type: "rev5" };
  await visit(page, { ...agencyRule, path: "Agency" });
  assert.deepEqual(await matches(page), [agencyRule.q]);
  await visit(page, { ...agencyRule, path: "Program" });
  assert.deepEqual(await matches(page), []);
  await visit(page, { q: target, type: "20x", path: "Agency" });
  assert.deepEqual(await matches(page), [], "20x cannot borrow a Rev5 path");
  await visit(page, { ruleset:"CDS" }, oldId);
  await page.locator("#missing a").click();
  assert.equal(page.url(), new URL("rules/" + currentId + "/",site).href);
  await page.locator('main article a[href*="explorer/?subset="]').first().click();
  await page.waitForSelector(ready);
  assert.equal(new URL(page.url()).hash, "#" + currentId);
  assert((await matches(page)).includes(currentId));
  await page.locator("#" + currentId + " h4 a").click();
  assert.equal(page.url(), new URL("rules/" + currentId + "/",site).href);
  await page.goto(new URL("rules/" + oldId + "/", site).href);
  await page.waitForURL((url) => url.pathname === site.pathname + "rules/" + currentId + "/");
  assert((await page.title()).includes(currentId));
  await standaloneTabs(page, target);
  await standaloneTabs(page, currentId);
}

async function fallback(javaScriptEnabled) {
  const page = await openPage({ javaScriptEnabled });
  const ruleLink = 'a[href*="rules/' + target + '/"]';
  if (javaScriptEnabled) {
    await page.route("**/pagefind-entry.json*", (route) => route.abort());
  } else {
    await page.goto(site.href);
    await page.locator("main article " + ruleLink).first().waitFor();
    await page.goto(new URL("rulesets/CDS/", site).href);
    await page.locator("main article " + ruleLink).first().click();
    assert((await page.title()).includes(target));
    const heading = await page.locator("main h1").first().textContent();
    assert(heading.includes(target) && heading.includes(rules.get(target).name));
    const body = normalize(await page.locator("main").textContent());
    assert(body.includes(normalize(rules.get(target).statement)));
    assert(body.includes(normalize(rules.get(target).varies_by_class.a.statement)));
    await standaloneTabs(page, target);
    await standaloneTabs(page, currentId);
  }
  const failure = javaScriptEnabled && page.waitForEvent("requestfailed", (request) =>
    request.url().includes("/pagefind-entry.json"),
  );
  await page.goto(explorer.href);
  if (failure) await failure;
  await page.locator("#directory " + ruleLink).first().waitFor();
  await page.close();
}

async function mobile() {
  const page = await openPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  page.on("pageerror", (error) => errors.push(error.message));
  const id = "AFC-FRP-CDS";
  const rule = page.locator(article + "#" + id);
  for (const filter of [{type:"20x"}, {class:"A"}, {affects:"FedRAMP"}, {path:"Agency"}]) {
    await visit(page, {q:id, ...filter});
    assert.equal(await rule.locator("[data-rule-body] > .statement:first-child").count(), 1,
      "Criticality Designators starts with the statement for " + JSON.stringify(filter));
    assert.equal(await rule.locator("ol > li").count(), 3);
  }
  await page.locator("#clear-all").click();
  await page.waitForSelector(ready);
  assert(await rule.locator("h5").isVisible());
  assert(await rule.getByText("FedRAMP · Program · 20x", {exact:false}).isVisible());
  await page.goto(new URL("rules/" + id + "/", site).href);
  assert(await page.locator("main article h2.rule-scope").isVisible());
  assert(await page.locator("main article p.rule-scope").isVisible());

  await visit(page);
  await combinedTabs(page);
  const toggle = page.locator("#filters > summary");
  const isOpen = () => page.locator("#filters").evaluate((el) => el.open);
  if (!(await isOpen())) await toggle.press("Enter");
  assert(await isOpen());
  await (await reveal(page, "#provider-profile")).selectOption("rev5-D");
  await page.waitForURL((url) => url.searchParams.get("class") === "D");
  assert.deepEqual(await matches(page), ids(profiles.find((p) => p.name === "rev5-D").rows));
  await checkWidth(page);
  if (await isOpen()) await toggle.press("Space");
  assert(!(await isOpen()));
  await toggle.click();
  await page.locator("#show-rules").click();
  assert(!(await isOpen()));
  await checkWidth(page);

  await standaloneTabs(page, target);
  await standaloneTabs(page, currentId);
  await page.goto(new URL("documentation/", site).href);
  for (const anchor of ["evaluation", "screens", "maintenance"]) {
    await page.locator("main #" + anchor).waitFor();
  }
  const images = await page.locator("main article img").all();
  assert(images.length >= 2, "Desktop and mobile screenshots");
  for (const image of images) {
    await image.scrollIntoViewIfNeeded();
    await image.evaluate((node) => node.decode());
    assert(await image.evaluate((node) => node.naturalWidth > 0 && node.clientWidth <= innerWidth));
  }
  await checkWidth(page);
  await page.close();
}

try {
  const desktop = await openPage();
  desktop.on("pageerror", (error) => errors.push(error.message));
  await interactions(desktop);
  await checkProfiles(desktop);
  await desktop.close();
  await mobile();
  await fallback(false);
  await fallback(true);
  assert.deepEqual(errors, []);
  console.log("Verified static pages, class tabs, aliases, profiles, search, history, mobile, docs and fallbacks");
} finally {
  await browser.close();
}
