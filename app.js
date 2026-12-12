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
      friends: []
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

  // ── Mock Bluetooth ──
  var btConnected = false;
  var btDevice = null;

  function simulateScan(cb) {
    setTimeout(function () {
      cb([
        { name: "OCC-RGB-4A2F", rssi: -42 },
        { name: "OCC-RGB-7E01", rssi: -68 }
      ]);
    }, 2200);
  }

  function simulateConnect(device, cb) {
    setTimeout(function () {
      btConnected = true;
      btDevice = device;
      updateConnectionUI();
      cb(true);
    }, 1500);
  }

  function simulateDisconnect() {
    btConnected = false;
    btDevice = null;
    updateConnectionUI();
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
      sendCommand("scene", { id: state.activeScene, brightness: state.brightness, speed: state.speed });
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
  brightnessEl.value = state.brightness;
  brightnessVal.textContent = state.brightness + "%";
  brightnessEl.addEventListener("input", function () {
    state.brightness = parseInt(brightnessEl.value, 10);
    brightnessVal.textContent = state.brightness + "%";
    save();
    sendCommand("brightness", { value: state.brightness });
  });

  // Speed
  var speedEl = document.getElementById("speed");
  var speedVal = document.getElementById("speed-val");
  speedEl.value = state.speed;
  speedVal.textContent = state.speed;
  speedEl.addEventListener("input", function () {
    state.speed = parseInt(speedEl.value, 10);
    speedVal.textContent = state.speed;
    save();
    sendCommand("speed", { value: state.speed });
  });

  // Custom color
  var customColorEl = document.getElementById("custom-color");
  customColorEl.value = state.customColor;
  document.getElementById("apply-color").addEventListener("click", function () {
    state.customColor = customColorEl.value;
    state.activeScene = null;
    save();
    renderScenes();
    sendCommand("solid", { color: state.customColor, brightness: state.brightness });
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

  startupEl.value = state.startupAnim;
  drlStyleEl.value = state.drlStyle;
  drlColorEl.value = state.drlColor;
  drlColorLabel.textContent = state.drlColor.toUpperCase();
  blinkerStyleEl.value = state.blinkerStyle;
  oneTouchEl.checked = state.oneTouchBlinker;
  blinkerColorEl.value = state.blinkerColor;
  blinkerColorLabel.textContent = state.blinkerColor.toUpperCase();
  brakeFlashEl.checked = state.brakeFlash;
  brakeColorEl.value = state.brakeColor;
  brakeColorLabel.textContent = state.brakeColor.toUpperCase();
  cyclesWrap.classList.toggle("hidden", !state.oneTouchBlinker);

  function bindSelect(el, key) {
    el.addEventListener("change", function () {
      state[key] = el.value;
      save();
      sendCommand("driving", buildDrivingPayload());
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
      sendCommand("driving", buildDrivingPayload());
    });
  }
  bindColor(drlColorEl, drlColorLabel, "drlColor");
  bindColor(blinkerColorEl, blinkerColorLabel, "blinkerColor");
  bindColor(brakeColorEl, brakeColorLabel, "brakeColor");

  oneTouchEl.addEventListener("change", function () {
    state.oneTouchBlinker = oneTouchEl.checked;
    cyclesWrap.classList.toggle("hidden", !state.oneTouchBlinker);
    save();
    sendCommand("driving", buildDrivingPayload());
  });

  brakeFlashEl.addEventListener("change", function () {
    state.brakeFlash = brakeFlashEl.checked;
    save();
    sendCommand("driving", buildDrivingPayload());
  });

  // Blinker cycle segment buttons
  var cyclesBtns = document.querySelectorAll("#blinker-cycles .seg-btn");
  cyclesBtns.forEach(function (btn) {
    if (parseInt(btn.dataset.val, 10) === state.blinkerCycles) btn.classList.add("active");
    else btn.classList.remove("active");
    btn.addEventListener("click", function () {
      state.blinkerCycles = parseInt(btn.dataset.val, 10);
      cyclesBtns.forEach(function (b) { b.classList.toggle("active", b === btn); });
      save();
      sendCommand("driving", buildDrivingPayload());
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

  // ── Settings: Connection ──
  var scanBtn = document.getElementById("scan-btn");
  var deviceList = document.getElementById("device-list");
  var scanning = false;

  scanBtn.addEventListener("click", function () {
    if (btConnected) {
      simulateDisconnect();
      return;
    }
    if (scanning) return;
    scanning = true;
    scanBtn.textContent = "Scanning...";
    scanBtn.classList.add("scanning");
    deviceList.innerHTML = '<p class="scanning-text" style="text-align:center;padding:12px;font-size:.85rem;">Searching for controllers...</p>';

    simulateScan(function (devices) {
      scanning = false;
      scanBtn.textContent = "Scan for Controllers";
      scanBtn.classList.remove("scanning");
      deviceList.innerHTML = "";
      devices.forEach(function (d) {
        var item = document.createElement("div");
        item.className = "device-item";
        item.innerHTML =
          '<div><div class="device-name">' + d.name + '</div>' +
          '<div class="device-rssi">Signal: ' + rssiLabel(d.rssi) + "</div></div>" +
          '<button class="btn btn-accent btn-sm">Connect</button>';
        item.querySelector(".btn").addEventListener("click", function (e) {
          e.stopPropagation();
          this.textContent = "Connecting...";
          this.disabled = true;
          simulateConnect(d, function () {
            deviceList.innerHTML = "";
          });
        });
        deviceList.appendChild(item);
      });
    });
  });

  function rssiLabel(rssi) {
    if (rssi > -50) return "Excellent";
    if (rssi > -65) return "Good";
    return "Fair";
  }

  function updateConnectionUI() {
    var dot = document.getElementById("conn-dot");
    var dotLg = document.getElementById("conn-dot-lg");
    var label = document.getElementById("conn-label");
    var device = document.getElementById("conn-device");
    var info = document.getElementById("conn-info");
    var firmware = document.getElementById("firmware-ver");
    var hwName = document.getElementById("hw-name");

    if (btConnected && btDevice) {
      dot.classList.add("connected");
      dotLg.classList.add("connected");
      label.textContent = "Connected";
      device.textContent = btDevice.name;
      info.textContent = "Connected via Bluetooth LE";
      scanBtn.textContent = "Disconnect";
      scanBtn.className = "btn btn-danger btn-full";
      firmware.textContent = "v2.1.3";
      hwName.textContent = btDevice.name;
    } else {
      dot.classList.remove("connected");
      dotLg.classList.remove("connected");
      label.textContent = "Disconnected";
      device.textContent = "No controller connected";
      info.textContent = "Tap scan to find nearby controllers";
      scanBtn.textContent = "Scan for Controllers";
      scanBtn.className = "btn btn-primary btn-full";
      firmware.textContent = "--";
      hwName.textContent = "--";
    }
  }

  // ── Settings: Friend Sync ──
  var friendSyncEl = document.getElementById("friend-sync");
  var friendPanel = document.getElementById("friend-panel");
  var shareCodeBtn = document.getElementById("share-code-btn");
  var enterCodeBtn = document.getElementById("enter-code-btn");
  var shareCodeDisplay = document.getElementById("share-code-display");
  var enterCodeForm = document.getElementById("enter-code-form");
  var myCode = document.getElementById("my-code");
  var friendCodeInput = document.getElementById("friend-code-input");
  var pairBtn = document.getElementById("pair-btn");
  var friendsList = document.getElementById("friends-list");

  friendSyncEl.checked = state.friendSync;
  friendPanel.classList.toggle("hidden", !state.friendSync);

  friendSyncEl.addEventListener("change", function () {
    state.friendSync = friendSyncEl.checked;
    friendPanel.classList.toggle("hidden", !state.friendSync);
    save();
  });

  shareCodeBtn.addEventListener("click", function () {
    shareCodeDisplay.classList.remove("hidden");
    enterCodeForm.classList.add("hidden");
    myCode.textContent = generateCode();
  });

  enterCodeBtn.addEventListener("click", function () {
    enterCodeForm.classList.remove("hidden");
    shareCodeDisplay.classList.add("hidden");
    friendCodeInput.value = "";
    friendCodeInput.focus();
  });

  pairBtn.addEventListener("click", function () {
    var code = friendCodeInput.value.trim();
    if (code.length !== 6 || !/^\d+$/.test(code)) return;
    state.friends.push({ code: code, name: "Friend #" + (state.friends.length + 1), online: true });
    save();
    renderFriends();
    enterCodeForm.classList.add("hidden");
    friendCodeInput.value = "";
  });

  function generateCode() {
    return String(Math.floor(100000 + Math.random() * 900000));
  }

  function renderFriends() {
    friendsList.innerHTML = "";
    state.friends.forEach(function (f, i) {
      var item = document.createElement("div");
      item.className = "friend-item";
      item.innerHTML =
        '<div><div class="friend-name">' + f.name + "</div>" +
        '<div class="friend-status' + (f.online ? "" : " offline") + '">' +
        (f.online ? "Online" : "Offline") + "</div></div>" +
        '<button class="btn btn-danger btn-sm">Remove</button>';
      item.querySelector(".btn").addEventListener("click", function () {
        state.friends.splice(i, 1);
        save();
        renderFriends();
      });
      friendsList.appendChild(item);
    });
  }
  renderFriends();

  // ── Command sender (placeholder for BLE writes) ──
  function sendCommand(type, payload) {
    if (!btConnected) return;
    // In production, this writes to the BLE characteristic.
    // For now, log to console for debugging.
    console.log("[BLE TX]", type, payload);
  }

  // Init connection UI
  updateConnectionUI();
})();
