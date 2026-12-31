Unofficial v34 draft · [Browse individual pages](../index.md) · [How this works](../documentation/index.md#evaluation)

<link rel="stylesheet" href="../reader/reader.css?layout=tabs">
<div id="reader" hidden>
  <div class="query">
    <label for="rule-search">Search within rules</label>
    <input id="rule-search" type="search" placeholder="Rule ID, phrase or defined term" autocomplete="off">
    <button id="clear-all" type="button">Clear all</button>
  </div>
  <div id="selection"></div>
  <div class="columns">
    <details id="filters">
      <summary>Filters</summary>
      <div class="options">
        <label for="provider-profile">Provider profile</label>
        <select id="provider-profile"><option value="">Choose a profile</option></select>
        <div id="facets"></div>
        <button id="show-rules" type="button">Show results</button>
      </div>
    </details>
    <div class="reading">
      <div class="tools">
        <strong id="count" role="status">Searching…</strong>
        <select aria-label="Jump to a ruleset, subset or rule" id="jump"></select>
        <button id="copy-view" type="button">Copy link</button>
      </div>
      <p id="missing" hidden></p>
      <div id="results"></div>
    </div>
  </div>
</div>
<p id="notice" role="status">Browse every rule below. Enable JavaScript to filter rules and read them together.</p>
<div id="directory">
<!-- DIRECTORY -->
</div>
<script defer src="../reader/reader.js?layout=scope"></script>
