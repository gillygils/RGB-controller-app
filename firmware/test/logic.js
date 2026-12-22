// Controller logic, no browser: node test/logic.js
const assert = require("assert"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const { build, Host, tmp, loadRGB, root } = require("./host.js");
const RGB = loadRGB(), bin = build();

// Sends commands the way controller.js does and waits for the answers.
function client(h, link = 0) {
  let id = 1, buf = ""; const wait = {}, events = [];
  const prev = h.onSend;
  h.onSend = (l, d) => {
    prev(l, d);
    if (l !== link) return;
    const lines = (buf + d).split("\n"); buf = lines.pop();
    lines.forEach(x => { const m = JSON.parse(x); if (m.id) { if (wait[m.id]) wait[m.id](m); delete wait[m.id]; } else events.push(m); });
  };
  const c = (cmd, a) => new Promise(r => { const n = id++; wait[n] = r; h.rx(link, JSON.stringify({ id: n, cmd, ...a }) + "\n"); });
  c.events = events;
  c.upload = async (bytes, crc) => {
    const table = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
    let r = await c("up.begin", { size: bytes.length, crc: crc ?? table(bytes) });
    for (let o = 0; r.ok && o < bytes.length; o += 384) r = await c("up.data", { off: o, d: Buffer.from(bytes.subarray(o, o + 384)).toString("base64") });
    return r.ok ? c("up.end", { play: true }) : r;
  };
  return c;
}
const rnd = n => Math.floor(Math.random() * n);
const hex = () => "#" + crypto.randomBytes(3).toString("hex");
const OFF = "000000";

function project(leds, blocks, duration = 3000, loop = true, effects = false) {
  const p = { version: 4, name: "Rand " + rnd(1e6), loop, duration, layout: { leds: [] }, blocks: [] };
  const addr = [...Array(leds).keys()].sort(() => Math.random() - .5);      // scrambled wiring
  for (let i = 0; i < leds; i++) p.layout.leds.push({ id: i + 5, x: i % 11, y: rnd(40), address: addr[i] });
  const types = ["hold", "linear", "easeInOut", "easeIn", "easeOut"];
  for (let b = 0; b < blocks; b++) {
    const colors = {}, same = hex();
    const effect = effects && b % 3 < 2 ? { type: RGB.FX.TYPES[(effects + b) % 10].id, order: RGB.FX.ORDERS[rnd(8)].id, size: rnd(101), cycle: 20 + rnd(2000), fit: rnd(4) === 0 } : undefined;
    p.layout.leds.forEach(l => { if (rnd(3)) colors[l.id] = rnd(2) ? same : hex(); });
    p.blocks.push({ name: "b" + b, start: rnd(duration), length: 50 + rnd(1500), inType: types[rnd(5)], inDur: rnd(900), outType: types[rnd(5)], outDur: rnd(900), colors, effect });
    if (effect) Object.assign(p.blocks[b], { start: rnd(300), length: 1500 + rnd(1500) });
  }
  return p;
}
const base = { drl: { style: "off" }, startup: "none" };
async function fresh(dir = tmp()) {
  const h = new Host(bin, dir), c = client(h);
  await c("driving", base); h.tick(100);
  return { h, c, dir };
}
async function finish(h) { const code = await h.stop(); assert.strictEqual(code, 0, h.err); }

const tests = {
  async "saved animation looks the same as the Studio canvas"() {
    // The Studio's own drawing code, lifted out of editor.js.
    const src = fs.readFileSync(path.join(root, "editor/editor.js"), "utf8");
    const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert(i > 0 && j > i, a); return src.slice(i, j); };
    const studio = new Function("S", "FX", cut("  var EASE = {", "  function dist(") + cut("  function blockAlpha(", "  // ══") + "return getLedColor;");
    const { h, c } = await fresh();
    let worst = 0, checked = 0, differs = 0, bright = 0;
    for (let round = 0; round < 40; round++) {
      const p = round < 15 ? project(60, 1 + rnd(8)) : project(60, 1 + round % 4, 3000, true, round);
      const S = { blocks: p.blocks, playhead: 0, leds: Object.fromEntries(p.layout.leds.map(l => [l.id, l])) }, color = studio(S, RGB.FX);
      const r = await c.upload(RGB.animToBlob(p).bytes);
      assert(r.ok, r.err);
      let t = 0;
      for (let k = 0; k < 25; k++) {
        const step = 4 * (1 + rnd(200)); h.tick(step); t += step;
        S.playhead = t % p.duration;
        const got = (await h.dump()).leds;
        p.layout.leds.forEach(l => {
          const want = color(l.id);
          for (let q = 0; q < 3; q++) {
            const d = Math.abs(parseInt(want.substr(1 + q * 2, 2), 16) - parseInt(got[l.address].substr(q * 2, 2), 16));
            worst = Math.max(worst, d); checked++; if (d) differs++; if (got[l.address] !== OFF) bright++;
          }
        });
      }
      await c("anim.delete", { name: p.name });
    }
    assert(worst <= 1, "off by " + worst); assert(bright > checked / 4, "mostly dark, proves little");
    await finish(h);
    return `${checked} values, worst difference ${worst} of 255 (${differs} off by one, ${Math.round(bright / checked * 100)}% lit)`;
  },

  async "power cycle: settings and the playing animation come back"() {
    const { h, c, dir } = await fresh();
    const p = project(20, 3); p.name = "Ünïcode ✨ show";
    assert((await c.upload(RGB.animToBlob(p).bytes)).ok);
    await c("set", { brightness: 33 }); await c("config", { leds: 144, maxMa: 9000, rgbw: true });
    h.tick(2000); await finish(h);
    const h2 = new Host(bin, dir), c2 = client(h2), m = await c2("hello");
    assert.strictEqual(m.state.anim, "Ünïcode ✨ show");
    assert.deepStrictEqual([m.state.brightness, m.state.leds, m.state.maxMa, m.state.rgbw, m.state.driving.drl.style], [33, 144, 9000, true, "off"]);
    assert.strictEqual((await c2("anim.list")).items.length, 1);
    assert((await c2("anim.delete", { name: p.name })).ok);
    assert.strictEqual((await c2("anim.list")).items.length, 0);
    assert.strictEqual((await c2("hello")).state.anim, "");
    await finish(h2);
  },

  async "storage limit, and saving over an existing name"() {
    const { h, c } = await fresh();
    const p = project(5, 1);
    for (let i = 0; i < 32; i++) { p.name = "Show " + i; assert((await c.upload(RGB.animToBlob(p).bytes)).ok); }
    assert((await c.upload(RGB.animToBlob(p).bytes)).ok, "same name again");
    p.name = "One more"; assert(/full/.test((await c.upload(RGB.animToBlob(p).bytes)).err));
    assert.strictEqual((await c("anim.list")).items.length, 32);
    await finish(h);
  },

  async "play-once animation ends and hands back"() {
    const { h, c } = await fresh();
    const p = project(10, 1, 1000, false);
    assert((await c.upload(RGB.animToBlob(p).bytes)).ok);
    h.tick(900); assert.strictEqual((await c("hello")).state.anim, p.name);
    h.tick(200); assert.strictEqual((await c("hello")).state.anim, "");
    await finish(h);
  },

  async "car signals win over everything"() {
    const { h, c } = await fresh();
    const red = d => d.leds.every(x => x === "ff0000");
    await c("driving", { brake: { flash: false } });
    const modes = {
      scene: () => c("set", { scene: 1 }),
      custom: () => c.upload(RGB.animToBlob(project(60, 4)).bytes),
      live: async () => h.rx(0, "F" + Buffer.alloc(360, 9).toString("base64") + "\n"),
    };
    for (const m in modes) {
      await modes[m](); h.tick(40);
      assert(!red(await h.dump()), m);
      h.car(0, 0, 1); h.tick(60); assert(red(await h.dump()), "brake over " + m);
      h.car(0, 0, 0); h.tick(60); assert(!red(await h.dump()), m + " returns");
    }
    await c("set", { scene: 0 });
    // Brake flash: three flashes, then solid.
    await c("driving", { brake: { flash: true } });
    h.car(0, 0, 1); let prev = false, rises = 0;
    for (let i = 0; i < 100; i++) { h.tick(4); const on = red(await h.dump()); if (on && !prev) rises++; prev = on; }
    assert.strictEqual(rises, 4, "3 flashes then solid"); assert(prev);
    // Turn signal still shows while braking.
    h.car(1, 0, 1); h.tick(450); const d = (await h.dump()).leds;
    assert(d.slice(0, 60).includes("ff8800") && d.slice(60).every(x => x === "ff0000"), "left amber, right red");
    // Brake during the startup animation.
    await finish(h);
    const h2 = new Host(bin, tmp()); h2.car(0, 0, 1); h2.tick(600); assert(red(await h2.dump()), "brake during startup"); await finish(h2);
  },

  async "blinkers"() {
    const { h, c } = await fresh();
    await c("driving", { blinker: { style: "standard", oneTouch: true, cycles: 3 } });
    const lit = async () => { const d = (await h.dump()).leds; return [d[0] !== OFF, d[119] !== OFF]; };
    async function run(ms, each) { const n = [0, 0]; let p = [false, false], last = 0; for (let t = 0; t < ms; t += 20) { if (each) each(t); h.tick(20); const l = await lit(); l.forEach((v, i) => { if (v && !p[i]) n[i]++; if (v) last = t; }); p = l; } return { n, last }; }
    let r = await run(3000, t => h.car(t < 120, 0, 0)); assert.deepStrictEqual(r.n, [3, 0], "a tap gives 3");
    // Car flasher holding the stalk: 90/min pulses for 6s must never drop out.
    let gap = 0, dark = 0;
    for (let t = 0; t < 6000; t += 20) { h.car(t % 667 < 333, 0, 0); h.tick(20); if ((await lit())[0]) dark = 0; else if (t > 200) gap = Math.max(gap, dark += 20); }
    h.car(0, 0, 0); assert(gap <= 300, "gap " + gap);
    r = await run(2500); assert(r.last < 1600, "stops after release, " + r.last);
    r = await run(3000, t => h.car(t < 120, t < 120, 0)); assert.deepStrictEqual(r.n, [3, 3], "hazards both sides");
    r = await run(3000, t => h.car(t < 100, t > 600 && t < 700, 0)); assert(r.n[0] < 3 && r.n[1] === 3, "other direction cancels " + r.n);
    await c("driving", { blinker: { oneTouch: false } });
    r = await run(1500, t => h.car(0, t < 700, 0)); assert(r.last <= 760, "follows the wire");
    // Contact bounce shorter than the debounce does nothing.
    r = await run(500, t => h.car(t % 40 === 0, 0, 0)); assert.deepStrictEqual(r.n, [0, 0]);
    await finish(h);
  },

  async "live frames: shown, then released"() {
    const { h, c } = await fresh();
    await c("set", { scene: 13, color: "#112233" });
    h.rx(0, "F" + Buffer.from([1, 2, 3, 4, 5, 6]).toString("base64") + "\n"); h.tick(20);
    let d = await h.dump(); assert.deepStrictEqual(d.leds.slice(0, 3), ["010203", "040506", OFF]);
    h.tick(3200); d = await h.dump(); assert(d.leds.every(x => x === "112233"), "times out to the scene");
    h.rx(3, "F" + Buffer.alloc(360, 7).toString("base64") + "\n"); h.tick(20); assert.strictEqual((await h.dump()).leds[0], "070707");
    h.cmd("X 3"); h.tick(20); assert.strictEqual((await h.dump()).leds[0], "112233", "disconnect releases");
    await finish(h);
  },

  async "every scene at odd strip lengths"() {
    const { h, c } = await fresh();
    for (const leds of [300, 1, 2, 3, 120, 7, 300]) {
      await c("config", { leds });
      for (let s = 0; s <= 13; s++) for (const speed of [1, 10]) {
        assert((await c("set", { scene: s, speed })).ok);
        h.tick(400); assert.strictEqual((await h.dump()).leds.length, leds);
      }
      h.car(1, 1, 1); h.tick(200); h.car(0, 0, 0); h.tick(100);
    }
    await finish(h);
  },

  async "bad input is refused, never fatal"() {
    const { h, c } = await fresh();
    const good = RGB.animToBlob(project(40, 5, 3000, true, 3)).bytes;
    assert(!(await c.upload(good, 1)).ok, "wrong checksum");
    assert(!(await c("up.begin", { size: 1e6, crc: 0 })).ok);
    assert(!(await c("up.data", { off: 0, d: "AAAA" })).ok);
    assert(!(await c("anim.play", { name: "nope" })).ok);
    assert(!(await c("set", { scene: 99 })).ok);
    assert(!(await c("wat")).ok);
    let accepted = 0;
    for (let i = 0; i < 400; i++) {        // damaged animations with a matching checksum
      let b = Uint8Array.from(good);
      for (let k = 0; k <= rnd(4); k++) b[rnd(rnd(2) ? 60 : b.length)] = rnd(256);
      for (let k = 12; k < 12 + good[5]; k++) b[k] &= 127;     // keep the name text, so it can be deleted again
      if (rnd(3) === 0) b = b.slice(0, rnd(b.length));
      if (b.length && (await c.upload(b)).ok) { accepted++; h.tick(200); }
      if (i % 20 === 19) for (const a of (await c("anim.list")).items) await c("anim.delete", { name: a.name });
    }
    for (let i = 0; i < 300; i++) h.rx(rnd(5), crypto.randomBytes(rnd(300)));
    h.rx(0, "\n{" + "x".repeat(20000) + "\nF" + "A".repeat(9000) + "\nF!!!\n{\"id\":1}\n{\"cmd\":5}\n[]\n");
    assert((await c("hello")).ok, "still alive");
    await finish(h);
    return accepted + " of 400 damaged files still made sense and played safely";
  },

  async "two cars in sync settle on the latest change"() {
    const a = await fresh(), b = await fresh();
    const step = async n => { for (let i = 0; i < n; i++) { a.h.tick(100); b.h.tick(100); await a.h.dump(); await b.h.dump(); } };
    a.h.onSync = p => b.h.cmd("Y " + p); b.h.onSync = p => a.h.cmd("Y " + p);
    await a.c("sync", { on: true, code: 123456 }); await b.c("sync", { on: true, code: 123456 });
    const scenes = async () => [(await a.c("hello")).state.scene, (await b.c("hello")).state.scene];
    await a.c("set", { scene: 4 }); await step(12); assert.deepStrictEqual(await scenes(), [4, 4]);
    await b.c("set", { scene: 9 }); await step(12); assert.deepStrictEqual(await scenes(), [9, 9]);
    await a.c("set", { scene: 2 }); await b.c("set", { scene: 7 }); await step(12);      // both at once
    const s = await scenes(); assert.strictEqual(s[0], s[1]); await step(12); assert.deepStrictEqual(await scenes(), s, "no ping-pong");
    await b.c("sync", { code: 999999 }); await b.c("set", { scene: 3 }); await step(12); assert.notStrictEqual((await scenes())[0], 3, "other codes ignored");
    await finish(a.h); await finish(b.h);
  },
};

(async () => {
  const results = await Promise.all(Object.entries(tests).map(async ([name, fn]) => {
    try { const note = await fn(); if (process.env.V) console.error("done", name); return ["ok  ", name + (note ? "  (" + note + ")" : "")]; }
    catch (e) { return ["FAIL", name + "\n     " + e.stack.split("\n").slice(0, 6).join("\n     ")]; }
  }));
  finished = true;
  results.forEach(r => console.log(r.join(" ")));
  process.exit(results.some(r => r[0] === "FAIL") ? 1 : 0);
})();
let finished = false;
process.on("exit", () => { if (!finished) { console.error("FAIL: a test never finished"); process.exitCode = 1; } });
process.on("unhandledRejection", e => { console.error(e); process.exit(1); });
