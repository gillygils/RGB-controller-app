(function () {
  "use strict";

  // ══════════════════════════════════════
  //  State
  // ══════════════════════════════════════
  var S = {
    mode: "layout",
    tool: "select",    // select, add, line, arc
    leds: {},          // id -> {id, x, y, address, zone}
    nextId: 0,
    selected: {},      // id -> true
    nodeR: 12,         // node radius in world coords
    // viewport
    viewX: 0, viewY: 0, zoom: 1,
    // zones
    zones: [],
    activeZone: -1,
    showAddresses: true,
    showChain: true,
    snapGrid: false,
    snapSize: 20,
    // multi-placement
    multiCount: 10,
    lineStart: null,   // {x,y} first click for line/arc tool
    arcCenter: null,
    // scanning
    scanning: false,
    scanAddr: 0,
    serialPort: null,
    serialWriter: null,
    serialConnected: false,
    serialLedCount: 0,
    // animation
    scenes: [],        // {name, time, fade, easing, colors: {ledId: "#rrggbb"}}; missing = off
    activeScene: -1,
    nextScene: 1,
    duration: 2000,
    loop: true,
    loopCount: 0,
    playing: false,
    playhead: 0,
    startTime: 0,
    // drag
    dragging: false,
    dragMode: null,    // "move", "boxSelect", "pan", "playhead", "sceneDrag"
    dragStart: null,
    dragOffset: {},    // id -> {dx, dy} offsets for multi-drag
    boxStart: null,
    boxEnd: null,
    zoneColors: ["#d4453a","#59b84c","#e8912d","#2d9cdb","#9b59b6","#e6c833","#e06090","#3dc8a0"]
  };

  // ══════════════════════════════════════
  //  DOM refs
  // ══════════════════════════════════════
  var mainCanvas = document.getElementById("main-canvas");
  var overCanvas = document.getElementById("overlay-canvas");
  var mainCtx    = mainCanvas.getContext("2d");
  var overCtx    = overCanvas.getContext("2d");
  var tlCanvas   = document.getElementById("timeline-canvas");
  var tlCtx      = tlCanvas.getContext("2d");
  var container  = document.getElementById("canvas-container");
  var ledCountEl = document.getElementById("led-count");
  var selCountEl = document.getElementById("selection-count");
  var zoomEl     = document.getElementById("zoom-level");
  var timeEl     = document.getElementById("time-display");
  var easingInput = document.getElementById("prop-easing");
  var durInput   = document.getElementById("anim-duration");
  var loopInput  = document.getElementById("anim-loop");
  var easingPreview = document.getElementById("easing-preview");

  // ══════════════════════════════════════
  //  Easing functions
  // ══════════════════════════════════════
  var EASE = {
    linear:    function(t) { return t; },
    easeIn:    function(t) { return t * t; },
    easeOut:   function(t) { return t * (2 - t); },
    easeInOut: function(t) { return t < .5 ? 2*t*t : -1+(4-2*t)*t; },
    cubicIn:   function(t) { return t*t*t; },
    cubicOut:  function(t) { return (--t)*t*t+1; }
  };

  function lerp(a, b, t) { return a + (b - a) * t; }
  function hexToRgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) {
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function lerpColor(c1, c2, t) {
    var a = hexToRgb(c1), b = hexToRgb(c2);
    return rgbToHex(Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t)));
  }
  function dist(x1, y1, x2, y2) {
    return Math.sqrt((x2-x1)*(x2-x1) + (y2-y1)*(y2-y1));
  }

  // ══════════════════════════════════════
  //  Coordinate transforms
  // ══════════════════════════════════════
  function worldToScreen(wx, wy) {
    return { x: (wx - S.viewX) * S.zoom, y: (wy - S.viewY) * S.zoom };
  }
  function screenToWorld(sx, sy) {
    return { x: sx / S.zoom + S.viewX, y: sy / S.zoom + S.viewY };
  }
  function canvasXY(e) {
    var rect = mainCanvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function snapPos(wx, wy) {
    if (!S.snapGrid) return { x: wx, y: wy };
    var g = S.snapSize;
    return { x: Math.round(wx / g) * g, y: Math.round(wy / g) * g };
  }

  // ══════════════════════════════════════
  //  Canvas sizing
  // ══════════════════════════════════════
  function resizeCanvases() {
    var w = container.clientWidth;
    var h = container.clientHeight;
    mainCanvas.width = w; mainCanvas.height = h;
    overCanvas.width = w; overCanvas.height = h;
    render();
  }

  // ══════════════════════════════════════
  //  Hit testing
  // ══════════════════════════════════════
  function ledAtScreen(sx, sy) {
    var w = screenToWorld(sx, sy);
    var hitR = S.nodeR + 6 / S.zoom;
    var best = null, bestDist = Infinity;
    var ids = Object.keys(S.leds);
    for (var i = 0; i < ids.length; i++) {
      var led = S.leds[ids[i]];
      var d = dist(w.x, w.y, led.x, led.y);
      if (d <= hitR && d < bestDist) {
        best = led;
        bestDist = d;
      }
    }
    return best;
  }

  // ══════════════════════════════════════
  //  LED helpers
  // ══════════════════════════════════════
  function addLed(wx, wy) {
    var p = snapPos(wx, wy);
    var led = { id: S.nextId++, x: p.x, y: p.y, address: -1, zone: "" };
    S.leds[led.id] = led;
    return led;
  }

  function countLeds() {
    var n = Object.keys(S.leds).length;
    ledCountEl.textContent = n + " LED" + (n !== 1 ? "s" : "");
  }
  function updateSelCount() {
    var n = Object.keys(S.selected).length;
    selCountEl.textContent = n > 0 ? n + " selected" : "";
  }
  function updateZoom() {
    zoomEl.textContent = Math.round(S.zoom * 100) + "%";
  }

  function getZoneColor(zoneName) {
    for (var i = 0; i < S.zones.length; i++) {
      if (S.zones[i].name === zoneName) return S.zoneColors[i % S.zoneColors.length];
    }
    return "#484848";
  }

  // Index of the scene playing at time t: the last one starting at or before t.
  function sceneIndexAt(t) {
    var idx = -1;
    for (var i = 0; i < S.scenes.length; i++) if (S.scenes[i].time <= t + 0.5) idx = i;
    return idx;
  }

  function sceneColor(sc, id) { return sc.colors[id] || "#000000"; }

  function getLedColor(id) {
    var n = S.scenes.length;
    if (n === 0) return "#383838";
    var t = S.playhead;
    var k = sceneIndexAt(t);
    if (k < 0) return S.loop ? sceneColor(S.scenes[n - 1], id) : "#000000";
    var sc = S.scenes[k], prev = null;
    if (k > 0) prev = S.scenes[k - 1];
    else if (S.loop && S.playing && S.loopCount > 0) prev = S.scenes[n - 1];
    if (!prev || sc.fade <= 0) return sceneColor(sc, id);
    var local = Math.min(1, (t - sc.time) / sc.fade);
    return lerpColor(sceneColor(prev, id), sceneColor(sc, id), (EASE[sc.easing] || EASE.linear)(local));
  }

  // ══════════════════════════════════════
  //  Rendering
  // ══════════════════════════════════════
  function render() {
    renderMain();
    renderOverlay();
  }

  function renderMain() {
    var w = mainCanvas.width, h = mainCanvas.height;
    mainCtx.clearRect(0, 0, w, h);

    // dot grid background
    if (S.mode === "layout" && S.snapGrid) {
      mainCtx.fillStyle = "#2a2a2a";
      var step = S.snapSize * S.zoom;
      if (step > 6) {
        var offX = (-S.viewX * S.zoom) % step;
        var offY = (-S.viewY * S.zoom) % step;
        for (var gx = offX; gx < w; gx += step) {
          for (var gy = offY; gy < h; gy += step) {
            mainCtx.fillRect(gx - 1, gy - 1, 2, 2);
          }
        }
      }
    }

    // chain order lines
    if (S.showChain && S.mode !== "animate") {
      var sorted = getSortedByAddress();
      if (sorted.length > 1) {
        mainCtx.strokeStyle = "rgba(255,255,255,.06)";
        mainCtx.lineWidth = 1;
        mainCtx.setLineDash([4, 4]);
        mainCtx.beginPath();
        for (var i = 0; i < sorted.length; i++) {
          var sp = worldToScreen(sorted[i].x, sorted[i].y);
          if (i === 0) mainCtx.moveTo(sp.x, sp.y);
          else mainCtx.lineTo(sp.x, sp.y);
        }
        mainCtx.stroke();
        mainCtx.setLineDash([]);
      }
    }

    // LED nodes
    var r = S.nodeR * S.zoom;
    var ids = Object.keys(S.leds);
    for (var i = 0; i < ids.length; i++) {
      var led = S.leds[ids[i]];
      var sp = worldToScreen(led.x, led.y);
      var c;

      if (S.mode === "animate") {
        c = getLedColor(led.id);
      } else if (S.mode === "map") {
        if (S.scanning && led.address === S.scanAddr) {
          c = "#ffffff";
        } else if (led.address >= 0) {
          c = led.zone ? getZoneColor(led.zone) : "#444455";
        } else {
          c = "#333";
        }
      } else {
        c = led.zone ? getZoneColor(led.zone) : "#444455";
      }

      // glow
      if (S.mode === "animate" && c !== "#383838" && c !== "#000000") {
        mainCtx.shadowColor = c;
        mainCtx.shadowBlur = 12 * S.zoom;
      }

      mainCtx.fillStyle = c;
      mainCtx.beginPath();
      mainCtx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      mainCtx.fill();
      mainCtx.shadowBlur = 0;

      // border
      mainCtx.strokeStyle = S.selected[led.id] ? "#2d9cdb" : (c === "#000000" ? "rgba(255,255,255,.22)" : "rgba(255,255,255,.1)");
      mainCtx.lineWidth = S.selected[led.id] ? 2 : 1;
      mainCtx.stroke();

      // address label
      if (S.showAddresses && led.address >= 0 && S.mode !== "animate" && r >= 8) {
        mainCtx.fillStyle = "#fff";
        var fs = Math.max(7, Math.min(11, r * 0.8));
        mainCtx.font = "bold " + fs + "px system-ui";
        mainCtx.textAlign = "center";
        mainCtx.textBaseline = "middle";
        mainCtx.fillText(String(led.address), sp.x, sp.y);
        mainCtx.textAlign = "start";
        mainCtx.textBaseline = "alphabetic";
      }
    }

    // line/arc tool preview
    if (S.lineStart && (S.tool === "line" || S.tool === "arc")) {
      var sp = worldToScreen(S.lineStart.x, S.lineStart.y);
      mainCtx.fillStyle = "rgba(45,156,219,.5)";
      mainCtx.beginPath();
      mainCtx.arc(sp.x, sp.y, 5, 0, Math.PI * 2);
      mainCtx.fill();
    }
  }

  function renderOverlay() {
    var w = overCanvas.width, h = overCanvas.height;
    overCtx.clearRect(0, 0, w, h);

    // box select rect
    if (S.boxStart && S.boxEnd) {
      var bx = Math.min(S.boxStart.x, S.boxEnd.x);
      var by = Math.min(S.boxStart.y, S.boxEnd.y);
      var bw = Math.abs(S.boxEnd.x - S.boxStart.x);
      var bh = Math.abs(S.boxEnd.y - S.boxStart.y);
      overCtx.fillStyle = "rgba(45, 156, 219, .1)";
      overCtx.strokeStyle = "rgba(45, 156, 219, .5)";
      overCtx.lineWidth = 1;
      overCtx.fillRect(bx, by, bw, bh);
      overCtx.strokeRect(bx, by, bw, bh);
    }
  }

  function getSortedByAddress() {
    var arr = [];
    var ids = Object.keys(S.leds);
    for (var i = 0; i < ids.length; i++) {
      if (S.leds[ids[i]].address >= 0) arr.push(S.leds[ids[i]]);
    }
    arr.sort(function (a, b) { return a.address - b.address; });
    return arr;
  }

  // ══════════════════════════════════════
  //  Canvas mouse events
  // ══════════════════════════════════════
  mainCanvas.addEventListener("mousedown", function (e) {
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      // middle-click or alt+click: pan
      S.dragging = true;
      S.dragMode = "pan";
      S.dragStart = canvasXY(e);
      mainCanvas.style.cursor = "grabbing";
      closePop();
      return;
    }
    if (e.button !== 0) return;

    var sc = canvasXY(e);
    var hit = ledAtScreen(sc.x, sc.y);

    if (S.mode === "layout") {
      if (S.tool === "select") {
        if (hit) {
          if (e.shiftKey) {
            if (S.selected[hit.id]) delete S.selected[hit.id];
            else S.selected[hit.id] = true;
          } else if (!S.selected[hit.id]) {
            S.selected = {};
            S.selected[hit.id] = true;
          }
          S.dragging = true;
          S.dragMode = "move";
          S.clickedId = e.shiftKey ? null : hit.id;
          S.moved = false;
          var wc = screenToWorld(sc.x, sc.y);
          S.dragOffset = {};
          var sids = Object.keys(S.selected);
          for (var i = 0; i < sids.length; i++) {
            var l = S.leds[sids[i]];
            S.dragOffset[sids[i]] = { dx: l.x - wc.x, dy: l.y - wc.y };
          }
          updateSelCount();
          render();
          return;
        }
        // empty space: box select
        if (!e.shiftKey) S.selected = {};
        S.dragging = true;
        S.dragMode = "boxSelect";
        S.boxStart = sc;
        S.boxEnd = sc;
        updateSelCount();
        render();
      } else if (S.tool === "add") {
        if (hit) {
          S.selected = {};
          S.selected[hit.id] = true;
          updateSelCount();
          render();
          return;
        }
        var wc = screenToWorld(sc.x, sc.y);
        addLed(wc.x, wc.y);
        countLeds();
        render();
      } else if (S.tool === "line") {
        var wc = screenToWorld(sc.x, sc.y);
        var p = snapPos(wc.x, wc.y);
        if (!S.lineStart) {
          S.lineStart = p;
          render();
        } else {
          var n = S.multiCount;
          for (var i = 0; i < n; i++) {
            var t = n > 1 ? i / (n - 1) : 0;
            addLed(lerp(S.lineStart.x, p.x, t), lerp(S.lineStart.y, p.y, t));
          }
          S.lineStart = null;
          countLeds();
          render();
        }
      } else if (S.tool === "arc") {
        var wc = screenToWorld(sc.x, sc.y);
        var p = snapPos(wc.x, wc.y);
        if (!S.lineStart) {
          S.lineStart = p; // center
          render();
        } else {
          var radius = dist(S.lineStart.x, S.lineStart.y, p.x, p.y);
          var startAngle = Math.atan2(p.y - S.lineStart.y, p.x - S.lineStart.x);
          var n = S.multiCount;
          for (var i = 0; i < n; i++) {
            var angle = startAngle + (Math.PI * 2 * i / n);
            addLed(S.lineStart.x + Math.cos(angle) * radius, S.lineStart.y + Math.sin(angle) * radius);
          }
          S.lineStart = null;
          countLeds();
          render();
        }
      }
    } else if (S.mode === "map") {
      if (hit) {
        if (S.scanning) {
          hit.address = S.scanAddr;
          render();
          return;
        }
        if (e.shiftKey) {
          if (S.selected[hit.id]) delete S.selected[hit.id];
          else S.selected[hit.id] = true;
        } else {
          S.selected = {};
          S.selected[hit.id] = true;
        }
        updateSelCount();
        render();
        return;
      }
      if (!S.scanning) {
        if (!e.shiftKey) S.selected = {};
        S.dragging = true;
        S.dragMode = "boxSelect";
        S.boxStart = sc;
        S.boxEnd = sc;
        updateSelCount();
        render();
      }
    } else if (S.mode === "animate") {
      if (hit) {
        if (e.shiftKey) {
          if (S.selected[hit.id]) delete S.selected[hit.id];
          else S.selected[hit.id] = true;
        } else {
          S.selected = {};
          S.selected[hit.id] = true;
        }
        updateSelCount();
        render();
        var hp = worldToScreen(hit.x, hit.y);
        openPop(hp.x, hp.y);
        return;
      }
      closePop();
      if (!e.shiftKey) S.selected = {};
      S.dragging = true;
      S.dragMode = "boxSelect";
      S.boxStart = sc;
      S.boxEnd = sc;
      updateSelCount();
      render();
    }
  });

  window.addEventListener("mousemove", function (e) {
    if (!S.dragging) return;
    var sc = canvasXY(e);

    if (S.dragMode === "pan") {
      var dx = sc.x - S.dragStart.x;
      var dy = sc.y - S.dragStart.y;
      S.viewX -= dx / S.zoom;
      S.viewY -= dy / S.zoom;
      S.dragStart = sc;
      render();
    } else if (S.dragMode === "move") {
      S.moved = true;
      var wc = screenToWorld(sc.x, sc.y);
      var sids = Object.keys(S.selected);
      for (var i = 0; i < sids.length; i++) {
        var off = S.dragOffset[sids[i]];
        if (!off) continue;
        var p = snapPos(wc.x + off.dx, wc.y + off.dy);
        S.leds[sids[i]].x = p.x;
        S.leds[sids[i]].y = p.y;
      }
      render();
    } else if (S.dragMode === "boxSelect") {
      S.boxEnd = sc;
      renderOverlay();
    }
  });

  window.addEventListener("mouseup", function () {
    if (S.dragMode === "boxSelect" && S.boxStart && S.boxEnd) {
      var x1 = Math.min(S.boxStart.x, S.boxEnd.x);
      var y1 = Math.min(S.boxStart.y, S.boxEnd.y);
      var x2 = Math.max(S.boxStart.x, S.boxEnd.x);
      var y2 = Math.max(S.boxStart.y, S.boxEnd.y);
      var ids = Object.keys(S.leds);
      for (var i = 0; i < ids.length; i++) {
        var led = S.leds[ids[i]];
        var sp = worldToScreen(led.x, led.y);
        if (sp.x >= x1 && sp.x <= x2 && sp.y >= y1 && sp.y <= y2) {
          S.selected[led.id] = true;
        }
      }
      updateSelCount();
      if (S.mode === "animate") {
        var maxX = -Infinity, sumY = 0, n = 0;
        Object.keys(S.selected).forEach(function (id) {
          var p = worldToScreen(S.leds[id].x, S.leds[id].y);
          if (p.x > maxX) maxX = p.x;
          sumY += p.y; n++;
        });
        if (n) openPop(maxX, sumY / n);
      }
    }
    if (S.dragMode === "move" && !S.moved && S.clickedId != null) {
      S.selected = {};
      S.selected[S.clickedId] = true;
      updateSelCount();
    }
    if (S.dragMode === "pan") {
      mainCanvas.style.cursor = "";
    }
    S.clickedId = null;
    S.dragging = false;
    S.dragMode = null;
    S.boxStart = null;
    S.boxEnd = null;
    S.dragOffset = {};
    render();
  });

  // zoom
  mainCanvas.addEventListener("wheel", function (e) {
    e.preventDefault();
    closePop();
    var sc = canvasXY(e);
    var wb = screenToWorld(sc.x, sc.y);
    var factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    S.zoom = Math.max(0.1, Math.min(10, S.zoom * factor));
    // keep point under cursor stable
    S.viewX = wb.x - sc.x / S.zoom;
    S.viewY = wb.y - sc.y / S.zoom;
    updateZoom();
    render();
  }, { passive: false });

  // ══════════════════════════════════════
  //  Tool switching
  // ══════════════════════════════════════
  var toolBtns = document.querySelectorAll("[data-tool]");
  toolBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      S.tool = btn.dataset.tool;
      S.lineStart = null;
      toolBtns.forEach(function (b) { b.classList.toggle("active", b === btn); });
      mainCanvas.style.cursor = S.tool === "select" ? "" : "crosshair";
    });
  });

  document.getElementById("node-radius").addEventListener("change", function () {
    S.nodeR = Math.max(4, Math.min(40, parseInt(this.value) || 12));
    render();
  });
  document.getElementById("multi-count").addEventListener("change", function () {
    S.multiCount = Math.max(2, Math.min(200, parseInt(this.value) || 10));
  });

  document.getElementById("btn-delete-sel").addEventListener("click", function () {
    var sids = Object.keys(S.selected);
    sids.forEach(function (id) {
      S.scenes.forEach(function (sc) { delete sc.colors[id]; });
      delete S.leds[id];
    });
    S.selected = {};
    countLeds();
    updateSelCount();
    render();
  });

  // ══════════════════════════════════════
  //  Mode switching
  // ══════════════════════════════════════
  var modeBtns = document.querySelectorAll(".mode-btn");
  function setMode(mode) {
    S.mode = mode;
    modeBtns.forEach(function (b) { b.classList.toggle("active", b.dataset.mode === mode); });
    document.getElementById("layout-tools").classList.toggle("hidden", mode !== "layout");
    document.getElementById("prop-layout").classList.toggle("hidden", mode !== "layout");
    document.getElementById("prop-animate").classList.toggle("hidden", mode !== "animate");
    document.getElementById("prop-map").classList.toggle("hidden", mode !== "map");
    document.getElementById("timeline-area").classList.toggle("hidden", mode !== "animate");
    S.selected = {};
    S.lineStart = null;
    closePop();
    if (mode === "map") renderZoneList();
    if (mode === "animate") { syncActiveScene(true); renderTimeline(); }
    updateSelCount();
    render();
  }
  modeBtns.forEach(function (btn) {
    btn.addEventListener("click", function () { setMode(btn.dataset.mode); });
  });

  // ══════════════════════════════════════
  //  Layout options
  // ══════════════════════════════════════
  document.getElementById("show-chain").addEventListener("change", function () {
    S.showChain = this.checked;
    render();
  });
  document.getElementById("snap-grid").addEventListener("change", function () {
    S.snapGrid = this.checked;
    render();
  });
  document.getElementById("snap-size").addEventListener("change", function () {
    S.snapSize = Math.max(5, parseInt(this.value) || 20);
    render();
  });

  // ══════════════════════════════════════
  //  Scenes
  // ══════════════════════════════════════
  var sceneListEl   = document.getElementById("scene-list");
  var scenePropsEl  = document.getElementById("scene-props");
  var sceneNameInput = document.getElementById("scene-name");
  var sceneFadeInput = document.getElementById("scene-fade");

  function selectedIds() { return Object.keys(S.selected).map(Number); }

  function ledLabel(id) {
    var l = S.leds[id];
    return l && l.address >= 0 ? "LED " + l.address : "Node " + id;
  }

  function newScene(time, colors) {
    return {
      name: "Scene " + (S.nextScene++),
      time: time,
      fade: S.scenes.length ? 300 : 0,
      easing: "easeInOut",
      colors: colors
    };
  }

  function sortScenes() {
    var active = S.scenes[S.activeScene];
    S.scenes.sort(function (a, b) { return a.time - b.time; });
    S.activeScene = active ? S.scenes.indexOf(active) : -1;
  }

  // Where the playhead sits to show scene i fully (after its fade-in).
  function viewTime(i) {
    var sc = S.scenes[i];
    var end = i + 1 < S.scenes.length ? S.scenes[i + 1].time - 1 : S.duration;
    return Math.max(sc.time, Math.min(sc.time + sc.fade, end));
  }

  function syncActiveScene(force) {
    var k = sceneIndexAt(S.playhead);
    if (k === S.activeScene && !force) return;
    S.activeScene = k;
    renderSceneList();
    renderSceneProps();
  }

  function setPlayhead(t) {
    S.playhead = t;
    syncActiveScene();
    renderTimeline();
    render();
  }

  function goToScene(i) {
    S.playhead = viewTime(i);
    syncActiveScene(true);
    renderTimeline();
    render();
  }

  // Scene that edits apply to: the one under the playhead (created if none exist).
  function editSceneIndex() {
    if (S.scenes.length === 0) {
      S.scenes.push(newScene(0, {}));
      S.playhead = 0;
      syncActiveScene(true);
      return 0;
    }
    var k = sceneIndexAt(S.playhead);
    return k < 0 ? 0 : k;
  }

  function setSelectionColor(hex) {
    var ids = selectedIds();
    if (!ids.length) return;
    var sc = S.scenes[editSceneIndex()];
    ids.forEach(function (id) { sc.colors[id] = hex; });
    renderTimeline();
    render();
  }

  function addScene() {
    var last = S.scenes[S.scenes.length - 1];
    var cur = S.scenes[sceneIndexAt(S.playhead)] || last;
    var time = last ? last.time + 1000 : 0;
    S.scenes.push(newScene(time, cur ? Object.assign({}, cur.colors) : {}));
    if (time + 1000 > S.duration) {
      S.duration = time + 1000;
      durInput.value = S.duration;
    }
    goToScene(S.scenes.length - 1);
  }

  function deleteScene(i) {
    if (i < 0 || i >= S.scenes.length) return;
    S.scenes.splice(i, 1);
    if (S.scenes.length) goToScene(Math.max(0, i - 1));
    else { S.playhead = 0; syncActiveScene(true); renderTimeline(); render(); }
  }

  function renderSceneList() {
    sceneListEl.innerHTML = "";
    S.scenes.forEach(function (sc, i) {
      var item = document.createElement("div");
      item.className = "track-item" + (i === S.activeScene ? " active" : "");
      var num = document.createElement("span");
      num.className = "track-leds";
      num.textContent = i + 1;
      var name = document.createElement("span");
      name.className = "track-name";
      name.textContent = sc.name;
      var time = document.createElement("span");
      time.className = "track-leds";
      time.textContent = formatTime(sc.time);
      var del = document.createElement("button");
      del.className = "track-del";
      del.title = "Delete scene";
      del.textContent = "×";
      item.appendChild(num); item.appendChild(name); item.appendChild(time); item.appendChild(del);
      item.addEventListener("click", function (ev) {
        if (ev.target === del) deleteScene(i);
        else goToScene(i);
      });
      sceneListEl.appendChild(item);
    });
  }

  function renderSceneProps() {
    var sc = S.scenes[S.activeScene];
    scenePropsEl.classList.toggle("hidden", !sc);
    if (!sc) return;
    if (document.activeElement !== sceneNameInput) sceneNameInput.value = sc.name;
    sceneFadeInput.value = sc.fade;
    easingInput.value = sc.easing;
    drawEasingPreview(sc.easing);
  }

  document.getElementById("btn-new-scene").addEventListener("click", addScene);
  document.getElementById("btn-add-scene").addEventListener("click", addScene);
  document.getElementById("btn-del-scene").addEventListener("click", function () {
    if (S.activeScene >= 0) deleteScene(S.activeScene);
  });

  sceneNameInput.addEventListener("input", function () {
    var sc = S.scenes[S.activeScene];
    if (!sc) return;
    sc.name = sceneNameInput.value;
    renderSceneList();
    renderTimeline();
  });
  sceneFadeInput.addEventListener("change", function () {
    var sc = S.scenes[S.activeScene];
    if (!sc) return;
    sc.fade = Math.max(0, parseInt(sceneFadeInput.value) || 0);
    sceneFadeInput.value = sc.fade;
    renderTimeline();
    render();
  });
  easingInput.addEventListener("change", function () {
    var sc = S.scenes[S.activeScene];
    if (!sc) return;
    sc.easing = easingInput.value;
    drawEasingPreview(sc.easing);
    renderTimeline();
    render();
  });
  durInput.addEventListener("change", function () {
    S.duration = Math.max(100, parseInt(durInput.value) || 2000);
    durInput.value = S.duration;
    renderTimeline();
  });
  loopInput.addEventListener("change", function () { S.loop = loopInput.checked; });

  function drawEasingPreview(name) {
    var c = easingPreview.getContext("2d");
    var w = easingPreview.width, h = easingPreview.height;
    c.clearRect(0, 0, w, h);
    var fn = EASE[name] || EASE.easeInOut;
    var pad = 10;
    c.strokeStyle = "#3a3a3a"; c.lineWidth = 1;
    c.beginPath();
    c.moveTo(pad, h - pad); c.lineTo(w - pad, h - pad);
    c.moveTo(pad, h - pad); c.lineTo(pad, pad);
    c.stroke();
    c.strokeStyle = "#2d9cdb"; c.lineWidth = 2;
    c.beginPath();
    for (var i = 0; i <= 100; i++) {
      var t = i / 100, v = fn(t);
      var px = pad + t * (w - 2 * pad);
      var py = (h - pad) - v * (h - 2 * pad);
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.stroke();
  }

  // ══════════════════════════════════════
  //  Color popover
  // ══════════════════════════════════════
  var pop        = document.getElementById("color-pop");
  var popWheel   = document.getElementById("cp-wheel");
  var popVal     = document.getElementById("cp-val");
  var popHex     = document.getElementById("cp-hex");
  var popPreview = document.getElementById("cp-preview");
  var popTitle   = document.getElementById("cp-title");
  var PRESETS = ["#ffffff", "#ff0000", "#ff6a00", "#ffd000", "#00ff00", "#00ffd5", "#0080ff", "#0000ff", "#8000ff", "#ff00aa"];
  var HSV = { h: 0, s: 1, v: 1 };

  function hsvToRgb(h, s, v) {
    var c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c, r, g, b;
    if (h < 60) { r = c; g = x; b = 0; }
    else if (h < 120) { r = x; g = c; b = 0; }
    else if (h < 180) { r = 0; g = c; b = x; }
    else if (h < 240) { r = 0; g = x; b = c; }
    else if (h < 300) { r = x; g = 0; b = c; }
    else { r = c; g = 0; b = x; }
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }
  function hexToHsv(hex) {
    var rgb = hexToRgb(hex), r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, h = 0;
    if (d) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    return { h: (h + 360) % 360, s: max ? d / max : 0, v: max };
  }
  function hsvHex() {
    var c = hsvToRgb(HSV.h, HSV.s, HSV.v);
    return rgbToHex(c[0], c[1], c[2]);
  }

  var wheelImg = null;
  function drawWheel() {
    var c = popWheel.getContext("2d"), size = popWheel.width, r = size / 2;
    if (!wheelImg) {
      wheelImg = c.createImageData(size, size);
      for (var y = 0; y < size; y++) {
        for (var x = 0; x < size; x++) {
          var dx = x - r + 0.5, dy = y - r + 0.5, d = Math.sqrt(dx * dx + dy * dy);
          if (d > r) continue;
          var rgb = hsvToRgb((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, d / r, 1);
          var o = (y * size + x) * 4;
          wheelImg.data[o] = rgb[0]; wheelImg.data[o + 1] = rgb[1]; wheelImg.data[o + 2] = rgb[2];
          wheelImg.data[o + 3] = Math.min(1, r - d) * 255;
        }
      }
    }
    c.clearRect(0, 0, size, size);
    c.putImageData(wheelImg, 0, 0);
    c.fillStyle = "rgba(0,0,0," + (1 - HSV.v) + ")";
    c.beginPath(); c.arc(r, r, r, 0, Math.PI * 2); c.fill();
    var a = HSV.h * Math.PI / 180, mx = r + Math.cos(a) * HSV.s * r, my = r + Math.sin(a) * HSV.s * r;
    c.lineWidth = 1; c.strokeStyle = "#000";
    c.beginPath(); c.arc(mx, my, 7.5, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 2; c.strokeStyle = "#fff";
    c.beginPath(); c.arc(mx, my, 6, 0, Math.PI * 2); c.stroke();
  }

  function syncPopControls() {
    var hex = hsvHex();
    popVal.value = Math.round(HSV.v * 100);
    popHex.value = hex.toUpperCase();
    popPreview.style.background = hex;
    popPreview.textContent = HSV.v === 0 ? "OFF" : "";
    drawWheel();
  }

  function popApply() {
    syncPopControls();
    setSelectionColor(hsvHex());
  }

  function openPop(sx, sy) {
    var ids = selectedIds();
    if (!ids.length) { closePop(); return; }
    var k = sceneIndexAt(S.playhead);
    if (k >= 0) {
      var hsv = hexToHsv(S.scenes[k].colors[ids[0]] || "#000000");
      HSV.v = hsv.v;
      if (hsv.v > 0) { HSV.h = hsv.h; HSV.s = hsv.s; }
    }
    popTitle.textContent = (ids.length === 1 ? ledLabel(ids[0]) : ids.length + " LEDs") +
      " · " + (k >= 0 ? S.scenes[k].name : "Scene 1");
    syncPopControls();
    pop.classList.remove("hidden");
    // Try right, left, below, above; take the spot that hides the fewest LEDs.
    var pw = pop.offsetWidth, ph = pop.offsetHeight;
    var cw = container.clientWidth, ch = container.clientHeight;
    var pad = S.nodeR * S.zoom + 4;
    var pts = Object.keys(S.leds).map(function (id) { return worldToScreen(S.leds[id].x, S.leds[id].y); });
    var cands = [[sx + 24, sy - ph / 2], [sx - 24 - pw, sy - ph / 2], [sx - pw / 2, sy + 24], [sx - pw / 2, sy - 24 - ph]];
    var best = null, bestScore = Infinity;
    cands.forEach(function (p, i) {
      var x = Math.max(8, Math.min(p[0], cw - pw - 8));
      var y = Math.max(8, Math.min(p[1], ch - ph - 8));
      var covered = 0;
      pts.forEach(function (q) {
        if (q.x > x - pad && q.x < x + pw + pad && q.y > y - pad && q.y < y + ph + pad) covered++;
      });
      var score = covered * 10 + i;
      if (score < bestScore) { bestScore = score; best = [x, y]; }
    });
    pop.style.left = best[0] + "px";
    pop.style.top = best[1] + "px";
  }

  function closePop() { pop.classList.add("hidden"); }

  var wheelDragging = false;
  function wheelPick(e) {
    var rect = popWheel.getBoundingClientRect(), r = rect.width / 2;
    var dx = e.clientX - rect.left - r, dy = e.clientY - rect.top - r;
    HSV.h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    HSV.s = Math.min(1, Math.sqrt(dx * dx + dy * dy) / r);
    if (HSV.v === 0) HSV.v = 1;
    popApply();
  }
  popWheel.addEventListener("mousedown", function (e) {
    e.preventDefault();
    wheelDragging = true;
    wheelPick(e);
  });
  window.addEventListener("mousemove", function (e) { if (wheelDragging) wheelPick(e); });
  window.addEventListener("mouseup", function () { wheelDragging = false; });

  popVal.addEventListener("input", function () {
    HSV.v = parseInt(popVal.value) / 100;
    popApply();
  });
  popHex.addEventListener("change", function () {
    var m = popHex.value.trim().match(/^#?([0-9a-f]{6})$/i);
    if (!m) { syncPopControls(); return; }
    HSV = hexToHsv("#" + m[1].toLowerCase());
    popApply();
  });
  var swatchWrap = document.getElementById("cp-swatches");
  PRESETS.forEach(function (hex) {
    var b = document.createElement("button");
    b.className = "cp-swatch";
    b.style.background = hex;
    b.title = hex.toUpperCase();
    b.addEventListener("click", function () { HSV = hexToHsv(hex); popApply(); });
    swatchWrap.appendChild(b);
  });
  document.getElementById("cp-off").addEventListener("click", function () {
    HSV.v = 0;
    popApply();
  });
  document.getElementById("cp-close").addEventListener("click", closePop);

  // ══════════════════════════════════════
  //  Timeline
  // ══════════════════════════════════════
  var TL = { headerH: 24, rowH: 48, labelW: 80, pxPerMs: 0.15 };
  function tlX(t) { return TL.labelW + t * TL.pxPerMs; }
  function tlTime(x) { return Math.max(0, Math.min(S.duration, (x - TL.labelW) / TL.pxPerMs)); }
  function sceneEnd(i) { return i + 1 < S.scenes.length ? S.scenes[i + 1].time : S.duration; }

  function ledsInChainOrder() {
    return Object.keys(S.leds).map(function (k) { return S.leds[k]; }).sort(function (a, b) {
      if ((a.address >= 0) !== (b.address >= 0)) return a.address >= 0 ? -1 : 1;
      return a.address !== b.address ? a.address - b.address : a.id - b.id;
    });
  }

  function renderTimeline() {
    var scroll = document.getElementById("timeline-scroll");
    var w = Math.max(200, scroll.clientWidth);
    var h = Math.max(TL.headerH + TL.rowH + 8, scroll.clientHeight - 2);
    TL.pxPerMs = Math.max(0.02, (w - TL.labelW - 30) / S.duration);
    tlCanvas.width = w; tlCanvas.height = h;
    var c = tlCtx;
    c.clearRect(0, 0, w, h);

    // ruler
    c.fillStyle = "#2d2d2d";
    c.fillRect(0, 0, w, TL.headerH);
    var steps = [100, 250, 500, 1000, 2000, 5000, 10000, 30000];
    var step = steps[steps.length - 1];
    for (var s = 0; s < steps.length; s++) { if (steps[s] * TL.pxPerMs >= 60) { step = steps[s]; break; } }
    c.fillStyle = "#666";
    c.font = "10px system-ui";
    for (var t = 0; t <= S.duration; t += step) {
      var x = tlX(t);
      c.fillRect(x, TL.headerH - 6, 1, 6);
      c.fillText(formatTime(t), x + 3, TL.headerH - 8);
    }

    // scene row
    var top = TL.headerH, rowY = top + 4, rowH = TL.rowH - 8;
    c.fillStyle = "#262626";
    c.fillRect(0, top, w, TL.rowH);
    c.fillStyle = "#8a8a8a";
    c.font = "600 11px system-ui";
    c.fillText("Scenes", 10, top + TL.rowH / 2 + 4);
    c.fillStyle = "#1e1e1e";
    c.fillRect(TL.labelW - 1, top, 1, TL.rowH);

    var chain = ledsInChainOrder();
    S.scenes.forEach(function (sc, i) {
      var x0 = tlX(sc.time), x1 = Math.max(x0 + 4, tlX(sceneEnd(i)) - 1);
      var active = i === S.activeScene;
      c.fillStyle = active ? "#3f5468" : "#363d45";
      c.fillRect(x0, rowY, x1 - x0, rowH);
      c.save();
      c.beginPath(); c.rect(x0, rowY, x1 - x0, rowH); c.clip();
      // fade-in ramp
      var fw = Math.min(sc.fade * TL.pxPerMs, x1 - x0);
      if (fw > 1) {
        c.fillStyle = "rgba(0,0,0,.28)";
        c.beginPath(); c.moveTo(x0, rowY); c.lineTo(x0 + fw, rowY); c.lineTo(x0, rowY + rowH); c.fill();
        c.strokeStyle = "rgba(255,255,255,.3)"; c.lineWidth = 1;
        c.beginPath(); c.moveTo(x0, rowY + rowH); c.lineTo(x0 + fw, rowY); c.stroke();
      }
      c.fillStyle = "#e0e0e0";
      c.font = "600 11px system-ui";
      c.fillText(sc.name, x0 + 6, rowY + 14);
      // LED color strip in chain order
      var max = Math.floor((x1 - x0 - 10) / 7);
      for (var j = 0; j < chain.length && j < max; j++) {
        var col = sc.colors[chain[j].id] || "#000000";
        c.fillStyle = col;
        c.fillRect(x0 + 6 + j * 7, rowY + rowH - 12, 6, 6);
        if (col === "#000000") {
          c.strokeStyle = "rgba(255,255,255,.18)"; c.lineWidth = 1;
          c.strokeRect(x0 + 6.5 + j * 7, rowY + rowH - 11.5, 5, 5);
        }
      }
      c.restore();
      c.strokeStyle = active ? "#2d9cdb" : "#4a525c";
      c.lineWidth = 1;
      c.strokeRect(x0 + 0.5, rowY + 0.5, x1 - x0 - 1, rowH - 1);
    });

    if (!S.scenes.length) {
      c.fillStyle = "#555";
      c.font = "11px system-ui";
      c.fillText("No scenes yet — click a node to color it, or press + Scene", TL.labelW + 12, top + TL.rowH / 2 + 4);
    }

    // playhead
    var px = tlX(S.playhead);
    c.strokeStyle = "#2d9cdb"; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(px, 0); c.lineTo(px, h); c.stroke();
    c.fillStyle = "#2d9cdb"; c.beginPath();
    c.moveTo(px - 5, 0); c.lineTo(px + 5, 0); c.lineTo(px, 7); c.fill();
    timeEl.textContent = formatTime(S.playhead) + " / " + formatTime(S.duration);
  }

  function formatTime(ms) { return (ms / 1000).toFixed(2) + "s"; }

  tlCanvas.addEventListener("mousedown", function (e) {
    var rect = tlCanvas.getBoundingClientRect();
    var mx = e.clientX - rect.left, my = e.clientY - rect.top;
    if (mx < TL.labelW) return;
    var t = tlTime(mx);
    var i = sceneIndexAt(t);
    if (my >= TL.headerH && my <= TL.headerH + TL.rowH && i >= 0) {
      S.dragScene = S.scenes[i];
      S.dragGrab = t - S.dragScene.time;
      goToScene(i);
      S.dragging = true; S.dragMode = "sceneDrag";
      return;
    }
    setPlayhead(t);
    S.dragging = true; S.dragMode = "playhead";
  });
  window.addEventListener("mousemove", function (e) {
    if (!S.dragging || (S.dragMode !== "playhead" && S.dragMode !== "sceneDrag")) return;
    var rect = tlCanvas.getBoundingClientRect();
    var t = tlTime(e.clientX - rect.left);
    if (S.dragMode === "playhead") { setPlayhead(t); return; }
    var sc = S.dragScene;
    sc.time = Math.max(0, Math.min(S.duration - 10, Math.round((t - S.dragGrab) / 10) * 10));
    sortScenes();
    S.playhead = viewTime(S.scenes.indexOf(sc));
    renderSceneList();
    renderTimeline();
    render();
  });

  // ══════════════════════════════════════
  //  Playback
  // ══════════════════════════════════════
  var playIcon = document.getElementById("play-icon");
  var pauseIcon = document.getElementById("pause-icon");
  document.getElementById("btn-play").addEventListener("click", function () {
    if (S.scenes.length === 0) { alert("Add a scene first."); return; }
    S.playing = !S.playing;
    playIcon.classList.toggle("hidden", S.playing);
    pauseIcon.classList.toggle("hidden", !S.playing);
    if (S.playing) {
      if (S.playhead >= S.duration) S.playhead = 0;
      S.loopCount = 0;
      S.startTime = performance.now() - S.playhead;
      requestAnimationFrame(tick);
    }
  });
  document.getElementById("btn-stop").addEventListener("click", function () {
    S.playing = false; S.loopCount = 0;
    playIcon.classList.remove("hidden"); pauseIcon.classList.add("hidden");
    setPlayhead(0);
  });
  function tick(now) {
    if (!S.playing) return;
    S.playhead = now - S.startTime;
    if (S.playhead >= S.duration) {
      if (S.loop) { S.playhead %= S.duration; S.startTime = now - S.playhead; S.loopCount++; }
      else { S.playhead = S.duration; S.playing = false; playIcon.classList.remove("hidden"); pauseIcon.classList.add("hidden"); }
    }
    syncActiveScene();
    render(); renderTimeline();
    if (S.playing) requestAnimationFrame(tick);
  }

  // ══════════════════════════════════════
  //  File I/O
  // ══════════════════════════════════════
  document.getElementById("btn-new").addEventListener("click", function () {
    if (!confirm("Start a new project?")) return;
    S.leds = {}; S.nextId = 0; S.selected = {}; S.zones = []; S.activeZone = -1;
    S.scenes = []; S.activeScene = -1; S.nextScene = 1; S.playhead = 0; S.playing = false;
    closePop();
    countLeds(); updateSelCount(); render(); renderSceneList(); renderSceneProps(); renderTimeline();
  });

  document.getElementById("btn-export").addEventListener("click", function () {
    var ledList = [];
    Object.keys(S.leds).forEach(function (id) {
      var l = S.leds[id];
      ledList.push({ id: l.id, x: Math.round(l.x * 10) / 10, y: Math.round(l.y * 10) / 10, address: l.address, zone: l.zone });
    });
    ledList.sort(function (a, b) { return a.id - b.id; });
    var data = {
      version: 3,
      layout: { nodeRadius: S.nodeR, leds: ledList },
      zones: S.zones.map(function (z) { return { name: z.name }; }),
      duration: S.duration,
      loop: S.loop,
      scenes: S.scenes.map(function (sc) {
        var colors = {};
        Object.keys(sc.colors).forEach(function (id) { if (S.leds[id]) colors[id] = sc.colors[id]; });
        return { name: sc.name, time: sc.time, fade: sc.fade, easing: sc.easing, colors: colors };
      })
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "animation.json";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById("file-input").addEventListener("change", function (e) {
    var file = e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try { loadProject(JSON.parse(reader.result)); }
      catch (err) { alert("Invalid file: " + err.message); }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  function loadProject(data) {
    S.leds = {}; S.nextId = 0;
    if (data.layout) {
      if (data.layout.nodeRadius) S.nodeR = data.layout.nodeRadius;
      (data.layout.leds || []).forEach(function (l) {
        S.leds[l.id] = { id: l.id, x: l.x, y: l.y, address: l.address != null ? l.address : -1, zone: l.zone || "" };
        if (l.id >= S.nextId) S.nextId = l.id + 1;
      });
    }
    S.zones = (data.zones || []).map(function (z) { return { name: z.name }; });
    S.activeZone = S.zones.length > 0 ? 0 : -1;
    S.duration = data.duration || 2000;
    S.loop = data.loop !== false;
    durInput.value = S.duration; loopInput.checked = S.loop;
    S.scenes = (data.scenes || []).map(function (sc) {
      return { name: sc.name, time: sc.time || 0, fade: sc.fade || 0, easing: sc.easing || "easeInOut", colors: sc.colors || {} };
    });
    S.scenes.sort(function (a, b) { return a.time - b.time; });
    S.nextScene = S.scenes.length + 1;
    S.activeScene = -1; S.selected = {}; S.playhead = 0; S.playing = false;
    fitView();
    countLeds();
    setMode(S.scenes.length ? "animate" : "layout");
  }

  function fitView() {
    var ids = Object.keys(S.leds);
    if (ids.length === 0) return;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    ids.forEach(function (id) {
      var l = S.leds[id];
      if (l.x < minX) minX = l.x; if (l.x > maxX) maxX = l.x;
      if (l.y < minY) minY = l.y; if (l.y > maxY) maxY = l.y;
    });
    var pad = S.nodeR * 4;
    var cw = mainCanvas.width, ch = mainCanvas.height;
    var rangeX = (maxX - minX) + pad * 2;
    var rangeY = (maxY - minY) + pad * 2;
    S.zoom = Math.min(cw / rangeX, ch / rangeY, 3);
    S.viewX = minX - pad - (cw / S.zoom - rangeX) / 2;
    S.viewY = minY - pad - (ch / S.zoom - rangeY) / 2;
    updateZoom();
  }

  // ══════════════════════════════════════
  //  Zone management
  // ══════════════════════════════════════
  function renderZoneList() {
    var list = document.getElementById("zone-list");
    if (!list) return;
    list.innerHTML = "";
    S.zones.forEach(function (z, i) {
      var item = document.createElement("div");
      item.className = "zone-item" + (i === S.activeZone ? " active" : "");
      var swatch = document.createElement("span");
      swatch.className = "zone-swatch";
      swatch.style.background = S.zoneColors[i % S.zoneColors.length];
      var name = document.createElement("span");
      name.textContent = z.name; name.style.flex = "1";
      var count = document.createElement("span");
      count.style.cssText = "opacity:.5;font-size:11px";
      var n = 0;
      Object.keys(S.leds).forEach(function (k) { if (S.leds[k].zone === z.name) n++; });
      count.textContent = n + " LEDs";
      var del = document.createElement("button");
      del.textContent = "x";
      del.style.cssText = "background:none;border:none;color:#d4453a;cursor:pointer;padding:0 4px;font-size:11px";
      del.addEventListener("click", function (ev) {
        ev.stopPropagation();
        Object.keys(S.leds).forEach(function (k) { if (S.leds[k].zone === z.name) S.leds[k].zone = ""; });
        S.zones.splice(i, 1);
        if (S.activeZone >= S.zones.length) S.activeZone = S.zones.length - 1;
        renderZoneList(); render();
      });
      item.appendChild(swatch); item.appendChild(name); item.appendChild(count); item.appendChild(del);
      item.addEventListener("click", function () { S.activeZone = i; renderZoneList(); });
      list.appendChild(item);
    });
  }

  var addZoneBtn = document.getElementById("btn-add-zone");
  var zoneNameInput = document.getElementById("zone-name");
  if (addZoneBtn) {
    addZoneBtn.addEventListener("click", function () {
      var name = zoneNameInput.value.trim();
      if (!name) return;
      for (var i = 0; i < S.zones.length; i++) { if (S.zones[i].name === name) return; }
      S.zones.push({ name: name });
      S.activeZone = S.zones.length - 1;
      zoneNameInput.value = "";
      renderZoneList();
    });
  }
  var assignZoneBtn = document.getElementById("btn-assign-zone");
  if (assignZoneBtn) {
    assignZoneBtn.addEventListener("click", function () {
      if (S.activeZone < 0 || S.activeZone >= S.zones.length) return;
      var zn = S.zones[S.activeZone].name;
      Object.keys(S.leds).forEach(function (k) {
        if (S.selected[S.leds[k].id]) S.leds[k].zone = zn;
      });
      renderZoneList(); render();
    });
  }

  // ══════════════════════════════════════
  //  WebSerial
  // ══════════════════════════════════════
  function updateSerialUI() {
    var btn = document.getElementById("btn-serial-connect");
    var status = document.getElementById("serial-status");
    if (!btn || !status) return;
    if (S.serialConnected) {
      btn.textContent = "Disconnect"; btn.style.background = "#d4453a";
      status.textContent = "Connected — " + S.serialLedCount + " LEDs"; status.style.color = "#59b84c";
    } else {
      btn.textContent = "Connect via USB"; btn.style.background = "";
      status.textContent = "Not connected"; status.style.color = "#888";
    }
  }
  async function serialConnect() {
    if (S.serialConnected) {
      try {
        if (S.serialWriter) { S.serialWriter.releaseLock(); S.serialWriter = null; }
        if (S.serialPort) { await S.serialPort.close(); S.serialPort = null; }
      } catch (e) {}
      S.serialConnected = false; updateSerialUI(); return;
    }
    if (!("serial" in navigator)) { alert("WebSerial not supported. Use Chrome or Edge."); return; }
    try {
      S.serialPort = await navigator.serial.requestPort();
      await S.serialPort.open({ baudRate: 115200 });
      S.serialWriter = S.serialPort.writable.getWriter();
      S.serialConnected = true;
      await serialSend("COUNT\n");
      await serialReadResponse(function (line) {
        var m = line.match(/^COUNT:(\d+)/);
        if (m) S.serialLedCount = parseInt(m[1]);
      });
      updateSerialUI();
    } catch (e) { S.serialConnected = false; updateSerialUI(); }
  }
  async function serialSend(msg) {
    if (!S.serialWriter) return;
    await S.serialWriter.write(new TextEncoder().encode(msg));
  }
  async function serialReadResponse(handler) {
    if (!S.serialPort || !S.serialPort.readable) return;
    var decoder = new TextDecoder(), reader = S.serialPort.readable.getReader(), buf = "";
    try {
      var to = setTimeout(function () { reader.cancel(); }, 2000);
      while (true) {
        var r = await reader.read();
        if (r.done) break;
        buf += decoder.decode(r.value, { stream: true });
        var lines = buf.split("\n"); buf = lines.pop();
        lines.forEach(function (l) { handler(l.trim()); });
      }
      clearTimeout(to);
    } catch (e) {}
    reader.releaseLock();
  }
  var serialBtn = document.getElementById("btn-serial-connect");
  if (serialBtn) serialBtn.addEventListener("click", serialConnect);

  // Quick Number
  var quickNumBtn = document.getElementById("btn-quick-number");
  if (quickNumBtn) {
    quickNumBtn.addEventListener("click", function () {
      var start = parseInt(document.getElementById("quick-start").value) || 0;
      var arr = [];
      Object.keys(S.leds).forEach(function (k) {
        if (S.selected[S.leds[k].id]) arr.push(S.leds[k]);
      });
      if (arr.length === 0) { alert("Select LEDs first"); return; }
      arr.sort(function (a, b) { return a.y !== b.y ? a.y - b.y : a.x - b.x; });
      arr.forEach(function (led, i) { led.address = start + i; });
      render();
    });
  }

  // Identify
  var identifyBtn = document.getElementById("btn-identify");
  if (identifyBtn) {
    identifyBtn.addEventListener("click", async function () {
      var addr = parseInt(document.getElementById("identify-addr").value) || 0;
      if (!S.serialConnected) { alert("Connect ESP32 first"); return; }
      await serialSend("IDENTIFY:" + addr + "\n");
    });
  }
  var allOffBtn = document.getElementById("btn-all-off");
  if (allOffBtn) allOffBtn.addEventListener("click", async function () { if (S.serialConnected) await serialSend("OFF\n"); });

  // Scan & Place
  var scanBtn = document.getElementById("btn-start-scan");
  var scanSkipBtn = document.getElementById("btn-scan-skip");
  var scanStopBtn = document.getElementById("btn-scan-stop");
  var scanStatusEl = document.getElementById("scan-current");

  if (scanBtn) scanBtn.addEventListener("click", async function () {
    if (!S.serialConnected) { alert("Connect ESP32 first"); return; }
    S.scanning = true; S.scanAddr = 0; updateScanUI();
    await serialSend("IDENTIFY:" + S.scanAddr + "\n"); render();
  });
  if (scanSkipBtn) scanSkipBtn.addEventListener("click", async function () {
    if (!S.scanning) return;
    S.scanAddr++;
    if (S.scanAddr >= S.serialLedCount && S.serialLedCount > 0) {
      S.scanning = false; updateScanUI(); await serialSend("OFF\n"); render(); return;
    }
    updateScanUI(); await serialSend("IDENTIFY:" + S.scanAddr + "\n"); render();
  });
  if (scanStopBtn) scanStopBtn.addEventListener("click", async function () {
    S.scanning = false; updateScanUI();
    if (S.serialConnected) await serialSend("OFF\n"); render();
  });
  function updateScanUI() {
    if (scanStatusEl) scanStatusEl.textContent = S.scanAddr;
    var sd = document.getElementById("scan-status");
    if (sd) sd.classList.toggle("hidden", !S.scanning);
    if (scanBtn) scanBtn.classList.toggle("hidden", S.scanning);
  }
  var showAddrCheck = document.getElementById("show-addresses");
  if (showAddrCheck) {
    showAddrCheck.checked = S.showAddresses;
    showAddrCheck.addEventListener("change", function () { S.showAddresses = this.checked; render(); });
  }

  // ══════════════════════════════════════
  //  Keyboard shortcuts
  // ══════════════════════════════════════
  document.addEventListener("keydown", function (e) {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if (e.key === " ") { e.preventDefault(); document.getElementById("btn-play").click(); }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (S.mode === "layout") { document.getElementById("btn-delete-sel").click(); }
    }
    if (e.key === "a" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      S.selected = {};
      Object.keys(S.leds).forEach(function (k) { S.selected[S.leds[k].id] = true; });
      updateSelCount();
      render();
    }
    if (e.key === "v" || e.key === "V") { document.getElementById("tool-select").click(); }
    if (e.key === "a" && !e.ctrlKey && !e.metaKey && S.mode === "layout") { document.getElementById("tool-add").click(); }
    if (e.key === "l" || e.key === "L") { document.getElementById("tool-line").click(); }
    if (e.key === "c" && !e.ctrlKey && !e.metaKey) { document.getElementById("tool-arc").click(); }
    if (e.key === "f" && !e.ctrlKey && !e.metaKey) { fitView(); render(); }
    if (e.key === "Escape") { S.lineStart = null; closePop(); render(); }
  });

  // ══════════════════════════════════════
  //  Init
  // ══════════════════════════════════════
  document.getElementById("timeline-area").classList.add("hidden");
  document.getElementById("prop-animate").classList.add("hidden");
  document.getElementById("prop-map").classList.add("hidden");
  resizeCanvases();
  countLeds();
  drawEasingPreview();
  renderSceneList();
  renderSceneProps();
  updateZoom();

  new ResizeObserver(resizeCanvases).observe(container);
  window.addEventListener("resize", function () {
    if (S.mode === "animate") renderTimeline();
  });
})();
