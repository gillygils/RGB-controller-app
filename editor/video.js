/* Video on LEDs: place a clip over the layout, then turn it into a block that
 * stores one color per LED per frame. The clip can be a video file or the
 * built-in blinking eye. */
var Video = (function () {
  "use strict";
  var api, src = null, ids = [], place = null, preview = {}, base = 1, box = null, t0 = 0, busy = false, grab = null;
  var grid = document.createElement("canvas"), gc = grid.getContext("2d", { willReadFrequently: true });
  var opt = {};
  var LIMIT = 46000;      // bytes; the controller takes 48 KB per animation
  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // ── Sources: {name, w, h, length(ms), draw(ctx, t), seek(t) → Promise, close()} ──
  function fileSource(file) {
    return new Promise(function (resolve, reject) {
      var v = document.createElement("video"), url = URL.createObjectURL(file);
      v.muted = true; v.playsInline = true; v.preload = "auto";
      function fail() { URL.revokeObjectURL(url); reject(new Error("The browser can't play that file. Try an MP4 or WebM video.")); }
      v.onerror = fail;
      v.onloadeddata = function () {
        v.onloadeddata = null;
        if (!v.videoWidth) { fail(); return; }
        function ready() {
          resolve({
            name: file.name, w: v.videoWidth, h: v.videoHeight, length: v.duration * 1000,
            draw: function (c) { c.drawImage(v, 0, 0); },
            // Keeps the preview playing inside the chosen part.
            play: function (from, to) {
              var now = v.currentTime * 1000;
              if (now < from - 50 || now >= to) v.currentTime = from / 1000;
              if (v.paused) v.play().catch(function () {});
            },
            seek: function (t) {
              v.pause();
              return new Promise(function (done, bad) {
                var timer = setTimeout(function () { bad(new Error("The video stopped responding.")); }, 8000);
                v.onseeked = function () { clearTimeout(timer); v.onseeked = null; done(); };
                // A hair off zero, so that seeking to where we already are still reports back.
                v.currentTime = Math.min(t / 1000 + 0.001, Math.max(0, v.duration - 0.001));
              });
            },
            close: function () { v.pause(); v.removeAttribute("src"); URL.revokeObjectURL(url); }
          });
        }
        if (isFinite(v.duration)) ready();
        else {                       // recordings often don't say how long they are
          v.ondurationchange = function () { if (isFinite(v.duration)) { v.ondurationchange = null; v.currentTime = 0; ready(); } };
          v.currentTime = 1e7;
        }
      };
      v.src = url;
    });
  }

  var LOOK = [[0, 0], [1400, 0], [1550, -1], [2500, -1], [2700, 1], [3700, 1], [3850, 0], [6000, 0]];   // time, where it looks
  var BLINKS = [900, 4500, 4850];
  function eyeSource() {
    function gaze(t) {
      for (var i = 1; i < LOOK.length; i++) {
        if (t <= LOOK[i][0]) {
          var p = (t - LOOK[i - 1][0]) / (LOOK[i][0] - LOOK[i - 1][0]);
          return LOOK[i - 1][1] + (LOOK[i][1] - LOOK[i - 1][1]) * p * p * (3 - 2 * p);
        }
      }
      return 0;
    }
    function open(t) {
      var o = 1;
      BLINKS.forEach(function (b) { o = Math.min(o, clamp(Math.abs(t - b) / 150 - 0.15, 0, 1)); });
      return o;
    }
    function lid(c, w, h, o, slant) {        // the outline of the eye, o = how far open
      c.beginPath();
      c.moveTo(-w, 0);
      c.quadraticCurveTo(-w * 0.1, -h * 2 * o + slant * h * o, w, -slant * h * o * 0.9);
      c.quadraticCurveTo(w * 0.1, h * 1.7 * o, -w, 0);
      c.closePath();
    }
    function one(c, t, side) {
      var o = open(t), g = gaze(t), style = opt.eye;
      var w = 190, h = style === "round" ? 150 : 105, slant = style === "angry" ? 0.75 : 0;
      c.save();
      c.scale(side, 1);
      if (style === "fill") {
        c.beginPath(); c.rect(-200, -200 * o, 400, 400 * o);
      } else if (style === "round") {
        c.beginPath(); c.ellipse(0, 0, 160, 160 * o, 0, 0, 7);
      } else lid(c, w, h, o, slant);
      c.fillStyle = opt.color; c.fill();
      c.clip();
      c.fillStyle = "#000";
      c.beginPath();
      if (style === "cat") c.ellipse(g * side * 80, 0, 22 + 16 * Math.abs(g), 130, 0, 0, 7);
      else c.ellipse(g * side * (style === "fill" ? 110 : 85), style === "angry" ? 12 : 0, style === "fill" ? 62 : 48, style === "fill" ? 62 : 48, 0, 0, 7);
      c.fill();
      c.restore();
      if (o < 0.12 && style !== "fill") {     // shut: just the glowing line
        c.fillStyle = opt.color; c.globalAlpha = 0.5;
        c.fillRect(-w * 0.8, -9, w * 1.6, 18); c.globalAlpha = 1;
      }
    }
    return {
      name: "Blinking eye", eye: true, w: 400, h: 400, length: 6000, at: 0,
      draw: function (c) {
        c.fillStyle = "#000"; c.fillRect(0, 0, 400, 400);
        c.save(); c.translate(200, 200);
        if (opt.pair) {
          [-1, 1].forEach(function (s) { c.save(); c.translate(s * 104, 0); c.scale(0.5, 0.5); one(c, this.at, s); c.restore(); }, this);
        } else one(c, this.at, 1);
        c.restore();
      },
      play: function (from, to) { this.at = from + (performance.now() - t0) % (to - from); },
      seek: function (t) { this.at = t; return Promise.resolve(); },
      close: function () {}
    };
  }

  // ── Reading the picture at every LED ──
  function transform(c) {
    c.translate(place.x, place.y);
    c.rotate(place.turn * Math.PI / 180);
    c.scale(place.scale * (opt.flip ? -1 : 1), place.scale);
    c.translate(-src.w / 2, -src.h / 2);
  }
  function tone(v) {
    var x = Math.pow(v / 255, opt.contrast) * opt.bright;
    return x < 0.02 ? 0 : Math.round(Math.min(1, x) * 255);
  }
  function sample() {
    var r = api.nodeR(), pad = r * 3, q = Math.min(2.5 / r, 1400 / Math.max(box.w + pad * 2, box.h + pad * 2));
    var W = Math.ceil((box.w + pad * 2) * q), H = Math.ceil((box.h + pad * 2) * q);
    if (grid.width !== W || grid.height !== H) { grid.width = W; grid.height = H; }
    gc.setTransform(1, 0, 0, 1, 0, 0);
    gc.fillStyle = "#000"; gc.fillRect(0, 0, W, H);
    gc.imageSmoothingQuality = "high";
    gc.setTransform(q, 0, 0, q, (pad - box.x) * q, (pad - box.y) * q);
    transform(gc);
    src.draw(gc);
    var data = gc.getImageData(0, 0, W, H).data, leds = api.leds(), out = {};
    ids.forEach(function (id) {
      var l = leds[id], cx = Math.round((l.x - box.x + pad) * q), cy = Math.round((l.y - box.y + pad) * q), n = 0, a = 0, b = 0, c = 0;
      for (var y = cy - 2; y <= cy + 2; y++) for (var x = cx - 2; x <= cx + 2; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        var o = (y * W + x) * 4;
        a += data[o]; b += data[o + 1]; c += data[o + 2]; n++;
      }
      out[id] = n ? [tone(a / n), tone(b / n), tone(c / n)] : [0, 0, 0];
    });
    return out;
  }

  // ── Colors → at most 256, by splitting the widest group in half ──
  function makePalette(list) {
    var seen = new Map();
    list.forEach(function (v) { seen.set(v, (seen.get(v) || 0) + 1); });
    var groups = [Array.from(seen.keys())];
    function spread(g) {
      var best = { by: 0, shift: 16 };
      [16, 8, 0].forEach(function (s) {
        var lo = 255, hi = 0;
        g.forEach(function (v) { var x = (v >> s) & 255; if (x < lo) lo = x; if (x > hi) hi = x; });
        if (hi - lo > best.by) best = { by: hi - lo, shift: s };
      });
      return best;
    }
    if (seen.size <= 256) groups = groups[0].map(function (v) { return [v]; });
    else {
      var info = [spread(groups[0])];
      while (groups.length < 256) {
        var w = 0;
        info.forEach(function (s, i) { if (s.by > info[w].by) w = i; });
        if (!info[w].by) break;
        var s = info[w].shift, g = groups[w].sort(function (a, b) { return ((a >> s) & 255) - ((b >> s) & 255); });
        var half = g.length >> 1, a = g.slice(0, half), b = g.slice(half);
        groups[w] = a; info[w] = spread(a);
        groups.push(b); info.push(spread(b));
      }
    }
    var index = new Map();
    var palette = groups.map(function (g, i) {
      var r = 0, gr = 0, b = 0, n = 0;
      g.forEach(function (v) { var k = seen.get(v); r += (v >> 16) * k; gr += ((v >> 8) & 255) * k; b += (v & 255) * k; n += k; index.set(v, i); });
      return "#" + ((1 << 24) + (Math.round(r / n) << 16) + (Math.round(gr / n) << 8) + Math.round(b / n)).toString(16).slice(1);
    });
    return { palette: palette, index: index };
  }

  // A clip from colors given as one number each, frame after frame.
  function pack(leds, ms, frames, all) {
    var p = makePalette(all), text = "";
    all.forEach(function (v) { text += String.fromCharCode(p.index.get(v)); });
    return { ms: ms, frames: frames, leds: leds.slice(), palette: p.palette, data: btoa(text) };
  }

  function frameCount() { return Math.max(1, Math.round(opt.length / opt.ms)); }
  function bytes() { return frameCount() * ids.length + ids.length * 7 + 800; }

  async function bake() {
    busy = true; showPanel();
    var frames = frameCount(), all = [], note = $("vid-status");
    try {
      for (var f = 0; f < frames; f++) {
        await src.seek(opt.start + f * opt.ms);
        if (!src) return;                 // cancelled
        preview = sample();
        ids.forEach(function (id) { var c = preview[id]; all.push(c[0] << 16 | c[1] << 8 | c[2]); });
        if (f % 5 === 0) { note.textContent = "Reading frame " + (f + 1) + " of " + frames; api.render(); }
      }
      var clip = pack(ids, opt.ms, frames, all);
      var name = src.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 24);
      close();
      api.add(clip, name, frames * opt.ms);
    } catch (e) { note.textContent = e.message; }
    busy = false; if (src) showPanel();
  }

  // ── Panel ──
  function showPanel() {
    $("prop-animate").classList.toggle("placing", !!src);
    $("library").classList.toggle("waiting", !!src);
    $("video-panel").classList.toggle("hidden", !src);
    if (!src) { api.changed(); return; }
    $("vid-title").textContent = src.name;
    $("vid-eye").classList.toggle("hidden", !src.eye);
    $("vid-cut").classList.toggle("hidden", !!src.eye);
    var kb = bytes(), ok = kb <= LIMIT;
    $("vid-start").value = (opt.start / 1000).toFixed(1);
    $("vid-length").value = (opt.length / 1000).toFixed(1);
    if (!busy) $("vid-status").textContent = ids.length + " LEDs, " + frameCount() + " frames, about " + Math.ceil(kb / 1024) + " KB" +
      (ok ? "." : ". That is more than the controller can hold (48 KB). Shorten it or use fewer frames per second.");
    $("vid-status").style.color = ok ? "" : "#ff6b6b";
    $("vid-add").disabled = busy || !ok;
    api.changed();
  }
  function readPanel() {
    if (!src) return;
    place.scale = base * Math.pow(10, $("vid-size").value / 100);
    place.turn = parseInt($("vid-turn").value) || 0;
    opt.flip = $("vid-flip").checked;
    opt.bright = $("vid-bright").value / 100;
    opt.contrast = $("vid-contrast").value / 100;
    opt.ms = parseInt($("vid-fps").value);
    opt.eye = $("vid-eye-style").value;
    opt.color = $("vid-eye-color").value;
    opt.pair = $("vid-eye-pair").checked;
    if (!src.eye) {
      opt.start = clamp((parseFloat($("vid-start").value) || 0) * 1000, 0, Math.max(0, src.length - 100));
      opt.length = clamp((parseFloat($("vid-length").value) || 1) * 1000, 100, src.length - opt.start);
    }
    showPanel();
  }

  function begin(source) {
    var leds = api.leds();
    close();
    src = source; t0 = performance.now();
    var xs = ids.map(function (id) { return leds[id].x; }), ys = ids.map(function (id) { return leds[id].y; });
    box = { x: Math.min.apply(null, xs), y: Math.min.apply(null, ys) };
    box.w = Math.max.apply(null, xs) - box.x; box.h = Math.max.apply(null, ys) - box.y;
    var r = api.nodeR() * 3.5;     // a little past the outer LEDs, or they would mix in black
    base = Math.max((box.w + r) / src.w, (box.h + r) / src.h);     // cover the LEDs
    place = { x: box.x + box.w / 2, y: box.y + box.h / 2, scale: base, turn: 0 };
    $("vid-size").value = 0; $("vid-turn").value = 0; $("vid-flip").checked = false;
    opt.start = 0;
    opt.ms = parseInt($("vid-fps").value);
    opt.length = src.length;
    if (bytes() > LIMIT) opt.length = Math.max(100, Math.floor((LIMIT - ids.length * 7 - 800) / ids.length) * opt.ms);
    showPanel(); readPanel();
    requestAnimationFrame(loop);
  }
  function close() {
    if (src) src.close();
    src = null; preview = {}; grab = null; busy = false;
    showPanel();
    api.render();
  }
  function loop() {
    if (!src) return;
    if (!busy) {
      src.play(opt.start, opt.start + opt.length);
      preview = sample();
      api.render();
    }
    requestAnimationFrame(loop);
  }
  function choose() {
    ids = api.chosen();
    if (!ids.length) { api.tell("Add some LEDs in Layout mode first."); return false; }
    return true;
  }

  return {
    init: function (a) {
      api = a;
      ["vid-size", "vid-turn", "vid-flip", "vid-bright", "vid-contrast", "vid-eye-style", "vid-eye-color", "vid-eye-pair"].forEach(function (id) { $(id).addEventListener("input", readPanel); });
      ["vid-fps", "vid-start", "vid-length"].forEach(function (id) { $(id).addEventListener("change", readPanel); });
      $("vid-add").addEventListener("click", bake);
      $("vid-cancel").addEventListener("click", close);
      $("btn-eye").addEventListener("click", function () { if (choose()) begin(eyeSource()); });
      $("video-file").addEventListener("change", async function () {
        var file = this.files[0];
        this.value = "";
        if (!file || !choose()) return;
        try { begin(await fileSource(file)); } catch (e) { api.tell(e.message); }
      });
      // While placing, dragging on the canvas moves the picture instead of selecting LEDs.
      api.canvas.addEventListener("pointerdown", function (e) {
        if (!src || e.button !== 0) return;
        e.stopImmediatePropagation(); e.preventDefault();
        grab = { x: e.clientX, y: e.clientY };
      }, true);
      window.addEventListener("pointermove", function (e) {
        if (!grab || !src) return;
        place.x += (e.clientX - grab.x) / api.zoom(); place.y += (e.clientY - grab.y) / api.zoom();
        grab = { x: e.clientX, y: e.clientY };
      });
      ["pointerup", "pointercancel"].forEach(function (t) { window.addEventListener(t, function () { grab = null; }); });
    },
    pack: pack, LIMIT: LIMIT,
    active: function () { return !!src; },
    title: function () { return src ? src.name : ""; },
    // Two fingers: move and resize the picture.
    release: function () { grab = null; },
    pinch: function (k, dx, dy) {
      if (!src || busy) return;
      place.x += dx / api.zoom(); place.y += dy / api.zoom();
      place.scale = clamp(place.scale * k, base * 0.2, base * 5);
      $("vid-size").value = Math.log10(place.scale / base) * 100;
    },
    close: close,
    color: function (id) { var c = preview[id]; return c ? "#" + ((1 << 24) + (c[0] << 16) + (c[1] << 8) + c[2]).toString(16).slice(1) : "#000000"; },
    // Draws the picture faintly under the nodes. c is already in world coordinates.
    drawUnder: function (c) {
      c.save(); transform(c); c.globalAlpha = 0.35; src.draw(c);
      c.globalAlpha = 1; c.strokeStyle = "#fff"; c.lineWidth = 2 / (place.scale * api.zoom()); c.strokeRect(0, 0, src.w, src.h);
      c.restore();
    }
  };
})();
