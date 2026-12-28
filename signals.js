/* Custom blinkers, brakes and taillights: what one looks like at any moment, and the version a controller plays.
 * A design is a project from the Studio, with every LED in its place. Only how bright an LED is counts. Its color is
 * not used: signals are amber or red, whatever was painted. The startup is the exception, it keeps its own colors.
 * And white is, on a brake light with boost: there it means the white LED helps the red one.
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
    d.at = leds.map(function (l, i) { return wired.length ? l.address : i; });
    d.lit = []; d.rgb = [];
    for (var f = 0; f < FRAMES; f++) {
      var t = Math.floor((f + .5) / FRAMES * d.ms), row = new Uint8Array(d.n), full = new Uint8Array(d.n * 3);
      leds.forEach(function (l, i) { var c = colorAt(blocks, l.id, t); full.set(c, i * 3); row[i] = Math.max(c[0], c[1], c[2]); });
      d.lit.push(row); d.rgb.push(full);
    }
    // Does it say itself which LEDs to boost? White ones are boosted then, and red ones are not. Without any white, all are.
    d.white = d.rgb.some(function (r) { for (var i = 0; i < r.length; i += 3) { var hi = Math.max(r[i], r[i + 1], r[i + 2]); if (hi > 100 && Math.min(r[i], r[i + 1], r[i + 2]) > hi * .85) return true; } return false; });
    // Two lights in one picture leave a gap in the middle, clearly wider than between their LEDs.
    var s = d.x.slice().sort(function (a, b) { return a - b; }), gap = 0, mid = .5;
    for (var k = 1; k < s.length; k++) if (s[k] - s[k - 1] > gap && (s[k] + s[k - 1]) / 2 > .3 && (s[k] + s[k - 1]) / 2 < .7) { gap = s[k] - s[k - 1]; mid = (s[k] + s[k - 1]) / 2; }
    var left = d.x.filter(function (x) { return x < mid; }).length;
    var steps = s.slice(1).map(function (x, i) { return x - s[i]; }).filter(function (x) { return x > .001; }).sort(function (a, b) { return a - b; });
    d.both = gap > .15 && gap > (steps[steps.length >> 1] || 0) * 2.5 && Math.abs(left / d.n - .5) < .1; d.mid = mid;
    // What the controller asks of them. Two moments in a row, so that none is lost between its frames.
    var sides = d.both ? [0, 1].map(function (q) { return d.x.map(function (x, i) { return i; }).filter(function (i) { return d.x[i] >= mid === (q === 1); }); }) : [d.x.map(function (x, i) { return i; })];
    function twice(test) { return d.lit.some(function (r, i) { return i && test(d.lit[i - 1]) && test(r); }); }
    function most(r) { return r.reduce(function (a, v) { return Math.max(a, v); }, 0); }
    d.strong = sides.every(function (side) { return twice(function (r) { return side.filter(function (i) { return r[i] >= 140; }).length >= side.length * .55; }); });
    d.sleeps = twice(function (r) { return most(r) < 20; });
    d.first = Math.max(0, d.lit.findIndex(function (r) { return most(r) >= 72; }));                  // brakes begin here, not in the dark before it
    d.dips = d.lit.some(function (r) { return most(r) < 72; });
    return d;
  }
  function colorAt(blocks, id, t) {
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
    return c.map(Math.round);
  }

  // A blinker has to go dark in between: one that never does gets a pause at the end. A taillight never may: one that does keeps a little light.
  function pauses(m, kind) { return kind === "blinker" && !m.d.sleeps; }
  function lifts(m, kind) { return kind === "tail" && m.d.dips; }
  function lift(v) { return Math.round(76 + v * .7); }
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
  function indexOf(m, u, kind) {
    var from = kind === "brake" ? m.d.first : 0;
    return from + Math.min(FRAMES - 1 - from, Math.floor(u * (FRAMES - from)));
  }
  // Which of its moments, or -1 for the pause in between.
  function momentAt(m, u, kind) {
    if (pauses(m, kind)) { if (u >= .65) return -1; u /= .65; }
    return indexOf(m, u, kind);
  }
  // How much of LED i is white, 0-1 of how bright it is.
  function whiteOf(d, at, i) { var r = d.rgb[at], k = i * 3, hi = Math.max(r[k], r[k + 1], r[k + 2]); return hi ? Math.min(r[k], r[k + 1], r[k + 2]) / hi : 0; }
  function frameOf(m, u, kind) {
    var i = momentAt(m, u, kind), d = m.d;
    if (i < 0) return null;
    if (!lifts(m, kind)) return d.lit[i];
    d.lifted = d.lifted || [];
    return d.lifted[i] = d.lifted[i] || d.lit[i].map(lift);
  }
  function stays(kind) { return kind === "brake" || kind === "back"; }      // plays once, then stays fully lit
  // How bright the light is from a to b (0-1 outwards) on one side.
  function between(m, kind, side, a, b, u) {
    var sum = 0, n = 0;
    if (stays(kind) && u >= 1) return 1;
    u = Math.max(0, u) % 1;
    var row = frameOf(m, u, kind), list = sideOf(m, side), near = null, far = 9;
    if (!row) return 0;
    list.forEach(function (l) {
      if (l.p >= a - .001 && l.p <= b + .001) { sum += row[l.i]; n++; }
      var q = Math.abs(l.p - (a + b) / 2); if (q < far) { far = q; near = l; }
    });
    return (n ? sum / n : near ? row[near.i] : 0) / 255;
  }

  // Draw both lights of a car, LED by LED, seen from behind. u below 0 is off. boost: the light has it, so show what is brighter.
  function draw(canvas, m, kind, u, color, boost) {
    var k = Math.min(3, window.devicePixelRatio || 1), box = canvas.getBoundingClientRect(), W = Math.round(box.width * k), H = Math.round(box.height * k);
    if (!W || !H) return;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    var g = canvas.getContext("2d"), full = stays(kind) && u >= 1, off = u < 0 || kind === "startup" && u >= 1, v = Math.max(0, u) % 1, i;
    g.clearRect(0, 0, W, H);
    function dot(x, y, r, a) {
      g.globalAlpha = 1; g.fillStyle = "#1f2025"; circle(x, y, r);
      if (a <= .01) return;
      a = Math.pow(a, .6);
      g.fillStyle = color; g.globalAlpha = a * .22; circle(x, y, r * 2); g.globalAlpha = a; circle(x, y, r);
    }
    function circle(x, y, r) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    var pad = 8 * k, half = W / 2 - pad * 2;
    var d = m.d, row = full || off ? null : frameOf(m, v, kind), rgb = kind === "startup" && row ? d.rgb[indexOf(m, v, kind)] : null, whole = m.both || m.where === "car", wide = whole ? W - pad * 4 : half, size = Math.min(wide * .92, (H - pad * 3) / Math.max(d.tall, .01));
    // As big as the LEDs' distance allows.
    if (!d.near) { d.near = 1; for (i = 0; i < d.n; i++) for (var j = Math.max(0, i - 6); j < i; j++) { var q = Math.hypot(d.x[i] - d.x[j], d.y[i] - d.y[j]); if (q > .001 && q < d.near) d.near = q; } }
    var dotR = Math.max(1.3 * k, Math.min(6 * k, d.near * size * .34));
    for (i = 0; i < d.n; i++) {
      var a = full ? 1 : row ? row[i] / 255 : 0, y = H / 2 + (d.y[i] - d.tall / 2) * size, x = (m.flip ? .5 - d.x[i] : d.x[i] - .5) * size;
      if (rgb && a) color = "rgb(" + [0, 1, 2].map(function (q) { return Math.round(rgb[i * 3 + q] / a); }).join() + ")";
      var hot = !boost || !a ? 0 : full || !d.white ? 1 : whiteOf(d, momentAt(m, v, kind), i), size_ = dotR * (1 + hot * .2);
      if (boost) color = "rgb(255," + Math.round(hot * 120) + "," + Math.round(hot * 105) + ")";
      if (whole) dot(W / 2 + x, y, size_, a);
      else { dot(W / 2 + pad + half / 2 + x, y, size_, a); dot(W / 2 - pad - half / 2 - x, y, size_, a); }
    }
  }

  // ── For the controller ──
  // One clip in its own animation format (OCA3, firmware/src/anim.h) on its address list: for every LED of the outputs with
  // this job, which LED of the design it copies. Gray, for the controller turns it into amber or red; only a startup has its colors.
  // outs: its outputs. use: { back, front }, designs with their d. ms: how long it takes, all in all.
  // boost: this controller tells red from white on outputs with boost.
  // given: the jobs that count for "nobody has a job yet, so the whole strip does everything"; before firmware 1.10 only blinkers and brakes.
  function compile(outs, kind, use, ms, name, given, boost) {
    var runs = [], cols = [], colOf = {}, first = 0, any = outs.some(function (o) { return o.leds && o.jobs & (given || 63); }), m0 = use.back;
    // how: 0 as it is, 1 always lit, 2 with a little light kept on. two: with how white it is, for an output with boost
    function col(m, which, i, how, two) { var key = which + how + (two ? "w" : "/") + (how === 1 ? "" : i); if (!(key in colOf)) { colOf[key] = cols.length; cols.push([m, i, how, !!two]); } return colOf[key]; }
    function isRear(o) { return o.side === "rear" || !!(o.jobs & 4); }
    var placed = kind === "startup" && outs.some(function (o) { return o.leds && (m0.where === "front" ? o.side === "front" : isRear(o)); });
    function takes(o) {
      if (kind === "blinker") return !any || o.jobs & 3;
      if (kind === "back") return any && o.jobs & 3 && !isRear(o);
      if (kind === "startup") return !placed || (m0.where === "front" ? o.side === "front" : isRear(o));
      return !any || o.jobs & 4;
    }
    if (kind === "startup" && m0.where === "car") {
      // Made on the whole car's LEDs, by their addresses.
      var total = outs.reduce(function (a, o) { return a + o.leds; }, 0);
      m0.d.at.forEach(function (a, i) { if (a < total) runs.push([a, col(m0, "car", i, 0)]); });
    } else outs.forEach(function (o) {
      var at = first, jobs = any ? o.jobs : 7, mine = []; first += o.leds;
      if (!o.leds || !takes(o)) return;
      var which = kind !== "blinker" || isRear(o) || !use.front ? "back" : "front", m = use[which];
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
          mine.push([led, k]);
        }
      });
      // An output that shows only some of the design may miss what is lit: then brakes are just on, and taillights keep a little light.
      function lit(u) { var row = frameOf(m, u, kind); return row ? mine.reduce(function (a, x) { return Math.max(a, row[x[1]]); }, 0) : 0; }
      var how = kind === "brake" && lit(0) < 72 ? 1 : 0;
      if (kind === "tail") for (var f = 0; f < FRAMES; f++) if (lit((f + .5) / FRAMES) < 72) how = 2;
      var two = boost && o.boost && how !== 1 && (kind === "brake" || kind === "blinker") && m.d.white;
      mine.forEach(function (x) { runs.push([x[0], col(m, which, x[1], how, two)]); });
    });
    if (!runs.length) return null;
    // All five together have to fit in 20 kB on the controller.
    var step = kind === "tail" || kind === "startup" ? 40 : 20, room = (runs.length > 340 ? 8000 : 4000) - runs.length * 7 - 200, frames = Math.max(2, Math.min(Math.floor(room / cols.length), Math.round(ms / step)));
    step = Math.max(1, Math.round(ms / frames));
    var out = [], total_ = step * frames, SHADES = 32;
    function u8(v) { out.push(v & 255); } function u16(v) { u8(v); u8(v >> 8); } function u32(v) { u16(v & 65535); u16(v >>> 16); }
    var body = [], palette = [], extra = {};
    if (kind === "startup") {
      // At most 256 colors: rounded until they fit.
      var all = [];
      for (var g = 0; g < frames; g++) { var at_ = m0.d.rgb[indexOf(m0, (g + .5) / frames, kind)]; cols.forEach(function (c) { all.push([at_[c[1] * 3], at_[c[1] * 3 + 1], at_[c[1] * 3 + 2]]); }); }
      for (var by = 8; !palette.length || palette.length > 256; by *= 1.5) {
        var seen = {}; palette = [];
        body = all.map(function (c) { var q = c.map(function (v) { return Math.min(255, Math.round(Math.round(v / by) * by)); }), key = q.join(); if (!(key in seen)) { seen[key] = palette.length; palette.push(q); } return seen[key]; });
      }
    } else {
      for (var h = 0; h < SHADES; h++) { var gray = Math.round(255 * Math.pow(h / (SHADES - 1), 1.6)); palette.push([gray, gray, gray]); }
      for (var f = 0; f < frames; f++) cols.forEach(function (c) {
        var row = frameOf(c[0], (f + (kind === "brake" ? 0 : .5)) / frames, kind), v = c[2] === 1 ? 255 : row ? row[c[1]] : 0;
        if (c[2] === 2 && !lifts(c[0], kind)) v = lift(v);
        var shade = Math.round(Math.pow(v / 255, 1 / 1.6) * (SHADES - 1)), at = c[3] ? momentAt(c[0], (f + (kind === "brake" ? 0 : .5)) / frames, kind) : -1;
        // Red and white apart: how bright, and in 7 steps how much of that is white. Fully white is the gray one.
        var white = at < 0 || !shade ? 7 : Math.round(whiteOf(c[0].d, at, c[1]) * 7), key = shade + "/" + white;
        if (white < 7 && !(key in extra)) { extra[key] = palette.length; var bright = palette[shade][0], w = Math.round(bright * white / 7); palette.push([bright, w, w]); }
        body.push(white < 7 ? extra[key] : shade);
      });
    }
    // The name says which design this is and for which outputs, so that the app sees when it has to send it again.
    var sum = 5381; body.concat([ms], [].concat.apply([], runs), [].concat.apply([], palette)).forEach(function (v) { sum = (sum * 33 ^ v) >>> 0; });
    name = RGB.cleanName(name); while (new TextEncoder().encode(name).length > 22) name = Array.from(name).slice(0, -1).join("");
    var label = new TextEncoder().encode(name), tag = new TextEncoder().encode("#" + sum.toString(36)), bytes = [].concat([].slice.call(label), [].slice.call(tag));
    [79, 67, 65, 51].forEach(u8); u8(kind === "blinker" || kind === "tail" ? 1 : 0); u8(bytes.length); u16(1); u32(total_); bytes.forEach(u8);
    u32(0); u32(total_); u8(0); u8(0); u32(0); u32(0); u16(runs.length); u8(200); u32(step); u16(frames);
    runs.forEach(function (r) { u16(r[0]); u16(r[1]); u8(255); u8(255); u8(255); });
    u16(cols.length); u16(palette.length);
    palette.forEach(function (c) { c.forEach(u8); });
    body.forEach(u8);
    return { bytes: Uint8Array.from(out), name: new TextDecoder().decode(Uint8Array.from(bytes)), format: 3, topAddress: runs.reduce(function (a, r) { return Math.max(a, r[0]); }, 0), unmapped: 0 };
  }
  function across(d, k) {
    var best = k, far = 9;
    for (var i = 0; i < d.n; i++) { var q = Math.hypot(d.x[i] - (1 - d.x[k]), d.y[i] - d.y[k]); if (q < far) { far = q; best = i; } }
    return best;
  }

  return { studio: studio, between: between, draw: draw, compile: compile, pauses: pauses, lifts: lifts };
})();
