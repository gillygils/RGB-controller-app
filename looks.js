/* Ready-made scenes. A scene is a pattern (fx), 1-6 colors and a few numbers,
 * so new ones can be added to SCENES without touching the firmware.
 * sample() draws the previews; firmware/src/looks.cpp has the same maths, all in
 * whole numbers so both give the same picture. */
var LOOKS = (function () {
  "use strict";

  // Flags
  var REV = 1, MIRROR = 2, HARD = 4, BG = 8;   // BG: the last color is the background

  // ── Maths shared with the firmware ──
  function hash(a, b) {
    var x = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) >>> 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0;
    return (x ^ (x >>> 16)) & 65535;
  }
  function div(a, b) { return Math.floor(a / b); }
  function tri(x) { return x < 32768 ? x * 2 : (65535 - x) * 2; }
  function sqr(v) { return div(v * v, 65536); }
  function wave(x) { var t = tri(x & 65535), q = div(t * t, 65536); return Math.min(65535, div(q * (196608 - 2 * t), 65536)); }
  function noise(x, seed) {                    // x in 1/256ths
    var i = div(x, 256), f = x - i * 256, s = (f * f * (768 - 2 * f)) >> 16;
    var a = hash(i, seed), b = hash(i + 1, seed);
    return a + (((b - a) * s) >> 8);
  }
  function mix(a, b, v) {                      // v 0-65535
    v += v >> 15;
    return [a[0] + (((b[0] - a[0]) * v) >> 16), a[1] + (((b[1] - a[1]) * v) >> 16), a[2] + (((b[2] - a[2]) * v) >> 16)];
  }
  function brighter(a, b) { return [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])]; }

  function hexes(list) {
    return list.map(function (h) { var n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; });
  }
  // look: {fx, colors:["#rrggbb"], size, cycle, flags}. c: clock in ms. level: 0-65535 for Music.
  function sampler(look) {
    var all = hexes(look.colors), hasBg = (look.flags & BG) && all.length > 1;
    var bg = hasBg ? all[all.length - 1] : [0, 0, 0], col = hasBg ? all.slice(0, -1) : all, nc = col.length;
    var size = Math.max(1, Math.min(100, look.size)), cycle = Math.max(20, look.cycle);

    function pick(i) { return col[i % nc]; }
    function around(x) {                       // palette as a loop
      var y = (x & 65535) * nc, i = y >> 16;
      return (look.flags & HARD) ? col[i] : mix(col[i], col[(i + 1) % nc], y & 65535);
    }
    function ramp(v) {                         // palette from first to last
      if (nc === 1) return mix(bg, col[0], v);
      var y = v * (nc - 1), i = y >> 16;
      return mix(col[i], col[i + 1], y & 65535);
    }

    return function (i, n, c, level) {
      var k = i, m = n;
      if (look.flags & MIRROR) { m = (n + 1) >> 1; k = Math.min(i, n - 1 - i); }
      if (look.flags & REV) k = m - 1 - k;
      var p = div(k * 65536, m), one = div(65536 + m - 1, m);
      var count = div(c, cycle), u = div((c - count * cycle) * 65536, cycle), t8 = div(c * 256, cycle);
      var s = Math.min(65535, Math.max(size * 655, one)), d, v, h, j, q, w, slot, out;
      switch (look.fx) {
        case 1: return col[0];
        case 2: return around(div(p * size, 25) + 65536 - u);
        case 3: return mix(bg, pick(count), 2000 + div(sqr(tri(u)) * 63535, 65536));
        case 4: return ((u - p) & 65535) < s ? pick(count + (p <= u ? 1 : 0)) : bg;
        case 5:
          d = (u - p) & 65535;
          return d < s ? mix(bg, pick(count + (p <= u ? 1 : 0)), sqr(65535 - div(d * 65535, s))) : bg;
        case 6:
          out = bg;
          d = (u - p) & 65535; if (d < s) out = brighter(out, mix(bg, pick(0), sqr(65535 - div(d * 65535, s))));
          d = (u + p) & 65535; if (d < s) out = brighter(out, mix(bg, pick(1), sqr(65535 - div(d * 65535, s))));
          return out;
        case 7:
          d = Math.abs(p - tri(u)); w = Math.max(s >> 1, one);
          return d < w ? mix(bg, pick(count), sqr(65535 - div(d * 65535, w))) : bg;
        case 8: return p <= u ? pick(count + 1) : pick(count);
        case 9: return ((u - p * div(65536, Math.min(32768, Math.max(s, one * 3)))) & 65535) < 21846 ? pick(count) : bg;
        case 10:
          d = u + hash(k, 0); slot = count + (d >> 16) + 1;
          return hash(k, slot) < s ? mix(bg, pick(hash(k, slot + 7777)), tri(d & 65535)) : bg;
        case 11: return u < size * 655 ? pick(count) : bg;
        case 12:
          h = p < 32768 ? 0 : 1; q = u >> 12;
          return (q >> 3) === h && (q & 7) < 6 && !(q & 1) ? pick(h) : bg;
        case 13:
          q = div(p * size, 2560);
          v = noise(q + t8, 1) * 5 + noise(q * 2 + t8 * 3, 2) * 3;
          return ramp(Math.min(65535, v >> 3));
        case 14:
          q = div(p * size, 40);
          return ramp((wave(q + u) + wave(div(q * 5, 3) + 131072 - 2 * u)) >> 1);
        case 15:
          h = div(k, Math.max(1, div(m * size + 50, 100)));
          d = u + hash(h, 0);
          return pick(hash(h, count + (d >> 16) + 1));
        case 16:
          out = bg;
          for (j = 0; j < 3; j++) {
            w = div(cycle * (3 + j), 3); q = c + div(hash(j, 9) * w, 65536);
            q = div((q % w) * 65536, w); d = (q - p) & 65535;
            if (d < s) out = brighter(out, mix(bg, pick(j), sqr(65535 - div(d * 65535, s))));
          }
          return out;
        case 17: return (u < 32768 ? p <= u * 2 : p > (u - 32768) * 2) ? pick(count) : bg;
        case 18:
          h = div(tri(u) * (65536 - s), 65536);
          return p >= h && p < h + s ? pick(count * 2 + (u >> 15)) : bg;
        case 19:
          d = Math.abs(u - 4000); v = d < 4000 ? 65535 - div(d * 65535, 4000) : 0;
          d = Math.abs(u - 15000); if (d < 6000) v = Math.max(v, 45000 - div(d * 45000, 6000));
          return mix(bg, pick(0), v);
        case 20:
          v = 22000 + (noise(t8 * 4, 3) >> 2) + (noise(t8 * 5 + k * 90, 4) >> 2);
          return mix(bg, pick(hash(k, 1)), Math.min(65535, v));
        case 21:
          if (hash(count, 5) >= size * 655) return bg;
          d = Math.abs(p - hash(count, 6));
          return d < 14000 && (u < 5000 || (u > 9000 && u < 12000) || (u > 16000 && u < 26000)) ? pick(count) : bg;
        case 22: slot = div(c, 60); return hash(k, slot) < size * 80 ? pick(hash(k, slot + 99)) : bg;
        case 23:
          d = Math.abs(Math.abs(p - hash(count, 8)) - u); w = Math.max(s >> 1, one * 2);
          return d < w ? mix(bg, pick(count), div((65535 - div(d * 65535, w)) * (65535 - u), 65536)) : bg;
        case 24:
          w = Math.max(3, size >> 2); h = div(p * w, 65536); j = div(u * w, 65536); q = (u * w) & 65535;
          return h >= w - j || h === div(q * (w - j), 65536) ? pick(count) : bg;
        case 25: return around(p < 32768 ? u : u + 32768);
        case 26: return p <= level ? ramp(p) : bg;
        case 27:
          d = Math.abs(p - 32768) * 2; h = u < 56000 ? 65535 : 65535 - tri(div((u - 56000) * 65535, 9536));
          return d <= h ? pick(count) : bg;
      }
      return [0, 0, 0];
    };
  }

  // ── The scenes ──
  // name | pattern | colors | size | cycle ms | flags
  var RAINBOW = "ff0000 ffb000 40ff00 00ffb0 0060ff c000ff";
  var CATS = {
    "Popular": [
      ["Rainbow Wave", 2, RAINBOW, 25, 4000], ["Breathing", 3, "00d4ff", 50, 3500], ["Knight Rider", 7, "ff0000", 25, 1800],
      ["Strobe", 11, "ffffff", 50, 120], ["Color Cycle", 25, RAINBOW, 1, 12000], ["Music Sync", 26, "00ff40 ffe000 ff0000", 50, 1000],
      ["Underglow Pulse", 3, "8000ff", 50, 2600], ["Fire", 13, "100000 ff2000 ff8000 ffd060", 60, 700], ["Ocean Wave", 14, "001040 0060c0 00e0ff", 50, 6000],
      ["Police", 12, "ff0000 0020ff", 50, 900], ["Comet", 5, "ffffff", 35, 1500], ["Twinkle", 10, "ffffff", 35, 1400],
      ["Meteor Shower", 16, "80c0ff ffffff 4060ff", 30, 1600], ["Theater Chase", 9, "ffa000", 8, 350], ["Rainbow Comet", 5, RAINBOW, 45, 1400]
    ],
    "Chill": [
      ["Lavender Drift", 2, "6020ff ff60c0 a040ff", 20, 9000], ["Deep Sea", 14, "000820 003070 00a0a0", 60, 9000], ["Candlelight", 20, "ff7010 ff9030", 50, 1500],
      ["Slow Sunset", 2, "ff3000 ff8020 c01060 400080", 15, 14000], ["Northern Lights", 14, "001008 00ff80 0080ff 8020ff", 45, 9000], ["Moonlight", 14, "101830 6080c0 c0d8ff", 35, 11000],
      ["Mint Breeze", 2, "00ffa0 80ffd0 00c0a0", 20, 8000], ["Rose Glow", 3, "ff2060 ff80a0", 50, 5000], ["Lo-Fi Purple", 14, "180030 8020c0 ff60a0", 40, 8000],
      ["Fireflies", 10, "c0ff20 002008", 12, 3000, BG], ["Warm Embers", 13, "200400 a02000 ff5000", 40, 1800], ["Cotton Candy", 2, "ff80c0 80c0ff", 25, 7000],
      ["Fog", 14, "202028 8088a0", 30, 12000], ["Zen Garden", 14, "002010 20a040 c0ff80", 30, 10000], ["Lava Lamp", 14, "400010 ff2000 ff8000", 50, 7000],
      ["Slow Tide", 14, "003050 00c0c0", 25, 8000, MIRROR], ["Starry Night", 10, "ffffff c0d0ff 000418", 18, 2600, BG], ["Dusk", 25, "ff5020 6020a0", 50, 9000]
    ],
    "Party": [
      ["Disco Blocks", 15, "ff0040 00ff80 0060ff ffe000 ff00ff", 10, 450], ["Confetti", 22, "ff0040 00ff80 0080ff ffe000 ff00ff", 60, 500], ["Neon Rush", 4, "ff00ff 00ffff 00ff40", 30, 700],
      ["Laser Cross", 6, "ff0060 00ffff", 25, 900], ["Bouncer", 18, "00ffff ff00ff ffff00", 20, 1100], ["Rave Strobe", 11, "ff00ff 00ffff ffff00", 45, 110],
      ["Color Wipe", 8, "ff0000 00ff00 0000ff ffff00 ff00ff 00ffff", 50, 700], ["Popping Candy", 10, "ff0080 00ffff ffff00 80ff00", 60, 600], ["Glow Sticks", 2, "00ff40 ff00a0 ffff00 00a0ff", 60, 1800, HARD],
      ["Bass Drop", 17, "ff0060 6000ff 00ffff", 50, 1200, MIRROR], ["Rainbow Strobe", 11, RAINBOW, 50, 160], ["Rainbow Sparkle", 10, RAINBOW, 55, 700],
      ["Turbo Theater", 9, "ff0040 00ffff ffff00", 10, 220], ["Dance Floor", 15, "ff0000 00ff00 0000ff ff00ff ffff00 00ffff", 20, 700], ["Afterparty", 23, "ff00a0 00c0ff 8000ff", 25, 1100],
      ["Music Neon", 26, "00ffff 8000ff ff00a0", 50, 1000, MIRROR], ["Music Lime", 26, "008020 80ff00 ffff80", 50, 1000], ["Hyper Rainbow", 2, RAINBOW, 60, 900]
    ],
    "Car Show": [
      ["Cylon Blue", 7, "0060ff", 22, 1500], ["Cylon Green", 7, "00ff40", 22, 1500], ["Dual Scanner", 7, "ff0000", 30, 1300, MIRROR],
      ["White Sweep", 5, "ffffff 101018", 40, 1300, BG], ["Center Burst", 17, "ffffff", 50, 1600, MIRROR | REV], ["Ice Runner", 16, "00c0ff ffffff 0060ff", 25, 1200],
      ["Red Hunter", 5, "ff0000 180000", 50, 1000, BG], ["Turbo Boost", 4, "0080ff 000820", 35, 500, BG], ["Drift King", 6, "ff4000 00c0ff", 40, 1300],
      ["Carbon Pulse", 3, "ffffff 0a0a0c", 50, 2400, BG], ["Stacker", 24, "ff0020 0060ff ffffff", 40, 4000], ["Nitro Purge", 16, "80e0ff ffffff c0f0ff", 45, 800],
      ["Midnight Purple", 14, "10002a 6000ff c040ff", 35, 5000], ["Gold Rush", 5, "ffb000 201000", 45, 1500, BG], ["Track Lights", 9, "ffffff", 12, 500],
      ["Tail Glow", 3, "ff0000 280000", 50, 2200, BG], ["Launch Control", 24, "ff0000 ffc000 00ff00", 28, 2600], ["Halo Spin", 4, "ffffff 0030ff", 45, 1200, BG],
      ["Ghost Rider", 13, "001020 0060ff 40e0ff ffffff", 60, 700], ["Demon Eyes", 27, "ff0000", 50, 4000], ["Pink Loop", 4, "ff2d95 ffffff", 18, 2400, BG], ["Neon Green Eyes", 27, "39ff14", 50, 3500], ["Ice Blue Eyes", 27, "40c0ff", 50, 4500]
    ],
    "Nature": [
      ["Lightning Storm", 21, "ffffff c0d0ff 000618", 55, 900, BG], ["Rain", 16, "2060ff 60a0ff 4080ff", 12, 900, REV], ["Snowfall", 16, "ffffff c0e0ff ffffff", 10, 2600, REV],
      ["Forest", 14, "001800 108020 80c020", 45, 8000], ["Volcano", 13, "200000 c01000 ff6000 ffe080", 70, 900], ["Waterfall", 13, "001040 0060ff 80e0ff ffffff", 70, 600],
      ["Sunrise", 14, "200010 ff4000 ffc040 fff0c0", 20, 14000], ["Aurora Pink", 14, "001020 ff40a0 40ffc0", 40, 8000], ["Autumn Leaves", 15, "ff4000 c02000 ffa000 804000", 8, 2400],
      ["Spring Bloom", 10, "ff80c0 ffff80 80ff80 081808", 45, 1800, BG], ["Coral Reef", 14, "0060a0 00e0c0 ff6080", 55, 6000], ["Desert Heat", 14, "601000 ff8000 ffd080", 30, 6000],
      ["Ripples on Water", 23, "a0e0ff 001830", 25, 1600, BG], ["Glacier", 2, "c0f0ff 4090ff ffffff", 30, 10000], ["Thunder Purple", 21, "e0a0ff 0a0018", 60, 800, BG],
      ["Swamp", 14, "081000 306010 a0c000", 50, 7000], ["Bonfire", 13, "180000 ff3000 ffa020", 45, 900, MIRROR], ["Jellyfish", 3, "ff40c0 4080ff 001028", 50, 3600, BG]
    ],
    "Holidays": [
      ["Christmas Stripes", 2, "ff0000 00c020", 50, 3000, HARD], ["Candy Cane", 2, "ff0000 ffffff", 60, 2500, HARD], ["Christmas Lights", 15, "ff0000 00ff20 0040ff ffb000", 2, 1600],
      ["Snowy Pines", 10, "ffffff 004010", 25, 1500, BG], ["Halloween", 14, "200030 8000c0 ff6000", 50, 4000], ["Pumpkin Flicker", 20, "ff5000 ff7000", 50, 900],
      ["Haunted", 21, "a000ff 00ff40 080010", 60, 1100, BG], ["Witch's Brew", 13, "002000 20c000 a0ff20", 60, 1000], ["Zombie Eyes", 27, "80ff00 c0ff40", 50, 2600],
      ["Fourth of July", 16, "ff0000 ffffff 0030ff", 30, 1300], ["Fireworks", 23, "ff2020 ffffff 4060ff ffd020", 18, 1000], ["New Year Gold", 10, "ffd060 ffffff 201000", 50, 700, BG],
      ["Valentine", 19, "ff0040 200008", 50, 1300, BG], ["Love Letters", 2, "ff0050 ff80b0 ffffff", 40, 4500], ["St Patrick's", 5, "00ff30 c0ff40 002008", 40, 1500, BG],
      ["Easter Pastels", 2, "ffb0d0 b0ffd0 b0d0ff fff0a0", 30, 6000], ["Thanksgiving", 2, "ff6000 a03000 ffb020", 35, 6000], ["Mardi Gras", 9, "8000ff 00c020 ffc000", 12, 500]
    ],
    "Colors": [
      ["Red White Blue", 2, "ff0000 ffffff 0030ff", 40, 3500, HARD], ["Black & Gold", 4, "ffb000", 50, 1500], ["Orange & Blue", 25, "ff5000 0040ff", 50, 3000],
      ["Purple & Gold", 2, "6000c0 ffb000", 50, 3000, HARD], ["Green & White", 8, "00c040 ffffff", 50, 1200], ["Red & Black", 9, "ff0000", 20, 700],
      ["Teal & Orange", 2, "00c0b0 ff6000", 30, 5000], ["Pink & Blue", 6, "ff40a0 40a0ff", 45, 1600], ["Miami", 2, "ff2090 00e0ff 8040ff", 30, 4000],
      ["Synthwave", 14, "1a0040 ff0090 ff9000", 45, 5000], ["Vaporwave", 2, "ff70d0 70d0ff c090ff", 25, 6000], ["Cyberpunk", 6, "ffe000 00ffff", 35, 1100],
      ["Matrix", 16, "00ff40 40ff80 008020", 25, 1100, REV], ["Toxic", 14, "002000 60ff00 e0ff00", 55, 3000], ["Bubblegum", 14, "ff40a0 ffc0e0", 40, 5000],
      ["Emerald City", 14, "002818 00c060 a0ffd0", 40, 6000], ["Royal Blue", 14, "000830 1030ff 80a0ff", 40, 6000], ["Blood Moon", 14, "180000 a00000 ff4020", 35, 8000],
      ["Ice & Fire", 25, "00a0ff ff3000", 50, 3500], ["Rasta", 2, "00a020 ffd000 e00000", 40, 5000, HARD], ["Sherbet", 2, "ff9040 ff60a0 ffe060", 30, 6000]
    ],
    "Motion": [
      ["Single Chase", 4, "00ffff", 8, 1000], ["Chase Pair", 4, "ff8000", 15, 1100, MIRROR], ["Inward Comets", 5, "00ff80", 45, 1200, MIRROR],
      ["Outward Comets", 5, "ff0080", 45, 1200, MIRROR | REV], ["Reverse Comet", 5, "8060ff", 40, 1400, REV], ["Slow Wipe", 8, "4000ff 00ffc0", 50, 3000],
      ["Curtain", 17, "ff0060 0060ff", 50, 2600, MIRROR], ["Ping Pong", 18, "ffffff", 8, 1200], ["Big Bounce", 18, "ff4000 00a0ff", 40, 1800],
      ["Stack Up", 24, "00ff80 00a0ff a000ff", 60, 5000], ["Stack Center", 24, "ffc000 ff4000", 32, 3000, MIRROR], ["Marquee Fast", 9, "ffffff", 6, 180],
      ["Ripple", 23, "00ffff ff00ff", 30, 1300], ["Side Swap", 25, "ff0080 0080ff", 50, 1600], ["Crossfire", 6, "ff2000 ffc000", 30, 700],
      ["Swarm", 16, "ffff00 ff8000 ffff80", 14, 1000], ["Scanner Rainbow", 7, RAINBOW, 30, 1200], ["Wipe In Out", 17, "00ffff", 50, 2000]
    ],
    "Pulse": [
      ["Heartbeat", 19, "ff0020", 50, 1100], ["Heartbeat Blue", 19, "0060ff", 50, 1100], ["Slow Breath White", 3, "ffffff", 50, 5000],
      ["Rainbow Breath", 3, RAINBOW, 50, 3000], ["Alarm", 11, "ff0000", 50, 700], ["Hazard", 11, "ff8000", 50, 900],
      ["Double Tap", 19, "ffffff 080810", 50, 900, BG], ["Warp Core", 3, "00a0ff 0020ff", 50, 1100], ["Red Alert", 3, "ff0000 200000", 50, 1400, BG],
      ["Camera Flash", 22, "ffffff", 6, 100], ["Glitter Gold", 22, "fff0c0 402000", 30, 100, BG], ["Glitter Ice", 22, "ffffff 002040", 30, 100, BG],
      ["Warning Split", 12, "ff8000 ff8000", 50, 800], ["Blue Beacon", 12, "0030ff 0030ff", 50, 900], ["White Warning", 12, "ffffff ffffff", 50, 700]
    ],
    "Solid": [
      ["Solid Color", 1, "00d4ff", 50, 1000], ["Pure White", 1, "ffffff", 50, 1000], ["Warm White", 1, "ffb060", 50, 1000],
      ["Solid Red", 1, "ff0000", 50, 1000], ["Solid Green", 1, "00ff00", 50, 1000], ["Solid Blue", 1, "0000ff", 50, 1000],
      ["Solid Purple", 1, "8000ff", 50, 1000], ["Solid Pink", 1, "ff2080", 50, 1000], ["Solid Amber", 1, "ff8000", 50, 1000], ["Rainbow Still", 2, RAINBOW, 25, 60000]
    ]
  };
  var SCENES = [];
  Object.keys(CATS).forEach(function (cat) {
    CATS[cat].forEach(function (r) {
      SCENES.push({ name: r[0], cat: cat, fx: r[1], colors: r[2].split(" ").map(function (h) { return "#" + h; }), size: r[3], cycle: r[4], flags: r[5] || 0 });
    });
  });

  function byName(a, b) { return a.localeCompare(b, "en", { sensitivity: "base" }); }
  SCENES.sort(function (a, b) { return byName(a.name, b.name); });

  return {
    SCENES: SCENES, byName: byName, CATS: Object.keys(CATS), COUNT: 27, MUSIC: 26, sampler: sampler,
    find: function (name) { return SCENES.find(function (s) { return s.name === name; }); },
    // What the controller needs, with other colors if given.
    pack: function (s, colors) {
      return { name: s.name, fx: s.fx, colors: colors || s.colors, size: s.size, cycle: s.cycle, flags: s.flags };
    }
  };
})();
