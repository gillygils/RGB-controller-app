/* The car pictures. Each view is one normal picture of the car in the dark plus
 * one picture per light, nine in all. Adding those up in the colors that are
 * playing lights the car for real: paint, floor and wall. The nine are gray, so
 * they are packed three to one into red, green and blue (car/glow).
 * Another picture (car/coat) says where the paint is and how much of each light
 * it sends back, so the car can have any color without a picture for each one.
 * Other rims come the same way (car/rim): just the wheels, for each lamp, with
 * black rims and with what a rim color adds.
 * With friends, everyone's car stands in one showroom (car/crew): cut out of its
 * own picture, with its shadow and its light on the shared floor.
 * To keep phones fast there is a single WebGL canvas. It moves to the page that
 * is open, and is only drawn when something on it changed.
 * tools/car/garage/slim.py packs the pictures.
 * Who made the 3D models is in garage.js and under Credits in Settings. */
var CAR = (function () {
  "use strict";

  // Views: the front (id) and back of every car in garage.js, and for some bikes the face: the headlight
  // up close, where each light is one LED in it, and both: the whole bike with those LEDs two by two,
  // then the underglow in five parts.
  // Lights come three at a time: light[0] is lamps 1-3, one color per column, and the pictures have those three in r, g and b.
  var BODY = "precision highp float;varying vec2 v;uniform sampler2D base,glow,coat,wheel;uniform mat3 light[3];uniform vec3 paint,paint0;uniform float painted,hdr;" +
    "uniform vec4 box[2];uniform vec2 cell;uniform vec3 rim;uniform float rimmed;" +
    "vec3 lamp(float k,vec2 w){vec3 s=texture2D(glow,vec2((w.x+k)/3.,w.y)).rgb;" +
    // Some iPhones handed over this picture as HDR (PQ), see brightened(): undo that.
    "if(hdr>.5){vec3 q=pow(s,vec3(1./78.84375));s=pow(max(q-.8359375,0.)/(18.8515625-18.6875*q),vec3(1./.1593017578));}return s*s*1.6;}" +
    // What the paint sends back: cell x, y of the paint picture.
    "vec3 gain(float x,float y,vec2 w){vec3 s=texture2D(coat,(vec2(768.+x*384.,y*328.)+clamp(w*vec2(380.,323.),vec2(.5),vec2(379.5,322.5)))/vec2(1536.,656.)).rgb;return s*s*2.;}" +
    // The rims by three lamps, in a half-size cell: y 0 is black rims, 1 what a unit of rim color adds.
    "vec3 spin(float k,float y,vec2 u){vec2 h=cell*.5;vec3 s=texture2D(wheel,(vec2(cell.x+k*h.x,y*h.y)+clamp(u*h,vec2(.5),h-.5))/vec2(cell.x*2.5,cell.y)).rgb;return s*s*2.;}" +
    // The car as it stands in its own picture, before the film.
    "vec3 car(){vec3 c=pow(texture2D(base,v).rgb,vec3(2.2))*.62;vec2 w=clamp(v,vec2(.0014),vec2(.9986));" +
    "c+=light[0]*lamp(0.,w)+light[1]*lamp(1.,w)+light[2]*lamp(2.,w);" +
    "if(painted>.5){float m=clamp((texture2D(coat,v*vec2(760.,646.)/vec2(1536.,656.)).r-.03)/.94,0.,1.);if(m>0.)" +
    "c+=m*(paint0*gain(1.,1.,w).r*vec3(1.09,1.2,1.364)+paint*(light[0]*gain(0.,0.,w)+light[1]*gain(1.,0.,w)+light[2]*gain(0.,1.,w)));}" +
    "c=max(c,0.);if(rimmed>.5){vec2 x=v*vec2(760.,646.),a=x-box[0].xy,b=x-box[1].xy,u=vec2(-1.);" +
    "if(a.x>=0.&&a.y>=0.&&a.x<box[0].z&&a.y<box[0].w)u=a;else if(b.x>=0.&&b.y>=0.&&b.x<box[1].z&&b.y<box[1].w)u=b+vec2(box[0].z,0.);" +
    "if(u.x>=0.){u/=cell;vec3 t=texture2D(wheel,clamp(u*cell,vec2(.5),cell-.5)/vec2(cell.x*2.5,cell.y)).rgb;float o=clamp((t.r-.03)/.94,0.,1.);if(o>0.){" +
    "vec3 g=(t.g*t.g+rim*t.b*t.b)*2.*vec3(.62,.68,.775)+light[0]*spin(0.,0.,u)+light[1]*spin(1.,0.,u)+light[2]*spin(2.,0.,u)" +
    "+rim*(light[0]*spin(0.,1.,u)+light[1]*spin(1.,1.,u)+light[2]*spin(2.,1.,u));c=mix(c,g,o);}}}return c;}" +
    "vec3 film(vec3 c){float t=max(c.r,max(c.g,c.b));c=mix(c,vec3(t),clamp((t-1.1)*.22,0.,.55));return pow(1.-exp(-c*1.25),vec3(1./2.2));}";
  // Draws the part uv of a picture (left, top, right, bottom, 0-1) at a place on the canvas (-1 to 1).
  var VERT = "attribute vec2 a;varying vec2 v;uniform vec4 at,uv;void main(){v=a*.5+.5;gl_Position=vec4(mix(at.xy,at.zw,v),0.,1.);v=mix(uv.xy,uv.zw,v);}";
  var FRAG = BODY + "uniform vec2 crop;uniform float dim;void main(){vec3 c=car();" +
    // Fade into the black page on every side.
    "float y=(v.y-crop.x)/(crop.y-crop.x);float e=smoothstep(0.,dim,y)*smoothstep(1.,.8,y)*mix(.55,1.,smoothstep(0.,.14,v.x)*smoothstep(1.,.86,v.x));" +
    "gl_FragColor=vec4(film(c)*pow(e,1./2.2),1.);}";
  // The showroom: the same cars, cut out of their own pictures and set on one floor. Drawn in layers, one part at a time:
  // 0 the empty room, 1 the shadow under a car, 2 its light on the floor, 3 the car, 4 the edges, 5 just a copy of base.
  // cut (car/crew) holds the outline in red, the shadow in green, and where its light may fall in blue.
  var ROOM_FRAG = BODY + "uniform sampler2D cut;uniform float part;void main(){" +
    "if(part>4.5){gl_FragColor=texture2D(base,v);return;}" +
    "if(part<.5){gl_FragColor=vec4(film(pow(texture2D(base,v).rgb,vec3(2.2))*2.5),1.);return;}" +
    "if(part>3.5){float e=mix(.35,1.,smoothstep(0.,.3,v.y))*smoothstep(1.,.80,v.y);gl_FragColor=vec4(vec3(pow(e,1./2.2)),1.);return;}" +
    "vec3 k=texture2D(cut,v).rgb;k.b=clamp((k.b-.06)/.92,0.,1.);if(part<1.5){gl_FragColor=vec4(vec3(pow(mix(1.,k.g,k.b),1./2.2)),1.);return;}" +
    "if(part<2.5){if(k.b<.004)discard;vec2 w=clamp(v,vec2(.0014),vec2(.9986));gl_FragColor=vec4(film((light[0]*lamp(0.,w)+light[1]*lamp(1.,w)+light[2]*lamp(2.,w))*k.b),1.);return;}" +
    "if(k.r<.125)discard;gl_FragColor=vec4(film(car()),smoothstep(.12,.88,k.r));}";

  // ── The one canvas ──
  var PICS = ["base", "glow", "coat", "wheel", "cut"], ROOMY = 44e6;       // bytes of pictures to keep on the graphics card
  var canvas = null, gl = null, one = null, many = null, holder = null, broken = false, shown = {};
  var store = {}, coming = {}, tick = 0;                                    // file: { t: texture, w, h, hdr, used }

  function program(vert, frag) {
    var p = gl.createProgram(), at = {};
    [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]].forEach(function (s) {
      var o = gl.createShader(s[0]); gl.shaderSource(o, s[1]); gl.compileShader(o); gl.attachShader(p, o);
    });
    gl.bindAttribLocation(p, 0, "a");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    gl.useProgram(p);
    ["at", "uv", "light", "crop", "dim", "paint", "paint0", "painted", "rim", "rimmed", "box", "cell", "part", "hdr"].forEach(function (n) { at[n] = gl.getUniformLocation(p, n); });
    PICS.forEach(function (n, i) { gl.uniform1i(gl.getUniformLocation(p, n), i); });
    return { p: p, at: at };
  }
  // The canvas, ready to draw on. Nothing without WebGL, or while the phone has taken it back.
  function ready() {
    if (gl || broken) return !!gl;
    if (!canvas) {
      canvas = document.createElement("canvas");
      // Phones take the graphics memory back from pages in the background.
      canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); gl = one = many = null; Object.keys(store).forEach(function (f) { store[f].gone = true; }); store = {}; coming = {}; shown = {}; broken = true;
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas); });      // black, not a white box, until it is back
      canvas.addEventListener("webglcontextrestored", function () { broken = false; });
    }
    gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) { broken = true; return false; }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);        // most pictures are measurements, not photos: take them as they are
    one = program(VERT, FRAG);
    if (!one) { gl = null; broken = true; }
    return !!gl;
  }
  // Is there no WebGL at all? Then the car is a plain picture, just not lit.
  function plain() { return broken && !(canvas && canvas.getContext("webgl")); }

  function texture() {
    var t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
      .forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p[0], p[1]); });
    return t;
  }
  // Decoded off the page's own time where the browser can, so that nothing stutters while a car comes in.
  function picture(file) {
    return new Promise(function (ok, no) {
      var i = new Image();
      i.onload = function () { if (i.decode) i.decode().then(function () { ok(i); }, function () { ok(i); }); else ok(i); };
      i.onerror = no; i.src = "car/" + file + ".jpg";
    });
  }
  // A picture on the graphics card. Every page shares them, and what hasn't been used for a while makes room.
  function need(file) {
    if (store[file]) { store[file].used = ++tick; return Promise.resolve(store[file]); }
    return coming[file] || (coming[file] = picture(file).then(function (i) {
      delete coming[file];
      if (!ready()) throw new Error("no canvas");
      var e = store[file] = { t: texture(), w: i.width, h: i.height, hdr: false, used: ++tick };
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, i);
      if (file.indexOf("glow/") === 0) e.hdr = brightened(e);
      return e;
    }, function (x) { delete coming[file]; throw x; }));
  }
  function maybe(file) { return file ? need(file).catch(function () { return null; }) : Promise.resolve(null); }
  function tidy(keep) {
    var all = Object.keys(store), sum = all.reduce(function (n, f) { return n + store[f].w * store[f].h * 4; }, 0);
    all.sort(function (a, b) { return store[a].used - store[b].used; }).forEach(function (f) {
      if (sum <= ROOMY || keep.indexOf(store[f]) >= 0) return;
      sum -= store[f].w * store[f].h * 4; gl.deleteTexture(store[f].t); store[f].gone = true; delete store[f];
    });
  }
  // Did the browser brighten the picture of the lamps? iPhones turned the gray ones into HDR once they were also drawn on a
  // 2D canvas: 1 becomes 106, and the whole car goes white. A good one is mostly dark, so almost nothing below 60 gives it away.
  function brightened(e) {
    var f = gl.createFramebuffer(), dark = 0, lit = 0, px = new Uint8Array(e.w * 4 * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, e.t, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) [.36, .66].forEach(function (y) {
      gl.readPixels(0, Math.floor(e.h * y), e.w, 4, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (var i = 0; i < px.length; i++) if (i % 4 < 3) { if (px[i] > 60) lit++; else if (px[i]) dark++; }
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f);
    return lit > 200 && dark < lit * .02;
  }

  // Where the car sits in its picture, 0-1 down.
  // The entry in garage.js behind a view: at is the part about this very picture.
  var known = null;
  function entry(view) {
    if (!known) {
      known = {};
      GARAGE.forEach(function (c) {
        if (c.back) known[c.back] = { car: c };
        [c].concat(c.face ? [c.face, c.face.both] : []).forEach(function (f) { known[f.id] = { car: c, at: f }; });
      });
    }
    return known[view] || {};
  }
  function place(view) { return entry(view).at || { roof: .29, floor: .72 }; }
  function coatOf(view) { return (entry(view).car || {}).coat; }
  function linear(v) { return Math.pow(v / 255, 2.2); }
  // The pictures show the paint as graphite. A color is what it adds to that.
  // The few cars that are another color in their picture say which: coat, for
  // the light that is always there (red, green, blue) and for the lamps.
  function tint(hex, coat, lamps) {
    return [.07, .073, .08].map(function (graphite, i) { return linear(parseInt(hex.substr(1 + i * 2, 2), 16)) - (coat ? (lamps ? coat[3] : coat[i]) : graphite); });
  }

  function solid(hex) { return [1, 3, 5].map(function (n) { return linear(parseInt(hex.substr(n, 2), 16)); }); }
  // Soften fast flashing a little, the way a camera would. now: 27 numbers, kept from one frame to the next.
  function soften(now, colors, level) {
    for (var i = 0; i < 27; i++) {
      var c = colors[(i / 3) | 0], to = c ? linear(c[i % 3]) * level : 0;
      now[i] += (to - now[i]) * (to > now[i] ? .6 : .35);
    }
  }
  // Which pictures a car needs. half: the small set for the showroom, unless the big one is there already.
  function files(view, color, rims, half) {
    var spot = place(view), glow = "glow/" + view;
    if (!spot.wheels || rims === "stock" && !spot.own) rims = "";
    return Promise.all([need(view), need(half && !store[glow] ? "glow/half/" + view : glow), maybe(color && "coat/" + view), maybe(rims && "rim/" + view + "-" + rims)]).then(function (p) {
      return { view: view, spot: spot, pics: p, color: color, coat: !!p[2], rims: !!p[3] };
    });
  }
  // Everything about one car that the shaders want to know.
  function dress(at, c, light, rimColor) {
    c.pics.forEach(function (e, i) { if (e) { e.used = ++tick; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, e.t); } });
    gl.uniformMatrix3fv(at.light, false, light); gl.uniform1f(at.hdr, c.pics[1].hdr ? 1 : 0);
    gl.uniform1f(at.painted, c.coat ? 1 : 0); gl.uniform1f(at.rimmed, c.rims ? 1 : 0);
    if (c.coat) [[at.paint0, 0], [at.paint, 1]].forEach(function (u) { gl.uniform3fv(u[0], tint(c.color, coatOf(c.view), u[1])); });
    if (c.rims) { gl.uniform4fv(at.box, c.spot.wheels); gl.uniform2f(at.cell, c.pics[3].w / 2.5, c.pics[3].h); gl.uniform3fv(at.rim, solid(rimColor)); }
  }
  // Brings the canvas to a page, at the right size. Says how big that is, or nothing when there is nothing to see.
  function stage(to) {
    var w = to.clientWidth, h = to.clientHeight, k = Math.min(2, window.devicePixelRatio || 1, 960 / w);
    if (!w || !h) return null;
    if (canvas.parentNode !== to) { to.appendChild(canvas); shown = {}; }
    var cw = Math.round(w * k), ch = Math.round(h * k);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; shown = {}; }
    holder = to;
    return { w: w, h: h };
  }
  // Has anything changed enough to see since it was last drawn? If not, the picture can stay as it is.
  function changed(key, lights) {
    var same = shown.key === key && shown.lights.length === lights.length;
    for (var i = 0; same && i < lights.length; i++) if (Math.abs(lights[i] - shown.lights[i]) > .0012) same = false;
    if (same) return false;
    shown = { key: key, lights: Float32Array.from(lights) };
    return true;
  }
  document.addEventListener("visibilitychange", function () { shown = {}; });

  // One car on a page. show(view) picks it, draw(colors) lights it: one [r, g, b]
  // of 0-255 per light, and how bright the lights are, 0-1.
  function Car(box) {
    var want = "", have = null, smooth = new Float32Array(27), crop = [0, 1], color = "", rims = "", rimColor = "", turn = 0;

    // The person's paint: "#rrggbb", or nothing for graphite.
    function paint(hex) { if (!hex !== !color) want = ""; color = hex || ""; }
    // Other rims, "" for the car's own, and their color, "" for as they come.
    function wheels(style, hex) { var s = style || (hex ? "stock" : ""); if (s !== rims) want = ""; rims = s; rimColor = hex || "#c4c6ca"; }

    function show(view) {
      if (view === want && (!have || !gone(have))) return;
      want = view;
      var mine = ++turn;
      files(view, color, rims).then(function (c) { if (mine === turn) have = c; }).catch(function () {
        if (plain()) { box.style.background = "url(car/" + view + ".jpg) center / cover"; return; }
        setTimeout(function () { if (mine === turn) want = ""; }, broken ? 300 : 5000);       // offline, or the phone took the canvas back: try again later
      });
    }
    // Its pictures made room for others, or went with the canvas.
    function gone(c) { return c.pics.some(function (e) { return e && e.gone; }); }

    function draw(colors, level) {
      if (!gl || !have || have.view !== want) { if (gl && holder !== box && canvas.parentNode) canvas.parentNode.removeChild(canvas); return; }
      soften(smooth, colors, level);
      var size = stage(box), spot = have.spot;
      if (!size) return;
      // A flatter box shows less of the top and bottom, never a squashed car.
      var part = have.pics[0].w / have.pics[0].h * size.h / size.w, mid = part < 1 ? Math.max(part / 2, Math.min(1 - part / 2, (spot.roof + spot.floor) / 2 + .005)) : .5;
      if (part < 1 && spot.top) mid = Math.min(1 - part / 2, spot.top + Math.max(0, .74 - part) * .3 + part / 2);
      crop[0] = mid - part / 2; crop[1] = mid + part / 2;
      have.color = color;
      if (!changed([have.view, color, rims, rimColor].join(), smooth)) return;
      var at = one.at;
      gl.useProgram(one.p); gl.disable(gl.BLEND); gl.viewport(0, 0, canvas.width, canvas.height);
      dress(at, have, smooth, rimColor);
      gl.uniform2fv(at.crop, crop); gl.uniform1f(at.dim, spot.dim || .3);
      gl.uniform4f(at.at, -1, 1, 1, -1); gl.uniform4f(at.uv, 0, crop[0], 1, crop[1]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      tidy(have.pics);
    }
    // How far down the canvas the roof of the front view is, 0-1.
    function roof() { return (place(want).roof - crop[0]) / (crop[1] - crop[0]); }
    return { show: show, paint: paint, wheels: wheels, draw: draw, roof: roof };
  }

  // Friends side by side in a showroom. Where the middle of each car stands in the picture of the room (0-1 across and
  // down) and how long a metre is there, as a share of its width; the first is in front. From tools/car/garage/crew/room.py.
  var PLACES = {2: [[0.3287, 0.8293, 0.1497], [0.6438, 0.7876, 0.1257]], 3: [[0.2364, 0.8154, 0.1233], [0.5, 0.7828, 0.1062], [0.6992, 0.7582, 0.0932]], 4: [[0.1842, 0.8041, 0.1039], [0.4076, 0.778, 0.0913], [0.5824, 0.7575, 0.0814], [0.723, 0.7411, 0.0734]]}, ROOM = 1.5;
  function Room(box) {
    var want = "", cars = [], room = null, still = null, turn = 0;

    // Everyone's car, from left to right: { view, paint, rims, rimColor }, colors as in Car. Two to four of them.
    function show(list) {
      var key = JSON.stringify(list);
      if (key === want && !(room && (room.gone || cars.some(function (c) { return c.pics.some(function (e) { return e && e.gone; }); })))) return;
      want = key;
      var mine = ++turn, n = Math.min(4, Math.max(2, list.length));
      Promise.all([need("crew/room" + n)].concat(list.map(function (c, i) {
        return Promise.all([files(c.view, c.paint, c.rims || (c.rimColor ? "stock" : ""), true), need("crew/" + c.view)]).then(function (p) {
          p[0].pics.push(p[1]);
          return Object.assign(p[0], { rimColor: c.rimColor || "#c4c6ca", place: PLACES[n][i], light: new Float32Array(27) });
        });
      }))).then(function (got) {
        if (mine !== turn) return;
        many = many || program(VERT, ROOM_FRAG);
        room = got[0]; cars = many ? got.slice(1) : []; still = null; shown = {};
      }).catch(function () { setTimeout(function () { if (mine === turn) want = ""; }, broken ? 300 : 5000); });
    }

    // lights: for each car, one [r, g, b] of 0-255 per lamp.
    function draw(lights, level) {
      if (!gl || !cars.length || room.gone) { if (gl && holder !== box && canvas.parentNode) canvas.parentNode.removeChild(canvas); return; }
      var all = new Float32Array(27 * cars.length);
      cars.forEach(function (c, i) { soften(c.light, lights[i] || [], level); all.set(c.light, i * 27); });
      var size = stage(box);
      if (!size || !changed(want, all)) return;
      // A flatter box shows less of the ceiling, a taller one stops at the edge.
      var tall = Math.min(1, ROOM * size.h / size.w), top = (1 - tall) * .72, y = function (v) { return 1 - (v - top) / tall * 2; }, at = many.at;
      gl.useProgram(many.p); gl.viewport(0, 0, canvas.width, canvas.height);
      // from, to: which part of its picture (left, top, right, bottom); a car's own place in the room, or all of it.
      function part(k, c, r) {
        r = r || [0, 0, 1, 1];
        gl.uniform1f(at.part, k); gl.uniform4fv(at.uv, r);
        if (c) { var w = c.place[2] / c.spot.spot[2], h = w * 646 / 760 * ROOM, x0 = c.place[0] - c.spot.spot[0] * w, y0 = c.place[1] - c.spot.spot[1] * h; gl.uniform4f(at.at, (x0 + r[0] * w) * 2 - 1, y(y0 + r[1] * h), (x0 + r[2] * w) * 2 - 1, y(y0 + r[3] * h)); }
        else gl.uniform4f(at.at, -1, 1, 1, -1);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      function use(unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
      // The room and the shadows never change: they are drawn once, and copied after that.
      if (!still || still.w !== canvas.width || still.h !== canvas.height) {
        if (still) gl.deleteTexture(still.t);
        still = { t: texture(), w: canvas.width, h: canvas.height };
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, still.w, still.h, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
        gl.disable(gl.BLEND); use(0, room.t); part(0, null, [0, top, 1, top + tall]);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
        cars.forEach(function (c) { use(4, c.pics[4].t); part(1, c, [0, c.spot.spot[7], 1, 1]); });
        use(0, still.t); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, still.w, still.h);
      }
      room.used = ++tick;
      gl.disable(gl.BLEND); use(0, still.t); part(5, null, [0, 1, 1, 0]);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      cars.forEach(function (c) { use(1, c.pics[1].t); use(4, c.pics[4].t); gl.uniformMatrix3fv(at.light, false, c.light); gl.uniform1f(at.hdr, c.pics[1].hdr ? 1 : 0); part(2, c, [0, c.spot.spot[7], 1, 1]); });
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      for (var i = cars.length - 1; i >= 0; i--) { dress(at, cars[i], cars[i].light, cars[i].rimColor); part(3, cars[i], cars[i].spot.spot.slice(3, 7)); }      // the ones at the back first
      gl.blendFunc(gl.ZERO, gl.SRC_COLOR); part(4, null);
      tidy([room].concat.apply([room], cars.map(function (c) { return c.pics; })));
    }
    return { show: show, draw: draw };
  }
  return { Car: Car, Room: Room, place: place };
})();
