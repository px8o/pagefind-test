import { cp, mkdir, rm, watch } from "node:fs/promises";
import { loadData } from "./profiles";
import { buildIndex, records, release } from "./records";
import { render } from "./render";
import { buildGuide } from "./guide";

async function generate() {
  const { document, rules } = loadData();
  const pages = records(rules, document);
  const markdown = render(rules, document);
  const files = await buildIndex(pages);
  console.log(`${release(document)} · ${rules.length} rules · ${pages.length} Pagefind records`);
  await rm("src/pagefind", { recursive: true, force: true });
  await cp("documentation", "src/documentation", { recursive: true });
  await buildGuide(release(document));
  for (const file of files) await Bun.write("src/pagefind/" + file.path, file.content);
  for (const name of ["merriweather", "source-sans-3"]) {
    const dir = `node_modules/@fontsource-variable/${name}/`;
    await Bun.write(`src/fonts/${name}.woff2`, Bun.file(dir + `files/${name}-latin-wght-normal.woff2`));
    await Bun.write(`src/fonts/${name}-license.txt`, Bun.file(dir + "LICENSE"));
  }
  await Bun.write(
    "src/about.md",
    (await Bun.file("about.md").text())
      .replaceAll("{{release}}", release(document))
      .replaceAll("{{updated}}", document.info.last_updated),
  );
  await Bun.write(
    "src/index.md",
    "---\nlanding: true\ntitle: Rules Explorer\n---\n# [Open Rules Explorer](explorer/index.md)\n",
  );
  await Bun.write("src/explorer/index.md", markdown);
}

const dev = process.argv.includes("--dev");
await rm("src", { recursive: true, force: true });
await mkdir("src");
await generate();
const zensical = ".venv/bin/zensical";
if (!dev) {
  await rm("html", { recursive: true, force: true });
  const child = Bun.spawn([zensical, "build", "--clean", "--strict"], {
    stdout: "inherit",
    stderr: "inherit",
  });
  process.exit(await child.exited);
} else {
  const child = Bun.spawn([zensical, "serve", ...process.argv.slice(3)], {
    stdout: "inherit",
    stderr: "inherit",
  });
  let timer: Timer;
  let queue = Promise.resolve();
  async function monitor(dir: string) {
    for await (const _ of watch(dir, { recursive: true })) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        queue = queue.then(generate).catch((error) => console.error("Rebuild failed", error));
      }, 300);
    }
  }
  for (const source of ["scripts", "rules", "about.md", "documentation", "README.md", "EVALUATION.md"])
    void monitor(source);
  process.exit(await child.exited);
}
