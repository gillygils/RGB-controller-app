// Run after changing any .js or .css: node tools/stamp.js
// Puts a version on every script and style link, so that a phone never mixes a
// new page with old code it had saved. With --check it only reports.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const root = path.join(__dirname, ".."), check = process.argv.includes("--check");
let stale = 0;
for (const page of ["index.html", "editor/index.html", "lineup/index.html"]) {
  const file = path.join(root, page), old = fs.readFileSync(file, "utf8"), all = crypto.createHash("sha1");
  let html = old.replace(/((?:src|href)=")([^"?]+\.(?:js|css))(?:\?v=\w+)?"/g, (_, a, f) => {
    const data = fs.readFileSync(path.join(path.dirname(file), f));
    all.update(data);
    return `${a}${f}?v=${crypto.createHash("sha1").update(data).digest("hex").slice(0, 8)}"`;
  });
  html = html.replace(/(id="app-build">)[^<]*/, (_, a) => a + all.digest("hex").slice(0, 6));
  if (html === old) continue;
  stale++;
  if (!check) fs.writeFileSync(file, html);
}
if (check && stale) { console.error("Run: node tools/stamp.js"); process.exit(1); }
