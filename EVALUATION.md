# Standalone architecture and evaluation

[Try the explorer](https://px8.org/pagefind-test/explorer/) · [Evaluation](#evaluation) · [Screenshots](#screenshots) · [Coverage](#scope-and-correctness) · [Performance](#local-performance-and-accessibility) · [Implementation and developer guide](README.md)

## Evaluation

**Keep Pagefind for the searchable rulebook and test it with readers before expanding it.** The prototype answers the important question correctly. When a statement changes between classes, a reader can see exactly which version applies. The cost is maintaining the code that resolves those differences and presents them together.

### 1. What does Pagefind provide directly?

Pagefind 1.6.0 builds a static full-text index, normalizes words, stems terms, handles quoted phrases, intersects filters and sorts results. It runs in the browser using a worker and WebAssembly. Its built-in interface can show individual records and counts. A reader needs one result per rule, even when several versions match. That grouping is custom.

### 2. How much custom JavaScript was required?

The browser code in `explorer.js` is **13,325 bytes unminified**. It translates controls into queries, updates the visible rules and outline, counts distinct IDs and keeps shareable URLs in sync with browser history. To show valid alternatives, it sends one extra query per active filter group. Zensical, Pagefind and the application together accounted for about 284 kB of decoded scripts in the measured page load.

### 3. How much complexity did the build add?

Developers still run one build command. Behind it, the generator validates the source, runs six provider exports for this release, resolves and groups entries, then sends the same data to the HTML renderer and the Pagefind indexer. The extra work is keeping those outputs in agreement as the source changes. There is no search server to operate. We did not time a comparable build without Pagefind.

### 4. Could the existing templates be reused?

Only in part. Zensical’s theme, palette and navigation worked well. The original Handlebars requirement template expects site-wide link maps, tab layouts and control data. Importing those dependencies would undo much of the benefit of a standalone site. We reused the authoritative rules code and wrote smaller renderers for statements, warnings, tables and expandable details. Those renderers now need their own tests.

### 5. Does Pagefind handle FedRAMP applicability cleanly?

**Only after the build resolves it.** The exporter handles inheritance and exceptions. Pagefind searches 292 effective variations of 243 rules. The type and class must stay paired, and the force must match that same variation. For example, [Use Trust Centers](https://px8.org/pagefind-test/explorer/?q=CDS-CSO-UTC) permits an action in 20x A and requires it in 20x B. A query for A and MUST must exclude it.

This required a second safeguard. Sharing an index URL across variations lost 19 of the 71 expected 20x A provider rules. Giving each variation its own index URL restored all 71 while keeping the public rule anchor stable.

### 6. Will the explorer be maintainable as rules change?

Yes, if each release is reviewed. Using the upstream exporter avoids a second interpretation of the rules. Comparing complete entries for every supported profile catches changes that a count alone would miss. A new field could still be missing from the display, and a new relationship between filters could produce impossible combinations. Each release needs schema, renderer and profile comparisons.

### 7. Is performance acceptable?

For this collection on the test computer, yes. Filtering was ready in 204–213 ms. Across nine queries, input to the next frame took 117–140 ms including a 110 ms delay before searching. The page still built roughly 35,000 DOM nodes and transferred 1.91 MB uncompressed. Both viewport sizes ran on the same computer. Physical phones and slow connections remain unmeasured.

### 8. Is Pagefind preferable to lightweight custom filtering?

For this explorer, **yes, because readers can search supporting text and phrases as well as filter rules**. For a fixed checklist of 243 rules with only checkboxes, a small custom filter would be easier to maintain and could avoid the worker and WebAssembly. The choice here rests on search features. No head-to-head speed comparison was run.

### 9. Would this scale to a unified reference explorer?

The indexing approach is promising. Rendering every collection into one page is the biggest risk. Give definitions, indicators, controls and narrative guidance distinct record types, stable IDs and a collection filter. Keep historical releases separate. Benchmark a larger sample and watch memory, startup and the cost of extra filter queries. If those grow too high, split the static HTML by ruleset while preserving direct links and reading without scripts.

### 10. What needs to change before production?

First, validate the wording and profile choices with providers, assessors and agencies. Test screen readers, high zoom, keyboard focus, printing, real mobile devices and slow networks. Require a reviewed comparison of every release with its exports and check external references. Then validate the content security policy, worker and WebAssembly loading, caching, compression and rollback. Keep the preview clearly unofficial pending an authority and branding review.

## What the prototype demonstrates

The full 2026 generator builds a source export, copies narrative material, expands a large mapping into provider-specific Markdown, renders through Handlebars, and runs Zensical. Its navigation also selects pages for global search. Copying that pipeline would duplicate the dependency graph and complicate an isolated review. The standalone site has a root entry, one index-excluded rulebook, an About page and [project documentation](https://px8.org/pagefind-test/documentation/). Definitions, guidance, controls and certification-specific pages remain at their original locations. There is no dependency on the full site at build time.

The same rule resolution used for the source exports runs before both HTML and index generation. The original requirement partial was useful as a checklist, but it expects a large context with Markdown-specific link targets, tabs, OSCAL data and all-site mappings. Reusing that partial directly would reintroduce those dependencies. Small typed renderers preserve the reading conventions, including serif headings, explicit force, warnings, collapsible details and links. They cover the current fields. A new source presentation field needs a renderer and test even if the exporter already understands it.

## Why the index is shaped this way

- [Pagefind 1.6.0](https://pagefind.app/docs/) supplies indexing, text normalization, stemming, quoted searches, sorting, a worker, static WASM and filter intersections. The [Node API](https://pagefind.app/docs/node-api/) ran directly under Bun 1.5.0, including creation, custom records and in-memory file emission. The [Python API](https://pagefind.app/docs/py-api/) would add a second handoff for the TypeScript data. Python already hosts Zensical.
- Browser tests exposed two failure modes. Reusing the canonical URL on every variation reduced the raw results from 292 to 243 and left only 52 of 71 provider 20x A rules. Distinct record URLs corrected it. A flat 20x plus D query could match records shared by 20x and Rev5 D. An explicit pair filter returns zero. An empty `any` array is also unsafe for this purpose. The client submits the actual requested pair, even when unsupported.
- [Faceted components](https://pagefind.app/docs/components/config/) support browsing, [checkbox panes](https://pagefind.app/docs/components/filter-pane/), [dropdowns](https://pagefind.app/docs/components/filter-dropdown/) and [custom result templates](https://pagefind.app/docs/components/results/). They count records. They would need additional logic for canonical aggregation, keeping related profiles paired, nested rules and static fallback. The prototype uses the [JavaScript API](https://pagefind.app/docs/api/) and native controls. No Pagefind UI component is part of the accessibility claim.
- The client is about 13 kB of unminified application JavaScript. It translates checkboxes into Pagefind queries, uses returned variation keys to toggle existing HTML, deduplicates counts, manages the outline, and synchronizes browser history. One extra search per selected facet keeps OR alternatives available. This is the main custom cost. No result fragments or consolidated JSON were fetched during the browser suite.
- Exact IDs and section codes take precedence over related references. A punctuation-free alias handles partial hyphenated IDs. Ranking and HTML weights would add little to a canonically ordered rulebook. Pagefind can return surprising prefix matches on ordinary text. Search highlighting and relevance-first navigation remain possible improvements.

## Scope and correctness

The pinned release contains 17 rulesets, 54 qualified subsets, 243 canonical rule IDs and 292 effective variations. Twenty-two rules are class independent. The provider preset adds the Providers filter. A class without a party includes non-provider obligations. Path means declared rule coverage. The data does not encode an applicant eligibility matrix for every route.

| Certification | Provider rules | All matching parties |
| --- | ---: | ---: |
| 20x A | 71 | 100 |
| 20x B | 161 | 204 |
| 20x C | 161 | 204 |
| Rev5 B | 166 | 210 |
| Rev5 C | 166 | 210 |
| Rev5 D | 166 | 210 |

These are measurements for CR26.v33. The source-derived tests compare IDs and complete effective objects for each exported profile. Browser tests separately compare rendered statements, force, and membership, including every supported profile and force combination. The trust-center rule changes from MAY in 20x A to MUST in 20x B. The per-service certification materials rule excludes A and changes from MAY in B/C to MUST in Rev5 D.

## Local performance and accessibility

These observations come from cold Chrome sessions on an Apple Silicon computer using a loopback preview on December 30, 2026, before the Docs link was added. The mobile column uses a phone viewport on the same CPU. No network throttling. Public network and device speeds will vary.

| Measurement | Desktop 1440 × 980 | Mobile 390 × 844 |
| --- | ---: | ---: |
| First contentful paint | 128 ms | 112 ms |
| Initial ready state | 213 ms | 204 ms |
| Input through next frame, nine queries including clear | 117–139 ms | 126–140 ms |
| JavaScript heap used near readiness | 8.3 MB | 8.3 MB |
| Measured layout shift | 0 | 0 |

The complete HTML is about 955 kB, or 86 kB compressed with gzip. The generated Pagefind directory is about 962 kB including optional UI files and fragments. Transfer on the uncompressed local preview was about 1.91 MB in 18 requests, including about 284 kB of decoded scripts across Zensical, Pagefind and the application. Initial search uses a null query and the full rule collection. The timing includes the 110 ms input debounce. Chrome reported roughly 35,000 DOM nodes. The heap number excludes native layout, worker and other process memory.

Timing used browser paint and resource entries, a MutationObserver on `data-ready`, the next frame after each settled search URL, and Chrome's performance metrics. Screenshots and width checks covered 320, 390, 1024 and 1440 CSS pixels. Axe's WCAG A/AA rules through 2.1 reported no violations on the initial light desktop and dark phone views. The browser suite tested keyboard selection and fallback without JavaScript or Pagefind. These tests do not establish Section 508 conformance. Physical devices, screen readers, print layouts across engines and slow connections need further testing.

## Path to a maintained standalone explorer

1. **Release intake.** Keep a pinned, immutable snapshot with its exporter and schema. Run validation and profile diffs for every candidate. Add a review report listing changed wording, fields, affected parties and effective dates. Flag unhandled schema additions and validate all external cross-links before adoption. Retain the previous release artifact for rollback.
2. **Presentation contract.** Extract the normalized model into a versioned, build-only package if a second consumer appears. Keep audience and eligibility semantics with the authoritative exporter. Share small renderer helpers with the documentation pipeline where interfaces can stay narrow. Add cross-release fixtures for renames, date exceptions and new profile pairs.
3. **Reader validation.** Test tasks with agency, assessor and provider readers, especially type/class versus preset selection, optional requirements, change history and interpretation of paths. Have accessibility specialists verify the long document, focus restoration, live announcements and collapsed controls in multiple browsers. Validate assistive technology behavior at high zoom. Add sample search judgments before changing ranking or introducing highlighting.
4. **Larger collections.** Add namespaced record keys such as `FRD/<id>` and a collection filter. Give definitions, indicators and controls separate typed renderers and tests. Preserve canonical URLs. Keep historical releases in separate indexes so a reader cannot accidentally blend requirements from different dates. When a larger privacy-reviewed benchmark shows slow initial rendering, split static pages by ruleset, retain no-script navigation and load only matching pre-rendered sections. Reassess the high-cardinality variation facet and per-facet queries at that point.
5. **Deployment.** Keep self-hosted immutable assets, compression and complete release swaps. Review CSP against the actual worker and inline theme scripts, check caching across releases, and monitor payload, first usable content, input latency and memory on slow devices. Run browser tests under the target subdirectory and verify the deployed artifact and its fallback. Keep the preview visibly unofficial until any separate review of authority and branding.

## Screenshots

These are captures of the published preview. The phone layouts use a 390-pixel browser viewport. Open any image for a closer look.

### Class A permits use of a trust center

![One mobile result for the 20x Class A provider profile with force MAY](documentation/screens/mobile.jpg)

### Selecting a provider profile

![Mobile filter controls showing 71 applicable 20x Class A provider rules](documentation/screens/mobile-filters.jpg)

### Mobile dark theme

![Dark mode with the full collection and the Verified Emails rule](documentation/screens/dark.jpg)

### Browsing on desktop

![Desktop rulebook with filters and a matching outline](documentation/screens/desktop.jpg)

### Comparing effective forces

![One rule with two variations, MAY in 20x A and MUST in the other supported profiles](documentation/screens/comparison.jpg)
