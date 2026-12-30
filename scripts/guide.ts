// Slugs are permalinks. Keep them independent of the Markdown heading text.
const sections = [
  ["evaluation", "Evaluation", "Evaluation"],
  ["screens", "Screenshots", "Screenshots"],
  ["review", "Try the explorer", null],
  ["evidence", "Coverage and tests", "Scope and correctness"],
  ["performance", "Speed and accessibility", "Local performance and accessibility"],
  ["architecture", "Standalone architecture", "What the prototype demonstrates"],
  ["index", "Pagefind records", "Why the index is shaped this way"],
  ["proposal", "Standalone roadmap", "Path to a maintained standalone explorer"],
  ["maintenance", "Local review", "Local review"],
  ["source", "Source and build", "Source and build"],
  ["changes", "Updates and filters", "Updating and extending"],
  ["support", "Hosting and troubleshooting", "Hosting and troubleshooting"],
] as const;

function renderBody(source: string) {
  // Resolve repository-relative links for the project mount. Only the two
  // reviewed Markdown sources are rendered, never reader input or rule data.
  const markdown = source
    .replaceAll("](EVALUATION.md)", "](#evaluation)")
    .replaceAll("](about.md)", "](../about/)")
    .replaceAll("](documentation/screens/", "](screens/")
    .replace(/\]\((scripts\/|rules\/|overrides\/|\.tool-versions)/g,
      "](https://github.com/px8o/pagefind-test/blob/main/$1");
  const html = Bun.markdown.html(markdown, {
    noHtmlBlocks: true,
    noHtmlSpans: true,
    tables: true,
  });
  return html.replace(/<img src="(screens\/[\w-]+\.jpg)"([^>]*)>/g, (_, path, attrs) =>
    `<a class="capture" href="${path}"><img loading="lazy" src="${path}"${attrs}></a>`);
}

export async function buildGuide(release: string) {
  const bodies = new Map<string, string>();
  for (const file of ["README.md", "EVALUATION.md"]) {
    const source = await Bun.file(file).text();
    for (const part of source.split(/^## /m).slice(1)) {
      const newline = part.indexOf("\n");
      const title = part.slice(0, newline).trim();
      if (bodies.has(title)) throw Error(`Duplicate documentation section: ${title}`);
      bodies.set(title, part.slice(newline).trim());
    }
  }
  let page = await Bun.file("documentation/index.html").text();
  // Returning readers may have the previous layout cached after a release.
  const styles = Bun.hash(await Bun.file("documentation/guide.css").text()).toString(16);
  page = page.replace("{{styles}}", styles);
  const links = sections.map(([id, label]) => `<a href="#${id}">${label}</a>`).join("\n      ");
  page = page.replace("{{release}}", release).replaceAll("{{links}}", links);
  for (const [id, label, heading] of sections) {
    if (!heading) continue; // The interactive examples are authored in the template.
    const body = bodies.get(heading);
    if (!body || !page.includes(`{{${id}}}`)) throw Error(`Missing guide section: ${heading}`);
    page = page.replace(`{{${id}}}`, () => `<section id="${id}">
        <h2>${label}</h2>
        ${renderBody(body)}
        <a class="back" href="#top">Back to contents ↑</a>
      </section>`);
    bodies.delete(heading);
  }
  if (bodies.size) throw Error(`Add these sections to the guide: ${[...bodies.keys()].join(", ")}`);
  await Bun.write("src/documentation/index.html", page);
}
