// app.js — Token Radar dashboard. Vanilla JS, no network, no imports.
// Reads window.TOKEN_RADAR (written by main.ts into z-data.js beside this
// page) and renders the board, the filters, the per-protocol detail view
// and the already-launched reference list. State lives in the URL hash so
// a board, a detail view or a filtered view can be linked to directly.
(function () {
  "use strict";

  var DATA = window.TOKEN_RADAR || { rows: [], launched: [] };
  var state = {
    sort: "rank",
    dir: 1,
    q: "",
    cat: "",
    chain: "",
    minTvl: 0,
    view: "board",
    detail: null,
  };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtUsd(n) {
    if (n === null || n === undefined) return "—";
    if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return "$" + (n / 1e3).toFixed(0) + "K";
    return "$" + Math.round(n);
  }

  function fmtPct(x) {
    if (x === null || x === undefined) return "—";
    return (x >= 0 ? "+" : "") + x.toFixed(1) + "%";
  }

  function pctClass(x) {
    if (x === null || x === undefined) return "";
    return x >= 0 ? "pos" : "neg";
  }

  var BOARD_COLS = [
    ["rank", "Rank"], ["name", "Protocol"], ["category", "Category"],
    ["chains", "Chains"], ["tvl", "TVL"], ["chg", "7d"],
    ["value", "Implied value"], ["cost", "Farm"],
  ];
  var LAUNCHED_COLS = [["name", "Protocol"], ["tvl", "TVL"], ["mcap", "Market cap"]];

  function readHash() {
    // The hash is the whole state: reset first so a hash that omits a key
    // (e.g. back from #detail=… to #cat=…) does not keep the old value.
    state.sort = "rank";
    state.dir = 1;
    state.q = "";
    state.cat = "";
    state.chain = "";
    state.minTvl = 0;
    state.view = "board";
    state.detail = null;
    var h = (location.hash || "").replace(/^#/, "");
    if (!h) return;
    h.split("&").forEach(function (pair) {
      var kv = pair.split("=");
      var k = decodeURIComponent(kv[0] || "");
      var v = decodeURIComponent(kv[1] || "");
      if (k === "detail") state.detail = v || null;
      else if (k === "cat") state.cat = v;
      else if (k === "chain") state.chain = v;
      else if (k === "minTvl") state.minTvl = parseInt(v, 10) || 0;
      else if (k === "view") state.view = v === "launched" ? "launched" : "board";
      else if (k === "q") state.q = v;
      else if (k === "sort") state.sort = v;
    });
  }

  function writeHash() {
    var parts = [];
    if (state.detail) parts.push("detail=" + encodeURIComponent(state.detail));
    if (state.cat) parts.push("cat=" + encodeURIComponent(state.cat));
    if (state.chain) parts.push("chain=" + encodeURIComponent(state.chain));
    if (state.minTvl) parts.push("minTvl=" + state.minTvl);
    if (state.view !== "board") parts.push("view=launched");
    if (state.q) parts.push("q=" + encodeURIComponent(state.q));
    var h = parts.join("&");
    if (window.history && history.replaceState) {
      history.replaceState(null, "", h ? "#" + h : "#");
    } else {
      location.hash = h;
    }
  }

  function sortVal(r, key) {
    switch (key) {
      case "rank": return r.rank === undefined ? 0 : r.rank;
      case "name": return (r.name || "").toLowerCase();
      case "category": return (r.category || "").toLowerCase();
      case "chains": return r.chains ? r.chains.length : 0;
      case "tvl": return r.tvl !== undefined ? r.tvl : r.tvl_usd;
      case "chg": return r.chg === null || r.chg === undefined ? -Infinity : r.chg;
      case "value": return r.value;
      case "cost": return r.cost;
      case "weeks": return r.weeks;
      case "mcap": return r.mcap_usd === null || r.mcap_usd === undefined ? -Infinity : r.mcap_usd;
      default: return r.rank === undefined ? 0 : r.rank;
    }
  }

  function sortRows(rows, key, dir) {
    return rows.slice().sort(function (a, b) {
      var va = sortVal(a, key);
      var vb = sortVal(b, key);
      var c = va < vb ? -1 : va > vb ? 1 : 0;
      if (c === 0) {
        var ra = a.rank === undefined ? 0 : a.rank;
        var rb = b.rank === undefined ? 0 : b.rank;
        c = ra - rb || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
      }
      return c * dir;
    });
  }

  function filteredBoard() {
    var rows = DATA.rows.slice();
    if (state.q) {
      var q = state.q.toLowerCase();
      rows = rows.filter(function (r) {
        return r.name.toLowerCase().indexOf(q) >= 0 || r.slug.toLowerCase().indexOf(q) >= 0;
      });
    }
    if (state.cat) rows = rows.filter(function (r) { return r.category === state.cat; });
    if (state.chain) rows = rows.filter(function (r) { return r.chains.indexOf(state.chain) >= 0; });
    if (state.minTvl) rows = rows.filter(function (r) { return r.tvl >= state.minTvl; });
    return sortRows(rows, state.sort, state.dir);
  }

  function filteredLaunched() {
    var rows = DATA.launched.slice();
    if (state.q) {
      var q = state.q.toLowerCase();
      rows = rows.filter(function (r) {
        return r.name.toLowerCase().indexOf(q) >= 0 || r.slug.toLowerCase().indexOf(q) >= 0;
      });
    }
    if (state.minTvl) rows = rows.filter(function (r) { return r.tvl_usd >= state.minTvl; });
    return sortRows(rows, state.sort, state.dir);
  }

  function render() {
    $("q").value = state.q;
    $("cat").value = state.cat;
    $("chain").value = state.chain;
    $("minTvl").value = String(state.minTvl);
    $("view").value = state.view;
    $("cat").disabled = state.view !== "board";
    $("chain").disabled = state.view !== "board";
    $("meta").textContent =
      "Snapshot as of " + DATA.as_of + " · " + DATA.row_count +
      " pre-token protocols ranked · " + DATA.watchlist_count +
      " on the watchlist · floor $50,000,000";
    $("asof").textContent = DATA.as_of;
    $("footCount").textContent =
      DATA.row_count + " board rows · " + DATA.launched.length + " launched for reference";
    if (state.view === "board") renderBoard();
    else renderLaunched();
    renderDetail();
  }

  function renderBoard() {
    var rows = filteredBoard();
    $("thead").innerHTML = "<tr>" + BOARD_COLS.map(function (c) {
      var arrow = state.sort === c[0] ? (state.dir === 1 ? " ▲" : " ▼") : "";
      return "<th data-sort=\"" + c[0] + "\">" + esc(c[1]) + arrow + "</th>";
    }).join("") + "</tr>";
    $("rows").innerHTML = rows.map(function (r) {
      var cls = state.detail === r.slug ? " class=\"active\"" : "";
      var chains = r.chains.length + " · " + esc(r.chains.slice(0, 2).join(", ")) +
        (r.chains.length > 2 ? " +" + (r.chains.length - 2) : "");
      return "<tr data-slug=\"" + esc(r.slug) + "\"" + cls + ">" +
        "<td class=\"num\">" + r.rank + "</td>" +
        "<td><span class=\"name\">" + esc(r.name) + "</span>" +
        (r.wl ? "<span class=\"badge\">Watchlist</span>" : "") +
        "<br><span class=\"slug\">" + esc(r.slug) + "</span></td>" +
        "<td>" + esc(r.category || "—") + "</td>" +
        "<td>" + chains + "</td>" +
        "<td class=\"num\">" + fmtUsd(r.tvl) + "</td>" +
        "<td class=\"num " + pctClass(r.chg) + "\">" + fmtPct(r.chg) + "</td>" +
        "<td class=\"num\"><strong>" + fmtUsd(r.value) + "</strong></td>" +
        "<td class=\"num\">$" + r.cost + " · " + r.weeks + " wks</td></tr>";
    }).join("");
    $("count").textContent = "Showing " + rows.length + " of " + DATA.rows.length + " rows";
  }

  function renderLaunched() {
    var rows = filteredLaunched();
    $("thead").innerHTML = "<tr>" + LAUNCHED_COLS.map(function (c) {
      var arrow = state.sort === c[0] ? (state.dir === 1 ? " ▲" : " ▼") : "";
      return "<th data-sort=\"" + c[0] + "\">" + esc(c[1]) + arrow + "</th>";
    }).join("") + "</tr>";
    $("rows").innerHTML = rows.map(function (r) {
      return "<tr>" +
        "<td><span class=\"name\">" + esc(r.name) + "</span><br><span class=\"slug\">" + esc(r.slug) + "</span></td>" +
        "<td class=\"num\">" + fmtUsd(r.tvl_usd) + "</td>" +
        "<td class=\"num\">" + fmtUsd(r.mcap_usd) + "</td></tr>";
    }).join("");
    $("count").textContent =
      rows.length + " protocols whose token already trades — reference only, not ranked";
  }

  function fact(label, value) {
    return "<div class=\"fact\"><span class=\"fl\">" + esc(label) +
      "</span><span class=\"fv\">" + value + "</span></div>";
  }

  function detailHtml(r) {
    var bd = r.bd;
    var bars = [
      ["TVL multiple", bd.multiple, 8],
      ["7-day growth", bd.growth, 2],
      ["Age (time with no token)", bd.age, 1.5],
      ["Category", bd.category, 1.25],
      ["Chains", bd.chains, 1.2],
      ["Watchlist", bd.watchlist, 1.15],
    ];
    var barsHtml = bars.map(function (b) {
      var pct = Math.max(4, Math.min(100, (b[1] / b[2]) * 100));
      return "<div class=\"bar\"><span>" + esc(b[0]) + "</span>" +
        "<span class=\"btrack\"><span class=\"bfill\" style=\"width:" + pct.toFixed(0) + "%\"></span></span>" +
        "<span class=\"bv\">" + b[1].toFixed(3) + "×</span></div>";
    }).join("");
    var why = "Rank #" + r.rank + " is driven by " + fmtUsd(r.tvl) + " of TVL at a " +
      bd.multiple + "× multiple" +
      (r.chg !== null && r.chg !== undefined ? " and " + fmtPct(r.chg) + " over the last 7 days" : "") +
      (r.wl ? "; it is on the snapshot watchlist" : "") + ".";
    var steps = r.steps.map(function (s, i) {
      return "<li><span class=\"stepn\">" + (i + 1) + "</span><span>" + esc(s) + "</span></li>";
    }).join("");
    return "<div class=\"dhead\"><h2>" + esc(r.name) + " <span class=\"slug\">" + esc(r.slug) + "</span></h2>" +
      "<span class=\"rankbadge\">Rank #" + r.rank + "</span>" +
      (r.wl ? "<span class=\"wlbadge\">On the watchlist</span>" : "") +
      "<button id=\"dclose\" type=\"button\">Close ×</button></div>" +
      "<div class=\"facts\">" +
      fact("TVL", fmtUsd(r.tvl)) + fact("7-day change", fmtPct(r.chg)) +
      fact("Listed", r.listed || "—") + fact("Category", esc(r.category || "—")) +
      fact("Chains", esc(r.chains.join(", ") || "—")) + fact("Token status", "Records no token") +
      fact("Implied value", fmtUsd(r.value)) +
      "</div>" +
      "<h3>Why this value</h3><p class=\"why\">" + esc(why) + "</p>" +
      "<div class=\"bars\">" + barsHtml + "</div>" +
      "<h3>How to farm it</h3>" +
      "<p class=\"farmmeta\">Estimated cost about $" + r.cost + " · allow " + r.weeks +
      " weeks · amounts are a starting point, not a guarantee.</p>" +
      "<ol class=\"steps\">" + steps + "</ol>";
  }

  function renderDetail() {
    var box = $("detail");
    if (!state.detail) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    var r = null;
    for (var i = 0; i < DATA.rows.length; i++) {
      if (DATA.rows[i].slug === state.detail) { r = DATA.rows[i]; break; }
    }
    if (!r) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    box.hidden = false;
    box.innerHTML = detailHtml(r);
    var close = $("dclose");
    if (close) {
      close.addEventListener("click", function () {
        state.detail = null;
        writeHash();
        render();
      });
    }
  }

  function init() {
    var cats = [];
    var chains = [];
    DATA.rows.forEach(function (r) {
      if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
      r.chains.forEach(function (c) {
        if (chains.indexOf(c) < 0) chains.push(c);
      });
    });
    cats.sort().forEach(function (c) {
      var o = document.createElement("option");
      o.value = c;
      o.textContent = c;
      $("cat").appendChild(o);
    });
    chains.sort().forEach(function (c) {
      var o = document.createElement("option");
      o.value = c;
      o.textContent = c;
      $("chain").appendChild(o);
    });
    readHash();
    if (state.view === "launched" && ["name", "tvl", "mcap"].indexOf(state.sort) < 0) {
      state.sort = "tvl";
      state.dir = -1;
    }
    render();
    if (state.detail) {
      // Scroll after the browser has applied its initial scroll position:
      // scrolling at DOMContentLoaded is overwritten by it in some browsers
      // (measured scrollY 0 after load in headless Chromium).
      var scrollToDetail = function () {
        var box = $("detail");
        if (box && !box.hidden) box.scrollIntoView();
      };
      if (document.readyState === "complete") scrollToDetail();
      else window.addEventListener("load", scrollToDetail);
      setTimeout(scrollToDetail, 100);
    }
    $("q").addEventListener("input", function (e) {
      state.q = e.target.value;
      writeHash();
      render();
    });
    $("cat").addEventListener("change", function (e) {
      state.cat = e.target.value;
      writeHash();
      render();
    });
    $("chain").addEventListener("change", function (e) {
      state.chain = e.target.value;
      writeHash();
      render();
    });
    $("minTvl").addEventListener("change", function (e) {
      state.minTvl = parseInt(e.target.value, 10) || 0;
      writeHash();
      render();
    });
    $("view").addEventListener("change", function (e) {
      state.view = e.target.value === "launched" ? "launched" : "board";
      state.detail = null;
      if (state.view === "launched") {
        state.sort = "tvl";
        state.dir = -1;
      } else {
        state.sort = "rank";
        state.dir = 1;
      }
      writeHash();
      render();
    });
    $("thead").addEventListener("click", function (e) {
      var th = e.target.closest ? e.target.closest("th[data-sort]") : null;
      if (!th) return;
      var key = th.getAttribute("data-sort");
      if (state.sort === key) state.dir = -state.dir;
      else {
        state.sort = key;
        state.dir = key === "name" || key === "category" ? 1 : -1;
      }
      render();
    });
    $("rows").addEventListener("click", function (e) {
      if (state.view !== "board") return;
      var tr = e.target.closest ? e.target.closest("tr[data-slug]") : null;
      if (!tr) return;
      state.detail = tr.getAttribute("data-slug");
      writeHash();
      render();
      var box = $("detail");
      if (box && !box.hidden) box.scrollIntoView();
    });
    window.addEventListener("hashchange", function () {
      readHash();
      render();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
