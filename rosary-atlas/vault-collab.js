/* vault-collab.js — Zusammenarbeit der Rollen aus TEAM_SNAPSHOT.
   Static snapshot only. Names, roles, relationships and status.
   No message contents, accounts, keys or health records.
   The owner is the named root; other people are not named. */
(function () {
  "use strict";
  window.VAULT_COLLAB_VERSION = "2026-12-09";

  var NS = "http://www.w3.org/2000/svg";
  var XLINK = "http://www.w3.org/1999/xlink";
  var ROOT_LABEL = "Archbishop Dr. (h.c.mult.) Uwe A. E. Rosenkranz, MA, DD";
  var EBENE_ORDER = [
    "Inhaber",
    "Grok-Bot-Ebene",
    "Hermes-Ebene (lokal, ROSARY-ATLAS)",
    "Gemini-Bereich (geplant)"
  ];
  var COLS = 4;
  var VIEW_W = 1080;
  // Feste Pixelgeschwindigkeit (nicht mehr Bruchteil der Linienlaenge pro ms):
  // 65 px/s fuer Uebergaben und Overlay, 45 px/s (Faktor 0,7) fuer "watch".
  var SPEED_PX = 65;
  var SPEED_WATCH_FACTOR = 0.7;
  var paused = false;
  var hoverBound = false;
  var reduced = false;
  try {
    reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch (e) { reduced = false; }

  var raf = 0;
  var particles = [];
  var pathsByKey = {};
  var running = false;
  var lastTs = 0;
  var snapshot = null;
  var ebeneFilter = "";

  var AVATAR_BY_ID = {
    "GB-RDIR": "./avatars/figur-rdir.webp",
    "GB-REGIE": "./avatars/avatar-regie-figur.webp",
    "GB-MATHE": "./avatars/figur-mathe.webp",
    "GB-FIDELIO": "./avatars/avatar-fidelio-figur.webp",
    "GB-ARCHY": "./avatars/avatar-archy-figur.webp",
    "GB-DATEN": "./avatars/avatar-daten-figur.webp",
    "GB-BUECHER": "./avatars/figur-buecher.webp",
    "GB-MARVIN": "./avatars/Marvin-ROSARYX.jpg",
    "GB-DOC": "./avatars/figur-doc.webp",
    "MT-ERN": "./avatars/figur-ernaehrung.webp",
    "MT-BEW": "./avatars/figur-bewegung.webp",
    "MT-SCHLAF": "./avatars/figur-schlaf.webp",
    "MT-EVI": "./avatars/figur-mediteam.webp",
    "MT-AF": "./avatars/figur-alphafold.webp",
    "AF-KULT": "./avatars/figur-alphafold.webp",
    "SC-06": "./avatars/avatar-sc06.svg",
    "WW-COCKPIT": "./avatars/figur-cockpit.webp",
    "VERCEL": "./avatars/avatar-tech.svg",
    "UWE": "./avatars/wappen-uwe.webp",
    "GEM-SWARM": "./avatars/figur-gemini-schwarm.webp",
    "GSM": "./avatars/avatar-hermes.svg",
    "GB-COS": "./avatars/figur-cos.webp",
    "RS2": "./avatars/avatar-scout.svg",
    "HERMES-COS": "./avatars/avatar-hermes-2.svg",
    "ESG": "./avatars/avatar-uebersicht.svg",
    "MAPS": "./avatars/avatar-karten.svg",
    "WIKI": "./avatars/avatar-wiki.svg",
    "LOOPS": "./avatars/avatar-koordination.svg",
    "PC-1": "./avatars/avatar-tech.svg",
    "PC-2": "./avatars/avatar-tech.svg",
    "PC-3": "./avatars/avatar-tech.svg",
    "PC-4": "./avatars/avatar-tech.svg"
  };

  function el(name, attrs, parent) {
    var node = document.createElementNS(NS, name);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] == null) return;
        if (k === "href") {
          node.setAttribute("href", attrs[k]);
          node.setAttributeNS(XLINK, "href", attrs[k]);
        } else {
          node.setAttribute(k, String(attrs[k]));
        }
      });
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function textNode(value, parent) {
    var t = document.createTextNode(value == null ? "" : String(value));
    if (parent) parent.appendChild(t);
    return t;
  }

  function loadSnapshot(cb) {
    if (window.TEAM_SNAPSHOT && window.TEAM_SNAPSHOT.agents) {
      cb(window.TEAM_SNAPSHOT);
      return;
    }
    fetch("./team-snapshot.json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw r.status; return r.json(); })
      .then(cb)
      .catch(function (err) { console.warn("vault-collab: snapshot missing", err); });
  }

  function byId(list) {
    var m = Object.create(null);
    (list || []).forEach(function (a) { m[a.id] = a; });
    return m;
  }

  function isRoot(agent) {
    return !!agent && (agent.id === "UWE" || agent.label === ROOT_LABEL);
  }

  function ebeneOf(agent) {
    return (agent && agent.ebene) || "Weitere";
  }

  function ebeneShort(name) {
    if (name === "Inhaber") return "Inhaber";
    if (name.indexOf("Grok") === 0) return "Grok-Bot";
    if (name.indexOf("Hermes") === 0) return "Hermes";
    if (name.indexOf("Gemini") === 0) return "Gemini";
    return name;
  }

  function ebeneRank(name) {
    var i = EBENE_ORDER.indexOf(name);
    return i < 0 ? 50 : i;
  }

  function statusMeta(status) {
    if (status === "wach") return { cls: "wach", text: "wach", stroke: "#3DDC84", dash: null, opacity: 1, pulse: true, dim: false };
    if (status === "offen") return { cls: "offen", text: "offen", stroke: "#F0C14B", dash: null, opacity: 1, pulse: false, dim: false };
    if (status === "geplant") return { cls: "geplant", text: "geplant", stroke: "#9A8F78", dash: "4 5", opacity: 0.78, pulse: false, dim: true };
    return { cls: "schlaf", text: status === "schläft" || !status ? "schläft" : status, stroke: "#8A8678", dash: "5 5", opacity: 0.9, pulse: false, dim: false };
  }

  function edgeStyle(kind) {
    if (kind === "watch") return { color: "#F0C14B", width: 3, opacity: 0.95, dash: null, marker: "url(#collab-arrow-watch)", particle: true, bow: 0.2 };
    if (kind === "handoff") return { color: "#79C7FF", width: 2.6, opacity: 0.92, dash: null, marker: "url(#collab-arrow)", particle: true, bow: 0.18 };
    if (kind === "loop") return { color: "#D7B4FF", width: 2.8, opacity: 0.95, dash: "8 4 2 4", marker: "url(#collab-arrow-loop)", particle: false, bow: 0.46 };
    if (kind === "geplant") return { color: "#9A8F78", width: 2, opacity: 0.45, dash: "5 7", marker: "url(#collab-arrow-dim)", particle: false, bow: 0.16 };
    if (kind === "ersetzt") return { color: "#A38A5C", width: 1.8, opacity: 0.75, dash: "2 5", marker: "url(#collab-arrow-dim)", particle: false, bow: 0.22 };
    if (kind === "trigger") return { color: "#E07A3D", width: 1.7, opacity: 0.8, dash: "3 4", marker: "url(#collab-arrow-trigger)", particle: false, bow: 0.1 };
    return { color: "#8A6A22", width: 1.8, opacity: 0.7, dash: null, marker: "url(#collab-arrow-link)", particle: false, bow: 0.12 };
  }

  /* Text on the dark panel and stage. Line strokes keep their own colours. */
  var LABEL_FILL = {
    "#8A6A22": "#C79B3A",
    "#9A8F78": "#ABA18C",
    "#A38A5C": "#BA9E6A",
    "#E07A3D": "#ED884C",
    "#8A8678": "#A6A294"
  };

  function labelFill(color) {
    return LABEL_FILL[color] || color;
  }

  function kindLabel(kind) {
    if (kind === "handoff") return "Übergabe";
    if (kind === "watch") return "Wachhund";
    if (kind === "loop") return "Loop";
    if (kind === "ersetzt") return "ersetzt";
    if (kind === "geplant") return "geplant";
    if (kind === "trigger") return "Trigger";
    if (kind === "link") return "Verbindung";
    return kind || "Kante";
  }

  function publicAvatar(src) {
    if (!src) return null;
    if (src.indexOf("avatar-cockpit.svg") >= 0) return "./avatars/figur-cockpit.webp";
    if (src.indexOf("/workspace/") === 0) return null;
    return src;
  }

  var ROSARY2_GIF = "./avatars/rosary2-wedelt-256.gif";
  var ROSARY2_STILL = "./avatars/rosary2-still-256.png";
  var ROSARY2_ALT = "Avatar von Rosary2, dem Mathe-Watchdog, mit wedelndem Schwanz";
  /* Animated avatars: GIF in motion, PNG still for prefers-reduced-motion and small uses. */
  var ANIM_BY_ID = {
    "SC-06": { gif: ROSARY2_GIF, still: ROSARY2_STILL, alt: ROSARY2_ALT },
    "SW-DIR": { gif: "./avatars/gem-dirigent.gif", still: "./avatars/gem-dirigent.png", alt: "Avatar des Dirigenten im Gemini-Schwarm: Figur im Frack mit Taktstock" },
    "SW-SHOT": { gif: "./avatars/gem-shot-zerleger.gif", still: "./avatars/gem-shot-zerleger.png", alt: "Avatar des Shot-Zerlegers: Figur mit Filmstreifen und goldener Schere" },
    "SW-ACTION": { gif: "./avatars/gem-action-autor.gif", still: "./avatars/gem-action-autor.png", alt: "Avatar des Action-Autors: Figur mit Federkiel und Bordeaux-Limousine" },
    "SW-QC": { gif: "./avatars/gem-qc-gutachter.gif", still: "./avatars/gem-qc-gutachter.png", alt: "Avatar des QC-Gutachters: Figur mit Lupe und Prüfsiegel" }
  };

  function avatarOf(agent) {
    if (ANIM_BY_ID[agent.id]) return ANIM_BY_ID[agent.id].still;
    var given = publicAvatar(agent.avatar);
    if (given) return given;
    if (AVATAR_BY_ID[agent.id]) return AVATAR_BY_ID[agent.id];
    var kind = String(agent.kind || "");
    var eb = ebeneOf(agent);
    if (isRoot(agent) || kind.indexOf("Mensch") >= 0) return "./avatars/avatar-person.svg";
    var hermes = eb.indexOf("Hermes") >= 0;
    if (kind.indexOf("Scout") >= 0 || kind.indexOf("scout") >= 0) return hermes ? "./avatars/figur-hermes-scout.webp" : "./avatars/avatar-scout.svg";
    if (kind.indexOf("Dirigent") >= 0) return "./avatars/figur-hermes-dirigent.webp";
    if (kind.indexOf("Excellenz") >= 0) return "./avatars/figur-hermes-excellenz.webp";
    if (agent.cluster === "mediteam" || kind.indexOf("subagent") >= 0) return "./avatars/avatar-mediteam.svg";
    if (kind.indexOf("Loop") >= 0 || kind.indexOf("Trigger") >= 0) return "./avatars/avatar-koordination.svg";
    if (eb.indexOf("Gemini") >= 0) return "./avatars/avatar-pilot.svg";
    if (eb.indexOf("Hermes") >= 0) return "./avatars/avatar-hermes.svg";
    if (kind.indexOf("PC") >= 0 || kind.indexOf("Laufzeit") >= 0) return "./avatars/avatar-tech.svg";
    return "./avatars/avatar-agent.svg";
  }

  function avatarSize(agent) {
    if (isRoot(agent)) return 72;
    if (agent.cluster === "leitung" || agent.ebene === "Inhaber") return 58;
    if (agent.status === "geplant") return 46;
    return 50;
  }

  function animPicture(entry, px) {
    var xhtml = "http://www.w3.org/1999/xhtml";
    var pic = document.createElementNS(xhtml, "picture");
    var source = document.createElementNS(xhtml, "source");
    source.setAttribute("srcset", entry.still);
    source.setAttribute("media", "(prefers-reduced-motion: reduce)");
    var img = document.createElementNS(xhtml, "img");
    img.setAttribute("src", reduced ? entry.still : entry.gif);
    img.setAttribute("alt", entry.alt);
    img.setAttribute("width", String(px));
    img.setAttribute("height", String(px));
    img.style.width = "100%";
    img.style.height = "100%";
    img.style.objectFit = "cover";
    img.style.borderRadius = "50%";
    img.style.display = "block";
    pic.appendChild(source);
    pic.appendChild(img);
    return pic;
  }

  function appendAnim(parent, size, entry) {
    var fo = el("foreignObject", {
      x: -size / 2,
      y: -size / 2,
      width: size,
      height: size
    }, parent);
    fo.appendChild(animPicture(entry, size));
  }

  function pathD(x1, y1, x2, y2, bowK) {
    var dx = x2 - x1, dy = y2 - y1;
    var mx = (x1 + x2) / 2;
    var my = (y1 + y2) / 2;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var k = bowK == null ? 0.18 : bowK;
    var bow = Math.min(k > 0.3 ? 130 : 52, len * k);
    var cx = mx - (dy / len) * bow;
    var cy = my + (dx / len) * bow;
    return "M " + x1 + " " + y1 + " Q " + cx + " " + cy + " " + x2 + " " + y2;
  }

  function midpoint(path) {
    try {
      var len = path.getTotalLength();
      return path.getPointAtLength(len / 2);
    } catch (e) {
      return { x: 0, y: 0 };
    }
  }

  function wrapLabel(text, maxChars) {
    var words = String(text || "").split(" ");
    var lines = [];
    var cur = "";
    words.forEach(function (w) {
      if (!w) return;
      var next = cur ? cur + " " + w : w;
      if (cur && next.length > maxChars) {
        lines.push(cur);
        cur = w;
      } else {
        cur = next;
      }
    });
    if (cur) lines.push(cur);
    if (!lines.length) lines.push("");
    return lines;
  }

  function labelLines(agent) {
    if (isRoot(agent)) return [agent.label];
    return wrapLabel(agent.label, 24);
  }

  function orderedAgents(agents) {
    var bands = [];
    agents.forEach(function (a) {
      var eb = ebeneOf(a);
      var band = null;
      for (var i = 0; i < bands.length; i++) if (bands[i].eb === eb) band = bands[i];
      if (!band) {
        band = { eb: eb, clusters: [] };
        bands.push(band);
      }
      var cl = a.cluster || "";
      var row = null;
      for (var j = 0; j < band.clusters.length; j++) if (band.clusters[j].name === cl) row = band.clusters[j];
      if (!row) {
        row = { name: cl, items: [] };
        band.clusters.push(row);
      }
      row.items.push(a);
    });
    bands.sort(function (a, b) { return ebeneRank(a.eb) - ebeneRank(b.eb); });
    var flat = [];
    bands.forEach(function (band) {
      band.clusters.forEach(function (cl) {
        cl.items.forEach(function (a) { flat.push(a); });
      });
    });
    return { bands: bands, flat: flat };
  }

  function layoutAgents(agents) {
    var grouped = orderedAgents(agents);
    var slots = {};
    var bands = [];
    var captions = [];
    var colW = (VIEW_W - 80) / COLS;
    var y = 16;
    grouped.bands.forEach(function (band) {
      var count = 0;
      band.clusters.forEach(function (cl) { count += cl.items.length; });
      y += 8;
      bands.push({ title: band.eb, y: y + 16, count: count });
      y += 34;
      band.clusters.forEach(function (cl) {
        if (cl.name && band.eb !== "Inhaber") {
          captions.push({ text: cl.name, y: y + 16 });
          y += 24;
        }
        var r = 0;
        while (r < cl.items.length) {
          var slice = cl.items.slice(r, r + COLS);
          r += slice.length;
          var maxLines = 1;
          var rad = 28;
          slice.forEach(function (a) {
            var n = labelLines(a).length;
            if (n > maxLines) maxLines = n;
            var need = avatarSize(a) / 2 + (isRoot(a) ? 16 : 8);
            if (need > rad) rad = need;
          });
          var cy = y + rad + 6;
          var rowW = slice.length * colW;
          var x0 = (VIEW_W - rowW) / 2 + colW / 2;
          slice.forEach(function (a, idx) {
            slots[a.id] = [x0 + idx * colW, cy];
          });
          y = cy + rad + 22 + maxLines * 18 + 14;
        }
      });
      y += 12;
    });
    return { slots: slots, width: VIEW_W, height: Math.max(240, y + 16), bands: bands, captions: captions };
  }

  function marker(defs, id, fill) {
    var m = el("marker", {
      id: id,
      viewBox: "0 0 10 10",
      refX: 8,
      refY: 5,
      markerWidth: 7,
      markerHeight: 7,
      orient: "auto-start-reverse"
    }, defs);
    el("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: fill }, m);
  }

  function shownAgents(data) {
    var agents = data.agents || [];
    if (!ebeneFilter) return agents;
    return agents.filter(function (a) { return ebeneOf(a) === ebeneFilter; });
  }

  function renderCluster(root, data) {
    var gn = root.querySelector(".collab-grenznutzen");
    if (gn) gn.remove();
    root.textContent = "";
    var agents = data.agents || [];
    var shown = shownAgents(data);
    var interactions = (data.interactions || []).filter(function (ix) {
      var ids = {};
      shown.forEach(function (a) { ids[a.id] = true; });
      return ids[ix.from] && ids[ix.to];
    });
    var map = byId(agents);
    /* Start collapsed (smaller). Uwe expands it with the "Größer" button. */

    var head = document.createElement("div");
    head.className = "collab-head";
    var h2 = document.createElement("h2");
    textNode(data.title || "Zusammenarbeit", h2);
    head.appendChild(h2);
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "collab-toggle";
    btn.id = "collab-expand";
    var expanded = root.classList.contains("is-expanded");
    btn.setAttribute("aria-pressed", expanded ? "true" : "false");
    textNode(root.classList.contains("collab-floating") ? (expanded ? "Kleiner" : "Größer") : "Cluster", btn);
    head.appendChild(btn);
    var klangBtn = document.createElement("button");
    klangBtn.type = "button";
    klangBtn.id = "collab-klang";
    klangBtn.className = "collab-klang";
    var klangOn = window.VaultKlang && window.VaultKlang.isEnabled();
    klangBtn.setAttribute("aria-pressed", klangOn ? "true" : "false");
    klangBtn.setAttribute("aria-label", "Klang");
    textNode(klangOn ? "Klang an" : "Klang", klangBtn);
    klangBtn.addEventListener("click", function () {
      if (!window.VaultKlang) return;
      window.VaultKlang.toggle();
      var on = window.VaultKlang.isEnabled();
      klangBtn.setAttribute("aria-pressed", on ? "true" : "false");
      klangBtn.textContent = on ? "Klang an" : "Klang";
    });
    head.appendChild(klangBtn);
    root.appendChild(head);

    var count = document.createElement("p");
    count.className = "collab-count";
    textNode(shown.length + " von " + agents.length + " Knoten", count);
    root.appendChild(count);

    var note = document.createElement("p");
    note.className = "collab-note";
    textNode(data.note || "", note);
    root.appendChild(note);

    var filters = document.createElement("div");
    filters.className = "collab-filters";
    filters.setAttribute("role", "group");
    filters.setAttribute("aria-label", "Ebene filtern");
    var ebenen = [];
    agents.forEach(function (a) {
      var eb = ebeneOf(a);
      if (ebenen.indexOf(eb) < 0) ebenen.push(eb);
    });
    ebenen.sort(function (a, b) { return ebeneRank(a) - ebeneRank(b); });
    var filterDefs = [{ id: "", label: "Alle (" + agents.length + ")" }];
    ebenen.forEach(function (eb) {
      var n = 0;
      agents.forEach(function (a) { if (ebeneOf(a) === eb) n += 1; });
      filterDefs.push({ id: eb, label: ebeneShort(eb) + " (" + n + ")" });
    });
    filterDefs.forEach(function (def) {
      var fb = document.createElement("button");
      fb.type = "button";
      fb.className = "collab-filter";
      fb.setAttribute("data-ebene", def.id);
      fb.setAttribute("aria-pressed", def.id === ebeneFilter ? "true" : "false");
      textNode(def.label, fb);
      fb.addEventListener("click", function () {
        ebeneFilter = def.id;
        renderCluster(root, snapshot || data);
        if (window.VaultKlang) window.VaultKlang.playEbene(def.id);
      });
      filters.appendChild(fb);
    });
    root.appendChild(filters);

    var hint = document.createElement("p");
    hint.className = "collab-hint";
    textNode("Ebene gruppiert die Karte und filtert Knoten samt Kanten innerhalb der Ebene.", hint);
    root.appendChild(hint);

    var lay = layoutAgents(shown);
    var stage = document.createElement("div");
    stage.className = "collab-stage";
    var svg = el("svg", {
      viewBox: "0 0 " + lay.width + " " + lay.height,
      role: "img",
      "aria-label": "Netzwerk der Rollen, " + shown.length + " Knoten",
      "data-node-count": String(shown.length)
    }, stage);
    root.appendChild(stage);

    var defs = el("defs", null, svg);
    marker(defs, "collab-arrow", "#79C7FF");
    marker(defs, "collab-arrow-watch", "#F0C14B");
    marker(defs, "collab-arrow-loop", "#D7B4FF");
    marker(defs, "collab-arrow-link", "#8A6A22");
    marker(defs, "collab-arrow-dim", "#9A8F78");
    marker(defs, "collab-arrow-trigger", "#E07A3D");
    el("clipPath", { id: "collab-particle-clip" }, defs).appendChild(
      el("circle", { cx: "11", cy: "11", r: "11" })
    );

    var edgeLayer = el("g", { "class": "collab-edges" }, svg);
    var partLayer = el("g", { "class": "collab-particles", "aria-hidden": "true" }, svg);
    var nodeLayer = el("g", { "class": "collab-nodes" }, svg);

    lay.bands.forEach(function (band) {
      var planned = band.title.indexOf("geplant") >= 0 || band.title.indexOf("Gemini") >= 0;
      var title = el("text", {
        x: "24",
        y: String(band.y),
        fill: planned ? "#C4B49A" : "#F0C14B",
        "font-size": "18",
        "font-weight": "700"
      }, nodeLayer);
      textNode(band.title + " · " + band.count, title);
      el("line", {
        x1: "24",
        y1: String(band.y + 8),
        x2: String(lay.width - 24),
        y2: String(band.y + 8),
        stroke: planned ? "#6A5A32" : "#8A6A22",
        "stroke-width": "1",
        "stroke-dasharray": planned ? "4 4" : null
      }, nodeLayer);
    });
    (lay.captions || []).forEach(function (cap) {
      var capText = el("text", {
        x: "24",
        y: String(cap.y),
        fill: "#E6D7B3",
        "font-size": "16",
        "font-weight": "700"
      }, nodeLayer);
      textNode(cap.text, capText);
    });

    pathsByKey = {};
    particles = [];

    interactions.forEach(function (ix, i) {
      var a = map[ix.from], b = map[ix.to];
      if (!a || !b) return;
      var pa = lay.slots[a.id], pb = lay.slots[b.id];
      if (!pa || !pb) return;
      var style = edgeStyle(ix.kind);
      var touchesPlanned = a.status === "geplant" || b.status === "geplant";
      if (touchesPlanned && ix.kind === "handoff") {
        style = {
          color: "#79C7FF",
          width: 1.8,
          opacity: 0.38,
          dash: "6 5",
          marker: "url(#collab-arrow)",
          particle: false,
          bow: 0.16
        };
      }
      var d = pathD(pa[0], pa[1], pb[0], pb[1], style.bow);
      var path = el("path", {
        d: d,
        fill: "none",
        stroke: style.color,
        "stroke-width": style.width,
        "stroke-opacity": style.opacity,
        "stroke-dasharray": style.dash,
        "marker-end": style.marker,
        "data-kind": ix.kind || "link"
      }, edgeLayer);
      var tip = el("title", null, path);
      var tipText = kindLabel(ix.kind) + ": " + (a.label || a.id) + " → " + (b.label || b.id);
      if (ix.label) tipText += " · " + ix.label;
      textNode(tipText, tip);
      var key = ix.from + "->" + ix.to + "#" + i;
      pathsByKey[key] = path;
      var showLabel = ix.label && (
        ix.kind === "loop" || ix.kind === "ersetzt" || ix.kind === "geplant" ||
        (ix.kind === "trigger" && ix.to === "WW-COCKPIT")
      );
      if (showLabel) {
        var mid = midpoint(path);
        try {
          var lenL = path.getTotalLength();
          var along = ix.kind === "geplant" ? 0.84 : (ix.kind === "ersetzt" ? 0.7 : (0.48 + (i % 2) * 0.08));
          if (lenL) mid = path.getPointAtLength(lenL * along);
        } catch (e) { /* keep midpoint */ }
        var label = el("text", {
          x: mid.x,
          y: mid.y - 12,
          "text-anchor": "middle",
          fill: labelFill(style.color),
          "font-size": "16",
          "font-weight": "700",
          "paint-order": "stroke",
          stroke: "#120F0C",
          "stroke-width": "4"
        }, edgeLayer);
        textNode(ix.label, label);
      }
      if (style.particle && !reduced) {
        var href = avatarOf(a);
        var img = el("image", {
          href: href,
          width: 22,
          height: 22,
          x: pa[0] - 11,
          y: pa[1] - 11,
          "clip-path": "url(#collab-particle-clip)",
          "aria-hidden": "true"
        }, partLayer);
        el("circle", {
          cx: pa[0],
          cy: pa[1],
          r: 12,
          fill: "none",
          stroke: style.color,
          "stroke-width": 2
        }, partLayer);
        var ring = partLayer.lastChild;
        particles.push({
          key: key,
          t: (i * 0.17) % 1,
          speedPx: ix.kind === "watch" ? SPEED_PX * SPEED_WATCH_FACTOR : SPEED_PX,
          img: img,
          ring: ring,
          href: href
        });
      }
    });

    shown.forEach(function (agent) {
      var slot = lay.slots[agent.id];
      if (!slot) return;
      var size = avatarSize(agent);
      var meta = statusMeta(agent.status);
      var rootNode = isRoot(agent);
      var g = el("g", {
        transform: "translate(" + slot[0] + " " + slot[1] + ")",
        "class": "collab-node",
        "data-id": agent.id,
        "data-status": agent.status || "",
        "data-ebene": ebeneOf(agent),
        "data-root": rootNode ? "true" : "false",
        tabindex: "0",
        role: "button",
        "aria-label": agent.label + ". " + (agent.role || agent.kind || ""),
        opacity: meta.dim ? "0.8" : "1"
      }, nodeLayer);
      g.addEventListener("pointerenter", function (ev) {
        if (ev.pointerType && ev.pointerType !== "mouse") return;
        if (window.VaultKlang) window.VaultKlang.playNode(agent.id);
      });
      g.addEventListener("pointerdown", function () {
        if (window.VaultKlang) window.VaultKlang.playNode(agent.id, true);
      });
      g.addEventListener("focus", function () {
        if (window.VaultKlang) window.VaultKlang.playNode(agent.id);
      });
      g.addEventListener("keydown", function (ev) {
        if (ev.key !== "Enter" && ev.key !== " ") return;
        ev.preventDefault();
        if (window.VaultKlang) window.VaultKlang.playNode(agent.id, true);
      });
      var gTitle = el("title", null, g);
      textNode(agent.label + " — " + (agent.role || "") + " — " + meta.text + (agent.cluster ? " — " + agent.cluster : ""), gTitle);
      if (rootNode) {
        el("circle", {
          r: size / 2 + 14,
          fill: "none",
          stroke: "#D4AF37",
          "stroke-width": 2
        }, g);
      }
      el("circle", {
        r: size / 2 + 7,
        fill: meta.dim ? "#1A1611" : "#241C14",
        stroke: meta.stroke,
        "stroke-width": rootNode ? 5 : 4,
        "stroke-dasharray": meta.dash,
        "class": meta.pulse ? "collab-pulse" : ""
      }, g);
      if (meta.pulse && !reduced) {
        var glow = el("circle", {
          r: size / 2 + 11,
          fill: "none",
          stroke: meta.stroke,
          "stroke-width": 2,
          opacity: "0.45",
          "class": "collab-pulse"
        }, g);
        el("animate", {
          attributeName: "r",
          values: (size / 2 + 9) + ";" + (size / 2 + 15) + ";" + (size / 2 + 9),
          dur: "2.4s",
          repeatCount: "indefinite"
        }, glow);
      }
      if (ANIM_BY_ID[agent.id]) {
        appendAnim(g, size, ANIM_BY_ID[agent.id]);
      } else {
        var clipId = "collab-clip-" + String(agent.id).replace(/[^A-Za-z0-9_-]/g, "_");
        var cp = el("clipPath", { id: clipId, clipPathUnits: "userSpaceOnUse" }, defs);
        el("circle", { r: String(size / 2) }, cp);
        el("image", {
          href: avatarOf(agent),
          x: -size / 2,
          y: -size / 2,
          width: size,
          height: size,
          "clip-path": "url(#" + clipId + ")",
          "aria-label": agent.label
        }, g);
      }
      var lines = labelLines(agent);
      var name = el("text", {
        y: size / 2 + 20,
        "text-anchor": "middle",
        fill: rootNode ? "#F0C14B" : (meta.dim ? "#D9C9A3" : "#FFF8E8"),
        "font-size": "16",
        "font-weight": "700"
      }, g);
      if (rootNode) {
        textNode(agent.label, name);
      } else {
        lines.forEach(function (line, li) {
          var ts = el("tspan", { x: "0", dy: li === 0 ? "0" : "18" }, name);
          textNode(li < lines.length - 1 ? line + " " : line, ts);
        });
      }
    });

    var legend = document.createElement("ul");
    legend.className = "collab-legend";
    legend.setAttribute("aria-label", "Legende");
    [
      ["wach", "wach"],
      ["offen", "offen"],
      ["schlaf", "schläft"],
      ["geplant", "geplant (gestrichelt, gedimmt)"],
      ["link", "Verbindung"],
      ["handoff", "Übergabe (Avatar wandert)"],
      ["watch", "Wachhund"],
      ["loop", "Loop"],
      ["ersetzt", "ersetzt"],
      ["kante-geplant", "Kante geplant (gestrichelt, gedimmt)"],
      ["trigger", "Trigger (manuell oder automatisch)"],
      ["sub", "Subagent"],
      ["scout", "Scout"]
    ].forEach(function (row) {
      var li = document.createElement("li");
      var sw = document.createElement("span");
      sw.className = "collab-swatch " + row[0];
      sw.setAttribute("aria-hidden", "true");
      li.appendChild(sw);
      textNode(row[1], li);
      legend.appendChild(li);
    });
    root.appendChild(legend);

    var list = document.createElement("ul");
    list.className = "collab-list";
    list.setAttribute("aria-label", "Status der Rollen");
    var lastEb = "";
    var lastCl = "";
    orderedAgents(shown).flat.forEach(function (agent) {
      var eb = ebeneOf(agent);
      if (eb !== lastEb) {
        var band = document.createElement("li");
        band.className = "collab-band";
        textNode(eb, band);
        list.appendChild(band);
        lastEb = eb;
        lastCl = "";
      }
      var cl = agent.cluster || "";
      if (cl && cl !== lastCl) {
        var sub = document.createElement("li");
        sub.className = "collab-band sub";
        textNode(cl, sub);
        list.appendChild(sub);
        lastCl = cl;
      }
      var li = document.createElement("li");
      if (ANIM_BY_ID[agent.id]) {
        li.appendChild(animPicture(ANIM_BY_ID[agent.id], 32));
      } else {
        var img = document.createElement("img");
        img.src = avatarOf(agent);
        img.alt = "";
        img.width = 32;
        img.height = 32;
        li.appendChild(img);
      }
      var lab = document.createElement("span");
      textNode(agent.label + " · " + (agent.role || ""), lab);
      li.appendChild(lab);
      var meta = statusMeta(agent.status);
      var pill = document.createElement("span");
      pill.className = "collab-pill " + meta.cls;
      textNode(meta.text, pill);
      li.appendChild(pill);
      list.appendChild(li);
    });
    root.appendChild(list);

    var rel = document.createElement("details");
    rel.className = "collab-rels";
    rel.open = true;
    var sum = document.createElement("summary");
    textNode("Beziehungen (" + interactions.length + ")", sum);
    rel.appendChild(sum);
    var relList = document.createElement("ul");
    interactions.forEach(function (ix) {
      var a = map[ix.from], b = map[ix.to];
      var li = document.createElement("li");
      var lab = document.createElement("span");
      textNode((a && a.label || ix.from) + " → " + (b && b.label || ix.to), lab);
      if (ix.label) textNode(" · " + ix.label, lab);
      li.appendChild(lab);
      var kind = document.createElement("span");
      kind.className = "collab-kind " + (ix.kind || "link");
      textNode(kindLabel(ix.kind), kind);
      li.appendChild(kind);
      relList.appendChild(li);
    });
    rel.appendChild(relList);
    root.appendChild(rel);

    btn.addEventListener("click", function () {
      if (root.classList.contains("collab-floating")) {
        var on = !root.classList.contains("is-expanded");
        root.classList.toggle("is-expanded", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.textContent = on ? "Kleiner" : "Größer";
      }
    });

    if (gn) {
      var stageEl = root.querySelector(".collab-stage");
      if (stageEl) root.insertBefore(gn, stageEl);
      else root.appendChild(gn);
    }
  }

  function tick(ts) {
    if (!running) return;
    if (document.hidden) {
      raf = requestAnimationFrame(tick);
      lastTs = ts;
      return;
    }
    if (paused) {
      raf = requestAnimationFrame(tick);
      lastTs = ts;
      return;
    }
    var dt = lastTs ? Math.min(48, ts - lastTs) : 16;
    lastTs = ts;
    particles.forEach(function (p) {
      var path = pathsByKey[p.key];
      if (!path) return;
      var len = 0;
      try { len = path.getTotalLength(); } catch (e) { return; }
      if (!len) return;
      p.t = (p.t + dt * p.speedPx / 1000 / len) % 1;
      var pt = path.getPointAtLength(p.t * len);
      if (p.img) {
        p.img.setAttribute("x", pt.x - 11);
        p.img.setAttribute("y", pt.y - 11);
      }
      if (p.ring) {
        p.ring.setAttribute("cx", pt.x);
        p.ring.setAttribute("cy", pt.y);
      }
    });
    animateOverlay(dt);
    raf = requestAnimationFrame(tick);
  }

  function bindHoverPause() {
    if (hoverBound) return;
    hoverBound = true;
    ["collab-root", "vg-stage", "vg-canvas", "vg-graph"].forEach(function (id) {
      var node = document.getElementById(id);
      if (!node) return;
      node.addEventListener("pointerenter", function () { paused = true; });
      node.addEventListener("pointerleave", function () { paused = false; });
    });
  }

  function startAnim() {
    if (reduced || running) return;
    bindHoverPause();
    running = true;
    lastTs = 0;
    raf = requestAnimationFrame(tick);
  }

  function stopAnim() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  /* Optional pulses on the big Sigma disc, if it is ready. */
  var overlayState = { svg: null, items: [] };

  function ensureOverlay() {
    var canvas = document.getElementById("vg-canvas") || document.getElementById("vg-graph");
    if (!canvas) return null;
    var svg = document.getElementById("vg-collab-overlay");
    if (!svg) {
      svg = el("svg", { id: "vg-collab-overlay", "class": "collab-overlay", "aria-hidden": "true" });
      canvas.appendChild(svg);
    }
    overlayState.svg = svg;
    return svg;
  }

  function graphNodeId(vaultId, label) {
    var api = window.__vg;
    if (!api || !api.graph) return null;
    var found = null;
    api.graph.forEachNode(function (id, a) {
      if (found) return;
      if (a.path === vaultId || a.label === label) found = id;
    });
    return found;
  }

  function toViewport(renderer, nodeId) {
    if (!renderer || nodeId == null) return null;
    try {
      if (typeof renderer.getNodeDisplayData === "function") {
        var d = renderer.getNodeDisplayData(nodeId);
        if (d && typeof d.x === "number") {
          if (typeof renderer.graphToViewport === "function") {
            return renderer.graphToViewport({ x: d.x, y: d.y });
          }
          if (d.displayX != null) return { x: d.displayX, y: d.displayY };
          return { x: d.x, y: d.y };
        }
      }
    } catch (e) { /* renderer not ready */ }
    return null;
  }

  function buildOverlay(data) {
    var svg = ensureOverlay();
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    overlayState.items = [];
    var api = window.__vg;
    if (!api || !api.renderer || !data) return;
    var map = byId(data.agents);
    (data.interactions || []).forEach(function (ix, i) {
      if (ix.kind !== "handoff" && ix.kind !== "watch") return;
      var a = map[ix.from], b = map[ix.to];
      if (!a || !b) return;
      var sid = graphNodeId(a.vaultId, a.label);
      var tid = graphNodeId(b.vaultId, b.label);
      if (sid == null || tid == null) return;
      var path = el("path", { fill: "none", stroke: "none" }, svg);
      var img = el("image", { href: avatarOf(a), width: 20, height: 20 }, svg);
      overlayState.items.push({
        path: path, img: img, s: sid, t: tid, tpos: (i * 0.2) % 1,
        speedPx: SPEED_PX, href: avatarOf(a)
      });
    });
  }

  function animateOverlay(dt) {
    var api = window.__vg;
    var svg = overlayState.svg;
    if (!api || !api.renderer || !svg || !overlayState.items.length) return;
    var renderer = api.renderer;
    var host = svg.parentElement;
    if (host) {
      svg.setAttribute("width", host.clientWidth || 0);
      svg.setAttribute("height", host.clientHeight || 0);
      svg.setAttribute("viewBox", "0 0 " + (host.clientWidth || 0) + " " + (host.clientHeight || 0));
    }
    overlayState.items.forEach(function (it) {
      var a = toViewport(renderer, it.s);
      var b = toViewport(renderer, it.t);
      if (!a || !b) {
        it.img.setAttribute("opacity", "0");
        return;
      }
      it.img.setAttribute("opacity", "0.95");
      var d = pathD(a.x, a.y, b.x, b.y);
      it.path.setAttribute("d", d);
      try {
        var len = it.path.getTotalLength();
        if (!len) return;
        it.tpos = (it.tpos + dt * it.speedPx / 1000 / len) % 1;
        var pt = it.path.getPointAtLength(it.tpos * len);
        it.img.setAttribute("x", pt.x - 10);
        it.img.setAttribute("y", pt.y - 10);
      } catch (e) { /* path not ready */ }
    });
  }


  function renderGrenznutzen(root, data) {
    var old = root.querySelector(".collab-grenznutzen");
    if (old) old.remove();
    if (!data || !data.top || !data.top.length) return;
    var box = document.createElement("section");
    box.className = "collab-grenznutzen";
    box.setAttribute("aria-label", "Grenznutzen-Rangliste");

    var h3 = document.createElement("h3");
    textNode("Grenznutzen-Rangliste", h3);
    box.appendChild(h3);

    if (data.datum || data.stand) {
      var stand = document.createElement("p");
      stand.className = "gn-stand";
      textNode("Stand " + (data.datum || "") + (data.stand ? " · " + data.stand : ""), stand);
      box.appendChild(stand);
    }

    var sum = document.createElement("p");
    sum.className = "gn-sum";
    textNode("Summe " + (data.summe_label || ""), sum);
    box.appendChild(sum);

    if (data.optional) {
      var optBox = document.createElement("p");
      optBox.className = "gn-optional";
      var badge = document.createElement("span");
      badge.className = "gn-olabel";
      textNode(data.optional.marke || "OPTIONAL", badge);
      optBox.appendChild(badge);
      var optTitle = data.optional.titel || "Optionaler Zusatz";
      var optVal = data.optional.wert_label || "";
      textNode(" " + optTitle + (optVal ? " · " + optVal : ""), optBox);
      if (data.optional.hinweis) {
        optBox.appendChild(document.createElement("br"));
        var hint = document.createElement("span");
        hint.className = "gn-optional-hint";
        textNode(data.optional.hinweis, hint);
        optBox.appendChild(hint);
      }
      box.appendChild(optBox);
    }

    if (data.ergaenzung) {
      var ergBox = document.createElement("p");
      ergBox.className = "gn-ergaenzung";
      var ebadge = document.createElement("span");
      ebadge.className = "gn-elabel";
      textNode(data.ergaenzung.marke || "ERGÄNZUNG", ebadge);
      ergBox.appendChild(ebadge);
      var ergTitle = data.ergaenzung.titel || "Ergänzung";
      textNode(" " + ergTitle, ergBox);
      var items = data.ergaenzung.eintraege || [];
      if (items.length) {
        var eul = document.createElement("ul");
        items.forEach(function (item) {
          var eli = document.createElement("li");
          var label = (item.rang ? "Rang " + item.rang + ": " : "") + (item.titel || "");
          if (item.url) {
            var ea = document.createElement("a");
            ea.href = item.url;
            ea.rel = "noopener noreferrer";
            ea.target = "_blank";
            textNode(label, ea);
            eli.appendChild(ea);
          } else {
            textNode(label, eli);
          }
          if (item.wert_label) {
            var esp = document.createElement("span");
            esp.className = "gn-eur";
            textNode(" · " + item.wert_label, esp);
            eli.appendChild(esp);
          }
          eul.appendChild(eli);
        });
        ergBox.appendChild(eul);
      }
      if (data.ergaenzung.hinweis) {
        ergBox.appendChild(document.createElement("br"));
        var ehint = document.createElement("span");
        ehint.className = "gn-ergaenzung-hint";
        textNode(data.ergaenzung.hinweis, ehint);
        ergBox.appendChild(ehint);
      }
      box.appendChild(ergBox);
    }

    var ol = document.createElement("ol");
    data.top.forEach(function (item) {
      var li = document.createElement("li");
      li.value = item.rang;
      var title = item.titel || "";
      if (item.url) {
        var a = document.createElement("a");
        a.href = item.url;
        a.rel = "noopener noreferrer";
        a.target = "_blank";
        textNode(title, a);
        li.appendChild(a);
      } else {
        textNode(title, li);
      }
      if (item.wert_label) {
        var sp = document.createElement("span");
        sp.className = "gn-eur";
        textNode(" · " + item.wert_label, sp);
        li.appendChild(sp);
      }
      ol.appendChild(li);
    });
    box.appendChild(ol);

    if (data.vault_note) {
      var note = document.createElement("p");
      note.className = "gn-stand";
      textNode("Vault-Notiz: " + data.vault_note, note);
      box.appendChild(note);
    }
    if (data.limiter) {
      var lim = document.createElement("p");
      lim.className = "gn-limiter";
      textNode(data.limiter, lim);
      box.appendChild(lim);
    }

    var after = root.querySelector(".collab-note");
    var stage = root.querySelector(".collab-stage");
    if (after && after.nextSibling) root.insertBefore(box, after.nextSibling);
    else if (stage) root.insertBefore(box, stage);
    else root.appendChild(box);
  }

  function loadGrenznutzen(root) {
    var paths = ["./grenznutzen.json"];
    function tryFetch(i) {
      if (i >= paths.length) return;
      fetch(paths[i], { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw r.status; return r.json(); })
        .then(function (data) { renderGrenznutzen(root, data); })
        .catch(function () { tryFetch(i + 1); });
    }
    tryFetch(0);
  }

  function placeRoot() {
    var existing = document.getElementById("collab-root");
    if (existing) return existing;
    var root = document.createElement("div");
    root.id = "collab-root";
    var stage = document.getElementById("vg-stage") || document.getElementById("vg-canvas");
    if (stage) {
      root.className = "collab-root collab-floating";
      stage.appendChild(root);
    } else {
      root.className = "collab-root collab-page-block";
      document.body.insertBefore(root, document.body.firstChild);
    }
    return root;
  }

  function addToolbarToggle(root) {
    var tools = document.querySelector("#vg-app .tools");
    if (!tools || document.getElementById("collab-toolbar-toggle")) return;
    var btn = document.createElement("button");
    btn.id = "collab-toolbar-toggle";
    btn.type = "button";
    btn.setAttribute("aria-pressed", "true");
    btn.title = "Zusammenarbeit: Cluster, Status und Übergaben";
    textNode("Zusammenarbeit", btn);
    tools.insertBefore(btn, tools.firstChild);
    btn.addEventListener("click", function () {
      var on = root.classList.contains("collab-hidden");
      root.classList.toggle("collab-hidden", !on);
      var ov = document.getElementById("vg-collab-overlay");
      if (ov) ov.classList.toggle("collab-hidden", !on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      if (on) startAnim(); else stopAnim();
    });
  }

  function boot(data) {
    snapshot = data;
    window.TEAM_SNAPSHOT = data;
    var root = placeRoot();
    root.classList.add("collab-root");
    renderCluster(root, data);
    loadGrenznutzen(root);
    addToolbarToggle(root);
    if (!reduced) startAnim();
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (window.__vg && window.__vg.renderer) {
        buildOverlay(data);
        clearInterval(timer);
      } else if (tries > 40) {
        clearInterval(timer);
      }
    }, 250);
  }

  function start() {
    loadSnapshot(boot);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
