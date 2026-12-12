(function () {
  "use strict";

  // ══════════════════════════════════════
  //  State
  // ══════════════════════════════════════
  var S = {
    mode: "layout",
    gridW: 30, gridH: 4, cell: 24, gap: 2,
    leds: {},         // "x,y" -> {id, x, y, address: -1, zone: ""}
    nextId: 0,
    selected: {},     // id -> true
    zones: [],        // [{name, color}]
    activeZone: -1,
    showAddresses: true,
    scanning: false,
    scanAddr: 0,
    serialPort: null,
    serialWriter: null,
    serialReader: null,
    serialConnected: false,
    serialLedCount: 0,
    tracks: [],       // [{name, ledIds:[], keyframes:[{time,color,easing}]}]
    activeTrack: -1,
    activeKF: -1,
    duration: 2000,
    loop: true,
    playing: false,
    playhead: 0,      // ms
    startTime: 0,
    color: "#ff0000",
    easing: "easeInOut",
    // drag state
    dragging: false,
    dragMode: null,    // "place", "erase", "select", "boxSelect", "playhead"
    boxStart: null,
    boxEnd: null,
    trackColors: ["#00d4ff","#ff3366","#00e676","#ff8800","#7b2ff7","#ffee00","#ff00aa","#00ffaa"],
    zoneColors: ["#ff3366","#00e676","#ff8800","#00d4ff","#7b2ff7","#ffee00","#ff6644","#44ddff"]
  };

  // ══════════════════════════════════════
  //  DOM refs
  // ══════════════════════════════════════
  var gridCanvas = document.getElementById("grid-canvas");
  var selCanvas  = document.getElementById("select-canvas");
  var gridCtx    = gridCanvas.getContext("2d");
  var selCtx     = selCanvas.getContext("2d");
  var tlCanvas   = document.getElementById("timeline-canvas");
  var tlCtx      = tlCanvas.getContext("2d");
  var container  = document.getElementById("canvas-container");

  var colsInput  = document.getElementById("grid-cols");
  var rowsInput  = document.getElementById("grid-rows");
  var cellInput  = document.getElementById("cell-size");
  var ledCountEl = document.getElementById("led-count");
  var selCountEl = document.getElementById("selection-count");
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
    return rgbToHex(
      Math.round(lerp(a[0], b[0], t)),
      Math.round(lerp(a[1], b[1], t)),
      Math.round(lerp(a[2], b[2], t))
    );
  }

  // ══════════════════════════════════════
  //  Grid canvas
  // ══════════════════════════════════════
  function gridTotalW() { return S.gridW * (S.cell + S.gap) - S.gap; }
  function gridTotalH() { return S.gridH * (S.cell + S.gap) - S.gap; }

  function resizeGrid() {
    var w = gridTotalW(), h = gridTotalH();
    gridCanvas.width = w; gridCanvas.height = h;
    selCanvas.width = w;  selCanvas.height = h;
    renderGrid();
    renderSelection();
  }

  function cellAt(px, py) {
    var rect = gridCanvas.getBoundingClientRect();
    var x = px - rect.left, y = py - rect.top;
    var col = Math.floor(x / (S.cell + S.gap));
    var row = Math.floor(y / (S.cell + S.gap));
    if (col < 0 || col >= S.gridW || row < 0 || row >= S.gridH) return null;
    return { x: col, y: row };
  }

  function ledKey(x, y) { return x + "," + y; }

  function countLeds() {
    var n = Object.keys(S.leds).length;
    ledCountEl.textContent = n + " LED" + (n !== 1 ? "s" : "") + " placed";
  }

  function getLedColor(id) {
    if (!S.playing && S.activeTrack < 0) return "#333340";
    var t = S.playhead;
    var color = "#333340";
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

  function getZoneColor(zoneName) {
    for (var i = 0; i < S.zones.length; i++) {
      if (S.zones[i].name === zoneName) return S.zoneColors[i % S.zoneColors.length];
    }
    return "#444455";
  }

  function renderGrid() {
    var w = gridCanvas.width, h = gridCanvas.height;
    gridCtx.clearRect(0, 0, w, h);
    for (var row = 0; row < S.gridH; row++) {
      for (var col = 0; col < S.gridW; col++) {
        var px = col * (S.cell + S.gap);
        var py = row * (S.cell + S.gap);
        var key = ledKey(col, row);
        var led = S.leds[key];
        if (led) {
          var c;
          if (S.mode === "animate") {
            c = getLedColor(led.id);
          } else if (S.mode === "map") {
            // in scan mode, highlight the LED being scanned
            if (S.scanning && led.address === S.scanAddr) {
              c = "#ffffff";
            } else if (led.address >= 0) {
              c = led.zone ? getZoneColor(led.zone) : "#444455";
            } else {
              c = "#2a2a3a";
            }
          } else {
            c = led.zone ? getZoneColor(led.zone) : "#444455";
          }
          gridCtx.fillStyle = c;
          gridCtx.beginPath();
          gridCtx.roundRect(px, py, S.cell, S.cell, 3);
          gridCtx.fill();
          if (S.mode === "animate" && c !== "#333340") {
            gridCtx.shadowColor = c;
            gridCtx.shadowBlur = 8;
            gridCtx.fill();
            gridCtx.shadowBlur = 0;
          }
          // address label
          if (S.showAddresses && led.address >= 0 && S.mode !== "animate" && S.cell >= 18) {
            gridCtx.fillStyle = "#000";
            gridCtx.globalAlpha = 0.6;
            gridCtx.fillRect(px, py, S.cell, S.cell);
            gridCtx.globalAlpha = 1;
            gridCtx.fillStyle = "#fff";
            var fontSize = Math.max(8, Math.min(11, S.cell * 0.4));
            gridCtx.font = "bold " + fontSize + "px system-ui";
            gridCtx.textAlign = "center";
            gridCtx.textBaseline = "middle";
            gridCtx.fillText(String(led.address), px + S.cell / 2, py + S.cell / 2);
            gridCtx.textAlign = "start";
            gridCtx.textBaseline = "alphabetic";
          }
        } else {
          gridCtx.fillStyle = (S.mode === "layout" || S.mode === "map") ? "#1e1e2c" : "#16161e";
          gridCtx.beginPath();
          gridCtx.roundRect(px, py, S.cell, S.cell, 3);
          gridCtx.fill();
          if (S.mode === "layout" || S.mode === "map") {
            gridCtx.strokeStyle = "#2a2a3a";
            gridCtx.lineWidth = 1;
            gridCtx.stroke();
          }
        }
      }
    }
  }

  function renderSelection() {
    var w = selCanvas.width, h = selCanvas.height;
    selCtx.clearRect(0, 0, w, h);
    if (S.mode !== "animate" && S.mode !== "map") return;

    // highlight selected LEDs
    var keys = Object.keys(S.leds);
    for (var i = 0; i < keys.length; i++) {
      var led = S.leds[keys[i]];
      if (!S.selected[led.id]) continue;
      var px = led.x * (S.cell + S.gap) - 2;
      var py = led.y * (S.cell + S.gap) - 2;
      selCtx.strokeStyle = "#00d4ff";
      selCtx.lineWidth = 2;
      selCtx.beginPath();
      selCtx.roundRect(px, py, S.cell + 4, S.cell + 4, 5);
      selCtx.stroke();
    }

    // box select
    if (S.boxStart && S.boxEnd) {
      var bx = Math.min(S.boxStart.px, S.boxEnd.px);
      var by = Math.min(S.boxStart.py, S.boxEnd.py);
      var bw = Math.abs(S.boxEnd.px - S.boxStart.px);
      var bh = Math.abs(S.boxEnd.py - S.boxStart.py);
      selCtx.fillStyle = "rgba(0, 212, 255, .08)";
      selCtx.strokeStyle = "rgba(0, 212, 255, .4)";
      selCtx.lineWidth = 1;
      selCtx.fillRect(bx, by, bw, bh);
      selCtx.strokeRect(bx, by, bw, bh);
    }
  }

  // ══════════════════════════════════════
  //  Grid mouse events
  // ══════════════════════════════════════
  gridCanvas.addEventListener("mousedown", function (e) {
    if (S.mode === "layout") {
      var c = cellAt(e.clientX, e.clientY);
      if (!c) return;
      var key = ledKey(c.x, c.y);
      if (S.leds[key]) {
        delete S.leds[key];
        S.dragMode = "erase";
      } else {
        S.leds[key] = { id: S.nextId++, x: c.x, y: c.y, address: -1, zone: "" };
        S.dragMode = "place";
      }
      S.dragging = true;
      countLeds();
      renderGrid();
    } else if (S.mode === "map") {
      var c = cellAt(e.clientX, e.clientY);
      var rect = gridCanvas.getBoundingClientRect();
      if (c) {
        var key = ledKey(c.x, c.y);
        var led = S.leds[key];
        if (led) {
          // during scan, assign current scan address to this LED
          if (S.scanning) {
            led.address = S.scanAddr;
            renderGrid();
            return;
          }
          if (!e.shiftKey) S.selected = {};
          S.selected[led.id] = true;
          renderSelection();
          updateSelCount();
          return;
        }
      }
      if (!S.scanning) {
        if (!e.shiftKey) S.selected = {};
        S.dragging = true;
        S.dragMode = "boxSelect";
        S.boxStart = { px: e.clientX - rect.left, py: e.clientY - rect.top };
        S.boxEnd = { px: e.clientX - rect.left, py: e.clientY - rect.top };
      }
    } else {
      var c = cellAt(e.clientX, e.clientY);
      var rect = gridCanvas.getBoundingClientRect();
      if (c) {
        var key = ledKey(c.x, c.y);
        var led = S.leds[key];
        if (led) {
          if (!e.shiftKey) S.selected = {};
          S.selected[led.id] = true;
          renderSelection();
          updateSelCount();
          return;
        }
      }
      // start box select
      if (!e.shiftKey) S.selected = {};
      S.dragging = true;
      S.dragMode = "boxSelect";
      S.boxStart = { px: e.clientX - rect.left, py: e.clientY - rect.top };
      S.boxEnd = { px: e.clientX - rect.left, py: e.clientY - rect.top };
    }
  });

  window.addEventListener("mousemove", function (e) {
    if (!S.dragging) return;
    if (S.mode === "layout") {
      var c = cellAt(e.clientX, e.clientY);
      if (!c) return;
      var key = ledKey(c.x, c.y);
      if (S.dragMode === "place" && !S.leds[key]) {
        S.leds[key] = { id: S.nextId++, x: c.x, y: c.y, address: -1, zone: "" };
        countLeds(); renderGrid();
      } else if (S.dragMode === "erase" && S.leds[key]) {
        delete S.leds[key];
        countLeds(); renderGrid();
      }
    } else if (S.dragMode === "boxSelect") {
      var rect = gridCanvas.getBoundingClientRect();
      S.boxEnd = { px: e.clientX - rect.left, py: e.clientY - rect.top };
      renderSelection();
    }
  });

  window.addEventListener("mouseup", function () {
    if (S.dragMode === "boxSelect" && S.boxStart && S.boxEnd) {
      var x1 = Math.min(S.boxStart.px, S.boxEnd.px);
      var y1 = Math.min(S.boxStart.py, S.boxEnd.py);
      var x2 = Math.max(S.boxStart.px, S.boxEnd.px);
      var y2 = Math.max(S.boxStart.py, S.boxEnd.py);
      var keys = Object.keys(S.leds);
      for (var i = 0; i < keys.length; i++) {
        var led = S.leds[keys[i]];
        var cx = led.x * (S.cell + S.gap) + S.cell / 2;
        var cy = led.y * (S.cell + S.gap) + S.cell / 2;
        if (cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2) {
          S.selected[led.id] = true;
        }
      }
      updateSelCount();
    }
    S.dragging = false;
    S.dragMode = null;
    S.boxStart = null;
    S.boxEnd = null;
    renderSelection();
  });

  function updateSelCount() {
    var n = Object.keys(S.selected).length;
    selCountEl.textContent = n > 0 ? n + " selected" : "";
  }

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
      if (S.mode === "map") renderZoneList();
      updateSelCount();
      renderGrid();
      renderSelection();
      if (S.mode === "animate") renderTimeline();
    });
  });

  // ══════════════════════════════════════
  //  Grid settings
  // ══════════════════════════════════════
  colsInput.value = S.gridW;
  rowsInput.value = S.gridH;
  cellInput.value = S.cell;

  function onGridSettingsChange() {
    S.gridW = Math.max(1, Math.min(100, parseInt(colsInput.value) || 30));
    S.gridH = Math.max(1, Math.min(32, parseInt(rowsInput.value) || 4));
    S.cell  = Math.max(10, Math.min(60, parseInt(cellInput.value) || 24));
    resizeGrid();
  }
  colsInput.addEventListener("change", onGridSettingsChange);
  rowsInput.addEventListener("change", onGridSettingsChange);
  cellInput.addEventListener("change", onGridSettingsChange);

  document.getElementById("btn-clear-grid").addEventListener("click", function () {
    if (!confirm("Clear all LEDs from the grid?")) return;
    S.leds = {};
    S.nextId = 0;
    S.tracks = [];
    S.activeTrack = -1;
    countLeds();
    renderGrid();
    renderTrackList();
    renderTimeline();
  });

  // ══════════════════════════════════════
  //  Properties
  // ══════════════════════════════════════
  colorInput.addEventListener("input", function () {
    S.color = colorInput.value;
    colorHexEl.textContent = S.color.toUpperCase();
    if (S.activeTrack >= 0 && S.activeKF >= 0) {
      S.tracks[S.activeTrack].keyframes[S.activeKF].color = S.color;
      renderTimeline();
      renderGrid();
    }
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

  loopInput.addEventListener("change", function () {
    S.loop = loopInput.checked;
  });

  function drawEasingPreview() {
    var c = easingPreview.getContext("2d");
    var w = easingPreview.width, h = easingPreview.height;
    c.clearRect(0, 0, w, h);
    var fn = EASE[S.easing] || EASE.linear;
    var pad = 10;
    c.strokeStyle = "#2a2a3e";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(pad, h - pad); c.lineTo(w - pad, h - pad);
    c.moveTo(pad, h - pad); c.lineTo(pad, pad);
    c.stroke();
    c.strokeStyle = "#00d4ff";
    c.lineWidth = 2;
    c.beginPath();
    for (var i = 0; i <= 100; i++) {
      var t = i / 100;
      var v = fn(t);
      var px = pad + t * (w - 2 * pad);
      var py = (h - pad) - v * (h - 2 * pad);
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.stroke();
  }

  // ══════════════════════════════════════
  //  Tracks
  // ══════════════════════════════════════
  document.getElementById("btn-new-track").addEventListener("click", function () {
    var ids = Object.keys(S.selected).map(Number);
    if (ids.length === 0) { alert("Select LEDs on the grid first."); return; }
    var name = prompt("Track name:", "Track " + (S.tracks.length + 1));
    if (!name) return;
    S.tracks.push({
      name: name,
      ledIds: ids,
      keyframes: [
        { time: 0, color: S.color, easing: S.easing },
        { time: S.duration, color: S.color, easing: S.easing }
      ]
    });
    S.activeTrack = S.tracks.length - 1;
    S.activeKF = 0;
    renderTrackList();
    renderTimeline();
    renderGrid();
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
        '<button class="track-del" title="Delete track">&times;</button>';
      item.addEventListener("click", function (e) {
        if (e.target.classList.contains("track-del")) {
          S.tracks.splice(i, 1);
          if (S.activeTrack >= S.tracks.length) S.activeTrack = S.tracks.length - 1;
          S.activeKF = -1;
          renderTrackList();
          renderTimeline();
          renderGrid();
          return;
        }
        S.activeTrack = i;
        S.activeKF = -1;
        // highlight track's LEDs
        S.selected = {};
        tr.ledIds.forEach(function (id) { S.selected[id] = true; });
        updateSelCount();
        renderTrackList();
        renderTimeline();
        renderSelection();
      });
      trackListEl.appendChild(item);
    });
  }

  // ══════════════════════════════════════
  //  Timeline canvas
  // ══════════════════════════════════════
  var TL = { trackH: 28, headerH: 24, labelW: 100, pxPerMs: 0.15, kfR: 6 };

  function tlWidth() { return TL.labelW + S.duration * TL.pxPerMs + 40; }
  function tlHeight() { return TL.headerH + S.tracks.length * TL.trackH + 20; }

  function renderTimeline() {
    var w = Math.max(tlWidth(), document.getElementById("timeline-scroll").clientWidth);
    var h = Math.max(tlHeight(), document.getElementById("timeline-scroll").clientHeight - 2);
    tlCanvas.width = w;
    tlCanvas.height = h;
    tlCtx.clearRect(0, 0, w, h);

    // header / time ruler
    tlCtx.fillStyle = "#16161e";
    tlCtx.fillRect(0, 0, w, TL.headerH);
    tlCtx.fillStyle = "#3d3d52";
    tlCtx.font = "10px system-ui";
    var step = 500;
    if (S.duration > 10000) step = 2000;
    else if (S.duration > 5000) step = 1000;
    for (var t = 0; t <= S.duration; t += step) {
      var x = TL.labelW + t * TL.pxPerMs;
      tlCtx.fillRect(x, TL.headerH - 6, 1, 6);
      tlCtx.fillText(formatTime(t), x + 3, TL.headerH - 4);
    }

    // tracks
    for (var i = 0; i < S.tracks.length; i++) {
      var tr = S.tracks[i];
      var ty = TL.headerH + i * TL.trackH;
      var tc = S.trackColors[i % S.trackColors.length];

      // bg
      tlCtx.fillStyle = i === S.activeTrack ? "rgba(0,212,255,.06)" : (i % 2 ? "#1a1a26" : "#18182200");
      tlCtx.fillRect(0, ty, w, TL.trackH);

      // label
      tlCtx.fillStyle = i === S.activeTrack ? "#00d4ff" : "#8888aa";
      tlCtx.font = "bold 11px system-ui";
      tlCtx.fillText(tr.name, 8, ty + TL.trackH / 2 + 4);

      // connecting line between keyframes
      if (tr.keyframes.length > 1) {
        tlCtx.strokeStyle = tc;
        tlCtx.globalAlpha = 0.3;
        tlCtx.lineWidth = 2;
        tlCtx.beginPath();
        tr.keyframes.forEach(function (kf, j) {
          var kx = TL.labelW + kf.time * TL.pxPerMs;
          if (j === 0) tlCtx.moveTo(kx, ty + TL.trackH / 2);
          else tlCtx.lineTo(kx, ty + TL.trackH / 2);
        });
        tlCtx.stroke();
        tlCtx.globalAlpha = 1;
      }

      // keyframes
      tr.keyframes.forEach(function (kf, j) {
        var kx = TL.labelW + kf.time * TL.pxPerMs;
        var ky = ty + TL.trackH / 2;
        var isActive = i === S.activeTrack && j === S.activeKF;

        tlCtx.save();
        tlCtx.translate(kx, ky);
        tlCtx.rotate(Math.PI / 4);
        tlCtx.fillStyle = kf.color;
        tlCtx.fillRect(-TL.kfR / 2, -TL.kfR / 2, TL.kfR, TL.kfR);
        if (isActive) {
          tlCtx.strokeStyle = "#fff";
          tlCtx.lineWidth = 2;
          tlCtx.strokeRect(-TL.kfR / 2 - 2, -TL.kfR / 2 - 2, TL.kfR + 4, TL.kfR + 4);
        }
        tlCtx.restore();
      });
    }

    // playhead
    var px = TL.labelW + S.playhead * TL.pxPerMs;
    tlCtx.strokeStyle = "#ff3366";
    tlCtx.lineWidth = 1.5;
    tlCtx.beginPath();
    tlCtx.moveTo(px, 0);
    tlCtx.lineTo(px, h);
    tlCtx.stroke();
    // playhead triangle
    tlCtx.fillStyle = "#ff3366";
    tlCtx.beginPath();
    tlCtx.moveTo(px - 5, 0);
    tlCtx.lineTo(px + 5, 0);
    tlCtx.lineTo(px, 7);
    tlCtx.fill();

    timeEl.textContent = formatTime(S.playhead) + " / " + formatTime(S.duration);
  }

  function formatTime(ms) {
    return (ms / 1000).toFixed(2) + "s";
  }

  // Timeline mouse
  tlCanvas.addEventListener("mousedown", function (e) {
    var rect = tlCanvas.getBoundingClientRect();
    var mx = e.clientX - rect.left;
    var my = e.clientY - rect.top;

    // check keyframe click
    for (var i = 0; i < S.tracks.length; i++) {
      var ty = TL.headerH + i * TL.trackH;
      var kfs = S.tracks[i].keyframes;
      for (var j = kfs.length - 1; j >= 0; j--) {
        var kx = TL.labelW + kfs[j].time * TL.pxPerMs;
        var ky = ty + TL.trackH / 2;
        if (Math.abs(mx - kx) < 8 && Math.abs(my - ky) < 10) {
          S.activeTrack = i;
          S.activeKF = j;
          colorInput.value = kfs[j].color;
          colorHexEl.textContent = kfs[j].color.toUpperCase();
          S.color = kfs[j].color;
          easingInput.value = kfs[j].easing;
          S.easing = kfs[j].easing;
          drawEasingPreview();
          renderTrackList();
          renderTimeline();
          // highlight track LEDs
          S.selected = {};
          S.tracks[i].ledIds.forEach(function (id) { S.selected[id] = true; });
          updateSelCount();
          renderSelection();

          // start drag for keyframe
          S.dragging = true;
          S.dragMode = "kfDrag";
          return;
        }
      }
    }

    // click on header or empty: move playhead
    if (mx >= TL.labelW) {
      S.playhead = Math.max(0, Math.min(S.duration, (mx - TL.labelW) / TL.pxPerMs));
      S.dragging = true;
      S.dragMode = "playhead";
      renderTimeline();
      renderGrid();
    }
  });

  tlCanvas.addEventListener("mousemove", function (e) {
    if (!S.dragging) return;
    var rect = tlCanvas.getBoundingClientRect();
    var mx = e.clientX - rect.left;
    var newTime = Math.max(0, Math.min(S.duration, (mx - TL.labelW) / TL.pxPerMs));

    if (S.dragMode === "playhead") {
      S.playhead = newTime;
      renderTimeline();
      renderGrid();
    } else if (S.dragMode === "kfDrag" && S.activeTrack >= 0 && S.activeKF >= 0) {
      var kf = S.tracks[S.activeTrack].keyframes[S.activeKF];
      kf.time = Math.round(newTime / 10) * 10; // snap to 10ms
      // keep sorted
      S.tracks[S.activeTrack].keyframes.sort(function (a, b) { return a.time - b.time; });
      S.activeKF = S.tracks[S.activeTrack].keyframes.indexOf(kf);
      renderTimeline();
    }
  });

  tlCanvas.addEventListener("mouseup", function () {
    S.dragging = false;
    S.dragMode = null;
  });

  // ══════════════════════════════════════
  //  Keyframe add / delete
  // ══════════════════════════════════════
  document.getElementById("btn-add-kf").addEventListener("click", function () {
    if (S.activeTrack < 0) { alert("Select a track first."); return; }
    var tr = S.tracks[S.activeTrack];
    // check if keyframe exists near this time
    for (var i = 0; i < tr.keyframes.length; i++) {
      if (Math.abs(tr.keyframes[i].time - S.playhead) < 20) {
        tr.keyframes[i].color = S.color;
        tr.keyframes[i].easing = S.easing;
        S.activeKF = i;
        renderTimeline();
        renderGrid();
        return;
      }
    }
    var kf = { time: Math.round(S.playhead), color: S.color, easing: S.easing };
    tr.keyframes.push(kf);
    tr.keyframes.sort(function (a, b) { return a.time - b.time; });
    S.activeKF = tr.keyframes.indexOf(kf);
    renderTimeline();
    renderGrid();
  });

  document.getElementById("btn-del-kf").addEventListener("click", function () {
    if (S.activeTrack < 0 || S.activeKF < 0) return;
    var tr = S.tracks[S.activeTrack];
    if (tr.keyframes.length <= 1) { alert("Track needs at least one keyframe."); return; }
    tr.keyframes.splice(S.activeKF, 1);
    S.activeKF = Math.min(S.activeKF, tr.keyframes.length - 1);
    renderTimeline();
    renderGrid();
  });

  // ══════════════════════════════════════
  //  Playback
  // ══════════════════════════════════════
  var playIcon  = document.getElementById("play-icon");
  var pauseIcon = document.getElementById("pause-icon");

  document.getElementById("btn-play").addEventListener("click", function () {
    if (S.tracks.length === 0) { alert("Create at least one track first."); return; }
    S.playing = !S.playing;
    playIcon.classList.toggle("hidden", S.playing);
    pauseIcon.classList.toggle("hidden", !S.playing);
    if (S.playing) {
      S.startTime = performance.now() - S.playhead;
      requestAnimationFrame(tick);
    }
  });

  document.getElementById("btn-stop").addEventListener("click", function () {
    S.playing = false;
    S.playhead = 0;
    playIcon.classList.remove("hidden");
    pauseIcon.classList.add("hidden");
    renderTimeline();
    renderGrid();
  });

  function tick(now) {
    if (!S.playing) return;
    S.playhead = now - S.startTime;
    if (S.playhead >= S.duration) {
      if (S.loop) {
        S.playhead = S.playhead % S.duration;
        S.startTime = now - S.playhead;
      } else {
        S.playhead = S.duration;
        S.playing = false;
        playIcon.classList.remove("hidden");
        pauseIcon.classList.add("hidden");
      }
    }
    renderGrid();
    renderTimeline();
    if (S.playing) requestAnimationFrame(tick);
  }

  // ══════════════════════════════════════
  //  File I/O
  // ══════════════════════════════════════
  document.getElementById("btn-new").addEventListener("click", function () {
    if (!confirm("Start a new project? Unsaved work will be lost.")) return;
    S.leds = {};
    S.nextId = 0;
    S.selected = {};
    S.tracks = [];
    S.activeTrack = -1;
    S.activeKF = -1;
    S.playhead = 0;
    S.playing = false;
    countLeds();
    updateSelCount();
    renderGrid();
    renderSelection();
    renderTrackList();
    renderTimeline();
  });

  document.getElementById("btn-export").addEventListener("click", function () {
    var ledList = [];
    var keys = Object.keys(S.leds);
    keys.forEach(function (k) {
      var l = S.leds[k];
      ledList.push({ id: l.id, x: l.x, y: l.y, address: l.address, zone: l.zone });
    });
    ledList.sort(function (a, b) { return a.id - b.id; });

    var data = {
      version: 1,
      layout: { width: S.gridW, height: S.gridH, leds: ledList },
      zones: S.zones.map(function (z) { return { name: z.name }; }),
      duration: S.duration,
      loop: S.loop,
      tracks: S.tracks.map(function (tr) {
        return {
          name: tr.name,
          ledIds: tr.ledIds,
          keyframes: tr.keyframes.map(function (kf) {
            return { time: kf.time, color: kf.color, easing: kf.easing };
          })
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
      try {
        var data = JSON.parse(reader.result);
        loadProject(data);
      } catch (err) {
        alert("Invalid file: " + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  function loadProject(data) {
    S.leds = {};
    S.nextId = 0;
    if (data.layout) {
      S.gridW = data.layout.width || 30;
      S.gridH = data.layout.height || 4;
      colsInput.value = S.gridW;
      rowsInput.value = S.gridH;
      (data.layout.leds || []).forEach(function (l) {
        S.leds[ledKey(l.x, l.y)] = { id: l.id, x: l.x, y: l.y, address: l.address != null ? l.address : -1, zone: l.zone || "" };
        if (l.id >= S.nextId) S.nextId = l.id + 1;
      });
    }
    S.zones = (data.zones || []).map(function (z) { return { name: z.name }; });
    S.activeZone = S.zones.length > 0 ? 0 : -1;
    S.duration = data.duration || 2000;
    S.loop = data.loop !== false;
    durInput.value = S.duration;
    loopInput.checked = S.loop;
    S.tracks = (data.tracks || []).map(function (tr) {
      return {
        name: tr.name,
        ledIds: tr.ledIds || [],
        keyframes: (tr.keyframes || []).map(function (kf) {
          return { time: kf.time, color: kf.color, easing: kf.easing || "linear" };
        })
      };
    });
    S.activeTrack = S.tracks.length > 0 ? 0 : -1;
    S.activeKF = -1;
    S.selected = {};
    S.playhead = 0;
    S.playing = false;
    countLeds();
    updateSelCount();
    resizeGrid();
    renderTrackList();
    renderTimeline();
    // switch to animate if tracks exist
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
      name.textContent = z.name;
      name.style.flex = "1";
      var count = document.createElement("span");
      count.style.opacity = "0.5";
      count.style.fontSize = "11px";
      var n = 0;
      Object.keys(S.leds).forEach(function (k) { if (S.leds[k].zone === z.name) n++; });
      count.textContent = n + " LEDs";
      var del = document.createElement("button");
      del.textContent = "x";
      del.style.cssText = "background:none;border:none;color:#ff3366;cursor:pointer;padding:0 4px;font-size:12px;";
      del.addEventListener("click", function (e) {
        e.stopPropagation();
        Object.keys(S.leds).forEach(function (k) {
          if (S.leds[k].zone === z.name) S.leds[k].zone = "";
        });
        S.zones.splice(i, 1);
        if (S.activeZone >= S.zones.length) S.activeZone = S.zones.length - 1;
        renderZoneList();
        renderGrid();
      });
      item.appendChild(swatch);
      item.appendChild(name);
      item.appendChild(count);
      item.appendChild(del);
      item.addEventListener("click", function () {
        S.activeZone = i;
        renderZoneList();
      });
      list.appendChild(item);
    });
  }

  var addZoneBtn = document.getElementById("btn-add-zone");
  var zoneNameInput = document.getElementById("zone-name");
  if (addZoneBtn) {
    addZoneBtn.addEventListener("click", function () {
      var name = zoneNameInput.value.trim();
      if (!name) return;
      for (var i = 0; i < S.zones.length; i++) {
        if (S.zones[i].name === name) return;
      }
      S.zones.push({ name: name });
      S.activeZone = S.zones.length - 1;
      zoneNameInput.value = "";
      renderZoneList();
    });
  }

  // Assign selected LEDs to active zone
  var assignZoneBtn = document.getElementById("btn-assign-zone");
  if (assignZoneBtn) {
    assignZoneBtn.addEventListener("click", function () {
      if (S.activeZone < 0 || S.activeZone >= S.zones.length) return;
      var zoneName = S.zones[S.activeZone].name;
      Object.keys(S.leds).forEach(function (k) {
        if (S.selected[S.leds[k].id]) S.leds[k].zone = zoneName;
      });
      renderZoneList();
      renderGrid();
    });
  }

  // ══════════════════════════════════════
  //  WebSerial connection
  // ══════════════════════════════════════
  function updateSerialUI() {
    var btn = document.getElementById("btn-serial-connect");
    var status = document.getElementById("serial-status");
    if (!btn || !status) return;
    if (S.serialConnected) {
      btn.textContent = "Disconnect";
      btn.style.background = "#ff3366";
      status.textContent = "Connected — " + S.serialLedCount + " LEDs detected";
      status.style.color = "#00e676";
    } else {
      btn.textContent = "Connect ESP32";
      btn.style.background = "";
      status.textContent = "Not connected";
      status.style.color = "#888";
    }
  }

  async function serialConnect() {
    if (S.serialConnected) {
      try {
        if (S.serialReader) { await S.serialReader.cancel(); S.serialReader = null; }
        if (S.serialWriter) { S.serialWriter.releaseLock(); S.serialWriter = null; }
        if (S.serialPort) { await S.serialPort.close(); S.serialPort = null; }
      } catch (e) { console.warn("Serial close:", e); }
      S.serialConnected = false;
      updateSerialUI();
      return;
    }
    if (!("serial" in navigator)) {
      alert("WebSerial not supported. Use Chrome or Edge.");
      return;
    }
    try {
      S.serialPort = await navigator.serial.requestPort();
      await S.serialPort.open({ baudRate: 115200 });
      S.serialWriter = S.serialPort.writable.getWriter();
      S.serialConnected = true;
      // ask the ESP32 how many LEDs it has
      await serialSend("COUNT\n");
      await serialReadResponse(function (line) {
        var m = line.match(/^COUNT:(\d+)/);
        if (m) S.serialLedCount = parseInt(m[1]);
      });
      updateSerialUI();
    } catch (e) {
      console.error("Serial connect failed:", e);
      S.serialConnected = false;
      updateSerialUI();
    }
  }

  async function serialSend(msg) {
    if (!S.serialWriter) return;
    var encoder = new TextEncoder();
    await S.serialWriter.write(encoder.encode(msg));
  }

  async function serialReadResponse(handler) {
    if (!S.serialPort || !S.serialPort.readable) return;
    var decoder = new TextDecoder();
    var reader = S.serialPort.readable.getReader();
    var buf = "";
    try {
      var timeout = setTimeout(function () { reader.cancel(); }, 2000);
      while (true) {
        var result = await reader.read();
        if (result.done) break;
        buf += decoder.decode(result.value, { stream: true });
        var lines = buf.split("\n");
        buf = lines.pop();
        lines.forEach(function (l) { handler(l.trim()); });
      }
      clearTimeout(timeout);
    } catch (e) { /* timeout or cancel */ }
    reader.releaseLock();
  }

  var serialConnectBtn = document.getElementById("btn-serial-connect");
  if (serialConnectBtn) {
    serialConnectBtn.addEventListener("click", serialConnect);
  }

  // ══════════════════════════════════════
  //  Quick Number tool
  // ══════════════════════════════════════
  var quickNumBtn = document.getElementById("btn-quick-number");
  if (quickNumBtn) {
    quickNumBtn.addEventListener("click", function () {
      var startInput = document.getElementById("quick-start");
      var start = parseInt(startInput ? startInput.value : "0") || 0;
      var ids = Object.keys(S.selected);
      if (ids.length === 0) { alert("Select LEDs first"); return; }
      // collect selected LEDs and sort by y then x (top-left to bottom-right)
      var arr = [];
      Object.keys(S.leds).forEach(function (k) {
        var led = S.leds[k];
        if (S.selected[led.id]) arr.push(led);
      });
      arr.sort(function (a, b) { return a.y !== b.y ? a.y - b.y : a.x - b.x; });
      arr.forEach(function (led, i) { led.address = start + i; });
      renderGrid();
    });
  }

  // ══════════════════════════════════════
  //  Identify tool
  // ══════════════════════════════════════
  var identifyBtn = document.getElementById("btn-identify");
  if (identifyBtn) {
    identifyBtn.addEventListener("click", async function () {
      var addrInput = document.getElementById("identify-addr");
      var addr = parseInt(addrInput ? addrInput.value : "0") || 0;
      if (!S.serialConnected) { alert("Connect ESP32 first"); return; }
      await serialSend("IDENTIFY:" + addr + "\n");
    });
  }

  // ══════════════════════════════════════
  //  Scan & Place tool
  // ══════════════════════════════════════
  var scanBtn = document.getElementById("btn-start-scan");
  var scanNextBtn = document.getElementById("btn-scan-skip");
  var scanStopBtn = document.getElementById("btn-scan-stop");
  var scanStatusEl = document.getElementById("scan-current");

  if (scanBtn) {
    scanBtn.addEventListener("click", async function () {
      if (!S.serialConnected) { alert("Connect ESP32 first"); return; }
      S.scanning = true;
      S.scanAddr = 0;
      updateScanUI();
      await serialSend("IDENTIFY:" + S.scanAddr + "\n");
      renderGrid();
    });
  }

  if (scanNextBtn) {
    scanNextBtn.addEventListener("click", async function () {
      if (!S.scanning) return;
      S.scanAddr++;
      if (S.scanAddr >= S.serialLedCount && S.serialLedCount > 0) {
        S.scanning = false;
        updateScanUI();
        await serialSend("OFF\n");
        renderGrid();
        return;
      }
      updateScanUI();
      await serialSend("IDENTIFY:" + S.scanAddr + "\n");
      renderGrid();
    });
  }

  if (scanStopBtn) {
    scanStopBtn.addEventListener("click", async function () {
      S.scanning = false;
      updateScanUI();
      if (S.serialConnected) await serialSend("OFF\n");
      renderGrid();
    });
  }

  function updateScanUI() {
    if (scanStatusEl) scanStatusEl.textContent = S.scanAddr;
    var scanStatusDiv = document.getElementById("scan-status");
    if (scanStatusDiv) scanStatusDiv.classList.toggle("hidden", !S.scanning);
    if (scanBtn) scanBtn.classList.toggle("hidden", S.scanning);
  }

  // All Off button
  var allOffBtn = document.getElementById("btn-all-off");
  if (allOffBtn) {
    allOffBtn.addEventListener("click", async function () {
      if (S.serialConnected) await serialSend("OFF\n");
    });
  }

  // Show Addresses checkbox
  var showAddrCheck = document.getElementById("show-addresses");
  if (showAddrCheck) {
    showAddrCheck.checked = S.showAddresses;
    showAddrCheck.addEventListener("change", function () {
      S.showAddresses = showAddrCheck.checked;
      renderGrid();
    });
  }

  // ══════════════════════════════════════
  //  Keyboard shortcuts
  // ══════════════════════════════════════
  document.addEventListener("keydown", function (e) {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if (e.key === " ") {
      e.preventDefault();
      document.getElementById("btn-play").click();
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (S.activeKF >= 0) document.getElementById("btn-del-kf").click();
    }
    if (e.key === "a" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (S.mode === "animate" || S.mode === "map") {
        S.selected = {};
        Object.keys(S.leds).forEach(function (k) { S.selected[S.leds[k].id] = true; });
        updateSelCount();
        renderSelection();
      }
    }
  });

  // ══════════════════════════════════════
  //  Init
  // ══════════════════════════════════════
  document.getElementById("timeline-area").classList.add("hidden");
  document.getElementById("prop-animate").classList.add("hidden");
  document.getElementById("prop-map").classList.add("hidden");
  resizeGrid();
  countLeds();
  drawEasingPreview();

  window.addEventListener("resize", function () {
    if (S.mode === "animate") renderTimeline();
  });
})();
