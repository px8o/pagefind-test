## Evaluation { #evaluation }

**Keep one native Zensical page per rule. Use Pagefind for discovery and a separate reader for comparing rules.** The strongest reason to keep Pagefind is the reader who remembers a phrase but has no idea which ruleset to open. Someone who knows an ID can go straight to a permanent page without using the explorer.

### Can Google take me directly to a rule?

Each of the 251 rules in this v34 draft has its own address. The HTML contains the identifier, title, full wording and applicable variations before any JavaScript runs. Readers can follow ordinary links, bookmark a rule and use Find on Page. Google can discover those pages independently of Pagefind. Indexing and ranking remain Google's decision.

Try `CDS-CSO-PUB`. The draft moved it to [MKT-CSO-PMI, Public Marketplace Information](https://px8.org/pagefind-test/rules/MKT-CSO-PMI/). The old identifier appears in the change history. The explorer also treats it as an alias. That alias helps someone searching **inside** the site. Google sees the published page and its links.

### What does Pagefind provide directly?

Pagefind builds a static text index and searches it in the browser. It supports word matching, quoted phrases and filters on fields supplied at build time. A reader can search for “security inbox” across statements and supporting material, then narrow the matches by audience, class or obligation. A facet is simply a field that lets the reader narrow those results.

### How much JavaScript did we need?

The combined reader is about 380 lines of plain JavaScript, roughly 17 KB before compression. It loads only in Explorer. JavaScript translates selections into queries, checks applicability, counts distinct rules, groups matching variations under one ID and restores source order. It loads the rendered sections, updates the address and handles Back and Forward. Share the explorer URL for a selection or the rule URL for a citation. Pagefind returns matches. Our code turns them into a continuous document.

### Does Pagefind understand applicability?

Only after the build resolves it. [CPO-CSX-CPM](https://px8.org/pagefind-test/rules/CPO-CSX-CPM/) says providers **SHOULD** maintain their package at least every three months for 20x A and **MUST** do so at least monthly for 20x B. Tagging the whole page with both classes and both obligations would make an A plus MUST search match incorrectly.

We index each distinct version separately and keep certification type, class, path and audience together. A selection must match one valid combination. The exporter and reader carry that responsibility.

### What did the enriched exporter add?

For [CDS-CSO-UTC](https://px8.org/pagefind-test/rules/CDS-CSO-UTC/), the exporter identifies the Trust Center definition. The page can show its meaning inline, and the explorer can search term names and aliases, link related rules and filter by mapped controls. The exporter detects references in statements and notes. A missing match cannot establish that two rules are unrelated.

### How complex is the build?

There are several extra steps. The build runs the consolidated export and six provider profile exports, resolves other audiences, groups identical wording and supporting fields, generates Markdown and runs Zensical. It also builds Pagefind records, a reader catalog and one file of rendered sections per ruleset. These outputs must ship together.

### Could we reuse the templates?

Zensical supplies the page layout, navigation, headings, tables, class tabs and disclosures. The full site's rule templates depend on its wider build context. A smaller Markdown generator handles the structured fields here. The reader reuses the actual HTML from those pages, so a wording or layout fix has one source.

### Will it stay maintainable?

Routine wording changes flow through the exporter. New fields, profile rules and renamed IDs still need review. The most fragile step is extracting sections from generated HTML. After a theme upgrade, verify that each indexed version still maps to the right tab and that removing other tabs preserves shared content.

### Is performance acceptable?

The [hosted sample](#measurement) suggests the reader is responsive enough for prototype review. Individual pages can display a rule without initializing the reader. Broad selections can still fetch many rulesets and create a long document. We have no real-phone benchmark for this rebuild. Measure time to readable text, filter changes and scroll responsiveness on slower connections before drawing a conclusion.

### Would a JavaScript bundle be simpler?

For ID lookup and checkboxes, yes. A small script could filter a JSON catalog and reuse these same static pages. Rendering everything from JSON in the browser would also require maintaining the rule renderer there. I would keep Pagefind for phrase searches across supporting text and vocabulary. Deep links work with either search approach.

### Could this cover the whole reference library?

Yes, with separate pages and record types for definitions, indicators, controls and guidance. Give each a stable identifier, collection filter and explicit relationships. Keep rule-specific filters meaningful by applying them only to collections that support them.

### What needs to change before production?

- Review release changes, profile results and historical ID redirects with the rules owners.
- Check canonical URLs, sitemap coverage and indexing on the intended production domain.
- Test search tasks, keyboard use, screen readers, zoom, printing and long selections on physical phones.
- Version the pages and index together, verify cache updates and rehearse rollback.
