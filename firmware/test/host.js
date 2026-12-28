// Starts the PC build of the controller (see host/host.cpp) and talks to it.
const { spawn, execFileSync } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");
const root = path.join(__dirname, "../..");

exports.build = function () {
  if (process.env.HOST_BIN) return process.env.HOST_BIN;
  const json = process.env.ARDUINOJSON || path.join(__dirname, "../.pio/libdeps/esp32s3/ArduinoJson/src");
  const bin = path.join(os.tmpdir(), "rgb-host-" + process.pid);
  const src = ["anim", "driving", "looks", "outputs", "rgb_controller", "signals"].map(f => path.join(__dirname, "../src", f + ".cpp"));
  execFileSync("g++", ["-std=c++17", "-O1", "-g", "-w", "-fsanitize=address,undefined", "-fno-sanitize-recover=undefined",
    "-I" + path.join(__dirname, "host"), "-I" + json, ...src, path.join(__dirname, "host/host.cpp"), "-o", bin], { stdio: "inherit" });
  return bin;
};
exports.tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "rgb-"));

exports.Host = class {
  constructor(bin, dir, id) {
    this.p = spawn(bin, id ? [dir, String(id)] : [dir]);
    this.onSend = () => {}; this.onSync = () => {}; this.dumps = []; this.err = "";
    let buf = "";
    this.p.stdout.on("data", d => {
      const lines = (buf + d).split("\n"); buf = lines.pop();
      for (const l of lines) {
        const f = l.split(" ");
        if (f[0] === "S") this.onSend(+f[1], Buffer.from(f[2] || "", "hex"));
        if (f[0] === "Y") this.onSync(f[1]);
        if (f[0] === "P") this.dumps.shift()(f.slice(1).map(Number));
        if (f[0] === "D") this.dumps.shift()({ brightness: +f[1], leds: (f[2] || "").match(/.{6}/g) || [] });
      }
    });
    this.p.stderr.on("data", d => this.err += d);
    this.done = new Promise(r => this.p.on("exit", c => {
      if (!this.stopping || c) { console.error("Controller program died, code " + c + "\n" + this.err); process.exit(1); }
      r(c);
    }));
  }
  cmd(s) { this.p.stdin.write(s + "\n"); }
  rx(link, bytes) { this.cmd(`R ${link} ${Buffer.from(bytes).toString("hex")}`); }
  tick(ms) { this.cmd(`T ${ms}`); }
  car(left, right, brake, reverse = 0) { this.cmd(`I ${+left}${+right}${+brake}${+reverse}`); }
  limits() { return new Promise(r => { this.dumps.push(r); this.cmd("P"); }); }
  wire(n) { return new Promise(r => { this.dumps.push(r); this.cmd("W " + n); }); }
  dump() { return new Promise(r => { this.dumps.push(r); this.cmd("D"); }); }
  async stop() { this.stopping = true; this.p.stdin.end(); return this.done; }
};

// controller.js as Node sees it, for tests without a browser.
exports.loadRGB = () => new Function("window", "navigator", "localStorage",
  ["effects.js", "looks.js"].map(f => fs.readFileSync(path.join(root, f), "utf8")).join("") + fs.readFileSync(path.join(root, "controller.js"), "utf8") + "; RGB.FX = FX; RGB.LOOKS = LOOKS; return RGB;")({}, {}, {});
exports.root = root;
