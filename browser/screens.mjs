import { chromium } from "playwright";
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const site = new URL("http://127.0.0.1:4178/pagefind-test/");
async function capture(name, path, phone = false) {
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 980 },
    colorScheme: name === "dark" ? "dark" : "light", reducedMotion: "reduce",
    isMobile: phone, hasTouch: phone,
  });
  page.on("pageerror", e => console.error(e.message));
  page.on("console", msg => { if (msg.type() === "error") console.error(msg.text()); });
  await page.route("**/*", route => new URL(route.request().url()).origin === site.origin ? route.continue() : route.abort());
  await page.goto(new URL(path,site).href);
  await page.locator("main h1").first().waitFor({timeout:8000});
  if (path.startsWith("explorer")) {
    await page.waitForSelector("#reader[data-ready]", { timeout:12000 });
    console.log(name, await page.locator("#count").innerText());
    await page.waitForSelector("#results article", { timeout:3000 });
    if (name === "mobile-filters") await page.locator("#filters > summary").click();
  }
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({path:"html/documentation/screens/" + name + ".jpg", quality:90, animations:"disabled"});
  await page.close();
}
try {
  await capture("desktop", "rules/MKT-CSO-PMI/");
  await capture("comparison", "explorer/?q=CDS-CSO-UTC");
  await capture("mobile", "rules/CDS-CSO-UTC/", true);
  await capture("mobile-filters", "explorer/?type=20x&class=A&affects=Providers", true);
  await capture("dark", "explorer/?q=trust+center&type=20x&class=A&affects=Providers", true);
} finally { await browser.close(); }
