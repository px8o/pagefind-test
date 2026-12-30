# Rules Explorer

[Open the standalone preview](https://px8.org/pagefind-test/explorer/) · [Documentation and screenshots](https://px8.org/pagefind-test/documentation/) · [Compare one rule](https://px8.org/pagefind-test/explorer/?q=CDS-CSO-UTC) · [Read the evaluation](EVALUATION.md)

This is an unofficial prototype for browsing the FedRAMP 2026 process rules (FRR). It uses Zensical to publish a complete static rulebook and Pagefind to search the resolved variations in your browser. Confirm current requirements on the [official site](https://www.fedramp.gov/2026/).

Choose a **Provider profile** to view the corresponding provider export. Selecting type and class alone includes other parties. In the comparison above, Class A permits use of a trust center and Class B requires it. Choose 20x A and MUST to see why matching the force and the class on the same variation matters.

## Local review

For a phone review, [open the published explorer](https://px8.org/pagefind-test/explorer/). No installation is needed. The steps below are optional for developers who want to reproduce the prototype on macOS or Linux.

Start with a checkout of [the source repository](https://github.com/px8o/pagefind-test). Use Bun 1.5.0, Python 3.15.3 and an isolated virtual environment. [The version file](.tool-versions) works with mise. In the repository root, with these versions on PATH, run

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --require-hashes -r requirements.txt
bun install --frozen-lockfile
bun run build
bun run preview
```

Open `http://127.0.0.1:4178/pagefind-test/explorer/` in the browser on that computer. Search for `CDS-CSO-UTC`. Switch the provider profile from 20x Class A to Class B and confirm that MAY changes to MUST. Tap **Docs** to review this guide. Stop the preview with Ctrl+C.

To use a different port, set `PORT`. For development, stop the preview and use `bun run dev`. This starts Zensical serve on its development port, normally `http://127.0.0.1:8000/pagefind-test/explorer/`. It watches the inputs, regenerates the index, and reloads changes. Restart after editing the running TypeScript generator itself so Bun reloads its imports.

The build recreates `src/` and `html/`. Keep authored material outside both. A clean build removes old index shards. The only deployable directory is `html/`. No extra indexing step or backend is needed.

### Verification

```sh
bun run check
bun run preview
```

In another terminal with Node 24 and Bun on PATH, use an installed Chrome or the matching Playwright Chromium.

```sh
CHROME_PATH="$(command -v google-chrome)" bun run browser
# Or, with Playwright Chromium installed
bun run browser
```

`check` runs TypeScript, resolution and renderer tests, a strict Zensical build, and assertions against the emitted HTML and Pagefind metadata. The browser suite uses the actual index, verifies displayed statements and membership against all provider exports and forces, and covers search, URL history, invalid selections, instant navigation, mobile keyboard access, both themes and static fallbacks. To test a different mount, supply the project base URL including its trailing slash to `bun run browser`. Testing an identical release is important because the assertions read the local source.

## Source and build

[The documentation page](https://px8.org/pagefind-test/documentation/) combines this guide and [the evaluation](EVALUATION.md) during the build. Edit those Markdown files to update the published text. The page template and screenshot files live in `documentation/`.

The [consolidated JSON](rules/fedramp-consolidated-rules.json), schema and the transitive dependencies of the profile exporter are unchanged files from [the matching rules revision](https://github.com/FedRAMP/rules/tree/43e916b3ad2c2a82b1bc682df894ec10de25f195). Its release is CR26.v33, dated December 3, 2026. The JSON SHA-256 is `f3f4efc9a25ce2610e6a5469c43b7ee77afb8029601272f01a688b89f83e8de4`. The [2026 site snapshot](https://github.com/FedRAMP/2026/tree/f3a6f958059d583ff6816d2eb39bce2fcbcb7daa) supplied the reference design and pinned that same rules revision. This project builds independently. Its repository contains no full documentation tree, submodule, control catalog, upstream deployment workflow or automatic upstream sync.

1. [profiles.ts](scripts/profiles.ts) validates the consolidated source, reads `info.meta.profiles` and runs the matching exporter for each supported pair. Export failures stop the build.
2. [explorer-data.ts](scripts/explorer-data.ts) traverses FRR in source order. Providers use the exported entries. Other parties use the same upstream subset, applicability and class-content functions. Explicit flags can include or remove a class. An omitted field inherits its common value. An explicit list or object replaces the entire common field. Independent audiences remain visible without a class filter. Profiles are combined only when the complete effective entries are deeply equal.
3. [render.ts](scripts/render.ts) and [details.ts](scripts/details.ts) write escaped HTML inside a generated Markdown page. Each rule has one canonical ID. Each effective variation is a child with a stable key, visible force, applicable profile labels and static content. Required lists and warnings are in the reading flow. Native disclosures contain dates, notes, history, notifications, artifacts, control references, schemas, workflows and related links. The [theme override](overrides/main.html) keeps Zensical's palette, top link and instant navigation.
4. [records.ts](scripts/records.ts) sends one plain-text record per variation to the [Pagefind Node API](https://pagefind.app/docs/node-api/) under Bun. Flat string metadata identifies the rule, variant and release. Filters hold arrays of strings, including the valid type/class pairs. Sort metadata records source order. A unique `?variant=` distinguishes index URLs sharing the same canonical hash. A reader opening a record sees the rule in context. Share a filtered view for a particular class.
5. [explorer.js](overrides/explorer.js) imports Pagefind on the explorer route. [Compound filtering](https://pagefind.app/docs/js-api-filtering/) uses `any` within each facet, AND across facets and a composite profile filter whenever type and class are both selected. A null term browses the index. A high-cardinality `variation` filter tells the client which rendered entries to show without retrieving any result fragments. A second query per active facet, omitting that facet, yields valid alternatives. Distinct rule IDs provide reader-facing counts. No browser code resolves raw policy.
6. URL parameters use repeated keys, e.g. `?type=20x&class=B&affects=Providers&force=MUST&force=SHOULD`. Typed edits coalesce in history. Invalid options are discarded. A conflicting anchor takes priority and clears the filters with a notice. The site rebinds on Zensical [document changes](https://zensical.org/docs/customization/) and aborts old listeners. Search normally works without storage. The theme may store a palette preference.

## Updating and extending

Update the data, schema, exporter and its imports together from one reviewed release. Record the revision, date and hash here. Review changes in supported profiles, class fields, hierarchy and coverage before publishing. Run the entire verification sequence. Treat a new unresolved variant or missing rule as an error to investigate. Keep CR26.v33 examples version-specific. The official rule URLs remain on their original host. Definitions, KSI and Rev5 resources are linked from [About](about.md).

To add a facet derived from effective content, update `facets()` in `scripts/records.ts` and add its label in `headings` in `scripts/render.ts`. Use stable, nonempty string values and an empty array for absence. Both the rendered variant and its Pagefind record use this function. Choice discovery, URL handling and counts then follow automatically. Add a synthetic test for inherited and replaced content, plus a browser test for counts and impossible combinations. A new dimension correlated with a profile needs explicit paired keys or further record splitting.

## Hosting and troubleshooting

- Serve the directory over HTTP. Module imports, workers and index retrieval can fail on `file:` URLs. Check `pagefind/pagefind-entry.json`, the referenced metadata, the worker and language WASM files. A missing index leaves the rulebook readable. If a release appears inconsistent, rebuild cleanly, publish all files together and refresh stale CDN caches.
- `site_url` in `zensical.toml` sets canonical and sitemap URLs. Theme links, scripts, fonts and the index resolve relative to the current mount. For a new host set the canonical base, keep the explorer under `explorer/` and test instant navigation there. The hosted verification workflow on `main` prepares an artifact. Publishing is a separate release step. Publish the complete reviewed contents of `html/` with an empty `.nojekyll` file at the root of `gh-pages`. Verify the Pages deployment and live explorer, index and documentation before announcing a release.
- The runtime uses local fonts, icons, scripts and Pagefind assets. No analytics or third-party service is required. Search terms and URL values become text or checked states. They never become HTML. Shared query strings can appear in history, web logs and referrers. Avoid submitting sensitive information.
- A restrictive CSP must permit self-hosted scripts, fetches and workers, and WebAssembly compilation where required. Check the browser console for blocked worker creation and `wasm-unsafe-eval`. Inspect Zensical's generated inline bootstrap scripts and styles and use matching hashes or an approved externalized build. Test a proposed policy in report-only mode, including navigation and fallbacks. This prototype makes no changes to existing security headers.
- Search matches titles, identifiers, statements and supporting text. Partial IDs use a punctuation-free token. Exact known codes use Pagefind filters to avoid incidental cross-references. Ordinary words can match prefixes or stems. Try a quoted phrase when results seem broad. Rules stay in canonical order. Open supporting information if the matching words are absent from the statement.
- Print the filtered view after expanding any details you need. Closed details stay closed. The standalone preview excludes the rulebook from global Zensical indexing and disables the redundant search box. There is no change to the official site's global search or URLs.
