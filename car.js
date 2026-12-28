/* The car pictures. Each view is one normal picture of the car in the dark plus
 * one picture per light, packed 3 x 3 into a second file. Adding those up in the
 * colors that are playing lights the car for real: paint, floor and wall.
 * A third picture (car/paint) says where the paint is and how much of each light
 * it sends back, so the car can have any color without a picture for each one.
 * Other rims come the same way (car/rims): just the wheels, for each lamp, with
 * black rims and with what a rim color adds.
 * With friends, everyone's car stands in one showroom (car/crew): cut out of its
 * own picture, with its shadow and its light on the shared floor.
 * Who made the 3D models is in garage.js and under Credits in Settings. */
var CAR = (function () {
  "use strict";

  // Views: the front (id) and back of every car in garage.js, and for some bikes the face: the headlight
  // up close, where each light is one LED in it, and both: the whole bike with those LEDs two by two,
  // then the underglow in five parts.
  var VERT = "attribute vec2 a;varying vec2 v;uniform vec2 crop;void main(){v=vec2(a.x*.5+.5,mix(crop.x,crop.y,.5-a.y*.5));gl_Position=vec4(a,0.,1.);}";
  var BODY = "precision highp float;varying vec2 v;uniform sampler2D base,lamps,coat;uniform vec3 light[9],paint,paint0;uniform float painted,hdr;" +
    "uniform sampler2D wheel;uniform vec4 box[2];uniform vec2 cell;uniform vec3 rim;uniform float rimmed;" +
    // Square of a spot in the rim picture: cell q across and r down, of size z, at place w (0-1) in it.
    "float spot(float q,float r,vec2 z,vec2 w){float s=texture2D(wheel,(vec2(q,r)*z+clamp(w*z,vec2(.5),z-.5))/(cell*vec2(3.,2.5))).r;return s*s*2.;}" +
    // Light number i (0 is the light that is always there) in the paint picture.
    "float gain(float i,vec2 w){float k=i<4.?i:i+4.,r=i<4.?floor(k/2.+.01):floor(k/4.+.01),q=i<4.?k-r*2.+2.:k-r*4.;float s=texture2D(coat,(vec2(q*384.,r*328.)+clamp(w*vec2(380.,323.),vec2(.5),vec2(379.5,322.5)))/vec2(1536.,1312.)).r;return s*s*2.;}" +
    "float lamp(int i,vec2 w){float k=float(i),r=floor(k/3.+.01);float s=texture2D(lamps,(w+vec2(k-r*3.,r))/3.).r;" +
    // Some iPhones hand over this picture as HDR (PQ), see brightened(): undo that.
    "if(hdr>.5){float q=pow(s,1./78.84375);s=pow(max(q-.8359375,0.)/(18.8515625-18.6875*q),1./.1593017578);}return s*s*1.6;}" +
    // The car as it stands in its own picture, before the film.
    "vec3 car(){vec3 c=pow(texture2D(base,v).rgb,vec3(2.2))*.62;vec2 w=clamp(v,vec2(.0014),vec2(.9986));" +
    "float m=painted>.5?clamp((texture2D(coat,v*vec2(760.,646.)/vec2(1536.,1312.)).r-.03)/.94,0.,1.):0.;vec3 p=paint*m;if(m>0.)c+=paint0*m*gain(0.,w)*vec3(1.09,1.2,1.364);" +
    "for(int i=0;i<9;i++){c+=lamp(i,w)*light[i];if(m>0.)c+=p*gain(float(i)+1.,w)*light[i];}" +
    "c=max(c,0.);if(rimmed>.5){vec2 x=v*vec2(760.,646.),a=x-box[0].xy,b=x-box[1].xy,u=vec2(-1.);" +
    "if(a.x>=0.&&a.y>=0.&&a.x<box[0].z&&a.y<box[0].w)u=a;else if(b.x>=0.&&b.y>=0.&&b.x<box[1].z&&b.y<box[1].w)u=b+vec2(box[0].z,0.);" +
    "if(u.x>=0.){u/=cell;float o=clamp((texture2D(wheel,clamp(u*cell,vec2(.5),cell-.5)/(cell*vec2(3.,2.5))).r-.03)/.94,0.,1.);if(o>0.){" +
    "vec3 g=(spot(1.,0.,cell,u)+rim*spot(2.,0.,cell,u))*vec3(.62,.68,.775);for(int i=0;i<9;i++){float n=float(i)*2.,r=floor(n/6.+.01),q=n-r*6.;g+=light[i]*(spot(q,r+2.,cell*.5,u)+rim*spot(q+1.,r+2.,cell*.5,u));}c=mix(c,g,o);}}}return c;}" +
    "vec3 film(vec3 c){float t=max(c.r,max(c.g,c.b));c=mix(c,vec3(t),clamp((t-1.1)*.22,0.,.55));return pow(1.-exp(-c*1.25),vec3(1./2.2));}";
  var FRAG = BODY + "uniform vec2 crop;uniform float dim;void main(){vec3 c=car();" +
    // Fade into the black page on every side.
    "float y=(v.y-crop.x)/(crop.y-crop.x);float e=smoothstep(0.,dim,y)*smoothstep(1.,.8,y)*mix(.55,1.,smoothstep(0.,.14,v.x)*smoothstep(1.,.86,v.x));" +
    "gl_FragColor=vec4(film(c)*pow(e,1./2.2),1.);}";
  // The showroom: the same cars, cut out of their own pictures and set on one floor. Drawn in layers, one part at a time:
  // 0 the empty room, 1 the shadow under a car, 2 its light on the floor, 3 the car, 4 the edges, 5 just a copy of base.
  // cut (car/crew) holds the outline in red, the shadow in green, and where its light may fall in blue.
  var ROOM_VERT = "attribute vec2 a;varying vec2 v;uniform vec4 at;void main(){v=a*.5+.5;gl_Position=vec4(mix(at.xy,at.zw,v),0.,1.);}";
  var ROOM_FRAG = BODY + "uniform sampler2D cut;uniform float part;uniform vec2 crop;void main(){" +
    "if(part>4.5){gl_FragColor=texture2D(base,v);return;}" +
    "if(part<.5){gl_FragColor=vec4(film(pow(texture2D(base,vec2(v.x,mix(crop.x,crop.y,v.y))).rgb,vec3(2.2))*2.5),1.);return;}" +
    "if(part>3.5){float e=mix(.35,1.,smoothstep(0.,.3,v.y))*smoothstep(1.,.80,v.y);gl_FragColor=vec4(vec3(pow(e,1./2.2)),1.);return;}" +
    "vec3 k=texture2D(cut,v).rgb;k.b=clamp((k.b-.06)/.92,0.,1.);if(part<1.5){gl_FragColor=vec4(vec3(pow(mix(1.,k.g,k.b),1./2.2)),1.);return;}" +
    "if(part<2.5){vec3 c=vec3(0.);vec2 w=clamp(v,vec2(.0014),vec2(.9986));for(int i=0;i<9;i++)c+=lamp(i,w)*light[i];gl_FragColor=vec4(film(c*k.b),1.);return;}" +
    "gl_FragColor=vec4(film(car()),smoothstep(.12,.88,k.r));}";

  function picture(file) {
    return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = "car/" + file + ".jpg"; });
  }
  var loaded = {};
  var recent = [];                         // decoded pictures are big: keep the last few
  function load(view, coat, rims) {
    recent = [view].concat(recent.filter(function (v) { return v !== view; }));
    recent.splice(8).forEach(function (v) { delete loaded[v]; delete loaded[v + "+"]; Object.keys(loaded).forEach(function (k) { if (k.indexOf(v + "/") === 0) delete loaded[k]; }); });
    var pics = loaded[view] || (loaded[view] = Promise.all([picture(view), picture(view + "-lights")]).catch(function (e) { delete loaded[view]; throw e; }));
    function extra(key, file) { return loaded[key] || (loaded[key] = picture(file).catch(function () { delete loaded[key]; return null; })); }
    return Promise.all([pics, coat ? extra(view + "+", "paint/" + view) : null, rims ? extra(view + "/" + rims, "rims/" + view + "-" + rims) : null])
      .then(function (p) { return p[0].concat(p[1], p[2]); });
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

  // A canvas ready to draw on with these shaders: the context and where its settings go, or nothing without WebGL.
  var PICS = ["base", "lamps", "coat", "wheel", "cut"];
  function start(canvas, vert, frag, shape) {
    var gl = canvas.getContext("webgl", { alpha: false, antialias: false }), at = {};
    if (!gl) return null;
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]].forEach(function (s) {
      var o = gl.createShader(s[0]); gl.shaderSource(o, s[1]); gl.compileShader(o); gl.attachShader(p, o);
    });
    gl.bindAttribLocation(p, 0, "a");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    ["light", "crop", "dim", "paint", "paint0", "painted", "rim", "rimmed", "box", "cell", "at", "part", "hdr"].forEach(function (n) { at[n] = gl.getUniformLocation(p, n); });
    PICS.forEach(function (n, i) { gl.uniform1i(gl.getUniformLocation(p, n), i); });
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);        // most pictures are measurements, not photos: take them as they are
    return { gl: gl, at: at };
  }
  // Did the browser brighten the picture of the lamps in this texture? iPhones can turn it into HDR once it was also drawn on
  // a 2D canvas: 1 becomes 106, and the whole car goes white. A good one is mostly dark, so almost nothing below 60 gives it away.
  function brightened(gl, tex, wide, high) {
    var f = gl.createFramebuffer(), dark = 0, lit = 0, px = new Uint8Array(wide * 4 * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) [.12, .22, .5, .8].forEach(function (y) {
      gl.readPixels(0, Math.floor(high * y), wide, 4, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (var i = 0; i < px.length; i += 4) if (px[i] > 60) lit++; else if (px[i]) dark++;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f);
    return lit > 200 && dark < lit * .02;
  }
  function texture(gl, picture) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
      .forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p[0], p[1]); });
    if (picture) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture);
    return t;
  }
  function solid(hex) { return [1, 3, 5].map(function (n) { return linear(parseInt(hex.substr(n, 2), 16)); }); }
  // Soften fast flashing a little, the way a camera would. now: 27 numbers, kept from one frame to the next.
  function soften(now, colors, level) {
    for (var i = 0; i < 27; i++) {
      var c = colors[(i / 3) | 0], to = c ? linear(c[i % 3]) * level : 0;
      now[i] += (to - now[i]) * (to > now[i] ? .6 : .35);
    }
  }
  function fit(canvas) {
    var box = canvas.getBoundingClientRect(), w = Math.min(960, Math.round(box.width * Math.min(2, window.devicePixelRatio || 1))), h = Math.round(w * box.height / box.width);
    if (!w || !h) return null;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return box;
  }

  // One canvas. show(view) picks the car, draw(colors) lights it: one [r, g, b]
  // of 0-255 per light, and how bright the lights are, 0-1.
  function Car(canvas) {
    var gl = null, at = {}, want = "", have = "", smooth = new Float32Array(27), crop = [0, 1], ratio = 1, color = "", coated = false, rims = "", rimColor = "", rimmed = false, tex = [];

    function setup() {
      var on = start(canvas, VERT, FRAG, [-1, -1, 3, -1, -1, 3]);
      gl = on && on.gl; at = on && on.at;
      tex = gl ? PICS.slice(0, 4).map(function (n, i) { gl.activeTexture(gl.TEXTURE0 + i); return texture(gl); }) : [];
    }
    // Phones take the graphics memory back from pages in the background.
    canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); have = ""; gl = null; });
    canvas.addEventListener("webglcontextrestored", function () { var v = want; want = ""; coated = rimmed = false; setup(); show(v); });

    // The person's paint: "#rrggbb", or nothing for graphite.
    function paint(hex) { if (!hex !== !color) want = ""; color = hex || ""; }

    // Other rims, "" for the car's own, and their color, "" for as they come.
    function wheels(style, hex) { var s = style || (hex ? "stock" : ""); if (s !== rims) want = ""; rims = s; rimColor = hex || "#c4c6ca"; }

    var turn = 0;
    function show(view) {
      if (view === want) return;
      want = view;
      var mine = ++turn, spot = place(view).wheels, coat = !!color;
      load(view, coat, spot && rims && (rims !== "stock" || place(view).own) ? rims : "").then(function (pics) {
        if (want !== view || mine !== turn) return;
        ratio = pics[0].width / pics[0].height;
        if (!gl && !canvas.dataset.plain) setup();
        if (!gl) {                               // no WebGL: the car, just not lit
          canvas.dataset.plain = "1";
          canvas.style.background = "url(car/" + view + ".jpg) center / cover";
          return;
        }
        pics.forEach(function (p, i) { if (!p) return; gl.activeTexture(gl.TEXTURE0 + i); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, p); });
        gl.uniform1f(at.hdr, brightened(gl, tex[1], pics[1].width, pics[1].height) ? 1 : 0);
        coated = !!pics[2]; rimmed = !!pics[3];
        if (rimmed) { gl.uniform4fv(at.box, spot); gl.uniform2f(at.cell, pics[3].width / 3, pics[3].height / 2.5); }
        have = view;
      }).catch(function () { setTimeout(function () { if (want === view) want = ""; }, 5000); });       // offline: try again later
    }

    function draw(colors, level) {
      if (!gl || !have || have !== want) return;
      soften(smooth, colors, level);
      var box = fit(canvas);
      if (!box) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      // A flatter box shows less of the top and bottom, never a squashed car.
      var part = ratio * box.height / box.width, mid = part < 1 ? Math.max(part / 2, Math.min(1 - part / 2, (place(have).roof + place(have).floor) / 2 + .005)) : .5;
      if (part < 1 && place(have).top) mid = Math.min(1 - part / 2, place(have).top + Math.max(0, .74 - part) * .3 + part / 2);
      crop[0] = mid - part / 2; crop[1] = mid + part / 2;
      gl.uniform2fv(at.crop, crop); gl.uniform1f(at.dim, place(have).dim || .3); gl.uniform3fv(at.light, smooth);
      gl.uniform1f(at.painted, coated && color ? 1 : 0); [[at.paint0, 0], [at.paint, 1]].forEach(function (u) { gl.uniform3fv(u[0], coated && color ? tint(color, coatOf(have), u[1]) : [0, 0, 0]); });
      gl.uniform1f(at.rimmed, rimmed ? 1 : 0); if (rimmed) gl.uniform3fv(at.rim, solid(rimColor));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // How far down the canvas the roof of the front view is, 0-1.
    function roof() { return (place(want).roof - crop[0]) / (crop[1] - crop[0]); }
    return { show: show, paint: paint, wheels: wheels, draw: draw, roof: roof };
  }
  // Friends side by side in a showroom. Where the middle of each car stands in the picture of the room (0-1 across and
  // down) and how long a metre is there, as a share of its width; the first is in front. From tools/car/garage/crew/room.py.
  var PLACES = {2: [[0.3287, 0.8293, 0.1497], [0.6438, 0.7876, 0.1257]], 3: [[0.2364, 0.8154, 0.1233], [0.5, 0.7828, 0.1062], [0.6992, 0.7582, 0.0932]], 4: [[0.1842, 0.8041, 0.1039], [0.4076, 0.778, 0.0913], [0.5824, 0.7575, 0.0814], [0.723, 0.7411, 0.0734]]}, ROOM = 1.5;
  function Room(canvas) {
    var gl = null, at = null, want = "", cars = [], room = null, turn = 0;
    canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); want = ""; gl = null; room = null; cars = []; });

    // The same texture at half the size. Never by way of a 2D canvas: that is what made iPhones brighten it.
    function halved(big, w, h) {
      var small = texture(gl), f = gl.createFramebuffer();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, small, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteTexture(small); return big; }
      gl.disable(gl.BLEND); gl.viewport(0, 0, w, h);
      gl.uniform1f(at.part, 5); gl.uniform4fv(at.at, [-1, -1, 1, 1]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, big);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteTexture(big);
      return small;
    }

    // Everyone's car, from left to right: { view, paint, rims, rimColor }, colors as in Car. Two to four of them.
    function show(list) {
      var key = JSON.stringify(list);
      if (key === want) return;
      want = key;
      var mine = ++turn, n = Math.min(4, Math.max(2, list.length));
      Promise.all([picture("crew/room" + n)].concat(list.map(function (c) {
        var spot = place(c.view), rims = c.rims || (c.rimColor ? "stock" : "");
        if (!spot.wheels || rims === "stock" && !spot.own) rims = "";
        return Promise.all([load(c.view, !!c.paint, rims), picture("crew/" + c.view)]).then(function (p) { return { pics: p[0].concat(p[1]), spot: spot, view: c.view, paint: c.paint, rimColor: c.rimColor || "#c4c6ca" }; });
      }))).then(function (got) {
        if (mine !== turn) return;
        if (!gl) {
          var on = start(canvas, ROOM_VERT, ROOM_FRAG, [-1, -1, 1, -1, -1, 1, 1, 1]);
          if (!on) return;
          gl = on.gl; at = on.at;
        }
        // Let go of the last ones, then keep these on the graphics card. The lamps are drawn small here, so half their size will do.
        cars.concat(room || []).forEach(function (c) { c.tex.forEach(function (t) { if (t) gl.deleteTexture(t); }); });
        gl.activeTexture(gl.TEXTURE0);
        room = { tex: [texture(gl, got[0])] };
        cars = got.slice(1).map(function (c, i) {
          var hdr = false, tex = c.pics.map(function (p, k) {
            if (!p) return null;
            var t = texture(gl, p);
            if (k !== 1) return t;
            hdr = brightened(gl, t, p.width, p.height);
            return halved(t, p.width / 2, p.height / 2);
          });
          return { tex: tex, hdr: hdr, wheel: c.pics[3], spot: c.spot, view: c.view, paint: c.paint, rimColor: c.rimColor, place: PLACES[n][i], light: new Float32Array(27) };
        });
      }).catch(function () { setTimeout(function () { if (want === key) want = ""; }, 5000); });
    }

    // lights: for each car, one [r, g, b] of 0-255 per lamp.
    function draw(lights, level) {
      if (!gl || !cars.length) return;
      var box = fit(canvas);
      if (!box) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      // A flatter box shows less of the ceiling, a taller one stops at the edge.
      var tall = Math.min(1, ROOM * box.height / box.width), top = (1 - tall) * .72, y = function (v) { return 1 - (v - top) / tall * 2; };
      function part(k, tex, a) {
        gl.uniform1f(at.part, k); gl.uniform4fv(at.at, a || [-1, 1, 1, -1]);
        tex.forEach(function (t, i) { if (t) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); } });
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.disable(gl.BLEND); gl.uniform2f(at.crop, top, top + tall); part(0, room.tex);
      gl.enable(gl.BLEND);
      cars.forEach(function (c, i) {
        soften(c.light, lights[i] || [], level);
        var w = c.place[2] / c.spot.spot[2], h = w * 646 / 760 * ROOM, x0 = c.place[0] - c.spot.spot[0] * w, y0 = c.place[1] - c.spot.spot[1] * h;
        c.at = [x0 * 2 - 1, y(y0), (x0 + w) * 2 - 1, y(y0 + h)];
      });
      gl.blendFunc(gl.ZERO, gl.SRC_COLOR); cars.forEach(function (c) { part(1, c.tex, c.at); });
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); cars.forEach(function (c) { gl.uniform3fv(at.light, c.light); gl.uniform1f(at.hdr, c.hdr ? 1 : 0); part(2, c.tex, c.at); });
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      for (var i = cars.length - 1; i >= 0; i--) {                   // the ones at the back first
        var c = cars[i], coat = !!(c.paint && c.tex[2]), rims = !!c.tex[3];
        gl.uniform3fv(at.light, c.light); gl.uniform1f(at.hdr, c.hdr ? 1 : 0); gl.uniform1f(at.painted, coat ? 1 : 0); gl.uniform1f(at.rimmed, rims ? 1 : 0);
        if (coat) [[at.paint0, 0], [at.paint, 1]].forEach(function (u) { gl.uniform3fv(u[0], tint(c.paint, coatOf(c.view), u[1])); });
        if (rims) { gl.uniform4fv(at.box, c.spot.wheels); gl.uniform2f(at.cell, c.wheel.width / 3, c.wheel.height / 2.5); gl.uniform3fv(at.rim, solid(c.rimColor)); }
        part(3, c.tex, c.at);
      }
      gl.blendFunc(gl.ZERO, gl.SRC_COLOR); part(4, []);
    }
    return { show: show, draw: draw };
  }
  return { Car: Car, Room: Room, place: place };
})();
