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
  await c("driving", base); h.tick(100);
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
    await c("set", { brightness: 33 }); await c("config", { leds: 144, maxMa: 9000, rgbw: true, volts: 12, order: "RGB" });
    h.tick(2000); await finish(h);
    const h2 = new Host(bin, dir), c2 = client(h2), m = await c2("hello");
    assert.strictEqual(m.state.anim, "Ünïcode ✨ show");
    assert.deepStrictEqual([m.state.brightness, m.state.leds, m.state.maxMa, m.state.rgbw, m.state.volts, m.state.order, m.state.driving.drl.style], [33, 144, 9000, true, 12, "RGB", "off"]);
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
    const cars = [await fresh(tmp(), 0x30), await fresh(tmp(), 0x10), await fresh(tmp(), 0x20)], N = [30, 50, 20], sum = 100;
    cars.forEach(c => c.h.onSync = p => cars.forEach(o => o !== c && o.h.cmd("Y " + p)));
    // Messages cross every 4ms, about what the radio and the main loop take.
    const step = async n => { for (let i = 0; i < n * 5; i++) { cars.forEach(c => c.h.tick(4)); await Promise.all(cars.map(c => c.h.dump())); } };
    for (const [i, c] of cars.entries()) {
      await c.c("config", { leds: N[i] });
      await c.c("sync", { on: true, code: 123456, pos: i + 1, flip: i === 1 });
    }
    await step(30);
    assert.deepStrictEqual((await cars[0].c("hello")).state.sync.mates.map(m => [m.name, m.pos, m.leds]).sort(), [["OCC-RGB-0010", 2, 50], ["OCC-RGB-0020", 3, 20]]);
    const look = L.find("Knight Rider"), draw = L.sampler(look);
    const shot = async () => { const f = []; for (const [i, c] of cars.entries()) { const l = (await c.h.dump()).leds; f.push(i === 1 ? l.reverse() : l); } return f; };
    const at = (i, n, t) => draw(i, n, t).map(v => v.toString(16).padStart(2, "0")).join("");
    // Finds the moment (within reach of t) that best explains what a vehicle shows.
    const when = (leds, first, total, near) => { let best = [1e9, 0]; for (let t = near; t < near + look.cycle; t += 2) { let d = 0; leds.forEach((x, i) => d += Math.abs(parseInt(x.slice(0, 2), 16) - parseInt(at(first + i, total, t).slice(0, 2), 16))); if (d < best[0]) best = [d, t]; } return best; };
    await play(cars[0].c, "Knight Rider"); await step(3); await cars[2].c("sync", { mode: 1 }); await step(80);
    for (const c of cars) assert.deepStrictEqual([(await c.c("hello")).state.sync.mode, (await c.c("hello")).state.look.name], [1, "Knight Rider"], "everyone agrees");
    let worst = 0; const visited = new Set();
    for (let k = 0; k < 90; k++) {
      await step(1);
      const f = (await shot()), all = f.flat(), [err, t] = when(all, 0, sum, 0);
      worst = Math.max(worst, err / sum);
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
    await cars[0].c("sync", { mode: 1 }); await step(60); f = await shot(); const gap = when(f[0].concat(f[1]), 0, 80, 0);
    assert(gap[0] / 80 < 6, "two left act as one strip of 80");
    assert(!(await cars[0].c("sync", { mode: 9 })).ok);
    // Follow: each runs a set time behind the one before.
    await cars[2].c("set", { power: true }); await step(10); await cars[0].c("sync", { mode: 4 }); await step(60); f = await shot();
    const times = f.map((l, i) => when(l, 0, N[i], 0)); assert(times.every(t => t[0] < 60), "follow " + times);
    for (const c of cars) await finish(c.h);
    return "average error " + worst.toFixed(1) + " of 255 while sweeping";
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
