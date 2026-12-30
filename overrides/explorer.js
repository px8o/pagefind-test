// Zensical keeps this script alive across instant navigation.
(() => {
  const bundle = new URL("pagefind/pagefind.js", document.currentScript.src);
  let previous, controller;
  function mount() {
    const root = document.querySelector("#explorer");
    if (previous === root) return;
    previous = root;
    controller?.abort();
    if (!root) return;
    controller = new AbortController();
    initialize(root, controller.signal);
  }

  function initialize(root, signal) {
    const $ = (selector) => root.querySelector(selector);
    const all = (selector) => [...root.querySelectorAll(selector)];
    const listen = (el, name, callback) => el.addEventListener(name, callback, { signal });
    const choices = all("#filters input");
    const input = $("#rule-search"),
      profile = $("#provider-profile");
    const panel = $("#filters"),
      chips = $("#remove-filters");
    const rules = all("[data-rule]"),
      sets = all(".ruleset"),
      subsets = all(".subset");
    const variants = new Map(
      all("[data-variant]").map((node) => [
        node.dataset.variant,
        { node, id: node.closest("article").id, facets: JSON.parse(node.dataset.facets) },
      ]),
    );
    const media = matchMedia("(max-width: 900px)");
    const narrow = matchMedia("(max-width: 1150px)");
    $("#outline").open = !narrow.matches;
    listen(narrow, "change", () => ($("#outline").open = !narrow.matches));
    panel.open = !media.matches;
    listen(media, "change", () => (panel.open = !media.matches));
    const sections = all("[data-for]");
    let engine,
      generation = 0,
      timer,
      lastQuery = "",
      expanded = false;
    const interactive = ["#search-box", "#filters", "#expand", "#share"];
    const names = new Set(choices.map((box) => box.name));

    function readURL() {
      const params = new URLSearchParams(location.search);
      input.value = (params.get("q") || "").slice(0, input.maxLength);
      for (const box of choices) box.checked = params.getAll(box.name).includes(box.value);
    }

    function selection() {
      const params = new URLSearchParams();
      if (input.value.trim()) params.set("q", input.value.trim());
      for (const box of choices) if (box.checked) params.append(box.name, box.value);
      return params;
    }

    // Each query is evaluated by Pagefind. Asking again without a selected
    // facet gives the alternatives that would match all the OTHER facets.
    async function query(params, omit) {
      const filters = {};
      for (const key of names) {
        if (key !== omit && params.has(key)) filters[key] = { any: params.getAll(key) };
      }
      if (filters.type && filters.class) {
        filters.profile = {
          any: filters.type.any.flatMap((type) => filters.class.any.map((c) => type + "-" + c)),
        };
        delete filters.type;
        delete filters.class;
      }
      let text = params.get("q");
      const code = text?.toUpperCase();
      const target = code && document.getElementById(code);
      if (target && root.contains(target) && target.matches(".ruleset,.subset,[data-rule]")) {
        // Exact identifiers should not pick up incidental references.
        const key = target.matches(".ruleset")
          ? "ruleset"
          : target.matches(".subset")
            ? "subset"
            : "identifier";
        filters.all = [{ [key]: code }];
        text = null;
      } else if (/^[a-z]{3}-[a-z]{1,3}(-[a-z]{0,3})?$/i.test(text)) {
        text = text.replaceAll("-", "");
      }
      const result = await engine.search(text, { filters, sort: { order: "asc" } });
      const hits = Object.entries(result.filters.variation || {})
        .filter(([, n]) => n > 0)
        .map(([id]) => id);
      if (hits.length !== result.results.length || hits.some((id) => !variants.has(id)))
        throw new Error("Pagefind and the rendered release disagree");
      return hits;
    }

    function updateChoices(params, available) {
      // Native counts describe variations. Count distinct canonical IDs per
      // value, and only attribute a type or class to its actual profile pair.
      const counts = new Map();
      for (const key of names) {
        const values = new Map();
        counts.set(key, values);
        const other = key === "type" ? "class" : key === "class" ? "type" : null;
        for (const hit of available.get(key) || available.get(null)) {
          const { facets, id } = variants.get(hit);
          for (const value of facets[key]) {
            if (
              other &&
              params.has(other) &&
              !params
                .getAll(other)
                .some((v) => facets.profile.includes(key === "type" ? value + "-" + v : v + "-" + value))
            )
              continue;
            if (!values.has(value)) values.set(value, new Set());
            values.get(value).add(id);
          }
        }
      }
      const buttons = [];
      for (const box of choices) {
        const count = counts.get(box.name).get(box.value)?.size || 0;
        box.disabled = !count && !box.checked;
        const label = box.parentElement;
        label.hidden = box.disabled && box.name === "subset" && params.has("ruleset");
        label.querySelector("small").textContent = count;
        if (!box.checked) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.key = box.name;
        const value =
          (box.name === "class" ? "Class " : "") + (box.value === "rev5" ? "Rev5" : box.value);
        button.textContent = value + " ×";
        button.setAttribute("aria-label", "Remove " + value);
        button.onclick = () => {
          box.checked = false;
          input.focus({ preventScroll: true });
          update("push");
        };
        buttons.push(button);
      }
      chips.replaceChildren(...buttons);
      $("#chosen").textContent = buttons.length || "";
      $("#clear-all").hidden = !params.size;
      const preset =
        ["type", "class", "affects"].every((key) => params.getAll(key).length === 1) &&
        params.get("affects") === "Providers";
      profile.value = preset ? params.get("type") + "-" + params.get("class") : "";
      profile.options[0].textContent =
        preset || !["type", "class", "affects"].some((k) => params.has(k))
          ? "All profiles"
          : "Custom filters";
    }

    function display(ids, params) {
      const visible = new Set(ids);
      for (const [key, { node, facets }] of variants) {
        node.hidden = !visible.has(key);
        if (node.hidden) continue;
        for (const span of node.querySelectorAll("[data-type]")) {
          const type = span.dataset.type;
          const classes = facets.profile
            .filter((p) => p.startsWith(type + "-"))
            .map((p) => p.split("-")[1])
            .filter((c) => !params.has("class") || params.getAll("class").includes(c));
          span.hidden = !classes.length || (params.has("type") && !params.getAll("type").includes(type));
          const text = (type === "rev5" ? "Rev5" : type) + " " + classes.join(", ");
          if (span.textContent !== text) span.textContent = text;
        }
      }
      for (const block of all("[data-framework]"))
        block.hidden = params.has("type") && !params.getAll("type").includes(block.dataset.framework);
      for (const article of rules)
        article.hidden = !article.querySelector("[data-variant]:not([hidden])");
      for (const el of [...subsets, ...sets]) el.hidden = !el.querySelector("[data-rule]:not([hidden])");
      for (const link of sections) link.hidden = document.getElementById(link.dataset.for).hidden;
      const n = rules.filter((r) => !r.hidden).length,
        m = sets.filter((s) => !s.hidden).length;
      const count = n + " rule" + (n === 1 ? "" : "s") + " in " + m + " ruleset" + (m === 1 ? "" : "s");
      $("#result-count").textContent = count;
      $("#show-results").textContent = "View " + n + " rule" + (n === 1 ? "" : "s");
      $("#no-results").hidden = n > 0;
      $("#outline").hidden = $("#expand").disabled = !n;
      updateOutline();
    }
    function updateOutline() {
      const current =
        sets.filter((s) => !s.hidden && s.getBoundingClientRect().top < 155).at(-1) ||
        sets.find((s) => !s.hidden);
      for (const item of sections) {
        const active = item.dataset.for === current?.id;
        if (item.classList.contains("current") !== active) item.classList.toggle("current", active);
      }
    }

    function fail(error) {
      if (signal.aborted) return;
      console.error("Rules Explorer search", error);
      display(variants.keys(), new URLSearchParams());
      for (const selector of [...interactive, "#clear-all", "#remove-filters"])
        $(selector).hidden = true;
      $("#search-error").hidden = false;
      root.dataset.failed = "";
      delete root.dataset.ready;
      controller.abort();
    }

    async function update(mode = "restore") {
      const ticket = ++generation;
      clearTimeout(timer);
      const params = selection();
      const keys = [null, ...[...names].filter((k) => params.has(k))];
      try {
        const results = await Promise.all(keys.map((key) => query(params, key)));
        if (ticket !== generation || signal.aborted) return;
        const available = new Map(keys.map((key, i) => [key, results[i]]));
        const hash = mode === "restore" ? location.hash : "";
        const target = document.getElementById(hash.slice(1));
        const anchor = target && root.contains(target) && target.matches("[data-rule],.ruleset,.subset");
        if (!params.size && results[0].length !== variants.size) throw new Error("Incomplete index");
        display(results[0], params);
        if (anchor && target.hidden) {
          input.value = "";
          for (const box of choices) box.checked = false;
          $("#feedback").textContent = "Filters cleared to show the linked rule.";
          return update();
        }
        updateChoices(params, available);
        const url = new URL(location.href);
        url.search = params;
        url.hash = hash;
        if (url.href !== location.href) {
          const push = mode === "push" || (mode === "typing" && !lastQuery);
          history[push ? "pushState" : "replaceState"](history.state, "", url);
        }
        lastQuery = params.get("q") || "";
        for (const selector of interactive) $(selector).inert = false;
        root.dataset.ready = "";
        if (anchor) {
          target.scrollIntoView();
          target.focus({ preventScroll: true });
        } else if (mode !== "restore" && !media.matches && root.getBoundingClientRect().top < 0) {
          window.scrollTo(0, 0);
        }
      } catch (error) {
        fail(error);
      }
    }

    function clear() {
      input.value = "";
      for (const box of choices) box.checked = false;
      input.focus();
      update("push");
    }
    listen(profile, "change", () => {
      const [type, grade] = profile.value.split("-");
      const preset = { type, class: grade, affects: type && "Providers" };
      for (const box of choices) if (box.name in preset) box.checked = preset[box.name] === box.value;
      update("push");
    });
    listen(panel, "change", (e) => {
      if (e.target.matches("input")) update("push");
    });
    listen(input, "input", () => {
      generation++;
      clearTimeout(timer);
      timer = setTimeout(() => update("typing"), 110);
    });
    listen($("#clear-all"), "click", clear);
    listen($("#no-results button"), "click", clear);
    listen($("#show-results"), "click", () => {
      panel.open = false;
      $("#filters summary").focus();
    });
    listen($("#expand"), "click", () => {
      expanded = !expanded;
      for (const d of all("#results details")) d.open = expanded;
      $("#expand span").textContent = expanded ? "Collapse details" : "Expand details";
    });
    listen($("#share"), "click", async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        $("#feedback").textContent = "Link copied.";
      } catch {
        $("#feedback").textContent = "Copy the link from your address bar.";
      }
      setTimeout(() => ($("#feedback").textContent = ""), 3000);
    });
    listen(window, "keydown", (e) => {
      if (
        e.key === "/" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.target !== input &&
        !input.closest("[hidden]")
      ) {
        e.preventDefault();
        input.focus();
      }
    });
    listen(window, "scroll", updateOutline);
    listen($("#outline"), "click", (e) => {
      if (narrow.matches && e.target.closest("a")) $("#outline").open = false;
    });
    const restore = () => {
      if (engine && root.isConnected) {
        readURL();
        update();
      }
    };
    listen(window, "popstate", restore);
    listen(window, "hashchange", restore);
    signal.addEventListener("abort", () => clearTimeout(timer));
    import(bundle.href)
      .then(async (pagefind) => {
        await pagefind.filters();
        engine = pagefind;
        restore();
      })
      .catch(fail);
  }

  if (typeof document$ !== "undefined") document$.subscribe(mount);
  else mount();
})();
