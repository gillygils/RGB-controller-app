/* Custom blinkers, brakes and taillights: what one looks like at any moment, and the version a controller plays.
 * A design is a project from the Studio, with every LED in its place. Only how bright an LED is counts. Its color is
 * not used: signals are amber or red, whatever was painted.
 * u is how far along the animation is, 0-1. Sides: 0 is the car's left, 1 its right.
 */
var SIGNALS = (function () {
  "use strict";
  var FRAMES = 60;
  var EASE = { hold: function () { return 1; }, linear: function (t) { return t; }, easeIn: function (t) { return t * t; },
    easeOut: function (t) { return t * (2 - t); }, easeInOut: function (t) { return t < .5 ? 2 * t * t : -1 + (4 - 2 * t) * t; } };

  // A Studio project, ready to play: its LEDs in the order they are wired, x and y from 0 to 1 (y keeps the shape), and
  // how bright each one is in 60 moments. The same layers as getLedColor() in editor/editor.js.
  function studio(p) {
    if (!p || !p.layout || !Array.isArray(p.layout.leds) || !Array.isArray(p.blocks)) throw new Error("That is not an animation from the Studio.");
    var leds = p.layout.leds, wired = leds.filter(function (l) { return l.address >= 0; });
    if (wired.length) leds = wired;
    if (!leds.length || !p.blocks.some(function (b) { return leds.some(function (l) { return (b.colors || {})[l.id]; }); })) throw new Error("This one has no lit LEDs yet. Give it some in the Studio first.");
    leds = leds.slice().sort(function (a, b) { return a.address - b.address || a.id - b.id; });
    var xs = leds.map(function (l) { return l.x; }), ys = leds.map(function (l) { return l.y; });
    var x0 = Math.min.apply(0, xs), y0 = Math.min.apply(0, ys), w = Math.max.apply(0, xs) - x0, h = Math.max.apply(0, ys) - y0, size = Math.max(w, 1);
    var d = { n: leds.length, x: xs.map(function (x) { return w ? (x - x0) / w : .5; }), y: ys.map(function (y) { return (y - y0) / size; }), tall: w ? h / size : 1, ms: Math.max(20, p.duration || 1000) };
    var blocks = p.blocks.slice().reverse().map(function (b) {
      var v = b.video, clip = v && { bytes: atob(v.data), col: {} };
      if (v) v.leds.forEach(function (id, i) { clip.col[id] = i; });
      return { b: b, clip: clip, fx: b.effect && !v ? FX.prepare(b, p.layout.leds) : null };
    });
    d.lit = [];
    for (var f = 0; f < FRAMES; f++) {
      var t = Math.floor((f + .5) / FRAMES * d.ms), row = new Uint8Array(d.n);
      leds.forEach(function (l, i) { row[i] = bright(blocks, l.id, t); });
      d.lit.push(row);
    }
    // Two lights in one picture leave a gap in the middle, clearly wider than between their LEDs.
    var s = d.x.slice().sort(function (a, b) { return a - b; }), gap = 0, mid = .5;
    for (var k = 1; k < s.length; k++) if (s[k] - s[k - 1] > gap && (s[k] + s[k - 1]) / 2 > .3 && (s[k] + s[k - 1]) / 2 < .7) { gap = s[k] - s[k - 1]; mid = (s[k] + s[k - 1]) / 2; }
    var left = d.x.filter(function (x) { return x < mid; }).length;
    var steps = s.slice(1).map(function (x, i) { return x - s[i]; }).filter(function (x) { return x > .001; }).sort(function (a, b) { return a - b; });
    d.both = gap > .15 && gap > (steps[steps.length >> 1] || 0) * 2.5 && Math.abs(left / d.n - .5) < .1; d.mid = mid;
    var means = d.lit.map(function (r) { return r.reduce(function (a, v) { return a + v; }, 0) / d.n / 255; });
    d.most = Math.max.apply(0, means); d.least = Math.min.apply(0, means);
    return d;
  }
  function bright(blocks, id, t) {
    var c = [0, 0, 0];
    blocks.forEach(function (x) {
      var b = x.b, hex = (b.colors || {})[id], a = 1;
      if (!hex || t < b.start || t >= b.start + b.length) return;
      if (b.inDur > 0 && t - b.start < b.inDur) a = Math.min(a, (EASE[b.inType] || EASE.linear)((t - b.start) / b.inDur));
      if (b.outDur > 0 && b.start + b.length - t < b.outDur) a = Math.min(a, (EASE[b.outType] || EASE.linear)((b.start + b.length - t) / b.outDur));
      var rgb = null;
      if (x.clip) {
        var v = b.video, col = x.clip.col[id];
        if (col === undefined) return;
        hex = v.palette[x.clip.bytes.charCodeAt(Math.floor((t - b.start) / v.ms) % v.frames * v.leds.length + col)];
      } else if (x.fx) { var s = FX.sample(x.fx, id, t - b.start); a *= s.a; rgb = s.rgb; }
      if (a <= 0 || !hex) return;
      if (!rgb) { var n = parseInt(hex.slice(1), 16); rgb = [n >> 16, n >> 8 & 255, n & 255]; }
      c = c.map(function (q, i) { return q + (rgb[i] - q) * Math.min(1, a); });
    });
    return Math.round(Math.max(c[0], c[1], c[2]));
  }

  // A blinker has to go dark in between: one that never does gets a pause at the end.
  function pauses(m, kind) { return kind === "blinker" && !!m.d && m.d.least > .08; }
  // Which LEDs are on this side, and where they are from the middle of the car (0) to the outside (1).
  // One light is drawn as the right one of the car, seen from behind; the left one is its mirror image.
  function sideOf(m, side) {
    var d = m.d, key = "s" + side + !!m.both + !!m.flip;
    if (d[key]) return d[key];
    var out = [];
    for (var i = 0; i < d.n; i++) {
      var x = d.x[i];
      if (!m.both) out.push({ i: i, p: m.flip ? 1 - x : x });
      else if (x >= d.mid === (side === 1)) out.push({ i: i, p: side ? (x - d.mid) / (1 - d.mid) : (d.mid - x) / d.mid });
    }
    return d[key] = out;
  }
  function frameOf(m, u, kind) {
    if (pauses(m, kind)) { if (u >= .65) return null; u /= .65; }
    return m.d.lit[Math.min(FRAMES - 1, Math.floor(u * FRAMES))];
  }
  // How bright the light is from a to b (0-1 outwards) on one side.
  function between(m, kind, side, a, b, u) {
    var sum = 0, n = 0;
    if (kind === "brake" && u >= 1) return 1;
    u = Math.max(0, u) % 1;
    var row = frameOf(m, u, kind), list = sideOf(m, side), near = null, far = 9;
    if (!row) return 0;
    list.forEach(function (l) {
      if (l.p >= a - .001 && l.p <= b + .001) { sum += row[l.i]; n++; }
      var q = Math.abs(l.p - (a + b) / 2); if (q < far) { far = q; near = l; }
    });
    return (n ? sum / n : near ? row[near.i] : 0) / 255;
  }

  // Draw both lights of a car, LED by LED, seen from behind. u below 0 is off.
  function draw(canvas, m, kind, u, color) {
    var k = Math.min(3, window.devicePixelRatio || 1), box = canvas.getBoundingClientRect(), W = Math.round(box.width * k), H = Math.round(box.height * k);
    if (!W || !H) return;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    var g = canvas.getContext("2d"), full = kind === "brake" && u >= 1, off = u < 0, v = Math.max(0, u) % 1, i;
    g.clearRect(0, 0, W, H);
    function dot(x, y, r, a) {
      g.globalAlpha = 1; g.fillStyle = "#1f2025"; circle(x, y, r);
      if (a <= .01) return;
      a = Math.pow(a, .6);
      g.fillStyle = color; g.globalAlpha = a * .22; circle(x, y, r * 2); g.globalAlpha = a; circle(x, y, r);
    }
    function circle(x, y, r) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    var pad = 8 * k, half = W / 2 - pad * 2;
    var d = m.d, row = full || off ? null : frameOf(m, v, kind), wide = m.both ? W - pad * 4 : half, size = Math.min(wide * .92, (H - pad * 3) / Math.max(d.tall, .01));
    // As big as the LEDs' distance allows.
    if (!d.near) { d.near = 1; for (i = 0; i < d.n; i++) for (var j = Math.max(0, i - 6); j < i; j++) { var q = Math.hypot(d.x[i] - d.x[j], d.y[i] - d.y[j]); if (q > .001 && q < d.near) d.near = q; } }
    var dotR = Math.max(1.3 * k, Math.min(6 * k, d.near * size * .34));
    for (i = 0; i < d.n; i++) {
      var a = full ? 1 : row ? row[i] / 255 : 0, y = H / 2 + (d.y[i] - d.tall / 2) * size, x = (m.flip ? .5 - d.x[i] : d.x[i] - .5) * size;
      if (m.both) dot(W / 2 + x, y, dotR, a);
      else { dot(W / 2 + pad + half / 2 + x, y, dotR, a); dot(W / 2 - pad - half / 2 - x, y, dotR, a); }
    }
  }

  // ── For the controller ──
  // One gray clip in its own animation format (OCA3, firmware/src/anim.h) on its address list: for every LED of the outputs with
  // this job, which LED of the design it copies. The controller turns the gray into amber or red.
  // outs: its outputs. use: { back, front }, designs with their d. ms: how long it takes, all in all.
  function compile(outs, kind, use, ms, name) {
    var runs = [], cols = [], colOf = {}, first = 0, job = kind === "blinker" ? 3 : 4, any = outs.some(function (o) { return o.leds && o.jobs & 7; });
    function col(m, which, i) { var key = which + i; if (!(key in colOf)) { colOf[key] = cols.length; cols.push([m, i]); } return colOf[key]; }
    outs.forEach(function (o) {
      var at = first, jobs = any ? o.jobs : 7; first += o.leds;
      if (!o.leds || !(jobs & job)) return;
      var which = kind !== "blinker" || o.side === "rear" || o.jobs & 4 || !use.front ? "back" : "front", m = use[which];
      var bar = !(jobs & 3) || (jobs & 3) === 3, half = o.leds >> 1;
      [0, 1].forEach(function (side) {
        if (!bar && !(jobs & (side ? 2 : 1))) return;
        // The same halves and directions as drivingSignals() in firmware/src/driving.cpp.
        var low = any ? (o.side === "rear") === (side === 1) : side === 0, from = !bar || low ? 0 : half, n = !bar ? o.leds : low ? half : o.leds - half;
        var up = !any ? true : bar ? !low : o.side === "front" ? side === 1 : o.side === "rear" ? side === 0 : o.side !== "left";
        var list = sideOf(m, side), out = list.slice().sort(function (a, b) { return a.p - b.p; });
        for (var i = 0; i < n; i++) {
          var pos = from + (up ? i : n - 1 - i), led = at + (o.flip ? o.leds - 1 - pos : pos), k;
          if (bar && m.both && m.d.n === o.leds) k = led - at;                               // the whole bar, LED by LED
          else if (bar) k = out[Math.floor(i * out.length / n)].i;
          else {
            // One light on its own output: in the order it is wired. If both boards are the same one, the left one has to
            // copy the LED across, or it would run the wrong way.
            var j = Math.round((led - at) * (list.length - 1) / Math.max(1, n - 1));
            k = list[j].i;
            if (m.same && !m.both && side === 0) k = across(m.d, k);
          }
          runs.push([led, col(m, which, k)]);
        }
      });
    });
    if (!runs.length) return null;
    var step = kind === "tail" ? 40 : 20, room = 8000 - runs.length * 7 - 200, frames = Math.max(2, Math.min(Math.floor(room / cols.length), Math.round(ms / step)));
    step = Math.max(1, Math.round(ms / frames));
    var out = [], total = step * frames, SHADES = 32;
    function u8(v) { out.push(v & 255); } function u16(v) { u8(v); u8(v >> 8); } function u32(v) { u16(v & 65535); u16(v >>> 16); }
    var body = [];
    for (var f = 0; f < frames; f++) cols.forEach(function (c) {
      var m = c[0], u = (f + .5) / frames, row = frameOf(m, u, kind), v = row ? row[c[1]] / 255 : 0;
      body.push(Math.round(Math.pow(v, 1 / 1.6) * (SHADES - 1)));
    });
    // The name says which design this is and for which outputs, so that the app sees when it has to send it again.
    var sum = 5381; body.concat([ms], [].concat.apply([], runs)).forEach(function (v) { sum = (sum * 33 ^ v) >>> 0; });
    name = RGB.cleanName(name); while (new TextEncoder().encode(name).length > 22) name = Array.from(name).slice(0, -1).join("");
    var label = new TextEncoder().encode(name), tag = new TextEncoder().encode("#" + sum.toString(36)), bytes = [].concat([].slice.call(label), [].slice.call(tag));
    [79, 67, 65, 51].forEach(u8); u8(kind === "brake" ? 0 : 1); u8(bytes.length); u16(1); u32(total); bytes.forEach(u8);
    u32(0); u32(total); u8(0); u8(0); u32(0); u32(0); u16(runs.length); u8(200); u32(step); u16(frames);
    runs.forEach(function (r) { u16(r[0]); u16(r[1]); u8(255); u8(255); u8(255); });
    u16(cols.length); u16(SHADES);
    for (var s = 0; s < SHADES; s++) { var g = Math.round(255 * Math.pow(s / (SHADES - 1), 1.6)); u8(g); u8(g); u8(g); }
    body.forEach(u8);
    return { bytes: Uint8Array.from(out), name: new TextDecoder().decode(Uint8Array.from(bytes)), format: 3, topAddress: runs.reduce(function (a, r) { return Math.max(a, r[0]); }, 0), unmapped: 0 };
  }
  function across(d, k) {
    var best = k, far = 9;
    for (var i = 0; i < d.n; i++) { var q = Math.hypot(d.x[i] - (1 - d.x[k]), d.y[i] - d.y[k]); if (q < far) { far = q; best = i; } }
    return best;
  }

  return { studio: studio, between: between, draw: draw, compile: compile, pauses: pauses };
})();
