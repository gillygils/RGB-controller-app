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
    tracks: [],
    activeTrack: -1,
    activeKF: -1,
    duration: 2000,
    loop: true,
    playing: false,
    playhead: 0,
    startTime: 0,
    color: "#ff0000",
    easing: "easeInOut",
    // drag
    dragging: false,
    dragMode: null,    // "move", "boxSelect", "pan", "playhead", "kfDrag"
    dragStart: null,
    dragOffset: {},    // id -> {dx, dy} offsets for multi-drag
    boxStart: null,
    boxEnd: null,
    // colors
    trackColors: ["#2d9cdb","#e8912d","#59b84c","#d4453a","#9b59b6","#e6c833","#e06090","#3dc8a0"],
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
  var colorInput = document.getElementById("prop-color");
  var colorHexEl = document.getElementById("prop-color-hex");
  var easingInput = document.getElementById("prop-easing");
  var durInput   = document.getElementById("anim-duration");
  var loopInput  = document.getElementById("anim-loop");
  var trackListEl = document.getElementById("track-list");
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

  function getLedColor(id) {
    var t = S.playhead;
    var color = "#383838";
    for (var i = 0; i < S.tracks.length; i++) {
      var tr = S.tracks[i];
      if (tr.ledIds.indexOf(id) < 0) continue;
      if (tr.keyframes.length === 0) continue;
      var kfs = tr.keyframes;
      if (t <= kfs[0].time) { color = kfs[0].color; continue; }
      if (t >= kfs[kfs.length - 1].time) { color = kfs[kfs.length - 1].color; continue; }
      for (var j = 0; j < kfs.length - 1; j++) {
        if (t >= kfs[j].time && t <= kfs[j + 1].time) {
          var span = kfs[j + 1].time - kfs[j].time;
          var local = span > 0 ? (t - kfs[j].time) / span : 0;
          var eased = (EASE[kfs[j].easing] || EASE.linear)(local);
          color = lerpColor(kfs[j].color, kfs[j + 1].color, eased);
          break;
        }
      }
    }
    return color;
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
      if (S.mode === "animate" && c !== "#383838") {
        mainCtx.shadowColor = c;
        mainCtx.shadowBlur = 12 * S.zoom;
      }

      mainCtx.fillStyle = c;
      mainCtx.beginPath();
      mainCtx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      mainCtx.fill();
      mainCtx.shadowBlur = 0;

      // border
      mainCtx.strokeStyle = S.selected[led.id] ? "#2d9cdb" : "rgba(255,255,255,.1)";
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
        syncTrackToSelection();
        render();
        return;
      }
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
      if (S.mode === "animate") syncTrackToSelection();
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
      // remove from tracks
      S.tracks.forEach(function (tr) {
        var idx = tr.ledIds.indexOf(parseInt(id));
        if (idx >= 0) tr.ledIds.splice(idx, 1);
      });
      delete S.leds[id];
    });
    S.selected = {};
    countLeds();
    updateSelCount();
    render();
    renderTrackList();
  });

  // ══════════════════════════════════════
  //  Mode switching
  // ══════════════════════════════════════
  var modeBtns = document.querySelectorAll(".mode-btn");
  modeBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      S.mode = btn.dataset.mode;
      modeBtns.forEach(function (b) { b.classList.toggle("active", b === btn); });
      document.getElementById("layout-tools").classList.toggle("hidden", S.mode !== "layout");
      document.getElementById("prop-layout").classList.toggle("hidden", S.mode !== "layout");
      document.getElementById("prop-animate").classList.toggle("hidden", S.mode !== "animate");
      document.getElementById("prop-map").classList.toggle("hidden", S.mode !== "map");
      document.getElementById("timeline-area").classList.toggle("hidden", S.mode !== "animate");
      S.selected = {};
      S.lineStart = null;
      if (S.mode === "map") renderZoneList();
      updateSelCount();
      if (S.mode === "animate") syncTrackToSelection();
      render();
    });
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
  //  Properties — Color, Easing, Duration
  // ══════════════════════════════════════
  colorInput.addEventListener("input", function () {
    S.color = colorInput.value;
    colorHexEl.textContent = S.color.toUpperCase();
    if (S.mode !== "animate") return;
    var ids = selectedIds();
    if (!ids.length) return;
    if (S.activeTrack < 0 || !sameSet(S.tracks[S.activeTrack].ledIds, ids)) findTrackForSelection();
    if (S.activeTrack < 0) {
      S.tracks.push({ name: "Track " + (S.tracks.length + 1), ledIds: ids, keyframes: [] });
      S.activeTrack = S.tracks.length - 1;
    }
    var tr = S.tracks[S.activeTrack];
    S.activeKF = kfAtPlayhead(tr);
    if (S.activeKF < 0) {
      var kf = { time: Math.round(S.playhead), color: S.color, easing: S.easing };
      tr.keyframes.push(kf);
      tr.keyframes.sort(function (a, b) { return a.time - b.time; });
      S.activeKF = tr.keyframes.indexOf(kf);
    }
    tr.keyframes[S.activeKF].color = S.color;
    renderTrackList();
    renderTimeline();
    render();
  });
  easingInput.addEventListener("change", function () {
    S.easing = easingInput.value;
    drawEasingPreview();
    if (S.activeTrack >= 0 && S.activeKF >= 0) {
      S.tracks[S.activeTrack].keyframes[S.activeKF].easing = S.easing;
      renderTimeline();
    }
  });
  durInput.addEventListener("change", function () {
    S.duration = Math.max(100, parseInt(durInput.value) || 2000);
    timeEl.textContent = formatTime(S.playhead) + " / " + formatTime(S.duration);
    renderTimeline();
  });
  loopInput.addEventListener("change", function () { S.loop = loopInput.checked; });

  function drawEasingPreview() {
    var c = easingPreview.getContext("2d");
    var w = easingPreview.width, h = easingPreview.height;
    c.clearRect(0, 0, w, h);
    var fn = EASE[S.easing] || EASE.linear;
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
  //  Tracks
  // ══════════════════════════════════════
  function selectedIds() { return Object.keys(S.selected).map(Number); }
  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (b.indexOf(a[i]) < 0) return false;
    return true;
  }
  function kfAtPlayhead(tr) {
    for (var i = 0; i < tr.keyframes.length; i++) {
      if (Math.abs(tr.keyframes[i].time - S.playhead) < 20) return i;
    }
    return -1;
  }
  // Later tracks win when rendering, so search from the end.
  function findTrackForSelection() {
    var ids = selectedIds();
    S.activeTrack = -1; S.activeKF = -1;
    if (!ids.length) return;
    for (var i = S.tracks.length - 1; i >= 0; i--) {
      if (sameSet(S.tracks[i].ledIds, ids)) {
        S.activeTrack = i;
        S.activeKF = kfAtPlayhead(S.tracks[i]);
        return;
      }
    }
  }
  function loadKF(kf) {
    S.color = kf.color; colorInput.value = kf.color; colorHexEl.textContent = kf.color.toUpperCase();
    S.easing = kf.easing; easingInput.value = kf.easing; drawEasingPreview();
  }
  function syncTrackToSelection() {
    findTrackForSelection();
    if (S.activeKF >= 0) loadKF(S.tracks[S.activeTrack].keyframes[S.activeKF]);
    renderTrackList();
    renderTimeline();
  }
  document.getElementById("btn-new-track").addEventListener("click", function () {
    var ids = Object.keys(S.selected).map(Number);
    if (ids.length === 0) { alert("Select LEDs first."); return; }
    var name = prompt("Track name:", "Track " + (S.tracks.length + 1));
    if (!name) return;
    S.tracks.push({
      name: name, ledIds: ids,
      keyframes: [
        { time: 0, color: S.color, easing: S.easing },
        { time: S.duration, color: S.color, easing: S.easing }
      ]
    });
    S.activeTrack = S.tracks.length - 1;
    S.activeKF = 0;
    renderTrackList();
    renderTimeline();
    render();
  });

  function renderTrackList() {
    trackListEl.innerHTML = "";
    S.tracks.forEach(function (tr, i) {
      var item = document.createElement("div");
      item.className = "track-item" + (i === S.activeTrack ? " active" : "");
      var tc = S.trackColors[i % S.trackColors.length];
      item.innerHTML =
        '<span class="track-color" style="background:' + tc + '"></span>' +
        '<span class="track-name">' + tr.name + '</span>' +
        '<span class="track-leds">' + tr.ledIds.length + '</span>' +
        '<button class="track-del" title="Delete">&times;</button>';
      item.addEventListener("click", function (ev) {
        if (ev.target.classList.contains("track-del")) {
          S.tracks.splice(i, 1);
          if (S.activeTrack >= S.tracks.length) S.activeTrack = S.tracks.length - 1;
          S.activeKF = -1;
          renderTrackList(); renderTimeline(); render();
          return;
        }
        S.activeTrack = i; S.activeKF = -1;
        S.selected = {};
        tr.ledIds.forEach(function (id) { S.selected[id] = true; });
        updateSelCount();
        renderTrackList(); renderTimeline(); render();
      });
      trackListEl.appendChild(item);
    });
  }

  // ══════════════════════════════════════
  //  Timeline
  // ══════════════════════════════════════
  var TL = { trackH: 28, headerH: 24, labelW: 100, pxPerMs: 0.15, kfR: 6 };
  function tlWidth() { return TL.labelW + S.duration * TL.pxPerMs + 40; }
  function tlHeight() { return TL.headerH + S.tracks.length * TL.trackH + 20; }

  function renderTimeline() {
    var w = Math.max(tlWidth(), document.getElementById("timeline-scroll").clientWidth);
    var h = Math.max(tlHeight(), document.getElementById("timeline-scroll").clientHeight - 2);
    tlCanvas.width = w; tlCanvas.height = h;
    tlCtx.clearRect(0, 0, w, h);

    tlCtx.fillStyle = "#2d2d2d";
    tlCtx.fillRect(0, 0, w, TL.headerH);
    tlCtx.fillStyle = "#666";
    tlCtx.font = "10px system-ui";
    var step = S.duration > 10000 ? 2000 : S.duration > 5000 ? 1000 : 500;
    for (var t = 0; t <= S.duration; t += step) {
      var x = TL.labelW + t * TL.pxPerMs;
      tlCtx.fillRect(x, TL.headerH - 6, 1, 6);
      tlCtx.fillText(formatTime(t), x + 3, TL.headerH - 4);
    }

    for (var i = 0; i < S.tracks.length; i++) {
      var tr = S.tracks[i];
      var ty = TL.headerH + i * TL.trackH;
      var tc = S.trackColors[i % S.trackColors.length];
      tlCtx.fillStyle = i === S.activeTrack ? "rgba(45,156,219,.08)" : (i % 2 ? "#262626" : "transparent");
      tlCtx.fillRect(0, ty, w, TL.trackH);
      tlCtx.fillStyle = i === S.activeTrack ? "#2d9cdb" : "#8a8a8a";
      tlCtx.font = "bold 11px system-ui";
      tlCtx.fillText(tr.name, 8, ty + TL.trackH / 2 + 4);

      if (tr.keyframes.length > 1) {
        tlCtx.strokeStyle = tc; tlCtx.globalAlpha = 0.3; tlCtx.lineWidth = 2;
        tlCtx.beginPath();
        tr.keyframes.forEach(function (kf, j) {
          var kx = TL.labelW + kf.time * TL.pxPerMs;
          if (j === 0) tlCtx.moveTo(kx, ty + TL.trackH / 2);
          else tlCtx.lineTo(kx, ty + TL.trackH / 2);
        });
        tlCtx.stroke(); tlCtx.globalAlpha = 1;
      }

      tr.keyframes.forEach(function (kf, j) {
        var kx = TL.labelW + kf.time * TL.pxPerMs;
        var ky = ty + TL.trackH / 2;
        tlCtx.save(); tlCtx.translate(kx, ky); tlCtx.rotate(Math.PI / 4);
        tlCtx.fillStyle = kf.color;
        tlCtx.fillRect(-TL.kfR / 2, -TL.kfR / 2, TL.kfR, TL.kfR);
        if (i === S.activeTrack && j === S.activeKF) {
          tlCtx.strokeStyle = "#fff"; tlCtx.lineWidth = 2;
          tlCtx.strokeRect(-TL.kfR / 2 - 2, -TL.kfR / 2 - 2, TL.kfR + 4, TL.kfR + 4);
        }
        tlCtx.restore();
      });
    }

    var px = TL.labelW + S.playhead * TL.pxPerMs;
    tlCtx.strokeStyle = "#2d9cdb"; tlCtx.lineWidth = 1.5;
    tlCtx.beginPath(); tlCtx.moveTo(px, 0); tlCtx.lineTo(px, h); tlCtx.stroke();
    tlCtx.fillStyle = "#2d9cdb"; tlCtx.beginPath();
    tlCtx.moveTo(px - 5, 0); tlCtx.lineTo(px + 5, 0); tlCtx.lineTo(px, 7); tlCtx.fill();
    timeEl.textContent = formatTime(S.playhead) + " / " + formatTime(S.duration);
  }

  function formatTime(ms) { return (ms / 1000).toFixed(2) + "s"; }

  // Timeline mouse
  tlCanvas.addEventListener("mousedown", function (e) {
    var rect = tlCanvas.getBoundingClientRect();
    var mx = e.clientX - rect.left, my = e.clientY - rect.top;
    for (var i = 0; i < S.tracks.length; i++) {
      var ty = TL.headerH + i * TL.trackH;
      var kfs = S.tracks[i].keyframes;
      for (var j = kfs.length - 1; j >= 0; j--) {
        var kx = TL.labelW + kfs[j].time * TL.pxPerMs;
        if (Math.abs(mx - kx) < 8 && Math.abs(my - (ty + TL.trackH / 2)) < 10) {
          S.activeTrack = i; S.activeKF = j;
          S.playhead = kfs[j].time;
          loadKF(kfs[j]);
          renderTrackList(); renderTimeline();
          S.selected = {};
          S.tracks[i].ledIds.forEach(function (id) { S.selected[id] = true; });
          updateSelCount(); render();
          S.dragging = true; S.dragMode = "kfDrag";
          return;
        }
      }
    }
    if (mx >= TL.labelW) {
      S.playhead = Math.max(0, Math.min(S.duration, (mx - TL.labelW) / TL.pxPerMs));
      if (S.activeTrack >= 0) S.activeKF = kfAtPlayhead(S.tracks[S.activeTrack]);
      S.dragging = true; S.dragMode = "playhead";
      renderTimeline(); render();
    }
  });
  tlCanvas.addEventListener("mousemove", function (e) {
    if (!S.dragging) return;
    var rect = tlCanvas.getBoundingClientRect();
    var mx = e.clientX - rect.left;
    var newTime = Math.max(0, Math.min(S.duration, (mx - TL.labelW) / TL.pxPerMs));
    if (S.dragMode === "playhead") {
      S.playhead = newTime;
      if (S.activeTrack >= 0) S.activeKF = kfAtPlayhead(S.tracks[S.activeTrack]);
      renderTimeline(); render();
    }
    else if (S.dragMode === "kfDrag" && S.activeTrack >= 0 && S.activeKF >= 0) {
      var kf = S.tracks[S.activeTrack].keyframes[S.activeKF];
      kf.time = Math.round(newTime / 10) * 10;
      S.playhead = kf.time;
      render();
      S.tracks[S.activeTrack].keyframes.sort(function (a, b) { return a.time - b.time; });
      S.activeKF = S.tracks[S.activeTrack].keyframes.indexOf(kf);
      renderTimeline();
    }
  });
  tlCanvas.addEventListener("mouseup", function () { S.dragging = false; S.dragMode = null; });

  // Keyframe add/delete
  document.getElementById("btn-add-kf").addEventListener("click", function () {
    if (S.activeTrack < 0) { alert("Select a track first."); return; }
    var tr = S.tracks[S.activeTrack];
    for (var i = 0; i < tr.keyframes.length; i++) {
      if (Math.abs(tr.keyframes[i].time - S.playhead) < 20) {
        tr.keyframes[i].color = S.color; tr.keyframes[i].easing = S.easing;
        S.activeKF = i; renderTimeline(); render(); return;
      }
    }
    var kf = { time: Math.round(S.playhead), color: S.color, easing: S.easing };
    tr.keyframes.push(kf);
    tr.keyframes.sort(function (a, b) { return a.time - b.time; });
    S.activeKF = tr.keyframes.indexOf(kf);
    renderTimeline(); render();
  });
  document.getElementById("btn-del-kf").addEventListener("click", function () {
    if (S.activeTrack < 0 || S.activeKF < 0) return;
    var tr = S.tracks[S.activeTrack];
    if (tr.keyframes.length <= 1) { alert("Need at least one keyframe."); return; }
    tr.keyframes.splice(S.activeKF, 1);
    S.activeKF = Math.min(S.activeKF, tr.keyframes.length - 1);
    renderTimeline(); render();
  });

  // ══════════════════════════════════════
  //  Playback
  // ══════════════════════════════════════
  var playIcon = document.getElementById("play-icon");
  var pauseIcon = document.getElementById("pause-icon");
  document.getElementById("btn-play").addEventListener("click", function () {
    if (S.tracks.length === 0) { alert("Create a track first."); return; }
    S.playing = !S.playing;
    playIcon.classList.toggle("hidden", S.playing);
    pauseIcon.classList.toggle("hidden", !S.playing);
    if (S.playing) { S.startTime = performance.now() - S.playhead; requestAnimationFrame(tick); }
  });
  document.getElementById("btn-stop").addEventListener("click", function () {
    S.playing = false; S.playhead = 0;
    playIcon.classList.remove("hidden"); pauseIcon.classList.add("hidden");
    renderTimeline(); render();
  });
  function tick(now) {
    if (!S.playing) return;
    S.playhead = now - S.startTime;
    if (S.playhead >= S.duration) {
      if (S.loop) { S.playhead %= S.duration; S.startTime = now - S.playhead; }
      else { S.playhead = S.duration; S.playing = false; playIcon.classList.remove("hidden"); pauseIcon.classList.add("hidden"); }
    }
    render(); renderTimeline();
    if (S.playing) requestAnimationFrame(tick);
  }

  // ══════════════════════════════════════
  //  File I/O
  // ══════════════════════════════════════
  document.getElementById("btn-new").addEventListener("click", function () {
    if (!confirm("Start a new project?")) return;
    S.leds = {}; S.nextId = 0; S.selected = {}; S.zones = []; S.activeZone = -1;
    S.tracks = []; S.activeTrack = -1; S.activeKF = -1; S.playhead = 0; S.playing = false;
    countLeds(); updateSelCount(); render(); renderTrackList(); renderTimeline();
  });

  document.getElementById("btn-export").addEventListener("click", function () {
    var ledList = [];
    Object.keys(S.leds).forEach(function (id) {
      var l = S.leds[id];
      ledList.push({ id: l.id, x: Math.round(l.x * 10) / 10, y: Math.round(l.y * 10) / 10, address: l.address, zone: l.zone });
    });
    ledList.sort(function (a, b) { return a.id - b.id; });
    var data = {
      version: 2,
      layout: { nodeRadius: S.nodeR, leds: ledList },
      zones: S.zones.map(function (z) { return { name: z.name }; }),
      duration: S.duration,
      loop: S.loop,
      tracks: S.tracks.map(function (tr) {
        return {
          name: tr.name, ledIds: tr.ledIds,
          keyframes: tr.keyframes.map(function (kf) { return { time: kf.time, color: kf.color, easing: kf.easing }; })
        };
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
    S.tracks = (data.tracks || []).map(function (tr) {
      return {
        name: tr.name, ledIds: tr.ledIds || [],
        keyframes: (tr.keyframes || []).map(function (kf) { return { time: kf.time, color: kf.color, easing: kf.easing || "linear" }; })
      };
    });
    S.activeTrack = S.tracks.length > 0 ? 0 : -1;
    S.activeKF = -1; S.selected = {}; S.playhead = 0; S.playing = false;
    // auto-fit view
    fitView();
    countLeds(); updateSelCount(); render(); renderTrackList(); renderTimeline();
    if (S.tracks.length > 0) {
      S.mode = "animate";
      modeBtns.forEach(function (b) { b.classList.toggle("active", b.dataset.mode === "animate"); });
      document.getElementById("layout-tools").classList.add("hidden");
      document.getElementById("prop-layout").classList.add("hidden");
      document.getElementById("prop-map").classList.add("hidden");
      document.getElementById("prop-animate").classList.remove("hidden");
      document.getElementById("timeline-area").classList.remove("hidden");
    }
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
      else if (S.activeKF >= 0) { document.getElementById("btn-del-kf").click(); }
    }
    if (e.key === "a" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      S.selected = {};
      Object.keys(S.leds).forEach(function (k) { S.selected[S.leds[k].id] = true; });
      updateSelCount();
      if (S.mode === "animate") syncTrackToSelection();
      render();
    }
    if (e.key === "v" || e.key === "V") { document.getElementById("tool-select").click(); }
    if (e.key === "a" && !e.ctrlKey && !e.metaKey && S.mode === "layout") { document.getElementById("tool-add").click(); }
    if (e.key === "l" || e.key === "L") { document.getElementById("tool-line").click(); }
    if (e.key === "c" && !e.ctrlKey && !e.metaKey) { document.getElementById("tool-arc").click(); }
    if (e.key === "f" && !e.ctrlKey && !e.metaKey) { fitView(); render(); }
    if (e.key === "Escape") { S.lineStart = null; render(); }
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
  updateZoom();

  new ResizeObserver(resizeCanvases).observe(container);
  window.addEventListener("resize", function () {
    if (S.mode === "animate") renderTimeline();
  });
})();
