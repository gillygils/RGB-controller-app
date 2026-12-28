/* A photo of the board or the light to lay the LEDs out on. It is a guide for
 * Layout and Map mode only: it stays in this browser (IndexedDB), and is never
 * part of an exported file or of what goes to the controller. */
var Picture = (function () {
  "use strict";
  // pic is replaced, never changed, so undo steps can share it: {id, img, blob, x, y, scale, turn}
  var api, pic = null, count = 0, stored = "", look = { show: true, strength: 70 }, moving = false, grab = null;
  var ready = false;     // false until the saved picture is back, so that an early edit can't wipe it
  var MOST = 2200;       // pixels on the long side, plenty to see every LED
  function $(id) { return document.getElementById(id); }
  function key() { return pic ? JSON.stringify([pic.id, pic.x, pic.y, pic.scale, pic.turn]) : ""; }

  // ── Kept in the browser ──
  function db(work) {
    return new Promise(function (done, bad) {
      var open = indexedDB.open("rgb-studio", 1);
      open.onupgradeneeded = function () { open.result.createObjectStore("picture"); };
      open.onerror = function () { bad(open.error); };
      open.onsuccess = function () {
        var t = open.result.transaction("picture", "readwrite"), r = work(t.objectStore("picture"));
        t.oncomplete = function () { open.result.close(); done(r && r.result); };
        t.onerror = t.onabort = function () { open.result.close(); bad(t.error); };
      };
    });
  }
  function store() {
    var k = key() + JSON.stringify(look);
    if (k === stored || (!ready && !pic)) return;
    stored = k;
    var p = pic;
    Promise.resolve().then(function () {
      return db(function (s) { return p ? s.put({ blob: p.blob, x: p.x, y: p.y, scale: p.scale, turn: p.turn, look: look }, "now") : s.delete("now"); });
    }).catch(function () { api.tell("The picture could not be saved in this browser, so it will be gone when you close the page."); });
  }

  // ── Opening one ──
  function decode(blob) {
    return new Promise(function (done, bad) {
      var img = new Image(), url = URL.createObjectURL(blob);
      img.onload = function () { URL.revokeObjectURL(url); if (img.naturalWidth) done(img); else bad(new Error("empty")); };
      img.onerror = function () { URL.revokeObjectURL(url); bad(new Error("unreadable")); };
      img.src = url;
    });
  }
  // Phone photos are huge; this also turns them the right way up.
  async function shrink(file) {
    var img = await decode(file), k = Math.min(1, MOST / Math.max(img.naturalWidth, img.naturalHeight));
    var c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    var png = /png|gif|svg|webp/.test(file.type);      // drawings may have see-through parts
    var blob = await new Promise(function (r) { c.toBlob(r, png ? "image/png" : "image/jpeg", 0.88); });
    return { img: c, blob: blob };
  }
  async function add(file) {
    var made;
    try { made = await shrink(file); }
    catch (e) { api.tell("The browser can't open that picture. Use a JPG or PNG. iPhone photos may need to be saved as JPG first."); return; }
    var b = api.box(), w = made.img.width, h = made.img.height;
    // Over the LEDs if there are any, else a comfortable size for the normal dots.
    var scale = b ? Math.max(b.w / w, b.h / h) * 1.15 : 900 / Math.max(w, h);
    pic = { id: ++count, img: made.img, blob: made.blob, x: b ? b.x + b.w / 2 : 0, y: b ? b.y + b.h / 2 : 0, scale: scale, turn: 0 };
    look.show = true;
    moving = !!b;                       // with nothing to line up, go straight to placing dots
    api.changed(true);
    panel();
  }

  // ── Panel ──
  var base = 1;                         // the size slider's middle, set when moving starts
  function panel() {
    $("pic-add").classList.toggle("hidden", !!pic);
    $("pic-on").classList.toggle("hidden", !pic);
    $("pic-map-row").classList.toggle("hidden", !pic);
    $("pic-show").checked = $("pic-map-show").checked = look.show;
    $("pic-strength").value = look.strength;
    if (!pic || !look.show) moving = false;
    $("pic-move").checked = moving;
    $("pic-place").classList.toggle("hidden", !moving);
    if (pic) {
      if (!grab) base = Math.pow(10, Math.round(Math.log10(pic.scale) * 2) / 2);
      $("pic-size").value = Math.log10(pic.scale / base) * 100;
      $("pic-turn").value = pic.turn;
      $("pic-turn-val").textContent = pic.turn + "\u00b0";
    }
    api.canvas.style.cursor = moving ? "move" : "";
  }
  function change(o) { if (pic) pic = Object.assign({}, pic, o); }

  function corners() {
    var a = pic.turn * Math.PI / 180, w = pic.img.width / 2 * pic.scale, h = pic.img.height / 2 * pic.scale;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (c) {
      var x = c[0] * w, y = c[1] * h;
      return { x: pic.x + x * Math.cos(a) - y * Math.sin(a), y: pic.y + x * Math.sin(a) + y * Math.cos(a) };
    });
  }
  function visible() { return !!pic && look.show && (api.mode() === "layout" || api.mode() === "map"); }

  return {
    init: function (a) {
      api = a;
      function pick() { var f = this.files[0]; this.value = ""; if (f) add(f); }
      $("pic-file").addEventListener("change", pick);
      $("pic-file2").addEventListener("change", pick);
      ["pic-show", "pic-map-show"].forEach(function (id) { $(id).addEventListener("change", function () { look.show = this.checked; panel(); api.render(); store(); }); });
      $("pic-strength").addEventListener("input", function () { look.strength = Number(this.value); api.render(); });
      $("pic-strength").addEventListener("change", store);
      $("pic-move").addEventListener("change", function () { moving = this.checked; panel(); api.render(); });
      $("pic-size").addEventListener("input", function () { change({ scale: base * Math.pow(10, this.value / 100) }); api.render(); });
      $("pic-size").addEventListener("change", panel);
      $("pic-turn").addEventListener("input", function () { change({ turn: Number(this.value) }); $("pic-turn-val").textContent = pic.turn + "\u00b0"; api.render(); });
      $("pic-remove").addEventListener("click", function () { pic = null; panel(); api.changed(false); });
      // Dropping a picture on the canvas adds it too.
      api.canvas.parentNode.addEventListener("dragover", function (e) { if (api.mode() === "layout" && Array.from(e.dataTransfer.types).indexOf("Files") >= 0) e.preventDefault(); });
      api.canvas.parentNode.addEventListener("drop", function (e) {
        var f = e.dataTransfer.files[0];
        if (!f || api.mode() !== "layout") return;
        e.preventDefault();
        add(f);
      });
      panel();
    },
    // The one from last time. then() runs only if there is one.
    reopen: async function (then) {
      try {
        var r = await db(function (s) { return s.get("now"); });
        if (!r || pic) return;
        var img = await decode(r.blob);
        if (pic) return;
        var c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext("2d").drawImage(img, 0, 0);
        look = Object.assign(look, r.look);
        pic = { id: ++count, img: c, blob: r.blob, x: r.x, y: r.y, scale: r.scale, turn: r.turn };
        stored = key() + JSON.stringify(look);
        panel(); then();
      } catch (e) {}
      finally { ready = true; }
    },
    get: function () { return pic; },
    set: function (p) { if (p === pic) return; pic = p; panel(); },
    key: key, store: store, visible: visible, corners: corners,
    moving: function () { return moving && visible() && api.mode() === "layout"; },
    done: function () { if (moving) { moving = false; panel(); } },
    // While moving: a corner resizes, anywhere else drags. p is in layout coordinates.
    grab: function (p, zoom) {
      var near = corners().some(function (c) { return Math.hypot(c.x - p.x, c.y - p.y) * zoom < 16; });
      grab = { x: p.x, y: p.y, from: pic, r: near ? Math.max(1, Math.hypot(p.x - pic.x, p.y - pic.y)) : 0 };
    },
    drag: function (p) {
      var f = grab.from;
      if (grab.r) change({ scale: Math.max(0.01, f.scale * Math.hypot(p.x - f.x, p.y - f.y) / grab.r) });
      else change({ x: f.x + p.x - grab.x, y: f.y + p.y - grab.y });
    },
    drop: function () { grab = null; panel(); },
    // c is already in layout coordinates.
    draw: function (c, zoom) {
      c.save();
      c.globalAlpha = look.strength / 100;
      c.imageSmoothingQuality = "high";
      c.translate(pic.x, pic.y); c.rotate(pic.turn * Math.PI / 180); c.scale(pic.scale, pic.scale);
      c.drawImage(pic.img, -pic.img.width / 2, -pic.img.height / 2);
      c.restore();
      if (!this.moving()) return;
      var q = corners(), r = 6 / zoom;
      c.strokeStyle = c.fillStyle = "#fff"; c.lineWidth = 2 / zoom;
      c.beginPath(); q.forEach(function (p, i) { if (i) c.lineTo(p.x, p.y); else c.moveTo(p.x, p.y); }); c.closePath(); c.stroke();
      q.forEach(function (p) { c.beginPath(); c.arc(p.x, p.y, r, 0, 7); c.fill(); });
    }
  };
})();
