This unofficial v34 prototype builds <!-- TOTAL -->. [Open the rulebook](../index.md) or [start with the explorer](../explorer/index.md).

## Try three reading tasks

1. Look up [CDS-CSO-PUB](../rules/MKT-CSO-PMI/index.md). The v34 rule has a new ID. Use the rule page when you need a stable citation.
2. Open [Use Trust Centers](../rules/CDS-CSO-UTC/index.md). Switch from **Class A** to the other tab to see MAY change to MUST. In [Explorer](../explorer/?q=CDS-CSO-UTC), choosing a provider profile shows the applicable version directly.
3. Search for [trust center](../explorer/?q=trust+center), narrow by obligation or ruleset, then scroll through the complete matches. Use **Jump to…** to skip ahead and **Copy link** to share that selection.

<!-- EVALUATION -->

## What goes in a class tab?

Where requirements vary, the page shows common material once. Each tab contains the fields that change for that class or group of classes. [Public Marketplace Information](../rules/MKT-CSO-PMI/index.md) has a shared statement. Its Class A tab lists 17 items and its other tab lists 20. Each list keeps its source order so you can read the full requirement without piecing together additions or exceptions.

In Explorer, unrelated rules keep their own tab selection. Use the profile filter to apply a class across the whole selection. Selecting a certification, class, path or audience hides the repeated applicability lines under each rule title. The standalone page retains the full applicability information. A filter that leaves only one version removes the tab bar for that rule. Opening its heading takes you to the same version on the standalone page.

## Screenshots { #screens }

These screenshots come from the built v34 site in Chromium. Open an image for a closer look. The phone views use a 390 × 844 viewport.

### Desktop rule page

[![Native rule page for Public Marketplace Information](screens/desktop.jpg)](screens/desktop.jpg)

### Desktop explorer

[![Matching class variations for Use Trust Centers](screens/comparison.jpg)](screens/comparison.jpg)

### Phone rule page

[![Use Trust Centers in native Zensical on a phone](screens/mobile.jpg){ width="390" }](screens/mobile.jpg)

### Phone filters

[![Choosing a provider profile on a phone](screens/mobile-filters.jpg){ width="390" }](screens/mobile-filters.jpg)

### Phone in dark mode

[![Full text results for a provider in dark mode](screens/dark.jpg){ width="390" }](screens/dark.jpg)

## Where the data comes from

The source is a [pinned v34 working draft](https://github.com/FedRAMP/rules-tmp/tree/d2bfb37e198b605a3d5249a706d0d57160ebdde1). This is a snapshot, with no pilot overlay or automatic updates. The rulebook covers FRR requirements. Definitions, indicators and controls supply context, without their own collections of pages here.

The build runs `export-profile.ts consolidated --enriched` and a separate enriched export for each provider profile. Each link below opens the corresponding reader selection. Counts are distinct requirements in each provider export, and the same rule can occur in several profiles.

| Provider profile | Rules |
| --- | ---: |
<!-- PROFILE_ROWS -->

The build uses the draft's own subset resolution and class inheritance for other audiences. It keeps profile-independent responsibilities in the complete collection. Classes share a version when the whole resolved entry agrees, including notes, timing and related material.

## How the standalone site works

1. **Generate Markdown.** `scripts/model.ts` reads the exports. `scripts/rule-page.ts` compares the fields in those versions and writes native Markdown tabs for the differences. `scripts/build.ts` builds linked ruleset directories and native navigation in source order.
2. **Publish HTML.** Zensical supplies the theme, site search, links, sitemap and table of contents. The rule pages require no reader script. A normal page load on each navigation also keeps shareable URLs and browser history predictable.
3. **Build the index.** `scripts/records.ts` uses the [Pagefind Node API](https://pagefind.app/docs/node-api/) to add one record per distinct version. Full text, term aliases, related IDs and facets are indexed separately from navigation. A catalog connects result IDs to the original display order.
4. **Read together.** `reader/reader.js` uses the [filter API](https://pagefind.app/docs/js-api-filtering/) and matching version IDs. It loads complete Zensical rule bodies by ruleset and removes panels that fall outside the selection. Unique radio groups keep the tabs independent when several pages appear together. [Pagefind result templates](https://pagefind.app/docs/components/results/) can customize a search hit. The extra code implements the relationship between hits, entire rule sections and profile-specific wording.

The header search finds pages across the site. Explorer searches the rules. The two indexes cost space, but this keeps the rule pages entirely native. Both ship as static assets. There is no search server, external runtime API or framework.

### Filter semantics and links

Multiple values within a group are alternatives. Different groups must all match. Counts show how many distinct rules a value could match with the other groups held fixed. Explorer preserves source order so readers can follow adjacent requirements. A profile shortcut sets type, class and audience, and clears the path. It leaves text and other filters in place.

A URL such as [20x A provider obligations](../explorer/?type=20x&class=A&affects=Providers&force=MUST) can be bookmarked. Query keys are `q`, `type`, `class`, `path`, `affects`, `force`, `ruleset`, `subset`, `has`, `term`, `tag` and `control`. Repeat a key for multiple values. A fragment such as `#CDS-CSO-UTC` identifies a rule in the selection. The rule's heading opens its standalone page.

### Add a facet

Add its values to the record's `facets` in `scripts/records.ts`. Add a label to `fields` in `reader/reader.js` and test membership and counts in `browser/explorer.mjs`. If the value depends on class or path, preserve that relationship in the scope or index separate versions. Rebuild both indexes and the pages together.

### Measurement { #measurement }

READER_MEASUREMENTS

## Local review { #maintenance }

Reading the [published prototype](../explorer/index.md) needs no download. For an optional reproduction, use the [source repository](https://github.com/px8o/pagefind-test) with Python 3.15.3, Bun 1.5.0 and a Chromium installation. From the source root on macOS or Linux, run the following commands.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --require-hashes -r requirements.txt
bun install --frozen-lockfile
bun run check
bun run preview
```

Open [the local rulebook](http://127.0.0.1:4178/pagefind-test/). Stop the preview with Ctrl+C. To repeat browser checks, run `CHROME_PATH=/path/to/chrome bun run browser` in another terminal while the preview is running. `bun run dev` rebuilds once and starts the preview. Restart after editing sources.

### Troubleshooting and deployment

- If a rule disappears, compare `output/20x-A.json` or the relevant export with the resolved audience, path and version in `html/reader/catalog.json`. Clear all filters before testing an ID.
- If search fails, open the plain directory and check the network requests for `pagefind/pagefind-entry.json`, WebAssembly and `reader/` files under the same base path. Serve over HTTP. Opening the HTML directly from disk cannot load the index reliably.
- Run the profile, static and browser suites after updating the snapshot. Ship the whole `html/` directory as one release, including the sitemap, static pages, reader sections and both indexes. Keep the previous release for rollback.
- Treat exported text as data. Only the build's own rendered sections are inserted as HTML. Review upstream data and code, keep asset requests same-origin, and configure the production content security policy for the theme and Pagefind's WebAssembly.

See [About](../about.md) for provenance and limitations.
