/* A simulation for trying out line-ups. It uses the real scene patterns, but no
 * controllers. Nothing here is part of the app yet. */
(function () {
  "use strict";
  var LEDS = 26, RATE = [.25, .4, .6, .8, 1, 1.3, 1.7, 2.1, 2.5, 3];
  var GOOD = ["Knight Rider", "Pink Loop", "Comet", "Rainbow Wave", "Red Hunter", "Drift King", "Ping Pong", "Stacker", "Color Wipe", "Police", "Heartbeat", "Ocean Wave", "Theater Chase"];
  var S = { form: "side", lights: "full", mode: "1", how: "tap", n: "3", kind: "car" };
  var cars = [], clock = 0, last = 0, asking = 0, drag = null, settle = 0;
  var cv = document.getElementById("road"), c = cv.getContext("2d"), W = 0, H = 0;
  function $(id) { return document.getElementById(id); }

  // slot: where it really is, from the left (or front). spot: what its controller thinks, 0 = none yet.
  function make(n) {
    cars = [];
    for (var i = 0; i < n; i++) cars.push({ name: "ABCDEF"[i], slot: i, spot: i + 1, x: null, y: null });
    asking = 0;
  }
  function bySlot() { return cars.slice().sort(function (a, b) { return a.slot - b.slot; }); }
  function isRight() { return cars.every(function (v) { return v.spot === v.slot + 1; }); }
  function first() { return S.form === "side" ? "the far left" : "the front"; }

  // Spots that fix themselves, and how long that takes.
  function auto() { return S.how === "sensor" ? 700 : S.how === "gps" && S.form === "convoy" ? 1800 : 0; }

  // ── Where the LEDs are ──
  // x: -0.5 left to 0.5 right, y: -0.5 tail to 0.5 nose, j: 0..1 along its own strip.
  // part and f: which side of the vehicle, and how far along it, going nose, right, tail, left.
  var AROUND = 84;
  function layout() {
    var out = [], i, p;
    function add(x, y, j) {
      var part = x > .52 ? 1 : x < -.52 ? 3 : y > 0 ? 0 : 2;
      out.push({ x: x, y: y, j: j, part: part, f: part === 0 ? x + .5 : part === 1 ? .5 - y : part === 2 ? .5 - x : y + .5 });
    }
    if (S.lights === "across") for (i = 0; i < LEDS; i++) { p = (i + .5) / LEDS; add(p - .5, .53, p); add(p - .5, -.53, p); }
    if (S.lights === "along") for (i = 0; i < LEDS; i++) { p = (i + .5) / LEDS; add(-.56, .5 - p, p); add(.56, .5 - p, p); }
    if (S.lights === "full") {
      var r = S.kind === "bike" ? .34 : .46, sum = 2 * (r + 1);        // width and length, for even spacing
      for (i = 0; i < AROUND; i++) {
        var d = (i + .5) / AROUND * sum, j = (i + .5) / AROUND;
        if (d < r) add(d / r - .5, .53, j);                             // nose, left to right
        else if (d < r + 1) add(.56, .5 - (d - r), j);                  // right side, back
        else if (d < 2 * r + 1) add(.5 - (d - r - 1) / r, -.53, j);     // tail
        else add(-.56, (d - 2 * r - 1) - .5, j);                        // left side, forward
      }
    }
    // One strand per side of the face, each an upper and a lower arm.
    if (S.lights === "drl") for (i = 0; i < LEDS; i++) {
      p = (i + .5) / LEDS;
      var left = p < .5, q = left ? 1 - p * 2 : p * 2 - 1;              // 0 at the middle, 1 at the outside
      add((left ? -1 : 1) * (.12 + q * .34), .53 - q * q * .1, p);
    }
    return out;
  }
  // Do the lights reach along the line, or does each vehicle make one step of it?
  function lined() { return S.lights === "full" || (S.form === "side") === (S.lights !== "along"); }

  // Big loop: once around the outside of the whole group. Sides that face
  // another vehicle are not part of it (-1).
  function around(d, k, n) {
    var r = S.kind === "bike" ? .34 : .46, convoy = S.form === "convoy", front = k === 0, last = k === n - 1, end = n - 1 - k;
    if (convoy) {
      if (d.part === 0) return front ? d.f * r : -1;
      if (d.part === 1) return r + k + d.f;
      if (d.part === 2) return last ? r + n + d.f * r : -1;
      return 2 * r + n + end + d.f;
    }
    if (d.part === 0) return (k + d.f) * r;
    if (d.part === 1) return last ? n * r + d.f : -1;
    if (d.part === 2) return n * r + 1 + (end + d.f) * r;
    return front ? 2 * n * r + 1 + d.f : -1;
  }

  // ── Colors, worked out like the controllers do ──
  function rgb(v, n, draw, look, dots) {
    var k = v.spot - 1, i, j, mode = Number(S.mode), t = Math.floor(clock), N = S.lights === "full" ? AROUND : LEDS;
    if (mode === 5) {
      var w = S.kind === "bike" ? .34 : .46, len = S.form === "convoy" ? 2 * (w + n) : 2 * (n * w + 1), M = Math.round(len * 60);
      var rest = (look.flags & 8) && look.colors.length > 1 ? parseInt(look.colors[look.colors.length - 1].slice(1), 16) : 0;
      t = Math.floor(t * 2 * (w + 1) / len);             // the same pace however long the line is
      return dots.map(function (d) {
        var s = around(d, k, n);
        return s < 0 ? [rest >> 16, (rest >> 8) & 255, rest & 255] : draw(Math.min(M - 1, Math.floor(s / len * M)), M, t, 30000);
      });
    }
    if (mode === 1 && !lined()) {
      var top = [0, 0, 0];
      for (j = 0; j < 8; j++) { var q = draw(k * 8 + j, n * 8, t, 30000); if (q[0] + q[1] + q[2] > top[0] + top[1] + top[2]) top = q; }
      return dots.map(function () { return top; });
    }
    if (mode === 1) return dots.map(function (d) {
      var u = S.form === "side" ? d.x / 1.12 + .5 : .5 - d.y / 1.06;    // how far along the line within this vehicle
      return draw(k * LEDS + Math.max(0, Math.min(LEDS - 1, Math.floor(u * LEDS))), n * LEDS, t, 30000);
    });
    if (mode === 3 && Math.floor(t / look.cycle) % n !== k) return dots.map(function () { return [0, 0, 0]; });
    if (mode === 4) t += Math.floor(look.cycle * (n - k) / n);
    return dots.map(function (d) {
      i = Math.floor(d.j * N);
      return draw(mode === 2 && k * 2 >= n ? N - 1 - i : i, N, t, 30000);
    });
  }

  // ── Drawing ──
  function size() {
    var r = window.devicePixelRatio || 1;
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = W * r; cv.height = H * r;
    c.setTransform(r, 0, 0, r, 0, 0);
  }
  function shape() {
    var n = cars.length, cell = (W - 24) / n, bike = S.kind === "bike", ratio = bike ? .34 : .46, len, wid;
    if (S.form === "side") { len = Math.min(H * .62, cell * .8 / ratio); wid = len * ratio; }
    else { len = Math.min(cell * .84, H * .27 / ratio); wid = len * ratio; }      // two lanes
    return { cell: cell, len: len, wid: wid };
  }
  function home(v, g) { return { x: 12 + g.cell * (v.slot + .5), y: S.form === "side" ? H / 2 : H * .7 }; }
  function box(x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }

  function lights(dots, colors, r, place) {
    dots.forEach(function (d, i) {
      var col = colors[i], lit = col[0] + col[1] + col[2] > 24, p = place(d);
      c.fillStyle = lit ? "rgb(" + col.map(Math.round).join() + ")" : "#34344c";
      c.shadowColor = c.fillStyle; c.shadowBlur = lit ? 22 : 0;
      c.beginPath(); c.arc(p[0], p[1], r, 0, 7); c.fill();
    });
    c.shadowBlur = 0;
  }

  // Head on, for matching DRLs side by side.
  function drawFace(v, g, dots, colors) {
    var w = Math.min(g.cell * .78, H * .6), bike = S.kind === "bike", body = drag && drag.v === v ? "#3a3a58" : "#2a2a42";
    c.save(); c.translate(v.x, v.y); c.fillStyle = body;
    if (bike) {
      box(-w * .07, w * .1, w * .14, w * .5, w * .07); c.fill();                       // wheel
      c.fillStyle = "#3c3c5a"; box(-w * .5, -w * .3, w, w * .05, 4); c.fill();         // bars
      c.beginPath(); c.arc(-w * .44, -w * .42, w * .07, 0, 7); c.arc(w * .44, -w * .42, w * .07, 0, 7); c.fill();
      c.fillStyle = body;
      c.beginPath(); c.moveTo(-w * .27, -w * .24); c.lineTo(w * .27, -w * .24); c.lineTo(w * .2, w * .1); c.lineTo(0, w * .2); c.lineTo(-w * .2, w * .1); c.closePath(); c.fill();
      c.fillStyle = "#0c0c14"; c.beginPath(); c.arc(0, w * .06, w * .055, 0, 7); c.fill();  // headlight
    } else {
      c.beginPath(); c.moveTo(-w * .32, -w * .3); c.lineTo(w * .32, -w * .3); c.lineTo(w * .42, -w * .06); c.lineTo(-w * .42, -w * .06); c.closePath(); c.fill();
      box(-w * .5, -w * .08, w, w * .34, w * .07); c.fill();
      c.fillStyle = "#14141f"; box(-w * .16, w * .06, w * .32, w * .12, 5); c.fill();
      box(-w * .46, w * .24, w * .15, w * .12, 4); c.fill(); box(w * .31, w * .24, w * .15, w * .12, 4); c.fill();
    }
    // Each side is a Y on a bike, an L on a car: the strand and a second arm that copies it.
    function arm(up) {
      return function (d) {
        var side = d.j < .5 ? -1 : 1, q = side < 0 ? 1 - d.j * 2 : d.j * 2 - 1;
        if (bike) return [side * w * (.075 + q * .15), w * (.03 + (up ? -q * .2 : q > .45 ? (q - .45) * .1 - .04 : -q * .09))];
        return up ? [side * w * (.24 + q * .22), w * -.01] : [side * w * .46, w * (-.01 + q * .15)];
      };
    }
    lights(dots, colors, Math.max(2.4, w * .017), arm(true));
    lights(dots, colors, Math.max(2.4, w * .017), arm(false));
    c.restore();
    badge(v, v.x, v.y - Math.min(H * .38, w * .62));
  }

  function badge(v, x, y) {
    var wrong = v.spot && v.spot !== v.slot + 1;
    c.beginPath(); c.arc(x, y, 15, 0, 7);
    c.fillStyle = !v.spot ? "#55556e" : asking ? "#00e676" : wrong ? "#ffb020" : "#00d4ff"; c.fill();
    c.fillStyle = "#001018"; c.font = "800 16px system-ui"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(v.spot || "?", x, y + 1);
  }

  function drawCar(v, g, dots, colors) {
    if (S.lights === "drl" && S.form === "side") { drawFace(v, g, dots, colors); return; }
    var L = g.len, B = g.wid;
    c.save();
    c.translate(v.x, v.y);
    c.rotate(S.form === "side" ? 0 : Math.PI / 2);         // drawn nose down; turned to nose left
    c.fillStyle = drag && drag.v === v ? "#3a3a58" : "#2a2a42";
    if (S.kind === "bike") {
      box(-B * .2, -L / 2, B * .4, L, B * .2); c.fill();
      c.fillStyle = "#3c3c5a"; box(-B * .5, L * .24, B, L * .05, 3); c.fill();
      c.beginPath(); c.ellipse(0, -L * .02, B * .3, L * .17, 0, 0, 7); c.fill();
    } else {
      box(-B / 2, -L / 2, B, L, B * .24); c.fill();
      c.fillStyle = "#14141f";
      box(-B * .38, L * .1, B * .76, L * .13, 5); c.fill();
      box(-B * .36, -L * .36, B * .72, L * .1, 5); c.fill();
    }
    lights(dots, colors, Math.max(2.4, Math.min(5, (S.lights === "along" || S.lights === "full" ? L : B) / LEDS * .8)), function (d) { return [d.x * B, d.y * L]; });
    c.restore();
    badge(v, v.x, v.y);
  }

  function frame(now) {
    var dt = Math.min(100, now - last), look = LOOKS.find($("scene").value), draw = LOOKS.sampler(look), g = shape();
    last = now; clock += dt * RATE[$("speed").value - 1];
    if (auto() && !drag && !isRight() && now > settle && !cars.some(function (v) { return v.passing; })) { cars.forEach(function (v) { v.spot = v.slot + 1; }); say(); }
    c.clearRect(0, 0, W, H);
    c.fillStyle = "#6f6f88"; c.font = "600 12px system-ui"; c.textBaseline = "alphabetic"; c.textAlign = "left";
    c.fillText(S.form === "side" ? "Left" : "\u2190 Front", 12, 20); c.textAlign = "right";
    c.fillText(S.form === "side" ? "Right" : "Back", W - 12, 20);
    if (S.form === "side") { c.textAlign = "center"; c.fillText("People watching from here", W / 2, H - 9); }
    if (S.form === "convoy") {              // the road going by
      c.strokeStyle = "#2c2c40"; c.lineWidth = 3; c.setLineDash([26, 30]); c.lineDashOffset = -now / 7 % 56;
      c.beginPath(); c.moveTo(0, H * .485); c.lineTo(W, H * .485); c.stroke(); c.setLineDash([]);
    }
    var dots = layout();
    cars.slice().sort(function (a) { return drag && drag.v === a ? 1 : -1; }).forEach(function (v) {
      var h = home(v, g);
      if (v.x === null) { v.x = h.x; v.y = h.y; }
      if (v.passing) {                      // out into the other lane, past, and back in
        var gap = h.x - v.x, step = dt * g.cell / 1300;
        if (Math.abs(gap) > g.cell * .12) h.y = H * .27;
        else { v.passing = false; settle = now + auto(); say(); }
        v.x += Math.max(-step, Math.min(step, gap)); v.y += (h.y - v.y) * .1;
      } else if (!drag || drag.v !== v) { v.x += (h.x - v.x) * .1; v.y += (h.y - v.y) * .15; }
      var colors;
      if (asking) {
        var on = v.spot || now % 700 < 350, b = v.spot ? [0, 230, 118] : on ? [255, 255, 255] : [0, 0, 0];
        colors = dots.map(function () { return b; });
      } else colors = rgb(v, cars.length, draw, look, dots);
      drawCar(v, g, dots, colors);
    });
    requestAnimationFrame(frame);
  }

  // ── Words ──
  function say() {
    var el = $("say"), convoy = S.form === "convoy", pass = cars.find(function (v) { return v.passing; }), text, kind = "";
    if (asking) text = asking === 1
      ? "They're all blinking. Tap the vehicles in order, starting at " + first() + ". Each tap stands for that person tapping \u201cI'm next\u201d on their own phone."
      : "Spot " + (asking - 1) + " is taken. Tap the next one" + (convoy ? " behind it." : " to the right.");
    else if (pass) text = "Someone is passing...";
    else if (isRight()) { text = "Everyone knows their spot, so the scene runs through the line in order."; kind = "good"; }
    else {
      kind = "warn";
      text = S.how === "sensor" ? "The sensors noticed. New spots in a moment..."
        : S.how === "gps" && convoy ? "GPS sees who is in front now. New spots in a couple of seconds..."
        : S.how === "gps" ? "GPS can't sort this out. Side by side, everyone is closer together than its error, so it can't tell left from right."
        : "The spots are out of date, so the light jumps around. Tap the one that " + (convoy ? "passed to move it up one" : "should move one spot left") + ", or press Line up to start over.";
    }
    el.textContent = text; el.className = kind;
    $("view").textContent = S.lights === "drl" && !convoy ? "Seen from the front." : "Seen from above.";
    $("why").textContent = S.mode === "5"
      ? cars.length === 1 ? "The light runs all the way around the vehicle."
        : convoy ? "One loop around the whole line: front and sides on the first, sides in the middle, sides and rear on the last."
        : "One loop around the whole group: the outer sides, all the fronts and all the rears."
      : S.mode !== "1" ? "" : S.lights === "full"
      ? "The light sweeps through each vehicle from one end to the other, then on to the next."
      : lined() ? "The lights run the same way as the line, so the light moves LED by LED from one vehicle to the next."
      : "The lights don't run along the line, so each whole vehicle lights up in turn, like one big pixel.";
    $("how-why").textContent = {
      tap: "No extra parts. Someone has to tap after a pass.",
      gps: convoy ? "Knows who is ahead while you're moving, so a pass fixes itself." : "Only helps in a moving line, front to back.",
      sensor: "UWB or infrared on each vehicle. Works parked or moving, in any formation."
    }[S.how];
    $("go").textContent = asking ? "Cancel" : "Line up";
    $("go").disabled = !!auto();
    $("go").style.opacity = auto() ? .4 : 1;
    $("pass").style.display = convoy ? "" : "none";
    $("pass").disabled = !!asking || !!pass || cars.length < 2;
  }

  // ── Controls ──
  document.querySelectorAll("[data-key]").forEach(function (seg) {
    var key = seg.dataset.key;
    function mark() { seg.querySelectorAll("button").forEach(function (b) { b.classList.toggle("on", b.dataset.v === S[key]); b.setAttribute("aria-pressed", String(b.dataset.v === S[key])); }); }
    seg.addEventListener("click", function (e) {
      var v = e.target.dataset.v;
      if (!v) return;
      S[key] = v; mark();
      if (key === "n") make(Number(v));
      if (key === "mode" && v === "5" && $("scene").value === "Knight Rider") $("scene").value = "Pink Loop";
      if (key === "how" && asking) cancel();
      settle = performance.now() + 700;
      cars.forEach(function (o) { o.passing = false; });
      say();
    });
    mark();
  });
  GOOD.concat(LOOKS.SCENES.map(function (s) { return s.name; }).filter(function (n) { return GOOD.indexOf(n) < 0; })).forEach(function (n) {
    var o = document.createElement("option"); o.textContent = n; $("scene").appendChild(o);
  });
  $("scene").addEventListener("change", function () { clock = 0; });

  var before = null;
  function cancel() { cars.forEach(function (v, i) { v.spot = before[i]; }); asking = 0; }
  $("go").addEventListener("click", function () {
    if (asking) cancel();
    else { before = cars.map(function (v) { return v.spot; }); cars.forEach(function (v) { v.spot = 0; }); asking = 1; }
    say();
  });
  $("pass").addEventListener("click", function () {
    var line = bySlot(), i = 1 + Math.floor(Math.random() * (line.length - 1));
    line[i].slot--; line[i - 1].slot++;
    line[i].passing = true;
    say();
  });
  $("shuffle").addEventListener("click", function () {
    if (cars.length < 2) return;
    if (asking) cancel();
    var order = cars.map(function (v) { return v.slot; }), same = order.join();
    do { order.sort(function () { return Math.random() - .5; }); } while (order.join() === same);
    cars.forEach(function (v, i) { v.slot = order[i]; });
    settle = performance.now() + 500 + auto();
    cars.forEach(function (o) { o.passing = false; });
    say();
  });

  function at(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  cv.addEventListener("pointerdown", function (e) {
    var p = at(e), g = shape(), w = S.form === "side" ? g.wid : g.len, h = S.form === "side" ? g.len : g.wid;
    if (S.lights === "drl" && S.form === "side") w = h = Math.min(g.cell * .78, H * .6);
    var v = cars.find(function (v) { return Math.abs(p.x - v.x) < Math.max(26, w / 2 + 8) && Math.abs(p.y - v.y) < Math.max(26, h / 2 + 12); });
    if (!v) return;
    if (asking) {
      if (v.spot) return;
      v.spot = asking++;
      if (asking > cars.length) { asking = 0; clock = 0; }
      say();
      return;
    }
    v.passing = false;
    drag = { v: v, dx: v.x - p.x, dy: v.y - p.y, from: p, moved: false };
    cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing";
  });
  cv.addEventListener("pointermove", function (e) {
    if (!drag) return;
    var p = at(e), v = drag.v, g = shape();
    if (!drag.moved && Math.hypot(p.x - drag.from.x, p.y - drag.from.y) < 7) return;
    drag.moved = true;
    v.x = p.x + drag.dx; v.y = p.y + drag.dy;
    var to = Math.max(0, Math.min(cars.length - 1, Math.floor((v.x - 12) / g.cell)));
    if (to !== v.slot) {                    // the others move over
      var order = bySlot().filter(function (o) { return o !== v; });
      order.splice(to, 0, v);
      order.forEach(function (o, i) { o.slot = i; });
      say();
    }
  });
  function drop() {
    if (!drag) return;
    var v = drag.v, ahead = cars.find(function (o) { return o.spot === v.spot - 1; });
    // A plain tap on the one that passed: it trades spots with the one ahead.
    if (!drag.moved && S.how === "tap" && !isRight() && ahead) { ahead.spot++; v.spot--; }
    drag = null; settle = performance.now() + auto(); cv.style.cursor = ""; say();
  }
  cv.addEventListener("pointerup", drop);
  cv.addEventListener("pointercancel", drop);

  new ResizeObserver(size).observe(cv);
  size(); make(3); say();
  requestAnimationFrame(frame);
  window.LINEUP = { cars: function () { return bySlot().map(function (v) { return v.name + v.spot; }).join(" "); } };
})();
