/* Moving effects for animation blocks (chase, wipe, ...).
 * An effect moves through the LEDs a block has colors for. Used by the Studio
 * to draw and by controller.js to export. firmware/src/anim.cpp has the same
 * maths; it is all whole numbers so both give the same picture. */
var FX = (function () {
  "use strict";

  // Position in this list + 1 = effect number on the controller.
  // size: what the size slider means, null = not used. cycle/length in ms.
  var TYPES = [
    { id: "chase",   name: "Chase",         size: "Length",        def: 20,  cycle: 1000 },
    { id: "comet",   name: "Comet",         size: "Tail",          def: 40,  cycle: 1200 },
    { id: "scanner", name: "Scanner",       size: "Width",         def: 25,  cycle: 1600 },
    { id: "wipe",    name: "Wipe on",       size: null,            def: 0,   cycle: 1000, fit: true },
    { id: "fill",    name: "Wipe on/off",   size: null,            def: 0,   cycle: 2000 },
    { id: "theater", name: "Theater",       size: "Spacing",       def: 25,  cycle: 400 },
    { id: "rainbow", name: "Rainbow",       size: "Color spread",  def: 100, cycle: 3000 },
    { id: "twinkle", name: "Twinkle",       size: "How many",      def: 40,  cycle: 700 },
    { id: "pulse",   name: "Pulse",         size: null,            def: 0,   cycle: 1500 },
    { id: "strobe",  name: "Strobe",        size: "On time",       def: 50,  cycle: 120 }
  ];
  var ORDERS = [
    { id: "strip",    name: "Along the strip" },
    { id: "stripRev", name: "Along the strip, reversed" },
    { id: "middle",   name: "Middle of strip outward" },
    { id: "ends",     name: "Ends of strip inward" },
    { id: "right",    name: "Left to right" },
    { id: "left",     name: "Right to left" },
    { id: "down",     name: "Top to bottom" },
    { id: "up",       name: "Bottom to top" }
  ];
  function type(id) { return TYPES.find(function (t) { return t.id === id; }); }
  function number(id) { return TYPES.indexOf(type(id)) + 1; }
  function create(id) {
    var t = type(id);
    return { type: id, order: "strip", size: t.def, cycle: t.cycle, fit: !!t.fit };
  }

  // Works out where each LED sits along the effect, 0..65535.
  // leds: [{id, x, y, address}]
  function prepare(block, leds) {
    var fx = block.effect, list = leds.filter(function (l) { return block.colors[l.id]; });
    list.sort(function (a, b) {
      if ((a.address >= 0) !== (b.address >= 0)) return a.address >= 0 ? -1 : 1;
      return a.address - b.address || a.id - b.id;
    });
    var n = list.length, half = Math.ceil(n / 2), pos = {}, seed = {};
    var axis = fx.order === "left" || fx.order === "right" ? "x" : fx.order === "up" || fx.order === "down" ? "y" : null;
    var lo = Infinity, hi = -Infinity;
    if (axis) list.forEach(function (l) { lo = Math.min(lo, l[axis]); hi = Math.max(hi, l[axis]); });
    list.forEach(function (l, i) {
      var p;
      if (axis) {
        p = hi > lo ? (l[axis] - lo) / (hi - lo) : 0;
        if (fx.order === "left" || fx.order === "up") p = 1 - p;
        p = Math.floor(p * 62000);         // leaves the last LEDs a moment before the cycle ends
      } else {
        var k = i, m = n, edge = Math.min(i, n - 1 - i);
        if (fx.order === "stripRev") k = n - 1 - i;
        if (fx.order === "ends") { k = edge; m = half; }
        if (fx.order === "middle") { k = half - 1 - edge; m = half; }
        p = Math.floor(k * 65536 / m);
      }
      pos[l.id] = p;
      seed[l.id] = l.address >= 0 ? l.address : 1000 + l.id;
    });

    var size = Math.round(Math.max(1, Math.min(100, fx.size || 0)) * 655.35);
    // Never narrower than one LED, or it would blink out between LEDs.
    var one = n ? Math.ceil(65536 / (fx.order === "middle" || fx.order === "ends" ? half : n)) : 0;
    if (fx.type === "chase" || fx.type === "comet") size = Math.max(size, one);
    if (fx.type === "scanner") size = Math.max(size, one * 2);
    if (fx.type === "theater") size = Math.max(size, one * 2);
    return {
      n: number(fx.type), pos: pos, seed: seed, size: Math.min(65535, size),
      cycle: Math.max(20, Math.round(fx.fit ? block.length : fx.cycle) || 1000)
    };
  }

  function hash(a, b) {
    var x = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) >>> 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0;
    return (x ^ (x >>> 16)) & 65535;
  }

  // One LED at t ms into the block: {a: 0..1 how lit, rgb: [r,g,b] to use instead of its color}
  function sample(f, id, t) {
    t = Math.max(0, Math.floor(t));
    var count = Math.floor(t / f.cycle), u = Math.floor((t - count * f.cycle) * 65536 / f.cycle);
    var p = f.pos[id], s = f.size, d, a = 0, rgb = null;
    switch (f.n) {
      case 1: a = ((u - p) & 65535) < s ? 1 : 0; break;
      case 2: d = (u - p) & 65535; if (d < s) { a = 1 - d / s; a *= a; } break;
      case 3: d = Math.abs(p - (u < 32768 ? u * 2 : (65535 - u) * 2)); s = s >> 1; if (d < s) a = 1 - d / s; break;
      case 4: a = p <= u ? 1 : 0; break;
      case 5: a = (u < 32768 ? p <= u * 2 : p > (u - 32768) * 2) ? 1 : 0; break;
      case 6: a = ((u - p * Math.floor(65536 / s)) & 65535) < 21846 ? 1 : 0; break;
      case 7:
        d = ((Math.floor(p * s / 65536) - u) & 65535) * 6;
        var up = (d & 65535) >> 8, dn = 255 - up;
        rgb = [[255, up, 0], [dn, 255, 0], [0, 255, up], [0, dn, 255], [up, 0, 255], [255, 0, dn]][d >> 16];
        a = 1; break;
      case 8:
        d = u + hash(f.seed[id], 0);
        if (hash(f.seed[id], count + (d >> 16) + 1) < s) { d &= 65535; a = (d < 32768 ? d : 65535 - d) / 32768; }
        break;
      case 9: a = 0.5 - 0.5 * Math.cos(u * Math.PI / 32768); break;
      case 10: a = u < s ? 1 : 0; break;
    }
    return { a: a, rgb: rgb };
  }

  return { TYPES: TYPES, ORDERS: ORDERS, type: type, create: create, prepare: prepare, sample: sample };
})();
