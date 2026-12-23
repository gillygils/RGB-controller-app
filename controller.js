/* Talks to the RGB controller over USB, Bluetooth, or a built-in demo.
 * Used by both the phone app (/) and the Animation Studio (/editor/).
 * The message format is documented in firmware/README.md. */
var RGB = (function () {
  "use strict";

  var SERVICE = "8f1d0001-6c3a-4b0e-9a57-2e7d43c1b0a6";
  var RX      = "8f1d0002-6c3a-4b0e-9a57-2e7d43c1b0a6";
  var TX      = "8f1d0003-6c3a-4b0e-9a57-2e7d43c1b0a6";
  var BAUD    = 460800;

  var RAMP = { hold: 0, linear: 1, easeIn: 2, easeOut: 3, easeInOut: 4 };

  // ── Small helpers ──
  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
      c ^= bytes[i];
      for (var k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
    }
    return (~c) >>> 0;
  }
  function toB64(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function fromB64(s) {
    return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); });
  }

  // The controller stores names of up to 32 bytes.
  function cleanName(name) {
    var out = "", enc = new TextEncoder();
    Array.from(String(name || "").replace(/[\u0000-\u001f\u007f]/g, "").trim() || "My animation").some(function (ch) {
      if (enc.encode(out + ch).length > 32) return true;
      out += ch;
    });
    return out.trim();
  }

  // ── Studio project (exported .json) → the controller's format ──
  // Layout is documented in firmware/src/anim.h.
  function animToBlob(project, name) {
    if (!project || !project.layout || !Array.isArray(project.blocks)) {
      throw new Error("This file is not an animation from the current Studio. Open it there and export it again.");
    }
    if (!project.blocks.length) throw new Error("This animation has no blocks yet.");
    var addr = {}, unmapped = {}, top = -1;
    var format = project.blocks.some(function (b) { return b.video; }) ? 3 : project.blocks.some(function (b) { return b.effect; }) ? 2 : 1;
    (project.layout.leds || []).forEach(function (l) { addr[l.id] = l.address == null ? -1 : l.address; });

    var out = [];
    function u8(v) { out.push(v & 255); }
    function u16(v) { u8(v); u8(v >> 8); }
    function u32(v) { v = Math.max(0, Math.round(v || 0)); u16(v & 65535); u16(v >>> 16); }

    var bytes = new TextEncoder().encode(cleanName(name || project.name));
    [79, 67, 65, 48 + format].forEach(u8);             // "OCA1", "OCA2" with effects, "OCA3" with video
    u8(project.loop === false ? 0 : 1);
    u8(bytes.length);
    u16(project.blocks.length);
    u32(Math.max(1, project.duration || 0));
    bytes.forEach(u8);

    // The file lists the top layer first; the controller paints bottom up.
    project.blocks.slice().reverse().forEach(function (b) {
      var px = {}, vid = b.video, fx = b.effect && !vid ? FX.prepare(b, project.layout.leds) : null, pos = {};
      Object.keys(b.colors || {}).forEach(function (id) {
        if (!(id in addr)) return;
        if (addr[id] < 0) { unmapped[id] = true; return; }
        px[addr[id]] = parseInt(b.colors[id].slice(1), 16);
        if (fx) pos[addr[id]] = fx.pos[id];
        if (vid) {
          pos[addr[id]] = vid.leds.indexOf(Number(id));
          if (pos[addr[id]] < 0) delete px[addr[id]];       // added after the clip was made
        }
      });
      var runs = [];
      Object.keys(px).map(Number).sort(function (a, c) { return a - c; }).forEach(function (a) {
        var last = runs[runs.length - 1];
        top = Math.max(top, a);
        if (!fx && !vid && last && last.at + last.n === a && last.c === px[a]) last.n++;
        else runs.push({ at: a, n: 1, c: px[a], p: pos[a] });
      });
      u32(b.start); u32(b.length);
      u8(RAMP[b.inType] || 0); u8(RAMP[b.outType] || 0);
      u32(b.inDur); u32(b.outDur);
      u16(runs.length);
      if (format > 1) {
        u8(vid ? 200 : fx ? fx.n : 0); u32(vid ? vid.ms : fx ? fx.cycle : 0); u16(vid ? vid.frames : fx ? fx.size : 0);
      }
      // Effects need each LED's place in the pattern, so those are listed one by one.
      runs.forEach(function (r) { u16(r.at); u16(fx || vid ? r.p : r.n); u8(r.c >> 16); u8(r.c >> 8); u8(r.c); });
      if (vid) {
        u16(vid.leds.length); u16(vid.palette.length);
        vid.palette.forEach(function (h) { var n = parseInt(h.slice(1), 16); u8(n >> 16); u8(n >> 8); u8(n); });
        fromB64(vid.data).forEach(u8);
      }
    });
    if (top < 0) {
      throw new Error("None of the colored LEDs has an address yet. In the Studio's Map mode, select your LEDs and press Number Selected.");
    }
    return { bytes: Uint8Array.from(out), name: new TextDecoder().decode(bytes), unmapped: Object.keys(unmapped).length, topAddress: top, format: format };
  }

  // ── Connection: everything above the cable ──
  // port = {kind, write(Uint8Array) → Promise, close()}. Bytes come in through feed().
  function Connection(port) {
    var self = this;
    self.kind = port.kind;
    self.info = null;
    self.state = null;
    self.open = true;
    var nextId = 1, pending = {}, handlers = {}, buf = "", decoder = new TextDecoder();
    var chain = Promise.resolve(), latest = {}, frames = 0, frameAt = 0;

    self.on = function (ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); return self; };
    function emit(ev, a) { (handlers[ev] || []).forEach(function (fn) { fn(a); }); }

    function send(text) {
      var data = new TextEncoder().encode(text);
      chain = chain.then(function () { return self.open ? port.write(data) : null; })
                   .catch(function () { closed(); });
      return chain;
    }

    self.feed = function (bytes) {
      buf += decoder.decode(bytes, { stream: true });
      var lines = buf.split("\n");
      buf = lines.pop();
      if (buf.length > 65536) buf = "";
      lines.forEach(function (line) {
        if (line[0] !== "{") return;           // boot messages and logs
        var m;
        try { m = JSON.parse(line); } catch (e) { return; }
        if (m.f) { frames = Math.max(0, frames - 1); return; }
        if (m.ev === "state") { delete m.ev; self.state = m; emit("state", m); return; }
        var p = pending[m.id];
        if (!p) return;
        delete pending[m.id];
        clearTimeout(p.timer);
        if (m.ok) p.resolve(m); else p.reject(new Error(m.err || "The controller said no"));
      });
    };

    self.request = function (cmd, args, timeout) {
      if (!self.open) return Promise.reject(new Error("Controller disconnected"));
      var id = nextId++;
      return new Promise(function (resolve, reject) {
        pending[id] = { resolve: resolve, reject: reject, timer: setTimeout(function () {
          delete pending[id];
          reject(new Error("The controller did not answer"));
        }, timeout || 4000) };
        send(JSON.stringify(Object.assign({ id: id, cmd: cmd }, args)) + "\n");
      });
    };

    // For sliders: while one message is on its way, only the newest value waits.
    self.latest = function (cmd, args) {
      // Stopping or switching off beats a scene change still waiting its turn.
      if ((cmd === "stop" || args.power === false) && latest.look) latest.look.next = null;
      var slot = latest[cmd];
      if (slot) { slot.next = Object.assign(slot.next || {}, args); return; }
      slot = latest[cmd] = { next: null };
      (function go(a) {
        self.request(cmd, a).catch(function (e) { emit("problem", e); }).then(function () {
          if (slot.next && self.open) { var n = slot.next; slot.next = null; go(n); }
          else delete latest[cmd];
        });
      })(args);
    };
    self.busy = function () { return Object.keys(latest).length > 0; };

    // Live frame: r,g,b per LED address. Returns false if the link is still
    // working on earlier ones; just try again with a fresh frame.
    self.frame = function (rgb) {
      var now = Date.now();
      if (frames >= 2 && now - frameAt < 1000) return false;
      if (frames >= 2) frames = 0;
      frames++; frameAt = now;
      send("F" + toB64(rgb) + "\n");
      return true;
    };

    // Saves on the controller and starts playing it.
    self.upload = async function (blob, progress) {
      if (self.info && blob.bytes.length > self.info.maxAnim) throw new Error("This animation is too big for the controller (" + Math.ceil(blob.bytes.length / 1024) + " KB, the limit is " + Math.floor(self.info.maxAnim / 1024) + " KB). Shorten its video clips or use fewer frames per second.");
      if (self.info && blob.format > (self.info.anim || 1)) throw new Error("This animation uses " + (blob.format > 2 ? "video" : "effects") + ", which this controller's firmware can't play yet. Update the firmware first.");
      var STEP = 384;
      await self.request("up.begin", { size: blob.bytes.length, crc: crc32(blob.bytes) });
      for (var off = 0; off < blob.bytes.length; off += STEP) {
        await self.request("up.data", { off: off, d: toB64(blob.bytes.subarray(off, off + STEP)) });
        if (progress) progress(Math.min(1, (off + STEP) / blob.bytes.length));
      }
      await self.request("up.end", { play: true }, 10000);
    };

    function closed() {
      if (!self.open) return;
      self.open = false;
      Object.keys(pending).forEach(function (id) {
        clearTimeout(pending[id].timer);
        pending[id].reject(new Error("Controller disconnected"));
      });
      pending = {};
      emit("close");
    }
    self.lost = closed;
    self.close = async function () {
      closed();
      try { await port.close(); } catch (e) {}
    };

    // Opening a USB port can restart the board, so keep asking for a few seconds.
    self.hello = async function () {
      for (var i = 0; i < 10; i++) {
        try {
          var m = await self.request("hello", {}, 800);
          self.info = m; self.state = m.state;
          if (port.setPacket) port.setPacket(m.packet);
          return self;
        } catch (e) { if (!self.open) break; }
      }
      await self.close();
      throw new Error("Connected, but no answer. Check that the controller firmware is installed on this board.");
    };
  }

  // ── USB ──
  async function connectUSB() {
    if (!navigator.serial) throw new Error(blocked("USB"));
    var sp = await pick("USB", function () { return navigator.serial.requestPort(); });
    try { await sp.open({ baudRate: BAUD, bufferSize: 8192 }); }
    catch (e) { throw new Error("Could not open that port. Close any other program using it, then try again."); }
    var writer = sp.writable.getWriter(), reader = sp.readable.getReader();
    var conn = new Connection({
      kind: "USB",
      write: function (d) { return writer.write(d); },
      close: async function () {
        try { await reader.cancel(); } catch (e) {}
        try { writer.releaseLock(); } catch (e) {}
        await sp.close();
      }
    });
    (async function () {
      try {
        while (true) {
          var r = await reader.read();
          if (r.done) break;
          conn.feed(r.value);
        }
      } catch (e) {}
      try { reader.releaseLock(); } catch (e) {}
      conn.lost();
    })();
    return conn.hello();
  }

  // ── Bluetooth ──
  async function connectBLE() {
    if (!navigator.bluetooth) throw new Error(blocked("Bluetooth"));
    var dev = await pick("Bluetooth", function () { return navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] }); });
    var gatt = await dev.gatt.connect();
    var svc = await gatt.getPrimaryService(SERVICE);
    var rx = await svc.getCharacteristic(RX), tx = await svc.getCharacteristic(TX);
    var packet = 20;     // the smallest every device accepts; hello tells us the real one
    var conn = new Connection({
      kind: "Bluetooth",
      setPacket: function (n) { packet = Math.max(20, Math.min(512, n || 20)); },
      write: async function (d) {
        for (var i = 0; i < d.length; i += packet) {
          var part = d.slice(i, i + packet);
          if (rx.writeValueWithoutResponse) await rx.writeValueWithoutResponse(part);
          else await rx.writeValue(part);
        }
      },
      close: function () { gatt.disconnect(); }
    });
    dev.addEventListener("gattserverdisconnected", conn.lost);
    tx.addEventListener("characteristicvaluechanged", function (e) {
      var v = e.target.value;
      conn.feed(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    });
    await tx.startNotifications();
    return conn.hello();
  }

  // Opens the browser's device list. Closing it is fine and stays quiet, but a
  // list that never appeared needs explaining: nobody closes it that fast.
  async function pick(what, ask) {
    var t = performance.now();
    try { return await ask(); }
    catch (e) {
      if (performance.now() - t < 250) {
        throw new Error("The browser did not open its list of " + what + " devices" + (e && e.message ? " (" + e.message + ")" : "") +
          ". Allow " + what + " for this site in the browser's site settings, or use Chrome or Edge.");
      }
      throw e;
    }
  }

  function blocked(what) {
    if (!window.isSecureContext) {
      return what + " is switched off by the browser because this page was opened with http://. Open it with https:// (or on localhost).";
    }
    return "This browser can't use " + what + ". Use Chrome or Edge on a computer" + (what === "USB" ? ", or Firefox 151 or newer" : "") +
      (what === "Bluetooth" ? " or Android. On iPhone, use a Web Bluetooth browser such as Bluefy, or the demo controller." : ".");
  }

  // ── Demo: a pretend controller kept in this browser ──
  // Shared by the Studio and the phone app when both are opened in one browser.
  function connectDemo() {
    var KEY = "rgb-demo-3";
    function fresh() {
      return { anims: {}, state: {
        power: true, brightness: 80, speed: 5, look: null, anim: "", live: false, leds: 120, maxMa: 500, rgbw: false, volts: 5, order: "GRB",
        sync: { on: false, code: 0, pos: 1, mode: 0, flip: false, mates: [] },
        driving: { startup: "sequential", drl: { style: "off", color: "#ffffff" },
          blinker: { style: "sequential", oneTouch: true, cycles: 3, color: "#ff8800" },
          brake: { flash: true, color: "#ff0000" } } } };
    }
    function load() { try { return JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch (e) { return fresh(); } }
    var up = null, text = "", live = false;
    var conn = new Connection({ kind: "Demo", close: function () {}, write: function (d) {
      text += new TextDecoder().decode(d);
      var lines = text.split("\n"); text = lines.pop();
      lines.forEach(function (l) { setTimeout(function () { handle(l); }, 15); });
      return Promise.resolve();
    } });
    function reply(o) { conn.feed(new TextEncoder().encode(JSON.stringify(o) + "\n")); }

    function handle(line) {
      if (line[0] === "F") {
        reply({ f: 1 });
        if (!live && load().state.power) { live = true; push(load()); }
        return;
      }
      var m = JSON.parse(line), db = load(), s = db.state, out = { id: m.id, ok: true }, dirty = true;
      function fail(e) { out.ok = false; out.err = e; dirty = false; }
      switch (m.cmd) {
        case "hello":
          Object.assign(out, { name: "Demo controller", fw: "demo", proto: 2, anim: 3, looks: LOOKS.COUNT, maxLeds: 300, maxAnim: 49152, packet: 512, state: s });
          dirty = false; break;
        case "set":
          ["brightness", "speed", "power"].forEach(function (k) { if (k in m) s[k] = m[k]; });
          if (!s.power) live = false;
          break;
        case "look": s.look = { name: m.name, colors: m.colors }; s.anim = ""; s.power = true; live = false; break;
        case "stop": s.look = null; s.anim = ""; live = false; break;
        case "driving":
          ["startup", "drl", "blinker", "brake"].forEach(function (k) { if (k in m) s.driving[k] = m[k]; }); break;
        case "config": ["leds", "maxMa", "rgbw", "volts", "order"].forEach(function (k) { if (k in m) s[k] = m[k]; }); break;
        case "sync":
          ["on", "code", "pos", "mode", "flip"].forEach(function (k) { if (k in m) s.sync[k] = m[k]; });
          s.sync.mates = s.sync.on && s.sync.code ? [{ name: "Demo friend", pos: 2, leds: 120 }] : [];
          break;
        case "up.begin": up = []; dirty = false; break;
        case "up.data": fromB64(m.d).forEach(function (b) { up.push(b); }); dirty = false; break;
        case "up.end":
          var name = new TextDecoder().decode(Uint8Array.from(up.slice(12, 12 + up[5])));
          db.anims[name] = { duration: up[8] | up[9] << 8 | up[10] << 16 | up[11] << 24, loop: !!(up[4] & 1), size: up.length };
          s.anim = name; s.look = null; s.power = true; live = false; break;
        case "anim.list":
          out.items = Object.keys(db.anims).map(function (n) { return Object.assign({ name: n }, db.anims[n]); });
          dirty = false; break;
        case "anim.play":
          if (!db.anims[m.name]) { fail("Not on the controller"); break; }
          s.anim = m.name; s.look = null; s.power = true; live = false; break;
        case "anim.delete":
          if (!db.anims[m.name]) { fail("Not on the controller"); break; }
          delete db.anims[m.name]; if (s.anim === m.name) s.anim = ""; break;
        case "live.stop": live = false; break;
        default: fail("Unknown command");
      }
      if (dirty) localStorage.setItem(KEY, JSON.stringify(db));
      reply(out);
      if (dirty) push(db);
    }
    function push(db) { reply(Object.assign({ ev: "state" }, db.state, { live: live })); }
    return conn.hello();
  }

  return {
    animToBlob: animToBlob, cleanName: cleanName,
    connectUSB: connectUSB, connectBLE: connectBLE, connectDemo: connectDemo,
    // Closing the browser's device picker is not an error worth showing.
    cancelled: function (e) { return e && e.name === "NotFoundError"; }
  };
})();
