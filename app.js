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
      wheel: "",           // "right" when the driver sits on the right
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
      rearBlinker: "amber",     // or "red"; the front is always amber
      brakeStyle: "",           // "custom"; else brakeFlash says which
      tailStyle: "off",
      tailLevel: 50,            // percent
      backStyle: "off",         // how the daytime light returns after a blinker
      using: {},                // the Studio animation in use for each of SLOTS: { file: its name in the library, ms, both, flip, same, where }
      brakeFlash: true,
      pretend: { on: false, pos: 1, mode: 0, convoy: false, friends: [] },     // the friend demo; a friend is { name } and the same choices as my own car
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

  // Whose car the car pages are about: mine, or a pretend friend's while theirs is being chosen.
  var ride = state;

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
      // The app closed while Set up my lights tried out an unused connector: empty it again.
      var t = state.trying;
      if (t && t.on === c.info.name) {
        if (c.outputs[t.n] && c.outputs[t.n].leds === t.leds && !c.outputs[t.n].name) c.setOutput(t.n, { leds: 0 });
        trying(null);
      }
      // Lights that were named as underglow or accent before the controller knew that job.
      if (newJobs()) c.outputs.forEach(function (o, n) {
        if (o.leds && !o.jobs && o.name && SPOTS.some(function (s) { return s.jobs === 32 && s.name && [true, false].some(function (q) { return s.name.replace("@", q ? "Driver" : "Pass.") === o.name || s.name.replace("@", q ? "Left" : "Right") === o.name; }); })) c.setOutput(n, { jobs: 32 });
      });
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
      refreshAnims().then(keepBuilt);
    } else keepBuilt();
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
    state.blinkerCycles = d.blinker.cycles; state.brakeFlash = d.brake.flash;
    if (signals()) readSignals(d);
    // The colors are fixed now: amber and red.
    if (d.blinker.color !== AMBER || d.brake.color !== RED) { if (!colorsFixed) { colorsFixed = true; drive("blinker", "brake"); } }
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
    var sub = target === "credits" || target === "output" || target === "car" || target === "setup" || target === "pick", nav = target === "pick" ? "driving" : target === "car" && ride !== state ? "friends" : sub ? "settings" : target;
    tabs.forEach(function (b) {
      b.classList.toggle("active", b.dataset.tab === nav);
      if (b.dataset.tab === nav) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    panels.forEach(function (p) { p.classList.toggle("active", p.id === "tab-" + target); });
    if (target === "scenes") measure();
    if (target === "friends") renderGroup();
    window.scrollTo(0, sub ? 0 : scrolls[target] || 0);
    if (target !== "output") endTest();
    // The page to pick an animation borrows the car from Driving.
    carRear.classList.remove("hidden");
    if (target === "pick") document.getElementById("pick-stage").insertBefore(carRear, pickLight);
    else if (carRear.parentNode.id !== "tab-driving") document.getElementById("tab-driving").insertBefore(carRear, document.getElementById("tab-driving").firstChild);
    if (target !== "setup") endSetup();
    if (target !== "car") chooseFor(state);
    document.body.classList.toggle("in-setup", target === "setup");
    scrolled();
    drawCar();
  }
  tabs.forEach(function (btn) { btn.addEventListener("click", function () { showTab(btn.dataset.tab); }); });
  ["conn-badge", "welcome-btn", "credits-back", "output-back", "setup-back"].forEach(function (id) {
    document.getElementById(id).addEventListener("click", function () { if (tab !== "settings") showTab("settings"); });
  });
  document.getElementById("credits-btn").addEventListener("click", function () { showTab("credits"); });
  document.getElementById("car-btn").addEventListener("click", function () { showTab("car"); });
  document.getElementById("car-back").addEventListener("click", function () { showTab(ride === state ? "settings" : "friends"); });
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
  function outName(n) { return conn.outputs[n].name.replace(/^Pass\. /, "Passenger ") || "Output " + (n + 1); }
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
    if (setup && setup.step === "done") renderSetup();
    sendDesigns();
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
    document.getElementById("show-part").classList.toggle("hidden", !conn || conn.state.show === undefined);
    document.getElementById("show-mode").checked = !!conn && !!conn.state.show;
    renderCode();
    renderGroup();
    cards.forEach(resample);
    renderScenes();
    renderPower();
  }

  // Only what changed is sent, so that the messages stay small.
  function drive() {
    var all = {
      startup: state.startupAnim, drl: { style: state.drlStyle, color: state.drlColor },
      blinker: { style: state.blinkerStyle, oneTouch: state.oneTouchBlinker, cycles: state.blinkerCycles, color: AMBER, rear: state.rearBlinker },
      brake: { flash: brakeStyle() === "flash", color: RED, style: brakeStyle() },
      tail: { style: state.tailStyle, level: state.tailLevel },
      back: { style: state.backStyle }
    }, some = {};
    [].forEach.call(arguments, function (k) { some[k] = all[k]; });
    save(); send("driving", some); sendDesigns();
  }
  function bindSelect(el, key, part) { el.addEventListener("change", function () { state[key] = el.value; drive(part); }); }
  startupEl.addEventListener("change", function () { setStyle("startup", startupEl.value); startupEl.value = state.startupAnim; });
  bindSelect(drlStyleEl, "drlStyle", "drl");
  drlColorEl.addEventListener("input", function () { state.drlColor = drlColorEl.value; drlColorLabel.textContent = drlColorEl.value.toUpperCase(); drive("drl"); });
  oneTouchEl.addEventListener("change", function () {
    state.oneTouchBlinker = oneTouchEl.checked;
    cyclesWrap.classList.toggle("hidden", !state.oneTouchBlinker);
    drive("blinker");
  });
  var cyclesBtns = document.querySelectorAll("#blinker-cycles .seg-btn");
  cyclesBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      state.blinkerCycles = parseInt(btn.dataset.val, 10);
      cyclesBtns.forEach(function (b) { b.classList.toggle("active", b === btn); });
      drive("blinker");
    });
  });

  // ── Custom blinkers, brakes, taillights, startup and switchback: animations from the Studio ──
  // The colors are fixed, for the road. least and most: how long one may take, in ms.
  var AMBER = "#ff8800", RED = "#ff0000", colorsFixed = false;
  var KINDS = { blinker: { least: 500, most: 1000 }, brake: { least: 80, most: 400 }, tail: { least: 400, most: 10000 }, startup: { least: 300, most: 10000 }, back: { least: 100, most: 3000 } };
  function signals() { return !conn || conn.info.signals || conn.info.fw === "demo"; }
  function brakeStyle() { return state.brakeStyle === "custom" ? "custom" : state.brakeFlash ? "flash" : "solid"; }
  function readSignals(d) {
    if (d.blinker.rear) state.rearBlinker = d.blinker.rear;
    if (d.brake.style) state.brakeStyle = d.brake.style === "custom" ? "custom" : "";
    if (d.tail) { state.tailStyle = d.tail.style; if (d.tail.level) state.tailLevel = d.tail.level; }
    if (d.back) state.backStyle = d.back.style;
    sendDesigns();
  }
  // A design is made ready for the outputs as they are now, so it goes again when they change. Its name tells.
  function sendDesigns() { clearTimeout(sendDesigns.timer); sendDesigns.timer = setTimeout(sendNow, 700); }
  async function sendNow() {
    if (!conn || !conn.info.signals || sendDesigns.busy) return;
    if (conn.busy()) return sendDesigns();
    sendDesigns.busy = true;
    for (var kind of Object.keys(KINDS)) {
      var use = state.using[kind], back = design(use), d = conn && conn.state.driving, there = d && (kind === "startup" ? d.startupMine : (d[kind] || {}).mine), blob = null;
      if (!conn || styleOf(kind) !== "custom" || !back) continue;
      try {
        blob = SIGNALS.compile(conn.outputs, kind, { back: back, front: design(state.using.front) }, use.ms, use.file, givenJobs(), conn.info.boost === 2);
        if (!blob || blob.name === there || refused[blob.name]) continue;
        await conn.upload(blob, null, kind);
        var on = {}; on[kind] = kind === "startup" ? "custom" : { style: "custom" }; send("driving", on);
      } catch (e) { if (blob && conn) refused[blob.name] = true; toast(use.file + ": " + e.message); }      // once is enough
    }
    sendDesigns.busy = false;
  }
  var refused = {};
  // Where a design is used: the blinkers have one at the back and may have another in front.
  var SLOTS = { blinker: "Back", front: "Front", brake: "Brakes", tail: "Taillights", startup: "Startup", back: "DRL switchback" }, designs = {};
  function kindOf(slot) { return slot === "front" ? "blinker" : slot; }
  function lampOf(slot) { return slot === "front" || slot === "blinker" && state.rearBlinker === "amber" ? AMBER : slot === "back" || slot === "startup" ? state.drlColor : RED; }
  // A Studio design with all its LEDs, or nothing when its file is not on this phone.
  function design(m) {
    if (!m || !m.file) return null;
    if (designs[m.file] === undefined) { try { designs[m.file] = SIGNALS.studio(library()[m.file]); } catch (e) { designs[m.file] = null; } }
    return designs[m.file] && { d: designs[m.file], both: m.both, flip: m.flip, same: m.same, where: m.where };
  }
  function styleOf(kind) { return kind === "blinker" ? state.blinkerStyle : kind === "brake" ? brakeStyle() : kind === "startup" ? state.startupAnim : state[kind + "Style"]; }
  function setStyle(kind, v) {
    if (v === "custom" && !signals()) { toast("This controller can't play your own yet. That needs newer firmware."); return; }
    if (v === "custom" && !design(state.using[kind])) return openPicker(kind);       // it counts once one is picked
    if (kind === "blinker") state.blinkerStyle = v;
    else if (kind === "startup") state.startupAnim = v;
    else if (kind !== "brake") state[kind + "Style"] = v;
    else { state.brakeStyle = v === "custom" ? v : ""; state.brakeFlash = v === "flash"; }
    demoAt = performance.now(); if (kind === "brake") demoAt -= blinkTime() + 500;      // show it right away
    showBlinker(); drive(kind);
  }
  function showBlinker() {
    Object.keys(KINDS).forEach(function (kind) {
      var style = styleOf(kind), box = document.getElementById(kind + "-mine");
      document.querySelectorAll("[data-" + kind + "]").forEach(function (b) {
        b.classList.toggle("active", b.dataset[kind] === style); b.setAttribute("aria-pressed", String(b.dataset[kind] === style));
      });
      box.classList.toggle("hidden", style !== "custom");
      box.innerHTML = "";
      if (style !== "custom") return;
      (kind === "blinker" ? ["blinker", "front"] : [kind]).forEach(function (slot) {
        var m = state.using[slot], used = m || state.using.blinker || {}, card = designCard(slot, used, kind === "blinker" ? SLOTS[slot] : used.file || "Made on another phone", !m && slot === "front" ? "Same as the back" : kind === "blinker" ? (used.file || "Made on another phone") + about(used, ", ") : about(used, ""));
        card.dataset.design = slot;
        card.insertAdjacentHTML("beforeend", '<svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>');
        card.addEventListener("click", function () { openPicker(slot); });
        box.appendChild(card);
      });
    });
    document.querySelectorAll("[data-rear]").forEach(function (b) { b.classList.toggle("active", b.dataset.rear === state.rearBlinker); b.setAttribute("aria-pressed", String(b.dataset.rear === state.rearBlinker)); });
    document.getElementById("rear-row").classList.toggle("hidden", !signals());
    var level = signals() && state.tailStyle !== "off" && (!conn || (conn.state.driving.tail || {}).level !== undefined), el = document.getElementById("tail-level");
    document.getElementById("tail-level-row").classList.toggle("hidden", !level);
    if (document.activeElement !== el) el.value = state.tailLevel;
    el.style.setProperty("--at", (el.value - 10) / 70 * 100 + "%"); document.getElementById("tail-level-text").textContent = el.value + "%";
    ["tail-part", "back-part"].forEach(function (id) { document.getElementById(id).classList.toggle("hidden", !signals()); });
  }
  Object.keys(KINDS).forEach(function (kind) {
    document.querySelectorAll("[data-" + kind + "]").forEach(function (b) { b.addEventListener("click", function () { setStyle(kind, b.dataset[kind]); }); });
  });
  document.getElementById("tail-level").addEventListener("input", function () { state.tailLevel = Number(this.value); showBlinker(); drive("tail"); });
  document.querySelectorAll("[data-rear]").forEach(function (b) { b.addEventListener("click", function () { state.rearBlinker = b.dataset.rear; demoAt = performance.now(); showBlinker(); drive("blinker"); }); });

  // ── Which design ──
  function about(m, before) { var d = design(m); return d ? before + d.d.n + " LEDs" : m.file ? before + "its file is not on this phone" : ""; }
  // A design playing in a small picture. They are drawn in drawDesigns().
  var cards_ = [];
  function designCard(slot, m, title, sub) {
    var b = make("button", "design"), c = document.createElement("canvas"), t = make("span", "", title);
    if (sub) t.appendChild(make("small", "", sub));
    b.appendChild(c); b.appendChild(t);
    cards_ = cards_.filter(function (x) { return x.c.isConnected; }).concat({ c: c, slot: slot, m: m });
    return b;
  }
  // 0-1 for where it is now; past 1 for a brake that has come on and stays, -1 for off.
  function momentOf(m, kind, now) {
    var t = now - demoAt;
    if (kind === "brake") return t % 2600 > 1900 ? -1 : t % 2600 / m.ms;
    if (kind === "startup" || kind === "back") { t %= m.ms + 1600; return t > m.ms + 1000 ? -1 : t / m.ms; }      // once, and again after a while
    return kind === "tail" ? now / m.ms % 1 : t / blinkMs() % 1;
  }
  function drawLight(canvas, slot, m, now) {
    var d = design(m), kind = kindOf(slot);
    if (d) SIGNALS.draw(canvas, d, kind, momentOf(m, kind, now), lampOf(slot), boosted(slot));
  }
  // Does a brake light or red blinker here use its white LEDs too?
  function boosted(slot) { return !!conn && !!conn.info.boost && (slot === "brake" || slot === "blinker" && state.rearBlinker === "red") && conn.outputs.some(function (o) { return o.leds && o.boost && canBoost(o, o.jobs); }); }
  function drawDesigns(now) {
    if (tab !== "driving" && tab !== "pick") return;
    cards_.forEach(function (x) { var y = x.c.isConnected && x.c.getBoundingClientRect(); if (y && y.width && y.bottom > 0 && y.top < window.innerHeight) drawLight(x.c, x.slot, x.m, now); });
    if (tab === "pick") drawLight(pickLight, picking, state.using[picking] || state.using.blinker, now);
  }

  var picking = "blinker", pickLight = document.getElementById("pick-light"), pickSpeed = document.getElementById("pick-speed");
  // What the Studio has open right now. It keeps that itself, see the autosave in editor/editor.js.
  function inStudio() {
    try { var p = JSON.parse(localStorage.getItem("rgb-studio-project")); SIGNALS.studio(p); return p; } catch (e) { return null; }
  }
  function openPicker(slot) { picking = slot; demoAt = performance.now(); showTab("pick"); renderPicker(); }
  function useDesign(m) {
    if (m) state.using[picking] = m; else delete state.using[picking];
    demoAt = performance.now();
    if (picking === "startup") startupEl.value = state.startupAnim = "custom"; else state[kindOf(picking) + "Style"] = "custom";
    showBlinker(); drive(kindOf(picking)); renderPicker();
  }
  // Back from the Studio: what was saved on the controller there can be picked here, and one in use takes the changes along.
  function keepBuilt() {
    var p = inStudio(), name = p && RGB.cleanName(p.name), lib = library();
    if (!p || !onController.some(function (a) { return a.name === name; }) && !lib[name]) return;
    lib[name] = p;
    if (saveLibrary(lib)) { delete designs[name]; showBlinker(); sendDesigns(); renderAnims(); }
  }
  // Keep a Studio project on the phone and use it, as long as it should take there.
  function useProject(p) {
    var d = SIGNALS.studio(p), name = RGB.cleanName(p.name), k = KINDS[kindOf(picking)], lib = library();
    if (kindOf(picking) === "blinker" && !d.strong) throw new Error("This one is too dim to be a blinker. At least half of its LEDs should be bright at the same moment.");
    lib[name] = p;
    if (!saveLibrary(lib)) return;
    delete designs[name];
    useDesign(firstUse(name, d, k));
    renderAnims();
  }
  // A startup with about as many LEDs as the whole car has was made for all of them.
  function firstUse(name, d, k) {
    var all = conn ? conn.outputs.reduce(function (a, o) { return a + o.leds; }, 0) : 0;
    return { file: name, ms: Math.max(k.least, Math.min(k.most, d.ms)), both: d.both, where: picking === "startup" && all && used().length > 1 && d.n >= all * .7 ? "car" : "" };
  }
  function renderPicker() {
    var slot = picking, kind = kindOf(slot), m = state.using[slot], d = design(m), k = KINDS[kind], most = k.most;
    document.getElementById("pick-title").textContent = { blinker: "Rear blinkers", front: "Front blinkers", brake: "Brakes", tail: "Taillights", startup: "Startup", back: "DRL switchback" }[slot];
    document.getElementById("pick-note").textContent = !d ? slot === "front" ? "The same as the back, or one of its own." : "Pick an animation you built in the Studio."
      : SIGNALS.pauses(d, kind) ? "It never goes dark, so it gets a short pause at the end. That way it really blinks."
      : SIGNALS.lifts(d, kind) ? "Taillights never go dark, so a little light stays on in between."
      : kind === "startup" ? "It plays once when the controller gets power, in its own colors."
      : kind === "back" ? "It plays when a front blinker stops, and brings back the daytime light or your scene."
      : boosted(slot) && conn.info.boost === 2 ? d.d.white ? "Its white parts light up red and white together. Its red parts stay plain red." : "All of it is boosted. To boost only some LEDs, make those white in the Studio."
      : kind === "brake" ? "It plays once when you brake, then the light stays fully lit." : "Its colors are not used here: this light is always " + (lampOf(slot) === AMBER ? "amber." : "red.");
    document.getElementById("pick-options").classList.toggle("hidden", !d);
    if (d) {
      document.querySelectorAll("[data-option]").forEach(function (box) { [].forEach.call(box.children, function (b) { var on = (b.dataset.v || "") === String(m[box.dataset.option] === true ? 1 : m[box.dataset.option] || ""); b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); }); });
      var car = m.where === "car";
      document.getElementById("where-row").classList.toggle("hidden", kind !== "startup"); document.getElementById("both-row").classList.toggle("hidden", car);
      document.querySelectorAll(".one-light").forEach(function (el) { el.classList.toggle("hidden", !!m.both || car); });
      document.querySelector("#pick-options .pick-speed-row").classList.toggle("hidden", slot === "front");
      if (document.activeElement !== pickSpeed) pickSpeed.value = (most - m.ms) / (most - k.least) * 100;
      pickSpeed.style.setProperty("--at", pickSpeed.value + "%");
      document.getElementById("pick-speed-text").textContent = speedText(kind, m.ms);
    }
    // These are not in the car's pictures, except on a bike that shows its headlights.
    var alone = kind === "startup" || kind === "back" || slot === "front" && !myFace();
    document.getElementById("pick-stage").classList.toggle("alone", alone);
    carRear.classList.toggle("hidden", alone);
    pickLight.classList.toggle("hidden", !d && !(slot === "front" && design(state.using.blinker)));
    var box = document.getElementById("pick-list"), lib = library(), now = inStudio(), any = 0;
    box.innerHTML = "";
    function add(x, title, sub, pick, on) {
      var b = designCard(slot, x, title, sub);
      b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); b.dataset.pick = title;
      b.addEventListener("click", function () { try { pick(); } catch (e) { toast(e.message); } });
      box.appendChild(b);
    }
    if (slot === "front" && design(state.using.blinker)) add(state.using.blinker, "Same as the back", "", function () { useDesign(null); }, !m);
    if (now && !lib[RGB.cleanName(now.name)]) {
      var name = RGB.cleanName(now.name); designs[name] = SIGNALS.studio(now); any++;
      add(firstUse(name, designs[name], k), name, "Open in the Studio now", function () { useProject(now); }, false);
    }
    Object.keys(lib).sort(function (a, b) { return a.localeCompare(b); }).forEach(function (n) {
      var y = design({ file: n });
      if (!y) return;
      any++;
      add(m && m.file === n ? m : firstUse(n, y.d, k), n, y.d.n + " LEDs", function () { if (!m || m.file !== n) useProject(lib[n]); }, !!m && m.file === n);
    });
    // On the controller there is only what it plays, not where the LEDs are.
    onController.forEach(function (a) {
      if (lib[a.name] || now && RGB.cleanName(now.name) === a.name) return;
      any++;
      add({}, a.name, "On the controller. Open its file here to use it", function () { document.getElementById("pick-file").click(); }, false);
    });
    if (!any) box.appendChild(make("p", "hint", "None on this phone yet. Open a file you exported from the Studio."));
  }
  document.querySelectorAll("[data-option] button").forEach(function (b) {
    b.addEventListener("click", function () { var m = state.using[picking], x = {}; x[b.parentNode.dataset.option] = b.dataset.v === "1" ? true : b.dataset.v || ""; useDesign(Object.assign({}, m, x)); });
  });
  pickSpeed.addEventListener("input", function () {
    var m = state.using[picking], k = KINDS[kindOf(picking)], most = k.most;
    m.ms = Math.round(most - (most - k.least) * pickSpeed.value / 100); save(); sendDesigns();
    pickSpeed.style.setProperty("--at", pickSpeed.value + "%"); document.getElementById("pick-speed-text").textContent = speedText(kindOf(picking), m.ms);
  });
  document.getElementById("pick-file").addEventListener("change", async function () {
    var file = this.files[0];
    if (!file) return;
    try {
      var p;
      try { p = JSON.parse(await file.text()); } catch (e) { throw new Error("That is not an animation file."); }
      if (p && !p.name) p.name = file.name.replace(/\.json$/i, "");
      useProject(p);
    } catch (e) { toast(e.message); }
    this.value = "";
  });
  document.getElementById("pick-back").addEventListener("click", function () { showTab("driving"); showBlinker(); });
  function speedText(kind, t) { return kind === "blinker" ? Math.round(60000 / t) + " blinks a minute" : kind === "brake" ? "fully lit after " + (t / 1000).toFixed(2) + " s" : (kind === "tail" ? "every " : "takes ") + (t / 1000).toFixed(1) + " s"; }

  // How bright a custom light is from a to b (0-1 outwards) on one side, t ms after it began.
  function mineAt(m, kind, side, t, a, b) { var d = design(m); return d ? SIGNALS.between(d, kind, side, a, b, Math.max(0, t) / (kind === "blinker" ? blinkMs() : m.ms)) : 0; }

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
  // Left and right are the car's own, as from its seats. On a car they are the driver's and the passenger's.
  function who(left) { return myCar().make === "Bikes" ? left ? "Left" : "Right" : left === (state.wheel !== "right") ? "Driver" : "Passenger"; }
  function sideName(side) { return side === "left" || side === "right" ? who(side === "left") + " side" : side === "front" ? "Front" : side === "rear" ? "Rear" : ""; }
  function endName(side, i) { var e = ENDS[side][i]; return (e === "left" || e === "right") && myCar().make !== "Bikes" ? who(e === "left").toLowerCase() + " side" : e; }
  // Where the first LED is, and where it is when the strip is turned around.
  var ENDS = { none: ["start", "end"], front: ["left", "right"], right: ["front", "back"], rear: ["right", "left"], left: ["back", "front"] };
  // 32 and 8 on its own are the lights that friends may change while driving; the rest only in show mode.
  var JOBS = [[1, "left blinker"], [2, "right blinker"], [4, "brake"], [16, "reverse"], [8, "daytime light"], [32, "underglow or accent"]];
  function newJobs() { return !!conn && !!(conn.info.jobs & 32); }
  function givenJobs() { return !conn || newJobs() ? 63 : 7; }
  // Red and white LEDs together for the brakes: for an RGBW brake light behind a red lens, on firmware 1.10 and up.
  function canBoost(o, jobs) { return !!conn.info.boost && o.type === "rgbw" && !!(jobs & 4); }
  function jobsOf(o) { return newJobs() && o.jobs === 8 ? ["DRL only"] : JOBS.filter(function (j) { return o.jobs & j[0]; }).map(function (j) { return j[1]; }); }

  function renderOutputs() {
    var box = document.getElementById("output-list"), many = !!conn.info.outputs;
    document.getElementById("setup-card").classList.toggle("hidden", !many);
    box.innerHTML = "";
    conn.outputs.forEach(function (o, n) {
      var row = document.createElement("button"), main = document.createElement("div"), sub = document.createElement("small");
      row.className = "row"; row.dataset.output = n;
      main.textContent = (n + 1) + (o.name ? "  " + outName(n) : "");
      sub.textContent = !o.leds ? "Not used" : [o.leds + " LEDs", TYPES[o.type], sideName(o.side)].concat(jobsOf(o), o.boost && canBoost(o, o.jobs) ? "brake boost" : "").filter(Boolean).join(", ");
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
    note.textContent = on.some(function (n) { return conn.outputs[n].jobs & givenJobs(); }) ? who.join(" ") + " Change this in Settings, Outputs."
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
    [].forEach.call(flipEl.options, function (x, i) { x.textContent = endName(o.side, i); });
    [].forEach.call(sideEl.options, function (x) { if (x.value !== "none") x.textContent = sideName(x.value); });
    flipEl.value = o.flip ? "1" : "0";
    document.getElementById("job-reverse").classList.toggle("hidden", !(conn.info.jobs & 16));
    document.getElementById("boost-row").classList.toggle("hidden", !canBoost(o, o.jobs)); document.getElementById("boost").checked = !!o.boost;
    document.querySelectorAll("[data-job]").forEach(function (el) { el.checked = !!(o.jobs & Number(el.dataset.job)); });
    document.querySelectorAll(".job-new").forEach(function (el) { el.classList.toggle("hidden", !newJobs()); });
    document.getElementById("job-drl").checked = o.jobs === 8;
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
      // Underglow stands alone: a light that friends change can't be a signal.
      setOutput({ jobs: !el.checked ? jobs & ~bit : bit === 32 ? 32 : (jobs | bit) & ~32 });
    });
  });
  document.getElementById("boost").addEventListener("change", function () { setOutput({ boost: this.checked }); });
  document.getElementById("job-drl").addEventListener("change", function () { setOutput({ jobs: this.checked ? 8 : 0 }); });
  document.getElementById("show-mode").addEventListener("change", function () { send("set", { show: this.checked }); });
  document.getElementById("joins-btn").addEventListener("click", function () { showTab("settings"); document.getElementById("show-part").scrollIntoView(); window.scrollBy(0, -70); });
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

  // ── Set up my lights: connector by connector, tap where it blinks ──
  // Where lights can be. @ is Driver or Passenger, see who(). name is what the controller keeps, 16 letters at most; jobs as in JOBS.
  var SPOTS = [
    { id: "head-l", left: true, name: "@ headlight", side: "front", jobs: 9, at: ["l", 15] },
    { id: "under-l", left: true, name: "@ underglow", side: "left", jobs: 32, at: ["l", 50] },
    { id: "tail-l", left: true, name: "@ taillight", side: "rear", jobs: 5, at: ["l", 85] },
    { id: "under-f", name: "Front underglow", side: "front", jobs: 32, at: ["c", 5] },
    { id: "head-r", left: false, name: "@ headlight", side: "front", jobs: 10, at: ["r", 15] },
    { id: "under-r", left: false, name: "@ underglow", side: "right", jobs: 32, at: ["r", 50] },
    { id: "tail-r", left: false, name: "@ taillight", side: "rear", jobs: 6, at: ["r", 85] },
    { id: "under-b", name: "Rear underglow", side: "rear", jobs: 32, at: ["c", 95] },
    { id: "under", text: "Underglow, all around", name: "Underglow", side: "none", jobs: 32 },
    { id: "heads", name: "Both headlights", side: "front", jobs: 11 },
    { id: "tails", name: "Both taillights", side: "rear", jobs: 7 },
    { id: "grille", text: "Grille or bumper", name: "Grille", side: "front", jobs: 32, car: true },
    { id: "brake", text: "Third brake light", name: "3rd brake light", side: "rear", jobs: 4, car: true },
    { id: "reverse", name: "Reverse light", side: "rear", jobs: 16, car: true },
    { id: "inside", name: "Inside", side: "none", jobs: 32, car: true },
    { id: "wheels", name: "Wheels", side: "none", jobs: 32 },
    { id: "other", text: "Something else", name: "", side: "none", jobs: 32 }
  ];
  var setup = null;          // { n: connector, step, spot, fresh: never set up, put: waits for a yes, was: power before, empty: [connectors] }
  var setupMap = null;       // the car from above, and where its edges are
  function spotText(s) { return (s.text || s.name).replace("@", who(s.left)); }
  function spotName(s) { return s.name.replace("@", who(s.left).replace("Passenger", "Pass.")); }
  function spots() { var bike = myCar().make === "Bikes"; return SPOTS.filter(function (s) { return !(bike && s.car) && (s.id !== "reverse" || conn && conn.info.jobs & 16); }); }
  function spotOf(o) {
    return !o.leds ? null : spots().find(function (s) { return s.name && spotName(s) === o.name; }) || (o.jobs || o.side === "left" || o.side === "right") && spots().find(function (s) { return s.side === o.side && s.jobs === o.jobs; }) || null;
  }
  // How far along its side it sits, 0-255 in the order of ENDS, so that two on one side run in the right order.
  function along(id) { return id === "head-l" || id === "tail-r" ? 0 : id === "head-r" || id === "tail-l" ? 255 : 128; }
  function does(jobs) {
    if (newJobs() && (jobs === 8 || jobs === 32)) return "Plays your scenes, also with friends.";
    var some = jobs & 3 ? [(jobs & 3) === 3 ? "blinkers" : jobs & 1 ? "left blinker" : "right blinker"] : [];
    if (jobs & 4) some.push("brakes");
    if (jobs & 16) some.push("reverse light");
    var t = "Plays your scenes"; return some.length ? t + ", plus " + some.join(" and ") + "." : t + ".";
  }

  function startSetup() {
    if (!conn) return;
    setup = { n: -1, step: "start", spot: null, was: state.power, empty: [] };
    showTab("setup"); renderSetup();
  }
  // Leaving halfway is fine: what was picked stays, and the lights go back to what they did.
  function endSetup() {
    if (!setup) return;
    var s = setup; setup = null;
    clearInterval(s.timer);
    if (!conn) return;
    if (s.put) { conn.setOutput(s.n, { leds: 0 }); trying(null); }
    if (s.step !== "start" && s.step !== "done") closeSetup(s);
    renderOutputs();
  }
  function trying(what) { state.trying = what; save(); }
  function closeSetup(s) {
    clearInterval(s.timer);
    if (s.look) { delete conn.outputs[s.n].look; send("stop", { out: s.n }); s.look = false; }
    // Connectors with nothing on them, as long as another one has LEDs: the controller wants at least one.
    s.empty.forEach(function (n) { if (used().some(function (i) { return i !== n; })) conn.setOutput(n, { leds: 0 }); });
    s.empty = [];
    state.power = s.was; renderPower(); send("set", { power: s.was });
  }
  function connector(n) {
    var o = conn.outputs[n], s = setup, room = conn.info.maxLeds - conn.outputs.reduce(function (sum, x, i) { return sum + (i === n ? 0 : x.leds); }, 0);
    s.n = n; s.put = false; s.way = null; s.leds = 0; window.scrollTo(0, 0);
    if (o && room < 1) return connector(n + 1);          // no LEDs left to try it with
    if (!o) { s.n = conn.outputs.length; s.step = "done"; closeSetup(s); renderSetup(); renderOutputs(); return; }
    s.fresh = !o.leds || !o.name && !o.jobs && o.side === "none";
    s.spot = spotOf(o); s.had = s.spot; s.step = "find";
    // A headlight board that can't blink: on bikes that have those it is the first guess.
    s.drl = s.hadDrl = s.spot ? o.jobs === 8 : !!myCar().face;
    // An unused connector needs some LEDs to blink. They go again if nothing is there.
    if (!o.leds) { s.put = true; trying({ on: conn.info.name, n: n, leds: Math.min(30, room) }); conn.setOutput(n, { leds: Math.min(30, room) }); }
    send("set", { power: false });             // everything else dark, so that the blinking stands out
    blink(); s.timer = setInterval(blink, 2700);
    renderSetup();
  }
  function blink() { if (conn && setup) conn.request("out.find", { n: setup.n }).catch(function (e) { toast(e.message); }); }
  function setupLook(name) {
    var look = LOOKS.pack(LOOKS.find(name));
    look.out = setup.n; look.speed = 5; setup.look = true;
    send("look", look);
  }
  function step(name) {
    var s = setup, o = conn.outputs[s.n];
    clearInterval(s.timer); s.step = name; window.scrollTo(0, 0);
    if (name === "count") { s.leds = s.leds || o.leds; setupLook("Pure White"); }      // kept here: the list from the controller can lag behind
    if (name === "colors") { s.seen = ""; setupLook("Solid Red"); }
    if (name === "way") { s.way = o.flip ? 1 : 0; conn.setOutput(s.n, { flip: false }); setupLook("Comet"); }
    renderSetup();
  }
  function nextStep() {
    var s = setup, o = conn.outputs[s.n];
    if (s.step === "start") return connector(0);
    if (s.step === "done") return showTab("scenes");
    if (s.step === "find") {
      if (s.put) trying(null);
      s.put = false;
      if (s.spot !== s.had || s.fresh || s.drl !== s.hadDrl) conn.setOutput(s.n, Object.assign({ name: spotName(s.spot), side: s.spot.side, jobs: jobsAt() & conn.info.jobs }, conn.info.boost && !(jobsAt() & 4) ? { boost: false } : {}, conn.info.spots ? { spot: along(s.spot.id) } : {}));
      if (s.fresh) return step("count");
    }
    if (s.step === "count") return step("colors");
    if (s.step === "find" || s.step === "colors") if (s.spot.side !== "none" && (s.leds || o.leds) > 1 && (s.fresh || s.spot !== s.had)) return step("way");
    if (s.step === "way") conn.setOutput(s.n, { flip: s.way === 1 });
    if (s.look) { delete o.look; send("stop", { out: s.n }); s.look = false; }
    clearInterval(s.timer);
    connector(s.n + 1);
  }
  function canDrl() { return !!setup.spot && !!(setup.spot.jobs & 8) && newJobs(); }
  function jobsAt() { return canDrl() && setup.drl ? 8 : setup.spot.jobs; }
  function nothingThere() {
    var s = setup;
    clearInterval(s.timer);
    if (s.step === "find") {
      if (s.put) { conn.setOutput(s.n, { leds: 0 }); trying(null); } else if (s.fresh) s.empty.push(s.n);
      s.put = false;
      return connector(s.n + 1);
    }
    if (s.step === "colors") { toast("Try another LED type."); return step("count"); }
    nextStep();
  }
  // Red is on, and this is what they see; then green. The order follows from the two.
  function saw(color) {
    var s = setup, o = conn.outputs[s.n];
    if (!s.seen) { s.seen = color; setupLook("Solid Green"); return renderSetup(); }
    if (s.seen === color) { toast("The two colors can't be the same. Let's try again."); return step("colors"); }
    var real = ["", "", ""];
    real[o.order.indexOf("R")] = s.seen; real[o.order.indexOf("G")] = color;
    real[o.order.indexOf("B")] = "RGB".replace(s.seen, "").replace(color, "");
    conn.setOutput(s.n, { order: real.join("") });
    nextStep();
  }

  function renderSetup() {
    var s = setup, o = s && conn && conn.outputs[s.n], all = conn ? conn.outputs.length : 0;
    if (!s || !conn) return;
    function put(id, text) { document.getElementById(id).textContent = text; }
    document.querySelectorAll("#tab-setup [data-step]").forEach(function (el) { el.classList.toggle("hidden", el.dataset.step !== s.step); });
    document.getElementById("wheel-row").classList.toggle("hidden", myCar().make === "Bikes");
    document.querySelectorAll("[data-wheel]").forEach(function (b) { b.classList.toggle("active", b.dataset.wheel === state.wheel); });
    var no = document.getElementById("setup-no"), next = document.getElementById("setup-next"), set = used().length;
    var text = {
      start: ["Set up my lights", "Your connectors light up one by one. Tap where on your " + (myCar().make === "Bikes" ? "bike" : "car") + " you see it." + (onController.length ? " If an LED count changes, send your animations again from the Studio." : ""), "", "Start"],
      find: [s.spot ? spotText(s.spot) : "Where is it blinking?", s.spot ? does(jobsAt()) : "Connector " + (s.n + 1) + " is flashing white. Tap the spot.", "Nothing blinks", "Next"],
      count: ["How many LEDs?", "Keep adding until the last one is white.", "", "Next"],
      colors: [s.seen ? "And now?" : "What color is it?", "Tap the color you see on your lights.", "None of these", ""],
      way: ["Which way?", "Watch the light and tap the way it goes.", "", "Next"],
      done: [set ? "All set" : "Nothing found", set ? "Tap one to change it." : "Check that your lights are plugged in and have power, then try again.", "Start over", "Play a scene"]
    }[s.step];
    put("setup-step", s.step === "start" ? all + " connectors" : s.step === "done" ? "" : "Connector " + (s.n + 1) + " of " + all);
    put("setup-title", text[0]); put("setup-text", text[1]); put("setup-no", text[2]); put("setup-next", text[3]);
    no.classList.toggle("hidden", !text[2]); next.classList.toggle("hidden", !text[3]);
    next.disabled = s.step === "find" && !s.spot;
    mapEl.parentNode.classList.toggle("small", s.step === "count" || s.step === "colors" || s.step === "way");
    if (s.step === "find") document.getElementById("setup-drl").classList.toggle("hidden", !canDrl());
    document.querySelectorAll("[data-drl]").forEach(function (b) { var on = !!b.dataset.drl === !!s.drl; b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); });
    // The spots: around the car, and the rest below it.
    var on = document.getElementById("setup-spots"), more = document.getElementById("setup-more");
    on.innerHTML = ""; more.innerHTML = "";
    if (s.step === "find") spots().forEach(function (p) {
      var b = make("button", (p.at ? "spot " + p.at[0] : "") + (s.spot === p ? " active" : ""), spotText(p));
      b.dataset.spot = p.id; b.setAttribute("aria-pressed", String(s.spot === p));
      if (p.at) b.style.top = p.at[1] + "%";
      var there = conn.outputs.map(function (x, n) { return n < s.n && spotOf(x) === p ? n + 1 : 0; }).filter(Boolean);
      if (there.length && p.at) b.appendChild(make("small", "", "Connector " + there.join(", ")));
      b.addEventListener("click", function () { s.spot = p; renderSetup(); });
      (p.at ? on : more).appendChild(b);
    });
    if (s.step === "count") {
      if (document.activeElement !== setupLeds) setupLeds.value = s.leds;
      setupType.value = o.type;
      document.getElementById("setup-boost-row").classList.toggle("hidden", !canBoost(o, jobsAt())); document.getElementById("setup-boost").checked = !!o.boost;
    }
    if (s.step === "way") document.querySelectorAll("[data-way]").forEach(function (b, i) {
      b.textContent = "From " + endName(s.spot.side, i).replace(" side", "") + " to " + endName(s.spot.side, 1 - i).replace(" side", "");
      b.classList.toggle("active", s.way === i); b.setAttribute("aria-pressed", String(s.way === i));
    });
    if (s.step === "done") {
      var list = document.getElementById("setup-list");
      list.innerHTML = "";
      used().forEach(function (n) {
        var row = make("button", "row"), main = make("div", "", (n + 1) + "  " + outName(n)), x = conn.outputs[n];
        main.appendChild(make("small", "", x.leds + " LEDs. " + does(x.jobs)));
        row.appendChild(main);
        row.insertAdjacentHTML("beforeend", '<svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>');
        row.addEventListener("click", function () { output = n; renderOutput(); showTab("output"); });
        list.appendChild(row);
      });
    }
  }
  var setupLeds = document.getElementById("setup-leds"), setupType = document.getElementById("setup-type");
  Object.keys(TYPES).forEach(function (t) { var x = make("option", "", TYPES[t]); x.value = t; setupType.appendChild(x); });
  document.getElementById("setup-btn").addEventListener("click", startSetup);
  document.getElementById("setup-next").addEventListener("click", function () { if (conn && setup) nextStep(); });
  document.getElementById("setup-no").addEventListener("click", function () { if (!conn || !setup) return; if (setup.step === "done") startSetup(); else nothingThere(); });
  document.querySelectorAll("[data-drl]").forEach(function (b) { b.addEventListener("click", function () { if (setup) { setup.drl = !!b.dataset.drl; renderSetup(); } }); });
  document.querySelectorAll("[data-wheel]").forEach(function (b) { b.addEventListener("click", function () {
    if (!conn || !setup || state.wheel === b.dataset.wheel) return;
    // What was the driver's side is the passenger's now, so the names swap.
    var had = conn.outputs.map(function (o) { return spots().find(function (s) { return s.left !== undefined && o.leds && spotName(s) === o.name; }); });
    state.wheel = b.dataset.wheel; save();
    had.forEach(function (s, n) { if (s) conn.setOutput(n, { name: spotName(s) }); });
    renderSetup();
  }); });
  function setupCount(v) {
    var most = conn.info.maxLeds - conn.outputs.reduce(function (sum, x, i) { return sum + (i === setup.n ? 0 : x.leds); }, 0);
    setup.leds = Math.max(1, Math.min(most, v || 1));
    conn.setOutput(setup.n, { leds: setup.leds });
    renderSetup();
  }
  document.querySelectorAll("[data-add]").forEach(function (b) { b.addEventListener("click", function () { if (conn && setup) { setupLeds.blur(); setupCount(setup.leds + Number(b.dataset.add)); } }); });
  setupLeds.addEventListener("change", function () { if (conn && setup) { setupLeds.blur(); setupCount(parseInt(setupLeds.value, 10)); } });
  setupType.addEventListener("change", function () { if (conn && setup) { conn.setOutput(setup.n, { type: setupType.value }); renderSetup(); } });
  document.getElementById("setup-boost").addEventListener("change", function () { if (conn && setup) conn.setOutput(setup.n, { boost: this.checked }); });
  document.querySelectorAll("[data-see]").forEach(function (b) { b.addEventListener("click", function () { if (conn && setup) saw(b.dataset.see); }); });
  document.querySelectorAll("[data-way]").forEach(function (b, i) { b.addEventListener("click", function () { if (setup) { setup.way = i; renderSetup(); } }); });

  // The car from above, nose up, with light where the connectors are.
  var mapEl = document.getElementById("setup-canvas");
  function carFromAbove() {
    var id = myCar().id;
    if (setupMap && setupMap.id === id) return setupMap;
    var m = setupMap = { id: id, img: new Image(), left: [], right: [] };
    m.img.onload = function () {
      // Its edges, in 100 steps from the nose to the tail.
      var c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = 100;
      g.drawImage(m.img, 0, 0, 100, 100);
      var px = g.getImageData(0, 0, 100, 100).data;
      for (var y = 0; y < 100; y++) {
        var a = -1, b = -1;
        for (var x = 0; x < 100; x++) if (px[(y * 100 + x) * 4 + 3] > 128) { if (a < 0) a = x; b = x + 1; }
        if (a >= 0) { m.left.push(a / 100); m.right.push(b / 100); if (m.top === undefined) m.top = y / 100; m.end = (y + 1) / 100; }
      }
      m.ready = m.left.length > 10;
    };
    m.img.src = "car/top/" + id + ".webp";
    return m;
  }
  // The strips of a spot, each from its first end to its last as in ENDS, on a map with the car at x, y, w, h.
  function strips(id, m, x, y, w, h) {
    var bike = myCar().make === "Bikes", nose = bike ? .2 : .045, tail = bike ? .93 : .965;
    function at(v) { return y + (m.top + (m.end - m.top) * v) * h; }
    function edge(v, right) { var a = right ? m.right : m.left; return x + a[Math.max(0, Math.min(a.length - 1, Math.round(v * a.length)))] * w; }
    function across(v, a, b) { var l = edge(v), r = edge(v, true); return [l + (r - l) * a, at(v), l + (r - l) * b, at(v)]; }
    function along(right, a, b) { var i = (right ? -1 : 1) * 7; return [edge(a, right) + i, at(a), edge(b, right) + i, at(b)]; }
    var near = bike ? [.3, .48] : [.05, .23];
    switch (id) {
      case "head-l": return [across(nose, near[0], near[1])];
      case "head-r": return [across(nose, 1 - near[1], 1 - near[0])];
      case "heads": return strips("head-l", m, x, y, w, h).concat(strips("head-r", m, x, y, w, h));
      case "tail-l": return [across(tail, near[1], near[0])];
      case "tail-r": return [across(tail, 1 - near[0], 1 - near[1])];
      case "tails": return strips("tail-r", m, x, y, w, h).concat(strips("tail-l", m, x, y, w, h));
      case "grille": return [across(nose * .5, .34, .66)];
      case "brake": return [across(.93, .6, .4)];
      case "reverse": return [across(.985, .7, .62), across(.985, .38, .3)];
      case "under-l": return [along(false, .72, .27)];
      case "under-r": return [along(true, .27, .72)];
      case "under-f": return [[edge(.05) + 14, at(0) + 8, edge(.05, true) - 14, at(0) + 8]];
      case "under-b": return [[edge(.95, true) - 14, at(1) - 8, edge(.95) + 14, at(1) - 8]];
      case "under": return ["under-f", "under-r", "under-b", "under-l"].reduce(function (all, k) { return all.concat(strips(k, m, x, y, w, h)); }, []);
      case "wheels": return [[false, .14], [true, .14], [false, .74], [true, .74]].map(function (q) { return along(q[0], q[1], q[1] + .1); });
      case "inside": return [[x + w / 2, at(.42), x + w / 2, at(.6)]];
    }
    return [];
  }
  function drawMap(now) {
    if (tab !== "setup" || !setup || !conn) return;
    var m = carFromAbove(), k = Math.min(3, window.devicePixelRatio || 1), box = mapEl.getBoundingClientRect(), W = Math.round(box.width * k), H = Math.round(box.height * k);
    if (!W || !H) return;
    if (mapEl.width !== W || mapEl.height !== H) { mapEl.width = W; mapEl.height = H; }
    var g = mapEl.getContext("2d"), s = setup;
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, box.width, box.height);
    if (!m.ready) return;
    var h = box.height - 72, w = h * m.img.width / m.img.height, x = (box.width - w) / 2, y = 36, list = [];
    conn.outputs.forEach(function (o, n) {
      var p = n !== s.n && (n < s.n || s.step === "start" || s.step === "done") && spotOf(o);
      if (p) list.push({ id: p.id, color: p.jobs & 4 ? "#ff2020" : p.jobs & 27 ? "#ffffff" : "#a35bff", a: s.step === "start" ? .5 : .75 });
    });
    if (s.spot && s.step !== "start" && s.step !== "done") {
      var blinks = s.step === "find", c = s.step === "colors" ? s.seen ? "#25e05a" : "#ff2a2a" : "#ffffff";
      list.push({ id: s.spot.id, color: c, a: blinks && Math.floor(now / 200) % 2 ? 0 : s.step === "way" ? .16 : 1, run: s.step === "way" ? (now % 1500) / 1500 : -1 });
    }
    function light(q, over) {
      if ((q.id.indexOf("under") === 0 || q.id === "wheels") === over) return;
      var all = strips(q.id, m, x, y, w, h);
      function line(p, width, a) {
        g.globalAlpha = a; g.lineWidth = width; g.strokeStyle = g.shadowColor = q.color; g.lineCap = "round";
        g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[2] + .01, p[3]); g.stroke();
      }
      if (q.a) all.forEach(function (p) {
        if (q.id === "inside") { g.shadowBlur = 40 * k; line(p, 34, q.a * .55); return; }
        g.shadowBlur = (over ? 16 : 34) * k;
        for (var i = 0; i < 3; i++) line(p, over ? 4 : 9, q.a);
        g.shadowBlur = 0;
        if (q.id.indexOf("head") === 0 && q.a > .3) {            // a headlight throws light ahead
          var l = Math.min(p[0], p[2]), r = Math.max(p[0], p[2]), to = p[1] - 64, f = g.createLinearGradient(0, p[1], 0, to);
          f.addColorStop(0, q.color); f.addColorStop(1, "transparent"); g.fillStyle = f; g.globalAlpha = q.a * .28;
          g.beginPath(); g.moveTo(l, p[1]); g.lineTo(l - 16, to); g.lineTo(r + 16, to); g.lineTo(r, p[1]); g.fill();
        }
      });
      if (q.run >= 0 && all.length) {
        var u = (s.way === 1 ? 1 - q.run : q.run) * all.length, i = Math.min(all.length - 1, Math.floor(u)), p = all[i], v = u - i;
        var cx = p[0] + (p[2] - p[0]) * v, cy = p[1] + (p[3] - p[1]) * v;
        g.shadowBlur = 26 * k; for (i = 0; i < 3; i++) line([cx, cy, cx, cy], over ? 7 : 13, 1);
      }
      g.globalAlpha = 1; g.shadowBlur = 0;
    }
    list.forEach(function (q) { light(q, false); });
    g.drawImage(m.img, x, y, w, h);
    list.forEach(function (q) { light(q, true); });
  }
  // A tap on the car picks the nearest spot.
  mapEl.addEventListener("click", function (e) {
    if (!setup || setup.step !== "find" || !setupMap || !setupMap.ready) return;
    var box = mapEl.getBoundingClientRect(), h = box.height - 72, w = h * setupMap.img.width / setupMap.img.height, x = e.clientX - box.left, y = e.clientY - box.top, best = null, far = 60;
    spots().filter(function (p) { return p.at || p.id === "brake" || p.id === "inside"; }).forEach(function (p) {
      strips(p.id, setupMap, (box.width - w) / 2, 36, w, h).forEach(function (l) {
        for (var i = 0; i <= 8; i++) { var d = Math.hypot(l[0] + (l[2] - l[0]) * i / 8 - x, l[1] + (l[3] - l[1]) * i / 8 - y); if (d < far) { far = d; best = p; } }
      });
    });
    if (best) { setup.spot = best; renderSetup(); }
  });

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
    if (conn) renderOutputs(); else { document.getElementById("jobs-note").classList.add("hidden"); if (tab === "output" || tab === "setup") showTab("settings"); }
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
  // ── Friend demo ──
  // Pretend friends stand in for real ones, on this phone only. Friends who are really there come first.
  function synced() { return !!conn && state.friendSync && state.syncCode > 0; }
  function realFriends() { return synced() && conn.info.fw !== "demo" && !!group && !!group.mates && group.mates.length > 0; }
  function pretending() { return state.pretend.on && !realFriends(); }
  var bandNow = null, bandAt = -1;
  function band() {
    if (!pretending()) return group;
    if (bandNow && bandAt === clockAt) return bandNow;
    bandAt = clockAt;
    var p = state.pretend, me = Math.min(p.pos, p.friends.length + 1);
    return bandNow = { pos: me, mode: p.mode, convoy: p.convoy, placed: true, mates: p.friends.map(function (f, i) { return { name: f.name, pos: i + 1 < me ? i + 1 : i + 2, car: carText(f), pretend: f }; }) };
  }
  function setBand(key, value) {
    var x = {}; x[key] = value;
    bandNow = null;
    if (pretending()) { state.pretend[key] = value; save(); } else if (group) { group[key] = value; send("sync", x); }
    renderGroup();
  }
  function groupDot(draw, look, mode, v, count, i, c) {
    if (mode === 1) return draw(v * CAR_LEDS + i, count * CAR_LEDS, c, 30000);
    if (mode === 2 && v * 2 >= count) i = CAR_LEDS - 1 - i;
    if (mode === 3 && Math.floor(c / look.cycle) % count !== v) return [0, 0, 0];
    if (mode === 5) {
      var x = i / CAR_LEDS, convoy = band() && band().convoy, lap = convoy ? 2 * (471 + count * 1024) : 2 * (count * 471 + 1024);
      return draw(Math.floor(convoy ? 471 + (v + x) * 1024 : (count - v - x) * 470), lap, Math.floor(c * 2990 / lap), 30000);
    }
    if (mode === 4) c += Math.floor(look.cycle * (count - v) / count);
    return draw(i, CAR_LEDS, c, 30000);
  }
  var groupViews = [];       // {ctx, el, mode or null for the chosen one, look()}
  // Which of them are on screen, and how wide: told by the browser, so that no frame has to ask.
  var groupWatch = new IntersectionObserver(function (list) { list.forEach(function (e) { var g = e.target.view; g.seen = e.isIntersecting; g.w = Math.round(e.boundingClientRect.width * 2) || g.w; }); });
  window.addEventListener("resize", function () { groupViews.forEach(function (g) { groupWatch.unobserve(g.cv); groupWatch.observe(g.cv); }); });
  function groupCanvas(mode, look) {
    var cv = document.createElement("canvas");
    var g = { cv: cv, ctx: cv.getContext("2d"), mode: mode, look: look, seen: false, w: 0 };
    cv.view = g; groupViews.push(g); groupWatch.observe(cv);
    return cv;
  }
  function groupCount() { return Math.max(2, Math.min(4, 1 + (band() && band().mates ? band().mates.length : 0))); }
  setInterval(function () {
    if (document.hidden || lent || !document.getElementById("tab-friends").classList.contains("active")) return;
    var now = Math.floor(performance.now()), n = groupCount();
    groupViews.forEach(function (g) {
      if (!g.seen || !g.w) return;
      var w = g.w, gap = 14, each = (w - gap * (n - 1)) / n;
      if (g.cv.width !== w) { g.cv.width = w; g.cv.height = 16; }
      g.ctx.clearRect(0, 0, w, 16);
      var look = g.look(), mode = g.mode == null ? band() ? band().mode : 0 : g.mode, draw = LOOKS.sampler(look);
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
    el.addEventListener("click", function () { setBand("mode", i); });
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
    var g = band();
    if (g) setBand("pos", Math.max(1, Math.min(pretending() ? g.mates.length + 1 : 8, g.pos + by)));
  }
  document.getElementById("spot-less").addEventListener("click", function () { setSpot(-1); });
  document.getElementById("spot-more").addEventListener("click", function () { setSpot(1); });
  document.querySelectorAll("[data-convoy]").forEach(function (b) {
    b.addEventListener("click", function () { setBand("convoy", b.dataset.convoy === "1"); });
  });
  document.getElementById("group-lead").addEventListener("change", function () { group.lead = this.checked; renderGroup(); send("sync", { lead: this.checked }); });
  document.getElementById("group-flip").addEventListener("change", function () { group.flip = this.checked; send("sync", { flip: this.checked }); });

  function renderGroup() {
    bandNow = null;
    var demo = pretending(), group = band(), on = demo || synced(), able = !!group && group.pos !== undefined;
    document.getElementById("group-old").classList.toggle("hidden", !conn || able);
    renderPretend();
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
      if (m.pretend) el.addEventListener("click", function () { chooseFor(m.pretend); showTab("car"); });
      if (m.me || crewCar(m).known) t.appendChild(make("small", "", m.me ? crewCar(m).name : m.name));
      el.appendChild(n); el.appendChild(t);
      box.appendChild(el);
    });
    var shared = group.mates.some(function (m) { return m.pos === group.pos; });
    document.getElementById("flip-row").classList.toggle("hidden", demo);
    document.getElementById("lineup-note").textContent = demo && !group.mates.length ? "Add a friend and pick their car." : !group.mates.length
      ? "No friends heard yet. They need the same code, sync turned on, and a scene from the app rather than a Studio animation."
      : shared ? "Someone else is on spot " + group.pos + " too. One of you should move." : (group.convoy ? "From the front of the line to the back." : "Left to right, seen by the people watching you.") + (line.all.length > 4 ? " Showing 4 of " + line.all.length + "." : "");
    document.getElementById("joins-note").classList.toggle("hidden", demo || group.joins !== 0 || !!(conn && conn.state.show));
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

  var pretendList = document.getElementById("pretend-list"), CARS = [["nissan-skyline-gt-r-r34", "#1648b8", "six", "#80522a"], ["toyota-supra-a80", "#e2570f", "deep", "#c4c6ca"], ["ford-galaxie-500", "#b8101a", "", ""]];
  function renderPretend() {
    var p = state.pretend, on = pretending();
    document.getElementById("pretend-part").classList.toggle("hidden", realFriends());
    document.getElementById("pretend-on").checked = p.on;
    document.getElementById("pretend-more").classList.toggle("hidden", !on);
    document.getElementById("pretend-add").parentNode.classList.toggle("hidden", p.friends.length >= 3);       // the picture has room for four
    var key = JSON.stringify(p.friends);
    if (key === pretendList.dataset.key) return;
    pretendList.dataset.key = key;
    pretendList.innerHTML = "";
    p.friends.forEach(function (f, i) {
      var c = carById(f.car) || carById("front"), el = make("button", "car-item"), img = make("img"), text = make("span", "", f.name);
      img.alt = ""; img.width = 104; img.height = 56; img.src = "car/small/" + c.id + ".jpg";
      text.appendChild(make("small", "", carTitle(c))); el.appendChild(img); el.appendChild(text); el.dataset.friend = i;
      el.insertAdjacentHTML("beforeend", '<svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>');
      el.addEventListener("click", function () { chooseFor(f); showTab("car"); });
      pretendList.appendChild(el);
    });
  }
  function addFriend() {
    var p = state.pretend, n = 1;
    while (p.friends.some(function (f) { return f.name === "Friend " + n; })) n++;
    // Something nice to start with, one they don't have yet.
    var c = CARS.find(function (x) { return !p.friends.some(function (f) { return f.car === x[0]; }); }) || CARS[0], f = { name: "Friend " + n, car: c[0], paint: c[1], rims: c[2], rimColor: c[3], lightsAt: "" };
    p.friends.push(f); save(); renderGroup();
    chooseFor(f); showTab("car");
  }
  document.getElementById("pretend-on").addEventListener("change", function () {
    state.pretend.on = this.checked; save(); renderGroup();
    if (this.checked && !state.pretend.friends.length) addFriend();
  });
  document.getElementById("pretend-add").addEventListener("click", addFriend);
  document.getElementById("friend-name").addEventListener("input", function () {
    if (ride === state) return;
    ride.name = this.value.trim() || "Friend"; save();
    document.getElementById("car-title").textContent = ride.name + "\u2019s car";
  });
  document.getElementById("friend-remove").addEventListener("click", function () {
    var f = ride; if (f === state) return;
    state.pretend.friends = state.pretend.friends.filter(function (x) { return x !== f; }); save();
    showTab("friends"); renderGroup();
  });

  // Everyone from left to right. The picture has room for four, me included.
  function lineUp() {
    var all = [{ name: "You", pos: band().pos, me: true }].concat(band().mates || []);
    all.sort(function (a, b) { return a.pos - b.pos; });
    var me = all.findIndex(function (m) { return m.me; });
    return { all: all, from: Math.max(0, Math.min(me - 1, all.length - 4)) };
  }
  function renderTitle() {
    var on = pretending() || synced() && !!group && group.pos !== undefined;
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
  // The same patterns as blinkerAt() in firmware/src/driving.cpp; p is 0-1 outwards, and w how much of the light this lamp stands for.
  // The page to pick one shows just that one.
  function onlyOne() { return tab === "pick" ? picking : ""; }
  function faceNow() { var one = onlyOne(); return one && kindOf(one) !== "blinker" ? null : myFace(); }       // brakes are at the back
  function customOf(kind) {
    var one = onlyOne(), m = one && kindOf(one) === kind ? state.using[one] || one === "front" && state.using.blinker : styleOf(kind) !== "custom" ? null : kind === "blinker" && myFace() && state.using.front || state.using[kind];
    return m && design(m) ? m : null;
  }
  // Front and back blink together, at the speed of the back.
  function blinkMs() { var m = styleOf("blinker") === "custom" && state.using.blinker; return m ? m.ms : BLINK; }
  function blinkTime() { return (state.oneTouchBlinker ? state.blinkerCycles : 3) * blinkMs(); }
  // side: 0 the car's left, 1 its right; p is 0-1 outwards, and w how much of the light this lamp stands for.
  function blinkerAt(side, p, t, w) {
    var m = customOf("blinker"), color = rgb(myFace() ? AMBER : lampOf("blinker"));
    if (m) return times(color, mineAt(m, "blinker", side, t, p - (w || 0) / 2, p + (w || 0) / 2));
    var phase = t % BLINK / BLINK, on = state.blinkerStyle === "standard" ? phase < .5
      : state.blinkerStyle === "chase" ? Math.abs(p - phase) < .2 : p <= phase / .7;
    return on ? color : OFF;
  }
  // The brakes, b ms after they came on.
  function brakeAt(side, p, b, w) {
    var m = customOf("brake");
    return m ? times(rgb(RED), mineAt(m, "brake", side, b, p - w / 2, p + w / 2)) : brakeStyle() === "flash" && b < 300 && Math.floor(b / 50) % 2 ? OFF : rgb(RED);
  }
  // The boards in a headlight, seen from the front: every LED on its own, from left to right.
  function headlights(now) {
    var n = myFace().leds, all = conn ? conn.outputs.filter(function (o) { return o.leds; }) : [], list = [], i, t, blinks;
    // An output with the daytime job keeps that light while a scene plays on the rest.
    var at = all.some(function (o) { return o.jobs & 8; }) && state.power && state.drlStyle !== "off" ? daytime(now) : myLight(now), glow = myLight(now);
    if (tab === "driving" || onlyOne()) {
      // One tap of the blinker, then the light that was there. Without jobs all lights brake, so these too.
      blinks = onlyOne() ? Infinity : blinkTime(); t = onlyOne() ? now - demoAt : (now - demoAt) % (blinks + 3300);
      if (t < blinks) at = function (i) { return blinkerAt(i < n / 2 ? 1 : 0, (i < n / 2 ? n / 2 - i - .5 : i - n / 2 + .5) / (n / 2), t); };
      else if (all.length && !all.some(function (o) { return o.jobs & givenJobs(); }) && t > blinks + 700 && t < blinks + 2600)
        at = glow = function (i, n) { return brakeAt(i < n / 2 ? 1 : 0, Math.abs((i + .5) / n * 2 - 1), t - blinks - 700, 0); };
    }
    for (i = 0; i < n; i++) list.push(at(i, n));
    if (ride.lightsAt !== "both") return list;
    // Further away: the LEDs two by two, then the strips below in five parts, from front to back.
    var pairs = [];
    for (i = 0; i < n; i += 2) pairs.push(mean([list[i], list[i + 1]]));
    for (i = 0; i < 5; i++) pairs.push(mean([0, 1, 2, 3].map(function (k) { return glow(i * 4 + k, 20); })));
    return pairs;
  }
  function lights(now) {
    if (faceNow()) return headlights(now);
    var at = myLight(now), list = [], i, k;
    if (tab === "scenes" || tab === "car") {
      for (i = 0; i < 9; i++) list.push(mean([0, 1, 2, 3].map(function (k) { return at(i * 4 + k, 36); })));
      return list;
    }
    if (tab === "driving" || onlyOne()) {
      // One tap of the blinker, then the brakes, over and over. Or just the one that is being picked or made.
      var only = onlyOne() && kindOf(onlyOne()), t = now - demoAt, blinks = blinkTime(), b, tail = OFF, tails = null;
      if (only === "blinker") blinks = Infinity;
      else if (only) { blinks = -700; t = only === "brake" ? t % 2600 : -1e9; }
      else t %= blinks + 3300;
      b = t - blinks - 700;
      var braking = only !== "tail" && b >= 0 && b <= 1900, mine = customOf("tail"), calm = only === "tail" || !only && state.tailStyle !== "off";
      if (calm) tails = function (p, side) { return times(rgb(RED), state.tailLevel / 100 * (mine ? mineAt(mine, "tail", side || 0, now, p - 1 / 6, p + 1 / 6) : 1)); };
      // Three lamps a side, from the middle outwards, and one for the whole brake light.
      for (k = 0; k < 2; k++) for (i = 0; i < 3; i++) {
        var p = (i + .5) / 3;
        list.push(t >= 0 && t < blinks ? blinkerAt(k, p, t, 1 / 3) : braking && customOf("brake") && b < customOf("brake").ms ? brakeAt(k, p, b, 1 / 3) : tails && !braking ? tails(p, k) : OFF);
      }
      list.push(braking ? brakeAt(0, .5, b, 1) : tails && !(t >= 0 && t < blinks) ? times(mean([tails(.17), tails(.5), tails(.83)]), .6) : OFF);
      list.push(times(mean([0, 1, 2, 3, 4, 5, 6, 7].map(function (k) { return at(k, 8); })), .85));
      return list;
    }
    return list;
  }
  // ── Friends: everyone's car, in one showroom ──
  // Each controller passes on a short text that says what its owner drives: picture, paint, rims, their color, and where the lights are.
  function carText(r) { r = r || state; return [(carById(r.car) || carById("front")).id, r.paint.slice(1), r.rims, r.rimColor.slice(1), r.lightsAt].join(","); }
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
        some.push(look && state.power ? groupDot(look.draw, look, band().mode, line.from + v, n, k, Math.floor(clock)) : at(k, CAR_LEDS));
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
    var car = cars[onlyOne() ? "driving" : tab], now = performance.now();
    clock += Math.min(200, now - clockAt) * RATE[state.speed - 1]; clockAt = now;
    if (!car || document.hidden || lent || tab !== "scenes" && tab !== "car" && !onlyOne() && window.scrollY > 420) return;
    var g = tab === "friends" && (pretending() || synced()) && band(), together = !!g && !!g.mates && g.mates.length > 0;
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
    var rear = tab === "driving" || !!onlyOne();
    car.show(!rear || faceNow() ? myView().id : myCar().back || "rear");
    car.draw(lights(now), rear ? 1 : level);
  }
  (function frame() { requestAnimationFrame(frame); if (performance.now() - clockAt > 30) { drawCar(); drawMap(performance.now()); drawDesigns(performance.now()); } })();

  // ── Your car ──
  function carById(id) { return GARAGE.find(function (c) { return c.id === id || c.was && c.was === id; }); }
  function myCar() { return carById(ride.car) || carById("front"); }
  // Its headlight boards, for bikes that have them, unless the lights are only under it. And the picture that shows them.
  function myFace() { var c = myCar(); return c.face && ride.lightsAt !== "under" ? c.face : null; }
  function myView() { var f = myFace(); return f ? ride.lightsAt === "both" ? f.both : f : myCar(); }
  // Choose for a pretend friend, or for me again.
  function chooseFor(who) {
    if (ride === who) return;
    ride = who;
    var mine = who === state;
    document.getElementById("car-title").textContent = mine ? "Your car" : who.name + "\u2019s car";
    document.getElementById("car-from").textContent = mine ? "Settings" : "Friends";
    document.getElementById("friend-row").classList.toggle("hidden", mine);
    if (!mine) document.getElementById("friend-name").value = who.name;
    document.getElementById("car-hint").textContent = mine ? "Your car shows on Scenes and Driving, and to friends you sync with." : "Their car stands next to yours on Friends.";
    carSearch.value = "";
    document.querySelector("[data-part=car]").click();
    renderCar(); renderPaint(); renderRims(); renderLights();
  }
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
    el.addEventListener("click", function () { ride.car = c.id; save(); renderCar(); renderPaint(); renderRims(); renderLights(); tellCar(); });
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
    ride.paint = hex; save(); renderPaint(); tellCar();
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
    var known = false, coat = myCar().coat, first = paintBox.firstChild, hex = !coat && ride.paint === GRAPHITE ? "" : ride.paint;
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
  function useRims(style, hex) { ride.rims = style; ride.rimColor = hex; save(); renderRims(); tellCar(); }
  function choice(box, name, look, use) {
    var el = make("button", "paint"); el.appendChild(look); el.appendChild(make("span", "", name)); el.addEventListener("click", use); box.appendChild(el); return el;
  }
  (function () {
    var own = make("i", "rim own");
    choice(rimStyles, "Its own", own, function () { useRims("", myCar().own ? ride.rimColor : ""); }).dataset.rims = "";
    RIMS.forEach(function (r, i) {
      var pic = make("i", "rim"); pic.style.backgroundPosition = i / (RIMS.length - 1) * 100 + "% 0";
      choice(rimStyles, r[1], pic, function () { useRims(r[0], ride.rimColor); }).dataset.rims = r[0];
      var box = make("div", "credit"); box.appendChild(make("b", "", r[1])); box.appendChild(make("span", "", "\u201c" + r[3] + "\u201d by " + r[2] + ", on Sketchfab, logos taken off")); box.appendChild(make("br"));
      [["View the original", "https://sketchfab.com/3d-models/" + r[4]], ["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"]].forEach(function (l) { var a = make("a", "", l[0]); a.href = l[1]; a.target = "_blank"; a.rel = "noopener"; box.appendChild(a); });
      document.getElementById("rim-credits").appendChild(box);
    });
    RIM_COLORS.forEach(function (c) {
      var ball = make("i", c[1] ? "" : "rim own"); if (c[1]) ball.style.backgroundColor = c[1];
      choice(rimColors, c[0], ball, function () { useRims(ride.rims, c[1]); }).dataset.color = c[1];
    });
    var el = make("label", "paint");
    ownRim.type = "color"; ownRim.id = "rim-own"; ownRim.value = "#8a1fd0"; ownRim.addEventListener("input", function () { useRims(ride.rims, ownRim.value); });
    el.appendChild(ownRim); el.appendChild(make("span", "", "Your own")); rimColors.appendChild(el);
  })();
  function renderRims() {
    var car = myCar(), known = false, fixed = !ride.rims && !car.own;
    Object.keys(cars).forEach(function (k) { cars[k].wheels(ride.rims, ride.rimColor); });
    rimStyles.querySelectorAll("button").forEach(function (b) { var on = b.dataset.rims === ride.rims; b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); });
    rimColors.querySelectorAll("button").forEach(function (b) { var on = b.dataset.color === ride.rimColor; known = known || on; b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); });
    ownRim.parentNode.classList.toggle("active", !known); if (!known) ownRim.value = ride.rimColor;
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
    el.addEventListener("click", function () { ride.lightsAt = l[0]; save(); renderLights(); tellCar(); });
  });
  function renderLights() {
    var c = myCar(), at = c.face ? ride.lightsAt : "under";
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
