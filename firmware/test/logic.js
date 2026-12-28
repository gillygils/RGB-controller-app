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
const L = RGB.LOOKS, play = (c, name, colors) => c("look", L.pack(L.find(name), colors));
const base = { drl: { style: "off" }, startup: "none" };
async function fresh(dir = tmp(), id) {
  const h = new Host(bin, dir, id), c = client(h);
  await c("driving", base); await c("set", { brightness: 100 }); h.tick(100);
  return { h, c, dir };
}
async function finish(h) { const code = await h.stop(); assert.strictEqual(code, 0, h.err); }

const tests = {
  async "saved animation looks the same as the Studio canvas"() {
    // The Studio's own drawing code, lifted out of editor.js.
    const src = fs.readFileSync(path.join(root, "editor/editor.js"), "utf8");
    const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert(i > 0 && j > i, a); return src.slice(i, j); };
    const studio = new Function("S", "FX", "Video", cut("  var EASE = {", "  function dist(") + cut("  function blockAlpha(", "  // ══") + "return getLedColor;");
    const { h, c } = await fresh();
    let worst = 0, checked = 0, differs = 0, bright = 0;
    for (let round = 0; round < 40; round++) {
      const p = round < 15 ? project(60, 1 + rnd(8)) : project(60, 1 + round % 4, 3000, true, round);
      const S = { blocks: p.blocks, playhead: 0, leds: Object.fromEntries(p.layout.leds.map(l => [l.id, l])) }, color = studio(S, RGB.FX, { active: () => false });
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
    await c("set", { brightness: 33 }); await c("config", { leds: 144, maxMa: 9000, maxMa12: 7000, rgbw: false, volts: 12, order: "RGB" });
    h.tick(2000); await finish(h);
    const h2 = new Host(bin, dir), c2 = client(h2), m = await c2("hello");
    assert.strictEqual(m.state.anim, "Ünïcode ✨ show");
    assert.deepStrictEqual([m.state.brightness, m.state.leds, m.state.maxMa, m.state.maxMa12, m.state.rgbw, m.state.volts, m.state.order, m.state.driving.drl.style], [33, 144, 9000, 7000, false, 12, "RGB", "off"]);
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
      scene: () => play(c, "Rainbow Wave"),
      custom: () => c.upload(RGB.animToBlob(project(60, 4)).bytes),
      live: async () => h.rx(0, "F" + Buffer.alloc(360, 9).toString("base64") + "\n"),
    };
    for (const m in modes) {
      await modes[m](); h.tick(40);
      assert(!red(await h.dump()), m);
      h.car(0, 0, 1); h.tick(60); assert(red(await h.dump()), "brake over " + m);
      h.car(0, 0, 0); h.tick(60); assert(!red(await h.dump()), m + " returns");
    }
    await c("stop");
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
    await play(c, "Solid Color", ["#112233"]);
    h.rx(0, "F" + Buffer.from([1, 2, 3, 4, 5, 6]).toString("base64") + "\n"); h.tick(20);
    let d = await h.dump(); assert.deepStrictEqual(d.leds.slice(0, 3), ["010203", "040506", OFF]);
    h.tick(3200); d = await h.dump(); assert(d.leds.every(x => x === "112233"), "times out to the scene");
    h.rx(3, "F" + Buffer.alloc(360, 7).toString("base64") + "\n"); h.tick(20); assert.strictEqual((await h.dump()).leds[0], "070707");
    h.cmd("X 3"); h.tick(20); assert.strictEqual((await h.dump()).leds[0], "112233", "disconnect releases");
    await finish(h);
  },

  async "every scene: same picture in the app and on the LEDs"() {
    const { h, c } = await fresh();
    let checked = 0, worst = 0;
    const speeds = [[5, 100], [10, 300], [1, 25]];
    for (const leds of [65, 1, 2, 300]) {
      await c("config", { leds });
      for (const [i, s] of L.SCENES.entries()) {
        const [speed, rate] = speeds[leds === 65 ? i % 3 : 0], level = rnd(65536);
        await c("set", { speed }); h.cmd("M " + level);
        assert((await play(c, s.name)).ok, s.name);
        const draw = L.sampler(s); let t = 0;
        // The clock starts when the scene does; steps of 400ms keep whole numbers.
        for (let k = 0; k < (leds === 65 ? 12 : 3); k++) {
          const step = 400 * (1 + rnd(8)); h.tick(step); t += step * rate / 100;
          const got = (await h.dump()).leds;
          for (let n = 0; n < leds; n++) {
            const want = draw(n, leds, t, level);
            for (let q = 0; q < 3; q++) { const d = Math.abs(want[q] - parseInt(got[n].substr(q * 2, 2), 16)); checked++; if (d > worst) worst = d; if (d > 1) throw new Error(`${s.name}: LED ${n}/${leds} at ${t}ms wants ${want}, got ${got[n]}`); }
          }
        }
      }
      h.car(1, 1, 1); h.tick(200); h.car(0, 0, 0); h.tick(2000);
    }
    await finish(h);
    return `${L.SCENES.length} scenes, ${checked} values, worst difference ${worst}`;
  },

  async "recoloring a scene keeps it running; stop and off"() {
    const { h, c, dir } = await fresh();
    const dark = d => d.leds.every(x => x === OFF);
    await play(c, "Red Hunter"); h.tick(700);
    await play(c, "Red Hunter", ["#00ff00", "#000018"]); h.tick(4);
    const want = L.sampler({ ...L.find("Red Hunter"), colors: ["#00ff00", "#000018"] });
    assert.strictEqual((await h.dump()).leds[30], want(30, 120, 704).map(v => v.toString(16).padStart(2, "0")).join(""), "did not restart");
    assert.deepStrictEqual((await c("hello")).state.look, { name: "Red Hunter", colors: ["#00ff00", "#000018"] });
    await c("set", { power: false }); h.tick(20); assert(dark(await h.dump()), "off is dark");
    h.rx(0, "F" + Buffer.alloc(360, 9).toString("base64") + "\n"); h.tick(20); assert(dark(await h.dump()), "off beats live preview");
    h.car(0, 0, 1); h.tick(500); assert((await h.dump()).leds.every(x => x === "ff0000"), "brake still works while off"); h.car(0, 0, 0); h.tick(60);
    h.tick(2000); await finish(h);
    const h2 = new Host(bin, dir), c2 = client(h2); h2.tick(3000);
    assert.strictEqual((await c2("hello")).state.power, false); assert(dark(await h2.dump()), "still off after a power cycle");
    await c2("set", { power: true }); h2.tick(20); assert(!dark(await h2.dump()), "scene is back");
    await c2("stop"); assert.strictEqual((await c2("hello")).state.look, null);
    await c2("set", { power: false }); await play(c2, "Fire"); assert.strictEqual((await c2("hello")).state.power, true, "playing something turns it on");
    for (const bad of [{ fx: 99 }, { colors: [] }, { colors: Array(7).fill("#ffffff") }, { colors: ["red"] }, { name: "" }, { name: "x".repeat(40) }, { size: 0 }, { cycle: 0 }])
      assert(!(await c2("look", { ...L.pack(L.find("Fire")), ...bad })).ok, JSON.stringify(bad));
    await finish(h2);
  },

  async "updating from firmware 1.2 keeps the settings"() {
    const dir = tmp(), old = Buffer.alloc(68);
    old[0] = 66; old[1] = 7;                                  // brightness, speed
    old.writeUInt16LE(65, 40); old.writeUInt16LE(1600, 42);   // LEDs, power limit
    old[52] = 1; old[53] = 0; old[57] = 0; old[58] = 1; old[59] = 3; old[63] = 1; old[67] = 1;   // startup, daytime lights still on, ..., RGBW
    fs.writeFileSync(path.join(dir, "settings"), old);
    const h = new Host(bin, dir), s = (await client(h)("hello")).state;
    assert.deepStrictEqual([s.brightness, s.speed, s.leds, s.maxMa, s.rgbw, s.driving.drl.style], [66, 7, 65, 1600, true, "off"]);
    assert.deepStrictEqual([s.power, s.volts, s.order, s.look], [true, 5, "GRB", null]);
    // Off after the update, but a later choice sticks.
    const c = client(h); h.tick(2500); assert((await h.dump()).leds.every(x => x === OFF), "dark with nothing playing");
    await c("driving", { drl: { style: "solid" } }); h.tick(2000); await finish(h);
    const h2 = new Host(bin, dir); assert.strictEqual((await client(h2)("hello")).state.driving.drl.style, "solid"); await finish(h2);
  },

  async "video clips"() {
    const { h, c } = await fresh();
    const p = project(10, 1), ids = p.layout.leds.map(l => l.id), palette = [...Array(200)].map(hex);
    const data = crypto.randomBytes(8 * 10).map(v => v % 200);
    p.blocks = [{ name: "clip", start: 100, length: 2000, inType: "hold", outType: "hold", inDur: 0, outDur: 0, colors: Object.fromEntries(ids.map(i => [i, "#ffffff"])), video: { ms: 50, frames: 8, leds: ids, palette, data: data.toString("base64") } },
      { name: "under", start: 0, length: 3000, inType: "hold", outType: "hold", inDur: 0, outDur: 0, colors: Object.fromEntries(ids.map(i => [i, "#010203"])) }];
    const good = RGB.animToBlob(p);
    assert.strictEqual(good.format, 3); assert((await c.upload(good.bytes)).ok);
    for (let t = 0, k = 0; k < 40; k++) {
      const got = (await h.dump()).leds, f = Math.floor((t - 100) / 50) % 8;
      p.layout.leds.forEach((l, i) => assert.strictEqual("#" + got[l.address], t >= 100 && t < 2100 ? palette[data[f * 10 + i]] : "#010203", "at " + t));
      h.tick(52); t += 52;
    }
    let ok = 0;
    for (let i = 0; i < 300; i++) {
      let b = Uint8Array.from(good.bytes);
      for (let k = 0; k < 2; k++) b[12 + b[5] + rnd(rnd(2) ? 60 : b.length - 40)] = rnd(256);
      if (rnd(4) === 0) b = b.slice(0, rnd(b.length));
      if (b.length && (await c.upload(b)).ok) { ok++; h.tick(150); }
    }
    await finish(h);
    return ok + " of 300 damaged clips still made sense and played safely";
  },

  async "bad input is refused, never fatal"() {
    const { h, c } = await fresh();
    const good = RGB.animToBlob(project(40, 5, 3000, true, 3)).bytes;
    assert(!(await c.upload(good, 1)).ok, "wrong checksum");
    assert(!(await c("up.begin", { size: 1e6, crc: 0 })).ok);
    assert(!(await c("up.data", { off: 0, d: "AAAA" })).ok);
    assert(!(await c("anim.play", { name: "nope" })).ok);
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

  async "side by side: one strip, mirror, turns, follow"() {
    // Three vehicles with different strips; the middle one is mounted backwards.
    const cars = [await fresh(tmp(), 0x30), await fresh(tmp(), 0x10), await fresh(tmp(), 0x20)], N = [30, 50, 20], sum = 3072;
    cars.forEach(c => c.h.onSync = p => cars.forEach(o => o !== c && o.h.cmd("Y " + p)));
    // Messages cross every 4ms, about what the radio and the main loop take.
    const step = async n => { for (let i = 0; i < n * 5; i++) { cars.forEach(c => c.h.tick(4)); await Promise.all(cars.map(c => c.h.dump())); } };
    for (const [i, c] of cars.entries()) {
      await c.c("config", { leds: N[i] });
      await c.c("sync", { on: true, code: 123456, pos: i + 1, flip: i === 1 }); await c.c("out.set", { n: 0, jobs: 32 });
    }
    await step(30);
    assert.deepStrictEqual((await cars[0].c("hello")).state.sync.mates.map(m => [m.name, m.pos, m.leds]).sort(), [["OCC-RGB-0010", 2, 50], ["OCC-RGB-0020", 3, 20]]);
    const look = L.find("Knight Rider"), draw = L.sampler(look);
    const shot = async () => { const f = []; for (const [i, c] of cars.entries()) { const l = (await c.h.dump()).leds; f.push(i === 1 ? l.reverse() : l); } return f; };
    const at = (i, n, t) => draw(i, n, t).map(v => v.toString(16).padStart(2, "0")).join("");
    // In a shared pattern every vehicle is 1024 long, whatever its LED count.
    let parts = N;
    const unit = (i, total) => { if (total % 1024) return i; let v = 0; while (i >= parts[v]) i -= parts[v++]; return v * 1024 + Math.floor(i * 1024 / parts[v]); };
    // Finds the moment (within reach of t) that best explains what a vehicle shows.
    const when = (leds, first, total, near) => { let best = [1e9, 0]; for (let t = near; t < near + look.cycle; t += 2) { let d = 0; leds.forEach((x, i) => d += Math.abs(parseInt(x.slice(0, 2), 16) - parseInt(at(unit(first + i, total), total, t).slice(0, 2), 16))); if (d < best[0]) best = [d, t]; } return best; };
    await play(cars[0].c, "Knight Rider"); await step(3); await cars[2].c("sync", { mode: 1 }); await step(80);
    for (const c of cars) assert.deepStrictEqual([(await c.c("hello")).state.sync.mode, (await c.c("hello")).state.look.name], [1, "Knight Rider"], "everyone agrees");
    let worst = 0; const visited = new Set();
    for (let k = 0; k < 90; k++) {
      await step(1);
      const f = (await shot()), all = f.flat(), [err, t] = when(all, 0, sum, 0);
      worst = Math.max(worst, err / 100);
      const peak = all.reduce((b, x, i) => parseInt(x.slice(0, 2), 16) > parseInt(all[b].slice(0, 2), 16) ? i : b, 0);
      visited.add(peak < 30 ? 1 : peak < 80 ? 2 : 3);
    }
    assert(worst < 6, "acts as one strip, average error " + worst.toFixed(1)); assert.strictEqual(visited.size, 3, "light visits every vehicle");
    // Mirror: the outer two match, end for end.
    await cars[1].c("sync", { mode: 2 }); await step(60);
    let f = await shot(); let e0 = when(f[0], 0, 30, 0), e2 = when(f[2].slice().reverse(), 0, 20, 0);
    assert(e0[0] < 20 && e2[0] < 20, "mirror " + [e0, e2]);
    // Turns: never two lit at once, and everyone gets one.
    await cars[1].c("sync", { mode: 3 }); await step(40); const had = new Set(); let both = 0;
    for (let k = 0; k < 300; k++) { await step(1); const lit = (await shot()).map(l => l.some(x => x !== OFF)); lit.forEach((v, i) => v && had.add(i)); if (lit.filter(Boolean).length > 1) both++; }
    assert.strictEqual(had.size, 3); assert(both <= 4, "overlap frames " + both);
    // One leaves: the others close the gap.
    await cars[2].c("set", { power: false }); await step(200);
    assert.strictEqual((await cars[0].c("hello")).state.sync.mates.length, 1);
    await cars[0].c("sync", { mode: 1 }); await step(60); f = await shot(); const gap = when(f[0].concat(f[1]), 0, 2048, 0);
    assert(gap[0] / 80 < 6, "two left act as one strip of 80");
    assert(!(await cars[0].c("sync", { mode: 9 })).ok);
    // Follow: each runs a set time behind the one before.
    await cars[2].c("set", { power: true }); await step(10); await cars[0].c("sync", { mode: 4 }); await step(60); f = await shot();
    const times = f.map((l, i) => when(l, 0, N[i], 0)); assert(times.every(t => t[0] < 60), "follow " + times);
    for (const c of cars) await finish(c.h);
    return "average error " + worst.toFixed(1) + " of 255 while sweeping";
  },

  async "8 outputs: own scenes, main scene around the rest"() {
    const { h, c, dir } = await fresh();
    const set = (n, o) => c("out.set", { n, ...o }), list = async () => (await c("out.list")).items;
    // Wired in no particular order: rear, front, left side, right side, and a spare.
    assert((await set(0, { leds: 20, side: "rear", name: "Tail" })).ok); await set(1, { leds: 30, side: "front", flip: true, type: "rgbw" });
    await set(2, { leds: 40, side: "left" }); await set(3, { leds: 40, side: "right", type: "rgb12", order: "RGB" }); await set(5, { leds: 10 });
    const items = await list(); assert.strictEqual(items.length, 8);
    assert.deepStrictEqual(items[3], { leds: 40, type: "rgb12", order: "RGB", side: "right", flip: false, jobs: 0, name: "", spot: 128, boost: false });
    assert.strictEqual((await c("hello")).state.leds, 140);
    const at = { 0: 0, 1: 20, 2: 50, 3: 90, 5: 130 }, part = (f, n) => f.slice(at[n], at[n] + items[n].leds);
    const lap = f => [...part(f, 1).slice().reverse(), ...part(f, 3), ...part(f, 0), ...part(f, 2), ...part(f, 5)];       // front, right, rear, left, spare
    const hexOf = v => v.map(x => x.toString(16).padStart(2, "0")).join(""), show = (name, n, t) => [...Array(n).keys()].map(i => hexOf(L.sampler(L.find(name))(i, n, t)));
    await play(c, "Rainbow Wave"); h.tick(1200);
    assert.deepStrictEqual(lap((await h.dump()).leds), show("Rainbow Wave", 140, 1200), "runs around the vehicle");
    // Two outputs with their own scene; the main one closes up over the others.
    await c("look", { ...L.pack(L.find("Fire")), out: 0 }); h.tick(100); await c("look", { ...L.pack(L.find("Red Hunter")), out: 5, speed: 10 }); h.tick(700);
    let f = (await h.dump()).leds;
    assert.deepStrictEqual(part(f, 0), show("Fire", 20, 800)); assert.deepStrictEqual(part(f, 5), show("Red Hunter", 10, 2100), "at its own speed");
    assert.deepStrictEqual([...part(f, 1).slice().reverse(), ...part(f, 3), ...part(f, 2)], show("Rainbow Wave", 110, 2000));
    assert.strictEqual((await list())[0].look.name, "Fire");
    assert(!(await c("look", { ...L.pack(L.find("Fire")), out: 6 })).ok, "unused output");
    await c("stop", { out: 0 }); h.tick(20); assert.notDeepStrictEqual(part((await h.dump()).leds, 0), show("Fire", 20, 820));
    // Kept through a power cycle, then a scene for everything clears it.
    h.tick(2000); await finish(h);
    const h2 = new Host(bin, dir), c2 = client(h2); h2.tick(100);
    let l2 = (await c2("out.list")).items; assert.deepStrictEqual([l2[0].name, l2[1].flip, l2[3].type, l2[5].look.name], ["Tail", true, "rgb12", "Red Hunter"]);
    await play(c2, "Ocean Wave"); l2 = (await c2("out.list")).items; assert(l2.every(o => !o.look), "all together again");
    // Find: that output blinks white, and only that one.
    await c2("stop"); await c2("out.find", { n: 3 }); h2.tick(40); f = (await h2.dump()).leds;
    assert(part(f, 3).every(x => x === "ffffff") && f.every((x, i) => i >= 90 && i < 130 || x === OFF)); h2.tick(3200); assert((await h2.dump()).leds.every(x => x === OFF));
    for (const bad of [{ n: 8 }, { n: -1 }, { n: 0, leds: 701 }, { n: 0, order: "XYZ" }, { n: 0, name: "x".repeat(17) }]) assert(!(await c2("out.set", bad)).ok, JSON.stringify(bad));
    for (const n of [0, 1, 2, 3]) await c2("out.set", { n, leds: 0 });
    assert(!(await c2("out.set", { n: 5, leds: 0 })).ok, "never none at all"); h2.tick(50); assert.strictEqual((await h2.dump()).leds.length, 10);
    await finish(h2);
  },

  async "blinkers, brake and daytime light on the outputs that have the job"() {
    const { h, c } = await fresh();
    // 1 rear bar: both blinkers and brake. 2 front left, 3 front right: blinker and daytime. 4 underglow: nothing.
    await c("out.set", { n: 0, leds: 40, side: "rear", jobs: 7 }); await c("out.set", { n: 1, leds: 10, side: "front", jobs: 9 });
    await c("out.set", { n: 2, leds: 10, side: "front", jobs: 10 }); await c("out.set", { n: 3, leds: 20, side: "left" });
    await c("driving", { brake: { flash: false }, blinker: { style: "sequential", oneTouch: false }, drl: { style: "off" } });
    const A = "ff8800", R = "ff0000", shot = async () => { const f = (await h.dump()).leds; return { rear: f.slice(0, 40), fl: f.slice(40, 50), fr: f.slice(50, 60), glow: f.slice(60) }; };
    const all = (l, x) => l.every(v => v === x);
    h.car(0, 0, 1); h.tick(60); let s = await shot(); assert(all(s.rear, R) && all(s.fl, OFF) && all(s.fr, OFF) && all(s.glow, OFF), "only the rear brakes");
    // Left while braking: rear runs right to left, so its second half is the left. It fills from the middle outwards.
    h.car(1, 0, 1); h.tick(150); s = await shot();
    assert(all(s.rear.slice(0, 20), R), "right half keeps braking"); const n = s.rear.slice(20).filter(x => x === A).length; assert(n > 3 && n < 20 && all(s.rear.slice(20, 20 + n), A), "middle outwards " + n);
    const m = s.fl.filter(x => x === A).length; assert(m > 1 && m < 10 && all(s.fl.slice(10 - m), A), "front left sweeps towards the outside"); assert(all(s.fr, OFF) && all(s.glow, OFF));
    h.car(0, 0, 0); h.tick(600); h.car(0, 1, 0); h.tick(150); s = await shot();
    const q = s.rear.slice(0, 20).filter(x => x === A).length; assert(q > 3 && q < 20 && all(s.rear.slice(20 - q, 20), A) && all(s.rear.slice(20), OFF), "right, mirrored");
    assert(s.fr[0] === A && s.fr[9] === OFF && all(s.fl, OFF)); h.car(0, 0, 0); h.tick(600);
    // Reverse: white on its own output, and under the brake on a shared one.
    await c("out.set", { n: 3, jobs: 16 }); await c("out.set", { n: 0, jobs: 23 });
    h.car(0, 0, 0, 1); h.tick(60); s = await shot(); assert(all(s.glow, "ffffff") && all(s.rear, "ffffff") && all(s.fl, OFF) && all(s.fr, OFF));
    h.car(0, 0, 1, 1); h.tick(60); s = await shot(); assert(all(s.glow, "ffffff") && all(s.rear, R)); h.car(0, 0, 0); h.tick(60);
    await c("out.set", { n: 3, jobs: 0 }); await c("out.set", { n: 0, jobs: 7 });
    // Daytime light: stays on its outputs while a scene plays on the others.
    await c("driving", { drl: { style: "solid" } }); h.tick(20); s = await shot(); assert(all(s.fl, "ffffff") && all(s.fr, "ffffff") && all(s.rear, OFF) && all(s.glow, OFF), "nothing playing");
    await play(c, "Solid Color", ["#010203"]); h.tick(20); s = await shot(); assert(all(s.fl, "ffffff") && all(s.rear, "010203") && all(s.glow, "010203"));
    await c("driving", { drl: { style: "off" } }); h.tick(20); assert(all((await shot()).fl, "010203"), "off: joins the scene");
    await finish(h);
  },

  async "our own blinker, brake, taillight, startup and switchback"() {
    let { h, c, dir } = await fresh(); const A = "ff8800", R = "ff0000", W = "ffffff", all = (l, x) => l.every(v => v === x), drv = async () => (await c("hello")).state.driving;
    const hi = await c("hello"); assert(hi.signals && hi.spots && hi.maxSignal === 8192); await c("config", { maxMa: 60000 });
    // [from ms, to ms, first address, last address, color]
    const blob = (ms, parts, name = "Mine", n = 40) => RGB.animToBlob({ version: 4, name, loop: true, duration: ms, layout: { leds: [...Array(n).keys()].map(i => ({ id: i, x: i, y: 0, address: i })) },
      blocks: parts.map(([s, e, a, b, col = "#ffffff"]) => ({ name: "b", start: s, length: e - s, inType: "hold", inDur: 0, outType: "hold", outDur: 0, colors: Object.fromEntries([...Array(b - a + 1).keys()].map(i => [a + i, col])) })) }).bytes;
    const put = async (signal, bytes) => { const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
      let r = await c("up.begin", { size: bytes.length, crc: crc(bytes), signal }); for (let o = 0; r.ok && o < bytes.length; o += 384) r = await c("up.data", { off: o, d: Buffer.from(bytes.subarray(o, o + 384)).toString("base64") }); return r.ok ? c("up.end", {}) : r; };
    const ok = async (...a) => { const r = await put(...a); assert(r.ok, r.err); }, no = async (why, ...a) => { const r = await put(...a); assert(!r.ok && why.test(r.err), JSON.stringify(r)); };
    // Tail bar 0-7 at the rear, headlights 8-13 left and 14-19 right, underglow 20-39.
    const outs = [[0, 8, "rear", 7], [1, 6, "front", 9], [2, 6, "front", 10], [3, 20, "none", 0]]; for (const [n, leds, side, jobs] of outs) assert((await c("out.set", { n, leds, side, jobs })).ok);
    const shot = async () => { const l = (await h.dump()).leds; return { tail: l.slice(0, 8), l: l.slice(8, 14), r: l.slice(14, 20), glow: l.slice(20) }; };
    // Refused, each for its own reason, and nothing is stored.
    const full = (ms, on) => blob(ms, [[0, on, 0, 19]]);
    await no(/0.5 and 1 second/, "blinker", full(400, 200)); await no(/0.5 and 1 second/, "blinker", full(1200, 600)); await no(/completely dark/, "blinker", full(600, 600)); await no(/half of its LEDs/, "blinker", blob(600, [[0, 300, 0, 13]]));
    await no(/half of its LEDs/, "blinker", blob(600, [[0, 300, 0, 19, "#404040"]])); await no(/0.4 seconds/, "brake", full(500, 500)); await no(/from the very start/, "brake", blob(300, [[50, 300, 0, 7]])); await no(/never be completely dark/, "tail", full(1000, 900));
    await no(/too old/, "horn", full(600, 300)); await no(/too big/, "blinker", new Uint8Array(9000)); assert.strictEqual((await drv()).blinker.mine, "");
    // Chosen without a file: the built-in one, never dark.
    await c("driving", { blinker: { style: "custom", oneTouch: true, cycles: 3 }, brake: { style: "custom" }, tail: { style: "custom" } });
    h.car(1, 0, 1); h.tick(480); let s = await shot(); assert(s.l.includes(A) && s.tail.includes(R)); h.car(0, 0, 0); h.tick(2500);
    s = await shot(); assert(all(s.tail, "5a0000") || s.tail[0].slice(2) === "0000" && parseInt(s.tail[0].slice(0, 2), 16) > 70, s.tail[0]);
    // The design's colors don't count, only how bright it is.
    await ok("blinker", blob(800, [[0, 200, 8, 10, "#0000ff"], [0, 200, 14, 16, "#0000ff"], [0, 200, 0, 7], [200, 400, 8, 19, "#00ff00"], [200, 400, 0, 7, "#808080"]], "Galaxie"));
    await ok("brake", blob(200, [[0, 100, 3, 4], [100, 200, 2, 5]], "Snap")); await ok("tail", blob(1000, [[0, 500, 0, 3], [500, 1000, 4, 7]], "Wave"));
    let d = await drv(); assert.deepStrictEqual([d.blinker.mine, d.brake.mine, d.tail.mine, d.blinker.style, d.brake.style, d.brake.flash, d.tail.style], ["Galaxie", "Snap", "Wave", "custom", "custom", false, "custom"]);
    assert.deepStrictEqual([(await c("anim.list")).items, (await c("hello")).state.anim], [[], ""], "not among the animations, nothing starts");
    h.car(1, 0, 0); h.tick(100); s = await shot(); assert.deepStrictEqual(s.l, [A, A, A, OFF, OFF, OFF]); assert(all(s.r, OFF) && s.tail.filter(x => x === A).length === 4, "half the tail bar");
    h.tick(200); s = await shot(); assert(all(s.l, A) && s.tail.filter(x => x === "804400" || x === "7f4300" || x === "804300").length === 4, s.tail.join()); h.car(0, 0, 0);
    // One touch: three whole runs of 800 ms.
    let n = 1, was = true; for (let t = 0; t < 4000; t += 20) { h.tick(20); const on = (await shot()).l[0] !== OFF; if (on && !was) n++; was = on; if (t > 2400 - 280) assert(!on); } assert.strictEqual(n, 3);
    // The car's flasher holding the stalk, then soon over.
    for (let t = 0; t < 4000; t += 20) { h.car(t % 667 < 333, 0, 0); h.tick(20); } h.car(0, 0, 0); let last = 0; for (let t = 0; t < 4000; t += 20) { h.tick(20); if ((await shot()).l[0] !== OFF) last = t; } assert(last < 2000, "over after " + last);
    // Hazards in step. Red at the rear when chosen, never in front.
    await c("driving", { blinker: { rear: "red" } }); h.car(1, 1, 0); h.tick(300); s = await shot(); assert(all(s.l, A) && all(s.r, A) && s.tail.every(x => /^[78].0000$/.test(x)), s.tail.join()); h.car(0, 0, 0); h.tick(3000); await c("driving", { blinker: { rear: "amber" } });
    // Brake: plays once, then solid. Blinker over it.
    h.car(0, 0, 1); h.tick(50); s = await shot(); assert.deepStrictEqual(s.tail.map(x => x === R), [0, 0, 0, 1, 1, 0, 0, 0].map(Boolean)); assert(all(s.l, OFF)); h.tick(100); assert.strictEqual((await shot()).tail.filter(x => x === R).length, 4); h.tick(100); assert(all((await shot()).tail, R));
    h.tick(3000); assert(all((await shot()).tail, R), "stays on"); h.car(1, 0, 1); h.tick(300); s = await shot(); assert(s.tail.filter(x => x === R).length === 4 && all(s.l, A)); h.car(0, 0, 0); h.tick(3000);
    // The taillight stays while a scene plays on the rest, dimmer than the brake; its own scene replaces it.
    await play(c, "Solid Blue"); h.tick(60); s = await shot(); assert(all(s.glow, "0000ff") && all(s.l, "0000ff") && s.tail.filter(x => x === OFF).length === 4 && s.tail.filter(x => x === "800000").length === 4, s.tail.join());
    await c("look", { ...L.pack(L.find("Solid Green")), out: 0 }); h.tick(20); assert(all((await shot()).tail, "00ff00")); h.car(0, 0, 1); h.tick(400); assert(all((await shot()).tail, R)); h.car(0, 0, 0); await c("stop", { out: 0 });
    await c("driving", { tail: { style: "off" } }); h.tick(60); assert(all((await shot()).tail, "0000ff"), "off: joins the scene"); await c("driving", { tail: { style: "custom" } }); await c("stop");
    // Switchback: the daytime light comes back our way, in front only.
    await ok("back", blob(600, [[0, 300, 8, 9], [0, 300, 14, 15], [300, 600, 8, 11], [300, 600, 14, 17]], "Return")); await c("driving", { drl: { style: "solid", color: "#ffffff" }, back: { style: "custom" } }); h.tick(60); assert(all((await shot()).l, W));
    h.car(1, 0, 0); h.tick(100); h.car(0, 0, 0); h.tick(500); s = await shot(); assert(all(s.l, OFF) && all(s.r, W), "dark between flashes, the other side stays"); h.tick(1900); const back = []; for (let t = 0; t < 900; t += 20) { h.tick(20); const k = (await shot()).l.filter(x => x === W).length; if (back.at(-1) !== k) back.push(k); } assert.deepStrictEqual(back.filter(x => x), [2, 4, 6]);
    // Without one-touch it waits until the car's flasher has really stopped.
    await c("driving", { blinker: { oneTouch: false } }); let early = 0; for (let t = 0; t < 4000; t += 20) { h.car(t % 667 < 333, 0, 0); h.tick(20); if (t > 60 && (await shot()).l.includes(W)) early++; } assert.strictEqual(early, 0); h.car(0, 0, 0); h.tick(1700); assert(all((await shot()).l, W)); await c("driving", { blinker: { oneTouch: true } });
    // Startup in its own colors; a refused one leaves the last in place.
    await ok("startup", blob(3000, [[0, 1500, 0, 39, "#123456"], [1500, 3000, 0, 39, "#ff00ff"]], "Hello")); await no(/10 seconds/, "startup", blob(20000, [[0, 9, 0, 1]])); await c("driving", { startup: "custom" }); assert.strictEqual((await drv()).startupMine, "Hello");
    // An ordinary animation is something else entirely.
    assert((await c.upload(blob(1000, [[0, 1000, 20, 39, "#00ff00"]], "Show"))).ok); assert.deepStrictEqual([(await drv()).blinker.mine, (await c("anim.list")).items.map(x => x.name)], ["Galaxie", ["Show"]]); await c("stop");
    // All of it survives a power cycle.
    h.tick(2500); await finish(h); h = new Host(bin, dir); c = client(h); h.tick(500); assert(all((await h.dump()).leds, "123456")); h.tick(1500); assert(all((await h.dump()).leds, "ff00ff")); h.car(0, 0, 1); h.tick(300); assert(all((await shot()).tail, R), "brake over the startup"); h.car(0, 0, 0); h.tick(1500);
    d = await drv(); assert.deepStrictEqual([d.startup, d.startupMine, d.blinker.mine, d.brake.mine, d.tail.mine, d.back.mine, d.back.style], ["custom", "Hello", "Galaxie", "Snap", "Wave", "Return", "custom"]);
    // Another LED count: they no longer fit, so the built-in ones, until it is put back.
    await c("out.set", { n: 1, leds: 7 }); d = await drv(); assert.deepStrictEqual([d.blinker.mine, d.brake.mine, d.tail.mine, d.startupMine, d.back.mine, d.blinker.style], ["", "", "", "", "", "custom"]); h.car(1, 0, 1); h.tick(490); const l = (await h.dump()).leds; assert(l.slice(0, 8).includes(R) && l.slice(8, 15).includes(A)); h.car(0, 0, 0); h.tick(2000);
    await c("out.set", { n: 1, leds: 6 }); assert.strictEqual((await drv()).blinker.mine, "Galaxie");
    // Apps from before: colors are fixed, and the brake switch still works.
    await c("driving", { blinker: { color: "#00ff00" }, brake: { flash: false, color: "#0000ff" } }); d = await drv(); assert.deepStrictEqual([d.blinker.color, d.brake.color, d.brake.style], ["#ff8800", "#ff0000", "custom"]); await c("driving", { brake: { flash: true } }); assert.strictEqual((await drv()).brake.style, "flash"); await c("driving", { brake: { flash: false } }); assert.strictEqual((await drv()).brake.style, "solid");
    await finish(h);
    // One strip without any jobs: halves, and the whole strip brakes.
    const o = await fresh(); c = o.c; h = o.h; await c("out.set", { n: 0, leds: 40 }); await ok("blinker", blob(600, [[0, 300, 0, 39]])); await c("driving", { blinker: { style: "custom" } }); h.car(1, 0, 0); h.tick(100); const p = (await h.dump()).leds; assert(all(p.slice(0, 20), A) && all(p.slice(20), OFF)); await finish(h);
  },
  async "two outputs on one side: the scene follows their place, not their number"() {
    const { h, c } = await fresh(); await c("out.set", { n: 0, leds: 10, side: "front", spot: 255 }); await c("out.set", { n: 1, leds: 10, side: "front", spot: 0 }); await c("out.set", { n: 2, leds: 10, side: "front" });
    assert.deepStrictEqual((await c("out.list")).items.slice(0, 4).map(x => x.spot), [255, 0, 128, 128]);
    // Which output the comet's head is on, one after the other.
    const run = async () => { const way = []; await play(c, "Comet"); for (let t = 0; t < 1000; t += 20) { h.tick(20); const l = (await h.dump()).leds.map(x => parseInt(x.slice(0, 2), 16) + parseInt(x.slice(2, 4), 16) + parseInt(x.slice(4), 16)), o = Math.floor(l.indexOf(Math.max(...l)) / 10); if (way.at(-1) !== o) way.push(o); } await c("stop"); return way.slice(0, 3); };
    assert.deepStrictEqual(await run(), [1, 2, 0]); await c("out.set", { n: 0, spot: 0 }); assert.deepStrictEqual(await run(), [0, 1, 2], "by number where the place is the same"); await finish(h);
  },
  async "signals keep their brightness, whatever the slider or the power limit says"() {
    const { h, c } = await fresh(); for (const [n, leds, jobs] of [[0, 10, 7], [1, 10, 9], [2, 100, 32], [3, 4, 16]]) await c("out.set", { n, leds, jobs });
    // What an LED really gets, 0-255.
    const eff = async () => { const d = await h.dump(), v = d.leds.map(x => Math.round(Math.max(...x.match(/../g).map(y => parseInt(y, 16))) * d.brightness / 100)); return { tail: v[0], front: v[10], glow: v[20], back: v[120] }; };
    const near = (a, b) => Math.abs(a - b) <= 2, is = async (o, why) => { const e = await eff(); for (const k in o) assert(near(e[k], o[k]), why + " " + JSON.stringify(e)); };
    await c("config", { maxMa: 60000 }); await c("driving", { tail: { style: "on" }, brake: { style: "solid" }, blinker: { style: "standard" } }); await play(c, "Solid Blue");
    for (const b of [100, 40, 10, 0]) {
      await c("set", { brightness: b }); h.tick(60); await is({ tail: 128, glow: 255 * b / 100, front: 255 * b / 100 }, "tail at " + b);
      h.car(0, 0, 1, 1); h.tick(60); await is({ tail: 255, glow: 255 * b / 100, back: 255 }, "brake and reverse at " + b); h.car(1, 0, 0); h.tick(100); await is({ front: 255, tail: 255 }, "blinker at " + b); h.car(0, 0, 0); h.tick(2500);
    }
    for (const [set, get] of [[20, 20], [80, 80], [95, 80], [0, 10]]) { await c("driving", { tail: { level: set } }); h.tick(20); assert.strictEqual((await c("hello")).state.driving.tail.level, get); await is({ tail: 255 * get / 100 }, "adjusted"); }
    await c("set", { power: false }); h.car(0, 0, 1); h.tick(60); await is({ tail: 255, glow: 0 }, "lights off"); await c("set", { power: true, brightness: 100 });
    // Not enough power for everything: the scene gives way, not the brake.
    await c("config", { maxMa: 700 }); await play(c, "Solid Blue", ["#ffffff"]); h.tick(60); await is({ tail: 255 }, "low power"); const e = await eff(), k = await h.limits(); assert(e.glow > 5 && e.glow < 60, "glow " + e.glow); assert(k[0] >= 250, "brake dimmed to " + k[0]);
    h.car(0, 0, 0); await c("driving", { tail: { style: "off" } }); h.tick(60); assert.strictEqual((await eff()).glow, 255, "without a signal the strips do it"); assert((await h.limits())[2] < 60);
    await finish(h);
  },
  async "red lens: brake and red blinkers add the white chip"() {
    let { h, c, dir } = await fresh(); assert((await c("hello")).boost); await c("config", { maxMa: 60000 }); await c("driving", { brake: { style: "solid" }, tail: { style: "on" }, blinker: { style: "standard" } });
    await c("out.set", { n: 0, leds: 10, type: "rgbw", jobs: 7 }); await c("out.set", { n: 1, leds: 5, type: "rgb", jobs: 4, boost: true }); await c("out.set", { n: 2, leds: 7, type: "rgbw", order: "RGB", jobs: 32 });
    const leds = async n => { const w = await h.wire(n), l = []; for (let i = 0; i < w.length; i += 4) l.push(w.slice(i, i + 4).join()); return l; }, all = (l, x) => l.every(v => v === x);     // as sent: G R B W
    h.car(0, 0, 1); h.tick(100); assert(all(await leds(0), "0,255,0,0"), "off until chosen");
    assert((await c("out.set", { n: 0, boost: true })).ok); assert.deepStrictEqual((await c("out.list")).items.slice(0, 3).map(x => x.boost), [true, true, false]);
    h.tick(20); assert(all(await leds(0), "0,255,0,255"), "red and white"); assert((await h.dump()).leds.slice(0, 15).every(x => x === "ff0000")); assert(all(await leds(1), "0,255,0,0"), "an RGB strip has no white chip");
    h.car(0, 0, 0); h.tick(100); assert(all(await leds(0), "0,128,0,0"), "the taillight stays red");
    // Amber blinkers never, red ones do; over the brake too.
    h.car(1, 0, 1); h.tick(100); let l = await leds(0); assert.deepStrictEqual([l.filter(x => x === "136,255,0,0").length, l.filter(x => x === "0,255,0,255").length], [5, 5]);
    await c("driving", { blinker: { rear: "red" } }); h.tick(20); assert(all(await leds(0), "0,255,0,255")); h.tick(330); l = await leds(0); assert.deepStrictEqual([l.filter(x => x === "0,0,0,0").length, l.filter(x => x === "0,255,0,255").length], [5, 5], "and off in between"); h.car(0, 0, 0); h.tick(3000);
    // As a color in a scene: white is both chips, and a tint of red adds as much white as it has.
    await c("driving", { tail: { style: "off" } }); for (const [col, g] of [["#ffffff", "0,255,0,255"], ["#ff0000", "0,255,0,0"], ["#ff8080", "0,255,0,128"], ["#ff8040", "64,255,0,64"], ["#0000ff", "0,0,255,0"]]) { await play(c, "Solid Blue", [col]); h.tick(40); assert(all(await leds(0), g), (await leds(0))[0]); }
    // Our own brake keeps its shape in both, and flashes go fully dark.
    await c("stop"); await c("driving", { brake: { style: "flash" } }); h.car(0, 0, 1); const seen = new Set(); for (let t = 0; t < 400; t += 4) { h.tick(4); (await leds(0)).forEach(x => seen.add(x)); } assert.deepStrictEqual([...seen].sort(), ["0,0,0,0", "0,255,0,255"]);
    // A brake of our own: red parts red alone, white parts boosted, then all of it. Drawn in gray, as before, it is all boosted.
    h.car(0, 0, 0); h.tick(100); const mine = (name, colors) => RGB.animToBlob({ version: 4, name, loop: true, duration: 400, layout: { leds: [...Array(15).keys()].map(i => ({ id: i, x: i, y: 0, address: i })) }, blocks: colors.map(([a, b, col]) => ({ name: "b", start: 0, length: 400, inType: "hold", inDur: 0, outType: "hold", outDur: 0, colors: Object.fromEntries([...Array(b - a).keys()].map(i => [a + i, col])) })) }).bytes;
    const put = async bytes => { const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; }; let r = await c("up.begin", { size: bytes.length, crc: crc(bytes), signal: "brake" }); for (let o = 0; r.ok && o < bytes.length; o += 384) r = await c("up.data", { off: o, d: Buffer.from(bytes.subarray(o, o + 384)).toString("base64") }); r = await c("up.end", {}); assert(r.ok, r.err); };
    await put(mine("Ring", [[0, 6, "#ff0000"], [6, 9, "#ffffff"], [9, 10, "#808080"], [10, 15, "#ffffff"]])); await c("driving", { brake: { style: "custom" } }); h.car(0, 0, 1); h.tick(100); l = await leds(0);
    assert.deepStrictEqual([l[0], l[5], l[6], l[8], l[9]], ["0,255,0,0", "0,255,0,0", "0,255,0,255", "0,255,0,255", "0,128,0,128"]); h.tick(500); assert(all(await leds(0), "0,255,0,255"), "then fully on"); await c("driving", { brake: { style: "flash" } });
    // Live from the Studio it is the same color.
    h.car(0, 0, 0); h.tick(100); await c("set", { brightness: 100 }); h.rx(0, "F" + Buffer.from([...Array(22).keys()].flatMap(i => i % 2 ? [255, 255, 255] : [255, 0, 0])).toString("base64") + "\n"); h.tick(20); l = await leds(0); assert.deepStrictEqual(l.slice(0, 2), ["0,255,0,0", "0,255,0,255"]); await c("live.stop"); h.car(0, 0, 1); h.tick(100);
    // It counts for the power limit: 10 LEDs at 90 + 100 mW, and the limiter knows.
    await c("out.set", { n: 1, leds: 0 }); await c("config", { maxMa: 300 }); h.tick(400); const both = (await h.limits())[0]; await c("out.set", { n: 0, boost: false }); h.tick(20); const red = (await h.limits())[0]; assert(both > 180 && both < 200 && red === 255, both + " " + red);
    // Kept over a restart.
    await c("out.set", { n: 0, boost: true }); h.tick(2500); await finish(h); h = new Host(bin, dir); c = client(h); assert.strictEqual((await c("out.list")).items[0].boost, true); await finish(h);
  },
  async "friends only reach the lights for looks, unless in show mode"() {
    let a = await fresh(tmp(), 0x10); const b = await fresh(tmp(), 0x20); const link = () => { a.h.onSync = p => b.h.cmd("Y " + p); b.h.onSync = p => a.h.cmd("Y " + p); }; link();
    const step = async ms => { for (let t = 0; t < ms; t += 20) { a.h.tick(20); b.h.tick(20); await a.h.dump(); await b.h.dump(); } }, st = async () => (await a.c("hello")).state;
    // Tail, a headlight that also blinks, a light that is only a daytime light, underglow, and one without a label.
    for (const [n, jobs] of [[0, 7], [1, 9], [2, 8], [3, 32], [4, 0]]) await a.c("out.set", { n, leds: 10, jobs }); await a.c("config", { maxMa: 60000 }); assert.strictEqual((await a.c("out.list")).items[3].jobs, 32);
    const seen = async () => { const d = await a.h.dump(); return [0, 10, 20, 30, 40].map(i => d.leds[i].match(/../g).map(x => Math.round(parseInt(x, 16) * d.brightness / 100)).join()); };
    const BLUE = "0,0,255", NO = "0,0,0", WHITE = "255,255,255", DIM = "0,0,51";
    await play(a.c, "Solid Blue"); a.h.tick(60); assert.deepStrictEqual(await seen(), [BLUE, BLUE, BLUE, BLUE, BLUE], "alone everything plays"); assert.strictEqual((await st()).sync.joins, 0);
    await a.c("sync", { on: true, code: 7 }); await b.c("sync", { on: true, code: 7 }); await b.c("out.set", { n: 0, jobs: 32 }); await step(600); assert.strictEqual((await st()).sync.joins, 20);
    await play(b.c, "Solid Blue"); await b.c("set", { brightness: 20 }); await step(300); assert.deepStrictEqual(await seen(), [NO, NO, DIM, DIM, NO]);
    // Their brightness doesn't reach our daytime light either.
    await a.c("driving", { drl: { style: "solid", color: "#ffffff" }, tail: { style: "on" } }); await step(60); assert.deepStrictEqual(await seen(), ["128,0,0", WHITE, DIM, DIM, NO]);
    a.h.car(0, 0, 1); await step(400); assert.deepStrictEqual(await seen(), ["255,0,0", WHITE, DIM, DIM, NO], "the brake lights only where it should"); a.h.car(0, 0, 0); await step(100);
    // Show mode: all of them, but the car's signals still win.
    assert((await a.c("set", { show: true })).ok); await step(100); assert.deepStrictEqual(await seen(), [DIM, DIM, DIM, DIM, DIM]); assert.deepStrictEqual([(await st()).show, (await st()).sync.joins, (await st()).look.name], [true, 50, "Solid Blue"]);
    a.h.car(0, 0, 1); await step(400); assert.deepStrictEqual(await seen(), ["255,0,0", DIM, DIM, DIM, DIM]); a.h.car(0, 0, 0); await b.c("stop"); await step(300); assert.deepStrictEqual((await seen()).slice(0, 2), ["128,0,0", WHITE], "nothing playing: back to work"); await a.c("sync", { on: false }); assert.strictEqual((await st()).brightness, 100, "our own again"); await a.c("sync", { on: true });
    // Never still on after a restart.
    await play(b.c, "Solid Blue"); await step(2500); await finish(a.h); a = await fresh(a.dir, 0x10); link(); assert.strictEqual((await st()).show, false); await step(600); assert.deepStrictEqual((await seen()).slice(0, 4), ["128,0,0", NO, DIM, DIM]); assert.strictEqual((await st()).sync.joins, 20);
    await finish(a.h);
    // One strip without a label is the brake light too, so it stays out; as a mere daytime light it takes part and doesn't brake.
    a = await fresh(tmp(), 0x30); link(); await a.c("sync", { on: true, code: 7 }); await step(600); assert.strictEqual((await st()).look.name, "Solid Blue"); assert((await a.h.dump()).leds.every(x => x === OFF)); a.h.car(0, 0, 1); await step(400); assert((await a.h.dump()).leds.every(x => x === "ff0000")); a.h.car(0, 0, 0);
    await a.c("out.set", { n: 0, jobs: 8 }); await step(100); assert((await a.h.dump()).leds.every(x => x === "0000ff")); a.h.car(1, 0, 1); await step(400); assert((await a.h.dump()).leds.every(x => x === "0000ff"), "no signals on it"); 
    await finish(a.h); await finish(b.h);
  },
  async "power limits for 5V and 12V"() {
    const { h, c } = await fresh();
    await c("out.set", { n: 0, leds: 65, type: "rgbw" }); await c("out.set", { n: 1, leds: 84, type: "rgb12" });
    await c("set", { brightness: 100 }); await play(c, "Pure White");
    // 65 RGBW: 100mW each and 5 idle. 84 of 12V: 3 x 108mW, dimmed by the color correction, and 24 idle.
    await c("config", { maxMa: 500, maxMa12: 60000 }); let k = await h.limits(); assert(Math.abs(k[0] / 255 - (2500 - 325) / 6500) < .01, "5V " + k); assert.strictEqual(k[1], 255, "12V has its own supply");
    await c("config", { maxMa: 1600, maxMa12: 1000 }); k = await h.limits(); assert.strictEqual(k[0], 255); const want = (12000 - 84 * 24) / (84 * 108 * (255 + 176 + 240) / 255); assert(Math.abs(k[1] / 255 - want) < .01, "12V " + k + " " + want);
    await c("set", { brightness: 50 }); k = await h.limits(); assert(Math.abs(k[1] / 255 - Math.min(1, want * 2)) < .01, "less to dim at half brightness");
    await finish(h);
  },

  async "updating from firmware 1.5: one strip becomes output 1"() {
    const dir = tmp(), old = Buffer.alloc(132);
    old[0] = 70; old[1] = 5; old.writeUInt16LE(84, 40); old.writeUInt16LE(2400, 42); old[59] = 3; old[68] = 1; old[69] = 12; old.write("RGB", 70);
    old.writeUInt32LE(1, 124); old[128] = 2; old[129] = 1; old[130] = 1;
    fs.writeFileSync(path.join(dir, "settings"), old);
    const h = new Host(bin, dir), c = client(h), s = (await c("hello")).state, o = (await c("out.list")).items;
    assert.deepStrictEqual([s.leds, s.maxMa12, s.maxMa, s.sync.pos, s.sync.mode, s.sync.flip, s.power], [84, 2400, 500, 2, 1, true, true]);
    assert.deepStrictEqual([o[0].leds, o[0].type, o[0].order, o[1].leds], [84, "rgb12", "RGB", 0]);
    // The Studio and app from before still work on output 1.
    await c("config", { leds: 65, rgbw: true, volts: 5, order: "GRB" }); const n = (await c("hello")).state; assert.deepStrictEqual([n.leds, n.rgbw, n.volts, n.order], [65, true, 5, "GRB"]);
    await finish(h);
  },

  async "big loop: one lap around a line of three, and side by side"() {
    const N = { front: 12, right: 40, rear: 12, left: 40 }, cars = [await fresh(tmp(), 1), await fresh(tmp(), 2), await fresh(tmp(), 3)];
    cars.forEach(c => c.h.onSync = p => cars.forEach(o => o !== c && o.h.cmd("Y " + p)));
    const step = async n => { for (let i = 0; i < n; i++) { cars.forEach(c => c.h.tick(4)); await Promise.all(cars.map(c => c.h.dump())); } };
    for (const [i, c] of cars.entries()) {
      for (const [n, side] of Object.keys(N).entries()) await c.c("out.set", { n, leds: N[side], side });
      await c.c("sync", { on: true, code: 123456, pos: i + 1 }); for (let n = 0; n < 4; n++) await c.c("out.set", { n, jobs: 32 });
    }
    await step(150); await cars[0].c("sync", { mode: 5, convoy: true }); await step(10); await play(cars[0].c, "Pink Loop"); await step(100);
    assert((await cars[2].c("hello")).state.sync.convoy && (await cars[2].c("hello")).state.sync.placed);
    const PINK = "ff2d95", WHITE = "ffffff";
    async function lap(ms) {
      const pink = new Set(), first = []; let start = 0;
      for (let t = 0; t < ms; t += 8) {
        await step(2);
        for (const [v, c] of cars.entries()) { const f = (await c.h.dump()).leds; let i = 0; for (const side in N) { const l = f.slice(i, i += N[side]); assert(l.every(x => x === PINK || x === WHITE), "only pink and white"); const k = l.filter(x => x === PINK).length; if (k) { const id = v + 1 + side; if (!pink.has(id)) { pink.add(id); first.push(id); } } } }
        if (!start) start = first.length;      // the sides it was on when we began to watch
      }
      return { has: [...pink].sort(), first, start };
    }
    let r = await lap(7000);
    assert.deepStrictEqual(r.has, ["1front", "1left", "1right", "2left", "2right", "3left", "3rear", "3right"], "lead front and sides, middle sides, last sides and rear");
    const order = ["1front", "1right", "2right", "3right", "3rear", "3left", "2left", "1left"];
    const seq = r.first.slice(r.start), from = order.indexOf(seq[0]); assert(seq.length >= 4);
    assert.deepStrictEqual(seq, seq.map((_, i) => order[(from + i) % 8]), "in order around the line");
    // Side by side: all the noses and tails, and only the outer sides. Vehicle 1 is on the left for the people it faces, so its right side is outside.
    await cars[1].c("sync", { convoy: false }); await step(100); r = await lap(7000);
    assert.deepStrictEqual(r.has, ["1front", "1rear", "1right", "2front", "2rear", "3front", "3left", "3rear"]);
    for (const c of cars) await finish(c.h);
  },

  async "friends' cars, and one person running the lights"() {
    const ids = [0x3330, 0x1110, 0x2220], cars = []; for (const id of ids) cars.push(await fresh(tmp(), id));
    const cut = new Set(), link = () => cars.forEach((c, i) => c.h.onSync = p => cars.forEach((o, j) => j !== i && !cut.has(i) && !cut.has(j) && o.h.cmd("Y " + p))); link();
    const step = async ms => { for (let t = 0; t < ms; t += 20) { cars.forEach(c => c.h.tick(20)); await Promise.all(cars.map(c => c.h.dump())); } };
    const st = async i => (await cars[i].c("hello")).state, scene = async () => (await Promise.all([0, 1, 2].map(st))).map(s => s.look?.name), no = async (r, why) => { r = await r; assert(!r.ok && (why || /OCC-RGB-3330 is running the lights/).test(r.err), JSON.stringify(r)); };
    const [a, b, c] = cars.map(x => x.c);
    assert((await a("hello")).cars); await no(a("sync", { lead: true }), /Turn on sync/);
    const skyline = "nissan-skyline-gt-r-r34,1648b8,six,80522a,", long = "x".repeat(63);
    for (const x of [a, b, c]) assert((await x("sync", { on: true, code: 123456 })).ok);
    assert((await a("sync", { car: skyline })).ok && (await b("sync", { car: long })).ok);
    for (const bad of ["x".repeat(64), "caf\u00e9", "a\nb"]) assert(!(await b("sync", { car: bad })).ok); assert.strictEqual((await st(1)).sync.car, long);
    await step(1500);
    const seen = async i => Object.fromEntries((await st(i)).sync.mates.map(m => [m.name.slice(-4), m.car]));
    assert.deepStrictEqual([await seen(0), await seen(1), await seen(2)], [{ 1110: long, 2220: "" }, { 3330: skyline, 2220: "" }, { 3330: skyline, 1110: long }]);
    await c("sync", { car: "front,,,,under" }); await step(100); assert.strictEqual((await seen(0))[2220], "front,,,,under", "a new pick shows right away");
    // Anyone, until someone takes the lights.
    await play(b, "Fire"); await step(200); assert.deepStrictEqual(await scene(), ["Fire", "Fire", "Fire"]);
    assert((await a("sync", { lead: true })).ok); await step(100);
    assert.deepStrictEqual([await st(0), await st(1), await st(2)].map(s => [s.sync.lead, s.sync.leader]), [[true, ""], [false, "OCC-RGB-3330"], [false, "OCC-RGB-3330"]]);
    await no(play(b, "Comet")); await no(b("stop")); await no(b("set", { brightness: 5 })); await no(b("set", { speed: 9 })); await no(b("sync", { mode: 1 })); await no(b("sync", { convoy: true })); await no(b("sync", { lead: true }));
    b.events.length = 0; await no(play(b, "Comet")); await step(200); assert(b.events.some(e => e.ev === "state" && e.look.name === "Fire"), "the app is put right");
    assert((await b("sync", { pos: 3, flip: true })).ok && (await b("config", { maxMa: 900 })).ok, "your own setup stays yours");
    await play(a, "Strobe"); await a("set", { brightness: 33 }); await a("sync", { mode: 1 }); await step(200);
    assert.deepStrictEqual([await scene(), (await st(2)).brightness, (await st(1)).sync.mode], [["Strobe", "Strobe", "Strobe"], 33, 1]);
    // Your own lights can always go off, and back on they join in again.
    assert((await b("set", { power: false })).ok); await step(3500); assert.strictEqual((await st(0)).sync.mates.length, 1); await play(a, "Twinkle"); await step(100);
    assert((await b("set", { power: true })).ok); await step(400); assert.deepStrictEqual(await scene(), ["Twinkle", "Twinkle", "Twinkle"]);
    // The leader out of reach: free after 3 seconds, and theirs again once back.
    cut.add(0); await step(1000); await no(play(b, "Comet")); await step(2500); assert.strictEqual((await st(1)).sync.leader, "");
    assert((await play(b, "Comet")).ok); await play(b, "Fire"); await step(200); assert.deepStrictEqual(await scene(), ["Twinkle", "Fire", "Fire"]);
    cut.clear(); await step(1500); assert.deepStrictEqual(await scene(), ["Twinkle", "Twinkle", "Twinkle"]); await no(play(b, "Comet"));
    // Two who each took the lights while apart: one keeps them.
    cut.add(0); await step(3500); assert((await c("sync", { lead: true })).ok); await step(100); cut.clear(); await step(1500);
    assert.deepStrictEqual([await st(0), await st(1), await st(2)].map(s => [s.sync.lead, s.sync.leader]), [[false, "OCC-RGB-2220"], [false, "OCC-RGB-2220"], [true, ""]]);
    const agreed = await scene(); assert(agreed.every(x => x === agreed[2]), agreed.join());
    // Given back; and it ends with a new code or a power cycle, while the car is kept.
    await c("sync", { lead: false }); await step(100); assert((await play(b, "Ocean Wave")).ok); await step(200); assert.deepStrictEqual(await scene(), ["Ocean Wave", "Ocean Wave", "Ocean Wave"]);
    await a("sync", { lead: true }); await a("sync", { code: 654321 }); assert.strictEqual((await st(0)).sync.lead, false);
    await a("sync", { lead: true }); await step(2500); await finish(cars[0].h); cars[0] = await fresh(cars[0].dir, ids[0]);
    assert.deepStrictEqual([(await st(0)).sync.lead, (await st(0)).sync.car, (await st(0)).sync.on], [false, skyline, true]);
    for (const x of cars) await finish(x.h);
  },
  async "your own animation while a friend runs the lights"() {
    const a = await fresh(tmp(), 0x10), b = await fresh(tmp(), 0x20); a.h.onSync = p => b.h.cmd("Y " + p); b.h.onSync = p => a.h.cmd("Y " + p);
    const step = async ms => { for (let t = 0; t < ms; t += 20) { a.h.tick(20); b.h.tick(20); await a.h.dump(); await b.h.dump(); } }, st = async () => (await b.c("hello")).state;
    const own = async () => RGB.animToBlob(project(120, 3)).bytes, ok = await b.c.upload(await own()); assert(ok.ok, ok.err);
    for (const x of [a, b]) await x.c("sync", { on: true, code: 5 }); await play(a.c, "Fire"); await a.c("sync", { lead: true }); await step(1300);
    assert.strictEqual((await st()).sync.leader, "OCC-RGB-0010");
    const n = (await b.c("anim.list")).items.length, r = await b.c.upload(await own()); assert(!r.ok && /^Saved, but/.test(r.err)); assert.strictEqual((await b.c("anim.list")).items.length, n + 1);
    if ((await st()).anim) assert((await b.c("stop")).ok, "out of your own animation"); await step(500); assert.strictEqual((await st()).look.name, "Fire");
    assert(!(await b.c("anim.play", { name: (await b.c("anim.list")).items[0].name })).ok); assert(!(await b.c("stop")).ok);
    await b.c("sync", { on: false }); assert((await b.c("anim.play", { name: (await b.c("anim.list")).items[0].name })).ok, "leaving is always possible");
    await finish(a.h); await finish(b.h);
  },
  async "two cars in sync settle on the latest change"() {
    const a = await fresh(tmp(), 0x2222), b = await fresh(tmp(), 0x1111);
    const step = async n => { for (let i = 0; i < n; i++) { a.h.tick(100); b.h.tick(100); await a.h.dump(); await b.h.dump(); } };
    a.h.onSync = p => b.h.cmd("Y " + p); b.h.onSync = p => a.h.cmd("Y " + p);
    await a.c("sync", { on: true, code: 123456 }); await b.c("sync", { on: true, code: 123456 });
    const scenes = async () => [(await a.c("hello")).state.look?.name, (await b.c("hello")).state.look?.name];
    await play(a.c, "Strobe"); await step(12); assert.deepStrictEqual(await scenes(), ["Strobe", "Strobe"]);
    await play(b.c, "Ocean Wave", ["#ff0000", "#00ff00", "#123456"]); await step(12); assert.deepStrictEqual(await scenes(), ["Ocean Wave", "Ocean Wave"]);
    assert.strictEqual((await a.c("hello")).state.look.colors[2], "#123456", "colors travel too");
    await play(a.c, "Fire"); await play(b.c, "Comet"); await step(12);      // both at once
    const s = await scenes(); assert.strictEqual(s[0], s[1]); await step(12); assert.deepStrictEqual(await scenes(), s, "no ping-pong");
    await b.c("sync", { code: 999999 }); await play(b.c, "Twinkle"); await step(12); assert.notStrictEqual((await scenes())[0], "Twinkle", "other codes ignored");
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
