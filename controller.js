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
        if (m.ev === "state") { delete m.ev; self.state = m; emit("state", m); outputs(); return; }
        var p = pending[m.id];
        if (!p) return;
        delete pending[m.id];
        clearTimeout(p.timer);
        if (m.ok) p.resolve(m); else p.reject(new Error(m.err || "The controller said no"));
      });
    };

    // The outputs (LED connectors). They are not in every state message; its
    // outRev says when to ask again. Firmware before 1.6 has just one.
    self.outputs = [];
    var outRev = null, asking = false;
    function outputs() {
      var s = self.state, had;
      if (s.outRev === undefined) {
        self.outputs = [{ leds: s.leds, type: s.rgbw ? "rgbw" : s.volts === 12 ? "rgb12" : "rgb", order: s.order || "GRB", side: "none", flip: false, jobs: 0, name: "" }];
        return Promise.resolve();
      }
      if (asking || s.outRev === outRev) return Promise.resolve();
      asking = true; had = s.outRev;
      return self.request("out.list").then(function (m) {
        self.outputs = m.items; outRev = m.rev === undefined ? had : m.rev;
        asking = false;
        emit("outputs", m.items);
        if (self.state.outRev !== outRev) return outputs();
      }, function () { asking = false; });
    }
    // Changes settings of output n (0-7) right away here, and on the controller.
    self.setOutput = function (n, change) {
      Object.assign(self.outputs[n], change);
      if (self.info.outputs) { self.latest("out.set", Object.assign({ n: n }, change)); return; }
      var c = {};
      if ("leds" in change) c.leds = change.leds;
      if ("order" in change) c.order = change.order;
      if ("type" in change) { c.rgbw = change.type === "rgbw"; c.volts = change.type === "rgb12" ? 12 : 5; }
      self.latest("config", c);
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
      var part = args.out !== undefined ? ":" + args.out : args.n !== undefined ? ":" + args.n : "", key = cmd + part;
      Object.keys(latest).forEach(function (k) {
        if (k.indexOf("look") === 0 && (cmd === "stop" && (!part || k === "look" + part) || args.power === false)) latest[k].next = null;
      });
      var slot = latest[key];
      if (slot) { slot.next = Object.assign(slot.next || {}, args); return; }
      slot = latest[key] = { next: null };
      (function go(a) {
        self.request(cmd, a).catch(function (e) { emit("problem", e); }).then(function () {
          if (slot.next && self.open) { var n = slot.next; slot.next = null; go(n); }
          else delete latest[key];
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
    // Or keeps it as one of the car's signals: "blinker", "brake", "tail", "startup"
    // or "back" (how the daytime light returns). That doesn't choose it, `driving` does.
    self.upload = async function (blob, progress, signal) {
      if (self.info && blob.bytes.length > self.info.maxAnim) throw new Error("This animation is too big for the controller (" + Math.ceil(blob.bytes.length / 1024) + " KB, the limit is " + Math.floor(self.info.maxAnim / 1024) + " KB). Shorten its video clips or use fewer frames per second.");
      if (self.info && blob.format > (self.info.anim || 1)) throw new Error("This animation uses " + (blob.format > 2 ? "video" : "effects") + ", which this controller's firmware can't play yet. Update the firmware first.");
      if (signal && !(self.info && self.info.signals)) throw new Error("Update the controller's firmware to use your own signals.");
      if (signal && blob.bytes.length > self.info.maxSignal) throw new Error("This design is too big for a signal (" + Math.ceil(blob.bytes.length / 1024) + " KB, the limit is " + Math.floor(self.info.maxSignal / 1024) + " KB). Shorten it or use fewer frames per second.");
      var STEP = 384, begin = { size: blob.bytes.length, crc: crc32(blob.bytes) };
      if (signal) begin.signal = signal;
      await self.request("up.begin", begin);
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
          await outputs();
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
    var KEY = "rgb-demo-5";
    function fresh() {
      var outs = [];
      for (var i = 0; i < 8; i++) outs.push({ leds: i ? 0 : 120, type: "rgb", order: "GRB", side: "none", flip: false, jobs: 0, name: "", spot: 128, boost: false });
      return { anims: {}, outs: outs, state: {
        power: true, show: false, brightness: 80, speed: 5, look: null, anim: "", live: false, leds: 120, maxMa: 500, maxMa12: 500, outRev: 1,
        sync: { on: false, code: 0, pos: 1, mode: 0, flip: false, convoy: false, placed: false, joins: 0, car: "", lead: false, leader: "", mates: [] },
        driving: { startup: "sequential", startupMine: "", back: { style: "off", mine: "" }, tail: { style: "off", level: 50, mine: "" }, drl: { style: "off", color: "#ffffff" },
          blinker: { style: "sequential", oneTouch: true, cycles: 3, color: "#ff8800", rear: "amber", mine: "" },
          brake: { style: "flash", flash: true, color: "#ff0000", mine: "" } } } };
    }
    function load() { try { return JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch (e) { return fresh(); } }
    var up = null, upSignal, text = "", live = false;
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
      function together() { db.outs.forEach(function (o) { if (o.look) { delete o.look; s.outRev++; } }); }
      function fail(e) { out.ok = false; out.err = e; dirty = false; }
      switch (m.cmd) {
        case "hello":
          Object.assign(out, { name: "Demo controller", fw: "demo", proto: 2, anim: 3, looks: LOOKS.COUNT, outputs: 8, jobs: 63, cars: true, signals: true, spots: true, boost: true, maxSignal: 8192, maxLeds: 800, maxAnim: 49152, packet: 512, state: s });
          dirty = false; break;
        case "set":
          ["brightness", "speed", "power", "show"].forEach(function (k) { if (k in m) s[k] = m[k]; });
          if (!s.power) live = false;
          break;
        case "look":
          s.power = true; live = false;
          if (m.out !== undefined) { db.outs[m.out].look = { name: m.name, colors: m.colors }; db.outs[m.out].speed = m.speed || 5; s.outRev++; break; }
          s.look = { name: m.name, colors: m.colors }; s.anim = ""; together(); break;
        case "stop":
          if (m.out !== undefined) { delete db.outs[m.out].look; s.outRev++; break; }
          s.look = null; s.anim = ""; live = false; together(); break;
        case "out.list": out.items = db.outs; out.rev = s.outRev; dirty = false; break;
        case "out.find": dirty = false; break;
        case "out.set":
          ["leds", "type", "order", "side", "flip", "jobs", "name", "spot", "boost"].forEach(function (k) { if (k in m) db.outs[m.n][k] = m[k]; });
          s.leds = db.outs.reduce(function (n, o) { return n + o.leds; }, 0);
          s.sync.placed = db.outs.some(function (o) { return o.leds && o.side !== "none"; });
          s.outRev++; break;
        case "driving":
          ["startup", "drl", "blinker", "brake", "tail", "back"].forEach(function (k) {
            if (!(k in m)) return;
            if (typeof m[k] === "string") s.driving[k] = m[k]; else s.driving[k] = Object.assign({}, s.driving[k], m[k]);
          });
          break;
        case "config": ["maxMa", "maxMa12"].forEach(function (k) { if (k in m) s[k] = m[k]; }); break;
        case "sync":
          ["on", "code", "pos", "mode", "flip", "convoy", "car", "lead"].forEach(function (k) { if (k in m) s.sync[k] = m[k]; });
          s.sync.mates = s.sync.on && s.sync.code ? [{ name: "Demo friend", pos: 2, leds: 120, car: "nissan-skyline-gt-r-r34,1648b8,six,80522a," }] : [];
          break;
        case "up.begin": up = []; upSignal = m.signal; dirty = false; break;
        case "up.data": fromB64(m.d).forEach(function (b) { up.push(b); }); dirty = false; break;
        case "up.end":
          var name = new TextDecoder().decode(Uint8Array.from(up.slice(12, 12 + up[5])));
          if (upSignal === "startup") { s.driving.startupMine = name; break; }
          if (upSignal) { s.driving[upSignal] = Object.assign({}, s.driving[upSignal], { mine: name }); break; }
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
      // With friends only underglow and lights that are nothing but a daytime light play along.
      s.sync.joins = !s.sync.on || !s.sync.code ? 0 : db.outs.reduce(function (n, o) { return n + (s.show || o.jobs & 40 && !(o.jobs & 23) ? o.leds : 0); }, 0);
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
