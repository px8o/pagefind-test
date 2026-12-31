# FedRAMP rules explorer

An unofficial [native Zensical rulebook](https://px8.org/pagefind-test/) and [Pagefind reader](https://px8.org/pagefind-test/explorer/) for the [pinned v34 working draft](rules/README.md).

The [site documentation](https://px8.org/pagefind-test/documentation/) includes the [evaluation](EVALUATION.md), screenshots, profile counts, implementation notes, deployment considerations and local review steps. Its Markdown lives in [documentation/index.md](documentation/index.md). The build inserts the evaluation and totals. Hosted verification refreshes the screenshots and measures the reader.

## Reproduce

Use Python and Bun from `.tool-versions`.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --require-hashes -r requirements.txt
bun install --frozen-lockfile
bun run check
bun run preview
```

Open [the rulebook](http://127.0.0.1:4178/pagefind-test/). With that preview open, run `CHROME_PATH=/path/to/chrome bun run browser`. The static build is in `html/`. Generated Markdown, exported profiles and generated navigation are disposable. Change the source generator, pinned data snapshot or authored documentation.

## Design

- [Model](scripts/model.ts) invokes the draft's enriched CLI and resolves scopes and versions.
- [Rule generator](scripts/rule-page.ts) writes standard Markdown. [Build](scripts/build.ts) runs native Zensical, without theme overrides.
- [Index](scripts/records.ts) packages rendered sections by ruleset and indexes one Pagefind record per resolved version.
- [Reader](reader/reader.js) combines matching sections and keeps filters in the URL. It runs on the explorer alone.
- The hosted workflow checks static output, profile membership and browser behavior before preparing a Pages artifact for review. Publish the reviewed artifact in full under `/pagefind-test/`.
