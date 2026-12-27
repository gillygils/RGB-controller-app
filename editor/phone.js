/* The Studio on a phone. Everything about the animation lives in editor.js;
 * this file only arranges it: LEDs on top, timeline below, panels that rise from
 * the bottom. The controls are the same elements as on a computer, moved into
 * place, so both layouts always do the same thing.
 *
 * Nothing here uses the phone's own pickers or pop-ups, so it looks and works
 * the same on iOS and Android, in a browser now and inside an app later. */
(function () {
  "use strict";
  var St = window.Studio, S = St.S, hooks = St.hooks, body = document.body;
  function $(id) { return document.getElementById(id); }
  function show(el, on) { el.classList.toggle("hidden", !on); }
  function count() { return Object.keys(S.selected).length; }
  function total() { return Object.keys(S.leds).length; }

  // ── Moving the controls in and out ──
  var slots = Array.prototype.map.call(document.querySelectorAll("[data-slot]"), function (slot) {
    var el = $(slot.dataset.slot), mark = document.createComment(slot.dataset.slot);
    el.parentNode.insertBefore(mark, el);
    return { slot: slot, el: el, mark: mark };
  });
  function arrange() {
    slots.forEach(function (s) {
      var at = S.phone ? s.slot : s.mark;
      at.parentNode.insertBefore(s.el, at.nextSibling);
    });
    document.querySelectorAll(".fx-tile").forEach(function (t) { t.draggable = !S.phone; });
    closeSheet();
    $("p-toast").classList.add("hidden"); $("p-ask").classList.add("hidden");
  }

  // ── The panel from the bottom ──
  var sheet = $("p-sheet"), open = "", back = "";
  var TITLES = { effects: "Effects", scenes: "Scenes", color: "Color", block: "Block", video: "Video", placing: "Video", project: "Project", boards: "Boards", connect: "Controller", choose: "" };
  var BACK = { connect: "project", boards: "project" };

  function openSheet(name, from) {
    if (name !== "color" && St.popOpen()) { open = ""; St.closePop(); }
    open = name;
    back = from || "";
    body.dataset.sheet = name;
    show(sheet, true);
    sheet.style.transform = "";
    sheet.querySelectorAll("[data-sheet]").forEach(function (s) { show(s, s.dataset.sheet === name); });
    $("p-sheet-body").scrollTop = 0;
    show($("p-back"), !!back);
    label();
  }
  function closeSheet() {
    if (open === "placing") { $("vid-cancel").click(); return; }
    var was = open;
    open = back = "";
    delete body.dataset.sheet;
    show(sheet, false);
    if (was === "color") St.closePop();
  }
  function label() {
    var title = TITLES[open], note = "", b = S.blocks[S.activeBlock], n = count();
    if (open === "color") {
      var parts = $("cp-title").textContent.split(" · ");
      title = parts[0]; note = parts[1] || "";
    }
    if (open === "effects" || open === "scenes") note = "On " + (n ? n + " LED" + (n > 1 ? "s" : "") : "all " + total() + " LEDs");
    if (open === "block" && b) title = b.name;
    if (open === "placing") title = Video.title();
    if (open === "choose") title = choosing.title;
    $("p-title").textContent = title;
    $("p-note").textContent = note;
    show($("p-delete"), open === "block");
    show($("p-close"), open !== "placing");
  }

  // What each button at the bottom does.
  function openNamed(name) {
    if (name === open) { closeSheet(); return; }
    if (!total() && ["effects", "scenes", "color", "block", "video"].indexOf(name) >= 0) { toast("Add your LEDs first."); return; }
    if (name === "color") {
      if (!count()) {                         // nothing chosen: all of them
        Object.keys(S.leds).forEach(function (id) { S.selected[id] = true; });
        S.fresh = true;
        St.updateSelCount(); St.render();
      }
      St.openPop(0, 0);
      return;
    }
    if (name === "block") {
      if (S.activeBlock < 0) {
        var i = St.topBlockAt(S.playhead);
        if (i < 0) { toast(S.blocks.length ? "Tap a block on the timeline first." : "No blocks yet. Color some LEDs or add an effect."); return; }
        St.selectBlock(i);
      }
    }
    openSheet(name, BACK[name] && open === BACK[name] ? open : "");
  }
  document.querySelectorAll("[data-open]").forEach(function (b) { b.addEventListener("click", function () { openNamed(b.dataset.open); }); });
  document.querySelectorAll("[data-press]").forEach(function (b) { b.addEventListener("click", function () { closeSheet(); $(b.dataset.press).click(); }); });
  document.querySelectorAll("[data-press-board]").forEach(function (b) { b.addEventListener("click", function () { closeSheet(); document.querySelector('[data-board="' + b.dataset.pressBoard + '"]').click(); }); });
  $("file-input").addEventListener("change", function () { if (S.phone) closeSheet(); });
  $("p-close").addEventListener("click", closeSheet);
  $("p-back").addEventListener("click", function () { openSheet(back); });
  $("p-delete").addEventListener("click", function () { closeSheet(); St.deleteBlock(S.activeBlock); });
  document.addEventListener("keydown", function (e) { if (S.phone && e.key === "Escape" && open) closeSheet(); });

  // Pull the panel down by its top to put it away.
  var pull = null, head = $("p-sheet-head");
  head.addEventListener("pointerdown", function (e) {
    if (e.target.closest("button")) return;
    pull = { y: e.clientY, t: performance.now(), d: 0 };
  });
  head.addEventListener("touchstart", function (e) { if (!e.target.closest("button")) e.preventDefault(); }, { passive: false });
  window.addEventListener("pointermove", function (e) {
    if (!pull) return;
    pull.d = Math.max(0, e.clientY - pull.y);
    sheet.style.transform = "translateY(" + pull.d + "px)";
  });
  ["pointerup", "pointercancel"].forEach(function (t) { window.addEventListener(t, function () {
    if (!pull) return;
    var away = pull.d > 90 || (pull.d > 25 && pull.d / (performance.now() - pull.t) > 0.5);
    pull = null; sheet.style.transform = "";
    if (away) closeSheet();
  }); });

  // ── Lists instead of the phone's own menus ──
  var choosing = { title: "" };
  function choice(text, on, pick) {
    var b = document.createElement("button");
    b.className = "row p-choice" + (on ? " active" : "");
    b.textContent = text;
    b.addEventListener("click", pick);
    $("p-choices").appendChild(b);
    return b;
  }
  function choose(title, fill) {
    var from = open;
    choosing = { title: title, done: function () { if (from) openSheet(from); else closeSheet(); } };
    openSheet("choose", from);
    (choosing.fill = function () { $("p-choices").innerHTML = ""; fill(); })();
  }
  function send(el, type) { el.dispatchEvent(new Event(type, { bubbles: true })); }
  function rowName(row) { return (row.querySelector("label") || row).firstChild.textContent.trim(); }

  // The fades choose a curve and a time together.
  var TIME = { "block-in-type": "block-in-dur", "block-out-type": "block-out-dur" };
  document.querySelectorAll("#block-props select, #video-panel select, #ctl-out").forEach(function (sel) {
    var row = sel.closest(".row"), time = TIME[sel.id] && $(TIME[sel.id]);
    row.classList.add("p-pick");
    if (time) { var sum = document.createElement("span"); sum.className = "p-sum phone-only"; sel.parentNode.appendChild(sum); }
    row.addEventListener("click", function (e) {
      if (!S.phone) return;
      e.preventDefault();
      choose(rowName(row), function () {
        Array.prototype.forEach.call(sel.options, function (o) {
          choice(o.textContent, o.value === sel.value, function () {
            sel.value = o.value; send(sel, "change");
            if (time && o.value !== "hold") choosing.fill(); else choosing.done();
          });
        });
        if (time && sel.value !== "hold") {
          var r = document.createElement("div");
          r.className = "row"; r.textContent = "Time";
          r.appendChild(stepper(time));
          $("p-choices").appendChild(r);
        }
      });
    });
  });

  // The eye's color.
  var eye = $("vid-eye-color");
  eye.closest(".row").addEventListener("click", function (e) {
    if (!S.phone) return;
    e.preventDefault();
    choose("Color", function () {
      var grid = document.createElement("div");
      grid.className = "p-colors";
      ["#39ff14"].concat(St.presets).forEach(function (hex) {
        var b = document.createElement("button");
        b.style.background = hex; b.setAttribute("aria-label", hex);
        if (hex === eye.value) b.className = "active";
        b.addEventListener("click", function () { eye.value = hex; send(eye, "input"); choosing.done(); });
        grid.appendChild(b);
      });
      $("p-choices").appendChild(grid);
    });
  });

  // ── − 1.5s + instead of typing milliseconds. Holding a button speeds up. ──
  var steppers = [];
  function seconds(v) { return String(Math.round(v * 100) / 100) + "s"; }
  function stepper(input) {
    var unit = /^vid-/.test(input.id) ? 1000 : 1;       // the video fields are in seconds already
    var box = document.createElement("span"), out = document.createElement("b");
    box.className = "p-step phone-only";
    function add(sign, text, name) {
      var b = document.createElement("button"), timer = null, n = 0;
      b.textContent = text; b.setAttribute("aria-label", name);
      function go() {
        var v = (parseFloat(input.value) || 0) * unit, by = v < 1000 || (sign < 0 && v <= 1000) ? 50 : 100;
        if (n > 25) by = 1000; else if (n > 10) by = 500;
        n++;
        v = Math.max((parseFloat(input.min) || 0) * unit, (sign > 0 ? Math.floor(v / by + 1e-6) + 1 : Math.ceil(v / by - 1e-6) - 1) * by);
        input.value = v / unit;
        send(input, "change");
        paint();
      }
      function stop() { clearTimeout(timer); timer = null; n = 0; }
      b.addEventListener("pointerdown", function (e) {
        if (e.button !== 0) return;
        go();
        (function again(wait) { timer = setTimeout(function () { go(); again(90); }, wait); })(420);
      });
      ["pointerup", "pointercancel", "pointerleave"].forEach(function (t) { b.addEventListener(t, stop); });
      b.addEventListener("click", function (e) { e.preventDefault(); if (e.detail === 0) { go(); stop(); } });    // from a keyboard
      b.addEventListener("contextmenu", function (e) { e.preventDefault(); });
      box.appendChild(b);
    }
    function paint() { out.textContent = seconds((parseFloat(input.value) || 0) * unit / 1000); }
    add(-1, "\u2212", "Less"); box.appendChild(out); add(1, "+", "More");
    paint();
    steppers = steppers.filter(function (s) { return s.box.isConnected; });
    steppers.push({ box: box, paint: paint });
    return box;
  }
  ["block-start", "block-length", "fx-cycle", "anim-duration", "vid-start", "vid-length"].forEach(function (id) {
    var input = $(id);
    input.classList.add("p-typed");
    input.parentNode.appendChild(stepper(input));
    input.closest(".row").addEventListener("click", function (e) { if (S.phone) e.preventDefault(); });
  });
  ["block-in-dur", "block-out-dur"].forEach(function (id) { $(id).classList.add("p-typed"); });

  // ── Messages and questions ──
  var toastTimer = null;
  function toast(text, ms) {
    var t = $("p-toast");
    t.textContent = text; show(t, true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { show(t, false); }, ms || Math.max(3000, text.length * 60));
  }
  $("p-toast").addEventListener("click", function () { show($("p-toast"), false); });
  var answer = null;
  function askBox(text, yes, then) {
    $("p-ask-text").textContent = text; $("p-ask-yes").textContent = yes;
    answer = then; show($("p-ask"), true);
  }
  $("p-ask-yes").addEventListener("click", function () { show($("p-ask"), false); answer(); });
  $("p-ask-no").addEventListener("click", function () { show($("p-ask"), false); });

  // ── Keeping it up to date ──
  function refresh() {
    if (!S.phone) return;
    steppers.forEach(function (s) { s.paint(); });
    Object.keys(TIME).forEach(function (id) { $(id).parentNode.querySelector(".p-sum").textContent = $(id).value === "hold" ? "" : seconds($(TIME[id]).value / 1000); });
    $("p-name").textContent = S.mode === "map" ? "Scan" : $("anim-name").value;
    $("p-saved").textContent = $("save-state").textContent;
    show($("p-empty"), !total());
    if (open === "block" && S.activeBlock < 0) closeSheet(); else if (open) label();
  }
  function conn() {
    if (!S.phone) return;
    var c = S.conn;
    $("p-link").classList.toggle("connected", !!c);
    $("p-link-name").textContent = c ? c.info.name : "Not connected";
    $("p-conn").textContent = c ? c.info.name : "Not connected";
    show($("p-live"), !!c);
    show($("ctl-out-row"), !!c && !!c.info.outputs);
    if (c && open === "connect" && !conn.was) closeSheet();
    conn.was = !!c;
    scan();
  }
  function scan() {
    if (!S.phone) return;
    var c = S.conn, on = S.scanning, o = c && c.outputs[S.output];
    show($("p-scan-on"), on); show($("p-scan-idle"), !on);
    $("p-scan-title").textContent = on ? "LED " + S.scanAddr + " is lit now" : "Scan your LEDs";
    $("p-scan-text").textContent = on ? "Find it on your board and tap its dot here. The next one lights by itself."
      : !c ? "Connect to your controller first." : "The controller lights one LED at a time, and you tap its dot here. That way the Studio knows which is which.";
    $("btn-start-scan").textContent = c ? "Start scan" : "Connect";
    $("p-count").textContent = on ? (S.scanAddr - St.firstLed(S.output) + 1) + " of " + o.leds : "";
  }

  hooks.layout = function () { arrange(); refresh(); conn(); };
  hooks.pop = function (on) {
    if (!S.phone) return;
    if (on) { if (open !== "color") openSheet("color"); else label(); }
    else if (open === "color") closeSheet();
  };
  hooks.refresh = refresh;
  hooks.mode = function () { if (S.phone && open !== "color") closeSheet(); refresh(); scan(); };
  hooks.conn = conn;
  hooks.scan = scan;
  hooks.say = function (text, ms) { if (S.phone) toast(text, ms); };
  hooks.ask = askBox;
  hooks.connect = function () { openSheet("connect"); };
  hooks.playing = function (on) { body.classList.toggle("playing", on); };
  hooks.view = function () { show($("p-fit"), S.phone && S.zoomed); };
  // With the effects or scenes open, touching LEDs only chooses where they go.
  hooks.picked = function () {
    if (open !== "effects" && open !== "scenes") return false;
    label();
    return true;
  };

  // ── A block held off the timeline ──
  var ghost = $("p-ghost"), trash = $("p-trash");
  hooks.lift = function (b, colors, x, y) {
    var cv = ghost.querySelector("canvas"), c = cv.getContext("2d");
    ghost.querySelector("span").textContent = b.name;
    cv.width = Math.max(1, colors.length);
    colors.forEach(function (hex, i) { c.fillStyle = hex; c.fillRect(i, 0, 1, 1); });
    show($("p-toast"), false); show(ghost, true); show(trash, true);
    hooks.carry(x, y);
  };
  // Follows the finger. True when it is over the trash.
  hooks.carry = function (x, y) {
    var over = y > trash.getBoundingClientRect().top;
    ghost.style.transform = "translate(" + x + "px," + y + "px)" + (over ? " scale(.8)" : "");
    trash.classList.toggle("over", over);
    trash.querySelector("span").textContent = over ? "Let go to delete" : "Drag here to delete";
    return over;
  };
  hooks.drop = function () { show(ghost, false); show(trash, false); };
  hooks.tapBlock = function () { openSheet("block"); };
  // A new effect goes straight onto the timeline, moving.
  hooks.added = function () {
    if (!S.phone) return;
    S.fresh = true;                 // the next LEDs touched are a new choice
    closeSheet();
    if (!S.playing) $("btn-play").click();
  };
  hooks.video = function () {
    if (!S.phone) return;
    var on = Video.active();
    if (on && open !== "placing" && open !== "choose") openSheet("placing");
    else if (!on && (open === "placing" || open === "choose")) { open = ""; closeSheet(); }
    steppers.forEach(function (s) { s.paint(); });
  };

  $("p-play").addEventListener("click", function () { $("btn-play").click(); });
  $("p-fit").addEventListener("click", St.fit);
  $("p-to-scan").addEventListener("click", function () { closeSheet(); St.setMode("map"); });
  $("p-home").addEventListener("click", function (e) {      // from the scan back to the animation, else back to the app
    if (S.mode === "map") { e.preventDefault(); St.scanTo(-1); St.setMode("animate"); }
    else if (St.host) { e.preventDefault(); St.host.close(); }
  });
  $("btn-start-scan").addEventListener("click", function (e) {
    if (S.phone && !S.conn) { e.stopImmediatePropagation(); openSheet("connect"); }
  }, true);
  document.addEventListener("change", refresh);
  document.addEventListener("click", function () { setTimeout(refresh, 0); });

  hooks.layout();
  hooks.view();
  if (S.phone) St.setMode(S.mode);
})();
