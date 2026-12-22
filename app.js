(function () {
  "use strict";

  // ── Scene definitions ──
  var SCENES = [
    { id: "rainbow",    icon: "🌈", name: "Rainbow Wave" },
    { id: "breathing",  icon: "💨", name: "Breathing" },
    { id: "chase",      icon: "➡️",  name: "Knight Rider" },
    { id: "strobe",     icon: "⚡",        name: "Strobe" },
    { id: "cycle",      icon: "🔄", name: "Color Cycle" },
    { id: "music",      icon: "🎵", name: "Music Sync" },
    { id: "pulse",      icon: "💜", name: "Underglow Pulse" },
    { id: "fire",       icon: "🔥", name: "Fire" },
    { id: "ocean",      icon: "🌊", name: "Ocean Wave" },
    { id: "police",     icon: "🚨", name: "Police" },
    { id: "comet",      icon: "☄️",  name: "Comet" },
    { id: "twinkle",    icon: "✨",        name: "Twinkle" }
  ];

  // ── State ──
  var state = load();

  function defaults() {
    return {
      activeScene: null,
      brightness: 80,
      speed: 5,
      customColor: "#00d4ff",
      startupAnim: "sequential",
      drlStyle: "solid",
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

  function toast(text) {
    var el = document.getElementById("toast");
    el.textContent = text;
    el.classList.remove("hidden");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.classList.add("hidden"); }, 5000);
  }

  async function connect(kind) {
    if (conn) return;
    document.getElementById("conn-info").textContent = "Connecting...";
    try {
      var c = await RGB["connect" + kind]();
      conn = c;
      c.on("state", applyState);
      c.on("problem", function (e) { toast(e.message); });
      c.on("close", function () {
        if (conn !== c) return;
        conn = null; onController = [];
        updateConnectionUI(); renderAnims();
      });
      applyState(c.state);
      await refreshAnims();
    } catch (e) {
      if (!RGB.cancelled(e)) toast(e.message);
    }
    updateConnectionUI();
  }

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
    state.activeScene = RGB.SCENE_IDS[s.scene];
    state.brightness = s.brightness; state.speed = s.speed; state.customColor = s.color;
    state.startupAnim = d.startup; state.drlStyle = d.drl.style; state.drlColor = d.drl.color;
    state.blinkerStyle = d.blinker.style; state.oneTouchBlinker = d.blinker.oneTouch;
    state.blinkerCycles = d.blinker.cycles; state.blinkerColor = d.blinker.color;
    state.brakeFlash = d.brake.flash; state.brakeColor = d.brake.color;
    state.friendSync = s.sync.on; state.syncCode = s.sync.code;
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

  tabs.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var target = btn.dataset.tab;
      tabs.forEach(function (b) { b.classList.toggle("active", b.dataset.tab === target); });
      panels.forEach(function (p) { p.classList.toggle("active", p.id === "tab-" + target); });
    });
  });

  // Header connection badge navigates to settings
  document.getElementById("conn-badge").addEventListener("click", function () {
    tabs.forEach(function (b) { b.classList.toggle("active", b.dataset.tab === "settings"); });
    panels.forEach(function (p) { p.classList.toggle("active", p.id === "tab-settings"); });
  });

  // ── Scenes ──
  var sceneGrid = document.getElementById("scene-grid");

  SCENES.forEach(function (s) {
    var card = document.createElement("div");
    card.className = "scene-card" + (state.activeScene === s.id ? " active" : "");
    card.dataset.scene = s.id;
    card.innerHTML =
      '<span class="scene-icon">' + s.icon + "</span>" +
      '<span class="scene-name">' + s.name + "</span>" +
      '<span class="playing">PLAYING</span>';
    card.addEventListener("click", function () {
      if (state.activeScene === s.id) {
        state.activeScene = null;
      } else {
        state.activeScene = s.id;
      }
      save();
      renderScenes();
      playingAnim = ""; renderAnims();
      send("set", { scene: state.activeScene ? RGB.SCENE_IDS.indexOf(state.activeScene) : 0 });
    });
    sceneGrid.appendChild(card);
  });

  function renderScenes() {
    var cards = sceneGrid.querySelectorAll(".scene-card");
    cards.forEach(function (c) {
      c.classList.toggle("active", c.dataset.scene === state.activeScene);
    });
  }

  // Brightness
  var brightnessEl = document.getElementById("brightness");
  var brightnessVal = document.getElementById("brightness-val");
  brightnessEl.addEventListener("input", function () {
    state.brightness = parseInt(brightnessEl.value, 10);
    brightnessVal.textContent = state.brightness + "%";
    save();
    send("set", { brightness: state.brightness });
  });

  // Speed
  var speedEl = document.getElementById("speed");
  var speedVal = document.getElementById("speed-val");
  speedEl.addEventListener("input", function () {
    state.speed = parseInt(speedEl.value, 10);
    speedVal.textContent = state.speed;
    save();
    send("set", { speed: state.speed });
  });

  // Custom color
  var customColorEl = document.getElementById("custom-color");
  document.getElementById("apply-color").addEventListener("click", function () {
    state.customColor = customColorEl.value;
    state.activeScene = "solid";
    save();
    renderScenes();
    playingAnim = ""; renderAnims();
    send("set", { scene: RGB.SCENE_IDS.indexOf("solid"), color: state.customColor });
  });

  // ── Driving Lights ──
  var startupEl = document.getElementById("startup-anim");
  var drlStyleEl = document.getElementById("drl-style");
  var drlColorEl = document.getElementById("drl-color");
  var drlColorLabel = document.getElementById("drl-color-label");
  var blinkerStyleEl = document.getElementById("blinker-style");
  var oneTouchEl = document.getElementById("one-touch-blinker");
  var cyclesWrap = document.getElementById("blinker-cycles-wrap");
  var blinkerColorEl = document.getElementById("blinker-color");
  var blinkerColorLabel = document.getElementById("blinker-color-label");
  var brakeFlashEl = document.getElementById("brake-flash");
  var brakeColorEl = document.getElementById("brake-color");
  var brakeColorLabel = document.getElementById("brake-color-label");

  // Show the current state on every control.
  function renderControls() {
    function put(el, v) { if (document.activeElement !== el || el.tagName === "SELECT") el.value = v; }
    brightnessEl.value = state.brightness; brightnessVal.textContent = state.brightness + "%";
    speedEl.value = state.speed; speedVal.textContent = state.speed;
    put(customColorEl, state.customColor);
    put(startupEl, state.startupAnim);
    put(drlStyleEl, state.drlStyle);
    put(drlColorEl, state.drlColor); drlColorLabel.textContent = state.drlColor.toUpperCase();
    put(blinkerStyleEl, state.blinkerStyle);
    oneTouchEl.checked = state.oneTouchBlinker;
    cyclesWrap.classList.toggle("hidden", !state.oneTouchBlinker);
    cyclesBtns.forEach(function (b) { b.classList.toggle("active", parseInt(b.dataset.val, 10) === state.blinkerCycles); });
    put(blinkerColorEl, state.blinkerColor); blinkerColorLabel.textContent = state.blinkerColor.toUpperCase();
    brakeFlashEl.checked = state.brakeFlash;
    put(brakeColorEl, state.brakeColor); brakeColorLabel.textContent = state.brakeColor.toUpperCase();
    friendSyncEl.checked = state.friendSync;
    friendPanel.classList.toggle("hidden", !state.friendSync);
    if (conn) put(maxMaEl, conn.state.maxMa);
    renderCode();
    renderScenes();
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
  bindSelect(blinkerStyleEl, "blinkerStyle");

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
    if (!names.length) {
      var p = document.createElement("p");
      p.className = "hint";
      p.textContent = conn
        ? "Nothing saved yet. In the Animation Studio press Save to controller, or open an exported file here."
        : "Connect to see what is saved on the controller, or open a file exported from the Animation Studio.";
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
      del.className = "btn btn-danger btn-sm";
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
      if (playingAnim === name) { await conn.request("set", { scene: 0 }); playingAnim = ""; }
      else if (there) { await conn.request("anim.play", { name: name }); playingAnim = name; }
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

  function updateConnectionUI() {
    document.getElementById("power-card").classList.toggle("hidden", !conn);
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

  // ── Settings: Friend Sync ──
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
    if (conn) send("sync", { on: true, code: code });
    else toast("Connect to a controller first (Settings).");
  }

  friendSyncEl.addEventListener("change", function () {
    state.friendSync = friendSyncEl.checked;
    friendPanel.classList.toggle("hidden", !state.friendSync);
    save();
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

  function send(cmd, args) { if (conn) conn.latest(cmd, args); }

  renderControls();
  renderAnims();
  updateConnectionUI();
})();
