// The real web pages against the real controller code: node test/e2e.js
// Only the USB cable and the radio are pretend. Needs Playwright + Chromium.
const assert = require("assert"), fs = require("fs"), http = require("http"), path = require("path");
const { chromium, devices } = require("playwright");
const { build, Host, tmp, root } = require("./host.js");
const shots = process.env.SHOTS;
const config = fs.readFileSync(path.join(__dirname, "../src/config.h"), "utf8");
const uuid = n => config.match(new RegExp(n + '\\s+"([^"]+)"'))[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(what, fn, ms = 6000) {
  for (const t = Date.now(); ;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error("Timed out: " + what); await sleep(30); }
}

// Runs in the page before its own scripts: navigator.serial and
// navigator.bluetooth with the limits of the real ones.
function fakePorts(ids) {
  const toHex = b => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
  const sinks = {};
  window.__rx = (link, hex) => { const f = sinks[link]; if (f) f(Uint8Array.from(hex.match(/../g) || [], h => parseInt(h, 16))); };
  const def = (n, v) => Object.defineProperty(navigator, n, { value: v, configurable: true });
  def("serial", { requestPort: async () => ({
    async open(o) {
      if (o.baudRate !== ids.baud) throw new Error("wrong baud");
      let ctl;
      this.readable = new ReadableStream({ start(c) { ctl = c; } });
      this.writable = new WritableStream({ write: d => window.__tx(0, toHex(d)) });
      sinks[0] = b => ctl.enqueue(b);
      window.__unplug = () => { delete sinks[0]; ctl.error(new Error("device lost")); };
    },
    async close() { delete sinks[0]; }
  }) });
  let busy = false;
  const gattOp = async fn => { if (busy) throw new DOMException("GATT operation already in progress.", "NetworkError"); busy = true; await new Promise(r => setTimeout(r, 3)); try { return await fn(); } finally { busy = false; } };
  const LINK = 2;
  def("bluetooth", { requestDevice: async o => {
    if (o.filters[0].services[0] !== ids.service) throw new DOMException("no device", "NotFoundError");
    const dev = new EventTarget();
    const rx = { writeValueWithoutResponse: d => gattOp(() => { if (d.byteLength > 182) throw new Error("packet too long: " + d.byteLength); return window.__tx(LINK, toHex(new Uint8Array(d.buffer, d.byteOffset, d.byteLength))); }) };
    const tx = new EventTarget();
    tx.startNotifications = () => gattOp(() => { sinks[LINK] = b => {
      for (let i = 0; i < b.length; i += 182) { tx.value = new DataView(b.slice(i, i + 182).buffer); tx.dispatchEvent(new Event("characteristicvaluechanged")); } }; });
    dev.gatt = { connect: async () => ({
      getPrimaryService: async s => { if (s !== ids.service) throw new Error("no service"); return { getCharacteristic: async c => { if (c === ids.rx) return rx; if (c === ids.tx) return tx; throw new Error("no characteristic " + c); } }; },
      disconnect() { delete sinks[LINK]; dev.dispatchEvent(new Event("gattserverdisconnected")); } }) };
    return dev;
  } });
}

(async () => {
  const bin = build();
  require("child_process").execFileSync("node", [path.join(root, "tools/stamp.js"), "--check"], { stdio: "inherit" });
  const types = { ".html": "text/html", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".js": "text/javascript", ".css": "text/css" };
  const server = http.createServer((q, r) => {
    let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); r.end(e ? "" : d); });
  });
  await new Promise(r => server.listen(0, r));
  const url = "http://localhost:" + server.address().port;
  const browser = await chromium.launch();
  const problems = [];
  const ids = { service: uuid("BLE_SERVICE_UUID"), rx: uuid("BLE_RX_UUID"), tx: uuid("BLE_TX_UUID"), baud: 460800 };

  async function board(id) {
    const h = new Host(bin, tmp(), id), pages = [];
    h.timer = setInterval(() => h.tick(20), 20);
    h.onState = d => { for (const l of d.toString().split("\n")) if (l.startsWith("{")) try { const m = JSON.parse(l); if (m.ev) h.last = m; } catch (e) {} };
    h.onSend = (link, d) => { if (link === 0) h.onState(d); return pages.forEach(p => p.links.includes(link) && p.page.evaluate(([l, x]) => window.__rx && window.__rx(l, x), [link, d.toString("hex")]).catch(() => {})); };
    h.attach = async (page, links) => { pages.push({ page, links }); await page.exposeFunction("__tx", (l, x) => { h.rx(l, Buffer.from(x, "hex")); }); await page.addInitScript(fakePorts, ids); };
    // Its pages go too: they would keep drawing cars, and slow down the tests that are still running.
    h.end = async () => { await Promise.all(pages.map(p => p.page.close().catch(() => {}))); clearInterval(h.timer); await h.stop(); };
    return h;
  }
  async function open(ctx, name, where, h, links) {
    const page = await ctx.newPage();
    page.on("pageerror", e => problems.push(name + ": " + e.message));
    page.on("console", m => { if (m.type() === "error") problems.push(name + ": " + m.text()); });
    page.alerts = [];
    page.on("dialog", d => { if (d.type() === "alert") page.alerts.push(d.message()); d.accept(); });
    if (h) await h.attach(page, links);
    await page.goto(url + where);
    return page;
  }
  // 12 LEDs wired back to front, two layers.
  const project = { version: 4, name: "Night Drive", duration: 2000, loop: true, zones: [],
    layout: { leds: [...Array(12).keys()].map(i => ({ id: i, x: i * 40, y: 0, address: 11 - i, zone: "" })) },
    blocks: [
      { name: "top", start: 0, length: 2000, inType: "hold", outType: "hold", inDur: 0, outDur: 0, colors: { 0: "#ff0000", 1: "#ff0000", 2: "#000000" } },
      { name: "bottom", start: 0, length: 2000, inType: "hold", outType: "hold", inDur: 0, outDur: 0, colors: Object.fromEntries([...Array(12).keys()].map(i => [i, "#0000ff"])) }] };
  const file = o => ({ name: "x.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(o)) });
  const wantNode = i => i < 2 ? "ff0000" : i === 2 ? "000000" : "0000ff";
  const shows = d => [...Array(12).keys()].every(i => d.leds[11 - i] === wantNode(i));

  const tests = {
    async "Studio by USB + phone by Bluetooth on one controller"() {
      const h = await board();
      const desk = await browser.newContext({ viewport: { width: 1360, height: 820 } }), mob = await browser.newContext(devices["Pixel 7"]);
      const st = await open(desk, "studio", "/editor/", h, [0]);
      await st.setInputFiles("#file-input", file(project));
      await st.click("#ctl-btn"); await st.click("[data-connect=USB]");
      await until("studio connected", async () => (await st.textContent("#ctl-label")) === "OCC-RGB-TEST");
      const paint = async () => { const d = await h.dump(); return shows(d) && d; };
      await until("live preview reaches the LEDs", paint);

      // Edit on the canvas: node 5 to green, straight onto the strip.
      const box = await st.locator("#main-canvas").boundingBox();
      // Where fitView() puts node i of this 440 x 0 layout.
      const zoom = b => Math.min(b.width / 536, b.height / 96, 3);
      const click = async i => { const b = await st.locator("#main-canvas").boundingBox(); await st.mouse.click(b.x + b.width / 2 + (i * 40 - 220) * zoom(box), b.y + b.height / 2); };
      await click(11);     // = address 0
      await st.fill("#cp-hex", "#00ff00"); await st.press("#cp-hex", "Enter");
      const seen = async a => (await h.dump()).leds[a];
      const t0 = Date.now(); await until("edit shows live", async () => (await seen(0)) === "00ff00"); const lag = Date.now() - t0;
      if (shots) await st.screenshot({ path: shots + "/studio-live.png" });
      await st.keyboard.press("Escape");

      // Save, then find and control it from the phone.
      await st.click("#btn-send");
      await until("saved", async () => /^Saved/.test(await st.textContent("#send-status")));
      if (shots) await st.screenshot({ path: shots + "/studio-saved.png" });
      const ph = await open(mob, "phone", "/", h, [2]);
      await ph.click("[data-tab=settings]"); await ph.click("[data-connect=BLE]");
      await until("phone connected", async () => (await ph.textContent("#conn-device")) === "OCC-RGB-TEST");
      assert.strictEqual(await ph.inputValue("#max-ma"), "500");
      await ph.click("#credits-btn"); assert(await ph.isVisible("text=nickbroad")); await ph.click("#credits-back"); assert(await ph.isVisible("#max-ma"));
      await ph.fill("#max-ma", "1600"); await ph.press("#max-ma", "Enter");
      await until("power limit reaches the Studio too", async () => /1600 mA/.test(await st.textContent("#power-note")));
      // LED setup from the phone, back to how it was afterwards.
      const openOutput = async n => { await ph.click("[data-tab=settings]"); if (await ph.isVisible("#output-back")) await ph.click("#output-back"); await ph.click(`[data-output="${n}"]`); };
      await openOutput(0); await ph.selectOption("#led-type", "rgb12"); await ph.selectOption("#led-order", "RGB"); await ph.fill("#led-count", "84"); await ph.press("#led-count", "Enter");
      await until("LED setup saved", async () => h.last.volts === 12 && !h.last.rgbw && h.last.order === "RGB" && h.last.leds === 84);
      await ph.click("[data-tab=scenes]"); await ph.click("[data-scene=Fire]"); await until("a scene is playing", async () => h.last.look && h.last.look.name === "Fire"); await openOutput(0);
      await ph.click("[data-test='Solid Green']"); assert(await ph.locator("[data-test='Solid Green'].on").count()); await until("color test", async () => (await h.dump()).leds.every(x => x === "00ff00"));
      await ph.selectOption("#led-type", "rgbw"); await until("RGBW is 5V", async () => h.last.volts === 5 && h.last.rgbw);
      await until("order shows the W", () => ph.evaluate(() => document.getElementById("led-order").selectedOptions[0].textContent === "RGBW" && document.getElementById("led-order").value === "RGB"));
      await ph.selectOption("#led-type", "rgb"); await ph.selectOption("#led-order", "GRB"); await ph.fill("#led-count", "120"); await ph.press("#led-count", "Enter");
      await until("LED setup restored", async () => h.last.leds === 120 && h.last.order === "GRB");
      await ph.click("#output-back"); assert(/120 LEDs, 5V RGB/.test(await ph.textContent("[data-output='0']")));
      await until("the scene is back after the color test", async () => (await h.dump()).leds.some(x => x !== "00ff00"));
      await st.click("#btn-send"); await until("custom animation again", async () => h.last.anim === "Night Drive");
      await ph.click("[data-tab=scenes]");
      await until("phone lists it as playing", async () => /Night Drive.*Playing/.test(await ph.textContent("#anim-list")));
      await until("saved copy has the edit", async () => (await seen(0)) === "00ff00");      // after the startup sweep
      await ph.click("[data-scene=Strobe]");
      await until("strobe", async () => { const l = (await h.dump()).leds; return l.every(x => x === "ffffff"); });
      // Every list of scenes is in alphabetical order.
      for (const cat of ["All", "Popular", "Holidays"]) {
        await ph.click(`[data-cat="${cat}"]`);
        const names = await ph.locator("#scene-grid .scene-card:not(.hidden) .scene-name").allTextContents();
        assert(names.length > 5); assert.deepStrictEqual(names, names.slice().sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })), cat);
      }
      // Find a scene, change its color, favorite it.
      await ph.fill("#scene-search", "solid col"); assert.strictEqual(await ph.locator("#scene-grid .scene-card:not(.hidden)").count(), 1);
      await ph.click('[data-scene="Solid Color"]'); await until("solid", async () => (await seen(3)) === "00d4ff");
      await ph.evaluate(() => { const i = document.querySelector("#now-colors input"); i.value = "#123456"; i.dispatchEvent(new Event("input", { bubbles: true })); });
      await until("scene recolored", async () => (await seen(3)) === "123456");
      await ph.evaluate(() => scrollTo(0, 0)); await ph.click("[aria-label='Original colors']");      // the colors are at the top
      await until("original color", async () => (await seen(3)) === "00d4ff");
      await ph.click('[data-scene="Solid Color"] .scene-star'); await ph.fill("#scene-search", ""); await ph.click("[data-cat=Favorites]");
      assert.strictEqual(await ph.locator("#scene-grid .scene-card:not(.hidden)").count(), 1);
      await ph.click("[data-cat='Car Show']"); await ph.click('[data-scene="Neon Green Eyes"]');
      if (shots) { await sleep(300); await ph.screenshot({ path: shots + "/phone-scenes.png" }); await ph.locator("#scene-grid").scrollIntoViewIfNeeded(); await ph.evaluate(() => document.getElementById("scene-search").scrollIntoView()); await sleep(200); await ph.screenshot({ path: shots + "/phone-scenes2.png" }); }
      // The Studio's live preview gives way to a scene picked on the phone.
      // Once the scene has arrived: with less than 0.1 s between them the Studio can't tell which came first.
      await until("scene arrived", async () => h.last.look && h.last.look.name === "Neon Green Eyes" && !h.last.live);
      await st.check("#live-preview"); await until("studio took over", async () => h.last.live && (await seen(0)) === "00ff00");
      await until("phone says so", async () => /Studio/.test(await ph.textContent("#now-name")));
      await ph.click('[data-scene="Red Hunter"]'); await until("studio stepped aside", async () => !(await st.isChecked("#live-preview")));
      assert(/Red Hunter/.test(await st.textContent("#send-status")));
      await sleep(1200); assert(!h.last.live && h.last.look.name === "Red Hunter", "and stays aside");
      await ph.click('[data-scene="Neon Green Eyes"]'); await until("eyes", async () => h.last.look.name === "Neon Green Eyes");
      // Speed belongs to the scene, brightness to the lights.
      const slide = (id, v) => ph.locator("#" + id).evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }, v);
      assert(await ph.locator("#speed").isVisible() && await ph.locator("#brightness").isVisible(), "sliders in reach while scrolled down");
      await slide("speed", 9); await slide("brightness", 40);
      await until("speed and brightness set", async () => h.last && h.last.speed === 9 && h.last.brightness === 40);
      await ph.click('[data-scene="Demon Eyes"]'); await until("another scene at normal speed", async () => h.last.look.name === "Demon Eyes" && h.last.speed === 5 && h.last.brightness === 40);
      await ph.click('[data-scene="Neon Green Eyes"]'); await until("its speed is remembered", async () => h.last.look.name === "Neon Green Eyes" && h.last.speed === 9 && h.last.brightness === 40);
      assert.strictEqual(await ph.textContent("#speed-val"), "9");
      // Off and on.
      await ph.click("#power-btn"); await until("off", async () => (await h.dump()).leds.every(x => x === "000000"));
      await until("studio knows", async () => /switched off/.test(await st.textContent("#power-note")));
      await ph.click("#off-note"); await until("on", async () => (await h.dump()).leds.some(x => x === "39ff14"));
      await until("anim list back", async () => /Night Drive/.test(await ph.textContent("#anim-list")));
      await ph.click("[data-cat=Mine]"); await ph.click(".anim-main"); await until("back to custom", async () => (await seen(0)) === "00ff00");
      await ph.evaluate(() => { const b = document.getElementById("brightness"); for (let v = 80; v >= 17; v--) { b.value = v; b.dispatchEvent(new Event("input", { bubbles: true })); } });
      await until("brightness follows the slider", async () => (await h.dump()).brightness === 17);
      await ph.click(".anim-main"); await until("stopped means dark", async () => (await h.dump()).leds.every(x => x === "000000"));
      await ph.click("[data-tab=driving]"); await ph.selectOption("#drl-style", "solid");
      await until("daytime lights on", async () => (await seen(50)) === "ffffff");
      for (const s of ["chase", "sequential"]) { await ph.click(`[data-blinker=${s}]`); await until("blinker " + s, async () => h.last.driving.blinker.style === s); }
      await ph.selectOption("#drl-style", "off"); await until("and off", async () => (await seen(50)) === "000000");
      await ph.click("[data-tab=scenes]"); await ph.click("[data-cat='Car Show']"); await ph.click('[data-scene="Neon Green Eyes"]'); await until("a scene is on while mapping starts", async () => (await seen(3)) === "39ff14");

      // Map mode: lights one LED at a time and moves on when a node is clicked.
      const dark = async () => (await h.dump()).leds.every(x => x === "000000");
      await st.click("[data-mode=map]"); await until("map mode clears the LEDs", dark);
      for (let i = 0; i < 20; i++) { await sleep(60); assert(await dark(), "the scene stays away while mapping"); }
      await st.click("#btn-start-scan");
      const only = async a => { const l = (await h.dump()).leds; return l.every((x, i) => x === (i === a ? "ffffff" : "000000")); };
      await until("LED 0 lit", () => only(0));
      await click(0); await until("LED 1 lit", () => only(1));
      await st.click("#btn-scan-skip"); await until("LED 2 lit", () => only(2));
      await st.click("#btn-scan-stop"); await until("scan ends", dark);
      for (let i = 0; i < 15; i++) { await sleep(60); assert(await dark(), "still dark after the scan"); }
      await st.fill("#ctl-leds", "60"); await st.press("#ctl-leds", "Enter");
      await until("strip length", async () => (await h.dump()).leds.length === 60);

      const addrs = async () => { const [d] = await Promise.all([st.waitForEvent("download"), st.click("#btn-export")]); const p = JSON.parse(fs.readFileSync(await d.path())); assert.strictEqual(p.blocks.length, 2); return p.layout.leds.map(l => l.address); };
      assert((await addrs()).some(a => a >= 0));
      // Checking and shifting the map: node 1 is address 10 here.
      await click(1); await until("clicked node lights its LED", () => only(10));
      await st.click("#btn-shift-up"); await click(1); await until("shifted by one", () => only(11));
      await st.click("#btn-shift-down"); await click(1); await until("and back", () => only(10));
      await st.fill("#ctl-leds", "3"); await st.press("#ctl-leds", "Enter"); await until("3 LEDs", async () => (await h.dump()).leds.length === 3);
      await st.click("#btn-start-scan"); assert(/first LED/.test(await st.textContent("#scan-text")));
      for (let i = 0; i < 3; i++) await st.click("#btn-scan-skip");
      await until("scan explains why it ended", async () => /finished at LED 2/.test(await st.textContent("#scan-result")));
      await st.fill("#ctl-leds", "60"); await st.press("#ctl-leds", "Enter"); await until("60 LEDs", async () => (await h.dump()).leds.length === 60);
      await st.click("#btn-start-scan"); await st.click("#btn-clear-addr");
      assert((await addrs()).every(a => a === -1), "addresses wiped"); assert(await st.isVisible("#btn-start-scan"), "scan stopped");
      await st.selectOption("#ctl-type", "rgbw"); await sleep(400);
      if (shots) await st.screenshot({ path: shots + "/studio-map.png" });

      // Pull the cable.
      await st.evaluate(() => window.__unplug());
      await until("studio notices", async () => (await st.textContent("#ctl-label")) === "Connect controller");
      await st.click("#ctl-btn"); await st.click("[data-connect=USB]");
      await until("reconnects", async () => (await st.textContent("#ctl-label")) === "OCC-RGB-TEST");
      await st.click("[data-mode=map]"); assert.strictEqual(await st.inputValue("#ctl-type"), "rgbw", "controller kept the LED type");
      assert.deepStrictEqual(st.alerts, []);
      await h.end(); return "edit to LED in " + lag + " ms";
    },

    async "8 outputs: set up on the phone, own scenes, jobs, and in the Studio"() {
      const h = await board(), ph = await open(await browser.newContext(devices["Pixel 7"]), "phone out", "/", h, [2]);
      await ph.click("[data-tab=settings]"); await ph.click("[data-connect=BLE]"); await until("connected", async () => (await ph.textContent("#conn-device")) === "OCC-RGB-TEST");
      assert.strictEqual(await ph.locator("[data-output]").count(), 8);
      h.rx(0, JSON.stringify({ id: 1, cmd: "set", brightness: 100 }) + "\n");      // signals are always at 100: easier to compare
      h.rx(0, JSON.stringify({ id: 1, cmd: "config", maxMa: 60000 }) + "\n");       // or the rest makes room for the brake
      const setup = async (n, leds, name, side, jobs, flip) => {
        await ph.click(`[data-output="${n}"]`); await ph.fill("#led-count", String(leds)); await ph.press("#led-count", "Enter");
        await ph.fill("#out-name", name); await ph.press("#out-name", "Enter"); await ph.selectOption("#out-side", side);
        for (const j of jobs) await ph.click(`.toggle:has([data-job="${j}"])`);
        if (flip) await ph.selectOption("#out-flip", "1");
        if (shots && n === 1) await ph.screenshot({ path: shots + "/phone-output.png", fullPage: true });
        await ph.click("#output-back");
      };
      await setup(0, 30, "Tail", "rear", [1, 2, 4]); await setup(1, 10, "Front left", "front", [1]); await setup(2, 10, "Front right", "front", [2]); await setup(3, 40, "Underglow", "left", [16], true);
      await until("on the controller", async () => h.last.leds === 90 && h.last.sync.placed);
      assert(/40 LEDs, 5V RGB, Driver side, reverse/.test(await ph.textContent("[data-output='3']"))); assert(/left blinker, right blinker, brake/.test(await ph.textContent("[data-output='0']")));
      if (shots) await ph.screenshot({ path: shots + "/phone-outputs.png", fullPage: true });
      const f = async () => { const l = (await h.dump()).leds; return { tail: l.slice(0, 30), fl: l.slice(30, 40), fr: l.slice(40, 50), glow: l.slice(50) }; }, all = (l, x) => l.every(v => v === x);
      // One scene for everything, then another on one output.
      await ph.click("[data-tab=scenes]"); await ph.click("[data-cat=Solid]"); await ph.click('[data-scene="Solid Blue"]'); await until("all blue", async () => all((await h.dump()).leds, "0000ff"));
      assert.strictEqual(await ph.locator("#targets .chip").count(), 5);
      await ph.click("[data-target='3']"); assert.strictEqual(await ph.textContent("#now-name"), "Same as the rest"); await ph.click('[data-scene="Solid Red"]');
      await until("only the underglow is red", async () => { const x = await f(); return all(x.glow, "ff0000") && all(x.tail, "0000ff") && all(x.fr, "0000ff"); });
      await ph.evaluate(() => { const i = document.querySelector("#now-colors input"); i.value = "#ff00ff"; i.dispatchEvent(new Event("input", { bubbles: true })); });
      await until("its own color", async () => { const x = await f(); return all(x.glow, "ff00ff") && all(x.tail, "0000ff"); });
      if (shots) { await sleep(300); await ph.screenshot({ path: shots + "/phone-targets.png" }); }
      await ph.click("#stop-btn"); await until("back with the rest", async () => all((await h.dump()).leds, "0000ff"));
      await ph.click('[data-scene="Solid Red"]'); await ph.click("[data-target='-1']"); await ph.click('[data-scene="Solid Green"]'); await until("everything green", async () => all((await h.dump()).leds, "00ff00"));
      // The car signals: brake on the tail only, left on the two that blink left.
      h.car(0, 0, 1); await until("tail brakes", async () => { const x = await f(); return all(x.tail, "ff0000") && all(x.glow, "00ff00") && all(x.fl, "00ff00"); });
      h.car(1, 0, 0); await until("front left blinks", async () => { const x = await f(); return x.fl.includes("ff8800") && !x.fr.includes("ff8800") && !x.glow.includes("ff8800"); }); h.car(0, 0, 0, 1); await until("reverse light", async () => all((await f()).glow, "ffffff")); h.car(0, 0, 0);
      await ph.click("[data-tab=driving]"); assert(/Left: Tail, Front left\. Right: Tail, Front right\. Brakes: Tail\. Reverse: Underglow\./.test(await ph.textContent("#jobs-note")));
      // Blink to find, and a color test that ends when leaving the page.
      await ph.click("[data-tab=settings]"); await ph.click("[data-output='2']"); await ph.click("#out-find"); await until("front right blinks white", async () => { const x = await f(); return all(x.fr, "ffffff") && !x.tail.includes("ffffff"); });
      await sleep(3300); await ph.click("[data-test='Solid Red']"); await until("test color there only", async () => { const x = await f(); return all(x.fr, "ff0000") && all(x.fl, "00ff00"); });
      await ph.click("#output-back"); await until("test over", async () => all((await h.dump()).leds, "00ff00"));
      // The Studio maps one output at a time.
      const st = await open(await browser.newContext({ viewport: { width: 1360, height: 900 } }), "studio out", "/editor/", h, [0]);
      await st.click("#ctl-btn"); await st.click("[data-connect=USB]"); await until("studio connected", async () => (await st.textContent("#ctl-label")) === "OCC-RGB-TEST");
      await st.click("[data-mode=map]"); await st.selectOption("#ctl-out", "2"); assert(/addresses 40 to 49/.test(await st.textContent("#ctl-out-info"))); assert.strictEqual(await st.inputValue("#quick-start"), "40");
      await st.click("#btn-start-scan"); await until("scan starts on that output", async () => { const l = (await h.dump()).leds; return l.every((x, i) => x === (i === 40 ? "ffffff" : "000000")); });
      if (shots) await st.screenshot({ path: shots + "/studio-map.png" });
      await st.click("#btn-scan-stop"); await st.selectOption("#ctl-type", "rgb12"); await until("its type changed", async () => /12V/.test(await ph.textContent("[data-output='2']")));
      await until("12V limit appears", () => ph.isVisible("#max-ma12"));
      await h.end();
    },

    async "set up my lights: tap where each connector blinks"() {
      const h = await board(), ph = await open(await browser.newContext(devices["Pixel 7"]), "phone setup", "/", h, [2]);
      await ph.click("[data-tab=settings]"); await ph.click("[data-connect=BLE]"); await until("connected", async () => (await ph.textContent("#conn-device")) === "OCC-RGB-TEST");
      await ph.click("[data-tab=scenes]"); await ph.click("[data-cat=Solid]"); await ph.click('[data-scene="Solid Blue"]'); await until("blue", async () => (await h.dump()).leds.every(x => x === "0000ff"));
      const step = () => ph.textContent("#setup-step"), leds = async () => (await h.dump()).leds, all = (l, x) => l.length && l.every(v => v === x);
      const blinks = async (from, to) => { const l = await leds(); return all(l.slice(from, to), "ffffff") && l.every((x, i) => i >= from && i < to || x === "000000"); };
      await ph.click("[data-tab=settings]"); await ph.click("#setup-btn"); assert.strictEqual(await step(), "8 connectors"); await ph.click("#setup-next");
      // Connector 1 still has its first 120 LEDs, so it counts as new: where, how many, which colors, which way.
      await until("1 blinks alone", () => blinks(0, 120)); assert(await ph.isDisabled("#setup-next"));
      await ph.click("[data-spot=tail-l]"); assert.strictEqual(await ph.textContent("#setup-title"), "Driver taillight"); await ph.click("#setup-next");
      assert(!(await ph.isVisible("#setup-boost-row"))); await ph.selectOption("#setup-type", "rgbw"); assert(await ph.isVisible("#setup-boost-row")); await ph.selectOption("#setup-type", "rgb"); await ph.fill("#setup-leds", "11"); await ph.press("#setup-leds", "Enter"); await ph.click("[data-add='1']"); await until("12 white", async () => { const l = await leds(); return l.length === 12 && all(l, "ffffff"); });
      await ph.click("#setup-next"); await until("red", async () => all(await leds(), "ff0000")); await ph.click("[data-see=G]"); await until("green", async () => all(await leds(), "00ff00")); await ph.click("[data-see=R]");
      await until("a light runs", async () => { const l = await leds(); return l.includes("000000") && l.some(x => x !== "000000"); }); await ph.click("[data-way='1']"); await ph.click("#setup-next");
      // Connector 2 is not in use: it gets LEDs to blink, and none again when nothing is there.
      await until("2 blinks alone", () => blinks(12, 42)); assert.strictEqual(await step(), "Connector 2 of 8"); await ph.click("#setup-no");
      await until("3 blinks alone", () => blinks(12, 42)); assert.strictEqual(await step(), "Connector 3 of 8");
      await ph.click("[data-spot=under]"); await ph.click("#setup-next"); await ph.selectOption("#setup-type", "rgbw"); assert(!(await ph.isVisible("#setup-boost-row")), "no brakes, no boost"); await ph.selectOption("#setup-type", "rgb"); await ph.click("#setup-next"); await ph.click("#setup-no"); await ph.selectOption("#setup-type", "rgbw"); await ph.click("#setup-next"); await ph.click("[data-see=R]"); await ph.click("[data-see=G]");
      await until("4 blinks", () => blinks(42, 72));
      if (shots) { await ph.click("[data-spot=head-r]"); await sleep(300); await ph.screenshot({ path: shots + "/phone-setup.png" }); }
      // Leaving halfway: 4 is empty again, and the scene is back.
      await ph.click("#setup-back"); await until("the scene is back", async () => { const l = await leds(); return l.length === 42 && all(l, "0000ff"); });
      const row = n => ph.textContent(`[data-output='${n}']`);
      assert(/Driver taillight.*12 LEDs, 5V RGB, Rear, left blinker, brake/.test(await row(0)), await row(0)); assert(/Not used/.test(await row(1))); assert(/Underglow.*30 LEDs, 5V RGBW/.test(await row(2)), await row(2)); assert(/Not used/.test(await row(3)));
      await ph.click("[data-output='0']"); assert.strictEqual(await ph.inputValue("#led-order"), "RGB"); assert.strictEqual(await ph.inputValue("#out-flip"), "1"); assert.strictEqual(await ph.inputValue("#out-side"), "rear");
      // The app closes while it tries out an unused connector: the next connection empties it.
      await ph.click("#output-back"); await ph.click("#setup-btn"); await ph.click("#setup-next"); await until("known", async () => await ph.locator("[data-spot=tail-l].active").count()); await ph.click("#setup-next"); await until("2 is tried", () => blinks(12, 42));
      await ph.reload(); await ph.click("[data-tab=settings]"); await ph.click("[data-connect=BLE]"); await until("emptied", async () => /Not used/.test(await row(1)) && (await leds()).length === 42);
      await ph.click("#power-btn"); await ph.click("[data-output='0']");
      // The second time it only asks where, and all the way through ends with the list.
      await ph.click("#output-back"); await ph.click("#setup-btn"); await ph.click("#setup-next"); await until("known", async () => await ph.locator("[data-spot=tail-l].active").count()); await ph.click("#setup-next");
      for (let n = 2; n <= 8; n++) { await until("connector " + n, async () => (await step()) === `Connector ${n} of 8`); await ph.click(n === 3 ? "#setup-next" : "#setup-no"); }
      await until("all set", async () => (await ph.textContent("#setup-title")) === "All set"); await until("two in the list", async () => await ph.locator("#setup-list .row").count() === 2);
      // With the wheel on the other side, driver and passenger swap.
      await ph.click("#setup-no"); await ph.click("[data-wheel=right]"); await ph.click("#setup-back"); await until("renamed", async () => /Passenger taillight/.test(await row(0)));
      await until("the scene is back again", async () => { const l = await leds(); return l.length === 42 && all(l, "0000ff"); });
      await h.end();
    },

    async "custom signals become an animation that lights the right LEDs"() {
      const h = await board(), ph = await open(await browser.newContext(devices["Pixel 7"]), "phone signals", "/", h, [2]);
      await ph.click("[data-tab=settings]"); await ph.click("[data-connect=BLE]"); await until("connected", async () => (await ph.textContent("#conn-device")) === "OCC-RGB-TEST");
      await until("startup is over", async () => (await h.dump()).leds.every(x => x === "000000"));
      // Left and right taillight, one of them turned around; a bar across the front; an underglow without a job.
      const outs = [{ leds: 8, side: "rear", jobs: 5 }, { leds: 8, side: "rear", jobs: 6, flip: true }, { leds: 16, side: "front", jobs: 3 }, { leds: 10, side: "left", jobs: 0 }];
      const plays = async (kind, use, color = "ffffff") => {
        await ph.evaluate(async ([outs, kind, use]) => {
          const c = await StudioHost.connect(); outs.forEach((o, n) => c.setOutput(n, o));
          for (const k in use) if (use[k].project) use[k] = Object.assign({ d: SIGNALS.studio(use[k].project) }, use[k]);
          const blob = SIGNALS.compile(outs, kind, use, 800, "Test light"); if (blob.name.indexOf("Test light#") || blob.bytes.length > 8000) throw new Error(blob.name + " " + blob.bytes.length);
          await c.upload(blob);
        }, [outs, kind, use]);
        let l; await until("it plays", async () => { l = (await h.dump()).leds; return l.length === 42 && l.some(x => x !== "000000") && l.every(x => x === "000000" || x === color); });
        return l.map((x, i) => x === color ? i : -1).filter(i => i >= 0).join();
      };
      // A Studio light in the order it is wired. The same board on both sides needs its left one mirrored.
      const project = lit => ({ name: "x", layout: { leds: [...Array(8).keys()].map(i => ({ id: i, x: i * 10, y: 0, address: i })) }, duration: 800, blocks: [{ start: 0, length: 800, inType: "hold", outType: "hold", colors: Object.fromEntries(lit.map(i => [i, "#00aaff"])) }] });
      const got = await ph.evaluate(([p]) => { const d = SIGNALS.studio(p); return [d.n, d.both, d.strong, SIGNALS.between({ d }, "tail", 1, 0, .3, .5) > .5, SIGNALS.between({ d }, "tail", 0, .7, 1, .5)]; }, [project([0, 1])]); assert.deepStrictEqual(got, [8, false, false, true, 0]);
      const white = lit => { const p = project(lit); for (const k in p.blocks[0].colors) p.blocks[0].colors[k] = "#ffffff"; return p; };
      // The switchback is for blinkers in front only. A startup keeps its colors, and plays at the back, in front, or on the LEDs it was made for.
      const red = (lit, at) => { const p = project(lit); for (const k in p.blocks[0].colors) p.blocks[0].colors[k] = "#ff0000"; p.layout.leds.forEach(l => l.address += at || 0); return p; };
      assert.strictEqual(await plays("back", { back: { project: white([0]) } }), "23,24");
      assert.strictEqual(await plays("startup", { back: { project: red([0]) } }, "ff0000"), "0,8"); assert.strictEqual(await plays("startup", { back: { project: red([0]), where: "front" } }, "ff0000"), "23,24"); assert.strictEqual(await plays("startup", { back: { project: red([0, 1], 30), where: "car" } }, "ff0000"), "30,31");
      // What the road and the controller ask for: brakes start lit, taillights never go dark, and a small output is not left without light.
      const rules = await ph.evaluate(([p]) => {
        const late = JSON.parse(JSON.stringify(p)); late.blocks[0].start = 400; late.blocks[0].length = 400; const m = { d: SIGNALS.studio(late) };
        const bytes = b => { const n = 12 + b.bytes[5], rd = i => b.bytes[i] | b.bytes[i + 1] << 8, runs = rd(n + 18), clip = n + 27 + runs * 7, cols = rd(clip), pal = rd(clip + 2); return { frames: rd(n + 25), cols, body: [...b.bytes.slice(clip + 4 + pal * 3)] }; };
        const one = [{ leds: 8, side: "rear", jobs: 4 }], brake = bytes(SIGNALS.compile(one, "brake", { back: m }, 400, "x")), tail = bytes(SIGNALS.compile(one, "tail", { back: m }, 800, "x")), tiny = bytes(SIGNALS.compile([{ leds: 2, side: "rear", jobs: 5 }, { leds: 1, side: "rear", jobs: 4 }], "brake", { back: m }, 400, "x"));
        const per = c => [...Array(c.frames).keys()].map(f => Math.max(...c.body.slice(f * c.cols, (f + 1) * c.cols)));
        return [SIGNALS.between(m, "brake", 0, 0, 1, 0) > 0, per(brake)[0], Math.min(...per(tail)) > 10, Math.max(...per(tail)), tiny.body.slice(0, tiny.cols).includes(31)];
      }, [white([2])]); assert.deepStrictEqual(rules, [true, 31, true, 31, true]);
      const both = xs => ph.evaluate(xs => SIGNALS.studio({ layout: { leds: xs.map((x, i) => ({ id: i, x, y: 0, address: i })) }, duration: 500, blocks: [{ start: 0, length: 500, colors: { 0: "#ffffff" } }] }).both, xs);
      assert.deepStrictEqual([await both([0, 30, 60, 90]), await both([0, 10, 20, 100, 110, 120]), await both([0, 10])], [false, true, false], "one light or two");
      assert.strictEqual(await plays("brake", { back: { project: white([0]) } }), "0,8"); assert.strictEqual(await plays("brake", { back: { project: white([0]), same: true } }), "7,8");
      // On a bar across, the end of the light that is outside is outside on both halves. The front can have its own.
      assert.strictEqual(await plays("blinker", { back: { project: white([0]) } }), "0,8,23,24"); assert.strictEqual(await plays("blinker", { back: { project: white([0]) }, front: { project: white([7]) } }), "0,8,16,31"); assert.strictEqual(await plays("blinker", { back: { project: white([0]) }, front: { project: white([0]), flip: true } }), "0,8,16,31");
      await h.end();
    },

    async "custom signals on the car: picked on the phone, played by the controller"() {
      const h = await board(), ph = await open(await browser.newContext(devices["Pixel 7"]), "phone car", "/", h, [2]);
      await ph.click("[data-tab=settings]"); await ph.click("[data-connect=BLE]"); await until("connected", async () => (await ph.textContent("#conn-device")) === "OCC-RGB-TEST");
      // Taillights 0-11 and 12-23, a bar across the front 24-33, underglow 34-43.
      await ph.evaluate(async () => { const c = await StudioHost.connect(); [{ leds: 12, side: "rear", jobs: 5 }, { leds: 12, side: "rear", jobs: 6 }, { leds: 10, side: "front", jobs: 3 }, { leds: 10, side: "left", jobs: 0 }].forEach((o, n) => c.setOutput(n, o)); });
      await until("outputs set", async () => (await h.dump()).leds.length === 44);
      const ids = [...Array(12).keys()], paint = c => Object.fromEntries(ids.map(i => [i, c])), block = o => Object.assign({ name: "b", inType: "hold", inDur: 0, outType: "hold", outDur: 0, colors: paint("#0055ff") }, o);
      const light = (name, duration, blocks) => ({ name: "l.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ version: 5, name, layout: { nodeRadius: 8, leds: ids.map(i => ({ id: i, x: i * 20, y: 0, address: i, zone: 0 })) }, zones: [], duration, loop: true, blocks })) });
      const sweep = light("Sweep", 800, [block({ start: 0, length: 400, effect: { type: "wipe", order: "right", size: 0, cycle: 400, fit: true } }), block({ start: 400, length: 160 })]);
      const part = async () => { const l = (await h.dump()).leds; return { l: l.slice(0, 12), r: l.slice(12, 24), f: l.slice(24, 34), glow: l.slice(34) }; }, all = (l, x) => l.every(v => v === x), D = () => h.last.driving;
      const custom = async (open, file) => { await ph.click("[data-tab=driving]"); await open(); await ph.setInputFiles("#pick-file", file); await ph.click("#pick-back"); };
      await custom(() => ph.click("[data-blinker=custom]"), sweep); await until("blinker is on the controller", async () => D().blinker.style === "custom" && /^Sweep#/.test(D().blinker.mine));
      const amber = "ff8800", off = "000000"; h.car(1, 0, 0);
      await until("runs outwards", async () => { const x = await part(), n = x.l.filter(v => v !== off).length; return n > 2 && n < 10 && all(x.l.slice(0, n), amber) && all(x.l.slice(n), off); });
      await until("left is all lit", async () => { const x = await part(); return all(x.l, amber) && all(x.f.slice(0, 5), amber) && all(x.f.slice(5), off) && all(x.r, off) && all(x.glow, off); });
      await until("and dark in between", async () => all((await part()).l, off));
      await ph.click("[data-rear=red]"); await until("red at the back, amber in front", async () => { const x = await part(); return all(x.l, "ff0000") && all(x.f.slice(0, 5), amber); }); h.car(0, 0, 0);
      // Brakes: from the inside out, then solid. It begins where the design has light.
      await custom(() => ph.click("[data-brake=custom]"), light("Late", 300, [block({ start: 100, length: 200 })])); await until("brake is there", async () => /^Late#/.test(D().brake.mine)); await sleep(1700);
      h.car(0, 0, 1); await sleep(90); { const x = await part(); assert(all(x.l, "ff0000") && all(x.r, "ff0000") && all(x.f, off), "lit right away"); } await sleep(700); assert(all((await part()).r, "ff0000"), "stays on"); h.car(0, 0, 0);
      // With brake boost, white in the design means red and white LEDs together, and red the red ones alone. Without any white it is all boosted.
      const wire = async n => { const w = await h.wire(n), l = []; for (let i = 0; i < w.length; i += 4) l.push(w[i + 1] + "/" + w[i + 3]); return l; };
      await ph.evaluate(async () => { const c = await StudioHost.connect(); c.latest("config", { maxMa: 60000 }); c.setOutput(0, { type: "rgbw", boost: true }); });
      const half = light("Half", 400, [block({ start: 0, length: 400, colors: Object.fromEntries(ids.map(i => [i, i < 6 ? "#ff0000" : "#ffffff"])) })]);
      await ph.click("[data-design=brake]"); await ph.setInputFiles("#pick-file", half); await until("says so", async () => /white parts light up red and white/.test(await ph.textContent("#pick-note"))); await until("half is there", async () => /^Half#/.test(D().brake.mine)); await sleep(400);
      h.car(0, 0, 1); await sleep(120); assert.deepStrictEqual(await wire(0), ids.map(i => i < 6 ? "255/0" : "255/255")); assert(all((await part()).r, "ff0000"), "the other side has no boost"); await sleep(600); assert(all(await wire(0), "255/255"), "then all of it"); h.car(0, 0, 0);
      await ph.setInputFiles("#pick-file", light("Plain", 400, [block({ start: 0, length: 400, colors: paint("#ff0000") })])); await until("says so too", async () => /All of it is boosted/.test(await ph.textContent("#pick-note"))); await until("plain is there", async () => /^Plain#/.test(D().brake.mine)); await sleep(400);
      h.car(0, 0, 1); await sleep(120); assert(all(await wire(0), "255/255"), "no white: boosted as before"); h.car(0, 0, 0);
      await ph.setInputFiles("#pick-file", light("Late", 300, [block({ start: 100, length: 200 })])); await until("late again", async () => /^Late#/.test(D().brake.mine)); await ph.evaluate(async () => (await StudioHost.connect()).setOutput(0, { type: "rgb", boost: false })); await ph.click("#pick-back");
      // Taillights: dim red, never dark, also while a scene plays on the rest.
      await custom(() => ph.click("[data-tail=custom]"), light("Halo", 1000, [block({ start: 0, length: 500 })])); await until("tail is there", async () => /^Halo#/.test(D().tail.mine));
      await ph.click("[data-tab=scenes]"); await ph.click("[data-cat=Solid]"); await ph.click('[data-scene="Solid Blue"]'); await until("blue around, red behind", async () => { const x = await part(); return all(x.glow, "0000ff") && x.l.every(v => /^[1-7].0000$/.test(v)); });
      for (let i = 0; i < 12; i++) { assert((await part()).l.some(v => parseInt(v.slice(0, 2), 16) > 10), "never dark"); await sleep(90); }
      // Startup and switchback.
      await custom(() => ph.selectOption("#startup-anim", "custom"), light("Hello", 1200, [block({ start: 0, length: 1200 })])); await until("startup is there", async () => /^Hello#/.test(D().startupMine) && D().startup === "custom");
      await custom(() => ph.click("[data-back=custom]"), light("Return", 1000, [block({ start: 0, length: 1000, inType: "linear", inDur: 900 })])); await until("switchback is there", async () => D().back.style === "custom" && /^Return#/.test(D().back.mine));
      h.car(1, 0, 0); await until("front blinks", async () => all((await part()).f.slice(0, 5), amber)); h.car(0, 0, 0); await until("the scene fades back in", async () => { const v = (await part()).f[0], b = parseInt(v.slice(4), 16); return v.slice(0, 4) === "0000" && b > 20 && b < 200; }, 9000); await until("all the way", async () => all((await part()).f, "0000ff"));
      // Another LED count: the controller falls back to its own, and the app sends them again.
      const was = [D().blinker.mine, D().brake.mine]; await ph.evaluate(async () => { (await StudioHost.connect()).setOutput(0, { leds: 10 }); });
      await until("sent again", async () => /^Sweep#/.test(D().blinker.mine) && /^Late#/.test(D().brake.mine) && /^Halo#/.test(D().tail.mine) && /^Hello#/.test(D().startupMine) && /^Return#/.test(D().back.mine) && D().blinker.mine !== was[0] && D().brake.mine !== was[1], 15000);
      assert.deepStrictEqual(ph.alerts, []); assert(await ph.locator("#toast.hidden").count(), await ph.textContent("#toast"));
      await h.end();
    },

    async "show mode: friends change only the lights made for it, unless you're parked"() {
      const h = await board(), ph = await open(await browser.newContext(devices["Pixel 7"]), "phone show", "/", h, [2]);
      await ph.click("[data-tab=settings]"); await ph.click("[data-connect=BLE]"); await until("connected", async () => (await ph.textContent("#conn-device")) === "OCC-RGB-TEST"); assert(await ph.isVisible("#show-part"));
      await ph.evaluate(async () => { const c = await StudioHost.connect(); [{ leds: 10, side: "rear", jobs: 5, name: "Driver taillight" }, { leds: 10, side: "left", jobs: 0, name: "Driver underglow" }, { leds: 4, side: "front", jobs: 9 }].forEach((o, n) => c.setOutput(n, o)); c.latest("set", { brightness: 100 }); c.latest("config", { maxMa: 60000 }); });
      await until("outputs set", async () => (await h.dump()).leds.length === 24);
      const part = async () => { const l = (await h.dump()).leds; return { tail: l.slice(0, 10), glow: l.slice(10, 20), head: l.slice(20) }; }, all = (l, x) => l.every(v => v === x), blue = "0000ff", off = "000000", row = n => ph.textContent(`[data-output='${n}']`);
      await ph.click("[data-tab=scenes]"); await ph.click("[data-cat=Solid]"); await ph.click('[data-scene="Solid Blue"]'); await until("all blue on my own", async () => all((await h.dump()).leds, blue));
      // In sync nothing is labelled yet, so nothing takes part, and the app says why.
      await ph.click("[data-tab=friends]"); await ph.click(".toggle:has(#friend-sync)"); await ph.click("#share-code-btn"); await until("nobody takes part", async () => await ph.isVisible("#joins-note") && all((await h.dump()).leds, off));
      await ph.click("#joins-btn"); assert(await ph.isVisible("#show-mode ~ .toggle-track"));
      await ph.click("[data-output='1']"); await ph.click(".toggle:has([data-job='32'])"); await ph.click("#output-back"); await ph.click("[data-output='2']"); await ph.click(".toggle:has(#job-drl)"); assert(!(await ph.isChecked("[data-job='1']"))); await ph.click("#output-back"); assert(/underglow or accent/.test(await row(1)) && /DRL only/.test(await row(2)));
      await until("only the lights for looks", async () => { const x = await part(); return all(x.glow, blue) && all(x.head, blue) && all(x.tail, off); }); await ph.click("[data-tab=friends]"); await until("no more note", async () => !(await ph.isVisible("#joins-note")));
      // Parked: everything plays, and the brake still goes over it.
      await ph.click("[data-tab=settings]"); await ph.click(".toggle:has(#show-mode)"); await until("everything plays", async () => all((await h.dump()).leds, blue)); h.car(0, 0, 1); await until("brakes go over it", async () => { const x = await part(); return all(x.tail, "ff0000") && all(x.glow, blue); }); h.car(0, 0, 0);
      await ph.click(".toggle:has(#show-mode)"); await until("back on the road", async () => all((await part()).tail, off));
      // Signals are always at full brightness, whatever the slider says.
      await ph.evaluate(async () => { (await StudioHost.connect()).latest("set", { brightness: 40 }); }); h.car(0, 0, 1); await until("dim show, full brakes", async () => { const x = await part(); return all(x.tail, "ff0000") && x.glow.every(v => /^0000[1-9a]/.test(v)); }); h.car(0, 0, 0);
      // The taillight has a brightness of its own.
      await ph.click("[data-tab=driving]"); await ph.click("[data-tail=on]"); const red = async () => parseInt((await part()).tail[0].slice(0, 2), 16); await until("tail is on", async () => await red() > 40); const half = await red();
      await ph.evaluate(() => { const e = document.getElementById("tail-level"); e.value = 20; e.dispatchEvent(new Event("input", { bubbles: true })); }); await until("dimmer", async () => { const v = await red(); return v > 0 && v < half * .7; }); await until("20 percent", async () => h.last.driving.tail.level === 20);
      // Brake boost: only offered for an RGBW brake light. Off until someone says there is a red lens.
      await ph.click("[data-tab=settings]"); await ph.click("[data-output='0']"); assert(!(await ph.isVisible("#boost-row"))); await ph.selectOption("#led-type", "rgbw"); assert(await ph.isVisible("#boost-row") && !(await ph.isChecked("#boost")));
      await ph.click(".toggle:has(#boost)"); await ph.click("#output-back"); assert(/brake boost/.test(await row(0))); await until("boost is on the controller", async () => await ph.evaluate(async () => { const r = await (await StudioHost.connect()).request("out.list"); return r.items[0].boost === true; }));
      await ph.click("[data-output='1']"); assert(!(await ph.isVisible("#boost-row"))); await ph.click("#output-back");
      // An underglow can't be a signal: giving it one takes the label away.
      await ph.click("[data-tab=settings]"); await ph.click("[data-output='1']"); await ph.click(".toggle:has([data-job='4'])"); assert(!(await ph.isChecked("[data-job='32']")) && await ph.isChecked("[data-job='4']"));
      if (shots) await ph.screenshot({ path: shots + "/phone-jobs.png" });
      await h.end();
    },

    async "a phone that turns the lamps picture into HDR still shows a dark car, not a white one"() {
      // What iPhones did after the showroom had copied that picture on a 2D canvas: every value went through the PQ curve.
      const bright = async hdr => {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 700 } });
        if (hdr) await ctx.addInitScript(() => {
          const G = WebGLRenderingContext.prototype, real = G.texImage2D, pq = [...Array(256).keys()].map(v => { const l = Math.pow(v / 255, .1593017578); return v ? Math.round(255 * Math.pow((.8359375 + 18.8515625 * l) / (1 + 18.6875 * l), 78.84375)) : 0; });
          G.texImage2D = function (...a) {
            const p = a[5];
            if (a.length === 6 && p && p.width === 2280) { const c = Object.assign(document.createElement("canvas"), { width: p.width, height: p.height }), g = c.getContext("2d"); g.drawImage(p, 0, 0); const d = g.getImageData(0, 0, c.width, c.height); d.data.forEach((v, i) => { if (i % 4 < 3) d.data[i] = pq[v]; }); a[5] = d; }
            return real.apply(this, a);
          };
        });
        const ph = await open(ctx, "phone hdr" + hdr, "/"), png = async sel => (await ph.locator(sel).screenshot()).toString("base64");
        const mean = src => ph.evaluate(async b => { const i = new Image(); i.src = "data:image/png;base64," + b; await i.decode(); const c = document.createElement("canvas"); c.width = 40; c.height = 24; const g = c.getContext("2d"); g.drawImage(i, 0, 0, 40, 24); return g.getImageData(0, 0, 40, 24).data.reduce((n, v, k) => k % 4 < 3 ? n + v : n, 0) / 2880; }, src);
        let m; await until("the car is drawn", async () => (m = await mean(await png("#car-front"))) > 4); const one = m;
        await ph.click("[data-tab=friends]"); await ph.click(".toggle:has(#pretend-on)"); await ph.click("#car-back"); await until("the showroom too", async () => await ph.isVisible("#car-room") && (m = await mean(await png("#car-room"))) > 8);
        await ctx.close(); return [one, m];
      };
      const [good, bad] = await Promise.all([bright(0), bright(1)]); good.forEach((v, i) => assert(bad[i] < v * 1.6 + 6 && v < 90, JSON.stringify([good, bad])));
    },

    async "two bikes side by side, each with its own phone"() {
      const hs = [await board(0xA1), await board(0xB2)], ph = [];
      hs[0].onSync = p => hs[1].cmd("Y " + p); hs[1].onSync = p => hs[0].cmd("Y " + p);
      for (const [i, h] of hs.entries()) {
        const p = await open(await browser.newContext(devices["Pixel 7"]), "bike" + i, "/", h, [2]); ph.push(p);
        await p.click("[data-tab=settings]"); await p.click("[data-connect=BLE]"); await until("connected", async () => (await p.textContent("#conn-device")) === "OCC-RGB-TEST");
        await p.click("[data-tab=friends]"); await p.click(".toggle:has(#friend-sync)");
      }
      await ph[0].click("#share-code-btn"); const code = await ph[0].textContent("#my-code"); assert(/^\d{6}$/.test(code));
      await ph[1].click("#enter-code-btn"); await ph[1].fill("#friend-code-input", code); await ph[1].click("#pair-btn");
      await until("they see each other", async () => /OCC-RGB-00B2/.test(await ph[0].textContent("#lineup")) && /OCC-RGB-00A1/.test(await ph[1].textContent("#lineup")));
      await until("clash explained", async () => /spot 1 too/.test(await ph[1].textContent("#lineup-note")));
      await ph[1].click("#spot-more"); await until("sorted out", async () => /Left to right/.test(await ph[0].textContent("#lineup-note")));
      await ph[0].click("[data-mode='1']"); await ph[0].click('[data-group="Knight Rider"]');
      await until("friend's phone follows", async () => await ph[1].locator('[data-group="Knight Rider"].active').count() && await ph[1].locator(".mode-item.active[data-mode='1']").count());
      if (shots) { await ph[0].screenshot({ path: shots + "/phone-friends.png" }); await ph[0].locator("#mode-list").scrollIntoViewIfNeeded(); await ph[0].evaluate(() => document.getElementById("mode-list").scrollIntoView()); await sleep(300); await ph[0].screenshot({ path: shots + "/phone-friends2.png" }); }
      // With friends only lights for looks play along: these are underglow.
      for (const h of hs) for (let n = 0; n < 4; n++) h.rx(0, JSON.stringify({ id: 1, cmd: "out.set", n, jobs: 32 }) + "\n");
      // The light leaves one bike and enters the other, back and forth.
      let hand = 0, was = null; const lit = l => l.some(x => parseInt(x.slice(0, 2), 16) > 200);
      await until("bounces between them", async () => { const [a, b] = await Promise.all(hs.map(h => h.dump())); const now = lit(a.leds) && !lit(b.leds) ? 0 : lit(b.leds) && !lit(a.leds) ? 1 : was; if (was !== null && now !== was) hand++; was = now; return hand >= 4; }, 9000);
      // One of them runs the lights: the friend's phone says who, and puts back what it tried.
      assert(/anyone in the group/.test(await ph[1].textContent("#lead-text"))); await ph[0].click(".toggle:has(#group-lead)");
      await until("friend is told", async () => /OCC-RGB-00A1 is running the lights/.test(await ph[1].textContent("#lead-text")) && await ph[1].isDisabled("#group-lead"));
      if (shots) { await ph[0].locator("#lead-row").scrollIntoViewIfNeeded(); await ph[0].screenshot({ path: shots + "/lead-0.png" }); await ph[1].locator("#lead-row").scrollIntoViewIfNeeded(); await ph[1].screenshot({ path: shots + "/lead-1.png" }); }
      await ph[1].click('[data-group="Comet"]'); await until("says why", async () => /OCC-RGB-00A1 is running/.test(await ph[1].textContent("#toast")));
      await until("put back", async () => await ph[1].locator('[data-group="Knight Rider"].active').count() && !(await ph[1].locator('[data-group="Comet"].active').count())); assert(await ph[0].locator('[data-group="Knight Rider"].active').count());
      await ph[0].click(".toggle:has(#group-lead)"); await until("open to all again", async () => !(await ph[1].isDisabled("#group-lead")));
      await ph[1].click('[data-group="Comet"]'); await until("friend can again", () => ph[0].locator('[data-group="Comet"].active').count());
      // Front to back, and one big lap: only outputs with a place can join in.
      await ph[0].click("[data-convoy='1']"); await ph[0].click("[data-mode='5']"); await until("friend agrees", async () => (await ph[1].textContent("#spot-label")) === "My spot from the front" && await ph[1].locator(".mode-item.active[data-mode='5']").count());
      assert(/set where each of your outputs is/.test(await ph[0].textContent("#mode-text")));
      for (const h of hs) for (const [n, side] of ["front", "right", "rear", "left"].entries()) h.rx(0, JSON.stringify({ id: 1, cmd: "out.set", n, leds: 20, side }) + "\n");
      await until("hint gone", async () => !/set where/.test(await ph[0].textContent("#mode-text")));
      await ph[0].click('[data-group="Pink Loop"]'); const pink = new Set();
      await until("lap uses the lead's front and sides, the last one's sides and rear", async () => {
        for (const [v, h] of hs.entries()) { const l = (await h.dump()).leds; if (l.length !== 80) return false; ["front", "right", "rear", "left"].forEach((side, n) => { if (l.slice(n * 20, n * 20 + 20).includes("ff2d95")) pink.add(v + side); }); }
        assert(!pink.has("0rear") && !pink.has("1front")); return pink.size === 6;
      }, 12000);
      if (shots) { await ph[0].evaluate(() => scrollTo(0, 0)); await sleep(300); await ph[0].screenshot({ path: shots + "/phone-friends.png", fullPage: true }); }
      for (const h of hs) await h.end();
    },

    async "video on the fang board, 12V LEDs"() {
      const h = await board(), ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } }), st = await open(ctx, "studio video", "/editor/", h, [0]);
      await st.click("[data-board=gils-fang-84]"); await until("board loaded", async () => /84 LEDs/.test(await st.textContent("#led-count")));
      await st.click("[data-mode=map]"); await st.keyboard.press("Control+a"); await st.check("#quick-zigzag"); await st.click("#btn-quick-number");
      const saved = async () => { const [d] = await Promise.all([st.waitForEvent("download"), st.click("#btn-export")]); return JSON.parse(fs.readFileSync(await d.path())); };
      let p = await saved(); assert.deepStrictEqual(p.layout.leds.slice(0, 24).map(l => l.address), [0,1,2,3,4,5,6,7,8,9,10, 21,20,19,18,17,16,15,14,13,12,11, 22,23]);
      assert.strictEqual(new Set(p.layout.leds.map(l => l.address)).size, 84);
      await st.click("#ctl-btn"); await st.click("[data-connect=USB]"); await until("connected", async () => (await st.textContent("#ctl-label")) === "OCC-RGB-TEST");
      await st.selectOption("#ctl-type", "rgb12"); await st.selectOption("#ctl-order", "RGB");
      await until("12V set", () => st.evaluate(() => 1).then(async () => { const m = h.last; return m && m.volts === 12 && m.order === "RGB" && !m.rgbw; }));

      // A real video file: red left half and blue right half, then all green.
      await st.click("[data-mode=animate]");
      await st.setInputFiles("#video-file", process.env.CLIP || path.join(__dirname, "clip.webm"));
      await until("placing", () => st.isVisible("#video-panel"));
      const px = async () => { const l = (await h.dump()).leds; return p.layout.leds.map(x => l[x.address].match(/../g).map(v => parseInt(v, 16))); };
      const near = (c, r, g, b) => Math.abs(c[0] - r) < 40 && Math.abs(c[1] - g) < 40 && Math.abs(c[2] - b) < 40;
      await until("preview on the real LEDs while placing", async () => { const c = await px(); return near(c[0], 255, 0, 0) && near(c[10], 0, 0, 255); });
      if (shots) await st.screenshot({ path: shots + "/studio-video.png" });
      await st.click("#vid-add"); await until("on the timeline", async () => !(await st.isVisible("#video-panel")), 20000);
      p = await saved(); assert(p.blocks[0].video.frames >= 38 && p.blocks[0].video.frames <= 41, "frames " + p.blocks[0].video.frames);
      await st.click("#btn-send"); await until("saved", async () => /^Saved/.test(await st.textContent("#send-status")), 15000);
      await until("clip: red and blue", async () => { const c = await px(); return near(c[0], 255, 0, 0) && near(c[10], 0, 0, 255); });
      await until("clip: green", async () => (await px()).every(c => near(c, 0, 255, 0)));

      // The built-in eye blinks.
      await st.check("#live-preview"); await st.click("#btn-eye"); await st.selectOption("#vid-eye-style", "fill"); 
      const lit = async () => (await px()).filter(c => c[1] > 100).length;
      await until("eye open", async () => (await lit()) > 45); await until("eye shut", async () => (await lit()) < 8, 9000);
      await st.selectOption("#vid-eye-style", "angry"); await sleep(700);
      if (shots) await st.screenshot({ path: shots + "/studio-eye.png" });
      await st.click("#vid-add"); await until("eye added", async () => !(await st.isVisible("#video-panel")), 20000);
      p = await saved(); assert.strictEqual(p.blocks[0].name, "Blinking eye");
      await st.click("#btn-send"); await until("saved", async () => /^Saved/.test(await st.textContent("#send-status")), 20000);
      if (shots) await st.screenshot({ path: shots + "/studio-eye2.png" });
      assert.deepStrictEqual(st.alerts, []);
      await h.end(); return Math.round(p.blocks[0].video.frames) + " frame eye";
    },

    async "effects: drag in, tweak, same on the LEDs live and saved"() {
      const h = await board(), ctx = await browser.newContext({ viewport: { width: 1360, height: 820 } }), st = await open(ctx, "studio fx", "/editor/", h, [0]);
      await st.setInputFiles("#file-input", file({ ...project, blocks: [] }));
      await st.click("[data-mode=animate]");
      const rows = async () => { const [d] = await Promise.all([st.waitForEvent("download"), st.click("#btn-export")]); return JSON.parse(fs.readFileSync(await d.path())).blocks; };
      const tl = await st.locator("#timeline-canvas").boundingBox();
      // New block where it is dropped, on every LED.
      await st.dragAndDrop("[data-effect=chase]", "#timeline-canvas", { targetPosition: { x: 120 + (tl.width - 150) / 2, y: 60 } });
      let b = await rows();
      assert.strictEqual(b.length, 1); assert.strictEqual(b[0].effect.type, "chase"); assert.strictEqual(Object.keys(b[0].colors).length, 12);
      assert(Math.abs(b[0].start - 1000) <= 50, "lands at the drop time, got " + b[0].start);
      // Dropping on a block changes that block.
      await st.dragAndDrop("[data-effect=comet]", "#timeline-canvas", { targetPosition: { x: 120 + (tl.width - 150) * 0.5, y: 39 } });
      b = await rows(); assert.strictEqual(b.length, 1); assert.strictEqual(b[0].effect.type, "comet"); assert.strictEqual(b[0].name, "Comet");
      // Only the chosen LEDs: box-select the left half, then click a tile.
      const box = await st.locator("#main-canvas").boundingBox();
      await st.mouse.move(box.x + 5, box.y + 5); await st.mouse.down(); await st.mouse.move(box.x + box.width / 2, box.y + box.height - 5, { steps: 4 }); await st.mouse.up();
      await st.click("[data-effect=wipe]");
      b = await rows(); assert.strictEqual(b.length, 2); assert.deepStrictEqual(Object.keys(b[0].colors), ["0", "1", "2", "3", "4", "5"]); assert(b[0].effect.fit);
      // Settings, and removing the effect.
      await st.selectOption("#fx-type", "theater"); await st.selectOption("#fx-order", "ends");
      await st.fill("#fx-cycle", "350"); await st.press("#fx-cycle", "Enter");
      await st.evaluate(() => { const s = document.getElementById("fx-size"); s.value = 60; s.dispatchEvent(new Event("input", { bubbles: true })); });
      b = await rows(); assert.deepStrictEqual(b[0].effect, { type: "theater", order: "ends", size: 60, cycle: 350, fit: false });
      await st.selectOption("#fx-type", ""); assert(!("effect" in (await rows())[0]));
      await st.click("#btn-block-delete");

      // On the LEDs: live while playing, then the saved copy.
      await st.click("#ctl-btn"); await st.click("[data-connect=USB]");
      await until("connected", async () => (await st.textContent("#ctl-label")) === "OCC-RGB-TEST");
      assert(/500 mA/.test(await st.textContent("#power-note")));
      const seen = new Set(), moving = async () => { const l = (await h.dump()).leds.slice(0, 12).join(); if (/[1-9a-f]/.test(l)) seen.add(l); return seen.size > 8; };
      await st.click("#btn-play"); await until("moves live", moving);
      if (shots) await st.screenshot({ path: shots + "/studio-fx.png" });
      await st.click("#btn-send"); await until("saved", async () => /^Saved/.test(await st.textContent("#send-status")));
      seen.clear(); await until("saved copy moves", moving);
      // Older firmware can't play effects: say so instead of failing oddly.
      const err = await st.evaluate(async p => { const c = await RGB.connectDemo(); c.info.anim = undefined; try { await c.upload(RGB.animToBlob(p)); } catch (e) { return e.message; } }, { ...project, blocks: b.map(x => ({ ...x, effect: { type: "chase", order: "strip", size: 20, cycle: 500, fit: false } })) });
      assert(/Update the firmware/.test(err), err);
      await h.end();
    },

    async "Studio panels: what shows when, sharp canvases, board stays centered"() {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 }), st = await open(ctx, "studio panels", "/editor/");
      const sees = async o => { for (const [s, v] of Object.entries(o)) assert.strictEqual(await st.isVisible(s), v, s); };
      await sees({ "#layout-tools": true, "#library": false, "#timeline-area": false, "#btn-send": false });
      await st.setInputFiles("#file-input", file(project)); await until("animate", () => st.isVisible("#library"));
      await sees({ "#layout-tools": false, "#timeline-area": true, "#btn-send": true, "#block-none": true, "#block-props": false });
      // Saving is always in reach, and nothing sticks out of a small window.
      assert(await st.evaluate(() => document.getElementById("btn-send").getBoundingClientRect().bottom <= innerHeight && [".toolbar", ".timeline-controls", ".library", "#anim-scroll"].every(s => { const e = document.querySelector(s); return e.scrollWidth <= e.clientWidth; })), "fits");
      assert(await st.evaluate(() => ["main-canvas", "timeline-canvas"].every(id => { const c = document.getElementById(id); return Math.abs(c.width - c.getBoundingClientRect().width * 2) <= 2; })), "drawn at screen resolution");
      // A block shows its own LEDs in wiring order: the top one has a dark LED, then two red ones.
      const px = (x, y) => st.evaluate(([x, y]) => [...document.getElementById("timeline-canvas").getContext("2d").getImageData(x * 2, y * 2, 1, 1).data.slice(0, 3)].join(), [x, y]);
      const tl = await st.locator("#timeline-canvas").boundingBox(), mid = 120 + (tl.width - 150) / 2;
      assert.strictEqual(await px(140, 26 + 38 - 13), "0,0,0"); assert.strictEqual(await px(mid, 26 + 38 - 13), "255,0,0"); assert.strictEqual(await px(mid, 26 + 76 - 13), "0,0,255");
      await st.mouse.click(tl.x + mid, tl.y + 45); await sees({ "#block-none": false, "#block-props": true }); assert.strictEqual(await st.inputValue("#block-name"), "top");
      // Sliders fill up to their handle when code moves them too.
      await st.click("#tl-zoom-in"); const fill = await st.evaluate(() => { const e = document.getElementById("tl-zoom"); return [parseFloat(e.style.getPropertyValue("--at")), +e.value]; }); assert(fill[1] > 0 && fill[0] === fill[1], fill.join());
      // Same spot in the middle in every mode.
      await st.click("[data-mode=map]"); const b = await st.locator("#main-canvas").boundingBox(), z = parseInt(await st.textContent("#zoom-level")) / 100;
      await st.mouse.click(b.x + b.width / 2 + (5 * 40 - 220) * z, b.y + b.height / 2); assert.strictEqual(await st.textContent("#selection-count"), "1 selected");
    },

    async "Studio: undo, autosave, Delete key, color picker out of the way"() {
      const ctx = await browser.newContext({ viewport: { width: 1360, height: 820 } }); let st = await open(ctx, "studio undo", "/editor/");
      // What Export file writes. Chromium stops after 10 downloads on a page, so this catches the file instead.
      const now = () => st.evaluate(() => { const make = URL.createObjectURL, go = HTMLAnchorElement.prototype.click; let file; URL.createObjectURL = b => (file = b, make.call(URL, b)); HTMLAnchorElement.prototype.click = () => {};
        try { document.getElementById("btn-export").click(); } finally { URL.createObjectURL = make; HTMLAnchorElement.prototype.click = go; } return file.text().then(JSON.parse); });
      const same = async (want, what) => assert.deepStrictEqual(await now(), want, what);
      const undo = () => st.keyboard.press("Control+z"), redo = () => st.keyboard.press("Control+Shift+z");
      const drag = async (x0, y0, x1, y1) => { await st.mouse.move(x0, y0); await st.mouse.down(); await st.mouse.move((x0 + x1) / 2, (y0 + y1) / 2); await st.mouse.move(x1, y1); await st.mouse.up(); };
      assert(await st.isDisabled("#btn-undo"));
      await st.click("[data-board=gils-fang-84]"); await until("board", async () => /84 LEDs/.test(await st.textContent("#led-count")));
      const s = [await now()];
      const dot = i => st.evaluate(([l, all]) => { const c = document.getElementById("canvas-container").getBoundingClientRect(), z = parseInt(document.getElementById("zoom-level").textContent) / 100;
        const mid = k => (Math.min(...all.map(a => a[k])) + Math.max(...all.map(a => a[k]))) / 2; return [c.x + c.width / 2 + (l.x - mid("x")) * z, c.y + c.height / 2 + (l.y - mid("y")) * z]; }, [s[0].layout.leds[i], s[0].layout.leds]);

      // Every kind of change is one step: move a dot, number, color, effect, drag a block, slider, typed value, delete.
      const did = async what => { const n = await now(); assert.notDeepStrictEqual(n, s[s.length - 1], what); s.push(n); };
      const [dx, dy] = await dot(0); await drag(dx, dy, dx - 40, dy + 10); await did("moved");
      await st.click("[data-mode=map]"); await st.keyboard.press("Control+a"); await st.click("#btn-quick-number"); await did("numbered");
      await st.click("[data-mode=animate]");
      const c = await st.locator("#canvas-container").boundingBox();
      await drag(c.x + 3, c.y + 3, c.x + c.width / 2, c.y + c.height - 3);
      // The picker hides none of the LEDs it is coloring.
      const free = () => st.evaluate(() => { const p = document.getElementById("color-pop").getBoundingClientRect(); return { x: p.x, y: p.y, r: p.right, b: p.bottom, h: innerHeight }; });
      const chosen = parseInt(await st.textContent("#selection-count")); assert(chosen > 20 && chosen < 60);
      const clear = async () => { const p = await free(); for (let i = 1; i < 84; i++) { const [x, y] = await dot(i); if (x < c.x + c.width / 2 - 2 && x > p.x && x < p.r && y > p.y && y < p.b) return false; } return p.b <= p.h; };
      assert(await clear(), "picker is clear of the chosen LEDs");
      await st.click(".cp-swatch >> nth=1"); await did("colored"); assert(/Block 1/.test(await st.textContent("#cp-title")));
      await undo(); assert(await st.isVisible("#color-pop")); await same(s[2], "undo a color with the picker open"); await redo(); await same(s[3], "redo");
      const p0 = await free(); await drag(p0.x + 40, p0.y + 20, p0.x + 90, p0.y + 40); const p1 = await free(); assert(Math.abs(p1.x - p0.x - 50) < 2 && Math.abs(p1.y - p0.y - 20) < 2, "picker can be dragged");
      await st.keyboard.press("Escape");
      await st.click("[data-effect=comet]"); await did("effect");
      const t = await st.locator("#timeline-canvas").boundingBox();
      await drag(t.x + 300, t.y + 45, t.x + 380, t.y + 45); await did("dragged block");
      await st.locator("#fx-size").focus(); await st.keyboard.press("ArrowRight"); await did("slider");
      await st.fill("#block-length", "1500"); await st.press("#block-length", "Enter"); await did("typed length");
      await st.focus("#block-length"); await st.keyboard.press("End"); await st.keyboard.press("Delete"); assert.strictEqual((await now()).blocks.length, 2, "Delete in a field edits the field"); await st.evaluate(() => document.activeElement.blur());
      await undo(); await redo(); await same(s[7], "field left alone");
      await st.locator("#fx-size").focus(); await st.keyboard.press("Delete"); await did("deleted block"); assert.strictEqual(s[8].blocks.length, 1); assert(await st.isVisible("#block-none"));
      await st.keyboard.press("Delete"); await same(s[8], "nothing selected, nothing deleted");
      // All the way back and forth again. It goes to the mode where the change shows.
      for (let i = 7; i >= 0; i--) { await undo(); await same(s[i], "undo to " + i); if (i === 1) assert(await st.isVisible("#prop-map")); }
      for (let i = 1; i <= 8; i++) { await st.click("#btn-redo"); await same(s[i], "redo to " + i); if (i === 8) assert(await st.isVisible("#prop-animate") && await st.isDisabled("#btn-redo")); }
      await undo(); await st.keyboard.press("Backspace"); await undo(); await same(s[7], "deleted and brought back");

      // A video clip goes and comes back whole.
      await st.setInputFiles("#video-file", path.join(__dirname, "clip.webm")); await st.click("#vid-add"); await until("clip added", async () => !(await st.isVisible("#video-panel")), 20000);
      const clip = await now(); assert(clip.blocks[0].video); await undo(); await same(s[7]); await redo(); await same(clip, "clip back");

      // Closing the page loses nothing, and New can be taken back.
      assert(/Saved in this browser/.test(await st.textContent("#save-state")));
      await st.close(); st = await open(ctx, "studio reopened", "/editor/"); await same(clip, "reopened"); assert(await st.isDisabled("#btn-undo"));
      await st.click("#btn-new"); assert.strictEqual((await now()).layout.leds.length, 0); await undo(); await same(clip, "New undone");
      await st.setInputFiles("#file-input", file(project)); await until("opened", async () => /12 LEDs/.test(await st.textContent("#led-count"))); await undo(); await same(clip, "Open undone");
      await st.evaluate(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; }); await redo(); assert(/Not saved/.test(await st.textContent("#save-state")));

      // While scanning, undo takes back a wrong click and lights that LED again.
      await st.click("#ctl-btn"); await st.click("[data-connect=Demo]"); await until("demo", async () => (await st.textContent("#ctl-label")) === "Demo controller");
      await st.click("[data-mode=map]"); await st.click("#btn-start-scan"); await st.click("#btn-scan-skip");
      const b = await st.locator("#main-canvas").boundingBox(), before = await now(); await st.mouse.click(b.x + b.width / 2 + (3 * 40 - 220) * parseInt(await st.textContent("#zoom-level")) / 100, b.y + b.height / 2);
      assert(/LED 2 is lit/.test(await st.textContent("#scan-text"))); await undo(); assert(/LED 1 is lit/.test(await st.textContent("#scan-text"))); await same(before, "scan click undone");
      assert.deepStrictEqual(st.alerts, []);
      // A short window: the whole picker is still on screen.
      await st.setViewportSize({ width: 1280, height: 640 }); await st.click("[data-mode=animate]"); const c2 = await st.locator("#canvas-container").boundingBox();
      await drag(c2.x + 3, c2.y + 3, c2.x + c2.width - 3, c2.y + c2.height - 3); const f = await free(); assert(f.y >= 0 && f.b <= f.h, JSON.stringify(f));
    },

    async "Studio on a phone, by touch: color, effects, blocks, video, scan, save"() {
      const h = await board(), ctx = await browser.newContext(devices["Pixel 7"]), st = await open(ctx, "phone studio", "/editor/", h, [2]);
      const cdp = await ctx.newCDPSession(st), touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
      const swipe = async (a, b) => { await touch("touchStart", [a]); for (let i = 1; i <= 8; i++) await touch("touchMove", [[a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8]]); await touch("touchEnd", []); };
      const s = f => st.evaluate(f), shut = () => until("panel closed", async () => !(await st.isVisible("#p-sheet")));
      const dot = i => st.evaluate(i => { const l = Studio.S.leds[i], r = document.getElementById("main-canvas").getBoundingClientRect(), q = Studio.worldToScreen(l.x, l.y); return [q.x + r.x, q.y + r.y]; }, i);
      const tapDot = async i => { await sleep(80); await st.touchscreen.tap(...await dot(i)); }, sweep = async (a, b) => { await sleep(80); await swipe(await dot(a), await dot(b)); await sleep(80); };
      const picked = () => s(() => Object.keys(Studio.S.selected).length), title = () => st.textContent("#p-title");
      for (const x of [".toolbar", "#properties", "#library", "#layout-tools"]) assert(!(await st.isVisible(x)), x);
      assert(await st.isVisible("#p-empty")); await st.tap("#p-empty [data-press-board]"); await until("board", () => s(() => Object.keys(Studio.S.leds).length === 84)); assert(!(await st.isVisible("#p-empty")));

      // Sweeps add up until a color is given, and a tap right after a quick sweep counts.
      await sweep(0, 10); assert.strictEqual(await title(), "11 LEDs"); await sweep(11, 21); await st.tap(".cp-swatch >> nth=1");
      await until("colored", () => s(() => Studio.S.blocks.length === 1 && Object.values(Studio.S.blocks[0].colors).filter(c => c === "#ff0000").length === 22));
      await tapDot(40); assert.strictEqual(await picked(), 1, "a new choice after coloring"); await tapDot(41); assert.strictEqual(await picked(), 2); await tapDot(41); assert.strictEqual(await picked(), 1, "tap again to let go");
      await st.tap(".cp-swatch >> nth=4"); await until("green", () => s(() => Studio.S.blocks[0].colors[40] === "#00ff00" && Studio.S.blocks[0].colors[0] === "#ff0000"));
      // Two fingers zoom and choose nothing; Fit goes back.
      const z = await s(() => Studio.S.zoom), [cx, cy] = await dot(40);
      await touch("touchStart", [[cx - 20, cy]]); await touch("touchStart", [[cx - 20, cy], [cx + 20, cy]]); for (let i = 1; i <= 6; i++) await touch("touchMove", [[cx - 20 - i * 8, cy], [cx + 20 + i * 8, cy]]); await touch("touchEnd", []);
      assert(await s(() => Studio.S.zoom) > z * 2); assert.strictEqual(await picked(), 1); await st.tap("#p-fit"); assert(Math.abs(await s(() => Studio.S.zoom) - z) < 0.01);
      // Pull the panel down to put it away.
      const hb = await st.locator("#p-title").boundingBox(); await swipe([hb.x + 5, hb.y + 10], [hb.x + 5, hb.y + 220]); await shut();
      const small = await s(() => { const l = Object.values(Studio.S.leds).map(l => Studio.worldToScreen(l.x, l.y)), c = document.getElementById("main-canvas").getBoundingClientRect(); return l.every(p => p.x > 0 && p.y > 0 && p.x < c.width && p.y < c.height); }); assert(small, "all LEDs in sight");

      // Effects go on the chosen LEDs, or all, and play at once.
      await st.tap("[data-open=effects]"); assert.strictEqual(await st.textContent("#p-note"), "On 1 LED"); await st.tap("#p-close"); await st.touchscreen.tap(30, cy + 60); assert.strictEqual(await picked(), 0);
      await st.tap("[data-open=effects]"); assert.strictEqual(await st.textContent("#p-note"), "On all 84 LEDs"); await st.tap("[data-effect=comet]"); await shut();
      assert(await s(() => Studio.S.playing && Studio.S.blocks[0].effect.type === "comet" && Studio.S.blocks[0].start === 0)); await st.tap("#btn-play");
      // Blocks snap to the playhead, so it can't stay where playing happened to stop.
      await s(() => { Studio.S.playhead = 0; });
      // Timeline: drag the end handle, drag the block, tap the other one, tap again for its settings.
      const t = await st.locator("#timeline-canvas").boundingBox(), X = ms => st.evaluate(ms => Studio.TL.labelW + ms * Studio.TL.pxPerMs - Studio.TL.scrollPx, ms), at = async (ms, row, off = 0) => [t.x + await X(ms) + off, t.y + 28 + 54 * row + 27];
      await swipe(await at(3000, 0, -6), await at(2000, 0, -6)); let b0 = await s(() => Studio.S.blocks[0]); assert(Math.abs(b0.length - 2000) < 60 && b0.start === 0, JSON.stringify([b0.start, b0.length]));
      await swipe(await at(900, 0), await at(1400, 0)); b0 = await s(() => Studio.S.blocks[0]); assert(Math.abs(b0.start - 500) < 60 && Math.abs(b0.length - 2000) < 60, JSON.stringify([b0.start, b0.length]));
      await st.touchscreen.tap(...await at(300, 1)); assert.strictEqual(await s(() => Studio.S.activeBlock), 1); assert(!(await st.isVisible("#p-sheet"))); await st.touchscreen.tap(...await at(300, 1)); assert.strictEqual(await title(), "Block 1"); await st.tap("#p-close");
      const was = await s(() => JSON.stringify(Studio.S.blocks)); await swipe(await at(1500, 0), await at(600, 0)); assert.strictEqual(await s(() => JSON.stringify(Studio.S.blocks)), was, "a block that isn't selected stays put");

      // Block settings: our own lists and steppers, never the phone's.
      await st.touchscreen.tap(...await at(1500, 0)); await st.tap("[data-open=block]"); assert.strictEqual(await title(), "Comet");
      await st.locator(".row:has(#fx-order)").tap(); assert.strictEqual(await title(), "Direction"); await st.tap(".p-choice >> text='Top to bottom'"); await until("picked", () => s(() => Studio.S.blocks[0].effect.order === "down")); assert.strictEqual(await title(), "Comet");
      const len = await s(() => Studio.S.blocks[0].length); await st.locator(".row:has(#block-length) button >> nth=1").tap(); assert((await s(() => Studio.S.blocks[0].length)) > len);
      await st.locator(".row:has(#block-in-type)").tap(); await st.tap(".p-choice >> text='Easy Ease'"); await st.locator("#p-choices .p-step button >> nth=1").tap(); await st.tap("#p-back");
      assert.deepStrictEqual(await s(() => [Studio.S.blocks[0].inType, Studio.S.blocks[0].inDur]), ["easeInOut", 300]); assert(/0\.3s/.test(await st.textContent(".row:has(#block-in-type)")));
      const same = await s(() => JSON.stringify(Studio.S.blocks)); await st.tap("#p-delete"); await shut(); assert.strictEqual(await s(() => Studio.S.blocks.length), 1); await st.tap("#btn-undo"); assert.strictEqual(await s(() => JSON.stringify(Studio.S.blocks)), same, "undo");

      // Saving asks for a controller first, then explains the missing addresses.
      await st.tap("#btn-send"); assert.strictEqual(await title(), "Controller"); await st.tap("[data-connect=BLE]"); await until("connected", async () => (await st.textContent("#p-link-name")) === "OCC-RGB-TEST"); await shut();
      await st.tap("#btn-send"); await until("explained", async () => /Scan your LEDs/.test(await st.textContent("#p-toast"))); await st.tap("#p-toast");
      await st.tap(".p-name"); await st.tap("#p-to-scan"); await st.tap("#btn-start-scan"); await until("LED 0 lit", async () => (await h.dump()).leds[0] === "ffffff");
      for (let i = 0; i < 22; i++) await tapDot(i);
      assert.strictEqual(await st.textContent("#p-scan-title"), "LED 22 is lit now"); await tapDot(60); await st.tap("#btn-undo"); assert.strictEqual(await st.textContent("#p-scan-title"), "LED 22 is lit now"); assert.strictEqual(await s(() => Studio.S.leds[60].address), -1);
      await st.tap("#btn-scan-stop"); await st.tap("#p-home"); assert(await st.isVisible("#p-nav"));
      await st.tap("[data-open=block]"); await st.tap("#p-delete"); await until("live on the lights", async () => { const l = (await h.dump()).leds; return l.slice(0, 22).every(x => x === "ff0000"); });
      await st.tap("#btn-send"); await until("saved", async () => /^Saved/.test(await st.textContent("#p-toast"))); assert(!(await st.isChecked("#live-preview"))); await st.tap("#p-toast");
      // The blinking eye, sized with two fingers.
      await st.tap("[data-open=video]"); await st.tap("#btn-eye"); assert.strictEqual(await title(), "Blinking eye"); await st.locator(".row:has(#vid-eye-style)").tap(); await st.tap(".p-choice >> text=Cat"); await st.tap(".row:has(#vid-eye-color)"); await st.tap(".p-colors button >> nth=2");
      assert.deepStrictEqual(await s(() => [document.getElementById("vid-eye-style").value, document.getElementById("vid-eye-color").value]), ["cat", "#ff0000"]);
      const m = await dot(40); await sleep(80); await touch("touchStart", [[m[0] - 20, m[1]]]); await touch("touchStart", [[m[0] - 20, m[1]], [m[0] + 20, m[1]]]); await touch("touchMove", [[m[0] - 35, m[1]], [m[0] + 35, m[1]]]); await touch("touchEnd", []); assert(await s(() => +document.getElementById("vid-size").value) > 10);
      await st.tap("#vid-add"); await until("clip added", () => s(() => !!Studio.S.blocks[0].video), 20000); await shut();
      if (shots) await st.screenshot({ path: shots + "/studio-phone.png" });
      // New asks in our own box. Turned sideways or on a computer, it is the same project.
      await st.tap(".p-name"); await st.tap("[data-press=btn-new]"); assert(await st.isVisible("#p-ask")); await st.tap("#p-ask-no"); const all = await s(() => JSON.stringify(Studio.S.blocks));
      await st.setViewportSize({ width: 860, height: 380 }); assert(await st.isVisible("#p-nav")); const nb = await st.locator("#p-nav").boundingBox(); assert(nb.y + nb.height <= 380 && nb.x > 300);
      await st.setViewportSize({ width: 1280, height: 800 }); await until("desktop", () => st.isVisible("#properties")); for (const x of ["#library", "#block-length", "#btn-send", "#fx-grid", "#vid-pick"]) assert(await st.isVisible(x), x); assert(!(await st.isVisible("#p-nav")));
      assert.strictEqual(await s(() => JSON.stringify(Studio.S.blocks)), all); assert(await s(() => document.getElementById("prop-animate").contains(document.getElementById("btn-send")) && !document.querySelector("[data-slot] + #btn-send")));
      assert.deepStrictEqual(st.alerts, [], "no pop-ups of the phone's own");
      // Words that are shortened on the phone still read right here.
      assert.deepStrictEqual(await s(() => ["btn-send", "block-length", "anim-duration"].map(id => { const e = document.getElementById(id); return (e.closest(".row") || e).firstElementChild.innerText; })), ["Save to controller", "Length in ms", "Duration in ms"]);
      await st.close(); await h.end();
    },

    async "picture to lay the LEDs out on: line up, keep, never in the file or the app"() {
      const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } }); let st = await open(ctx, "studio picture", "/editor/");
      // 400 x 200: red left half, blue right half.
      const photo = Buffer.from(await st.evaluate(() => { const c = document.createElement("canvas"); c.width = 400; c.height = 200; const x = c.getContext("2d"); x.fillStyle = "#f00"; x.fillRect(0, 0, 200, 200); x.fillStyle = "#00f"; x.fillRect(200, 0, 200, 200); return c.toDataURL("image/png").split(",")[1]; }), "base64");
      const add = (sel = "#pic-file") => st.setInputFiles(sel, { name: "board.png", mimeType: "image/png", buffer: photo }), key = () => st.evaluate(() => Picture.key()), pos = async () => { await step(); return JSON.parse(await key()).slice(1); };
      // The Studio notes an undo step just after the click that made it. Let that happen before the next change.
      const step = () => st.evaluate(() => new Promise(done => setTimeout(done, 0)));
      const at = (x, y) => st.evaluate(([x, y]) => { const s = Studio.worldToScreen(x, y), c = document.getElementById("main-canvas"), r = c.width / c.getBoundingClientRect().width; return [...c.getContext("2d").getImageData(Math.round(s.x * r), Math.round(s.y * r), 1, 1).data.slice(0, 3)]; }, [x, y]);
      const where = (x, y) => st.evaluate(([x, y]) => { const s = Studio.worldToScreen(x, y), r = document.getElementById("main-canvas").getBoundingClientRect(); return [s.x + r.x, s.y + r.y]; }, [x, y]);
      const drag = async (a, b) => { await st.mouse.move(...a); await st.mouse.down(); await st.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); await st.mouse.move(...b); await st.mouse.up(); };
      // Without LEDs yet: it fills the view, and dots go right onto it.
      await add(); await until("picture", key); assert(!(await st.isChecked("#pic-move"))); assert((await at(-200, 0))[0] > 100 && (await at(200, 0))[2] > 100);
      await st.click("#tool-add"); await st.mouse.click(...await where(-200, 0)); await st.mouse.click(...await where(200, 0)); assert.strictEqual(await st.textContent("#led-count"), "2 LEDs");
      // Move it: drag, corner, turn. Dots stay where they are. Each is one undo.
      await st.click("#tool-select"); await st.check("#pic-move"); const p0 = await pos(), leds = await st.evaluate(() => JSON.stringify(Studio.S.leds));
      await drag(await where(0, 50), await where(60, 80)); const p1 = await pos(); assert(Math.abs(p1[0] - p0[0] - 60) < 3 && Math.abs(p1[1] - p0[1] - 30) < 3, String(p1));
      const c = await st.evaluate(() => Picture.corners()[0]); await drag(await where(c.x, c.y), await where(p1[0] + (c.x - p1[0]) * 0.8, p1[1] + (c.y - p1[1]) * 0.8)); const p2 = await pos(); assert(Math.abs(p2[2] / p1[2] - 0.8) < 0.03, String(p2));
      await st.evaluate(() => { const t = document.getElementById("pic-turn"); t.value = 90; t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); }); await sleep(50); assert.strictEqual((await pos())[3], 90);
      assert((await at(p2[0], p2[1] - 40))[0] > 100, "turned: red is on top"); assert.strictEqual(await st.evaluate(() => JSON.stringify(Studio.S.leds)), leds);
      for (const want of [p2, p1, p0]) { await st.keyboard.press("Control+z"); assert.deepStrictEqual(await pos(), want); } for (let i = 0; i < 3; i++) await st.keyboard.press("Control+Shift+z"); assert.strictEqual((await pos())[3], 90);
      // Picking a tool ends moving. Hide and show; Map shows it too, Animate never does.
      await st.click("#tool-select"); assert(!(await st.isChecked("#pic-move"))); const [px, py] = [p2[0], p2[1] - 40], dark = async () => (await at(px, py)).every(v => v < 20);
      await st.uncheck("#pic-show"); assert(await dark()); await st.click("[data-mode=map]"); assert(await dark()); await st.check("#pic-map-show"); assert(!(await dark())); await st.click("[data-mode=animate]"); assert(await dark(), "not while animating");
      // The file for the app has the LEDs and nothing of the picture.
      const [d] = await Promise.all([st.waitForEvent("download"), st.click("#btn-export")]), text = fs.readFileSync(await d.path(), "utf8"), made = JSON.parse(text); assert.deepStrictEqual(Object.keys(made.layout), ["nodeRadius", "leds"]); assert(!/picture|image|base64/i.test(text) && text.length < 2000);
      // Still there next time, where it was. Not something to undo.
      const kept = await pos(); await sleep(300); await st.close(); st = await open(ctx, "studio picture again", "/editor/"); await until("picture is back", key); assert.deepStrictEqual(await pos(), kept); assert(await st.isDisabled("#btn-undo"));
      // The same layout opened from its file keeps it, another one doesn't, and undo brings it back.
      await st.setInputFiles("#file-input", file(made)); await sleep(200); assert.deepStrictEqual(await pos(), kept);
      await st.setInputFiles("#file-input", file(project)); await until("12 LEDs", async () => /12 LEDs/.test(await st.textContent("#led-count"))); assert.strictEqual(await key(), ""); await st.click("#btn-undo"); assert.deepStrictEqual(await pos(), kept); await st.click("#btn-redo");
      // Onto LEDs that are already there: it covers them, ready to be lined up.
      await st.click("[data-mode=layout]"); await add(); await until("picture", key); assert(await st.isChecked("#pic-move")); assert(await st.evaluate(() => { const c = Picture.corners(); return Object.values(Studio.S.leds).every(l => l.x > c[0].x && l.x < c[2].x && l.y > c[0].y && l.y < c[2].y); }));
      await st.click("#pic-remove"); assert.strictEqual(await key(), ""); assert(await st.isVisible("#pic-add")); await sleep(300); await st.close(); st = await open(ctx, "studio picture gone", "/editor/"); await sleep(400); assert.strictEqual(await key(), "", "removed for good");
      assert.deepStrictEqual(st.alerts, []); await st.click("[data-mode=layout]"); await st.setInputFiles("#pic-file", { name: "x.png", mimeType: "image/png", buffer: Buffer.from("no") }); await until("explained", () => /can't open that picture/.test(st.alerts.join()));
    },

    async "scenes on chosen LEDs, and hold a block to throw it away"() {
      const h = await board(), ctx = await browser.newContext(devices["Pixel 7"]), st = await open(ctx, "phone scenes", "/editor/", h, [2]);
      const cdp = await ctx.newCDPSession(st), touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
      const s = (f, a) => st.evaluate(f, a), dot = i => st.evaluate(i => { const l = Studio.S.leds[i], r = document.getElementById("main-canvas").getBoundingClientRect(), q = Studio.worldToScreen(l.x, l.y); return [q.x + r.x, q.y + r.y]; }, i);
      // The board makes room in the next picture the browser draws after a panel opens. Under load that takes a while.
      const still = () => st.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))));
      const sweep = async (i, j) => { await sleep(100); await still(); const a = await dot(i), b = await dot(j); await touch("touchStart", [a]); for (let k = 1; k <= 8; k++) await touch("touchMove", [[a[0] + (b[0] - a[0]) * k / 8, a[1] + (b[1] - a[1]) * k / 8]]); await touch("touchEnd", []); };
      await st.setInputFiles("#file-input", file({ ...project, blocks: [] })); await until("opened", () => s(() => Object.keys(Studio.S.leds).length === 12));
      // The list open, LEDs touched: only those get the scene.
      await st.tap("[data-open=scenes]"); assert.strictEqual(await st.textContent("#p-note"), "On all 12 LEDs"); await sweep(0, 4); assert.strictEqual(await st.textContent("#p-note"), "On 5 LEDs");
      assert(!(await st.locator("[data-scene-name='Music Sync']").count())); if (shots) await st.screenshot({ path: shots + "/studio-scenes.png" });
      await st.tap("[data-scene-name='Rainbow Wave']"); await until("added", () => s(() => Studio.S.blocks.length === 1));
      assert.deepStrictEqual(await s(() => { const b = Studio.S.blocks[0]; return [b.name, b.video.leds.slice().sort().join(), b.start, b.video.frames * b.video.ms, b.length]; }), ["Rainbow Wave", "0,1,2,3,4", 0, 4000, 4000]);
      // Each frame is what the app draws, in wiring order (LED 4 comes first here).
      assert(await s(() => { const v = Studio.S.blocks[0].video, d = atob(v.data), at = LOOKS.sampler(LOOKS.find("Rainbow Wave")); let worst = 0;
        for (let f = 0; f < v.frames; f++) v.leds.forEach((id, i) => { if (id !== 4 - i) worst = 999; const c = parseInt(v.palette[d.charCodeAt(f * 5 + i)].slice(1), 16), w = at(i, 5, f * 50, 0); worst = Math.max(worst, Math.abs((c >> 16) - w[0]), Math.abs((c >> 8 & 255) - w[1]), Math.abs((c & 255) - w[2])); }); return worst < 16; }), "same colors as the app");
      // From the color panel, on other LEDs. One that stands still is plain colors.
      await st.tap("#btn-play"); await sweep(6, 8); await until("color panel", () => st.isVisible("#cp-wheel")); await st.tap(".cp-btns [data-open=scenes]"); assert.strictEqual(await st.textContent("#p-note"), "On 3 LEDs");
      await st.tap("[data-group=Solid]"); await st.tap("[data-scene-name='Solid Green']"); await until("still", () => s(() => Studio.S.blocks.length === 2 && !Studio.S.blocks[0].video && Object.keys(Studio.S.blocks[0].colors).join() === "6,7,8"));
      // Scenes fill the animation, also when a longer one comes along; one undo takes that back.
      assert.deepStrictEqual(await s(() => Studio.S.blocks.map(b => b.start + b.length)), [4000, 4000]); await st.tap("[data-open=scenes]"); await st.tap("[data-group=Popular]"); await st.tap("[data-scene-name='Color Cycle']"); await until("longer", () => s(() => Studio.S.duration === 12000));
      assert.deepStrictEqual(await s(() => Studio.S.blocks.map(b => b.length)), [12000, 12000, 12000]); await st.tap("#btn-undo"); assert.deepStrictEqual(await s(() => [Studio.S.duration].concat(Studio.S.blocks.map(b => b.length))), [4000, 4000, 4000]);
      // Every scene can be recorded, on few or many LEDs, small enough to send, and ends where it starts.
      const bad = await s(() => { const S = Studio.S, keep = [S.blocks, S.selected, S.leds, S.duration], bad = [];
        for (const n of [12, 84, 400]) for (const look of LOOKS.SCENES.filter(l => l.fx !== LOOKS.MUSIC)) {
          S.leds = {}; for (let i = 0; i < n; i++) S.leds[i] = { id: i, x: i * 20, y: 0, address: i, zone: "" }; S.blocks = []; S.selected = {}; S.duration = 2000; Studio.addScene(look.name, 0);
          const b = S.blocks[0], blob = RGB.animToBlob({ name: "x", duration: S.duration, loop: true, layout: { leds: Object.values(S.leds) }, blocks: S.blocks });
          if (blob.bytes.length > 49152 || b.video && (b.length % (b.video.frames * b.video.ms) || b.video.ms > 105)) bad.push([n, look.name, blob.bytes.length, b.video && b.video.ms]);
        }
        [S.blocks, S.selected, S.leds, S.duration] = keep; if (S.playing) document.getElementById("btn-play").click(); Studio.refreshAnim(); return bad; });
      assert.deepStrictEqual(bad, []);
      // On the lights: the chosen ones only, live and saved.
      await st.tap("#p-link"); await st.tap("[data-connect=BLE]"); await until("connected", async () => (await st.textContent("#p-link-name")) === "OCC-RGB-TEST");
      const only = async () => { const l = (await h.dump()).leds, at = i => l[11 - i]; return [0, 1, 2, 3, 4].every(i => at(i) !== "000000") && [6, 7, 8].every(i => at(i) === "00ff00") && [5, 9, 10, 11].every(i => at(i) === "000000"); };
      await until("live", only); await st.tap("#btn-send"); await until("saved", async () => /^Saved/.test(await st.textContent("#p-toast"))); await sleep(200); await until("saved copy", only); await st.tap("#p-toast");

      // Hold for a second: it comes loose, and the trash takes it. Undo brings it back.
      const t = await st.locator("#timeline-canvas").boundingBox(), row = i => [t.x + 120, t.y + 28 + 54 * i + 27], blocks = () => s(() => Studio.S.blocks.map(b => b.name).join());
      const had = await blocks(); assert.strictEqual(had, "Solid Green,Rainbow Wave");
      await touch("touchStart", [row(1)]); await sleep(300); assert(!(await st.isVisible("#p-trash")), "not yet"); await until("lifted", () => st.isVisible("#p-trash"), 3000);
      const bin = await st.locator("#p-trash").boundingBox(), over = [bin.x + bin.width / 2, bin.y + 30];
      await touch("touchMove", [[200, t.y + 60]]); assert(/Drag here/.test(await st.textContent("#p-trash"))); if (shots) await st.screenshot({ path: shots + "/studio-trash.png" });
      await touch("touchMove", [over]); assert(/Let go/.test(await st.textContent("#p-trash"))); await touch("touchEnd", []);
      assert.strictEqual(await blocks(), "Solid Green"); assert(!(await st.isVisible("#p-trash")) && !(await st.isVisible("#p-ghost"))); await st.tap("#p-toast"); await st.tap("#btn-undo"); assert.strictEqual(await blocks(), had);
      // Let go anywhere else and it stays. A shorter hold does nothing at all.
      await touch("touchStart", [row(1)]); await until("lifted again", () => st.isVisible("#p-trash"), 4500); await touch("touchMove", [[200, t.y - 60]]); await touch("touchEnd", []); assert.strictEqual(await blocks(), had); assert(!(await st.isVisible("#p-trash")));
      await touch("touchStart", [row(0)]); await sleep(600); await touch("touchEnd", []); assert.strictEqual(await blocks(), had); assert(!(await st.isVisible("#p-sheet")));
      // On a computer: drag a scene in at a time.
      const desk = await open(await browser.newContext({ viewport: { width: 1360, height: 820 } }), "desk scenes", "/editor/"); await desk.setInputFiles("#file-input", file(project)); await until("desk", () => desk.isVisible("#library"));
      const tl = await desk.locator("#timeline-canvas").boundingBox(); await desk.dragAndDrop("[data-scene-name=Police]", "#timeline-canvas", { targetPosition: { x: 120 + (tl.width - 150) / 2, y: 45 } });
      const b = await desk.evaluate(() => Studio.S.blocks.map(b => [b.name, b.start])); assert.strictEqual(b.length, 3); assert.strictEqual(b[0][0], "Police"); assert(Math.abs(b[0][1] - 1000) <= 50, String(b[0]));
      await st.close(); await h.end();
    },

    async "Studio button in the phone app: one Bluetooth connection for both"() {
      const h = await board(), ctx = await browser.newContext(devices["Pixel 7"]), ph = await open(ctx, "app studio", "/", h, [2]);
      const st = ph.frameLocator("#studio iframe"), up = () => until("Studio is up", () => ph.evaluate(() => { const f = document.querySelector("#studio iframe"); return f && f.contentWindow.Studio && f.contentWindow.document.body.dataset.mode; }));
      await ph.evaluate(() => { const ask = navigator.bluetooth.requestDevice; window.asked = 0; navigator.bluetooth.requestDevice = o => { window.asked++; return ask(o); }; });
      const inside = f => ph.evaluate("(f => (" + f + ")(f.contentWindow))(document.querySelector('#studio iframe'))");
      // Connecting from inside the Studio connects the app.
      await ph.click("[data-cat=Mine]"); await ph.click("#studio-btn"); await up(); assert(await st.locator("#p-nav").isVisible());
      await st.locator("#file-input").setInputFiles(file(project)); await until("opened", () => inside("w => w.Studio.S.blocks.length === 2"));
      await st.locator("#p-link").click(); await st.locator("[data-connect=BLE]").click(); await until("connected", async () => (await st.locator("#p-link-name").textContent()) === "OCC-RGB-TEST");
      await until("live from inside the app", async () => shows(await h.dump()));
      await st.locator("#btn-send").click(); await until("saved", async () => /^Saved/.test(await st.locator("#p-toast").textContent()));
      // Back: still connected, and the new animation is in the list, playing.
      await st.locator("#p-home").click(); await until("closed", async () => !(await ph.isVisible("#studio")));
      assert.strictEqual(await ph.textContent("#conn-label"), "Connected"); await until("listed as playing", async () => /Night Drive.*Playing/.test(await ph.textContent("#anim-list")));
      // Again with a scene on: no second pairing, the Studio takes the lights, the phone's back button gives them back.
      await ph.click("[data-cat=All]"); await ph.click("[data-scene='Solid Green']").catch(() => ph.click("[data-scene=Fire]")); await until("a scene", async () => h.last.look); const scene = h.last.look.name;
      await ph.click("[data-cat=Mine]"); await ph.click("#studio-btn"); await up(); assert.strictEqual(await st.locator("#p-link-name").textContent(), "OCC-RGB-TEST"); assert.strictEqual(await inside("w => w.Studio.S.blocks.length"), 2);
      await until("live again", async () => shows(await h.dump())); if (shots) await ph.screenshot({ path: shots + "/phone-in-studio.png" });
      await ph.goBack(); await until("closed by back", async () => !(await ph.isVisible("#studio"))); await until("scene is back", async () => !h.last.live && h.last.look && h.last.look.name === scene && !shows(await h.dump()));
      assert.strictEqual(await ph.evaluate(() => window.asked), 1, "paired once"); assert(new URL(ph.url()).pathname === "/");
      // Disconnecting in the Studio disconnects the app, and opening it a few times leaves nothing behind.
      for (let i = 0; i < 3; i++) { await ph.click("#studio-btn"); await up(); await st.locator("#p-home").click(); await until("closed", async () => !(await ph.isVisible("#studio"))); }
      await ph.click("#studio-btn"); await up(); await st.locator("#p-link").click(); await st.locator("#ctl-disconnect").click(); await until("Studio knows", async () => (await st.locator("#p-link-name").textContent()) === "Not connected");
      await st.locator("#p-close").click(); await st.locator("#p-home").click(); await until("app knows", async () => (await ph.textContent("#conn-label")) === "Disconnected");
      // On a wide screen the full Studio opens, with a way back.
      await ph.setViewportSize({ width: 1280, height: 800 }); await ph.click("#studio-btn"); await up(); assert(await st.locator("#properties").isVisible()); await st.locator("#btn-back").click(); await until("closed", async () => !(await ph.isVisible("#studio")));
      await h.end();
    },

    async "exported file opened on the phone, sent by Bluetooth"() {
      const h = await board(), ctx = await browser.newContext(devices["Pixel 7"]), ph = await open(ctx, "phone2", "/", h, [2]);
      const desk = await browser.newContext(), st = await open(desk, "studio2", "/editor/");
      await st.setInputFiles("#file-input", file(project));
      const [dl] = await Promise.all([st.waitForEvent("download"), st.click("#btn-export")]);
      assert.strictEqual(dl.suggestedFilename(), "Night-Drive.json");
      await ph.setInputFiles("#anim-file", await dl.path());
      await until("in the phone's list", async () => /on this phone only/.test(await ph.textContent("#anim-list")));
      await ph.reload();
      await ph.click("[data-tab=settings]"); await ph.click("[data-connect=BLE]");
      await until("connected", async () => (await ph.textContent("#conn-device")) === "OCC-RGB-TEST");
      await ph.click("[data-tab=scenes]"); await ph.click("[data-cat=Mine]"); await ph.click(".anim-main");
      await until("playing on the LEDs", async () => shows(await h.dump()));
      await until("shown as playing", async () => /Playing/.test(await ph.textContent("#anim-list")));
      await ph.click(".anim-item .btn-danger"); await until("deleted", async () => /Nothing saved/.test(await ph.textContent("#anim-list")));
      await ph.setInputFiles("#anim-file", { name: "a.json", mimeType: "application/json", buffer: Buffer.from("hello") });
      await until("bad file explained", async () => /not an animation file/.test(await ph.textContent("#toast")));
      await h.end();
    },

    async "demo controller, no hardware: Studio saves, phone app plays"() {
      const ctx = await browser.newContext(), st = await open(ctx, "studio3", "/editor/");
      const unmapped = JSON.parse(JSON.stringify(project)); unmapped.layout.leds.forEach(l => l.address = -1);
      await st.setInputFiles("#file-input", file(unmapped));
      await st.click("#ctl-btn"); await st.click("[data-connect=Demo]");
      await until("demo connected", async () => (await st.textContent("#ctl-label")) === "Demo controller");
      await st.click("#btn-send"); await until("explains missing addresses", async () => /Number Selected/.test(await st.textContent("#send-status")));
      await st.setInputFiles("#file-input", file(project));
      await st.click("#btn-send"); await until("saved", async () => /^Saved/.test(await st.textContent("#send-status")));
      const ph = await open(ctx, "phone3", "/");
      // Before connecting, scenes play on the car in the app, and nothing else.
      await ph.click("[data-scene=Fire]"); assert.strictEqual(await ph.textContent("#now-name"), "Fire"); await ph.evaluate(() => scrollTo(0, 0)); await until("welcome and speed on show at the top", async () => await ph.isVisible("#welcome") && await ph.isVisible("#speed"));
      await ph.click("#power-btn"); assert(await ph.isVisible("#off-note")); await ph.click("#off-note"); await ph.click("#stop-btn"); assert(/Nothing/.test(await ph.textContent("#now-name")));
      // Your car: the Golf until another one is chosen, and the choice is remembered.
      await ph.click("[data-tab=settings]"); assert(/Golf/.test(await ph.textContent("#car-name")));
      await ph.click("#car-btn"); assert.strictEqual(await ph.locator(".car-item.active").getAttribute("data-car"), "front");
      assert.deepStrictEqual(await ph.evaluate(async () => { const bad = []; for (const c of GARAGE) await Promise.all([c.id, "glow/" + c.id, "glow/half/" + c.id, "small/" + c.id, "coat/" + c.id, "crew/" + c.id].concat(c.back ? [c.back, "glow/" + c.back, "coat/" + c.back] : [], c.face ? [c.face.id, c.face.both.id].flatMap(f => [f, "glow/" + f, "coat/" + f, "small/" + f]).concat("crew/" + c.face.both.id, "glow/half/" + c.face.both.id) : [], c.wheels ? [...document.querySelectorAll("#rim-styles [data-rims]")].map(b => b.dataset.rims || c.own && "stock").filter(Boolean).map(r => "rim/" + c.id + "-" + r) : []).map(async f => { if (!(await fetch("car/" + f + ".jpg", { method: "HEAD" })).ok) bad.push(f); })); return bad; }), [], "every car has its pictures, its paint and its rims");
      assert.deepStrictEqual(await ph.evaluate(async () => { const bad = []; await Promise.all(GARAGE.map(async c => { if (!(await fetch(`car/top/${c.id}.webp`)).ok) bad.push(c.id); })); return bad; }), [], "every car has a picture from above");
      assert.deepStrictEqual(await ph.evaluate(() => GARAGE.filter(c => !c.wheels !== (c.make === "Bikes")).map(c => c.id)), [], "every car can change its rims, bikes cannot");
      assert.deepStrictEqual(await ph.evaluate(() => GARAGE.filter(c => !c.spot || c.face && !c.face.both.spot).map(c => c.id)), [], "every car has its place in the showroom");
      await ph.fill("#car-search", "audi r8"); assert(await ph.locator(".car-item:not(.hidden)").count() === 2); await ph.fill("#car-search", "zzz"); assert(await ph.isVisible("#car-empty")); await ph.fill("#car-search", "rx-7 fd");
      await ph.click(".car-item:not(.hidden)"); await ph.click("#car-back"); assert(/RX-7 \(FD\)/.test(await ph.textContent("#car-name")));
      // Its paint and rims: also remembered. A bike has no rims to change.
      await ph.click("#car-btn"); await ph.click("[data-part=paint]"); await ph.click("[data-paint='#b8101a']"); await ph.click("[data-part=rims]"); await ph.click("[data-rims=mesh]"); await ph.click("#rim-colors [data-color='#c08a2c']");
      const picked = () => ph.evaluate(() => ["#paints", "#rim-styles", "#rim-colors"].map(b => [...document.querySelectorAll(b + " .active")].map(e => e.textContent).join()));
      assert.deepStrictEqual(await picked(), ["Red", "Mesh", "Gold"]);
      await ph.reload(); assert(/RX-7 \(FD\)/.test(await ph.textContent("#car-name")), "remembered"); assert.deepStrictEqual(await picked(), ["Red", "Mesh", "Gold"], "remembered");
      await ph.click("[data-tab=settings]"); await ph.click("#car-btn"); await ph.click("[data-part=car]"); await ph.fill("#car-search", "mt-07"); await ph.click(".car-item:not(.hidden)"); assert(!(await ph.isVisible("[data-part=rims]")) && await ph.isVisible("[data-part=paint]"));
      // The MT-07 shows its headlight boards, or underglow if that is where the lights are. The Golf has no such choice.
      const shown = () => ph.evaluate(() => [...document.querySelectorAll("#lights-list .active")].map(e => e.dataset.lights).join());
      await ph.click("[data-part=lights]"); assert.strictEqual(await shown(), ""); await ph.click("[data-lights=both]"); assert.strictEqual(await shown(), "both"); await ph.click("[data-lights=under]"); assert.strictEqual(await shown(), "under");
      await ph.reload(); assert.strictEqual(await shown(), "under", "remembered"); await ph.click("[data-tab=settings]"); await ph.click("#car-btn"); await ph.click("[data-part=lights]"); await ph.click("[data-lights='']");
      await ph.click("[data-part=car]"); await ph.fill("#car-search", "golf r32"); await ph.click(".car-item:not(.hidden)"); assert(!(await ph.isVisible("[data-part=lights]"))); await ph.fill("#car-search", "mt-07"); await ph.click(".car-item:not(.hidden)"); assert(await ph.isVisible("[data-part=lights]"));
      await ph.click("#car-back");
      await ph.click("[data-tab=settings]"); await ph.click("#credits-btn"); assert(await ph.isVisible("text=nickbroad") && await ph.isVisible("text=Lexyc16 >> nth=0")); await ph.click("[data-tab=scenes]"); await ph.click("[data-scene=Police]");
      // Scrolling keeps the car in view, and starting a scene doesn't move the list.
      await ph.setViewportSize({ width: 390, height: 700 }); await ph.click("[data-cat=All]");
      await ph.evaluate(() => scrollTo(0, 900)); await sleep(200);
      const at = () => ph.evaluate(() => { const car = document.getElementById("stage").getBoundingClientRect(), list = document.getElementById("scene-grid").getBoundingClientRect(); return { top: car.top, tall: car.height, list: Math.round(list.top) }; });
      const before = await at(); assert(before.top === 0 && before.tall > 150, JSON.stringify(before));
      const free = await ph.evaluate(() => { const y = document.getElementById("deck").getBoundingClientRect().bottom; return [...document.querySelectorAll("#scene-grid .scene-card")].find(c => c.getBoundingClientRect().top > y + 60).dataset.scene; });
      await ph.click(`[data-scene="${free}"]`); await until("it plays", async () => (await ph.textContent("#now-name")) === free); await sleep(200);
      assert.strictEqual((await at()).list, before.list, "list stays put");
      await ph.click("[data-tab=settings]"); await ph.click("[data-connect=Demo]"); await ph.click("[data-tab=scenes]");
      await until("listed", async () => /Night Drive/.test(await ph.textContent("#anim-list"))); assert(!(await ph.isVisible("#welcome"))); assert.strictEqual(await ph.textContent("#now-name"), "Night Drive", "connecting shows what the controller plays, and doesn't change it");
      await ph.click("[data-scene=Fire]"); await until("scene active", () => ph.locator("[data-scene=Fire].active").count());
      await ph.click("[data-cat=Mine]"); await ph.click(".anim-main"); await until("playing", async () => /Playing/.test(await ph.textContent("#anim-list")));
      // Custom signals: pick an animation that was built in the Studio.
      await ph.click("[data-tab=driving]"); await ph.click("[data-blinker=custom]"); assert(await ph.isVisible("#tab-pick") && /None on this phone|Night Drive/.test(await ph.textContent("#pick-list"))); await ph.click("#pick-back"); assert.strictEqual(await ph.locator("[data-blinker=sequential].active").count(), 1, "nothing picked, nothing changed"); await ph.click("[data-blinker=custom]");
      // A design from the Studio: its own LEDs in their place, and only how bright they are counts.
      const light = (name, color, over) => Object.assign({ version: 5, name, layout: { nodeRadius: 8, leds: [0, 1, 2, 3].map(i => ({ id: i, x: i * 30, y: 10, address: i, zone: 0 })) }, zones: [], duration: 800, loop: true, blocks: [{ name: "a", start: 0, length: 400, inType: "hold", inDur: 0, outType: "hold", outDur: 0, colors: { 0: color, 1: color, 2: color, 3: color } }] }, over);
      const json = p => ({ name: "light.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(p)) });
      await ph.setInputFiles("#pick-file", json(light("Round light", "#00aaff"))); await until("in use", async () => /Round light/.test(await ph.textContent("#pick-list .design.active")) && /4 LEDs/.test(await ph.textContent("#pick-list .design.active")));
      assert(/75 blinks a minute/.test(await ph.textContent("#pick-speed-text"))); await ph.click("[data-option=same] [data-v='1']"); assert.strictEqual(await ph.locator("[data-option=same] [data-v='1'].active").count(), 1);
      await ph.setInputFiles("#pick-file", json(light("Too dim", "#000a14"))); await until("refused", async () => /too dim/.test(await ph.textContent("#toast"))); assert(/Round light/.test(await ph.textContent("#pick-list .design.active")));
      await ph.setInputFiles("#pick-file", json(light("Always on", "#ffffff", { blocks: [Object.assign(light("x", "#ffffff").blocks[0], { length: 800 })] }))); await until("gets a pause", async () => /short pause/.test(await ph.textContent("#pick-note")));
      await ph.setInputFiles("#pick-file", json({ hello: 1 })); await until("not one of ours", async () => /not an animation/.test(await ph.textContent("#toast")));
      // What is open in the Studio is offered by itself.
      await ph.evaluate(p => localStorage.setItem("rgb-studio-project", JSON.stringify(p)), light("Fresh from Studio", "#ff00ff")); await ph.click("#pick-back"); await ph.click("[data-design=front]"); await ph.click("[data-pick='Fresh from Studio']");
      await until("in front", async () => /Fresh from Studio/.test(await ph.textContent("#pick-list .design.active"))); await ph.click("#pick-back"); assert(/Front.*Fresh from Studio, 4 LEDs/.test(await ph.textContent("[data-design=front]")) && /Back.*Always on/.test(await ph.textContent("[data-design=blinker]")));
      await ph.click("[data-design=front]"); await ph.click("[data-pick='Same as the back']"); await ph.click("#pick-back"); assert(/Same as the back/.test(await ph.textContent("[data-design=front]")));
      await ph.click("[data-brake=custom]"); await ph.click("[data-pick='Round light']"); assert(/fully lit after 0.40 s/.test(await ph.textContent("#pick-speed-text"))); await ph.click("#pick-back"); await ph.click("[data-tail=custom]"); await ph.click("[data-pick='Always on']"); await ph.click("#pick-back"); await ph.click("[data-rear=red]");
      await ph.selectOption("#startup-anim", "custom"); await ph.click("[data-pick='Round light']"); assert(/own colors/.test(await ph.textContent("#pick-note"))); await ph.click("[data-option=where] [data-v=front]"); assert.strictEqual(await ph.locator("[data-option=where] .active").textContent(), "Front"); await ph.click("#pick-back"); assert.strictEqual(await ph.inputValue("#startup-anim"), "custom");
      await ph.click("[data-back=custom]"); await ph.click("[data-pick='Fresh from Studio']"); assert(/daytime light/.test(await ph.textContent("#pick-note"))); await ph.click("#pick-back");
      if (shots) await ph.screenshot({ path: shots + "/phone-signals.png", fullPage: true });
      await ph.reload(); await ph.click("[data-tab=driving]"); assert(/Always on, 4 LEDs/.test(await ph.textContent("[data-design=blinker]")) && /Round light/.test(await ph.textContent("[data-design=brake]")) && /Always on/.test(await ph.textContent("[data-design=tail]")) && /Round light/.test(await ph.textContent("[data-design=startup]")) && /Fresh/.test(await ph.textContent("[data-design=back]"))); assert.strictEqual(await ph.locator("[data-rear=red].active").count(), 1);
      await ph.click("[data-tab=settings]"); await ph.click("[data-connect=Demo]"); await until("demo again", async () => /Demo controller/.test(await ph.textContent("#conn-device"))); await ph.click("[data-tab=driving]");
      await ph.evaluate(() => localStorage.removeItem("rgb-studio-project")); await ph.click("[data-blinker=sequential]"); assert(!(await ph.isVisible("#blinker-mine"))); await ph.click("[data-brake=flash]"); await ph.click("[data-tail=off]"); await ph.click("[data-back=off]"); await ph.selectOption("#startup-anim", "sequential"); assert(!(await ph.isVisible("#startup-mine")));
      // Friend demo: pretend friends with cars of their own, without any sync. My own car stays as it was.
      await ph.click("[data-tab=scenes]"); await ph.click("[data-cat=All]"); await ph.click("[data-scene=Fire]"); await ph.click("[data-tab=friends]"); const mine = await ph.evaluate(() => { const s = JSON.parse(localStorage.getItem("rgb-ctrl")); return [s.car, s.paint, s.rims, s.rimColor].join(); });
      await ph.click(".toggle:has(#pretend-on)"); assert.strictEqual(await ph.textContent("#car-title"), "Friend 1\u2019s car"); await ph.fill("#car-search", "supra (a80)"); await ph.click(".car-item[data-car]:not(.hidden)"); await ph.click("[data-part=paint]"); await ph.click("[data-paint='#1648b8']"); await ph.fill("#friend-name", "Mike"); await ph.click("#car-back");
      await until("Mike is in the showroom", async () => await ph.isVisible("#car-room") && /You.*Supra \(A80\)Mike/.test(await ph.textContent("#lineup"))); await until("cars are drawn", async () => (await ph.locator("#car-room").screenshot()).length > 40000);
      assert.strictEqual(await ph.evaluate(() => { const s = JSON.parse(localStorage.getItem("rgb-ctrl")); return [s.car, s.paint, s.rims, s.rimColor].join(); }), mine); assert.strictEqual(await ph.evaluate(() => JSON.parse(localStorage.getItem("rgb-ctrl")).pretend.friends.map(f => [f.name, f.car, f.paint].join()).join()), "Mike,toyota-supra-a80,#1648b8");
      await ph.click("#pretend-add"); await ph.click("#car-back"); await ph.click("#pretend-add"); await ph.click("#car-back"); assert(!(await ph.isVisible("#pretend-add"))); assert.strictEqual(await ph.locator(".lineup-item").count(), 4);
      await ph.click("[data-mode='1']"); await ph.click("#spot-more"); assert(/^Supra.*You/.test((await ph.textContent("#lineup")).replace(/^\d+/, ""))); if (shots) { await ph.evaluate(() => scrollTo(0, 0)); await ph.screenshot({ path: shots + "/phone-pretend.png" }); }
      await ph.reload(); await ph.click("[data-tab=friends]"); assert.strictEqual(await ph.locator("[data-friend]").count(), 3, "friends are remembered"); assert.strictEqual(await ph.textContent("#spot"), "2");
      await ph.click("[data-friend='0']"); await ph.click("#friend-remove"); assert.strictEqual(await ph.locator("[data-friend]").count(), 2); assert(!/Mike/.test(await ph.textContent("#lineup")));
      await ph.click("[data-tab=settings]"); await ph.click("#car-btn"); assert.strictEqual(await ph.textContent("#car-title"), "Your car"); assert(!(await ph.isVisible("#friend-row"))); await ph.click("#car-back"); assert(await ph.isVisible("#car-btn"));
      await ph.click("[data-tab=friends]"); await ph.click(".toggle:has(#pretend-on)"); await until("only my car", async () => await ph.isVisible("#car-row") && !(await ph.isVisible("#car-room")) && !(await ph.isVisible("#pretend-list")));
      await ph.click("[data-tab=settings]"); await ph.click("[data-connect=Demo]"); await until("demo once more", async () => /Demo controller/.test(await ph.textContent("#conn-device")));
      // One 3D canvas for all pages: it moves to the page that is open.
      for (const t of ["scenes", "driving", "friends"]) { await ph.click(`[data-tab=${t}]`); await until("the car is on " + t, async () => await ph.evaluate(t => { const c = document.querySelectorAll(".car canvas"); return c.length === 1 && !!c[0].closest("#tab-" + t); }, t)); }
      // Friends: just my car until someone is there, then everyone's car in the showroom.
      await ph.click("[data-tab=scenes]"); await ph.click("[data-cat=All]"); await ph.click("[data-scene=Fire]"); await ph.click("[data-tab=friends]"); assert(await ph.isVisible("#car-row") && !(await ph.isVisible("#car-room")));
      await ph.click(".toggle:has(#friend-sync)"); await ph.click("#share-code-btn");
      await until("in the showroom", async () => await ph.isVisible("#car-room") && !(await ph.isVisible("#car-row")) && /You.*Skyline GT-R \(R34\)/.test(await ph.textContent("#lineup")));
      await until("cars are drawn", async () => (await ph.locator("#car-room").screenshot()).length > 40000);
    },

    async "board without our firmware gives a clear message"() {
      const ctx = await browser.newContext(), page = await ctx.newPage();
      const msg = () => page.textContent("#notice-text");
      await page.exposeFunction("__tx", () => {}); await page.addInitScript(fakePorts, ids); await page.goto(url + "/editor/");
      await page.click("#ctl-btn"); await page.click("[data-connect=USB]");
      await until("explains", async () => /firmware is installed/.test(await msg()), 12000);
      assert.strictEqual(await page.textContent("#ctl-label"), "Connect controller");
      // The device list that never opens, the one that is closed, and no USB support.
      const usb = async make => { await page.evaluate(make); await page.click("#ctl-btn"); await page.click("[data-connect=USB]"); await sleep(600); return page.isVisible("#notice"); };
      const refuse = ms => `Object.defineProperty(navigator, "serial", { configurable: true, value: { requestPort: () => new Promise((_, no) => setTimeout(() => no(new DOMException("No port selected", "NotFoundError")), ${ms})) } })`;
      assert(await usb(refuse(0))); assert(/did not open its list of USB devices/.test(await msg()));
      if (shots) await page.screenshot({ path: shots + "/studio-notice.png" });
      assert(!(await usb(refuse(400))), "closing the list is not an error");
      assert(await usb(`Object.defineProperty(navigator, "serial", { configurable: true, value: undefined })`)); assert(/can't use USB/.test(await msg()));
    },
  };
  let bad = 0;
  // ONLY=undo node test/e2e.js runs just the tests with that in their name.
  await Promise.all(Object.entries(tests).filter(([n]) => n.includes(process.env.ONLY || "")).map(async ([n, f]) => {
    try { const note = await f(); console.log("ok  ", n + (note ? "  (" + note + ")" : "")); }
    catch (e) { bad++; console.log("FAIL", n + "\n     " + e.stack.split("\n").slice(0, 5).join("\n     ")); }
  }));
  problems.forEach(p => { bad++; console.log("FAIL page error:", p); });
  await browser.close(); server.close();
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
