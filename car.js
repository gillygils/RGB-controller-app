/* The car pictures. Each view is one normal picture of the car in the dark plus
 * one picture per light, packed 3 x 3 into a second file. Adding those up in the
 * colors that are playing lights the car for real: paint, floor and wall.
 * Who made the 3D models is in garage.js and under Credits in Settings. */
var CAR = (function () {
  "use strict";

  // Views: row2, row3, row4 (the Golf), and the front (id) and back of every car in garage.js.
  var VERT = "attribute vec2 a;varying vec2 v;uniform vec2 crop;void main(){v=vec2(a.x*.5+.5,mix(crop.x,crop.y,.5-a.y*.5));gl_Position=vec4(a,0.,1.);}";
  var FRAG = "precision highp float;varying vec2 v;uniform vec2 crop;uniform sampler2D base,lamps;uniform vec3 light[9];" +
    "void main(){vec3 c=pow(texture2D(base,v).rgb,vec3(2.2))*.62;vec2 w=clamp(v,vec2(.0014),vec2(.9986));" +
    "for(int i=0;i<9;i++){float k=float(i),r=floor(k/3.+.01);float s=texture2D(lamps,(w+vec2(k-r*3.,r))/3.).r;c+=s*s*1.6*light[i];}" +
    "float m=max(c.r,max(c.g,c.b));c=mix(c,vec3(m),clamp((m-1.1)*.22,0.,.55));c=1.-exp(-c*1.25);" +
    // Fade into the black page on every side.
    "float y=(v.y-crop.x)/(crop.y-crop.x);c*=smoothstep(0.,.3,y)*smoothstep(1.,.8,y)*mix(.55,1.,smoothstep(0.,.14,v.x)*smoothstep(1.,.86,v.x));" +
    "gl_FragColor=vec4(pow(c,vec3(1./2.2)),1.);}";

  function picture(file) {
    return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = "car/" + file + ".jpg"; });
  }
  var loaded = {};
  var recent = [];                         // decoded pictures are big: keep the last few
  function load(view) {
    recent = [view].concat(recent.filter(function (v) { return v !== view; }));
    recent.splice(8).forEach(function (v) { delete loaded[v]; });
    return loaded[view] || (loaded[view] = Promise.all([picture(view), picture(view + "-lights")]).catch(function (e) { delete loaded[view]; throw e; }));
  }
  // Where the car sits in its picture, 0-1 down.
  function place(view) { return GARAGE.find(function (c) { return c.id === view; }) || { roof: .29, floor: .72 }; }
  function linear(v) { return Math.pow(v / 255, 2.2); }

  // One canvas. show(view) picks the car, draw(colors) lights it: one [r, g, b]
  // of 0-255 per light, and how bright the lights are, 0-1.
  function Car(canvas) {
    var gl = null, at = {}, want = "", have = "", smooth = new Float32Array(27), out = new Float32Array(27), crop = [0, 1], ratio = 1;

    function setup() {
      gl = canvas.getContext("webgl", { alpha: false, antialias: false });
      if (!gl) return;
      var p = gl.createProgram();
      [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]].forEach(function (s) {
        var o = gl.createShader(s[0]); gl.shaderSource(o, s[1]); gl.compileShader(o); gl.attachShader(p, o);
      });
      gl.bindAttribLocation(p, 0, "a");
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { gl = null; return; }
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      at = { light: gl.getUniformLocation(p, "light"), crop: gl.getUniformLocation(p, "crop") };
      ["base", "lamps"].forEach(function (n, i) {
        gl.uniform1i(gl.getUniformLocation(p, n), i);
        gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
          .forEach(function (t) { gl.texParameteri(gl.TEXTURE_2D, t[0], t[1]); });
      });
    }
    // Phones take the graphics memory back from pages in the background.
    canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); have = ""; gl = null; });
    canvas.addEventListener("webglcontextrestored", function () { var v = want; want = ""; setup(); show(v); });

    function show(view) {
      if (view === want) return;
      want = view;
      load(view).then(function (pics) {
        if (want !== view) return;
        ratio = pics[0].width / pics[0].height;
        if (!gl && !canvas.dataset.plain) setup();
        if (!gl) {                               // no WebGL: the car, just not lit
          canvas.dataset.plain = "1";
          canvas.style.background = "url(car/" + view + ".jpg) center / cover";
          return;
        }
        pics.forEach(function (p, i) { gl.activeTexture(gl.TEXTURE0 + i); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, p); });
        have = view;
      }).catch(function () { setTimeout(function () { if (want === view) want = ""; }, 5000); });       // offline: try again later
    }

    function draw(colors, level) {
      if (!gl || !have || have !== want) return;
      // Soften fast flashing a little, the way a camera would.
      for (var i = 0; i < 27; i++) {
        var c = colors[(i / 3) | 0];
        out[i] = c ? linear(c[i % 3]) * level : 0;
        smooth[i] += (out[i] - smooth[i]) * (out[i] > smooth[i] ? .6 : .35);
      }
      var box = canvas.getBoundingClientRect(), w = Math.min(960, Math.round(box.width * Math.min(2, window.devicePixelRatio || 1))), h = Math.round(w * box.height / box.width);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
      // A flatter box shows less of the top and bottom, never a squashed car.
      var part = ratio * box.height / box.width, mid = part < 1 ? Math.max(part / 2, Math.min(1 - part / 2, (place(have).roof + place(have).floor) / 2 + .005)) : .5;
      crop[0] = mid - part / 2; crop[1] = mid + part / 2;
      gl.uniform2fv(at.crop, crop); gl.uniform3fv(at.light, smooth);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // How far down the canvas the roof of the front view is, 0-1.
    function roof() { return (place(want).roof - crop[0]) / (crop[1] - crop[0]); }
    return { show: show, draw: draw, roof: roof };
  }
  return { Car: Car, place: place };
})();
