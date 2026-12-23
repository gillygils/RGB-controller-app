/* A simulation for trying out line-ups. It uses the real scene patterns, but no
 * controllers. Nothing here is part of the app yet. */
(function () {
  "use strict";
  var LEDS = 26, RATE = [.25, .4, .6, .8, 1, 1.3, 1.7, 2.1, 2.5, 3];
  var GOOD = ["Knight Rider", "Comet", "Rainbow Wave", "Red Hunter", "Drift King", "Ping Pong", "Stacker", "Color Wipe", "Police", "Heartbeat", "Ocean Wave", "Theater Chase"];
  var S = { form: "side", lights: "across", mode: "1", how: "tap", n: "3", kind: "car" };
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

  // ── Colors, worked out like the controllers do ──
  function rgb(v, n, draw, look) {
    var k = v.spot - 1, out = [], i, j, mode = Number(S.mode), t = Math.floor(clock);
    var lined = (S.form === "side") === (S.lights === "across");      // do the lights run the way the line does?
    if (mode === 1 && !lined) {
      // They don't, so the whole vehicle is one step of the pattern.
      var top = [0, 0, 0];
      for (j = 0; j < 8; j++) { var q = draw(k * 8 + j, n * 8, t, 30000); if (q[0] + q[1] + q[2] > top[0] + top[1] + top[2]) top = q; }
      for (i = 0; i < LEDS; i++) out.push(top);
      return out;
    }
    if (mode === 3 && Math.floor(t / look.cycle) % n !== k) { for (i = 0; i < LEDS; i++) out.push([0, 0, 0]); return out; }
    if (mode === 4) t += Math.floor(look.cycle * (n - k) / n);
    for (i = 0; i < LEDS; i++) {
      j = mode === 2 && k * 2 >= n ? LEDS - 1 - i : i;
      out.push(mode === 1 ? draw(k * LEDS + j, n * LEDS, t, 30000) : draw(j, LEDS, t, 30000));
    }
    return out;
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
    else { len = Math.min(cell * .84, H * .8); wid = len * ratio; }
    return { cell: cell, len: len, wid: wid };
  }
  function home(v, g) { return { x: 12 + g.cell * (v.slot + .5), y: H / 2 }; }
  function box(x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }

  function drawCar(v, g, colors) {
    var L = g.len, B = g.wid, i, p;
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
    // LEDs: index 0 is at the left (or front) end of the line-up
    var dot = Math.max(2.4, Math.min(5, (S.lights === "across" ? B : L) / LEDS * .8));
    for (i = 0; i < LEDS; i++) {
      p = (i + .5) / LEDS - .5;
      var col = colors[i], lit = col[0] + col[1] + col[2] > 24;
      c.fillStyle = lit ? "rgb(" + col.map(Math.round).join() + ")" : "#34344c";
      c.shadowColor = c.fillStyle; c.shadowBlur = lit ? 22 : 0;
      var spots = S.lights === "across" ? [[p * B, L / 2 + 5], [p * B, -L / 2 - 5]] : [[-B / 2 - 5, -p * L], [B / 2 + 5, -p * L]];
      spots.forEach(function (s) { c.beginPath(); c.arc(s[0], s[1], dot, 0, 7); c.fill(); });
    }
    c.restore();
    // badge
    var wrong = v.spot && v.spot !== v.slot + 1;
    c.beginPath(); c.arc(v.x, v.y, 15, 0, 7);
    c.fillStyle = !v.spot ? "#55556e" : asking ? "#00e676" : wrong ? "#ffb020" : "#00d4ff"; c.fill();
    c.fillStyle = "#001018"; c.font = "800 16px system-ui"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(v.spot || "?", v.x, v.y + 1);
  }

  function frame(now) {
    var dt = Math.min(100, now - last), look = LOOKS.find($("scene").value), draw = LOOKS.sampler(look), g = shape();
    last = now; clock += dt * RATE[$("speed").value - 1];
    if (S.how === "sensor" && !drag && !isRight() && now > settle) { cars.forEach(function (v) { v.spot = v.slot + 1; }); say(); }
    c.clearRect(0, 0, W, H);
    c.fillStyle = "#6f6f88"; c.font = "600 12px system-ui"; c.textBaseline = "alphabetic"; c.textAlign = "left";
    c.fillText(S.form === "side" ? "Left" : "\u2190 Front", 12, 20); c.textAlign = "right";
    c.fillText(S.form === "side" ? "Right" : "Back", W - 12, 20);
    if (S.form === "side") { c.textAlign = "center"; c.fillText("People watching from here", W / 2, H - 9); }
    cars.slice().sort(function (a) { return drag && drag.v === a ? 1 : -1; }).forEach(function (v) {
      var h = home(v, g);
      if (v.x === null) { v.x = h.x; v.y = h.y; }
      if (!drag || drag.v !== v) { v.x += (h.x - v.x) * .2; v.y += (h.y - v.y) * .2; }
      var colors;
      if (asking) {
        var on = v.spot || now % 700 < 350, b = v.spot ? [0, 230, 118] : on ? [255, 255, 255] : [0, 0, 0];
        colors = Array(LEDS).fill(b);
      } else colors = rgb(v, cars.length, draw, look);
      drawCar(v, g, colors);
    });
    requestAnimationFrame(frame);
  }

  // ── Words ──
  function say() {
    var el = $("say"), lined = (S.form === "side") === (S.lights === "across"), text, kind = "";
    if (asking) text = asking === 1
      ? "They're all blinking. Tap the vehicles in order, starting at " + first() + ". Each tap stands for that person tapping \u201cI'm next\u201d on their own phone."
      : "Spot " + (asking - 1) + " is taken. Tap the next one" + (S.form === "side" ? " to the right." : " behind it.");
    else if (isRight()) { text = "Everyone knows their spot, so the scene runs through the line in order."; kind = "good"; }
    else if (S.how === "sensor") { text = "The sensors noticed. New spots in a moment..."; kind = "warn"; }
    else { text = "The spots no longer match where the vehicles are, so the light jumps around. The controllers can't tell. Press Line up to fix it."; kind = "warn"; }
    el.textContent = text; el.className = kind;
    $("why").textContent = S.mode !== "1" ? "" : lined
      ? "The lights run the same way as the line, so the light moves LED by LED from one vehicle to the next."
      : "The lights run across the line, so each whole vehicle lights up in turn, like one big pixel.";
    $("how-why").textContent = S.how === "tap"
      ? "No extra parts. Press Line up again after anyone moves."
      : "What UWB or infrared sensors on each vehicle would do: spots fix themselves.";
    $("go").textContent = asking ? "Cancel" : "Line up";
    $("go").disabled = S.how === "sensor";
    $("go").style.opacity = S.how === "sensor" ? .4 : 1;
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
      if (key === "how" && asking) cancel();
      settle = performance.now() + 700;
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
  $("shuffle").addEventListener("click", function () {
    if (asking) cancel();
    var order = cars.map(function (v) { return v.slot; }), same = order.join();
    do { order.sort(function () { return Math.random() - .5; }); } while (order.join() === same);
    cars.forEach(function (v, i) { v.slot = order[i]; });
    settle = performance.now() + 1200;
    say();
  });

  function at(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  cv.addEventListener("pointerdown", function (e) {
    var p = at(e), g = shape(), w = S.form === "side" ? g.wid : g.len, h = S.form === "side" ? g.len : g.wid;
    var v = cars.find(function (v) { return Math.abs(p.x - v.x) < Math.max(26, w / 2 + 8) && Math.abs(p.y - v.y) < Math.max(26, h / 2 + 12); });
    if (!v) return;
    if (asking) {
      if (v.spot) return;
      v.spot = asking++;
      if (asking > cars.length) { asking = 0; clock = 0; }
      say();
      return;
    }
    drag = { v: v, dx: v.x - p.x, dy: v.y - p.y };
    cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing";
  });
  cv.addEventListener("pointermove", function (e) {
    if (!drag) return;
    var p = at(e), v = drag.v, g = shape();
    v.x = p.x + drag.dx; v.y = p.y + drag.dy;
    var to = Math.max(0, Math.min(cars.length - 1, Math.floor((v.x - 12) / g.cell)));
    if (to !== v.slot) {                    // the others move over
      var order = bySlot().filter(function (o) { return o !== v; });
      order.splice(to, 0, v);
      order.forEach(function (o, i) { o.slot = i; });
      say();
    }
  });
  function drop() { if (drag) { drag = null; settle = performance.now() + 700; cv.style.cursor = ""; say(); } }
  cv.addEventListener("pointerup", drop);
  cv.addEventListener("pointercancel", drop);

  new ResizeObserver(size).observe(cv);
  size(); make(3); say();
  requestAnimationFrame(frame);
  window.LINEUP = { cars: function () { return bySlot().map(function (v) { return v.name + v.spot; }).join(" "); } };
})();
