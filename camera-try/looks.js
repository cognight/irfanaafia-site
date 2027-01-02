// The looks. Colour is plain arithmetic that matches the CSS filters used on the live picture,
// because drawing with canvas filters does not work in Safari.
(function () {
  "use strict";
  var ART = {}, ready = false, waiting = [];
  var FILES = { garland: "garland", bush: "bush", names: "names", shadi: "date-shadi", walima: "date-walima" };

  var LOOKS = [
    { id: "none",    name: "No frame", short: "No frame" },
    { id: "gold",    name: "Gold frame", short: "Gold", frame: gold },
    { id: "roses",   name: "Rose frame", short: "Roses", frame: roses },
    { id: "golden",  name: "Golden light", short: "Warm", colour: [["brightness", 1.07], ["sepia", 0.2], ["saturate", 1.22], ["contrast", 0.97]], light: "255,178,92" },
    { id: "soft",    name: "Soft rose", short: "Soft", colour: [["contrast", 0.94], ["saturate", 1.08], ["brightness", 1.1]], light: "255,150,160" },
    { id: "classic", name: "Black and white", short: "B & W", colour: [["saturate", 0], ["contrast", 1.1], ["brightness", 1.06]] }
  ];

  function load() {
    var left = Object.keys(FILES).length;
    Object.keys(FILES).forEach(function (k) {
      var im = new Image();
      im.onload = im.onerror = function () {
        if (im.naturalWidth) ART[k] = im;
        if (!--left) { ready = true; waiting.splice(0).forEach(function (f) { f(); }); }
      };
      im.src = "art/" + FILES[k] + ".webp?v=1";
    });
  }
  function whenReady(f) { if (ready) f(); else waiting.push(f); }

  function css(look) {
    return look.colour ? look.colour.map(function (c) { return c[0] + "(" + c[1] + ")"; }).join(" ") : "none";
  }

  // One 3 by 4 table for the whole chain. These are the published formulas behind the CSS filters.
  function matrix(steps) {
    var m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    steps.forEach(function (st) {
      var v = st[1], n, k = 1 - v;
      if (st[0] === "brightness") n = [v, 0, 0, 0, 0, v, 0, 0, 0, 0, v, 0];
      else if (st[0] === "contrast") { var o = 127.5 * (1 - v); n = [v, 0, 0, o, 0, v, 0, o, 0, 0, v, o]; }
      else if (st[0] === "saturate") n = [
        0.213 + 0.787 * v, 0.715 - 0.715 * v, 0.072 - 0.072 * v, 0,
        0.213 - 0.213 * v, 0.715 + 0.285 * v, 0.072 - 0.072 * v, 0,
        0.213 - 0.213 * v, 0.715 - 0.715 * v, 0.072 + 0.928 * v, 0];
      else n = [ // sepia
        0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0,
        0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0,
        0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k, 0];
      var r = [];
      for (var i = 0; i < 3; i++) for (var j = 0; j < 4; j++)
        r.push(n[i * 4] * m[j] + n[i * 4 + 1] * m[4 + j] + n[i * 4 + 2] * m[8 + j] + (j === 3 ? n[i * 4 + 3] : 0));
      m = r;
    });
    return m;
  }

  function colour(ctx, w, h, look) {
    if (!look.colour) return;
    var m = matrix(look.colour), strip = 256;
    for (var y = 0; y < h; y += strip) {           // in strips, to go easy on older phones
      var hh = Math.min(strip, h - y), img = ctx.getImageData(0, y, w, hh), d = img.data;
      for (var i = 0, n = d.length; i < n; i += 4) {
        var r = d[i], g = d[i + 1], b = d[i + 2];
        d[i]     = m[0] * r + m[1] * g + m[2] * b + m[3];
        d[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7];
        d[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11];
      }
      ctx.putImageData(img, 0, y);
    }
  }

  // Everything drawn on top of the picture. Used for the live view and for the saved photo.
  // lift: on the live view only, how much of the bottom the buttons cover, so the names stand above them.
  function dress(ctx, w, h, look, event, lift) {
    if (look.light) {
      var g = ctx.createRadialGradient(w * 0.85, h * 0.08, 0, w * 0.85, h * 0.08, Math.max(w, h) * 0.85);
      g.addColorStop(0, "rgba(" + look.light + ",.30)");
      g.addColorStop(0.55, "rgba(" + look.light + ",.08)");
      g.addColorStop(1, "rgba(" + look.light + ",0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    if (look.frame) look.frame(ctx, w, h, event, lift || 0);
  }

  function metal(ctx, x0, y0, x1, y1) {
    var g = ctx.createLinearGradient(x0, y0, x1, y1);
    [[0, "#9C742A"], [0.18, "#F7E2A6"], [0.36, "#C9973F"], [0.52, "#FFF1C4"], [0.7, "#B88A36"], [0.86, "#F3D78F"], [1, "#9C742A"]]
      .forEach(function (s) { g.addColorStop(s[0], s[1]); });
    return g;
  }

  // The unit everything scales by, so the frame keeps its look on tall, square and wide pictures.
  function unit(w, h) { return Math.min(w, h * 0.78) / 100; }

  function words(ctx, w, h, event, u, bottom) {
    var n = ART.names, d = ART[event] || ART.shadi;
    if (!n || !d) return;
    var nw = 62 * u, nh = nw * n.naturalHeight / n.naturalWidth, dw = 29 * u, dh = dw * d.naturalHeight / d.naturalWidth;
    var y = h - bottom - dh - nh - 0.5 * u;
    ctx.drawImage(n, (w - nw) / 2, y, nw, nh);
    ctx.drawImage(d, (w - dw) / 2, y + nh + 0.5 * u, dw, dh);
    return y;
  }
  function shade(ctx, w, h, size, strength) { // lighter on the live view, so faces are as easy to see as in the photo
    var g = ctx.createLinearGradient(0, h - size, 0, h);
    g.addColorStop(0, "rgba(46,9,16,0)"); g.addColorStop(0.3, "rgba(46,9,16,.5)"); g.addColorStop(0.55, "rgba(46,9,16,.8)"); g.addColorStop(1, "rgba(46,9,16,.92)");
    ctx.save(); ctx.globalAlpha = strength; ctx.fillStyle = g; ctx.fillRect(0, h - size, w, size); ctx.restore();
  }

  // The scalloped arch from the invitation: small curves stepping up to a point in the middle.
  function archPath(ctx, w, m, drop, peak) {
    var n = 5, half = w / 2, pts = [], i;
    for (i = 0; i <= n; i++) {
      var t = i / n, a = t * Math.PI / 2;
      pts.push([m + (half - m) * (0.35 * (1 - Math.cos(a)) + 0.65 * t), m + peak + (drop - peak) * (1 - 0.8 * Math.sin(a) - 0.2 * t)]);
    }
    function scallop(l) {
      for (var i = 1; i < l.length; i++) {
        var p = l[i - 1], q = l[i], dx = q[0] - p[0], dy = q[1] - p[1], nx = dy, ny = -dx;   // bulge towards the corner
        if (ny > 0) { nx = -nx; ny = -ny; }
        ctx.bezierCurveTo(p[0] + nx * 0.46 + dx * 0.04, p[1] + ny * 0.46 + dy * 0.04, q[0] + nx * 0.46 - dx * 0.04, q[1] + ny * 0.46 - dy * 0.04, q[0], q[1]);
      }
    }
    ctx.moveTo(pts[0][0], pts[0][1]);
    scallop(pts);
    scallop(pts.slice().reverse().map(function (p) { return [w - p[0], p[1]]; }));
  }

  function gold(ctx, w, h, event, lift) {
    var u = unit(w, h), m = 2.6 * u, drop = 27 * u, peak = 5.5 * u, line = metal(ctx, 0, 0, w, h);
    shade(ctx, w, h, (lift ? 24 : 36) * u + lift, lift ? 0.55 : 1);
    ctx.save();
    ctx.beginPath(); ctx.rect(m, m, w - 2 * m, h - 2 * m); ctx.clip();
    // deep red corners above the arch
    ctx.beginPath(); archPath(ctx, w, m, drop, peak);
    ctx.lineTo(w - m, m); ctx.lineTo(m, m); ctx.closePath();
    ctx.fillStyle = "rgba(94,16,32,.92)"; ctx.fill();
    // the arch itself, a strong line and a fine one
    ctx.lineJoin = "round"; ctx.strokeStyle = line;
    ctx.beginPath(); archPath(ctx, w, m, drop, peak); ctx.lineWidth = 0.95 * u; ctx.stroke();
    ctx.translate(0, 1.9 * u); ctx.beginPath(); archPath(ctx, w, m, drop, peak); ctx.lineWidth = 0.28 * u; ctx.stroke();
    ctx.restore();
    // a small flower in each corner
    [[m + 7.5 * u, m + 7.5 * u], [w - m - 7.5 * u, m + 7.5 * u]].forEach(function (c) {
      ctx.fillStyle = line;
      for (var i = 0; i < 8; i++) {
        ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(i * Math.PI / 4);
        ctx.beginPath(); ctx.moveTo(0, -1 * u); ctx.quadraticCurveTo(1.35 * u, -2.7 * u, 0, -4.5 * u); ctx.quadraticCurveTo(-1.35 * u, -2.7 * u, 0, -1 * u); ctx.fill();
        ctx.restore();
      }
      ctx.beginPath(); ctx.arc(c[0], c[1], 0.7 * u, 0, 7); ctx.fill();
    });
    // the border
    ctx.strokeStyle = line; ctx.lineJoin = "miter";
    ctx.lineWidth = 1.1 * u; ctx.strokeRect(m, m, w - 2 * m, h - 2 * m);
    ctx.lineWidth = 0.28 * u; ctx.strokeRect(m - 1.35 * u, m - 1.35 * u, w - 2 * m + 2.7 * u, h - 2 * m + 2.7 * u);
    words(ctx, w, h, event, u, lift ? lift + u : 6.2 * u);
  }

  function roses(ctx, w, h, event, lift) {
    var u = unit(w, h), a = ART.garland, b = ART.bush;
    shade(ctx, w, h, (lift ? 24 : 36) * u + lift, lift ? 0.55 : 1);
    var line = metal(ctx, 0, 0, w, h), m = 2.2 * u;
    ctx.strokeStyle = line; ctx.lineWidth = 0.6 * u; ctx.strokeRect(m, m, w - 2 * m, h - 2 * m);
    function both(im, iw, y) {
      if (!im) return;
      var ih = iw * im.naturalHeight / im.naturalWidth;
      ctx.drawImage(im, 0, y, iw, ih);
      ctx.save(); ctx.translate(w, 0); ctx.scale(-1, 1); ctx.drawImage(im, 0, y, iw, ih); ctx.restore();
    }
    both(a, 15.5 * u, -2 * u);
    if (b) { var bw = 31 * u, bh = bw * b.naturalHeight / b.naturalWidth; both(b, bw, h - bh); }
    words(ctx, w, h, event, u * 0.8, lift ? lift + u : 4.6 * u);
  }

  window.LOOKS = { list: LOOKS, load: load, whenReady: whenReady, css: css, colour: colour, dress: dress, matrix: matrix };
})();
