// Explorer enhancement only. Ordinary rule pages use Zensical's defaults.
(async () => {
  const $ = id => document.getElementById(id);
  const reader = $("reader"), box = $("rule-search"), dropdown = $("provider-profile");
  const fields = { type: "Certification", class: "Class", path: "Path", affects: "Audience",
    force: "Obligation", ruleset: "Ruleset", subset: "Subset", has: "Includes",
    tag: "Category", term: "Defined term", control: "Control" };
  const coordinates = ["type", "class", "path", "affects"];
  const base = new URL("../", location.href);
  const file = async path => {
    const response = await fetch(new URL("reader/" + path + ".json?layout=scope", base));
    if (!response.ok) throw Error("Unable to load " + path);
    return response.json();
  };
  function fail(error) {
    console.error(error);
    $("notice").textContent = "Search is unavailable. Browse the rule pages below or reload to retry.";
    reader.hidden = true;
    $("directory").hidden = $("notice").hidden = false;
  }
  function node(tag, text) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    return el;
  }
  const [engine, catalog] = await Promise.all([
    import(new URL("pagefind/pagefind.js", base)), file("catalog")
  ]).catch(error => { fail(error); return []; });
  if (!catalog) return;
  // Load the variation facet before the first query. Pagefind otherwise
  // returns counts only for the filters already requested by the client.
  try { await engine.filters(); } catch (error) { fail(error); return; }
  const { rules, aliases, profiles } = catalog;
  const variants = rules.flatMap(r => r.variants);
  const tuples = new Map(variants.flatMap(v => v.scopes).map(s => [s, s.split("|")]));
  const index = new Map(rules.map(r => [r.id, r]));
  const controls = new Map();
  const names = new Map(rules.flatMap(r => [[r.set,r.setName],[r.subset,r.subsetName]]));
  const compact = id => id.replaceAll("-", "");
  const codes = new Map([...index.keys(), ...Object.keys(aliases)].map(id => [compact(id), id]));
  const display = key => key.replace(/^rev5/, "Rev5");
  let state, serial = 0, timer;
  for (const name of profiles) dropdown.add(new Option(display(name).replace("-", " · Class "), name));
  const wide = matchMedia("(min-width: 800px)");
  $("filters").open = wide.matches;
  wide.addEventListener("change", () => { $("filters").open = wide.matches; });

  for (const [key, title] of Object.entries(fields)) {
    const values = [...new Set(variants.flatMap(v => v.facets[key]))].sort((a,b) => a.localeCompare(b, "en", { numeric:true }));
    if (!values.length) continue;
    const group = node("details"), summary = node("summary", title);
    group.append(summary);
    group.open = ["force", "ruleset"].includes(key) && wide.matches;
    const options = new Map();
    controls.set(key, options);
    if (values.length > 12) {
      const find = node("input");
      find.type = "search";
      find.placeholder = "Find " + title.toLowerCase();
      find.setAttribute("aria-label",find.placeholder);
      find.addEventListener("input", () => {
        for (const { row, caption } of options.values())
          row.hidden = !caption.toLowerCase().includes(find.value.toLowerCase().trim());
      });
      group.append(find);
    }
    for (const value of values) {
      const row = node("label"), input = node("input"), count = node("small");
      const caption = names.has(value) ? value + " · " + names.get(value) : display(value);
      input.type = "checkbox";
      input.name = key;
      input.value = value;
      input.addEventListener("change", () => change(key, value, input.checked));
      row.append(input, node("span", caption), count);
      group.append(row);
      options.set(value, { input, row, caption, count });
    }
    $("facets").append(group);
  }

  function read() {
    const params = new URLSearchParams(location.search);
    state = new URLSearchParams();
    if (params.get("q")) state.set("q", params.get("q"));
    for (const [key, value] of params)
      if (controls.get(key)?.has(value) && !state.has(key, value)) state.append(key, value);
    box.value = state.get("q") || "";
    refresh(location.hash.slice(1));
  }
  function change(key, value, on) {
    if (on) state.append(key, value);
    else state.delete(key, value);
    commit();
  }
  function commit(replace = false) {
    clearTimeout(timer);
    const url = new URL(location.pathname, location.origin);
    url.search = state;
    history[replace ? "replaceState" : "pushState"]({}, "", url);
    if (wide.matches && reader.getBoundingClientRect().top < 0)
      reader.scrollIntoView({block:"start"});
    refresh();
  }
  function reflect() {
    const chips = $("selection");
    chips.replaceChildren();
    for (const [key, options] of controls)
      for (const [value, {input}] of options) input.checked = state.has(key, value);
    for (const [key, value] of state) {
      if (key === "q") continue;
      const label = fields[key] + " · " + display(value);
      const button = node("button", label + " ×");
      button.setAttribute("aria-label", "Remove " + label);
      button.onclick = () => change(key, value, false);
      chips.append(button);
    }
    dropdown.value = profiles.find(profile => {
      const [type, grade] = profile.split("-");
      return coordinates.every((key,i) => state.getAll(key).join() === [type,grade,"","Providers"][i]);
    }) || "";
  }

  // Keep each path tied to its actual class, certification and audience.
  // Omitting a group gives counts for alternatives within that group.
  function scopeMatches(scope, selections) {
    return coordinates.every((key,i) => !selections[key] || selections[key].includes(scope[i]));
  }
  async function query(params, omit) {
    const filters = {}, selections = {};
    const raw = (params.get("q") || "").trim();
    const code = raw.toUpperCase();
    const id = codes.get(compact(code));
    let term = raw || null;
    if (id) { filters.identifier = id; term = null; }
    else if (names.has(code)) {
      filters.all = [{ [code.includes("-") ? "subset" : "ruleset"]:code }];
      term = null;
    }
    else if (/^[A-Z0-9]{3}-[A-Z0-9-]+$/.test(code)) {
      const prefixes = [...codes.values()].filter(id => id.startsWith(code));
      if (prefixes.length) { filters.identifier = { any: prefixes }; term = null; }
    }
    for (const key of controls.keys()) {
      const values = params.getAll(key);
      if (!values.length || omit === key) continue;
      selections[key] = values;
      filters[key] = { any:values };
    }
    if (coordinates.some(key => selections[key])) {
      const valid = [...tuples].filter(([, scope]) => scopeMatches(scope, selections)).map(([s]) => s);
      if (!valid.length) return { matched:new Set(), selections };
      filters.scope = { any:valid };
    }
    const response = await engine.search(term, { filters });
    const matched = new Set(Object.entries(response.filters.variation || {}).filter(([, n]) => n > 0).map(([key]) => key));
    if (matched.size !== response.results.length) throw Error("Missing Pagefind version counts");
    return { matched, selections };
  }

  function counts(key, { matched, selections }) {
    const tally = new Map();
    const coordinate = coordinates.indexOf(key);
    for (const rule of rules) {
      const seen = new Set();
      for (const variant of rule.variants) {
        if (!matched.has(variant.id)) continue;
        if (coordinate < 0) for (const v of variant.facets[key]) seen.add(v);
        else for (const scope of variant.scopes) {
          const tuple = tuples.get(scope);
          if (scopeMatches(tuple, selections)) seen.add(tuple[coordinate]);
        }
      }
      for (const v of seen) tally.set(v, (tally.get(v) || 0) + 1);
    }
    for (const [value, {count, input}] of controls.get(key)) {
      const n = tally.get(value) || 0;
      count.textContent = n;
      input.disabled = !input.checked && !n;
    }
  }

  const loaded = new Map();
  function sections(set) {
    if (!loaded.has(set)) loaded.set(set, file(set));
    return loaded.get(set);
  }
  // Leave the original Zensical controls and shared fields in place. For a
  // single match, unwrap its content so the reader never offers an empty choice.
  function prepareRule(body, versions, selections, link) {
    // The active filter chips already give the reader this context.
    const scoped = coordinates.some(key => selections[key]);
    if (scoped) body.querySelectorAll(".rule-scope").forEach(el => el.remove());
    const tabs = body.querySelector(".tabbed-set");
    if (!tabs) return;
    const keep = new Set(versions.map(v => v.id));
    const radios = tabs.querySelectorAll('input[type="radio"]');
    const labels = tabs.querySelectorAll(".tabbed-labels label");
    const panels = tabs.querySelectorAll(".tabbed-block");
    const next = [];
    // The native theme opens a radio's panel when its ID is the URL fragment.
    const target = radio => { link.hash = radio === radios[0] ? "" : radio.id; };
    for (const [i, panel] of panels.entries()) {
      if (!keep.has(panel.dataset.variant)) {
        radios[i].remove();
        labels[i].remove();
        panel.remove();
      } else next.push({ panel, radio:radios[i], label:labels[i] });
    }
    if (next.length !== versions.length) throw Error("Missing class panels");
    if (versions.length === 1) {
      target(next[0].radio);
      const panel = next[0].panel;
      panel.removeAttribute("class");
      tabs.replaceWith(panel);
    } else {
      // These tab groups arrive after the theme has initialized. The radio
      // inputs support native keyboard navigation without a second tab widget.
      const select = active => {
        target(active.radio);
        for (const item of next) item.label.toggleAttribute("data-current", item === active);
      };
      for (const item of next) item.radio.onchange = () => select(item);
      next[0].radio.checked = true;
      select(next[0]);
    }
    if (scoped || next.length < radios.length) {
      const applicable = versions.flatMap(v => v.scopes.map(s => tuples.get(s)))
        .filter(scope => scopeMatches(scope, selections));
      for (const section of body.querySelectorAll("[data-calendar]")) {
        if (!applicable.some(([type]) => type === section.dataset.calendar)) section.remove();
      }
      for (const [i, item] of next.entries()) {
        const grades = new Set(versions[i].scopes.map(s => tuples.get(s))
          .filter(scope => scopeMatches(scope, selections)).map(scope => scope[1]));
        if (/^Class(es)? /.test(item.label.textContent))
          item.label.textContent = (grades.size === 1 ? "Class " : "Classes ") + [...grades].sort().join(", ");
      }
      // A text or obligation filter can narrow the versions without selecting a profile.
      if (scoped) return;
      const routes = new Map();
      for (const [type, grade, path, party] of applicable) {
        const label = [party,path,display(type)].filter(Boolean).join(" · ");
        if (!routes.has(label)) routes.set(label, new Set());
        routes.get(label).add(grade);
      }
      const summary = body.querySelector(".rule-scope");
      summary.replaceChildren();
      for (const [route, grades] of routes) {
        if (summary.childNodes.length) summary.append(node("br"));
        summary.append(route + " " + [...grades].sort().join(", "));
      }
    }
  }
  async function article(rule, versions, selections) {
    const parts = await sections(rule.set);
    const result = node("article"), heading = node("h4"), link = node("a", rule.id + " · " + rule.name);
    result.id = result.dataset.rule = rule.id;
    link.href = new URL("rules/" + rule.id + "/", base);
    heading.append(link);
    result.append(heading);
    // Only same-build sections produced by Zensical are parsed as HTML.
    if (!parts[rule.id]) throw Error("Missing " + rule.id);
    const template = node("template");
    template.innerHTML = parts[rule.id];
    const body = template.content;
    prepareRule(body, versions, selections, link);
    body.querySelectorAll(".headerlink").forEach(el => el.remove());
    body.querySelectorAll("[id]:not(input)").forEach(el => el.removeAttribute("id"));
    body.querySelectorAll("a[href]").forEach(el => { el.href = new URL(el.getAttribute("href"), link.href); });
    body.querySelectorAll("h2").forEach(h => h.replaceWith(node("h5", h.textContent)));
    result.append(body);
    return result;
  }
  async function render(hash) {
    const seq = ++serial;
    reader.removeAttribute("data-ready");
    $("results").setAttribute("aria-busy", "true");
    reflect();
    const params = new URLSearchParams(state);
    const main = query(params);
    const totals = [...controls.keys()].map(async key => [key, await (params.has(key) ? query(params,key) : main)]);
    const [found, alternatives] = await Promise.all([main, Promise.all(totals)]);
    if (seq !== serial) return;
    const matches = rules.map(r => [r, r.variants.filter(v => found.matched.has(v.id))]).filter(([,vs]) => vs.length);
    const articles = await Promise.all(matches.map(([r,vs]) => article(r, vs, found.selections)));
    if (seq !== serial) return;
    for (const [key, subset] of alternatives) counts(key, subset);
    const n = matches.length;
    $("count").textContent = n + (n === 1 ? " rule" : " rules");
    $("show-rules").textContent = "Show " + $("count").textContent;
    const contents = document.createDocumentFragment(), jump = $("jump");
    jump.replaceChildren(new Option("Jump to…", ""));
    jump.disabled = !n;
    let set, subset, group;
    for (const [i, [rule]] of matches.entries()) {
      if (set !== rule.set) {
        set = rule.set;
        const title = set + " · " + rule.setName;
        const h = node("h2", title);
        h.id = set;
        contents.append(h);
        group = node("optgroup");
        group.label = title;
        jump.append(group);
        group.append(new Option(title, set));
      }
      if (subset !== rule.subset) {
        subset = rule.subset;
        const title = subset + " · " + rule.subsetName;
        const h = node("h3", title);
        h.id = subset;
        contents.append(h);
        group.append(new Option(title, subset));
      }
      group.append(new Option(rule.id + " · " + rule.name, rule.id));
      contents.append(articles[i]);
    }
    $("results").replaceChildren(contents);
    if (!n) $("results").append(node("p", "No rules match this combination. Remove a filter or try a different phrase."));
    $("results").removeAttribute("aria-busy");
    $("directory").hidden = $("notice").hidden = true;
    reader.hidden = false;
    reader.setAttribute("data-ready", "");
    $("missing").hidden = true;
    if (hash) {
      const dest = Object.hasOwn(aliases, hash) ? aliases[hash] : hash;
      if ((index.has(dest) || names.has(dest)) && $(dest)) $(dest).scrollIntoView({block:"start"});
      else if (index.has(dest)) {
        const link = node("a", "Read " + dest + " on its own page");
        link.href = new URL("rules/" + dest + "/", base);
        $("missing").replaceChildren("The linked rule is outside this selection. ", link);
        $("missing").hidden = false;
      }
    }
  }
  function refresh(hash) { render(hash).catch(fail); }
  dropdown.addEventListener("change", () => {
    for (const key of coordinates) state.delete(key);
    if (dropdown.value) {
      const [type, grade] = dropdown.value.split("-");
      state.set("type",type);
      state.set("class",grade);
      state.set("affects","Providers");
    }
    commit();
  });
  $("show-rules").onclick = () => {
    $("filters").open = false;
    $("filters").querySelector("summary").focus({preventScroll:true});
    $("filters").scrollIntoView({block:"start"});
  };
  $("clear-all").onclick = () => {
    state = new URLSearchParams();
    box.value = "";
    for (const find of $("filters").querySelectorAll("input[type=search]")) {
      find.value = "";
      find.dispatchEvent(new Event("input"));
    }
    commit();
    box.focus();
  };
  box.oninput = () => {
    clearTimeout(timer);
    const replace = state.has("q") && !!box.value;
    if (box.value) state.set("q",box.value);
    else state.delete("q");
    timer = setTimeout(() => commit(replace), 150);
  };
  $("jump").onchange = e => {
    if (!e.target.value) return;
    const dest = e.target.value;
    history.pushState({}, "", "#" + dest);
    $(dest).scrollIntoView();
    const focus = $(dest).querySelector("a") || $(dest);
    if (focus === $(dest)) focus.tabIndex = -1;
    focus.focus({preventScroll:true});
    e.target.value = "";
  };
  $("copy-view").onclick = async e => {
    const button = e.currentTarget;
    try {
      await navigator.clipboard.writeText(location.href);
      button.textContent = "Copied";
      setTimeout(() => { button.textContent = "Copy link"; }, 1600);
    } catch { prompt("Copy this selection", location.href); }
  };
  addEventListener("popstate", () => { clearTimeout(timer); read(); });
  read();
})();
