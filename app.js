(() => {
  "use strict";

  const DATA = window.TIER_DATA;
  const { meta, units } = DATA;

  const ELEMENTS = ["Fire", "Thunder", "Ice", "Light", "Dark", "Null", "Multi"];
  const WEAPONS = ["Slash", "Pierce", "Strike", "Unlisted"];
  const WEAPON_ICON = { Slash: "assets/slash.png", Pierce: "assets/pierce.png", Strike: "assets/strike.png" };
  const TIER_COLORS = {
    10: "#ff7a59", 9: "#ff9a4d", 8: "#ffb547", 7: "#f2cf4e", 6: "#c8d65a", 5: "#8fd16f",
    4: "#5fc49a", 3: "#4fb3c4", 2: "#5b9bd5", 1: "#7a87c9", 0: "#8a8fa3",
  };
  const MAX_PER_ROW = 3;

  // Columns (role / sub-role) in the order they appear in the sheet.
  const colKey = (u) => `${u.role}|${u.sub ?? ""}`;
  const firstSeen = new Map();
  for (const u of units) {
    const k = colKey(u);
    const pos = (u.board === "lb1" ? 0 : 10000) + u.order[1]; // the LB1 board's layout defines the order
    if (!firstSeen.has(k) || firstSeen.get(k).pos > pos) firstSeen.set(k, { key: k, role: u.role, sub: u.sub, pos });
  }
  const unsorted = [...firstSeen.values()].sort((a, b) => a.pos - b.pos);
  const roleOrder = [...new Set(unsorted.map((c) => c.role))];
  const columns = unsorted.sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role) || a.pos - b.pos);

  // Searchable text per unit (includes canonical names for aliases, e.g. "Aoi" -> "Erika Aoi").
  const reverseAlias = {};
  for (const [alt, canon] of Object.entries(meta.aliases || {})) {
    (reverseAlias[canon] ||= []).push(alt);
  }
  for (const u of units) {
    const names = [u.name, meta.aliases?.[u.name], ...(reverseAlias[u.name] || [])].filter(Boolean);
    u._hay = `${names.join(" ")} ${u.style}`.toLowerCase();
    u._char = meta.aliases?.[u.name] || u.name; // canonical character, for the click-to-filter
  }

  // ---------- state ----------
  const state = { board: "lb1", q: "", char: "", el: new Set(), wp: new Set(), layout: "table" };

  // Layout: the user's saved choice wins; otherwise pick by screen size and follow it as it changes.
  const LAYOUT_KEY = "tierlist-layout";
  const narrow = window.matchMedia("(max-width: 760px)");
  const savedLayout = () => {
    try { return localStorage.getItem(LAYOUT_KEY); } catch { return null; }
  };
  const autoLayout = () => (narrow.matches ? "list" : "table");
  state.layout = ["table", "list"].includes(savedLayout()) ? savedLayout() : autoLayout();

  function readURL() {
    const p = new URLSearchParams(location.search);
    if (p.get("board") === "lb3") state.board = "lb3";
    state.q = p.get("q") || "";
    state.char = p.get("char") || "";
    (p.get("el") || "").split(",").filter((x) => ELEMENTS.includes(x)).forEach((x) => state.el.add(x));
    (p.get("wp") || "").split(",").filter((x) => WEAPONS.includes(x)).forEach((x) => state.wp.add(x));
  }
  function writeURL() {
    const p = new URLSearchParams();
    if (state.board !== "lb1") p.set("board", state.board);
    if (state.q) p.set("q", state.q);
    if (state.char) p.set("char", state.char);
    if (state.el.size) p.set("el", [...state.el].join(","));
    if (state.wp.size) p.set("wp", [...state.wp].join(","));
    const qs = p.toString();
    history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
  }

  const tokens = () => state.q.toLowerCase().split(/\s+/).filter(Boolean);
  const filtersActive = () => !!(state.q.trim() || state.char || state.el.size || state.wp.size);

  function matches(u, { skipEl = false, skipWp = false } = {}) {
    if (state.char && u._char !== state.char) return false;
    if (!skipEl && state.el.size && !state.el.has(u.element)) return false;
    if (!skipWp && state.wp.size && !state.wp.has(u.weapon)) return false;
    return tokens().every((t) => u._hay.includes(t));
  }

  // ---------- helpers ----------
  const $ = (sel) => document.querySelector(sel);
  function el(tag, attrs = {}, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "style") n.style.cssText = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) if (c != null) n.append(c);
    return n;
  }
  function highlight(text) {
    const ts = tokens();
    if (!ts.length) return document.createTextNode(text);
    const re = new RegExp(`(${ts.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
    const frag = document.createDocumentFragment();
    text.split(re).forEach((part, i) => frag.append(i % 2 ? el("mark", {}, part) : part));
    return frag;
  }

  // ---------- static UI ----------
  function buildChips() {
    const ec = $("#element-chips");
    for (const e of ELEMENTS) {
      ec.append(el("button", {
        class: `chip el-${e}`, "data-value": e, "aria-pressed": "false", style: `--c: var(--el)`,
        title: `Show only ${e} units (click again to clear)`,
        onclick: () => toggle(state.el, e),
      }, el("span", { class: "swatch" }), e, el("span", { class: "n" })));
    }
    const wc = $("#weapon-chips");
    for (const w of WEAPONS) {
      wc.append(el("button", {
        class: "chip", "data-value": w, "aria-pressed": "false",
        style: `--c: ${w === "Unlisted" ? "#9aa1b4" : "#f2c14e"}`,
        title: w === "Unlisted" ? "Characters missing from the sheet's attack-type legend" : `Show only ${w} units`,
        onclick: () => toggle(state.wp, w),
      }, WEAPON_ICON[w] ? el("img", { src: WEAPON_ICON[w], alt: "" }) : el("span", { class: "swatch", style: "background:#3a4052" }),
      w, el("span", { class: "n" })));
    }
  }

  function buildFooter() {
    for (const a of ["#source-link", "#source-link-2"]) $(a).href = meta.source;
    $("#updated").textContent = meta.updated;
    const lg = $("#legend");
    for (const e of ELEMENTS) lg.append(el("span", { class: `el-${e}` }, el("span", { class: "swatch" }), e));
    for (const w of ["Slash", "Pierce", "Strike"]) lg.append(el("span", {}, el("img", { src: WEAPON_ICON[w], alt: "" }), w));
    meta.criteria.forEach((c) => $("#criteria").append(el("li", {}, c)));
    meta.notes.forEach((c) => $("#notes").append(el("li", {}, c)));
  }

  function toggle(set, v) {
    set.has(v) ? set.delete(v) : set.add(v);
    render();
  }

  // ---------- render ----------
  function unitCard(u) {
    const title = [`${u.name} ${u.style}`, u.element, u.weapon, u.sub ? `${u.role} · ${u.sub}` : u.role].join(" · ");
    const selected = state.char === u._char;
    return el("button", {
      class: `unit el-${u.element}`, type: "button", "aria-pressed": String(selected),
      title: `${title}\n${selected ? "Click to clear the character filter" : `Click to show only ${u._char}`}`,
      onclick: () => { state.char = selected ? "" : u._char; render(); },
    },
      el("div", { class: "portrait" },
        u.img
          ? el("img", { class: "face", src: u.img, alt: "", loading: "lazy", width: 52, height: 52 })
          : el("div", { class: "noimg" }, u.name[0]),
        WEAPON_ICON[u.weapon] ? el("img", { class: "wp", src: WEAPON_ICON[u.weapon], alt: u.weapon }) : null,
      ),
      el("div", { class: "name" }, highlight(u.name)),
      el("div", { class: "style" }, highlight(u.style)),
    );
  }

  function render() {
    writeURL();
    const active = filtersActive();
    const boardUnits = units.filter((u) => u.board === state.board);
    const shown = boardUnits.filter((u) => matches(u));

    // Toggle + chips + counts
    document.querySelectorAll(".board-toggle button").forEach((b) => {
      b.setAttribute("aria-selected", String(b.dataset.board === state.board));
      b.querySelector(".bt-count").textContent = units.filter((u) => u.board === b.dataset.board && matches(u)).length;
    });
    document.querySelectorAll("#element-chips .chip").forEach((c) => {
      const v = c.dataset.value;
      const n = boardUnits.filter((u) => u.element === v && matches(u, { skipEl: true })).length;
      c.setAttribute("aria-pressed", String(state.el.has(v)));
      c.querySelector(".n").textContent = n;
      c.classList.toggle("zero", n === 0 && !state.el.has(v));
    });
    document.querySelectorAll("#weapon-chips .chip").forEach((c) => {
      const v = c.dataset.value;
      const n = boardUnits.filter((u) => u.weapon === v && matches(u, { skipWp: true })).length;
      c.setAttribute("aria-pressed", String(state.wp.has(v)));
      c.querySelector(".n").textContent = n;
      c.classList.toggle("zero", n === 0 && !state.wp.has(v));
    });
    $("#result-count").textContent = active ? `${shown.length} of ${boardUnits.length} units` : `${boardUnits.length} units`;
    $("#reset").hidden = !active;
    const pill = $("#char-pill");
    pill.hidden = !state.char;
    pill.querySelector(".v").textContent = state.char;
    $("#board-title").textContent = meta.boards[state.board];

    // Bucket units by tier × column
    const buckets = new Map();
    for (const u of shown) {
      const k = `${u.tier}|${colKey(u)}`;
      (buckets.get(k) || buckets.set(k, []).get(k)).push(u);
    }
    const baseUnits = active ? shown : boardUnits;
    const cols = columns.filter((c) => baseUnits.some((u) => colKey(u) === c.key));
    const tiers = meta.tiers.filter((t) => !active || shown.some((u) => u.tier === t.tier));

    document.querySelectorAll(".layout-toggle button").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.layout === state.layout)));

    const board = $("#board");
    const list = $("#list");
    board.replaceChildren();
    list.replaceChildren();
    $("#empty").hidden = shown.length > 0;
    board.parentElement.hidden = shown.length === 0 || state.layout !== "table";
    list.hidden = shown.length === 0 || state.layout !== "list";
    if (!shown.length) return;

    if (state.layout === "list") {
      renderList(list, buckets, cols, tiers);
      return;
    }

    // Column widths: fit up to MAX_PER_ROW cards side by side.
    const widths = cols.map((c) => {
      let max = 1;
      for (const t of tiers) max = Math.max(max, (buckets.get(`${t.tier}|${c.key}`) || []).length);
      const n = Math.min(max, MAX_PER_ROW);
      return `calc(${n} * var(--card) + ${n - 1} * var(--gap) + 17px)`;
    });
    board.style.gridTemplateColumns = `90px ${widths.join(" ")}`;

    // Header rows
    board.append(el("div", { class: "corner" }, "Tier"));
    for (const role of roleOrder) {
      const rc = cols.filter((c) => c.role === role);
      if (!rc.length) continue;
      const hasSub = rc.some((c) => c.sub);
      board.append(el("div", {
        class: `h-role${hasSub ? "" : " tall"}`, style: `grid-column: span ${rc.length}`,
      }, role));
    }
    // Sub-role headers go on row 2, under their role (column 1 is the tier column).
    cols.forEach((c, i) => {
      if (c.sub) board.append(el("div", { class: "h-sub", style: `grid-row: 2; grid-column: ${i + 2}` }, c.sub));
    });

    // Tier rows
    tiers.forEach((t, ti) => {
      const alt = ti % 2 ? " alt" : "";
      board.append(el("div", { class: `tier${alt}`, style: `--tc: ${TIER_COLORS[t.tier] || "#888"}` },
        el("span", { class: "num" }, String(t.tier)),
        t.desc ? el("span", { class: "desc" }, t.desc) : null,
      ));
      for (const c of cols) {
        const list = buckets.get(`${t.tier}|${c.key}`) || [];
        board.append(el("div", { class: `cell${alt}` }, (buckets.get(`${t.tier}|${c.key}`) || []).map(unitCard)));
      }
    });
  }

  // Mobile-friendly layout: one section per tier, units grouped by role inside it.
  function renderList(list, buckets, cols, tiers) {
    for (const t of tiers) {
      const groups = cols
        .map((c) => [c, buckets.get(`${t.tier}|${c.key}`) || []])
        .filter(([, us]) => us.length);
      if (!groups.length) continue; // skip empty tiers here; they only waste space in a list
      list.append(el("section", { class: "tier-sec", style: `--tc: ${TIER_COLORS[t.tier] || "#888"}` },
        el("header", { class: "tier-head" },
          el("span", { class: "num" }, String(t.tier)),
          t.desc ? el("span", { class: "desc" }, t.desc) : null,
          el("span", { class: "count" }, `${groups.reduce((n, [, us]) => n + us.length, 0)}`),
        ),
        groups.map(([c, us]) => el("div", { class: "role-group" },
          el("div", { class: "role-label" }, c.role, c.sub ? el("span", { class: "sub" }, ` · ${c.sub}`) : null),
          el("div", { class: "cards" }, us.map(unitCard)),
        )),
      ));
    }
  }

  // ---------- events ----------
  function init() {
    readURL();
    buildChips();
    buildFooter();

    const search = $("#search");
    search.value = state.q;
    search.addEventListener("input", () => { state.q = search.value; render(); });

    document.querySelectorAll(".board-toggle button").forEach((b) =>
      b.addEventListener("click", () => { state.board = b.dataset.board; render(); }));

    $("#reset").addEventListener("click", () => {
      state.q = ""; search.value = ""; state.char = ""; state.el.clear(); state.wp.clear(); render();
    });
    $("#char-pill").addEventListener("click", () => { state.char = ""; render(); });

    document.querySelectorAll(".layout-toggle button").forEach((b) =>
      b.addEventListener("click", () => {
        state.layout = b.dataset.layout;
        // Picking the layout auto-detection would choose clears the override.
        try {
          if (state.layout === autoLayout()) localStorage.removeItem(LAYOUT_KEY);
          else localStorage.setItem(LAYOUT_KEY, state.layout);
        } catch { /* storage unavailable: choice lasts for this visit */ }
        render();
      }));
    narrow.addEventListener("change", () => {
      if (!savedLayout()) { state.layout = autoLayout(); render(); }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement !== search) { e.preventDefault(); search.focus(); search.select(); }
      else if (e.key === "Escape" && document.activeElement === search) { search.value = ""; state.q = ""; render(); search.blur(); }
    });

    render();
  }

  init();
})();
