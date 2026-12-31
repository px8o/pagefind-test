// Measure this build against the same preview mount used by the browser suite.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const mount = process.argv[2] ?? "http://127.0.0.1:4178/pagefind-test/";
const explorer = new URL("explorer/", mount.endsWith("/") ? mount : mount + "/");
const output = fileURLToPath(new URL("../html/", import.meta.url));
const docs = output + "documentation/index.html";
const original = readFileSync(docs, "utf8");
const token = /<p>\s*READER_MEASUREMENTS\s*<\/p>/;
if (!token.test(original)) throw Error("Missing READER_MEASUREMENTS paragraph in documentation");

const bytes = (n) => n < 1048576 ? Math.round(n / 1024) + " KiB" : (n / 1048576).toFixed(1) + " MiB";
const ms = (n) => Math.round(n) + " ms";
const size = { html: 0, index: 0, js: 0, sections: 0 };
for (const name of readdirSync(output, { recursive: true })) {
  const file = statSync(output + name);
  if (!file.isFile()) continue;
  if (name.endsWith(".html")) size.html += file.size;
  if (name.startsWith("pagefind/")) size.index += file.size;
  if (/\.m?js$/.test(name)) size.js += file.size;
  if (name.startsWith("reader/") && name.endsWith(".json")) size.sections += file.size;
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
async function sample(width, height, mobile) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  page.on("pageerror", (error) => console.error(error));
  page.on("console", (message) => {
    if (message.type() === "error") console.error("Reader console", message.text());
  });
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === explorer.origin ? route.continue() : route.abort(),
  );
  const cdp = await page.context().newCDPSession(page);
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(2000);
    const times = window.readerTimes = {};
    function firstContent() {
      const content = document.querySelector("#directory a, #reader[data-ready] #results a");
      if (content?.getClientRects().length) times.content = performance.now();
      else requestAnimationFrame(firstContent);
    }
    requestAnimationFrame(firstContent);
    document.addEventListener("input", (event) => {
      if (event.target.id === "rule-search") times.input = performance.now();
    }, true);
    new MutationObserver(() => {
      if (!document.querySelector("#reader[data-ready]")) return;
      if (times.input !== undefined) times.search = performance.now() - times.input;
      else times.ready = performance.now();
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-ready"] });
  });
  await page.goto(explorer.href);
  await page.waitForFunction(() => window.readerTimes.content && window.readerTimes.ready);
  const initial = await page.evaluate(() => {
    const requests = [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")]
      .filter((entry) => new URL(entry.name).origin === location.origin);
    return {
      ...window.readerTimes,
      count: document.querySelectorAll("#results article[data-rule]").length,
      transfer: requests.reduce((sum, entry) => sum + entry.transferSize, 0),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
    };
  });
  const heap = await cdp.send("Runtime.getHeapUsage");
  await page.locator("#rule-search").fill("trust center");
  await page.waitForFunction(() => window.readerTimes.search !== undefined);
  const search = await page.evaluate(() => window.readerTimes.search);
  await page.close();
  console.log(width + "px reader sample", { ...initial, heap: heap.usedSize, search });
  return { ...initial, heap: heap.usedSize, search };
}

try {
  const desktop = await sample(1440, 960, false);
  const phone = await sample(375, 812, true);
  const rows = [
    ["Rules displayed", (s) => s.count],
    ["Initial transfer", (s) => bytes(s.transfer)],
    ["First usable links", (s) => ms(s.content)],
    ["Filtering ready", (s) => ms(s.ready)],
    ["Search response", (s) => ms(s.search)],
    ["JS heap in use", (s) => bytes(s.heap)],
    ["Horizontal overflow", (s) => s.overflow ? "Yes" : "No"],
  ];
  const report = `<p>One cold load per viewport in Chromium on a GitHub Actions runner, served from localhost.
The phone view emulates a narrow screen on the same computer. These samples do not predict real network or device speeds.</p>
<table>
<caption>Explorer with the full collection open</caption>
<thead><tr><th scope="col">Measure</th><th scope="col">1440 px</th><th scope="col">375 px</th></tr></thead>
<tbody>${rows.map(([name, value]) =>
    `<tr><th scope="row">${name}</th><td>${value(desktop)}</td><td>${value(phone)}</td></tr>`).join("\n")}</tbody>
</table>
<p>From navigation we measured the first frame with visible rule links and the moment all results and filters were ready.
Initial transfer sums same-origin navigation and resource timings at that point, excluding worker-only requests.
The heap covers JavaScript in the page. Searching for “trust center” includes the typing delay and ends when results update.</p>
<p>Uncompressed build sizes were ${bytes(size.html)} of HTML across the site
(${bytes(statSync(output + "explorer/index.html").size)} for Explorer),
${bytes(size.index)} for the Pagefind directory,
${bytes(size.sections)} for the reader catalog and sections, and
${bytes(size.js)} for all JavaScript, including Pagefind scripts already counted above.</p>`;
  writeFileSync(docs, original.replace(token, () => report));
} finally {
  await browser.close();
}
