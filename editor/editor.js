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
    // controller
    conn: null,        // RGB connection (see ../controller.js), null = not connected
    probe: -1,         // address lit by Identify / Scan, -1 = none
    livePreview: true,
    mapHold: true,     // Map mode keeps the LEDs dark between steps
    // animation
    // blocks: {name, start, length, inType, inDur, outType, outDur, colors: {ledId: "#rrggbb"}}
    // index 0 is the top layer; LEDs a block doesn't set show through to lower blocks.
    blocks: [],
    activeBlock: -1,
    nextBlock: 1,
    duration: 2000,
    loop: true,
    playing: false,
    playhead: 0,
    startTime: 0,
    // drag
    dragging: false,
    dragMode: null,    // "move", "boxSelect", "pan", "playhead", "blockDrag"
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
  var durInput   = document.getElementById("anim-duration");
  var loopInput  = document.getElementById("anim-loop");

  // ══════════════════════════════════════
  //  Phone or computer
  // ══════════════════════════════════════
  // One page, two layouts. phone.js holds the phone's own screens and fills in
  // these hooks; everything about the animation itself is the same code.
  var phoneQuery = window.matchMedia("(max-width: 700px), (max-height: 500px) and (pointer: coarse)");
  S.phone = phoneQuery.matches;
  // Inside the phone app the Studio uses the app's connection, see openStudio() in app.js.
  var host = null;
  try { host = window.parent !== window && window.parent.StudioHost || null; } catch (e) {}
  function edges() {
    if (!host) return;
    var e = host.edges(), css = document.documentElement.style;
    css.setProperty("--safe-top", e.top); css.setProperty("--safe-bottom", e.bottom);
  }
  edges();
  window.addEventListener("resize", edges);
  function none() {}
  var hooks = { layout: none, pop: none, refresh: none, mode: none, conn: none, say: none, playing: none, view: none, connect: none, video: none, scan: none, tapBlock: none, added: none, picked: none, lift: none, carry: none, drop: none, ask: null };
  function tell(text) { if (S.phone) hooks.say(text); else alert(text); }
  function ask(text, yes, then) { if (S.phone) hooks.ask(text, yes, then); else if (confirm(text)) then(); }

  // Two fingers on el: begin() once, then change(scale, x, y, dx, dy) as they move.
  function pinch(el, begin, change) {
    var f = new Map(), on = false, last = null;
    function measure() {
      var p = Array.from(f.values()), r = el.getBoundingClientRect();
      return { d: Math.max(20, dist(p[0].x, p[0].y, p[1].x, p[1].y)), x: (p[0].x + p[1].x) / 2 - r.left, y: (p[0].y + p[1].y) / 2 - r.top };
    }
    el.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "touch") return;
      if (e.isPrimary) { f.clear(); on = false; }
      f.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (f.size < 2) return;
      e.stopPropagation(); e.preventDefault();
      if (f.size === 2) { S.dragging = false; S.dragMode = null; S.boxStart = S.boxEnd = null; begin(); on = true; last = measure(); }
    }, true);
    window.addEventListener("pointermove", function (e) {
      if (!f.has(e.pointerId)) return;
      f.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!on || f.size !== 2) return;
      var m = measure();
      change(m.d / last.d, m.x, m.y, m.x - last.x, m.y - last.y);
      last = m;
    });
    ["pointerup", "pointercancel"].forEach(function (t) { window.addEventListener(t, function (e) { f.delete(e.pointerId); if (f.size < 2) on = false; }); });
  }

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
  // Drawn at the screen's real resolution, so nothing is blurry on a sharp screen.
  // All drawing code keeps working in ordinary page pixels.
  var view = { w: 0, h: 0 }, FONT = '"Instrument Sans", system-ui';
  function dpr() { return window.devicePixelRatio || 1; }
  function sharp(canvas, ctx, w, h) {
    canvas.width = Math.round(w * dpr()); canvas.height = Math.round(h * dpr());
    ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
  }
  function resizeCanvases() {
    var w = container.clientWidth;
    var h = container.clientHeight;
    // Panels come and go with the mode: what was in the middle stays in the middle.
    if (view.w && view.h) { S.viewX -= (w - view.w) / 2 / S.zoom; S.viewY -= (h - view.h) / 2 / S.zoom; }
    view.w = w; view.h = h;
    sharp(mainCanvas, mainCtx, w, h);
    sharp(overCanvas, overCtx, w, h);
    if (S.phone && !S.zoomed && w && h) fitView();
    render();
    if (popOpen()) placePop(true);
  }

  // ══════════════════════════════════════
  //  Hit testing
  // ══════════════════════════════════════
  function ledAtScreen(sx, sy) {
    var w = screenToWorld(sx, sy);
    var hitR = S.nodeR + (S.phone ? 12 : 6) / S.zoom;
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

  // 0..1 opacity of a block at time t from its ramp in/out.
  function blockAlpha(b, t) {
    if (t < b.start || t >= b.start + b.length) return 0;
    var a = 1;
    if (b.inType !== "hold" && b.inDur > 0) {
      var p = (t - b.start) / b.inDur;
      if (p < 1) a = Math.min(a, (EASE[b.inType] || EASE.linear)(p));
    }
    if (b.outType !== "hold" && b.outDur > 0) {
      var q = (b.start + b.length - t) / b.outDur;
      if (q < 1) a = Math.min(a, (EASE[b.outType] || EASE.linear)(q));
    }
    return a;
  }

  // Effect positions, worked out once per drawn frame.
  var fxCache = new Map();
  function fxOf(b) {
    var f = fxCache.get(b);
    if (!f) { f = FX.prepare(b, Object.keys(S.leds).map(function (k) { return S.leds[k]; })); fxCache.set(b, f); }
    return f;
  }

  // Video blocks, unpacked once.
  var clips = new WeakMap();
  function clipColor(b, id, t) {
    var v = b.video, c = clips.get(v);
    if (!c) {
      c = { bytes: atob(v.data), col: {} };
      v.leds.forEach(function (l, i) { c.col[l] = i; });
      clips.set(v, c);
    }
    var col = c.col[id];
    if (col === undefined) return null;
    return v.palette[c.bytes.charCodeAt((Math.floor(t / v.ms) % v.frames) * v.leds.length + col)];
  }

  // Composite bottom row up; unset LEDs in a block are transparent, nothing below is off.
  function getLedColor(id) {
    if (Video.active()) return Video.color(id);
    if (!S.blocks.length) return "#383838";
    var c = "#000000";
    for (var i = S.blocks.length - 1; i >= 0; i--) {
      var b = S.blocks[i], col = b.colors[id];
      if (!col) continue;
      var a = blockAlpha(b, S.playhead);
      if (a > 0 && b.video) {
        col = clipColor(b, id, Math.floor(S.playhead) - b.start);
        if (!col) continue;
      } else if (a > 0 && b.effect) {
        var fx = FX.sample(fxOf(b), id, Math.floor(S.playhead) - b.start);
        a *= fx.a;
        if (fx.rgb) col = rgbToHex(fx.rgb[0], fx.rgb[1], fx.rgb[2]);
      }
      if (a >= 1) c = col;
      else if (a > 0) c = lerpColor(c, col, a);
    }
    return c;
  }

  // ══════════════════════════════════════
  //  Rendering
  // ══════════════════════════════════════
  function render() {
    fxCache.clear();
    renderMain();
    renderOverlay();
  }

  function renderMain() {
    var w = view.w, h = view.h;
    mainCtx.clearRect(0, 0, w, h);

    if (Picture.visible()) {
      mainCtx.save();
      mainCtx.scale(S.zoom, S.zoom); mainCtx.translate(-S.viewX, -S.viewY);
      Picture.draw(mainCtx, S.zoom);
      mainCtx.restore();
    }

    // dot grid background
    if (S.mode === "layout" && S.snapGrid) {
      mainCtx.fillStyle = "#34353a";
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
        mainCtx.strokeStyle = "rgba(255,255,255,.28)";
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

    if (Video.active()) {
      mainCtx.save();
      mainCtx.scale(S.zoom, S.zoom); mainCtx.translate(-S.viewX, -S.viewY);
      Video.drawUnder(mainCtx);
      mainCtx.restore();
    }

    if (!Object.keys(S.leds).length && !S.phone && !Picture.visible()) {
      mainCtx.fillStyle = "#a9abb2"; mainCtx.font = "500 15px " + FONT; mainCtx.textAlign = "center";
      mainCtx.fillText(S.mode === "layout" ? "Choose Add and click here to place LEDs, or start from a board on the right." : "No LEDs yet. Place them in Layout first.", w / 2, h / 2);
      mainCtx.textAlign = "start";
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
          c = led.zone ? getZoneColor(led.zone) : "#34353a";
        } else {
          c = "#17181b";
        }
      } else {
        c = led.zone ? getZoneColor(led.zone) : "#34353a";
      }

      // glow
      if (S.mode === "animate" && c !== "#383838" && c !== "#000000") {
        mainCtx.shadowColor = c;
        mainCtx.shadowBlur = 12 * S.zoom * dpr();
      }

      mainCtx.fillStyle = c;
      mainCtx.beginPath();
      mainCtx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      if (Picture.visible() && c !== "#ffffff") mainCtx.globalAlpha = 0.5;       // the LED in the photo stays in sight
      mainCtx.fill();
      mainCtx.globalAlpha = 1;
      mainCtx.shadowBlur = 0;

      // border
      mainCtx.strokeStyle = Picture.visible() ? "rgba(255,255,255,.9)" : c === "#000000" || c === "#17181b" ? "rgba(255,255,255,.34)" : "rgba(255,255,255,.14)";
      mainCtx.lineWidth = 1;
      mainCtx.stroke();
      // Selected: a white ring with a gap, so it also shows around a white LED.
      if (S.selected[led.id] && !(S.phone && S.playing)) {
        mainCtx.strokeStyle = "#fff"; mainCtx.lineWidth = 2;
        mainCtx.beginPath(); mainCtx.arc(sp.x, sp.y, r + (S.phone ? Math.min(3, 1 + r * 0.15) : 3.5), 0, Math.PI * 2); mainCtx.stroke();
      }

      // address label
      if (S.showAddresses && led.address >= 0 && S.mode !== "animate" && r >= 8) {
        mainCtx.fillStyle = c === "#ffffff" ? "#000" : "#fff";
        var fs = Math.max(7, Math.min(11, r * 0.8));
        mainCtx.font = "600 " + fs + "px " + FONT;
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
      mainCtx.fillStyle = "#fff";
      mainCtx.beginPath();
      mainCtx.arc(sp.x, sp.y, 5, 0, Math.PI * 2);
      mainCtx.fill();
    }
  }

  function renderOverlay() {
    var w = view.w, h = view.h;
    overCtx.clearRect(0, 0, w, h);

    // box select rect
    if (S.boxStart && S.boxEnd) {
      var bx = Math.min(S.boxStart.x, S.boxEnd.x);
      var by = Math.min(S.boxStart.y, S.boxEnd.y);
      var bw = Math.abs(S.boxEnd.x - S.boxStart.x);
      var bh = Math.abs(S.boxEnd.y - S.boxStart.y);
      overCtx.fillStyle = "rgba(255, 255, 255, .08)";
      overCtx.strokeStyle = "rgba(255, 255, 255, .7)";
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
  // What a click or tap on a dot does in Map mode.
  function mapPick(hit, add) {
    if (S.scanning) {
      Object.keys(S.leds).forEach(function (k) { if (S.leds[k].address === S.scanAddr) S.leds[k].address = -1; });
      hit.address = S.scanAddr;
      scanNext();
      return;
    }
    if (add) {
      if (S.selected[hit.id]) delete S.selected[hit.id];
      else S.selected[hit.id] = true;
    } else {
      S.selected = {};
      S.selected[hit.id] = true;
    }
    // Light the real LED, so the mapping can be checked by clicking around.
    S.probe = hit.address; S.mapHold = true;
    updateSelCount();
    render();
  }

  // ── Fingers on the LEDs ──
  // Tap a dot to choose it, or sweep across several. Taps and sweeps add up until
  // a color is given; the next one after that starts over. Two fingers zoom.
  var touch = null;
  function touchDown(e) {
    var sc = canvasXY(e);
    touch = { from: sc, last: sc, moved: false, before: Object.assign({}, S.selected), fresh: S.fresh };
    S.dragging = true; S.dragMode = "touch";
  }
  function sweep(a, b) {
    var steps = Math.max(1, Math.ceil(dist(a.x, a.y, b.x, b.y) / 5));
    for (var i = 0; i <= steps; i++) {
      var hit = ledAtScreen(lerp(a.x, b.x, i / steps), lerp(a.y, b.y, i / steps));
      if (hit) S.selected[hit.id] = true;
    }
  }
  function touchMove(sc) {
    if (!touch.moved && dist(sc.x, sc.y, touch.from.x, touch.from.y) < 9) return;
    if (S.mode === "map") {
      S.viewX -= (sc.x - touch.last.x) / S.zoom; S.viewY -= (sc.y - touch.last.y) / S.zoom;
      S.zoomed = true; hooks.view();
    } else {
      if (!touch.moved && S.fresh) { S.selected = {}; S.fresh = false; }
      sweep(touch.last, sc);
      updateSelCount();
    }
    touch.moved = true; touch.last = sc;
    render();
  }
  function touchUp() {
    var hit = touch.moved ? null : ledAtScreen(touch.from.x, touch.from.y), tap = !touch.moved;
    touch = null;
    if (S.mode === "map") { if (hit) mapPick(hit, false); return; }
    if (tap) {
      if (!hit) S.selected = {};
      else if (S.fresh) { S.selected = {}; S.selected[hit.id] = true; }
      else if (S.selected[hit.id]) delete S.selected[hit.id];
      else S.selected[hit.id] = true;
      S.fresh = false;
      updateSelCount();
    }
    if (hooks.picked()) return;            // choosing LEDs for the effect or scene list that is open
    if (selectedIds().length) openPop(0, 0); else closePop();
  }
  // Or the browser takes a quick sweep for a scroll, and ignores the tap that follows it.
  [mainCanvas, tlCanvas].forEach(function (c) { c.addEventListener("touchstart", function (e) { e.preventDefault(); }, { passive: false }); });
  pinch(container, function () {
    if (touch) { S.selected = touch.before; S.fresh = touch.fresh; touch = null; updateSelCount(); render(); }
    Video.release();
  }, function (k, x, y, dx, dy) {
    if (Video.active()) { Video.pinch(k, dx, dy); return; }
    var w = screenToWorld(x - dx, y - dy);
    S.zoom = Math.max(0.1, Math.min(10, S.zoom * k));
    S.viewX = w.x - x / S.zoom; S.viewY = w.y - y / S.zoom;
    S.zoomed = true; hooks.view();
    updateZoom(); render();
  });

  mainCanvas.addEventListener("pointerdown", function (e) {
    if (S.phone) { if (e.button === 0) touchDown(e); return; }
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
    if (Picture.moving()) {
      Picture.grab(screenToWorld(sc.x, sc.y), S.zoom);
      S.dragging = true; S.dragMode = "picture";
      return;
    }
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
        mapPick(hit, e.shiftKey);
        return;
      }
      if (!S.scanning) {
        S.probe = -1;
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

  window.addEventListener("pointermove", function (e) {
    if (!S.dragging) return;
    var sc = canvasXY(e);

    if (S.dragMode === "touch") touchMove(sc);
    else if (S.dragMode === "picture") { Picture.drag(screenToWorld(sc.x, sc.y)); render(); }
    else if (S.dragMode === "pan") {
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

  function letGo() {
    if (S.dragMode === "touch") { S.dragging = false; S.dragMode = null; touchUp(); }
    if (S.dragMode === "picture") Picture.drop();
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
  }
  window.addEventListener("pointerup", letGo);
  window.addEventListener("pointercancel", letGo);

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
      Picture.done();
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
      S.blocks.forEach(function (b) { delete b.colors[id]; });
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
    if (S.phone && mode === "layout") mode = "animate";      // drawing the layout is for the computer
    S.mode = document.body.dataset.mode = mode;
    if (mode !== "animate" && Video.active()) Video.close();
    if (mode === "map") S.mapHold = true;
    if (mode !== "map") { S.probe = -1; S.scanning = false; updateScanUI(); }
    modeBtns.forEach(function (b) { b.classList.toggle("active", b.dataset.mode === mode); });
    document.getElementById("layout-tools").classList.toggle("hidden", mode !== "layout");
    document.getElementById("prop-layout").classList.toggle("hidden", mode !== "layout");
    document.getElementById("prop-animate").classList.toggle("hidden", mode !== "animate");
    document.getElementById("prop-map").classList.toggle("hidden", mode !== "map");
    document.getElementById("timeline-area").classList.toggle("hidden", mode !== "animate");
    document.getElementById("library").classList.toggle("hidden", mode !== "animate");
    strips.clear();
    S.selected = {};
    S.lineStart = null;
    closePop();
    hooks.mode();
    if (mode === "map") renderZoneList();
    if (mode === "animate") { renderBlockProps(); renderTimeline(); }
    updateSelCount();
    resizeCanvases();
    // The timeline takes some of the height; keep the whole board in sight.
    if (mode === "animate" && Object.keys(S.leds).some(function (id) {
      var p = worldToScreen(S.leds[id].x, S.leds[id].y);
      return p.x < 0 || p.y < 0 || p.x > view.w || p.y > view.h;
    })) fitView();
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
  //  Blocks (AE-style layers; index 0 = top row)
  // ══════════════════════════════════════
  var blockPropsEl = document.getElementById("block-props");
  var blockName    = document.getElementById("block-name");
  var blockStart   = document.getElementById("block-start");
  var blockLength  = document.getElementById("block-length");
  var blockInType  = document.getElementById("block-in-type");
  var blockInDur   = document.getElementById("block-in-dur");
  var blockOutType = document.getElementById("block-out-type");
  var blockOutDur  = document.getElementById("block-out-dur");
  var MIN_LEN = 50;

  function selectedIds() { return Object.keys(S.selected).map(Number); }

  function ledLabel(id) {
    var l = S.leds[id];
    return l && l.address >= 0 ? "LED " + l.address : "Dot " + id;
  }

  function blockEnd(b) { return b.start + b.length; }
  function blockActiveAt(b, t) { return t >= b.start && t < blockEnd(b); }

  function topBlockAt(t) {
    for (var i = 0; i < S.blocks.length; i++) if (blockActiveAt(S.blocks[i], t)) return i;
    return -1;
  }

  // Block that color edits go to: the selected one, else the top one under the playhead.
  function targetBlockIndex() {
    return S.activeBlock >= 0 ? S.activeBlock : topBlockAt(S.playhead);
  }

  function fitDuration(end) {
    if (end > S.duration) { S.duration = end; durInput.value = S.duration; }
  }

  function refreshAnim() {
    strips.clear(); fxCache.clear();
    renderBlockProps();
    renderTimeline();
    render();
    hooks.refresh();
  }

  // atPlayhead: start a new empty block there; otherwise append after the last block
  // ends, starting as a copy of it.
  function addBlock(atPlayhead) {
    var start = 0, src = null;
    if (atPlayhead) start = Math.round(S.playhead / 10) * 10;
    else S.blocks.forEach(function (b) { if (blockEnd(b) >= start) { start = blockEnd(b); src = b; } });
    var b = {
      name: "Block " + (S.nextBlock++),
      start: start, length: 1000,
      inType: "hold", inDur: 250, outType: "hold", outDur: 250,
      colors: src ? Object.assign({}, src.colors) : {}
    };
    S.blocks.unshift(b);
    fitDuration(blockEnd(b));
    S.activeBlock = 0;
    S.playhead = start;
    refreshAnim();
    return 0;
  }

  // ── Effects ──
  // Puts a new effect block on top, on the selected LEDs or on all of them.
  function addEffect(type, start) {
    var t = FX.type(type), ids = selectedIds(), color = HSV.v > 0 ? hsvHex() : "#ffffff", colors = {};
    if (!ids.length) ids = Object.keys(S.leds);
    if (!ids.length) { tell("Add some LEDs in Layout mode first."); return; }
    ids.forEach(function (id) { colors[id] = color; });
    var b = {
      name: t.name, start: S.phone ? 0 : Math.max(0, Math.round(start)), length: t.fit ? 1000 : 3000,
      inType: "hold", inDur: 250, outType: "hold", outDur: 250,
      colors: colors, effect: FX.create(type)
    };
    S.blocks.unshift(b);
    S.nextBlock++;
    fitDuration(blockEnd(b));
    S.activeBlock = 0;
    S.playhead = b.start;
    closePop();
    refreshAnim();
    hooks.added();
  }

  // A clip from the video tool, as a new block on top.
  function addClip(clip, name, length, start) {
    var colors = {};
    clip.leds.forEach(function (id) { colors[id] = "#2aa198"; });     // which LEDs; the clip has the colors
    var b = {
      name: name, start: S.phone ? 0 : start != null ? Math.max(0, Math.round(start)) : Math.round(S.playhead / 10) * 10, length: length,
      inType: "hold", inDur: 250, outType: "hold", outDur: 250, colors: colors, video: clip
    };
    S.blocks.unshift(b);
    S.nextBlock++;
    fitDuration(blockEnd(b));
    S.activeBlock = 0;
    S.playhead = b.start;
    refreshAnim();
    if (start == null) checkpoint();       // a scene still has a few things to set
  }

  // ── Scenes on chosen LEDs ──
  // The controller plays its own scenes on a whole output. Here a scene is recorded
  // onto the chosen LEDs as a clip, which every firmware that plays video can show.
  // Rounds of its cycle after which a pattern repeats exactly; "all" is one round per color.
  var REPEATS = { 2: 1, 6: 1, 12: 1, 14: 1, 19: 1, 25: 1, 27: 1, 3: "all", 4: "all", 5: "all", 7: "all", 8: "all", 9: "all", 11: "all", 17: "all", 18: "all", 24: "all" };
  function sceneLook(s) {          // with your own colors from the phone app, if you changed them there
    var own = null;
    try { own = JSON.parse(localStorage.getItem("rgb-ctrl")).colors[s.name]; } catch (e) {}
    return { fx: s.fx, colors: own && own.length ? own : s.colors, size: s.size, cycle: s.cycle, flags: s.flags };
  }
  function roomLeft() {
    return S.blocks.reduce(function (left, b) {
      return left - 60 - (b.video ? b.video.frames * b.video.leds.length + b.video.leds.length * 7 + 800 : Object.keys(b.colors).length * 7);
    }, Video.LIMIT);
  }
  function addScene(name, start) {
    var look = sceneLook(LOOKS.find(name));
    var ids = ledsInChainOrder().map(function (l) { return l.id; }).filter(function (id) { return !count(S.selected) || S.selected[id]; }), n = ids.length;
    if (!n) { tell("Add some LEDs in Layout mode first."); return; }
    var draw = LOOKS.sampler(look), before = S.duration;
    if (look.fx === 1 || look.cycle >= 60000) {        // it stands still: plain colors will do
      var still = {};
      ids.forEach(function (id, i) { var c = draw(i, n, 0, 0); still[id] = rgbToHex(c[0], c[1], c[2]); });
      S.blocks.unshift({ name: name, start: S.phone ? 0 : Math.max(0, Math.round(start)), length: 3000, inType: "hold", inDur: 250, outType: "hold", outDur: 250, colors: still });
      S.nextBlock++; S.activeBlock = 0; S.playhead = S.blocks[0].start;
      fitDuration(blockEnd(S.blocks[0]));
      finishScene(before);
      return;
    }
    var most = Math.floor(Math.min(roomLeft() - n * 7 - 900, Math.max(16000, n * 100)) / n);
    if (most < 12) { tell("This animation is full. Moving scenes and videos take up the controller's space, so delete or shorten one first."); return; }
    var nc = look.colors.length - (look.flags & 8 && look.colors.length > 1 ? 1 : 0), rounds = REPEATS[look.fx] === "all" ? nc : REPEATS[look.fx];
    var ms = look.fx === 22 ? 60 : look.cycle < 600 ? 30 : 50, loop = rounds * look.cycle, frames, blend = 0, step;
    if (loop && loop / most <= 100) {
      frames = Math.max(2, Math.min(most, Math.round(loop / ms)));
      step = loop / frames; ms = Math.round(step);
    } else {               // never quite repeats, so its end is faded into its start
      frames = Math.min(Math.floor(most * 0.9), Math.round(Math.max(4000, Math.min(9000, look.cycle * 6)) / ms));
      blend = Math.min(frames >> 2, Math.round(800 / ms)); step = ms;
    }
    var all = [];
    for (var f = 0; f < frames; f++) {
      for (var i = 0; i < n; i++) {
        var c = draw(i, n, Math.floor(f * step), 0);
        if (f < blend) {
          var end = draw(i, n, Math.floor((frames + f) * step), 0), k = (f + 1) / (blend + 1);
          c = c.map(function (v, j) { return Math.round(lerp(end[j], v, k)); });
        }
        all.push(c[0] << 16 | c[1] << 8 | c[2]);
      }
    }
    addClip(Video.pack(ids, ms, frames, all), name, frames * ms * Math.max(1, Math.ceil(2500 / (frames * ms))), start);
    finishScene(before);
  }
  // Scenes fill the animation: the new one runs to the end, and if it made the
  // animation longer, whatever ran from start to end before still does.
  function finishScene(before) {
    var b = S.blocks[0];
    b.length = Math.max(b.length, S.duration - b.start);
    if (S.duration > before) S.blocks.forEach(function (o) { if (o !== b && !o.start && o.length === before) o.length = S.duration; });
    closePop(); refreshAnim(); checkpoint(); hooks.added();
  }
  function count(o) { return Object.keys(o).length; }

  // Changes the effect on a block, filling the block with LEDs if it has none.
  function setEffect(b, type) {
    if (!type) { delete b.effect; return; }
    var old = b.effect;
    b.effect = FX.create(type);
    if (old) {
      b.effect.order = old.order;
      if (b.name === FX.type(old.type).name) b.name = FX.type(type).name;
    }
    if (!Object.keys(b.colors).length) {
      var ids = selectedIds(), color = HSV.v > 0 ? hsvHex() : "#ffffff";
      (ids.length ? ids : Object.keys(S.leds)).forEach(function (id) { b.colors[id] = color; });
    }
  }

  var fxType = document.getElementById("fx-type"), fxOrder = document.getElementById("fx-order");
  var fxSize = document.getElementById("fx-size"), fxCycle = document.getElementById("fx-cycle"), fxFit = document.getElementById("fx-fit");
  function addOption(sel, value, text) {
    var o = document.createElement("option");
    o.value = value; o.textContent = text; sel.appendChild(o);
  }
  addOption(fxType, "", "None (still)");
  FX.TYPES.forEach(function (t) { addOption(fxType, t.id, t.name); });
  FX.ORDERS.forEach(function (o) { addOption(fxOrder, o.id, o.name); });

  function renderEffectProps(b) {
    var fx = b.effect, t = fx && FX.type(fx.type);
    var info = document.getElementById("vid-info");
    info.classList.toggle("hidden", !b.video);
    if (b.video) info.textContent = "Recorded on " + b.video.leds.length + " LEDs. It repeats every " + (b.video.frames * b.video.ms / 1000).toFixed(1) + "s for as long as the block is."; 
    document.getElementById("fx-head").classList.toggle("hidden", !!b.video);
    fxType.value = fx ? fx.type : "";
    document.getElementById("fx-opts").classList.toggle("hidden", !fx);
    if (!fx) return;
    fxOrder.value = fx.order;
    // These light every LED together or at random, so direction means nothing.
    fxOrder.parentNode.classList.toggle("hidden", ["twinkle", "pulse", "strobe"].indexOf(fx.type) >= 0);
    document.getElementById("fx-size-row").classList.toggle("hidden", !t.size);
    document.getElementById("fx-size-label").textContent = t.size || "";
    fxSize.value = fx.size;
    document.getElementById("fx-size-val").textContent = fx.size + "%";
    document.getElementById("fx-cycle-row").classList.toggle("hidden", fx.fit);
    fxCycle.value = fx.cycle;
    fxFit.checked = fx.fit;
  }

  // Palette: every tile plays its own effect on a short strip.
  var fxTiles = FX.TYPES.map(function (t) {
    var el = document.createElement("div"), cv = document.createElement("canvas"), label = document.createElement("span");
    el.className = "fx-tile"; el.draggable = true; el.dataset.effect = t.id;
    el.title = "Drag onto the timeline, or click to add at the playhead";
    cv.width = 160; cv.height = 8;
    label.textContent = t.name;
    el.appendChild(cv); el.appendChild(label);
    document.getElementById("fx-grid").appendChild(el);
    el.addEventListener("click", function () { addEffect(t.id, S.playhead); });
    el.addEventListener("dragstart", function (e) {
      e.dataTransfer.setData("text/plain", t.id);
      e.dataTransfer.effectAllowed = "copy";
      S.fxDrag = t.id;
    });
    el.addEventListener("dragend", function () { S.fxDrag = S.fxDrop = null; renderTimeline(); });
    var demo = { effect: FX.create(t.id), length: 1600, colors: {} }, leds = [];
    for (var i = 0; i < 16; i++) { leds.push({ id: i, x: i, y: 0, address: i }); demo.colors[i] = "#ffffff"; }
    return { ctx: cv.getContext("2d"), fx: FX.prepare(demo, leds) };
  });
  setInterval(function () {
    if (S.mode !== "animate") return;
    var now = performance.now();
    fxTiles.forEach(function (tile) {
      tile.ctx.clearRect(0, 0, 160, 8);
      for (var i = 0; i < 16; i++) {
        var r = FX.sample(tile.fx, i, now);
        tile.ctx.globalAlpha = r.a;
        tile.ctx.fillStyle = r.rgb ? "rgb(" + r.rgb.join() + ")" : "#fff";
        tile.ctx.fillRect(i * 10, 0, 10, 8);
        tile.ctx.globalAlpha = 1;
      }
    });
  }, 50);

  // The scenes from the phone app, one group at a time.
  var sceneCats = document.getElementById("scene-cats"), sceneList = document.getElementById("scene-list"), sceneTiles = [], sceneCat = "";
  function favorites() { try { return JSON.parse(localStorage.getItem("rgb-ctrl")).favorites || []; } catch (e) { return []; } }
  function showScenes(cat) {
    var favs = favorites();
    sceneCat = cat;
    [].forEach.call(sceneCats.children, function (b) { b.classList.toggle("active", b.dataset.group === cat); });
    sceneList.innerHTML = "";
    // Music scenes need a microphone to follow, so they stay in the app.
    sceneTiles = LOOKS.SCENES.filter(function (s) { return s.fx !== LOOKS.MUSIC && (cat === "Favorites" ? favs.indexOf(s.name) >= 0 : s.cat === cat); }).map(function (s) {
      var el = document.createElement("div"), cv = document.createElement("canvas"), label = document.createElement("span");
      el.className = "fx-tile"; el.draggable = !S.phone; el.dataset.sceneName = s.name;
      el.title = "Drag onto the timeline, or click to add at the playhead";
      cv.width = 160; cv.height = 8; label.textContent = s.name;
      el.appendChild(cv); el.appendChild(label); sceneList.appendChild(el);
      el.addEventListener("click", function () { addScene(s.name, S.playhead); });
      el.addEventListener("dragstart", function (e) { e.dataTransfer.setData("text/plain", s.name); e.dataTransfer.effectAllowed = "copy"; S.fxDrag = "scene:" + s.name; });
      el.addEventListener("dragend", function () { S.fxDrag = S.fxDrop = null; renderTimeline(); });
      return { ctx: cv.getContext("2d"), draw: LOOKS.sampler(sceneLook(s)) };
    });
  }
  (favorites().length ? ["Favorites"] : []).concat(LOOKS.CATS).forEach(function (cat) {
    var b = document.createElement("button");
    b.className = "chip"; b.textContent = cat; b.dataset.group = cat;
    b.addEventListener("click", function () { showScenes(cat); });
    sceneCats.appendChild(b);
  });
  showScenes("Popular");
  setInterval(function () {
    if (S.mode !== "animate" || document.hidden || !sceneList.offsetParent) return;
    var t = Math.floor(performance.now());
    sceneTiles.forEach(function (tile) {
      for (var i = 0; i < 32; i++) { tile.ctx.fillStyle = "rgb(" + tile.draw(i, 32, t, 0).map(function (v) { return Math.max(26, v); }).join() + ")"; tile.ctx.fillRect(i * 5, 0, 5, 8); }
    });
  }, 50);
  // What was dragged from the lists: an effect, or "scene:" and its name.
  function dropNew(what, t) { if (what.indexOf("scene:") === 0) addScene(what.slice(6), t); else addEffect(what, t); }

  function selectBlock(i) {
    S.activeBlock = i;
    var b = S.blocks[i];
    if (b && !blockActiveAt(b, S.playhead)) {
      S.playhead = b.start + (b.inType === "hold" ? 0 : Math.min(b.inDur, b.length / 2));
    }
    refreshAnim();
  }

  function deleteBlock(i) {
    if (i < 0 || i >= S.blocks.length) return;
    S.blocks.splice(i, 1);
    S.activeBlock = -1;
    closePop();
    refreshAnim();
  }

  function moveLayer(dir) {
    var i = S.activeBlock, j = i + dir;
    if (i < 0 || j < 0 || j >= S.blocks.length) return;
    var tmp = S.blocks[i]; S.blocks[i] = S.blocks[j]; S.blocks[j] = tmp;
    S.activeBlock = j;
    refreshAnim();
  }

  function editBlockIndex() {
    var i = targetBlockIndex();
    if (i < 0 || S.blocks[i].video) return addBlock(true);     // clips can't be painted; color goes on top
    if (i !== S.activeBlock || !blockActiveAt(S.blocks[i], S.playhead)) selectBlock(i);
    return i;
  }

  // hex null = clear (LED shows through to lower rows)
  function setSelectionColor(hex) {
    var ids = selectedIds();
    if (!ids.length || (!hex && targetBlockIndex() < 0)) return;     // nothing to clear
    var b = S.blocks[editBlockIndex()];
    ids.forEach(function (id) {
      if (hex) b.colors[id] = hex;
      else delete b.colors[id];
    });
    S.fresh = true;
    refreshAnim();
  }

  function renderBlockProps() {
    var b = S.blocks[S.activeBlock];
    blockPropsEl.classList.toggle("hidden", !b);
    document.getElementById("block-none").classList.toggle("hidden", !!b);
    if (!b) return;
    if (document.activeElement !== blockName) blockName.value = b.name;
    blockStart.value = Math.round(b.start);
    blockLength.value = Math.round(b.length);
    blockInType.value = b.inType;
    blockInDur.value = b.inDur;
    blockInDur.disabled = b.inType === "hold";
    blockOutType.value = b.outType;
    blockOutDur.value = b.outDur;
    blockOutDur.disabled = b.outType === "hold";
    renderEffectProps(b);
  }

  function onBlock(fn) {
    return function () {
      var b = S.blocks[S.activeBlock];
      if (!b) return;
      fn(b);
      refreshAnim();
    };
  }
  blockName.addEventListener("input", onBlock(function (b) { b.name = blockName.value; }));
  blockStart.addEventListener("change", onBlock(function (b) {
    b.start = Math.max(0, parseInt(blockStart.value) || 0);
    fitDuration(blockEnd(b));
  }));
  blockLength.addEventListener("change", onBlock(function (b) {
    b.length = Math.max(MIN_LEN, parseInt(blockLength.value) || 1000);
    fitDuration(blockEnd(b));
  }));
  blockInType.addEventListener("change", onBlock(function (b) { b.inType = blockInType.value; }));
  blockInDur.addEventListener("change", onBlock(function (b) { b.inDur = Math.max(0, parseInt(blockInDur.value) || 0); }));
  blockOutType.addEventListener("change", onBlock(function (b) { b.outType = blockOutType.value; }));
  blockOutDur.addEventListener("change", onBlock(function (b) { b.outDur = Math.max(0, parseInt(blockOutDur.value) || 0); }));

  fxType.addEventListener("change", onBlock(function (b) { setEffect(b, fxType.value); }));
  fxOrder.addEventListener("change", onBlock(function (b) { b.effect.order = fxOrder.value; }));
  fxSize.addEventListener("input", onBlock(function (b) { b.effect.size = parseInt(fxSize.value); }));
  fxCycle.addEventListener("change", onBlock(function (b) { b.effect.cycle = Math.max(20, parseInt(fxCycle.value) || 1000); }));
  fxFit.addEventListener("change", onBlock(function (b) { b.effect.fit = fxFit.checked; }));

  document.getElementById("btn-add-block").addEventListener("click", function () { addBlock(false); });
  document.getElementById("btn-del-block").addEventListener("click", function () { deleteBlock(S.activeBlock); });
  document.getElementById("btn-block-delete").addEventListener("click", function () { deleteBlock(S.activeBlock); });
  document.getElementById("btn-layer-up").addEventListener("click", function () { moveLayer(-1); });
  document.getElementById("btn-layer-down").addEventListener("click", function () { moveLayer(1); });

  durInput.addEventListener("change", function () {
    S.duration = Math.max(100, parseInt(durInput.value) || 2000);
    durInput.value = S.duration;
    renderTimeline();
  });
  loopInput.addEventListener("change", function () { S.loop = loopInput.checked; });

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
    var c = popWheel.getContext("2d"), size = popWheel.width, r = size / 2, u = size / 180;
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
    c.lineWidth = u; c.strokeStyle = "#000";
    c.beginPath(); c.arc(mx, my, 7.5 * u, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 2 * u; c.strokeStyle = "#fff";
    c.beginPath(); c.arc(mx, my, 6 * u, 0, Math.PI * 2); c.stroke();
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
    var k = targetBlockIndex();       // the first color may just have made the block
    if (k >= 0) popTitle.textContent = popTitle.textContent.replace(/ · .*/, function () { return " · " + S.blocks[k].name; });
    hooks.refresh();
  }

  function popOpen() { return !pop.classList.contains("hidden"); }

  // Which LEDs and block the picker is about, and the color they have now.
  function readPop() {
    var ids = selectedIds(), k = targetBlockIndex();
    if (k >= 0 && S.blocks[k].video) k = -1;
    popTitle.textContent = (ids.length === 1 ? ledLabel(ids[0]) : ids.length + " LEDs") +
      " · " + (k >= 0 ? S.blocks[k].name : "new block");
    var cur = k >= 0 ? S.blocks[k].colors[ids[0]] : null;
    if (!cur && S.blocks.length) cur = getLedColor(ids[0]);
    if (cur) {
      var hsv = hexToHsv(cur);
      HSV.v = hsv.v;
      if (hsv.v > 0) { HSV.h = hsv.h; HSV.s = hsv.s; }
    }
    syncPopControls();
  }

  var popAnchor = null, popMoved = false;      // moved: you dragged it, so it stays put until closed
  function openPop(sx, sy) {
    if (!selectedIds().length) { closePop(); return; }
    var was = popOpen();
    readPop();
    pop.classList.remove("hidden");
    popAnchor = { x: sx, y: sy };
    hooks.pop(true);
    if (S.phone) return;
    placePop(was);
  }

  // Finds the spot that hides none of the LEDs being colored, then as few others
  // as possible, then the nearest. stay: leave it where it is if that is fine already.
  function placePop(stay) {
    if (popMoved || S.phone) return;
    var c = container.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight, pad = S.nodeR * S.zoom + 6;
    var pts = Object.keys(S.leds).map(function (id) {
      var p = worldToScreen(S.leds[id].x, S.leds[id].y);
      return { x: p.x + c.left, y: p.y + c.top, w: S.selected[id] ? 1000 : 15 };
    }).filter(function (p) { return p.x > c.left && p.x < c.right && p.y > c.top && p.y < c.bottom; });
    function hides(x, y) {
      var n = 0;
      pts.forEach(function (p) { if (p.x > x - pad && p.x < x + pw + pad && p.y > y - pad && p.y < y + ph + pad) n += p.w; });
      return n;
    }
    if (stay && hides(pop.offsetLeft, pop.offsetTop) < 1000) return;
    var x0 = c.left + 8, x1 = Math.max(x0, c.right - pw - 8), y0 = Math.min(c.top + 8, window.innerHeight - ph - 8), y1 = Math.max(y0, c.bottom - ph - 8);
    var ax = popAnchor.x + c.left, ay = popAnchor.y + c.top, best = Infinity, bx = x0, by = y0;
    for (var i = 0; i <= 40; i++) for (var j = 0; j <= (y1 > y0 ? 12 : 0); j++) {
      var x = x0 + (x1 - x0) * i / 40, y = y0 + (y1 - y0) * j / 12;
      var far = dist(ax, ay, Math.max(x, Math.min(ax, x + pw)), Math.max(y, Math.min(ay, y + ph))) + Math.abs(y + ph / 2 - ay) * 0.2;
      var score = hides(x, y) + far * 0.1;
      if (score < best) { best = score; bx = x; by = y; }
    }
    pop.style.left = Math.round(bx) + "px";
    pop.style.top = Math.round(by) + "px";
  }

  function closePop() { var was = popOpen(); pop.classList.add("hidden"); popMoved = false; if (was) hooks.pop(false); }

  // Its top edge is a handle.
  var popDrag = null;
  pop.querySelector(".cp-head").addEventListener("pointerdown", function (e) {
    if (S.phone || e.button !== 0 || e.target.closest("button")) return;
    e.preventDefault();
    popDrag = { x: e.clientX - pop.offsetLeft, y: e.clientY - pop.offsetTop };
  });
  window.addEventListener("pointermove", function (e) {
    if (!popDrag) return;
    popMoved = true;
    pop.style.left = Math.max(0, Math.min(window.innerWidth - pop.offsetWidth, e.clientX - popDrag.x)) + "px";
    pop.style.top = Math.max(0, Math.min(window.innerHeight - 40, e.clientY - popDrag.y)) + "px";
  });
  ["pointerup", "pointercancel"].forEach(function (t) { window.addEventListener(t, function () { popDrag = null; }); });

  var wheelDragging = false;
  function wheelPick(e) {
    var rect = popWheel.getBoundingClientRect(), r = rect.width / 2;
    var dx = e.clientX - rect.left - r, dy = e.clientY - rect.top - r;
    HSV.h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    HSV.s = Math.min(1, Math.sqrt(dx * dx + dy * dy) / r);
    if (HSV.v === 0) HSV.v = 1;
    popApply();
  }
  popWheel.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    wheelDragging = true;
    wheelPick(e);
  });
  window.addEventListener("pointermove", function (e) { if (wheelDragging) wheelPick(e); });
  ["pointerup", "pointercancel"].forEach(function (t) { window.addEventListener(t, function () { wheelDragging = false; }, true); });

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
  document.getElementById("cp-clear").addEventListener("click", function () { setSelectionColor(null); });
  document.getElementById("cp-close").addEventListener("click", closePop);

  // ══════════════════════════════════════
  //  Timeline
  // ══════════════════════════════════════
  var TL = { headerH: 26, rowH: 38, labelW: 120, pxPerMs: 0.15, edge: 6, zoom: 1, scrollPx: 0, maxScroll: 0, maxPx: 4 };
  // left: where the blocks may start to show. On a phone the names are inside the blocks.
  function tlGeometry() { Object.assign(TL, S.phone ? { headerH: 28, rowH: 54, labelW: 20, left: 0, padR: 20 } : { headerH: 26, rowH: 38, labelW: 120, left: 119, padR: 30 }); }
  tlGeometry();
  var tlScroll     = document.getElementById("timeline-scroll");
  var hScroll      = document.getElementById("timeline-hscroll");
  var hScrollInner = document.getElementById("timeline-hscroll-inner");
  var zoomSlider   = document.getElementById("tl-zoom");

  function tlViewW() { return Math.max(200, tlScroll.clientWidth); }
  function tlFitPx() { return Math.max(0.005, (tlViewW() - TL.labelW - TL.padR) / S.duration); }
  function tlMaxZoom() { return Math.max(1, TL.maxPx / tlFitPx()); }
  // Zoom is relative to "whole timeline fits"; scrollPx is the horizontal pan in pixels.
  function tlLayout() {
    TL.zoom = Math.max(1, Math.min(tlMaxZoom(), TL.zoom));
    TL.pxPerMs = tlFitPx() * TL.zoom;
    var contentW = S.duration * TL.pxPerMs + TL.padR;
    TL.maxScroll = Math.max(0, contentW - (tlViewW() - TL.labelW));
    TL.scrollPx = Math.max(0, Math.min(TL.scrollPx, TL.maxScroll));
  }
  function tlX(t) { return TL.labelW + t * TL.pxPerMs - TL.scrollPx; }
  function tlTimeRaw(x) { return Math.max(0, (x - TL.labelW + TL.scrollPx) / TL.pxPerMs); }
  function tlTime(x) { return Math.min(S.duration, tlTimeRaw(x)); }
  function rulerLabel(t, step) {
    return step >= 1000 ? (t / 1000) + "s" : (t / 1000).toFixed(step >= 100 ? 2 : 3) + "s";
  }
  function tlPos(e) {
    var rect = tlCanvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function ledsInChainOrder() {
    return Object.keys(S.leds).map(function (k) { return S.leds[k]; }).sort(function (a, b) {
      if ((a.address >= 0) !== (b.address >= 0)) return a.address >= 0 ? -1 : 1;
      return a.address !== b.address ? a.address - b.address : a.id - b.id;
    });
  }

  // Opacity ramp drawn like an AE opacity curve: shaded above, curve line on top.
  function drawRamp(c, x, y, w, h, type, rising) {
    var fn = EASE[type] || EASE.linear;
    function curve() {
      for (var s = 0; s <= 16; s++) {
        var p = s / 16;
        var px = rising ? x + p * w : x + w - p * w;
        var py = y + h - fn(p) * h;
        if (s === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
    }
    c.beginPath(); curve();
    c.lineTo(rising ? x : x + w, y);
    c.closePath();
    c.fillStyle = "rgba(0,0,0,.55)"; c.fill();
    c.beginPath(); curve();
    c.strokeStyle = "rgba(255,255,255,.8)"; c.lineWidth = 1; c.stroke();
  }

  // What a block looks like, as one color per LED in wiring order: the same
  // idea as the strip under each scene in the phone app.
  var strips = new Map();
  function stripOf(b, chain) {
    var out = strips.get(b);
    if (out) return out;
    out = [];
    // The moment that shows the effect best. Pulse and strobe are all on or all off, so show them on.
    var fx = b.effect && fxOf(b), whole = b.effect && (b.effect.type === "pulse" || b.effect.type === "strobe");
    var t = b.video ? Math.min(b.length, b.video.frames * b.video.ms) / 3 : fx ? fx.cycle * 0.4 : 0;
    chain.forEach(function (led) {
      var col = b.colors[led.id];
      if (!col) return;
      if (b.video) col = clipColor(b, led.id, t) || "#000000";
      else if (fx && !whole) {
        var s = FX.sample(fx, led.id, t);
        if (s.rgb) col = rgbToHex(s.rgb[0], s.rgb[1], s.rgb[2]);
        col = lerpColor("#000000", col, s.a);
      }
      out.push(col);
    });
    strips.set(b, out);
    return out;
  }
  function roundBox(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function shorten(c, text, w) {
    if (c.measureText(text).width <= w) return text;
    while (text && c.measureText(text + "\u2026").width > w) text = text.slice(0, -1);
    return text + "\u2026";
  }

  function renderTimeline() {
    var w = tlViewW();
    var h = Math.max(TL.headerH + Math.max(1, S.blocks.length) * TL.rowH + 8, tlScroll.clientHeight - 2);
    tlLayout();
    sharp(tlCanvas, tlCtx, w, h);
    tlCanvas.style.width = w + "px"; tlCanvas.style.height = h + "px";
    var c = tlCtx;
    c.clearRect(0, 0, w, h);

    var chain = ledsInChainOrder();
    S.blocks.forEach(function (b, i) {
      var y = TL.headerH + i * TL.rowH, active = i === S.activeBlock;

      // row name
      c.fillStyle = active ? "#fff" : "#a9abb2";
      c.font = (active ? "600 " : "500 ") + "13px " + FONT;
      if (!S.phone) c.fillText(shorten(c, b.name, TL.labelW - 28), 20, y + TL.rowH / 2 + 5);

      // block bar, clipped so it never draws over the row names when panned
      c.save();
      c.beginPath(); c.rect(TL.left, 0, w, h); c.clip();
      var x0 = tlX(b.start), bw = Math.max(4, b.length * TL.pxPerMs), x1 = x0 + bw;
      if (held && held.up && held.b === b) c.globalAlpha = 0.25;       // it is under the finger now
      var by = y + 3, bh = TL.rowH - 6, inset = !S.phone ? 8 : active ? 18 : 12, round = S.phone ? 11 : 8;
      roundBox(c, x0, by, bw, bh, round);
      c.fillStyle = active ? "#34353a" : "#1d1e22"; c.fill();
      c.save(); c.clip();
      if (held && !held.up && held.b === b) {       // fills up while held
        c.fillStyle = "rgba(255,107,107,.45)";
        c.fillRect(x0, by, bw * Math.max(0, (performance.now() - held.t0 - FILL_AFTER) / (HOLD - FILL_AFTER)), bh);
      }
      // its LEDs, as many as there are pixels for
      var strip = stripOf(b, chain), sw = bw - inset * 2, n = Math.min(strip.length, Math.max(1, Math.floor(sw / 2)));
      if (sw > 4 && n) {
        c.save();
        roundBox(c, x0 + inset, by + bh - 14, sw, 7, 3.5); c.clip();
        c.fillStyle = "#000"; c.fillRect(x0 + inset, by + bh - 14, sw, 7);
        for (var k = 0; k < n; k++) {
          c.fillStyle = strip[Math.floor(k * strip.length / n)];
          c.fillRect(x0 + inset + k * sw / n, by + bh - 14, sw / n + 0.5, 7);
        }
        c.restore();
      }
      if (b.inType !== "hold" && b.inDur > 0) {
        drawRamp(c, x0, by, Math.min(b.inDur, b.length) * TL.pxPerMs, bh, b.inType, true);
      }
      if (b.outType !== "hold" && b.outDur > 0) {
        var ow = Math.min(b.outDur, b.length) * TL.pxPerMs;
        drawRamp(c, x1 - ow, by, ow, bh, b.outType, false);
      }
      if (S.phone) {        // the name stays in sight when the block starts off screen
        c.fillStyle = active ? "#fff" : "#cfd0d5"; c.font = "600 14px " + FONT;
        c.fillText(b.name, Math.max(x0 + inset, 12), by + 20);
      }
      c.restore();
      if (active) {
        roundBox(c, x0 + 0.75, by + 0.75, Math.max(2, bw - 1.5), bh - 1.5, round - 0.5);
        c.strokeStyle = "#fff"; c.lineWidth = S.phone ? 2 : 1.5; c.stroke();
        if (S.phone && bw > 30) { c.fillStyle = "#fff"; c.fillRect(x0 + 7, by + 14, 3, 20); c.fillRect(x1 - 10, by + 14, 3, 20); }
      }
      c.restore();
    });

    // where a dragged effect would land
    if (S.fxDrop) {
      c.save();
      c.beginPath(); c.rect(TL.labelW, 0, w, h); c.clip();
      c.strokeStyle = "#fff"; c.lineWidth = 2;
      if (S.fxDrop.i >= 0) {
        var db = S.blocks[S.fxDrop.i];
        c.strokeRect(tlX(db.start) + 1, TL.headerH + S.fxDrop.i * TL.rowH + 5, db.length * TL.pxPerMs - 2, TL.rowH - 10);
      } else {
        c.beginPath(); c.moveTo(tlX(S.fxDrop.t), TL.headerH); c.lineTo(tlX(S.fxDrop.t), h); c.stroke();
      }
      c.restore();
    }

    if (!S.blocks.length) {
      c.fillStyle = "#a9abb2";
      c.font = "400 13px " + FONT;
      c.fillText("Nothing here yet. " + (S.phone ? "Tap" : "Click") + " a dot to color it, or " + (S.phone ? "add" : "drag in") + " an effect.", TL.labelW + (S.phone ? 10 : 8), TL.headerH + TL.rowH / 2 + 5);
    }

    // past-the-end shade over the rows
    c.save();
    c.beginPath(); c.rect(TL.labelW, 0, w, h); c.clip();
    c.fillStyle = "rgba(0,0,0,.6)";
    c.fillRect(tlX(S.duration), TL.headerH, w, h);
    c.restore();

    // ruler, drawn last and pinned to the top of the visible area
    var oy = tlScroll.scrollTop;
    c.fillStyle = "#000";
    c.fillRect(0, oy, w, TL.headerH);
    c.fillStyle = "#26272b";
    c.fillRect(0, oy + TL.headerH - 1, w, 1);
    var steps = [10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 30000, 60000];
    var step = steps[steps.length - 1];
    for (var s = 0; s < steps.length; s++) { if (steps[s] * TL.pxPerMs >= 64) { step = steps[s]; break; } }
    var minor = step / (step === 2000 ? 4 : step >= 30000 ? 6 : 5);
    var t0 = tlTimeRaw(TL.left), t1 = Math.min(S.duration, tlTimeRaw(w));
    c.save();
    c.beginPath(); c.rect(TL.left, oy, w, TL.headerH); c.clip();
    c.fillStyle = "#46484f";
    if (minor * TL.pxPerMs >= 6) {
      for (var n = Math.floor(t0 / minor); n * minor <= t1; n++) c.fillRect(Math.round(tlX(n * minor)), oy + TL.headerH - 4, 1, 3);
    }
    c.fillStyle = "#a9abb2";
    c.font = "500 11px " + FONT;
    for (var m = Math.floor(t0 / step); m * step <= t1; m++) {
      var x = Math.round(tlX(m * step));
      c.fillRect(x, oy + TL.headerH - 8, 1, 7);
      var label = rulerLabel(m * step, step), lw = c.measureText(label).width;
      c.fillText(label, x + 4 + lw > w ? x - 4 - lw : x + 4, oy + TL.headerH - 10);
    }
    c.restore();

    var px = tlX(S.playhead);
    if (px >= TL.left) {
      c.strokeStyle = "#fff"; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(px, oy); c.lineTo(px, h); c.stroke();
      c.fillStyle = "#fff"; c.beginPath();
      if (S.phone) c.arc(px, oy + 7, 7, 0, Math.PI * 2);
      else { c.moveTo(px - 5, oy); c.lineTo(px + 5, oy); c.lineTo(px, oy + 7); }
      c.fill();
    }
    timeEl.textContent = formatTime(S.playhead) + " / " + formatTime(S.duration);

    // inner width chosen so the bar's max scroll equals TL.maxScroll exactly
    hScrollInner.style.width = Math.ceil(TL.maxScroll + hScroll.clientWidth) + "px";
    if (Math.abs(hScroll.scrollLeft - TL.scrollPx) > 0.5) hScroll.scrollLeft = TL.scrollPx;
    var mz = tlMaxZoom();
    zoomSlider.value = mz > 1 ? Math.round(Math.log(TL.zoom) / Math.log(mz) * 100) : 0;
  }

  // anchorX: canvas x to keep fixed (defaults to the playhead if visible, else the middle).
  function setTLZoom(z, anchorX) {
    if (anchorX == null) {
      var phx = tlX(S.playhead);
      anchorX = phx >= TL.labelW && phx <= tlViewW() ? phx : TL.labelW + (tlViewW() - TL.labelW) / 2;
    }
    var tAnchor = tlTimeRaw(anchorX);
    TL.zoom = Math.max(1, Math.min(tlMaxZoom(), z));
    TL.pxPerMs = tlFitPx() * TL.zoom;
    TL.scrollPx = tAnchor * TL.pxPerMs - (anchorX - TL.labelW);
    renderTimeline();
  }
  function tlFit() { TL.zoom = 1; TL.scrollPx = 0; renderTimeline(); }

  document.getElementById("tl-zoom-in").addEventListener("click", function () { setTLZoom(TL.zoom * 1.5); });
  document.getElementById("tl-zoom-out").addEventListener("click", function () { setTLZoom(TL.zoom / 1.5); });
  document.getElementById("tl-zoom-fit").addEventListener("click", tlFit);
  zoomSlider.addEventListener("input", function () {
    setTLZoom(Math.exp(parseInt(zoomSlider.value) / 100 * Math.log(tlMaxZoom())));
  });
  tlScroll.addEventListener("scroll", renderTimeline);
  new ResizeObserver(function () { if (S.mode === "animate") renderTimeline(); }).observe(tlScroll);

  // Drag the bar above the timeline to trade canvas space for timeline space.
  var tlArea = document.getElementById("timeline-area");
  var splitDrag = null;
  var savedTlH = parseInt(localStorage.getItem("tlHeight"));
  if (savedTlH) tlArea.style.height = savedTlH + "px";
  document.getElementById("tl-splitter").addEventListener("pointerdown", function (e) {
    e.preventDefault();
    splitDrag = { y: e.clientY, h: tlArea.offsetHeight };
    document.body.style.cursor = "row-resize";
  });
  window.addEventListener("pointermove", function (e) {
    if (!splitDrag) return;
    var nh = Math.max(130, Math.min(window.innerHeight - 220, splitDrag.h + splitDrag.y - e.clientY));
    tlArea.style.height = nh + "px";
  });
  window.addEventListener("pointerup", function () {
    if (!splitDrag) return;
    splitDrag = null;
    document.body.style.cursor = "";
    localStorage.setItem("tlHeight", tlArea.offsetHeight);
  });

  hScroll.addEventListener("scroll", function () {
    if (Math.abs(hScroll.scrollLeft - TL.scrollPx) < 0.5) return;
    TL.scrollPx = hScroll.scrollLeft;
    renderTimeline();
  });
  tlCanvas.addEventListener("wheel", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      e.preventDefault();
      setTLZoom(TL.zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), tlPos(e).x);
    } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      e.preventDefault();
      TL.scrollPx += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      renderTimeline();
    }
  }, { passive: false });

  function formatTime(ms) { return (ms / 1000).toFixed(2) + "s"; }

  function setPlayhead(t) {
    S.playhead = t;
    renderTimeline();
    render();
  }

  function tlHit(mx, my) {
    if (my < tlScroll.scrollTop + TL.headerH || mx < TL.left) return null;
    var i = Math.floor((my - TL.headerH) / TL.rowH);
    var b = S.blocks[i];
    if (!b) return null;
    var x0 = tlX(b.start), x1 = tlX(blockEnd(b));
    if (S.phone) {           // only the selected block has handles, wide enough for a finger
      var grip = Math.min(26, (x1 - x0) / 3), mine = i === S.activeBlock;
      if (mine && mx > x0 - 14 && mx < x0 + grip) return { i: i, part: "start" };
      if (mine && mx < x1 + 14 && mx > x1 - grip) return { i: i, part: "end" };
      return mx > x0 && mx < x1 ? { i: i, part: "body" } : null;
    }
    if (Math.abs(mx - x0) <= TL.edge) return { i: i, part: "start" };
    if (Math.abs(mx - x1) <= TL.edge) return { i: i, part: "end" };
    if (mx > x0 && mx < x1) return { i: i, part: "body" };
    return null;
  }

  // Snap to 0, the playhead, the comp end and other blocks' edges within 8px; else 10ms grid.
  function snapTime(t, self) {
    var cands = [0, S.playhead, S.duration];
    S.blocks.forEach(function (b) { if (b !== self) cands.push(b.start, blockEnd(b)); });
    var best = null, bestD = 8 / TL.pxPerMs;
    cands.forEach(function (cand) {
      var d = Math.abs(cand - t);
      if (d < bestD) { bestD = d; best = cand; }
    });
    var grid = 100, grids = [1, 5, 10, 25, 50, 100];
    for (var g = 0; g < grids.length; g++) { if (grids[g] * TL.pxPerMs >= 4) { grid = grids[g]; break; } }
    return best === null ? { t: Math.round(t / grid) * grid, snapped: false } : { t: best, snapped: true };
  }

  // ── Dropping effects ──
  // On a block: that block gets the effect. Anywhere else: a new block at that time.
  function fxDropAt(e) {
    var p = tlPos(e), hit = tlHit(p.x, p.y);
    return { i: hit && !S.blocks[hit.i].video && S.fxDrag.indexOf("scene:") !== 0 ? hit.i : -1, t: Math.max(0, snapTime(tlTimeRaw(p.x)).t) };
  }
  tlScroll.addEventListener("dragover", function (e) {
    if (!S.fxDrag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    S.fxDrop = fxDropAt(e);
    renderTimeline();
  });
  tlScroll.addEventListener("dragleave", function () { S.fxDrop = null; renderTimeline(); });
  tlScroll.addEventListener("drop", function (e) {
    if (!S.fxDrag) return;
    e.preventDefault();
    var at = fxDropAt(e), type = S.fxDrag;
    S.fxDrag = S.fxDrop = null;
    if (at.i >= 0) { setEffect(S.blocks[at.i], type); selectBlock(at.i); }
    else dropNew(type, at.t);
  });
  container.addEventListener("dragover", function (e) {
    if (S.fxDrag) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }
  });
  container.addEventListener("drop", function (e) {
    if (!S.fxDrag) return;
    e.preventDefault();
    dropNew(S.fxDrag, S.playhead);
    S.fxDrag = null;
  });

  // ── Fingers on the timeline ──
  // The ruler moves the playhead. The selected block moves and stretches. Anywhere
  // else a drag scrolls and a tap selects. Two fingers zoom.
  var tlTouch = null;
  // Holding a block still for this long lifts it off the timeline, to drag to the trash.
  var HOLD = 1000, FILL_AFTER = 150, held = null;        // held: {b, t0, up}
  function holdStart(b) {
    var me = held = { b: b, t0: performance.now(), up: false };
    (function wait() {
      if (held !== me || me.up) return;
      if (performance.now() - me.t0 >= HOLD) {
        me.up = true;
        S.tlDrag = null; S.dragMode = "lift";
        if (navigator.vibrate) navigator.vibrate(30);
        hooks.lift(b, stripOf(b, ledsInChainOrder()), tlTouch.x, tlTouch.y);
      }
      renderTimeline();
      requestAnimationFrame(wait);
    })();
  }
  function holdEnd() { if (!held) return; var was = held; held = null; if (was.up) hooks.drop(); renderTimeline(); }
  function tlTouchDown(e) {
    var p = tlPos(e), hit = tlHit(p.x, p.y);
    if (p.y < tlScroll.scrollTop + TL.headerH) { setPlayhead(tlTime(p.x)); S.dragging = true; S.dragMode = "playhead"; return; }
    tlTouch = { x: e.clientX, y: e.clientY, px: p.x, hit: hit, moved: false, left: TL.scrollPx, top: tlScroll.scrollTop };
    if (hit && hit.i === S.activeBlock) {
      var b = S.blocks[hit.i];
      S.tlDrag = { b: b, part: hit.part, grab: tlTimeRaw(p.x) - b.start, end: blockEnd(b) };
      S.dragMode = "blockDrag";
    } else S.dragMode = "tlPan";
    S.dragging = true;
    if (hit) holdStart(S.blocks[hit.i]);
  }
  function tlTouchUp(e) {
    var t = tlTouch, h = held; tlTouch = null;
    if (S.dragMode === "tlPan" || S.dragMode === "lift") { S.dragging = false; S.dragMode = null; }
    if (h) {
      var gone = h.up && e.type === "pointerup" && hooks.carry(e.clientX, e.clientY);
      holdEnd();
      if (gone) { deleteBlock(S.blocks.indexOf(h.b)); hooks.say("Deleted \u201c" + h.b.name + "\u201d. Undo brings it back."); }
      if (h.up || performance.now() - h.t0 > 450) return;      // a long press is not a tap
    }
    if (!t || t.moved) return;
    if (!t.hit) { S.activeBlock = -1; renderBlockProps(); setPlayhead(tlTime(t.px)); hooks.refresh(); }
    else if (t.hit.i === S.activeBlock) hooks.tapBlock();
    else selectBlock(t.hit.i);
  }
  pinch(tlScroll, function () { tlTouch = null; S.tlDrag = null; holdEnd(); }, function (k, x, y, dx) { TL.scrollPx -= dx; setTLZoom(TL.zoom * k, x); });

  tlCanvas.addEventListener("pointerdown", function (e) {
    if (S.phone) { tlTouchDown(e); return; }
    var p = tlPos(e);
    if (p.y >= tlScroll.scrollTop + TL.headerH && p.x < TL.labelW) {
      var li = Math.floor((p.y - TL.headerH) / TL.rowH);
      if (S.blocks[li]) selectBlock(li);
      return;
    }
    var hit = tlHit(p.x, p.y);
    if (hit) {
      var b = S.blocks[hit.i];
      selectBlock(hit.i);
      S.tlDrag = { b: b, part: hit.part, grab: tlTime(p.x) - b.start, end: blockEnd(b) };
      S.dragging = true; S.dragMode = "blockDrag";
      if (hit.part === "body") tlCanvas.style.cursor = "grabbing";
      return;
    }
    if (p.y >= tlScroll.scrollTop + TL.headerH && S.activeBlock >= 0) { S.activeBlock = -1; renderBlockProps(); }
    setPlayhead(tlTime(p.x));
    S.dragging = true; S.dragMode = "playhead";
  });

  window.addEventListener("pointermove", function (e) {
    var p = tlPos(e);
    if (tlTouch) {
      if (held && held.up) { hooks.carry(e.clientX, e.clientY); return; }
      if (!tlTouch.moved && dist(e.clientX, e.clientY, tlTouch.x, tlTouch.y) < 10) return;
      tlTouch.moved = true;
      holdEnd();
      if (S.dragMode === "tlPan") {
        TL.scrollPx = tlTouch.left + tlTouch.x - e.clientX;
        tlScroll.scrollTop = tlTouch.top + tlTouch.y - e.clientY;
        renderTimeline();
        return;
      }
    }
    if (S.dragging && (S.dragMode === "playhead" || S.dragMode === "blockDrag") && TL.maxScroll > 0) {
      if (p.x > tlViewW() - 16) TL.scrollPx += 12;
      else if (p.x < TL.left + 16) TL.scrollPx -= 12;
    }
    if (S.dragging && S.dragMode === "playhead") { setPlayhead(tlTime(p.x)); return; }
    if (S.dragging && S.dragMode === "blockDrag") {
      // Unclamped on the right: blocks may go past the end; the timeline grows on release.
      var d = S.tlDrag, b = d.b, t = tlTimeRaw(p.x);
      if (d.part === "body") {
        var raw = t - d.grab;
        var a = snapTime(raw, b), z = snapTime(raw + b.length, b);
        b.start = Math.max(0, a.snapped ? a.t : z.snapped ? z.t - b.length : a.t);
      } else if (d.part === "start") {
        b.start = Math.max(0, Math.min(snapTime(t, b).t, d.end - MIN_LEN));
        b.length = d.end - b.start;
      } else {
        b.length = Math.max(snapTime(t, b).t, b.start + MIN_LEN) - b.start;
      }
      refreshAnim();
      return;
    }
    if (!S.dragging && e.target === tlCanvas) {
      var h = tlHit(p.x, p.y);
      tlCanvas.style.cursor = !h ? "default" : h.part === "body" ? "grab" : "ew-resize";
    }
  });
  function tlLetGo(e) {
    if (S.phone) tlTouchUp(e);
    if (!S.tlDrag) return;
    fitDuration(blockEnd(S.tlDrag.b));
    S.tlDrag = null;
    tlCanvas.style.cursor = "default";
    refreshAnim();
  }
  window.addEventListener("pointerup", tlLetGo);
  window.addEventListener("pointercancel", tlLetGo);

  // ══════════════════════════════════════
  //  Playback
  // ══════════════════════════════════════
  var playIcon = document.getElementById("play-icon");
  var pauseIcon = document.getElementById("pause-icon");
  document.getElementById("btn-play").addEventListener("click", function () {
    if (S.blocks.length === 0) { tell("Add a block first."); return; }
    setPlaying(!S.playing);
    if (S.playing) {
      if (S.playhead >= S.duration) S.playhead = 0;
      S.startTime = performance.now() - S.playhead;
      requestAnimationFrame(tick);
    }
  });
  function setPlaying(on) {
    S.playing = on;
    playIcon.classList.toggle("hidden", on); pauseIcon.classList.toggle("hidden", !on);
    hooks.playing(on);
  }
  function pause() { setPlaying(false); }
  document.getElementById("btn-stop").addEventListener("click", function () { pause(); setPlayhead(0); });
  function tick(now) {
    if (!S.playing) return;
    S.playhead = now - S.startTime;
    if (S.playhead >= S.duration) {
      if (S.loop) { S.playhead %= S.duration; S.startTime = now - S.playhead; }
      else { S.playhead = S.duration; pause(); }
    }
    var fx = tlX(S.playhead);
    if (fx < TL.labelW || fx > tlViewW() - 30) TL.scrollPx = S.playhead * TL.pxPerMs - 20;
    render(); renderTimeline();
    if (S.playing) requestAnimationFrame(tick);
  }

  // ══════════════════════════════════════
  //  File I/O
  // ══════════════════════════════════════
  document.getElementById("btn-new").addEventListener("click", function () {
    ask("Start a new, empty project? Export this one first if you want to keep it.", "Start new", function () {
    S.leds = {}; S.nextId = 0; S.selected = {}; S.zones = []; S.activeZone = -1;
    S.blocks = []; S.activeBlock = -1; S.nextBlock = 1; S.playhead = 0; pause();
    Picture.set(null);
    animName.value = "My animation";
    closePop();
    countLeds(); updateSelCount(); refreshAnim();
    checkpoint();
    });
  });

  var animName = document.getElementById("anim-name");
  animName.addEventListener("change", function () { animName.value = RGB.cleanName(animName.value); });

  function projectData() {
    var ledList = [];
    Object.keys(S.leds).forEach(function (id) {
      var l = S.leds[id];
      ledList.push({ id: l.id, x: Math.round(l.x * 10) / 10, y: Math.round(l.y * 10) / 10, address: l.address, zone: l.zone });
    });
    ledList.sort(function (a, b) { return a.id - b.id; });
    return {
      version: 5,
      name: RGB.cleanName(animName.value),
      layout: { nodeRadius: S.nodeR, leds: ledList },
      zones: S.zones.map(function (z) { return { name: z.name }; }),
      duration: S.duration,
      loop: S.loop,
      // First block is the top layer.
      blocks: S.blocks.map(function (b) {
        var colors = {};
        Object.keys(b.colors).forEach(function (id) { if (S.leds[id]) colors[id] = b.colors[id]; });
        return {
          name: b.name, start: b.start, length: b.length,
          inType: b.inType, inDur: b.inDur, outType: b.outType, outDur: b.outDur,
          colors: colors,
          effect: b.effect,       // both left out of the file when there are none
          video: b.video
        };
      })
    };
  }

  document.getElementById("btn-export").addEventListener("click", function () {
    var data = projectData();
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = data.name.replace(/[^\w\- ]+/g, "").trim().replace(/ +/g, "-") + ".json";
    if (a.download === ".json") a.download = "animation.json";
    // Phones that can hand a file to another app do that; it is easier to find than a download.
    if (S.phone && navigator.canShare) {
      var shared = new File([blob], a.download, { type: "application/json" });
      if (navigator.canShare({ files: [shared] })) { navigator.share({ files: [shared] }).catch(none); return; }
    }
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById("file-input").addEventListener("change", function (e) {
    var file = e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try { loadProject(JSON.parse(reader.result)); }
      catch (err) { tell("Invalid file: " + err.message); }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  function loadProject(data) {
    S.zoomed = false; hooks.view();
    var spots = function (list) { return JSON.stringify(list.map(function (l) { return [l.id, Math.round(l.x), Math.round(l.y)]; }).sort(function (a, b) { return a[0] - b[0]; })); };
    var same = spots(Object.keys(S.leds).map(function (k) { return S.leds[k]; })) === spots(data.layout && data.layout.leds || []);
    if (!same) Picture.set(null);         // the photo belongs to the layout that was open
    S.leds = {}; S.nextId = 0;
    if (data.layout) {
      if (data.layout.nodeRadius) S.nodeR = data.layout.nodeRadius;
      (data.layout.leds || []).forEach(function (l) {
        S.leds[l.id] = { id: l.id, x: l.x, y: l.y, address: l.address != null ? l.address : -1, zone: l.zone || "" };
        if (l.id >= S.nextId) S.nextId = l.id + 1;
      });
    }
    animName.value = RGB.cleanName(data.name);
    S.zones = (data.zones || []).map(function (z) { return { name: z.name }; });
    S.activeZone = S.zones.length > 0 ? 0 : -1;
    S.duration = data.duration || 2000;
    S.loop = data.loop !== false;
    durInput.value = S.duration; loopInput.checked = S.loop;
    S.blocks = (data.blocks || []).map(function (b) {
      return {
        name: b.name, start: b.start || 0, length: Math.max(MIN_LEN, b.length || 1000),
        inType: b.inType || "hold", inDur: b.inDur || 0,
        outType: b.outType || "hold", outDur: b.outDur || 0,
        colors: b.colors || {},
        effect: b.effect && FX.type(b.effect.type) ? Object.assign(FX.create(b.effect.type), b.effect) : undefined,
        video: b.video && b.video.frames > 0 && b.video.leds.length ? b.video : undefined
      };
    });
    S.nextBlock = S.blocks.length + 1;
    S.activeBlock = -1; S.selected = {}; S.playhead = 0; pause();
    countLeds();
    setMode(S.blocks.length ? "animate" : "layout");
    resizeCanvases();      // the timeline may just have taken some of the height
    fitView();
    render();
    checkpoint();
  }

  // ══════════════════════════════════════
  //  Undo and autosave
  // ══════════════════════════════════════
  // After every click, key or drag the project is compared with how it was. A
  // difference is one step to undo, so new features are covered without extra code.
  var past = [], future = [], now = null, SAVE_KEY = "rgb-studio-project";
  var undoBtn = document.getElementById("btn-undo"), redoBtn = document.getElementById("btn-redo"), saveState = document.getElementById("save-state");
  var videoIds = new WeakMap(), videoCount = 0;
  function videoId(v) { if (!videoIds.has(v)) videoIds.set(v, ++videoCount); return videoIds.get(v); }
  function copyLeds(leds) { var o = {}; Object.keys(leds).forEach(function (k) { o[k] = Object.assign({}, leds[k]); }); return o; }
  function copyBlocks(list) {       // video clips never change once made, so copies share them
    return list.map(function (b) { return Object.assign({}, b, { colors: Object.assign({}, b.colors), effect: b.effect && Object.assign({}, b.effect) }); });
  }
  function snapshot() {
    var list = Object.keys(S.leds).map(function (k) { return S.leds[k]; });
    return {
      leds: copyLeds(S.leds), blocks: copyBlocks(S.blocks), zones: S.zones.map(function (z) { return { name: z.name }; }),
      nextId: S.nextId, nextBlock: S.nextBlock, nodeR: S.nodeR, duration: S.duration, loop: S.loop, name: animName.value,
      // what the steps are compared by
      place: JSON.stringify([S.nodeR, list.map(function (l) { return [l.id, l.x, l.y]; })]),
      wire: JSON.stringify([S.zones, list.map(function (l) { return [l.id, l.address, l.zone]; })]),
      pic: Picture.get(), picKey: Picture.key(),
      anim: JSON.stringify([S.duration, S.loop, animName.value, S.blocks.map(function (b) { return Object.assign({}, b, { video: b.video && videoId(b.video) }); })]),
      // where you were, not a change by itself
      activeBlock: S.activeBlock, activeZone: S.activeZone, scan: S.scanning ? S.scanAddr : -1
    };
  }
  function checkpoint() {
    if (!now || S.dragging || wheelDragging) return;
    var s = snapshot(), same = s.place === now.place && s.picKey === now.picKey && s.wire === now.wire && s.anim === now.anim;
    if (!same) {
      past.push(now); if (past.length > 100) past.shift();
      future = [];
    }
    now = s;
    if (!same) { save(); Picture.store(); historyButtons(); }
  }
  function historyButtons() { undoBtn.disabled = !past.length; redoBtn.disabled = !future.length; }
  function save() {
    var ok = true;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(projectData())); } catch (e) { ok = false; }
    saveState.textContent = ok ? "Saved in this browser" : "Not saved: this browser has no room. Use Export file.";
    saveState.classList.toggle("bad", !ok);
    if (!ok && S.phone) hooks.say(saveState.textContent);
  }

  function step(from, to) {
    checkpoint();
    if (!from.length || S.dragging || wheelDragging || Video.active()) return;
    var was = now, s = from.pop(), scanning = S.scanning;
    to.push(was); now = s;
    S.leds = copyLeds(s.leds); S.blocks = copyBlocks(s.blocks); S.zones = s.zones.map(function (z) { return { name: z.name }; });
    S.nextId = s.nextId; S.nextBlock = s.nextBlock; S.nodeR = s.nodeR; S.duration = s.duration; S.loop = s.loop;
    animName.value = s.name; durInput.value = s.duration; loopInput.checked = s.loop;
    document.getElementById("node-radius").value = s.nodeR;
    S.activeBlock = Math.min(s.activeBlock, S.blocks.length - 1); S.activeZone = Math.min(s.activeZone, S.zones.length - 1);
    S.playhead = Math.min(S.playhead, S.duration);
    if (S.playing) S.startTime = performance.now() - S.playhead;
    Object.keys(S.selected).forEach(function (id) { if (!S.leds[id]) delete S.selected[id]; });
    S.lineStart = null; S.probe = -1;
    // Go where the change can be seen.
    Picture.set(s.pic);
    var moved = s.place !== was.place, wired = s.wire !== was.wire, animated = s.anim !== was.anim;
    if (s.picKey !== was.picKey && !moved && !wired && !animated && S.mode !== "layout") setMode("layout");
    if (animated && !moved && !wired && S.mode !== "animate") setMode("animate");
    else if (wired && !moved && !animated && S.mode !== "map") setMode("map");
    if (scanning && S.mode === "map" && s.scan >= 0) scanTo(s.scan);     // take back a wrong click while scanning
    countLeds(); updateSelCount(); renderZoneList(); refreshAnim();
    if (popOpen()) { if (selectedIds().length) readPop(); else closePop(); }
    now.scan = S.scanning ? S.scanAddr : -1;
    save(); Picture.store(); historyButtons();
  }
  function undo() { step(past, future); }
  function redo() { step(future, past); }
  undoBtn.addEventListener("click", undo);
  redoBtn.addEventListener("click", redo);

  // Half-typed text belongs to the field, and counts once you leave it or press Enter.
  var halfTyped = false;
  function isTyping(el) { return el.tagName === "INPUT" && (el.type === "text" || el.type === "number"); }
  window.addEventListener("input", function (e) { if (isTyping(e.target)) halfTyped = true; }, true);
  window.addEventListener("change", function () { halfTyped = false; }, true);
  ["pointerup", "pointercancel", "click", "change", "keyup", "drop"].forEach(function (type) {
    window.addEventListener(type, function () { setTimeout(function () { if (!halfTyped) checkpoint(); }, 0); }, true);
  });
  window.addEventListener("pagehide", checkpoint);

  // Back to where you left off.
  function reopen() {
    var saved = null;
    try { saved = localStorage.getItem(SAVE_KEY); } catch (e) {}
    try {
      var data = saved && JSON.parse(saved);
      if (data && (data.layout.leds.length || data.blocks.length)) { loadProject(data); saveState.textContent = "Saved in this browser"; }
    } catch (e) {
      S.leds = {}; S.blocks = []; S.zones = [];
      notice("Your last project could not be reopened.");
    }
    now = snapshot();
    // The picture takes a moment to load. Having it back is not a step to undo.
    Picture.reopen(function () {
      past.concat(future, now).forEach(function (s) { s.pic = Picture.get(); s.picKey = Picture.key(); });
      if (S.mode !== "animate") fitView();
      render();
    });
  }

  function fitView() {
    var ids = Object.keys(S.leds), photo = Picture.visible() ? Picture.corners() : [];
    if (ids.length + photo.length === 0) return;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    ids.forEach(function (id) {
      var l = S.leds[id];
      if (l.x < minX) minX = l.x; if (l.x > maxX) maxX = l.x;
      if (l.y < minY) minY = l.y; if (l.y > maxY) maxY = l.y;
    });
    photo.forEach(function (p) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); });
    var pad = S.nodeR * (S.phone ? 2 : 4);
    var cw = view.w, ch = view.h;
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
      name.className = "zone-name"; name.textContent = z.name;
      var count = document.createElement("span");
      count.className = "zone-count";
      var n = 0;
      Object.keys(S.leds).forEach(function (k) { if (S.leds[k].zone === z.name) n++; });
      count.textContent = n + " LEDs";
      var del = document.createElement("button");
      del.className = "zone-del"; del.title = "Remove this zone"; del.textContent = "\u00d7";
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
  //  Controller connection
  // ══════════════════════════════════════
  var ctlBtn = document.getElementById("ctl-btn");
  var ctlMenu = document.getElementById("ctl-menu");
  var ledsInput = document.getElementById("ctl-leds");
  var typeInput = document.getElementById("ctl-type");
  var outInput = document.getElementById("ctl-out");
  S.output = 0;              // the one the settings and the scan are about
  function firstLed(n) { return S.conn.outputs.slice(0, n).reduce(function (sum, o) { return sum + o.leds; }, 0); }
  // 5V and 12V LEDs have their own supply, each with a limit.
  function limitKey() { var o = S.conn.outputs[S.output]; return o && o.type === "rgb12" && S.conn.state.maxMa12 !== undefined ? "maxMa12" : "maxMa"; }
  var orderInput = document.getElementById("ctl-order");
  var maInput = document.getElementById("ctl-ma");
  var sendStatus = document.getElementById("send-status");
  var liveCheck = document.getElementById("live-preview");

  function updateConnUI() {
    var c = S.conn;
    ctlBtn.classList.toggle("connected", !!c);
    document.getElementById("ctl-label").textContent = c ? c.info.name : "Connect controller";
    document.getElementById("ctl-offline").classList.toggle("hidden", !!c);
    document.getElementById("ctl-online").classList.toggle("hidden", !c);
    document.getElementById("ctl-detail").textContent = c ? "Connected by " + c.kind + ", firmware " + c.info.fw : "";
    var status = document.getElementById("serial-status");
    status.textContent = c ? c.info.name + " (" + c.kind + ")" : "Not connected. Use Connect controller at the top.";
    status.style.color = c ? "#3fe08a" : "";
    document.getElementById("ctl-config").classList.toggle("hidden", !c);
    var note = document.getElementById("power-note");
    note.classList.toggle("hidden", !c || c.kind === "Demo");
    if (c) {
      note.textContent = c.state.power === false ? "The lights are switched off. Click here to turn them on." : "Power limit: " + c.state[limitKey()] + " mA. The more LEDs are lit, the more it dims them to stay under it. Change it in Map mode.";
      var many = !!c.info.outputs, o = c.outputs[S.output] || c.outputs[S.output = 0];
      outInput.innerHTML = "";
      c.outputs.forEach(function (x, n) {
        var el = document.createElement("option");
        el.value = n; el.textContent = (n + 1) + (x.name ? " " + x.name : "") + (x.leds ? " (" + x.leds + ")" : "");
        outInput.appendChild(el);
      });
      outInput.value = S.output;
      document.getElementById("ctl-out-row").classList.toggle("hidden", !many);
      var from = firstLed(S.output);
      document.getElementById("ctl-out-info").textContent = !many ? "" : !o.leds ? "Nothing on this output yet."
        : "Its LEDs are addresses " + from + " to " + (from + o.leds - 1) + ". Blinker, brake and other jobs are set in the phone app.";
      document.getElementById("ctl-old").classList.toggle("hidden", c.state.rgbw !== undefined || c.kind === "Demo");
      typeInput.value = o.type;
      document.getElementById("ctl-order-row").classList.toggle("hidden", c.state.order === undefined);
      orderInput.value = o.order;
      [].forEach.call(orderInput.options, function (x) { x.textContent = x.value + (o.type === "rgbw" ? "W" : ""); });   // white is always last
      ledsInput.min = many ? 0 : 1; ledsInput.max = c.info.maxLeds;
      if (document.activeElement !== ledsInput) ledsInput.value = o.leds;
      if (document.activeElement !== maInput) maInput.value = c.state[limitKey()];
    }
    hooks.conn();
  }

  // On the page rather than in a pop-up, which browsers can silently block.
  function notice(text) {
    if (S.phone) { if (text) hooks.say(text, 9000); return; }
    document.getElementById("notice-text").textContent = text || "";
    document.getElementById("notice").classList.toggle("hidden", !text);
  }
  document.getElementById("notice-close").addEventListener("click", function () { notice(""); });

  async function connect(kind) {
    ctlMenu.classList.add("hidden");
    notice("");
    if (S.conn) return;
    document.getElementById("ctl-label").textContent = "Connecting...";
    try {
      use(host ? await host.connect(kind) : await RGB["connect" + kind]());
    } catch (e) {
      if (!RGB.cancelled(e)) notice(e.message);
    }
    updateConnUI();
  }
  function use(c) {
    S.conn = c;
    S.output = 0;
    c.on("state", updateConnUI);
    c.on("outputs", updateConnUI);
    // Live preview would paint over a scene picked on the phone, so give way.
    var playing = JSON.stringify([c.state.look, c.state.anim]);
    c.on("state", function (s) {
      var now = JSON.stringify([s.look, s.anim]), other = now !== playing && !saving && (s.look || s.anim);
      playing = now;
      if (!other || !liveSent) return;
      liveCheck.checked = S.livePreview = false;
      S.probe = -1; S.scanning = S.mapHold = false; updateScanUI(); render();
      sendStatus.style.color = "";
      sendStatus.textContent = "\u201c" + (s.anim || s.look.name) + "\u201d was started from the phone app, so live preview stepped aside. Switch it on to take the lights back.";
      hooks.say(sendStatus.textContent);
    });
    c.on("close", function () {
      if (S.conn !== c) return;
      S.conn = null; S.probe = -1; S.scanning = false; liveSent = null;
      updateScanUI(); updateConnUI(); render();
    });
  }
  ctlBtn.addEventListener("click", function (e) { e.stopPropagation(); ctlMenu.classList.toggle("hidden"); });
  document.addEventListener("click", function (e) { if (!ctlMenu.contains(e.target)) ctlMenu.classList.add("hidden"); });
  ctlMenu.querySelectorAll("[data-connect]").forEach(function (b) {
    b.addEventListener("click", function () { connect(b.dataset.connect); });
  });
  document.getElementById("ctl-disconnect").addEventListener("click", function () {
    ctlMenu.classList.add("hidden");
    if (S.conn) S.conn.close();
  });
  ledsInput.addEventListener("change", function () {
    if (S.conn) {
      var others = S.conn.state.leds - S.conn.outputs[S.output].leds;
      S.conn.setOutput(S.output, { leds: Math.max(others ? 0 : 1, Math.min(S.conn.info.maxLeds - others, parseInt(ledsInput.value) || 0)) });
    }
    ledsInput.blur();
  });
  typeInput.addEventListener("change", function () {
    if (S.conn) S.conn.setOutput(S.output, { type: typeInput.value });
  });
  orderInput.addEventListener("change", function () { if (S.conn) S.conn.setOutput(S.output, { order: orderInput.value }); });
  outInput.addEventListener("change", function () {
    S.output = parseInt(outInput.value);
    scanTo(-1);
    updateConnUI();
    var first = firstLed(S.output);
    document.getElementById("quick-start").value = first;
    document.getElementById("identify-addr").value = first;
  });
  // Lighting LEDs from here switches the controller on if the phone had it off.
  function wake() { if (S.conn && S.conn.state.power === false) S.conn.latest("set", { power: true }); }
  document.getElementById("power-note").addEventListener("click", wake);
  maInput.addEventListener("change", function () {
    if (S.conn) { var limit = {}; limit[limitKey()] = Math.max(100, parseInt(maInput.value) || 500); S.conn.latest("config", limit); }
    maInput.blur();
  });

  // ── Live preview: the real LEDs copy the canvas ──
  var liveSent = null, liveAt = 0, saving = false;
  liveCheck.addEventListener("change", function () { S.livePreview = liveCheck.checked; if (S.livePreview) wake(); });

  // Colors by LED address, or null to leave the LEDs to the controller.
  function liveFrame() {
    var rgb = new Uint8Array(S.conn.state.leds * 3);
    if (S.probe >= 0) {
      rgb.fill(255, S.probe * 3, S.probe * 3 + 3);
      return rgb;
    }
    if (S.mode === "map" && S.mapHold) return rgb;
    if (S.mode !== "animate" || !S.livePreview) return null;
    if (!S.blocks.length && !Video.active()) return rgb;       // empty canvas, dark LEDs
    Object.keys(S.leds).forEach(function (id) {
      var a = S.leds[id].address;
      if (a >= 0 && a < S.conn.state.leds) rgb.set(hexToRgb(getLedColor(id)), a * 3);
    });
    return rgb;
  }
  function pump() {
    if (!S.conn) return;
    var f = liveFrame(), now = performance.now();
    if (!f) {
      if (liveSent) { liveSent = null; S.conn.request("live.stop").catch(function () {}); }
      return;
    }
    // Unchanged pictures are repeated now and then, or the controller would
    // decide the Studio is gone and go back to its own scene.
    var same = liveSent && liveSent.length === f.length && f.every(function (v, i) { return v === liveSent[i]; });
    if ((!same || now - liveAt > 700) && S.conn.frame(f)) { liveSent = f; liveAt = now; }
  }
  setInterval(pump, 20);
  // Browsers slow the timer above right down when this window is covered or in
  // the background, and the controller would go back to its scene. A worker's isn't.
  try {
    var ticker = new Worker(URL.createObjectURL(new Blob(["setInterval(function () { postMessage(0); }, 500)"], { type: "text/javascript" })));
    ticker.onmessage = pump;
  } catch (e) {}

  // ── Save to controller ──
  document.getElementById("btn-send").addEventListener("click", async function () {
    var btn = this;
    function say(text, bad) { sendStatus.textContent = text; sendStatus.style.color = bad ? "#ff6b6b" : ""; hooks.say(text); }
    if (!S.conn && S.phone) { hooks.connect(); return; }
    if (!S.conn) { say("Connect a controller first.", true); return; }
    btn.disabled = saving = true;
    try {
      var blob = RGB.animToBlob(projectData());
      say("Sending...");
      await S.conn.upload(blob, function (p) { say("Sending... " + Math.round(p * 100) + "%"); });
      // Hand the LEDs over to the saved copy.
      liveCheck.checked = S.livePreview = false; liveSent = null;
      var note = "";
      if (blob.unmapped) note += " " + blob.unmapped + " LED" + (blob.unmapped > 1 ? "s have" : " has") + " no address and will stay dark.";
      if (blob.topAddress >= S.conn.state.leds) note += " Some addresses are past the controller's LED count (" + S.conn.state.leds + ").";
      say("Saved. The controller is playing \u201c" + blob.name + "\u201d. Switch live preview on to go back to editing on the LEDs." + note);
    } catch (e) { say(S.phone && /Number Selected/.test(e.message) ? "The Studio doesn't know which LED is which yet. Tap the name at the top, then Scan your LEDs." : e.message, true); }
    btn.disabled = false;
    setTimeout(function () { saving = false; }, 500);     // our own change comes back as news
  });

  // Quick Number
  var quickNumBtn = document.getElementById("btn-quick-number");
  if (quickNumBtn) {
    quickNumBtn.addEventListener("click", function () {
      var start = parseInt(document.getElementById("quick-start").value) || 0;
      var arr = [];
      Object.keys(S.leds).forEach(function (k) {
        if (S.selected[S.leds[k].id]) arr.push(S.leds[k]);
      });
      if (arr.length === 0) { tell("Select LEDs first"); return; }
      // Group into rows: nodes within one node's height of each other belong together.
      arr.sort(function (a, b) { return a.y - b.y; });
      var rows = [];
      arr.forEach(function (l) {
        var row = rows[rows.length - 1];
        if (row && l.y - row[0].y <= S.nodeR) row.push(l); else rows.push([l]);
      });
      var zigzag = document.getElementById("quick-zigzag").checked;
      arr = [];
      rows.forEach(function (row, i) {
        row.sort(function (a, b) { return a.x - b.x; });
        if (zigzag && i % 2) row.reverse();
        arr = arr.concat(row);
      });
      arr.forEach(function (led, i) { led.address = start + i; });
      render();
    });
  }

  // Shift every address
  function shiftAll(by) {
    var mapped = Object.keys(S.leds).filter(function (k) { return S.leds[k].address >= 0; });
    if (by < 0 && mapped.some(function (k) { return S.leds[k].address === 0; })) {
      tell("One dot is already LED 0, so the numbers can't go any lower."); return;
    }
    scanTo(-1);
    mapped.forEach(function (k) { S.leds[k].address += by; });
    render();
  }
  document.getElementById("btn-shift-down").addEventListener("click", function () { shiftAll(-1); });
  document.getElementById("btn-shift-up").addEventListener("click", function () { shiftAll(1); });

  // Reset addresses
  document.getElementById("btn-clear-addr").addEventListener("click", function () {
    var mapped = Object.keys(S.leds).filter(function (k) { return S.leds[k].address >= 0; });
    if (!mapped.length) return;
    if (!confirm("Remove the address from all " + mapped.length + " mapped LEDs? Your layout, zones and animation stay as they are.")) return;
    mapped.forEach(function (k) { S.leds[k].address = -1; });
    scanTo(-1);
  });

  // Identify
  function needController() {
    if (!S.conn) notice(S.phone ? "Connect a controller first." : "Connect a controller first (top right).");
    return !S.conn;
  }
  document.getElementById("btn-identify").addEventListener("click", function () {
    if (needController()) return;
    wake();
    S.mapHold = true;
    S.probe = Math.max(0, parseInt(document.getElementById("identify-addr").value) || 0);
  });
  document.getElementById("btn-all-off").addEventListener("click", function () { if (!S.scanning) { S.probe = -1; S.mapHold = true; } });

  // Scan & Place
  var scanBtn = document.getElementById("btn-start-scan");
  var scanText = document.getElementById("scan-text");
  var scanResult = document.getElementById("scan-result");

  function scanTo(addr) {
    scanResult.classList.add("hidden");
    S.mapHold = true;
    var from = S.conn ? firstLed(S.output) : 0, end = S.conn ? from + S.conn.outputs[S.output].leds : 0;
    S.scanning = !!S.conn && addr >= from && addr < end;
    S.scanAddr = S.scanning ? addr : 0;
    S.probe = S.scanning ? addr : -1;
    updateScanUI(); render();
  }
  function scanNext() {
    var last = S.scanAddr;
    scanTo(last + 1);
    if (S.scanning) return;
    var empty = Object.keys(S.leds).filter(function (k) { return S.leds[k].address < 0; }).length;
    scanResult.textContent = "Scan finished at LED " + last + ", the last one on output " + (S.output + 1) + ". " +
      (empty ? empty + (empty > 1 ? " dots have" : " dot has") + " no address." : "Every dot has an address.");
    scanResult.classList.remove("hidden");
  }
  scanBtn.addEventListener("click", function () { if (needController()) return; wake(); scanTo(firstLed(S.output)); });
  document.getElementById("btn-scan-skip").addEventListener("click", function () { if (S.scanning) scanNext(); });
  document.getElementById("btn-scan-stop").addEventListener("click", function () { scanTo(-1); });
  function updateScanUI() {
    scanText.textContent = S.conn && S.scanAddr === firstLed(S.output)
      ? "The first LED on output " + (S.output + 1) + " (LED " + S.scanAddr + ") is lit now. Click its dot."
      : "LED " + S.scanAddr + " is lit now. Click its dot.";
    var sd = document.getElementById("scan-status");
    if (sd) sd.classList.toggle("hidden", !S.scanning);
    if (scanBtn) scanBtn.classList.toggle("hidden", S.scanning);
    hooks.scan();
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
    var key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === "z" || key === "y")) {
      if (halfTyped) return;            // the field undoes its own typing
      e.preventDefault();
      if (isTyping(e.target)) e.target.blur();
      if (key === "y" || e.shiftKey) redo(); else undo();
      return;
    }
    if (isTyping(e.target)) return;
    if ((e.key === "Delete" || e.key === "Backspace") && S.mode === "animate" && !S.dragging && !Video.active()) {
      e.preventDefault();
      deleteBlock(S.activeBlock);
      return;
    }
    if (e.target.tagName === "SELECT" || (e.target.type === "checkbox" && e.key === " ")) return;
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
    if (e.key === "Escape") { S.lineStart = null; Picture.done(); closePop(); render(); }
    if (S.mode === "animate") {
      if (e.key === "=" || e.key === "+") setTLZoom(TL.zoom * 1.5);
      if (e.key === "-" || e.key === "_") setTLZoom(TL.zoom / 1.5);
      if (e.key === "\\") tlFit();
    }
  });

  // Sliders: the white part follows the handle, also when code moves it.
  document.querySelectorAll("input[type=range]").forEach(function (el) {
    var own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    function paint() { el.style.setProperty("--at", (own.get.call(el) - el.min) / (el.max - el.min) * 100 + "%"); }
    Object.defineProperty(el, "value", { get: function () { return own.get.call(el); }, set: function (v) { own.set.call(el, v); paint(); } });
    el.addEventListener("input", paint);
    paint();
  });
  document.fonts.load("600 13px " + FONT).then(function () { render(); if (S.mode === "animate") renderTimeline(); });

  // ══════════════════════════════════════
  //  Init
  // ══════════════════════════════════════
  document.body.classList.toggle("phone", S.phone);
  document.body.dataset.mode = S.mode;
  document.getElementById("timeline-area").classList.add("hidden");
  document.getElementById("prop-animate").classList.add("hidden");
  document.getElementById("prop-map").classList.add("hidden");
  resizeCanvases();
  Video.init({
    canvas: mainCanvas, render: render, add: addClip, tell: tell, changed: function () { hooks.video(); },
    leds: function () { return S.leds; },
    nodeR: function () { return S.nodeR; },
    zoom: function () { return S.zoom; },
    chosen: function () { var ids = selectedIds(); closePop(); S.playing && document.getElementById("btn-play").click(); return ids.length ? ids : Object.keys(S.leds).map(Number); }
  });
  Picture.init({
    canvas: mainCanvas, render: render, tell: tell, mode: function () { return S.mode; },
    // The area the LEDs cover, or null.
    box: function () {
      var l = Object.keys(S.leds).map(function (k) { return S.leds[k]; });
      if (!l.length) return null;
      var xs = l.map(function (o) { return o.x; }), ys = l.map(function (o) { return o.y; }), x = Math.min.apply(null, xs), y = Math.min.apply(null, ys);
      return { x: x, y: y, w: Math.max(S.nodeR * 4, Math.max.apply(null, xs) - x), h: Math.max(S.nodeR * 4, Math.max.apply(null, ys) - y) };
    },
    changed: function (fit) { if (fit) fitView(); render(); checkpoint(); }
  });
  document.querySelectorAll("[data-board]").forEach(function (b) {
    b.addEventListener("click", async function () {
      async function load() {
        try { loadProject(await (await fetch("../layouts/" + b.dataset.board + ".json")).json()); }
        catch (e) { tell("Could not load that board."); }
      }
      if (Object.keys(S.leds).length) ask("Replace what is open with this board? Export first if you want to keep it.", "Replace", load);
      else load();
    });
  });
  countLeds();
  renderBlockProps();
  updateZoom();
  if (host) {
    var lent = host.conn();
    if (lent) use(lent);
    document.getElementById("btn-back").classList.remove("hidden");
    document.getElementById("btn-back").addEventListener("click", host.close);
  }
  updateConnUI();
  reopen();
  if (S.phone && S.mode === "layout") setMode("animate");
  phoneQuery.addEventListener("change", function () {
    closePop();
    S.phone = phoneQuery.matches; S.zoomed = false;
    document.body.classList.toggle("phone", S.phone);
    tlGeometry();
    hooks.layout();
    setMode(S.mode);
    fitView(); render();
  });
  window.Studio = {
    host: host, S: S, addScene: addScene, hooks: hooks, TL: TL, presets: PRESETS, setMode: setMode, openPop: openPop, closePop: closePop, popOpen: popOpen, selectBlock: selectBlock, deleteBlock: deleteBlock,
    topBlockAt: topBlockAt, updateSelCount: updateSelCount, render: render, refreshAnim: refreshAnim, renderTimeline: renderTimeline, scanTo: scanTo, firstLed: firstLed, worldToScreen: worldToScreen,
    fit: function () { S.zoomed = false; fitView(); render(); hooks.view(); }
  };

  new ResizeObserver(resizeCanvases).observe(container);
  window.addEventListener("resize", function () {
    if (S.mode === "animate") renderTimeline();
  });
})();
