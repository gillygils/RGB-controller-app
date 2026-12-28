(function () {
  "use strict";

  // ── State ──
  var state = load();

  function defaults() {
    return {
      scene: "",           // name of the scene that is playing
      colors: {},          // scene name -> the person's own colors
      speeds: {},          // scene name -> speed, when it is not the normal 5
      favorites: [],
      car: "front",        // which picture in garage.js; front is the Golf
      paint: "",           // its color, "#rrggbb"; empty is graphite, as in the pictures
      rims: "",            // the style, from RIMS below; empty is the car's own
      rimColor: "",        // "#rrggbb"; empty is as the rims come
      lightsAt: "",        // on a bike that can show its headlights: "under" for underglow instead, "both" for the two together
      power: true,
      brightness: 80,
      speed: 5,
      startupAnim: "sequential",
      drlStyle: "off",
      drlColor: "#ffffff",
      blinkerStyle: "sequential",
      oneTouchBlinker: true,
      blinkerCycles: 3,
      blinkerColor: "#ff8800",
      brakeFlash: true,
      brakeColor: "#ff0000",
      friendSync: false,
      syncCode: 0
    };
  }

  function load() {
    try {
      var d = JSON.parse(localStorage.getItem("rgb-ctrl"));
      return d ? Object.assign(defaults(), d) : defaults();
    } catch (e) { return defaults(); }
  }

  function save() {
    try { localStorage.setItem("rgb-ctrl", JSON.stringify(state)); } catch (e) {}
  }

  // ── Controller connection (see controller.js) ──
  var conn = null;
  var group = null;          // the controller's sync settings and the friends it hears

  function toast(text) {
    var el = document.getElementById("toast");
    el.textContent = text;
    el.classList.remove("hidden");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.classList.add("hidden"); }, 5000);
  }

  async function connect(kind) {
    if (conn) return;
    try { await link(kind); }
    catch (e) { if (!RGB.cancelled(e)) toast(e.message); }
  }
  async function link(kind) {
    document.getElementById("conn-info").textContent = "Connecting...";
    try {
      var c = await RGB["connect" + kind]();
      conn = c;
      c.on("state", applyState);
      c.on("outputs", outputsNews);
      c.on("problem", function (e) { toast(e.message); });
      c.on("close", function () {
        if (conn !== c) return;
        conn = null; group = null; onController = []; playingAnim = ""; target = -1;
        updateConnectionUI(); renderAnims();
      });
      applyState(c.state);
      await refreshAnims();
    } finally { updateConnectionUI(); }
  }

  // ── The Animation Studio, on top of the app ──
  // Leaving this page would drop the Bluetooth connection, so the Studio opens
  // inside it and uses the app's. It finds window.StudioHost and asks here.
  var studio = document.getElementById("studio"), lent = null;
  function lend() {
    if (!conn) return null;
    var c = conn, open = lent, copy = Object.create(c);      // the same connection, but it stops telling a closed Studio
    copy.on = function (ev, fn) { c.on(ev, function (a) { if (lent === open) fn(a); }); return copy; };
    return copy;
  }
  function openStudio() {
    if (lent) return;
    lent = {};
    var f = document.createElement("iframe");
    f.title = "Animation Studio"; f.src = "editor/";
    studio.appendChild(f);
    studio.classList.remove("hidden");
    document.documentElement.classList.add("in-studio");
    history.pushState({ studio: true }, "");        // so the phone's own back closes it too
  }
  function closeStudio() {
    if (!lent) return;
    lent = null;
    studio.innerHTML = "";
    studio.classList.add("hidden");
    document.documentElement.classList.remove("in-studio");
    if (conn) {
      if (conn.state.live) conn.request("live.stop").catch(function () {});     // back to what was playing
      refreshAnims();
    }
    measure();
  }
  window.StudioHost = {
    conn: lend,
    connect: async function (kind) { if (!conn) await link(kind); return lend(); },
    close: function () { if (history.state && history.state.studio) history.back(); else closeStudio(); },
    edges: function () { var s = getComputedStyle(studio); return { top: s.paddingTop, bottom: s.paddingBottom }; }
  };
  window.addEventListener("popstate", closeStudio);
  document.getElementById("studio-btn").addEventListener("click", openStudio);

  // The controller is the source of truth: another phone, the Studio or a
  // friend's car may have changed something.
  function applyState(s) {
    if (!conn) return;
    if (conn.busy()) {        // a slider is moving: catch up once it settles
      clearTimeout(applyState.timer);
      applyState.timer = setTimeout(function () { if (conn) applyState(conn.state); }, 100);
      return;
    }
    var d = s.driving;
    var playing = s.anim;
    if (s.power === undefined) {          // firmware before 1.3
      if (!applyState.told) toast("Update the controller's firmware to use the new scenes and the off switch.");
      applyState.told = true;
    }
    state.power = s.power !== false;
    state.scene = s.look ? s.look.name : "";
    if (s.look) {
      var known = LOOKS.find(s.look.name);
      if (known && s.look.colors.join() !== known.colors.join()) state.colors[s.look.name] = s.look.colors;
      else delete state.colors[s.look.name];
      if (s.speed !== 5) state.speeds[s.look.name] = s.speed; else delete state.speeds[s.look.name];
    }
    state.brightness = s.brightness; state.speed = s.speed;
    state.startupAnim = d.startup; state.drlStyle = d.drl.style; state.drlColor = d.drl.color;
    state.blinkerStyle = d.blinker.style; state.oneTouchBlinker = d.blinker.oneTouch;
    state.blinkerCycles = d.blinker.cycles; state.blinkerColor = d.blinker.color;
    state.brakeFlash = d.brake.flash; state.brakeColor = d.brake.color;
    state.friendSync = s.sync.on; state.syncCode = s.sync.code;
    group = s.sync;
    tellCar();
    save();
    renderControls();
    if (playing !== playingAnim) {
      playingAnim = playing;
      // Something new may have been saved from the Studio.
      if (playing && !onController.some(function (a) { return a.name === playing; })) refreshAnims();
    }
    renderAnims();
  }

  // ── Tab navigation ──
  var tabs = document.querySelectorAll(".nav-btn");
  var panels = document.querySelectorAll(".tab-content");

  var tab = "scenes", scrolls = {};      // each tab comes back where it was left

  function showTab(target) {
    if (target === tab) { window.scrollTo(0, 0); return; }
    scrolls[tab] = window.scrollY;
    tab = target;
    var sub = target === "credits" || target === "output" || target === "car", nav = sub ? "settings" : target;
    tabs.forEach(function (b) {
      b.classList.toggle("active", b.dataset.tab === nav);
      if (b.dataset.tab === nav) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    panels.forEach(function (p) { p.classList.toggle("active", p.id === "tab-" + target); });
    if (target === "scenes") measure();
    window.scrollTo(0, sub ? 0 : scrolls[target] || 0);
    if (target !== "output") endTest();
    scrolled();
    drawCar();
  }
  tabs.forEach(function (btn) { btn.addEventListener("click", function () { showTab(btn.dataset.tab); }); });
  ["conn-badge", "welcome-btn", "credits-back", "output-back", "car-back"].forEach(function (id) {
    document.getElementById(id).addEventListener("click", function () { if (tab !== "settings") showTab("settings"); });
  });
  document.getElementById("credits-btn").addEventListener("click", function () { showTab("credits"); });
  document.getElementById("car-btn").addEventListener("click", function () { showTab("car"); });
  function scrolled() {
    document.body.classList.toggle("scrolled", window.scrollY > 24 && tab !== "scenes");
    if (tab === "scenes") fold();
  }
  window.addEventListener("scroll", scrolled, { passive: true });

  // ── Power ──
  function setPower(on) {
    state.power = on; save(); renderPower();
    send("set", { power: on });
  }
  function renderPower() {
    var on = state.power;
    document.getElementById("power-btn").classList.toggle("off", !on);
    document.getElementById("power-btn").setAttribute("aria-pressed", String(on));
    document.getElementById("off-note").classList.toggle("hidden", on);
  }
  document.getElementById("power-btn").addEventListener("click", function () { setPower(!state.power); });
  document.getElementById("off-note").addEventListener("click", function () { setPower(true); });

  // ── Scenes ──
  var sceneGrid = document.getElementById("scene-grid");
  var chipsEl = document.getElementById("scene-chips");
  var searchEl = document.getElementById("scene-search");
  var sceneCat = "Popular";
  var DOTS = 48;

  // Which lights the Scenes tab is about: -1 for all of them, else one output.
  var target = -1;
  function used() { return !conn ? [] : conn.outputs.map(function (o, n) { return n; }).filter(function (n) { return conn.outputs[n].leds > 0; }); }
  function outName(n) { return conn.outputs[n].name || "Output " + (n + 1); }
  function sceneNow() { return target < 0 ? state.scene : (conn.outputs[target].look || {}).name || ""; }
  function speedNow() { return target < 0 ? state.speed : conn.outputs[target].speed || 5; }
  // Plays a scene on the chosen output only.
  function sendOwn(s, speed) {
    var o = conn.outputs[target], colors = colorsOf(s);
    o.look = { name: s.name, colors: colors }; o.speed = speed;
    send("look", Object.assign(LOOKS.pack(s, colors), { out: target, speed: speed }));
  }
  function outputsNews(items) {
    items.forEach(function (o) {
      var s = o.look && LOOKS.find(o.look.name);
      if (s && o.look.colors.join() !== s.colors.join() && o.look.name !== state.scene) state.colors[s.name] = o.look.colors;
    });
    clearTimeout(outputsNews.timer);
    if (conn.busy()) { outputsNews.timer = setTimeout(function () { if (conn) outputsNews(conn.outputs); }, 150); return; }
    renderControls(); renderOutput();
  }

  function colorsOf(s) { return state.colors[s.name] || s.colors; }

  function playScene(s) {
    // Without a controller the scene plays on the car in the app only.
    if (conn && (conn.info.looks === undefined || s.fx > conn.info.looks)) { toast("Update the controller's firmware to play this scene."); return; }
    state.power = true;
    if (target >= 0) {
      sendOwn(s, state.speeds[s.name] || 5);
      save(); renderScenes(); renderPower(); showLevels();
      return;
    }
    state.scene = s.name;
    save();
    playingAnim = "";
    if (conn) conn.outputs.forEach(function (o) { delete o.look; });      // everything together again
    renderScenes(); renderAnims(); renderPower();
    send("look", LOOKS.pack(s, colorsOf(s)));
    var speed = state.speeds[s.name] || 5;
    if (speed !== state.speed) { state.speed = speed; save(); showLevels(); send("set", { speed: speed }); }
  }
  function stopAll() {
    if (target >= 0) {                       // back to playing along with the rest
      delete conn.outputs[target].look;
      renderScenes(); showLevels();
      send("stop", { out: target });
      return;
    }
    state.scene = ""; playingAnim = "";
    save(); renderScenes(); renderAnims();
    send("stop", {});
  }
  document.getElementById("stop-btn").addEventListener("click", stopAll);

  // One card per scene, made once; filtering only shows and hides them.
  var cards = LOOKS.SCENES.map(function (s) {
    var el = document.createElement("div"), cv = document.createElement("canvas");
    var name = document.createElement("span"), star = document.createElement("button");
    el.className = "scene-card"; el.dataset.scene = s.name;
    cv.width = DOTS; cv.height = 1;
    name.className = "scene-name"; name.textContent = s.name;
    star.className = "scene-star"; star.setAttribute("aria-label", "Favorite " + s.name);
    el.appendChild(cv); el.appendChild(name); el.appendChild(star);
    el.addEventListener("click", function () { if (sceneNow() === s.name) stopAll(); else playScene(s); });
    star.addEventListener("click", function (e) {
      e.stopPropagation();
      var i = state.favorites.indexOf(s.name);
      if (i < 0) state.favorites.push(s.name); else state.favorites.splice(i, 1);
      save(); renderScenes();
    });
    sceneGrid.appendChild(el);
    var card = { s: s, el: el, star: star, ctx: cv.getContext("2d"), seen: false, draw: null };
    el.card = card;
    return card;
  });
  function resample(card) { card.draw = LOOKS.sampler({ fx: card.s.fx, colors: colorsOf(card.s), size: card.s.size, cycle: card.s.cycle, flags: card.s.flags }); }
  cards.forEach(resample);

  // Animate only the previews that are on screen.
  var watcher = new IntersectionObserver(function (list) {
    list.forEach(function (e) { e.target.card.seen = e.isIntersecting; });
  });
  cards.forEach(function (c) { watcher.observe(c.el); });
  setInterval(function () {
    if (document.hidden || lent) return;
    var now = Math.floor(performance.now()), level = musicLevel(now);
    cards.forEach(function (c) {
      if (c.seen) strip(c.ctx, DOTS, function (i) { return c.draw(i, DOTS, now, level); });
    });
  }, 50);

  function musicLevel(now) { return 20000 + Math.floor(Math.abs(Math.sin(now / 170) * Math.sin(now / 410)) * 45000); }
  // A row of LEDs as one line of pixels, which the page stretches into a smooth
  // bar. LEDs that are off stay a dark gray, so the bar never disappears.
  function strip(ctx, n, at) {
    var d = ctx.createImageData(n, 1);
    for (var i = 0; i < n; i++) {
      var p = at(i), dim = 30 * Math.max(0, 1 - Math.max(p[0], p[1], p[2]) / 90);
      d.data[i * 4] = Math.max(dim, p[0]); d.data[i * 4 + 1] = Math.max(dim, p[1]); d.data[i * 4 + 2] = Math.max(dim, p[2]); d.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(d, 0, 0);
  }

  ["Favorites", "Mine", "All"].concat(LOOKS.CATS).forEach(function (cat) {
    var b = document.createElement("button");
    b.className = "chip"; b.textContent = cat; b.dataset.cat = cat;
    b.addEventListener("click", function () { sceneCat = cat; searchEl.value = ""; renderScenes();
      // Start the new list at its top, with the car as small as it was.
      if (window.scrollY > size.all) window.scrollTo(0, size.all);
    });
    chipsEl.appendChild(b);
  });
  searchEl.addEventListener("input", renderScenes);

  function renderScenes() {
    var q = searchEl.value.trim().toLowerCase(), shown = 0, mine = !q && sceneCat === "Mine";
    cards.forEach(function (c) {
      var fav = state.favorites.indexOf(c.s.name) >= 0;
      var show = q ? (c.s.name + " " + c.s.cat).toLowerCase().indexOf(q) >= 0
        : sceneCat === "All" || (sceneCat === "Favorites" ? fav : c.s.cat === sceneCat);
      c.el.classList.toggle("hidden", !show);
      c.el.classList.toggle("active", sceneNow() === c.s.name);
      c.star.classList.toggle("on", fav);
      if (show) shown++;
    });
    chipsEl.querySelectorAll(".chip").forEach(function (b) { b.classList.toggle("active", !q && b.dataset.cat === sceneCat); });
    var empty = document.getElementById("scene-empty");
    empty.classList.toggle("hidden", shown > 0 || mine);
    document.getElementById("mine").classList.toggle("hidden", !mine);
    empty.textContent = q ? "No scene matches that." : "Tap the star on a scene to keep it here.";
    document.querySelectorAll("[data-test]").forEach(function (b) { b.classList.toggle("on", testing === b.dataset.test); });
    renderNow();
  }

  // What is playing, and its colors.
  var nowFor = null;
  function renderNow() {
    if (target >= 0 && (!conn || !conn.outputs[target] || !conn.outputs[target].leds)) target = -1;
    var s = LOOKS.find(sceneNow()), box = document.getElementById("now-colors"), own = target >= 0;
    renderTargets();
    document.getElementById("now-name").textContent = conn && conn.state.live ? "Live preview from the Studio" : own ? sceneNow() || "Same as the rest" : state.scene || playingAnim || "Nothing playing";
    document.getElementById("stop-btn").classList.toggle("hidden", own ? !s : !state.scene && !playingAnim);
    // An animation from the Studio has its own timing.
    document.getElementById("speed-row").classList.toggle("hidden", !sceneNow());
    document.getElementById("welcome").classList.toggle("hidden", !!conn);
    renderTitle();
    if (nowFor !== s) {
      nowFor = s;
      box.innerHTML = "";
      if (s) {
        s.colors.forEach(function (_, i) {
          var input = document.createElement("input");
          input.type = "color";
          input.setAttribute("aria-label", "Color " + (i + 1) + " of " + s.colors.length);
          input.addEventListener("input", function () {
            var list = colorsOf(s).slice();
            list[i] = input.value;
            state.colors[s.name] = list;
            save();
            recolored(s);
          });
          box.appendChild(input);
        });
        var reset = document.createElement("button");
        reset.className = "btn btn-sm"; reset.textContent = "Reset"; reset.setAttribute("aria-label", "Original colors");
        reset.addEventListener("click", function () { delete state.colors[s.name]; save(); recolored(s); renderNow(); });
        box.appendChild(reset);
      }
    }
    if (!s) return;
    box.querySelectorAll("input").forEach(function (el, i) { if (document.activeElement !== el) el.value = colorsOf(s)[i]; });
    box.querySelector("button").classList.toggle("hidden", !state.colors[s.name]);
  }
  function recolored(s) {
    resample(cards.find(function (c) { return c.s === s; }));
    document.getElementById("now-colors").querySelector("button").classList.toggle("hidden", !state.colors[s.name]);
    if (target >= 0) sendOwn(s, speedNow()); else send("look", LOOKS.pack(s, colorsOf(s)));
  }

  // All, or one output at a time. Only there with more than one output in use.
  function renderTargets() {
    var box = document.getElementById("targets"), list = used(), key = list.map(function (n) { return n + outName(n); }).join();
    box.classList.toggle("hidden", list.length < 2);
    if (list.length < 2) { target = -1; return; }
    if (box.dataset.key !== key) {
      box.dataset.key = key; box.innerHTML = "";
      [-1].concat(list).forEach(function (n) {
        var b = document.createElement("button");
        b.className = "chip"; b.dataset.target = n; b.textContent = n < 0 ? "All lights" : outName(n);
        b.addEventListener("click", function () { target = n; renderScenes(); showLevels(); });
        box.appendChild(b);
      });
    }
    box.querySelectorAll(".chip").forEach(function (b) {
      var n = Number(b.dataset.target);
      b.classList.toggle("active", n === target);
      b.classList.toggle("own", n >= 0 && !!conn.outputs[n].look);      // a dot: it plays something else
      b.setAttribute("aria-pressed", String(n === target));
    });
  }

  // Brightness
  var brightnessEl = document.getElementById("brightness");
  var brightnessVal = document.getElementById("brightness-val");
  brightnessEl.addEventListener("input", function () {
    state.brightness = parseInt(brightnessEl.value, 10);
    showLevels();
    save();
    send("set", { brightness: state.brightness });
  });

  // Speed
  var speedEl = document.getElementById("speed");
  var speedVal = document.getElementById("speed-val");
  speedEl.addEventListener("input", function () {
    var v = parseInt(speedEl.value, 10);
    if (target >= 0) {
      var s = LOOKS.find(sceneNow());
      if (!s) return;
      state.speeds[s.name] = v; save();
      sendOwn(s, v); showLevels();
      return;
    }
    state.speed = v;
    showLevels();
    if (state.scene) state.speeds[state.scene] = state.speed;
    save();
    send("set", { speed: state.speed });
  });

  // ── Driving Lights ──
  var startupEl = document.getElementById("startup-anim");
  var drlStyleEl = document.getElementById("drl-style");
  var drlColorEl = document.getElementById("drl-color");
  var drlColorLabel = document.getElementById("drl-color-label");
  var blinkerTabs = document.querySelectorAll("[data-blinker]");
  var oneTouchEl = document.getElementById("one-touch-blinker");
  var cyclesWrap = document.getElementById("blinker-cycles-wrap");
  var blinkerColorEl = document.getElementById("blinker-color");
  var blinkerColorLabel = document.getElementById("blinker-color-label");
  var brakeFlashEl = document.getElementById("brake-flash");
  var brakeColorEl = document.getElementById("brake-color");
  var brakeColorLabel = document.getElementById("brake-color-label");

  function showLevels() {
    brightnessEl.value = state.brightness; brightnessVal.textContent = state.brightness + "%";
    var speed = speedNow();
    speedEl.value = speed; speedVal.textContent = speed;
    brightnessEl.style.setProperty("--at", state.brightness + "%");
    speedEl.style.setProperty("--at", (speed - 1) / 9 * 100 + "%");
  }

  // Show the current state on every control.
  function renderControls() {
    function put(el, v) { if (document.activeElement !== el || el.tagName === "SELECT") el.value = v; }
    showLevels();
    put(startupEl, state.startupAnim);
    put(drlStyleEl, state.drlStyle);
    put(drlColorEl, state.drlColor); drlColorLabel.textContent = state.drlColor.toUpperCase();
    showBlinker();
    oneTouchEl.checked = state.oneTouchBlinker;
    cyclesWrap.classList.toggle("hidden", !state.oneTouchBlinker);
    cyclesBtns.forEach(function (b) { b.classList.toggle("active", parseInt(b.dataset.val, 10) === state.blinkerCycles); });
    put(blinkerColorEl, state.blinkerColor); blinkerColorLabel.textContent = state.blinkerColor.toUpperCase();
    brakeFlashEl.checked = state.brakeFlash;
    put(brakeColorEl, state.brakeColor); brakeColorLabel.textContent = state.brakeColor.toUpperCase();
    friendSyncEl.checked = state.friendSync;
    friendPanel.classList.toggle("hidden", !state.friendSync);
    if (conn) {
      var on = used().map(function (n) { return conn.outputs[n].type; });
      put(maxMaEl, conn.state.maxMa);
      put(maxMa12El, conn.state.maxMa12 || 500);
      var split = conn.state.maxMa12 !== undefined, has12 = split && on.indexOf("rgb12") >= 0;
      document.getElementById("max-ma12-row").classList.toggle("hidden", !has12);
      document.getElementById("max-ma-row").classList.toggle("hidden", has12 && on.every(function (t) { return t === "rgb12"; }));
      renderOutputs();
    }
    renderCode();
    renderGroup();
    cards.forEach(resample);
    renderScenes();
    renderPower();
  }

  function bindSelect(el, key) {
    el.addEventListener("change", function () {
      state[key] = el.value;
      save();
      send("driving", buildDrivingPayload());
    });
  }
  bindSelect(startupEl, "startupAnim");
  bindSelect(drlStyleEl, "drlStyle");
  function showBlinker() {
    blinkerTabs.forEach(function (b) {
      b.classList.toggle("active", b.dataset.blinker === state.blinkerStyle);
      b.setAttribute("aria-pressed", String(b.dataset.blinker === state.blinkerStyle));
    });
  }
  blinkerTabs.forEach(function (b) {
    b.addEventListener("click", function () { state.blinkerStyle = b.dataset.blinker; showBlinker(); demoAt = performance.now(); save(); send("driving", buildDrivingPayload()); });
  });

  function bindColor(el, labelEl, key) {
    el.addEventListener("input", function () {
      state[key] = el.value;
      labelEl.textContent = el.value.toUpperCase();
      save();
      send("driving", buildDrivingPayload());
    });
  }
  bindColor(drlColorEl, drlColorLabel, "drlColor");
  bindColor(blinkerColorEl, blinkerColorLabel, "blinkerColor");
  bindColor(brakeColorEl, brakeColorLabel, "brakeColor");

  oneTouchEl.addEventListener("change", function () {
    state.oneTouchBlinker = oneTouchEl.checked;
    cyclesWrap.classList.toggle("hidden", !state.oneTouchBlinker);
    save();
    send("driving", buildDrivingPayload());
  });

  brakeFlashEl.addEventListener("change", function () {
    state.brakeFlash = brakeFlashEl.checked;
    save();
    send("driving", buildDrivingPayload());
  });

  // Blinker cycle segment buttons
  var cyclesBtns = document.querySelectorAll("#blinker-cycles .seg-btn");
  cyclesBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      state.blinkerCycles = parseInt(btn.dataset.val, 10);
      cyclesBtns.forEach(function (b) { b.classList.toggle("active", b === btn); });
      save();
      send("driving", buildDrivingPayload());
    });
  });

  function buildDrivingPayload() {
    return {
      startup: state.startupAnim,
      drl: { style: state.drlStyle, color: state.drlColor },
      blinker: {
        style: state.blinkerStyle,
        oneTouch: state.oneTouchBlinker,
        cycles: state.blinkerCycles,
        color: state.blinkerColor
      },
      brake: { flash: state.brakeFlash, color: state.brakeColor }
    };
  }

  // ── My animations ──
  // Two places an animation can be: on the controller, or a Studio file opened
  // on this phone and not sent yet.
  var LIB_KEY = "rgb-anims";
  var onController = [];
  var playingAnim = "";
  var sending = null;         // {name, progress}
  var animList = document.getElementById("anim-list");
  var animFile = document.getElementById("anim-file");

  function library() {
    try { return JSON.parse(localStorage.getItem(LIB_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveLibrary(lib) {
    try { localStorage.setItem(LIB_KEY, JSON.stringify(lib)); return true; }
    catch (e) { toast("This phone's storage for the app is full. Delete an animation first."); return false; }
  }

  async function refreshAnims() {
    if (!conn) return;
    try { onController = (await conn.request("anim.list")).items; } catch (e) { toast(e.message); }
    renderAnims();
  }

  function renderAnims() {
    var lib = library(), names = onController.map(function (a) { return a.name; });
    Object.keys(lib).forEach(function (n) { if (names.indexOf(n) < 0) names.push(n); });
    names.sort(function (a, b) { return a.localeCompare(b); });
    animList.innerHTML = "";
    renderNow();
    if (!names.length) {
      var p = document.createElement("p");
      p.className = "hint";
      p.textContent = conn
        ? "Nothing saved yet. Make one in the Studio and press Save, or open a Studio file here."
        : "Connect to see what is saved on the controller, or open a Studio file.";
      animList.appendChild(p);
    }
    names.forEach(function (name) {
      var there = onController.find(function (a) { return a.name === name; });
      var secs = ((there ? there.duration : lib[name].duration) / 1000).toFixed(1) + "s";
      var item = document.createElement("div");
      item.className = "anim-item" + (conn && playingAnim === name ? " active" : "");
      var main = document.createElement("button");
      main.className = "anim-main";
      var title = document.createElement("span");
      title.className = "device-name"; title.textContent = name;
      var sub = document.createElement("span");
      sub.className = "device-rssi";
      sub.textContent = sending && sending.name === name ? "Sending " + Math.round(sending.progress * 100) + "%"
        : conn && playingAnim === name ? "Playing, tap to stop"
        : there ? secs : secs + ", on this phone only. Tap to send and play";
      main.appendChild(title); main.appendChild(sub);
      main.addEventListener("click", function () { playAnim(name, !!there); });
      var del = document.createElement("button");
      del.className = "btn btn-sm btn-danger";
      del.textContent = "Delete";
      del.addEventListener("click", function () { deleteAnim(name, !!there); });
      item.appendChild(main); item.appendChild(del);
      animList.appendChild(item);
    });
  }

  async function playAnim(name, there) {
    if (!conn) { toast("Connect to a controller first (Settings)."); return; }
    if (sending) return;
    try {
      if (playingAnim === name) { await conn.request("stop"); playingAnim = ""; }
      else if (there) { await conn.request("anim.play", { name: name }); playingAnim = name; state.scene = ""; renderScenes(); }
      else {
        var blob = RGB.animToBlob(library()[name], name);
        sending = { name: name, progress: 0 }; renderAnims();
        await conn.upload(blob, function (p) { sending.progress = p; renderAnims(); });
        sending = null;
        await refreshAnims();
        if (blob.topAddress >= conn.state.leds) toast("Some of its LEDs are past the end of this strip (" + conn.state.leds + " LEDs).");
      }
      renderAnims();
    } catch (e) { sending = null; renderAnims(); toast(e.message); }
  }

  async function deleteAnim(name, there) {
    if (!confirm("Delete \u201c" + name + "\u201d" + (there ? " from the controller?" : " from this phone?"))) return;
    var lib = library();
    delete lib[name]; saveLibrary(lib);
    try { if (there) await conn.request("anim.delete", { name: name }); } catch (e) { toast(e.message); }
    await refreshAnims();
    renderAnims();
  }

  animFile.addEventListener("change", async function () {
    var file = animFile.files[0];
    if (!file) return;
    try {
      var data;
      try { data = JSON.parse(await file.text()); }
      catch (e) { throw new Error("That is not an animation file."); }
      var blob = RGB.animToBlob(data, data.name || file.name.replace(/\.json$/i, ""));
      var lib = library();
      lib[blob.name] = data;
      if (saveLibrary(lib)) {
        renderAnims();
        if (conn) await playAnim(blob.name, false);
        else toast("Added \u201c" + blob.name + "\u201d. Connect to a controller to play it.");
      }
    } catch (e) { toast(e.message); }
    animFile.value = "";
  });

  // ── Settings: Connection ──
  var maxMaEl = document.getElementById("max-ma");
  var ledTypeEl = document.getElementById("led-type");
  var ledCountEl = document.getElementById("led-count");
  var ledOrderEl = document.getElementById("led-order");
  var maxMa12El = document.getElementById("max-ma12"), nameEl = document.getElementById("out-name");
  var sideEl = document.getElementById("out-side"), flipEl = document.getElementById("out-flip");
  var output = 0;            // the one that is open
  var testing = "";          // the test color it shows

  var TYPES = { rgb: "5V RGB", rgbw: "5V RGBW", rgb12: "12V RGB" };
  var SIDES = { none: "", front: "Front", right: "Right side", rear: "Rear", left: "Left side" };
  // Where the first LED is, and where it is when the strip is turned around.
  var ENDS = { none: ["start", "end"], front: ["left", "right"], right: ["front", "back"], rear: ["right", "left"], left: ["back", "front"] };
  var JOBS = [[1, "left blinker"], [2, "right blinker"], [4, "brake"], [16, "reverse"], [8, "daytime light"]];
  function jobsOf(o) { return JOBS.filter(function (j) { return o.jobs & j[0]; }).map(function (j) { return j[1]; }); }

  function renderOutputs() {
    var box = document.getElementById("output-list"), many = !!conn.info.outputs;
    box.innerHTML = "";
    conn.outputs.forEach(function (o, n) {
      var row = document.createElement("button"), main = document.createElement("div"), sub = document.createElement("small");
      row.className = "row"; row.dataset.output = n;
      main.textContent = (n + 1) + (o.name ? "  " + o.name : "");
      sub.textContent = !o.leds ? "Not used" : [o.leds + " LEDs", TYPES[o.type], SIDES[o.side]].concat(jobsOf(o)).filter(Boolean).join(", ");
      main.appendChild(sub); row.appendChild(main);
      row.insertAdjacentHTML("beforeend", '<svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>');
      row.addEventListener("click", function () { output = n; renderOutput(); showTab("output"); });
      box.appendChild(row);
    });
    var note = document.getElementById("jobs-note"), on = used();
    note.classList.toggle("hidden", !many || on.length < 2);
    var who = [["Left", 1], ["Right", 2], ["Brakes", 4], ["Reverse", 16]].map(function (j) {
      var names = on.filter(function (n) { return conn.outputs[n].jobs & j[1]; }).map(outName);
      return j[1] === 16 && !names.length ? "" : j[0] + ": " + (names.join(", ") || "none") + ".";
    }).filter(Boolean);
    note.textContent = on.some(function (n) { return conn.outputs[n].jobs & 7; }) ? who.join(" ") + " Change this in Settings, Outputs."
      : "No output has a job yet, so all lights brake and each half blinks its way. Pick them in Settings, Outputs.";
  }

  function renderOutput() {
    if (!conn || !conn.outputs[output]) { if (tab === "output") showTab("settings"); return; }
    var o = conn.outputs[output], many = !!conn.info.outputs;
    function put(el, v) { if (document.activeElement !== el || el.tagName === "SELECT") el.value = v; }
    document.getElementById("output-title").textContent = "Output " + (output + 1);
    document.getElementById("led-old").classList.toggle("hidden", many);
    document.querySelectorAll(".out-new").forEach(function (el) { el.classList.toggle("hidden", !many); });
    document.getElementById("output-used").classList.toggle("hidden", !o.leds);
    put(ledCountEl, o.leds); put(nameEl, o.name); put(ledTypeEl, o.type); put(ledOrderEl, o.order); put(sideEl, o.side);
    [].forEach.call(ledOrderEl.options, function (x) { x.textContent = x.value + (o.type === "rgbw" ? "W" : ""); });   // white is always last
    [].forEach.call(flipEl.options, function (x, i) { x.textContent = ENDS[o.side][i]; });
    flipEl.value = o.flip ? "1" : "0";
    document.getElementById("job-reverse").classList.toggle("hidden", !(conn.info.jobs & 16));
    document.querySelectorAll("[data-job]").forEach(function (el) { el.checked = !!(o.jobs & Number(el.dataset.job)); });
    renderScenes();
  }
  function setOutput(change) {
    if (!conn) return;
    conn.setOutput(output, change);
    renderOutput(); renderOutputs();
  }
  ledTypeEl.addEventListener("change", function () { setOutput({ type: ledTypeEl.value }); });
  ledOrderEl.addEventListener("change", function () { setOutput({ order: ledOrderEl.value }); });
  sideEl.addEventListener("change", function () { setOutput({ side: sideEl.value }); });
  flipEl.addEventListener("change", function () { setOutput({ flip: flipEl.value === "1" }); });
  nameEl.addEventListener("change", function () { setOutput({ name: shortName(nameEl.value) }); });
  document.querySelectorAll("[data-job]").forEach(function (el) {
    el.addEventListener("change", function () {
      var bit = Number(el.dataset.job), jobs = conn.outputs[output].jobs;
      setOutput({ jobs: el.checked ? jobs | bit : jobs & ~bit });
    });
  });
  // The controller keeps 16 bytes of a name.
  function shortName(text) {
    var out = "";
    Array.from(text.replace(/[\u0000-\u001f\u007f]/g, "").trim()).some(function (ch) {
      if (new TextEncoder().encode(out + ch).length > 16) return true;
      out += ch;
    });
    return out;
  }
  ledCountEl.addEventListener("change", function () {
    if (!conn) return;
    var others = conn.outputs.reduce(function (sum, o, n) { return sum + (n === output ? 0 : o.leds); }, 0);
    var n = parseInt(ledCountEl.value, 10) || 0, least = others ? 0 : 1, most = conn.info.maxLeds - others;
    if (n > most) toast("All outputs together can have " + conn.info.maxLeds + " LEDs, so " + most + " are left for this one.");
    if (n < least) toast("At least one output needs LEDs.");
    n = Math.max(least, Math.min(most, n));
    ledCountEl.blur();
    setOutput({ leds: n });
  });
  document.getElementById("out-find").addEventListener("click", function () { if (conn) conn.request("out.find", { n: output }).catch(function (e) { toast(e.message); }); });
  // Test colors show on this output only, and end when the page is left.
  document.querySelectorAll("[data-test]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (!conn) return;
      var look = LOOKS.pack(LOOKS.find(b.dataset.test));
      testing = b.dataset.test;
      if (conn.info.outputs) look.out = output; else { state.scene = testing; playingAnim = ""; }
      send("look", look);
      renderScenes(); renderAnims();
    });
  });
  function endTest() {
    if (testing && conn && conn.info.outputs) { delete conn.outputs[output].look; send("stop", { out: output }); }
    testing = "";
  }
  var connectBtns = document.getElementById("connect-btns");
  connectBtns.querySelectorAll("[data-connect]").forEach(function (b) {
    b.addEventListener("click", function () { connect(b.dataset.connect); });
  });
  document.getElementById("disconnect-btn").addEventListener("click", function () { if (conn) conn.close(); });

  maxMaEl.addEventListener("change", function () {
    var ma = Math.max(100, Math.min(60000, parseInt(maxMaEl.value, 10) || 500));
    maxMaEl.value = ma;
    maxMaEl.blur();
    send("config", { maxMa: ma });
  });
  maxMa12El.addEventListener("change", function () {
    var ma = Math.max(100, Math.min(60000, parseInt(maxMa12El.value, 10) || 500));
    maxMa12El.value = ma;
    maxMa12El.blur();
    send("config", { maxMa12: ma });
  });

  function updateConnectionUI() {
    renderPower();
    renderNow();
    renderGroup();
    document.getElementById("power-card").classList.toggle("hidden", !conn);
    if (conn) renderOutputs(); else { document.getElementById("jobs-note").classList.add("hidden"); if (tab === "output") showTab("settings"); }
    document.getElementById("conn-dot").classList.toggle("connected", !!conn);
    document.getElementById("conn-dot-lg").classList.toggle("connected", !!conn);
    document.getElementById("conn-label").textContent = !conn ? "Disconnected" : conn.kind === "Demo" ? "Demo" : "Connected";
    document.getElementById("conn-device").textContent = conn ? conn.info.name : "No controller connected";
    document.getElementById("conn-info").textContent = !conn ? "Choose how to connect"
      : conn.kind === "Demo" ? "Pretend controller, no lights will change" : "Connected by " + conn.kind;
    connectBtns.classList.toggle("hidden", !!conn);
    document.getElementById("disconnect-btn").classList.toggle("hidden", !conn);
    document.getElementById("firmware-ver").textContent = conn ? conn.info.fw : "--";
    document.getElementById("hw-name").textContent = conn ? conn.info.name : "--";
  }

  // ── Friends ──
  // Everyone who enters the same code plays the same scenes.
  var friendSyncEl = document.getElementById("friend-sync");
  var friendPanel = document.getElementById("friend-panel");
  var shareCodeDisplay = document.getElementById("share-code-display");
  var enterCodeForm = document.getElementById("enter-code-form");
  var myCode = document.getElementById("my-code");
  var friendCodeInput = document.getElementById("friend-code-input");

  function renderCode() {
    var has = state.syncCode > 0;
    shareCodeDisplay.classList.toggle("hidden", !has);
    myCode.textContent = has ? String(state.syncCode) : "";
  }
  function setCode(code) {
    state.syncCode = code; save(); renderCode();
    enterCodeForm.classList.add("hidden");
    renderGroup();
    if (conn) send("sync", { on: true, code: code });
    else toast("Connect to a controller first (Settings).");
  }

  friendSyncEl.addEventListener("change", function () {
    state.friendSync = friendSyncEl.checked;
    friendPanel.classList.toggle("hidden", !state.friendSync);
    save();
    renderGroup();
    send("sync", { on: state.friendSync });
  });
  document.getElementById("share-code-btn").addEventListener("click", function () {
    setCode(Math.floor(100000 + Math.random() * 900000));
  });
  document.getElementById("enter-code-btn").addEventListener("click", function () {
    enterCodeForm.classList.remove("hidden");
    friendCodeInput.value = "";
    friendCodeInput.focus();
  });
  document.getElementById("pair-btn").addEventListener("click", function () {
    var code = friendCodeInput.value.trim();
    if (!/^[1-9]\d{5}$/.test(code)) { toast("Enter the 6-digit code from your friend's app."); return; }
    setCode(parseInt(code, 10));
  });

  // Same numbers as GroupMode in firmware/src/config.h.
  var MODES = [
    { name: "Together", text: "Everyone shows the same, in step" },
    { name: "Travel across", text: "One long strip: the light passes from one to the next and back" },
    { name: "Mirror", text: "The right half runs the opposite way" },
    { name: "Take turns", text: "One at a time, handing over each round" },
    { name: "Follow", text: "The same, each a moment behind the last" },
    { name: "Big loop", text: "One lap around the outside of the whole group" }
  ];
  var GROUP_SCENES = ["Knight Rider", "Comet", "Rainbow Wave", "Cylon Blue", "Red Hunter", "Drift King", "Ping Pong", "Stacker",
    "Rainbow Comet", "Curtain", "Color Wipe", "Meteor Shower", "Heartbeat", "Police", "Ocean Wave", "Theater Chase", "Pink Loop"].sort(LOOKS.byName);
  var CAR_LEDS = 9;          // LEDs per vehicle in the previews
  var oneCar = document.createElement("canvas").getContext("2d");
  oneCar.canvas.width = CAR_LEDS; oneCar.canvas.height = 1;

  // What dot i of vehicle v shows, the way the controllers work it out. A vehicle
  // is 1024 long and 471 wide; for the big loop this is the side facing us.
  function groupDot(draw, look, mode, v, count, i, c) {
    if (mode === 1) return draw(v * CAR_LEDS + i, count * CAR_LEDS, c, 30000);
    if (mode === 2 && v * 2 >= count) i = CAR_LEDS - 1 - i;
    if (mode === 3 && Math.floor(c / look.cycle) % count !== v) return [0, 0, 0];
    if (mode === 5) {
      var x = i / CAR_LEDS, convoy = group && group.convoy, lap = convoy ? 2 * (471 + count * 1024) : 2 * (count * 471 + 1024);
      return draw(Math.floor(convoy ? 471 + (v + x) * 1024 : (count - v - x) * 470), lap, Math.floor(c * 2990 / lap), 30000);
    }
    if (mode === 4) c += Math.floor(look.cycle * (count - v) / count);
    return draw(i, CAR_LEDS, c, 30000);
  }
  var groupViews = [];       // {ctx, el, mode or null for the chosen one, look()}
  function groupCanvas(mode, look) {
    var cv = document.createElement("canvas");
    groupViews.push({ cv: cv, ctx: cv.getContext("2d"), mode: mode, look: look });
    return cv;
  }
  function groupCount() { return Math.max(2, Math.min(4, 1 + (group && group.mates ? group.mates.length : 0))); }
  setInterval(function () {
    if (document.hidden || lent || !document.getElementById("tab-friends").classList.contains("active")) return;
    var now = Math.floor(performance.now()), n = groupCount();
    groupViews.forEach(function (g) {
      var box = g.cv.getBoundingClientRect();
      if (!box.width || box.bottom < 0 || box.top > window.innerHeight) return;
      var w = Math.round(box.width * 2), gap = 14, each = (w - gap * (n - 1)) / n;
      if (g.cv.width !== w) { g.cv.width = w; g.cv.height = 16; }
      g.ctx.clearRect(0, 0, w, 16);
      var look = g.look(), mode = g.mode == null ? group ? group.mode : 0 : g.mode, draw = LOOKS.sampler(look);
      for (var v = 0; v < n; v++) {
        strip(oneCar, CAR_LEDS, function (i) { return groupDot(draw, look, mode, v, n, i, now); });
        g.ctx.save();
        g.ctx.beginPath();
        if (g.ctx.roundRect) g.ctx.roundRect(v * (each + gap), 0, each, 16, 8); else g.ctx.rect(v * (each + gap), 0, each, 16);
        g.ctx.clip();
        g.ctx.drawImage(oneCar.canvas, v * (each + gap), 0, each, 16);
        g.ctx.restore();
      }
    });
  }, 50);
  function lookOf(s) { return LOOKS.pack(s, colorsOf(s)); }

  var modeEls = MODES.map(function (m, i) {
    var el = document.createElement("button"), t = document.createElement("span");
    el.className = "mode-item"; el.dataset.mode = i;
    t.className = "mode-name"; t.textContent = m.name;
    el.appendChild(t); el.appendChild(groupCanvas(i, function () { return lookOf(LOOKS.find(state.scene) || LOOKS.find("Knight Rider")); }));
    el.addEventListener("click", function () { group.mode = i; renderGroup(); send("sync", { mode: i }); });
    document.getElementById("mode-list").appendChild(el);
    return el;
  });
  var groupEls = GROUP_SCENES.map(function (name) {
    var s = LOOKS.find(name), el = document.createElement("button"), t = document.createElement("span");
    el.className = "scene-card"; el.dataset.group = name;
    t.className = "scene-name"; t.textContent = name;
    el.appendChild(t); el.appendChild(groupCanvas(null, function () { return lookOf(s); }));
    el.addEventListener("click", function () { if (state.scene === name) stopAll(); else playScene(s); renderGroup(); });
    document.getElementById("group-grid").appendChild(el);
    return el;
  });

  function setSpot(by) {
    if (!group) return;
    group.pos = Math.max(1, Math.min(8, group.pos + by));
    renderGroup();
    send("sync", { pos: group.pos });
  }
  document.getElementById("spot-less").addEventListener("click", function () { setSpot(-1); });
  document.getElementById("spot-more").addEventListener("click", function () { setSpot(1); });
  document.querySelectorAll("[data-convoy]").forEach(function (b) {
    b.addEventListener("click", function () { group.convoy = b.dataset.convoy === "1"; renderGroup(); send("sync", { convoy: group.convoy }); });
  });
  document.getElementById("group-lead").addEventListener("change", function () { group.lead = this.checked; renderGroup(); send("sync", { lead: this.checked }); });
  document.getElementById("group-flip").addEventListener("change", function () { group.flip = this.checked; send("sync", { flip: this.checked }); });

  function renderGroup() {
    var on = !!conn && state.friendSync && state.syncCode > 0, able = !!group && group.pos !== undefined;
    document.getElementById("group-old").classList.toggle("hidden", !conn || able);
    ["group-panel", "group-more"].forEach(function (id) { document.getElementById(id).classList.toggle("hidden", !on || !able); });
    document.getElementById("friends-hint").classList.toggle("hidden", on && able);
    renderTitle();
    groupEls.forEach(function (el) { el.classList.toggle("active", state.scene === el.dataset.group); });
    var box = document.getElementById("lineup");
    box.innerHTML = "";
    if (!on || !able) return;
    var line = lineUp();
    box.classList.toggle("two", line.all.length === 2);
    line.all.forEach(function (m, i) {
      var el = document.createElement("div"), n = document.createElement("span"), t = document.createElement("span");
      el.className = "lineup-item" + (m.me ? " me" : "") + (i < line.from || i >= line.from + 4 ? " hidden" : "");
      n.className = "lineup-spot"; n.textContent = m.pos;
      t.textContent = m.me || !crewCar(m).known ? m.name : crewCar(m).name;
      el.appendChild(n); el.appendChild(t);
      box.appendChild(el);
    });
    var shared = group.mates.some(function (m) { return m.pos === group.pos; });
    document.getElementById("lineup-note").textContent = !group.mates.length
      ? "No friends heard yet. They need the same code, sync turned on, and a scene from the app rather than a Studio animation."
      : shared ? "Someone else is on spot " + group.pos + " too. One of you should move." : (group.convoy ? "From the front of the line to the back." : "Left to right, seen by the people watching you.") + (line.all.length > 4 ? " Showing 4 of " + line.all.length + "." : "");
    document.getElementById("spot").textContent = group.pos;
    document.getElementById("group-flip").checked = !!group.flip;
    // Firmware 1.8 and up. While a friend has the lights, it can't be turned on.
    var leadEl = document.getElementById("group-lead");
    document.getElementById("lead-row").classList.toggle("hidden", group.lead === undefined);
    leadEl.checked = !!group.lead; leadEl.disabled = !!group.leader;
    document.getElementById("lead-text").textContent = group.leader ? group.leader + " is running the lights for everyone. This ends when they turn it off or leave."
      : group.lead ? "Friends follow you until you turn this off or leave" : "Off: anyone in the group can change them";
    modeEls.forEach(function (el, i) { el.classList.toggle("active", group.mode === i); });
    document.getElementById("mode-text").textContent = (MODES[group.mode] || MODES[0]).text + "." +
      (group.mode === 5 && !group.placed ? " To join in, set where each of your outputs is in Settings, Outputs." : "");
    document.getElementById("spot-label").textContent = group.convoy ? "My spot from the front" : "My spot from the left";
    document.querySelectorAll("[data-convoy]").forEach(function (b) { b.classList.toggle("active", (b.dataset.convoy === "1") === !!group.convoy); b.setAttribute("aria-pressed", String((b.dataset.convoy === "1") === !!group.convoy)); });
    document.getElementById("formation").parentNode.classList.toggle("hidden", group.convoy === undefined);
    modeEls[5].classList.toggle("hidden", group.convoy === undefined);
  }

  // Everyone from left to right. The picture has room for four, me included.
  function lineUp() {
    var all = [{ name: "You", pos: group.pos, me: true }].concat(group.mates || []);
    all.sort(function (a, b) { return a.pos - b.pos; });
    var me = all.findIndex(function (m) { return m.me; });
    return { all: all, from: Math.max(0, Math.min(me - 1, all.length - 4)) };
  }
  function renderTitle() {
    var on = !!conn && state.friendSync && state.syncCode > 0 && !!group && group.pos !== undefined;
    document.getElementById("group-title").textContent = on ? state.scene || "Nothing playing" : "Friends";
  }

  // ── The car, lit by what is really playing ──
  var RATE = [.25, .4, .6, .8, 1, 1.3, 1.7, 2.1, 2.5, 3];      // the controller's speeds, see rgb_controller.cpp
  var BLINK = 500, OFF = [0, 0, 0];                            // BLINK_PERIOD_MS in firmware/src/config.h
  var carFront = document.getElementById("car-front"), carRear = document.getElementById("car-rear"), carRow = document.getElementById("car-row"), carRoom = document.getElementById("car-room"), room = null;
  var cars = { scenes: CAR.Car(carFront), driving: CAR.Car(carRear), friends: CAR.Car(carRow), car: CAR.Car(document.getElementById("car-preview")) };
  var clock = 0, clockAt = 0, demoAt = 0, carLook = null, carKey = "";

  function rgb(hex) { var n = parseInt(hex.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }
  function times(c, k) { return [c[0] * k, c[1] * k, c[2] * k]; }
  function mean(list) { return [0, 1, 2].map(function (k) { return list.reduce(function (a, c) { return a + c[k]; }, 0) / list.length; }); }
  function playingLook() {
    var s = LOOKS.find(state.scene);
    if (!s) return carKey = "", null;
    var key = s.name + colorsOf(s).join();
    if (key !== carKey) { carKey = key; carLook = lookOf(s); carLook.draw = LOOKS.sampler(carLook); }
    return carLook;
  }
  // LED i of n on my own car, whatever the reason it is lit.
  function myLight(now) {
    var look = playingLook(), level = musicLevel(now);
    if (!state.power) return function () { return OFF; };
    if (look) return function (i, n) { return look.draw(i, n, Math.floor(clock), level); };
    if (playingAnim || conn && conn.state.live) return function () { return [120, 120, 125]; };     // a Studio animation: its colors are not known here
    return daytime(now);
  }
  function daytime(now) {
    if (state.drlStyle === "off") return function () { return OFF; };
    var drl = times(rgb(state.drlColor), state.drlStyle === "breathing" ? .62 + .38 * Math.sin(now / 1000 * Math.PI) : 1);
    return function () { return drl; };
  }
  // The same patterns as drawBlinker() in firmware/src/driving.cpp; p is 0-1 outwards.
  function blinkerAt(p, t) {
    var phase = t % BLINK / BLINK, on = state.blinkerStyle === "standard" ? phase < .5
      : state.blinkerStyle === "chase" ? Math.abs(p - phase) < .2 : p <= phase / .7;
    return on ? rgb(state.blinkerColor) : OFF;
  }
  // The boards in a headlight, seen from the front: every LED on its own, from left to right.
  function headlights(now) {
    var n = myFace().leds, all = conn ? conn.outputs.filter(function (o) { return o.leds; }) : [], list = [], i, t, blinks;
    // An output with the daytime job keeps that light while a scene plays on the rest.
    var at = all.some(function (o) { return o.jobs & 8; }) && state.power && state.drlStyle !== "off" ? daytime(now) : myLight(now), glow = myLight(now);
    if (tab === "driving") {
      // One tap of the blinker, then the light that was there. Without jobs all lights brake, so these too.
      blinks = (state.oneTouchBlinker ? state.blinkerCycles : 3) * BLINK; t = (now - demoAt) % (blinks + 3300);
      if (t < blinks) at = function (i) { return blinkerAt((i < n / 2 ? n / 2 - i - .5 : i - n / 2 + .5) / (n / 2), t); };
      else if (all.length && !all.some(function (o) { return o.jobs & 7; }) && t > blinks + 700 && t < blinks + 2600)
        at = glow = function () { return state.brakeFlash && t - blinks < 1000 && Math.floor((t - blinks - 700) / 50) % 2 ? OFF : rgb(state.brakeColor); };
    }
    for (i = 0; i < n; i++) list.push(at(i, n));
    if (state.lightsAt !== "both") return list;
    // Further away: the LEDs two by two, then the strips below in five parts, from front to back.
    var pairs = [];
    for (i = 0; i < n; i += 2) pairs.push(mean([list[i], list[i + 1]]));
    for (i = 0; i < 5; i++) pairs.push(mean([0, 1, 2, 3].map(function (k) { return glow(i * 4 + k, 20); })));
    return pairs;
  }
  function lights(now) {
    if (myFace()) return headlights(now);
    var at = myLight(now), list = [], i, k;
    if (tab === "scenes" || tab === "car") {
      for (i = 0; i < 9; i++) list.push(mean([0, 1, 2, 3].map(function (k) { return at(i * 4 + k, 36); })));
      return list;
    }
    if (tab === "driving") {
      // One tap of the blinker, then the brakes, over and over.
      var blinks = (state.oneTouchBlinker ? state.blinkerCycles : 3) * BLINK, t = (now - demoAt) % (blinks + 3300), b = t - blinks - 700;
      for (k = 0; k < 2; k++) for (i = 0; i < 3; i++) list.push(t < blinks ? blinkerAt((i + .5) / 3, t) : OFF);
      list.push(b < 0 || b > 1900 || state.brakeFlash && b < 300 && Math.floor(b / 50) % 2 ? OFF : rgb(state.brakeColor));
      list.push(times(mean([0, 1, 2, 3, 4, 5, 6, 7].map(function (k) { return at(k, 8); })), .85));
      return list;
    }
    return list;
  }
  // ── Friends: everyone's car, in one showroom ──
  // Each controller passes on a short text that says what its owner drives: picture, paint, rims, their color, and where the lights are.
  function carText() { return [myCar().id, state.paint.slice(1), state.rims, state.rimColor.slice(1), state.lightsAt].join(","); }
  function tellCar() {
    if (!conn || !group || group.car === undefined || group.car === carText()) return;      // older controllers don't pass it on
    group.car = carText(); send("sync", { car: group.car });
  }
  function crewCar(m) {
    var t = (m.me ? carText() : String(m.car || "")).split(","), known = carById(t[0]), c = known || carById("front");
    function color(v) { return known && /^[0-9a-f]{6}$/i.test(v || "") ? "#" + v.toLowerCase() : ""; }
    var paint = color(t[1]), boards = !!c.face && t[4] !== "under";
    return { known: !!known, name: c.name, boards: boards, under: !boards || t[4] === "both",
      look: { view: boards ? c.face.both.id : c.id, paint: !c.coat && paint === GRAPHITE ? "" : paint, rims: known && RIMS.some(function (r) { return r[0] === t[2]; }) ? t[2] : "", rimColor: color(t[3]) } };
  }
  function crewLights(now, line, shown) {
    var look = playingLook(), at = myLight(now), n = line.all.length;
    // Lamp i of parts, on the car in place v: what the LEDs along that part of it show.
    function lamp(v, i, parts) {
      var some = [];
      for (var k = Math.floor(i * CAR_LEDS / parts); k < Math.ceil((i + 1) * CAR_LEDS / parts); k++)
        some.push(look && state.power ? groupDot(look.draw, look, group.mode, line.from + v, n, k, Math.floor(clock)) : at(k, CAR_LEDS));
      return mean(some);
    }
    return shown.map(function (c, v) {
      var list = [], i;
      if (!c.boards) for (i = 0; i < 9; i++) list.push(lamp(v, i, 9));
      else for (i = 0; i < 9; i++) list.push(i < 4 ? lamp(v, i, 4) : c.under ? lamp(v, i - 4, 5) : OFF);
      return list;
    });
  }
  function drawCar() {
    var car = cars[tab], now = performance.now();
    clock += Math.min(200, now - clockAt) * RATE[state.speed - 1]; clockAt = now;
    if (!car || document.hidden || lent || tab !== "scenes" && tab !== "car" && window.scrollY > 420) return;
    var together = tab === "friends" && !!conn && state.friendSync && state.syncCode > 0 && group && group.mates && group.mates.length > 0;
    var level = state.brightness ? .25 + state.brightness / 100 * .95 : 0;
    if (tab === "friends" && carRoom.classList.contains("hidden") === together) {
      carRow.classList.toggle("hidden", together); carRoom.classList.toggle("hidden", !together);
    }
    if (tab === "friends" && together) {
      var line = lineUp(), shown = line.all.slice(line.from, line.from + 4).map(crewCar);
      room = room || CAR.Room(carRoom);
      room.show(shown.map(function (c) { return c.look; }));
      room.draw(crewLights(now, line, shown), level);
      return;
    }
    if (tab === "friends") {
      // On my own: just my car.
      car.show(myView().id);
      var at = myLight(now), mine = myFace() ? headlights(now) : [];
      for (var i = 0; i < 9 && !myFace(); i++) mine.push(at(i, 9));
      car.draw(mine, level);
      return;
    }
    car.show(tab !== "driving" || myFace() ? myView().id : myCar().back || "rear");
    car.draw(lights(now), tab === "driving" ? 1 : level);
  }
  (function frame() { requestAnimationFrame(frame); if (performance.now() - clockAt > 30) drawCar(); })();

  // ── Your car ──
  function carById(id) { return GARAGE.find(function (c) { return c.id === id || c.was && c.was === id; }); }
  function myCar() { return carById(state.car) || carById("front"); }
  // Its headlight boards, for bikes that have them, unless the lights are only under it. And the picture that shows them.
  function myFace() { var c = myCar(); return c.face && state.lightsAt !== "under" ? c.face : null; }
  function myView() { var f = myFace(); return f ? state.lightsAt === "both" ? f.both : f : myCar(); }
  function carTitle(c) { return (c.make === "Bikes" ? "" : c.make + " ") + c.name; }
  function make(tag, cls, text) { var el = document.createElement(tag); if (cls) el.className = cls; if (text) el.textContent = text; return el; }
  var carSearch = document.getElementById("car-search"), carGroups = [];
  GARAGE.forEach(function (c) {
    var g = carGroups[carGroups.length - 1];
    if (!g || g.make !== c.make) {
      carGroups.push(g = { make: c.make, head: make("h2", "", c.make), items: [] });
      document.getElementById("car-list").appendChild(g.head);
    }
    var el = make("button", "car-item"), img = make("img"), text = make("span", "", c.name);
    el.dataset.car = c.id;
    img.loading = "lazy"; img.alt = ""; img.width = 104; img.height = 56; img.src = "car/small/" + c.id + ".jpg";
    text.appendChild(make("small", "", c.years));
    el.appendChild(img); el.appendChild(text);
    el.addEventListener("click", function () { state.car = c.id; save(); renderCar(); renderPaint(); renderRims(); renderLights(); tellCar(); });
    document.getElementById("car-list").appendChild(el);
    g.items.push({ c: c, el: el });
  });
  function renderCar() {
    var mine = myCar(), q = carSearch.value.trim().toLowerCase().split(/\s+/), any = false;
    document.getElementById("car-name").textContent = carTitle(mine);
    document.getElementById("car-small").src = "car/small/" + mine.id + ".jpg";
    carGroups.forEach(function (g) {
      var shown = 0;
      g.items.forEach(function (i) {
        var text = (carTitle(i.c) + " " + i.c.make + " " + i.c.years).toLowerCase(), hit = q.every(function (w) { return text.indexOf(w) >= 0; });
        i.el.classList.toggle("hidden", !hit);
        i.el.classList.toggle("active", i.c === mine);
        i.el.setAttribute("aria-pressed", String(i.c === mine));
        if (hit) shown++;
      });
      g.head.classList.toggle("hidden", !shown);
      any = any || shown > 0;
    });
    document.getElementById("car-empty").classList.toggle("hidden", any);
  }
  carSearch.addEventListener("input", renderCar);

  // ── Its paint ──
  // "" is the car as it is in its picture: graphite, but for the few with a coat of their own in garage.js.
  var GRAPHITE = "#4c4e52", PAINTS = [["Graphite", ""], ["Graphite", GRAPHITE], ["Black", "#0a0a0c"], ["White", "#eceded"], ["Silver", "#a9adb2"], ["Sand", "#a08c68"], ["Red", "#b8101a"], ["Burgundy", "#560a18"], ["Orange", "#e2570f"],
    ["Yellow", "#e8b40a"], ["Lime", "#86b81a"], ["Racing green", "#0f4a2a"], ["Turquoise", "#0f9c9a"], ["Sky blue", "#5a9ccc"], ["Blue", "#1648b8"], ["Navy", "#0c1c4a"], ["Purple", "#5a2a9a"], ["Pink", "#d84a86"]];
  var paintBox = document.getElementById("paints"), ownPaint = make("input");
  function usePaint(hex) {
    state.paint = hex; save(); renderPaint(); tellCar();
  }
  PAINTS.forEach(function (p) {
    var el = make("button", "paint"), ball = make("i");
    el.dataset.paint = p[1]; ball.style.backgroundColor = p[1] || GRAPHITE;
    el.appendChild(ball); el.appendChild(make("span", "", p[0]));
    el.addEventListener("click", function () { usePaint(p[1]); });
    paintBox.appendChild(el);
  });
  (function () {
    var el = make("label", "paint");
    ownPaint.type = "color"; ownPaint.id = "paint-own"; ownPaint.value = "#8a1fd0";
    ownPaint.addEventListener("input", function () { usePaint(ownPaint.value); });
    el.appendChild(ownPaint); el.appendChild(make("span", "", "Your own"));
    paintBox.appendChild(el);
  })();
  function renderPaint() {
    var known = false, coat = myCar().coat, first = paintBox.firstChild, hex = !coat && state.paint === GRAPHITE ? "" : state.paint;
    first.lastChild.textContent = coat ? "Original" : "Graphite";
    first.firstChild.style.backgroundColor = coat ? "rgb(" + coat.slice(0, 3).map(function (v) { return Math.round(255 * Math.pow(Math.min(1, v * 2.2), 1 / 2.2)); }) + ")" : GRAPHITE;
    first.nextSibling.classList.toggle("hidden", !coat);
    Object.keys(cars).forEach(function (k) { cars[k].paint(hex); });
    paintBox.querySelectorAll("button").forEach(function (b) {
      var on = b.dataset.paint === hex; known = known || on;
      b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on));
    });
    ownPaint.parentNode.classList.toggle("active", !known);
    if (!known) ownPaint.value = hex;
  }
  // ── Its rims ── (each 3D model is on Sketchfab under CC BY 4.0: key, name here, maker, name there, id there)
  var RIMS = [["mesh", "Mesh", "Lexyc16", "BBS LM", "93fbcf56ebab4be99f00b8b1246b6010"], ["lip", "Deep mesh", "TinoD2", "BBS RS16 Tuner Car Wheel", "4e50d45e5ff04d00927a50c150e088c1"],
    ["star", "Star", "Juff22", "Work Equip 03 Wheel", "014a2475020b4d44b2fa8461d7a26c1a"], ["deep", "Deep dish", "alexanderlyreo", "Work Meister S1 3P Wheel", "7205c04f3cb24a7dbdaf6a304fb31f21"],
    ["five", "Five spoke", "tomkart", "OZ Rim - Rally Car", "7f01c0ed691d4b93abb10a5e6d8982ee"], ["six", "Six spoke", "afiqshahid", "Rim TE37", "e82e2316fd3947f2a1726256a4fe89cb"],
    ["nine", "Nine spoke", "sheldonj99", "Wheels - Work Emotion Inspired Rim", "da4ae0485d014d688641f1b94567bc1b"], ["track", "Track", "rprispil", "[Free] Racing Car Wheel #01", "1fb3d9967a514050aa20cf36d20cbba1"],
    ["split", "Split spoke", "flathat3d", "Enkei Nt03+m Wheels", "6d31c56557b945a5abd4015884461dc4"], ["rally", "Rally", "jpepe", "Fifteen52 Inspired rally rim", "a0c9aae9fb5d4a2fbf8c2152ff64b47f"],
    ["hex", "Hex", "LagzDesign", "Concept car Rim", "e36860f9f8de4d8e8429cb07007142f2"], ["steel", "Steelies", "abbasrameez12", "Rim 3D models", "ee376006aa21464fb21025edb7c9b703"]];
  var RIM_COLORS = [["As they come", ""], ["Silver", "#c4c6ca"], ["Gunmetal", "#4a4d54"], ["Black", "#101013"], ["White", "#f0f1f2"], ["Gold", "#c08a2c"], ["Bronze", "#80522a"], ["Red", "#b8101a"], ["Blue", "#1648b8"]];
  var rimStyles = document.getElementById("rim-styles"), rimColors = document.getElementById("rim-colors"), ownRim = make("input");
  function useRims(style, hex) { state.rims = style; state.rimColor = hex; save(); renderRims(); tellCar(); }
  function choice(box, name, look, use) {
    var el = make("button", "paint"); el.appendChild(look); el.appendChild(make("span", "", name)); el.addEventListener("click", use); box.appendChild(el); return el;
  }
  (function () {
    var own = make("i", "rim own");
    choice(rimStyles, "Its own", own, function () { useRims("", myCar().own ? state.rimColor : ""); }).dataset.rims = "";
    RIMS.forEach(function (r, i) {
      var pic = make("i", "rim"); pic.style.backgroundPosition = i / (RIMS.length - 1) * 100 + "% 0";
      choice(rimStyles, r[1], pic, function () { useRims(r[0], state.rimColor); }).dataset.rims = r[0];
      var box = make("div", "credit"); box.appendChild(make("b", "", r[1])); box.appendChild(make("span", "", "\u201c" + r[3] + "\u201d by " + r[2] + ", on Sketchfab, logos taken off")); box.appendChild(make("br"));
      [["View the original", "https://sketchfab.com/3d-models/" + r[4]], ["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"]].forEach(function (l) { var a = make("a", "", l[0]); a.href = l[1]; a.target = "_blank"; a.rel = "noopener"; box.appendChild(a); });
      document.getElementById("rim-credits").appendChild(box);
    });
    RIM_COLORS.forEach(function (c) {
      var ball = make("i", c[1] ? "" : "rim own"); if (c[1]) ball.style.backgroundColor = c[1];
      choice(rimColors, c[0], ball, function () { useRims(state.rims, c[1]); }).dataset.color = c[1];
    });
    var el = make("label", "paint");
    ownRim.type = "color"; ownRim.id = "rim-own"; ownRim.value = "#8a1fd0"; ownRim.addEventListener("input", function () { useRims(state.rims, ownRim.value); });
    el.appendChild(ownRim); el.appendChild(make("span", "", "Your own")); rimColors.appendChild(el);
  })();
  function renderRims() {
    var car = myCar(), known = false, fixed = !state.rims && !car.own;
    Object.keys(cars).forEach(function (k) { cars[k].wheels(state.rims, state.rimColor); });
    rimStyles.querySelectorAll("button").forEach(function (b) { var on = b.dataset.rims === state.rims; b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); });
    rimColors.querySelectorAll("button").forEach(function (b) { var on = b.dataset.color === state.rimColor; known = known || on; b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); });
    ownRim.parentNode.classList.toggle("active", !known); if (!known) ownRim.value = state.rimColor;
    rimColors.classList.toggle("dim", fixed); rimColors.querySelectorAll("button, input").forEach(function (b) { b.disabled = fixed; });
    document.getElementById("rim-note").textContent = fixed ? "This car's own rims keep their color. Pick another style to color it." : "Rims show from the front and side, on Scenes.";
    document.querySelector("[data-part=rims]").classList.toggle("hidden", !car.wheels);
    if (!car.wheels && !document.getElementById("part-rims").classList.contains("hidden")) document.querySelector("[data-part=car]").click();
  }
  // ── Where its lights are ── (only for vehicles with a face in garage.js)
  var lightsList = document.getElementById("lights-list");
  [["", "Headlights"], ["under", "Underglow"], ["both", "Both"]].forEach(function (l) {
    var el = make("button", "light-item"), img = make("img"), text = make("span", "", l[1]);
    el.dataset.lights = l[0]; img.alt = ""; img.width = 104; img.height = 56; text.appendChild(make("small"));
    el.appendChild(img); el.appendChild(text); lightsList.appendChild(el);
    el.addEventListener("click", function () { state.lightsAt = l[0]; save(); renderLights(); tellCar(); });
  });
  function renderLights() {
    var c = myCar(), at = c.face ? state.lightsAt : "under";
    lightsList.querySelectorAll("button").forEach(function (b) {
      var on = b.dataset.lights === at;
      b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on));
      if (!c.face) return;
      var l = b.dataset.lights;
      b.querySelector("img").src = "car/small/" + (l === "both" ? c.face.both : l ? c : c.face).id + ".jpg";
      b.querySelector("small").textContent = l === "both" ? "Headlights and underglow together" : l ? "Light strips below" : c.face.leds / 2 + " LEDs each side, boards by " + c.face.by;
    });
    carRear.setAttribute("aria-label", myFace() ? "The front of your bike, showing how the blinkers will look" : "The back of your car, showing how the blinkers and brake light will look");
    document.querySelector("[data-part=lights]").classList.toggle("hidden", !c.face);
    if (!c.face && !document.getElementById("part-lights").classList.contains("hidden")) document.querySelector("[data-part=car]").click();
  }
  document.getElementById("car-parts").addEventListener("click", function (e) {
    var b = e.target.closest("[data-part]"); if (!b) return;
    this.querySelectorAll("button").forEach(function (x) {
      x.classList.toggle("active", x === b); x.setAttribute("aria-pressed", String(x === b));
      document.getElementById("part-" + x.dataset.part).classList.toggle("hidden", x !== b);
    });
    window.scrollTo(0, 0);
  });
  var ours = [];
  GARAGE.forEach(function (c) {
    if (c.by === "Claude" && !c.uid) { ours.push(carTitle(c)); return; }     // these share one entry, below
    var box = make("div", "credit"), blendSwap = c.at === "bs" || c.at === "bsa";
    function link(text, url) { var a = make("a", "", text); a.href = url; a.target = "_blank"; a.rel = "noopener"; box.appendChild(a); }
    box.appendChild(make("b", "", carTitle(c)));
    if (c.uid) {
      box.appendChild(make("span", "", "\u201c" + c.model + "\u201d by " + c.by + ", on " + (c.at === "bk" ? "BlenderKit" : c.at === "3w" ? "3D Warehouse" : blendSwap ? "Blend Swap" : "Sketchfab") + (c.note ? ", " + c.note : "") + (c.face ? ". Headlight boards by " + c.face.by : ""))); box.appendChild(make("br"));
      if (!c.gone) link("View the original", (c.at === "bk" ? "https://www.blenderkit.com/asset-gallery-detail/" : c.at === "3w" ? "https://3dwarehouse.sketchup.com/model/" : blendSwap ? "https://blendswap.com/blend/" : "https://sketchfab.com/3d-models/") + c.uid);
      if (c.at === "bk") link("BlenderKit license", "https://www.blenderkit.com/docs/licenses/"); else if (c.at === "3w") link("3D Warehouse license", "https://3dwarehouse.sketchup.com/tos/"); else if (c.at === "std") link("Sketchfab license", "https://sketchfab.com/licenses"); else if (c.at === "sa" || c.at === "bsa") link("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"); else if (c.cc0) link("CC0", "https://creativecommons.org/publicdomain/zero/1.0/"); else link("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/");
    } else box.appendChild(make("span", "", "Modeled for this app by " + c.by));
    document.getElementById("car-credits").appendChild(box);
  });
  if (ours.length) {
    var oursBox = make("div", "credit");
    oursBox.appendChild(make("b", "", ours.length + " cars by Claude"));
    oursBox.appendChild(make("span", "", "Modeled from scratch for this app, from published measurements and reference photos: " + ours.join(", ") + "."));
    document.getElementById("car-credits").insertBefore(oursBox, document.getElementById("car-credits").firstChild);
  }
  renderCar(); renderPaint(); renderRims(); renderLights();

  // ── Scenes: the car stays in view ──
  // The top of the page is fixed. The first bit of scrolling makes it shorter
  // by exactly as much as was scrolled: first the empty space around the car
  // goes, then the preview note and the colors (and on small phones the sliders).
  var deck = document.getElementById("deck"), stage = document.getElementById("stage"), deckBody = document.getElementById("deck-body");
  var folding = ["welcome", "now-colors"].map(function (id) { return document.getElementById(id); }), sliders = document.querySelector(".now-sliders");
  var size = { full: 0, car: 0, rest: 0, all: 0, parts: [] };

  function measure() {
    if (tab !== "scenes") return;
    var was = size.all;
    var safe = document.querySelector(".app-header").offsetHeight - 56, w = carFront.offsetWidth, small = window.innerHeight < 620;
    size.full = carFront.offsetHeight;
    size.safe = safe;
    // A tall car gets a taller strip, up to a point.
    var spot = CAR.place(myCar().id);
    size.car = Math.max(0, size.full - Math.round(w * Math.min(.45, .85 * (spot.floor - spot.roof)) + 53 + safe));
    size.parts = folding.concat(small ? sliders : []).map(function (el) {
      return { el: el, h: el.offsetHeight ? el.offsetHeight + parseFloat(getComputedStyle(el).marginTop) : 0 };
    });
    if (!small) { sliders.style.marginBottom = sliders.style.opacity = sliders.style.visibility = ""; }
    size.rest = size.parts.reduce(function (n, p) { return n + p.h; }, 0);
    size.all = size.car + size.rest;
    fold();
    var tall = deck.offsetHeight + size.folded, grew = size.tall && was && window.scrollY >= was ? tall - size.tall : 0;
    size.tall = tall;
    document.getElementById("deck-space").style.height = tall + "px";
    // Even a short list leaves enough to scroll for the top to stay small.
    document.getElementById("scene-page").style.minHeight = window.innerHeight - tall + size.all + "px";
    if (grew) window.scrollBy(0, grew);        // the list stays put under the finger
  }
  function fold() {
    var y = Math.max(0, window.scrollY), car = Math.min(y, size.car), rest = Math.min(y - car, size.rest), p = size.rest ? rest / size.rest : 0;
    size.folded = car + rest;
    stage.style.height = size.full - car + "px";
    carFront.style.transform = car ? "translateY(" + -Math.max(0, cars.scenes.roof() * size.full - 16 - size.safe) * car / size.car + "px)" : "";
    size.parts.forEach(function (q) {
      q.el.style.marginBottom = p ? -q.h * p + "px" : "";
      q.el.style.opacity = p ? Math.max(0, 1 - p * 1.6) : "";
      q.el.style.visibility = p > .6 ? "hidden" : "";
    });
  }
  window.addEventListener("resize", measure);
  // The controls change height with the scene, the connection and the power note.
  new ResizeObserver(measure).observe(deckBody);

  function send(cmd, args) { if (conn) conn.latest(cmd, args); }

  // Until a controller connects and says what it is playing, the car shows the
  // last scene, or one to start with.
  state.power = true;
  if (!LOOKS.find(state.scene)) state.scene = "Rainbow Wave";
  renderControls();
  renderAnims();
  updateConnectionUI();
  measure();
})();
