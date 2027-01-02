// The guest camera: screens, live picture, taking, choosing and sending.
(function () {
  "use strict";
  var C = window.CAMERA, S = window.STORE, L = window.LOOKS;
  var $ = function (id) { return document.getElementById(id); };
  var live = $("live"), clipView = $("clip"), over = $("over"), stage = $("stage"), final = $("final");
  var ua = navigator.userAgent || "";
  var iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var android = /Android/.test(ua);
  var inApp = /Instagram|FBAN|FBAV|FB_IAB|WhatsApp|Snapchat|Line\/|TikTok|musical_ly|; wv\)/i.test(ua) || (iOS && !/Safari\//.test(ua));
  var query = new URLSearchParams(location.search);
  var practice = C.practice === "always" || (C.practice === true && query.has("practice"));

  // ---------- which event ----------
  function eventNow() {
    var e = query.get("e");
    return C.events[e] ? e : (Date.now() >= Date.parse(C.walimaFrom) ? "walima" : "shadi");
  }
  function folder() { return practice ? "practice" : eventNow(); }

  // ---------- moving between screens ----------
  // The camera is the bottom screen and is only ever covered, never hidden, so its picture keeps running underneath.
  var screens = ["steps", "preview", "many", "list", "one", "help", "hold"], now = "camera", visit = 0;
  function show(id) {
    if (now === "camera" && id !== "camera") leaveCamera();
    screens.forEach(function (s) { $(s).hidden = s !== id; });
    now = id; settle();
    if (id !== "camera" && id !== "help" && !(history.state && history.state.cam)) try { history.pushState({ cam: 1 }, ""); } catch (e) {}
    if (id !== "preview") clipView.pause();
    window.scrollTo(0, 0);
  }
  function settle() { $("camera").inert = now !== "camera" || !$("cover").hidden; $("cover").inert = now !== "camera"; }   // what is covered cannot be reached by a keyboard or a screen reader
  window.addEventListener("popstate", function () { // the phone's Back button goes back one screen, not out of the page
    if (now === "one") show("list");
    else if (now === "hold") { show("preview"); sizeFinal(); }
    else if (now === "list" || now === "preview" || now === "steps" || now === "many") { if (now === "many") dropBatch(); toCamera(); }
  });
  function toast(t, ms) { var e = $("toast"); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { e.hidden = true; }, ms || 3200); }

  // ---------- the live camera ----------
  // One stream is opened and kept through the preview, My photos and back, because every new one may bring the phone's question up again.
  // turn = which stream this is. visit = which stay on the camera screen this is. Anything slow checks both before it goes on.
  var ALLOW = "Tap Allow to take pictures for Aafia & Irfan", OPENING = "Opening the camera", OPEN = "Open camera", GO = "Tap to continue";
  var stream = null, turn = 0, pending = false, ready = false, checking = 0, begun = false, useLive = true;
  var awayFrom = 0, away = 0, touched = Date.now(), restarted = 0;
  var facing = S.recall("facing") === "user" ? "user" : "environment", flash = false, torch = false;

  function permission() { try { return navigator.permissions.query({ name: "camera" }).then(function (p) { return p.state; }, function () { return ""; }); } catch (e) { return Promise.resolve(""); } }
  function veil(say, go) { // our arch over the camera, with a line of words, a button, or neither (nothing over it)
    $("cover").hidden = !say && !go;
    $("cover-say").hidden = !say; $("cover-say").textContent = say || "";
    $("cover-go").hidden = !go; $("cover-go").textContent = go || ""; $("cover-pick").hidden = go !== OPEN;
    settle();
  }
  function leaveCamera() {
    visit++; $("white").hidden = true;
    if (press) { clearTimeout(press.t); press = null; }
    if (rec) dropRec();
    if (torchOn) setTorch(false);
  }
  function endStream() {
    turn++; pending = ready = false; $("shutter").disabled = true;
    if (rec) dropRec();
    if (stream) stream.getTracks().forEach(function (t) { t.onended = t.onmute = t.onunmute = null; t.stop(); });
    stream = null; live.srcObject = null;
  }
  function begin() { if (begun || document.hidden) return; begun = true; startCamera("first"); }
  function toCamera(tapped) {
    clearShot();
    if (!useLive) { help("phone"); return; }
    show("camera"); layout(); wake(false, tapped === true);
  }
  // Coming back to the camera screen: carry on with the same stream if it is alive.
  function wake(careful, tapped) {
    if (pending || document.hidden || !begun) return;
    backAgain();
    if (!stream) {
      if (tapped) startCamera("tap");
      else if ($("cover-go").hidden) { if (iOS && away >= C.awaySeconds * 1000) rest(); else startCamera(); }
      return;
    }
    if (!ready) return;   // still opening
    var t = stream.getVideoTracks()[0];
    if (t.readyState === "ended") { if (tapped) startCamera("tap"); else lost(); return; }
    $("shutter").disabled = careful || t.muted || live.paused;
    check(careful);
  }
  function check(quickly) { // is the picture really moving? After another app: 1.5 seconds. After our own screens, more patient: an older phone may just be busy.
    var mine = turn, me = ++checking, go = live.play();
    if (go && go.catch) go.catch(function (e) { if (mine === turn && e && e.name === "NotAllowedError") veil("", GO); });
    moving(quickly ? 15 : 50).then(function (ok) {
      if (mine !== turn || me !== checking || now !== "camera" || document.hidden || awayFrom || rec || asking) return;
      if (ok) { away = 0; $("shutter").disabled = false; if (!$("cover").hidden) veil(); } else lost();
    });
  }
  function moving(tries) { // counted in tenths of a second, so a phone too busy to answer does not look like a dead camera
    return new Promise(function (ok) {
      var n = 0, from = live.currentTime, poll = setInterval(function () {
        if (!live.requestVideoFrameCallback && live.currentTime > from + 0.05) done(true); else if (--tries <= 0) done(false);
      }, 100);
      function done(v) { clearInterval(poll); ok(v); }
      if (live.requestVideoFrameCallback) (function next() { live.requestVideoFrameCallback(function () { if (++n > 2) done(true); else if (tries > 0) next(); }); })();
    });
  }
  function lost() { // restart by itself after a short time away; after a long one, or when that did not help, from a tap
    var long = iOS && away >= C.awaySeconds * 1000, again = Date.now() - restarted < 10000;
    away = 0;
    if (long || again) { rest(); return; }
    restarted = Date.now(); startCamera();
  }
  function rest() { endStream(); veil("", GO); }

  // how: "first" when the page opens, "tap" straight from a touch, nothing for a quiet restart
  function startCamera(how) {
    endStream(); away = 0;
    var mine = turn, t0 = Date.now(), quick = function () { return Date.now() - t0 < 400; };   // nobody answers a question that fast
    pending = true; $("opening").hidden = false;
    if (how) veil(OPENING); else veil();
    layout();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { trouble("blocked"); return; }
    var want = { audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } } };
    if (canZoom && android && !noZoomAsk) want.video.zoom = true;   // Chrome on Android only lets a page zoom if it asks here; no extra question comes up
    var asking1 = navigator.mediaDevices.getUserMedia(want);
    var sayAllow = function () { if (mine === turn && pending && $("cover-go").hidden) veil(ALLOW); };
    var slow = [setTimeout(function () { permission().then(function (p) { if (p !== "granted") sayAllow(); }); }, how ? 900 : 1500),
      setTimeout(function () { if (mine !== turn || !pending) return; if (inApp) trouble("blocked"); else veil(ALLOW, OPEN); }, 15000)];
    if (how) permission().then(function (p) { if (p === "prompt") sayAllow(); });
    asking1.catch(function (e) {
      if (!want.video.zoom || (isNo(e) && !quick())) throw e;
      noZoomAsk = true; delete want.video.zoom;   // never lose the camera over the zoom
      return navigator.mediaDevices.getUserMedia(want);
    }).catch(function (e) {
      if (e && (e.name === "OverconstrainedError" || e.name === "TypeError")) return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      throw e;
    }).then(function (s) {
      slow.forEach(clearTimeout);
      if (mine !== turn || (document.hidden && !iOS)) { s.getTracks().forEach(function (t) { t.stop(); }); if (mine === turn) pending = false; return; }
      pending = false; stream = s;
      var track = s.getVideoTracks()[0], set = track.getSettings ? track.getSettings() : {}, caps = {};
      try { caps = track.getCapabilities ? track.getCapabilities() : {}; } catch (e) {}
      torch = !!caps.torch;
      $("camera").classList.toggle("can-hold", canVideo());
      live.classList.toggle("mirror", (set.facingMode || facing) === "user");
      $("flash").style.visibility = facing === "user" || torch ? "" : "hidden";
      if (!$("cover").hidden) veil(OPENING);
      live.srcObject = s;
      var here = function () { return mine === turn && ready && now === "camera" && !document.hidden && !awayFrom && !rec; };
      track.onended = function () { if (mine !== turn) return; if (rec) endRec(); else if (here()) lost(); };
      track.onmute = function () { if (here()) { $("shutter").disabled = true; check(); } };   // a phone call, or another app took the camera
      track.onunmute = function () { if (here()) check(); };
      var go = live.play(); if (go && go.catch) go.catch(function (e) { if (mine === turn && e && e.name === "NotAllowedError") veil("", GO); });
      waitForPicture(mine, 0);
    }, function (e) {
      slow.forEach(clearTimeout);
      if (mine !== turn) return;
      var fast = quick();
      permission().then(function (p) {
        if (mine !== turn) return;
        pending = false;
        if (inApp) trouble("blocked");
        else if (isNo(e) && fast && p !== "denied" && how !== "tap") veil("", how ? OPEN : GO);   // this browser wants a touch first
        else trouble(isNo(e) ? "denied" : e && e.name === "NotFoundError" ? "none" : "busy");
      });
    });
  }
  function isNo(e) { return !!e && (e.name === "NotAllowedError" || e.name === "SecurityError" || e.name === "PermissionDeniedError"); }
  function trouble(kind) { endStream(); veil(); if (now === "camera") help(kind); }   // from another screen, going back to the camera tries again
  function waitForPicture(mine, n) {
    if (mine !== turn) return;
    if (live.videoWidth > 0 && live.readyState >= 2) { ready = true; veil(); $("opening").hidden = true; $("shutter").disabled = false; setUpZoom(); layout(); tip(); return; }
    if (n > 120) { trouble("busy"); return; }
    setTimeout(function () { waitForPicture(mine, document.hidden || !$("cover-go").hidden ? n : n + 1); }, 100);
  }

  // Leaving the page and coming back. An iPhone asks its question again for a new stream, so there the old one is left alone.
  function backAgain() { if (awayFrom) { away = Math.max(away, Date.now() - awayFrom); awayFrom = 0; } }
  function returned() {
    if (document.hidden) return;
    touched = Date.now(); backAgain();
    if (!begun) { begin(); return; }
    if (now === "camera") wake(true);
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) { returned(); return; }
    awayFrom = awayFrom || Date.now();
    if (rec) endRec();   // what was recorded so far is kept, and shown
    else if (!iOS && !pending) { endStream(); resetZoom(); }
  });
  window.addEventListener("pageshow", function (e) { if (e.persisted) returned(); });
  ["pointerdown", "keydown"].forEach(function (n) {
    document.addEventListener(n, function () { touched = Date.now(); if (awayFrom) returned(); }, true);   // a touch here means the phone's picture chooser has closed
  });
  setInterval(function () { if (stream && ready && !document.hidden && !rec && !awayFrom && Date.now() - touched > C.idleMinutes * 60000) rest(); }, 5000);

  function flip() {
    if (rec || pending || !stream) return;
    facing = facing === "user" ? "environment" : "user"; S.remember("facing", facing);
    resetZoom();
    setFlash(false); startCamera();
  }
  function setFlash(on) {
    flash = on; var b = $("flash"); b.setAttribute("aria-pressed", on); b.querySelector("span").textContent = on ? "Flash on" : "Flash off";
  }

  // ---------- a tip for iPhones: Safari forgets its answer when the page closes, and only the guest can change that ----------
  var visits = 0, allowed = "", tipped = false;
  function countVisit() {
    var again = false; try { again = sessionStorage.getItem(C.keep + "again"); sessionStorage.removeItem(C.keep + "again"); } catch (e) {}
    visits = (+S.recall("visits") || 0) + (again ? 0 : 1); S.remember("visits", visits);
    permission().then(function (p) { allowed = p; });
  }
  function tip() {
    var n = +S.recall("tips") || 0;
    if (tipped || visits < 2 || n >= 2 || allowed === "granted" || !iOS || inApp || /CriOS|FxiOS|EdgiOS|OPT\/|GSA\/|DuckDuckGo/.test(ua)) return;
    tipped = true; S.remember("tips", n + 1); $("tip").hidden = false;
  }

  // ---------- zoom ----------
  // The phone's own zoom where a page may use it (iPhones since iOS 17, Chrome on Android): sharper, and videos zoom too.
  // Anywhere else the picture itself is enlarged, for photos only, because videos are recorded straight from the camera.
  var canZoom = C.zoom === true || (C.zoom === "practice" && practice), lit = false;
  $("zoom").hidden = !canZoom;
  var zoom = 1, goal = 1, zMin = 1, zMax = 3, lens = false, stops = [], ease = 45, zoomLoop = 0, zoomAt = 0, torchOn = false, tuning = null, tuneAgain = false, noZoomAsk = false;
  function setUpZoom() { // once the picture runs: some Android phones do not know their zoom before that
    tuning = null; tuneAgain = torchOn = lit = false;
    if (!canZoom) return;
    var track = stream.getVideoTracks()[0], caps = {}, set = {};
    try { caps = track.getCapabilities(); set = track.getSettings(); } catch (e) {}
    var z = caps.zoom;
    lens = !!z && z.min > 0 && z.min <= 1 && z.max >= 1.5;   // some webcams count from 100: not this kind of zoom
    zMin = lens ? z.min : 1; zMax = lens ? Math.min(z.max, 8) : 3;
    stops = (zMin < 0.9 ? [zMin, 1, 2] : [1, 2, 3]).filter(function (s) { return s <= zMax; });
    zoom = goal = Math.min(zMax, Math.max(zMin, goal));
    $("zoom").innerHTML = "";
    stops.forEach(function (s) {
      var b = document.createElement("button"); b.type = "button"; b.dataset.z = s;
      b.setAttribute("aria-label", "Zoom " + zoomName(s) + " times"); $("zoom").appendChild(b);
    });
    $("camera").classList.toggle("lens", lens);
    if (lens && Math.abs((set.zoom || 1) - zoom) > 0.01) tune();
    paintZoom();
  }
  function zoomName(z) { return String(Math.round(z * 10) / 10).replace(/^0/, ""); }
  function tune() { // zoom and light go together, because each request replaces the last. One at a time, always the newest.
    if (!stream) return Promise.resolve();
    if (tuning) { tuneAgain = true; return tuning; }
    var mine = turn, set = {}, asked;
    if (lens) set.zoom = zoom;
    if (torch && (torchOn || lit)) { set.torch = torchOn; lit = torchOn; }   // only when it changes: a phone that refuses one part skips the lot
    try { asked = stream.getVideoTracks()[0].applyConstraints({ advanced: [set] }); } catch (e) { asked = Promise.resolve(); }
    return tuning = asked.catch(function () {}).then(function () {
      if (mine !== turn) return;
      tuning = null;
      if (tuneAgain) { tuneAgain = false; return tune(); }
    });
  }
  function zoomTo(z, ms) { // glides there; the same glide smooths out a shaky finger
    if (!canZoom) return;
    if (rec && !lens) z = 1;   // the video would not have it
    goal = Math.min(zMax, Math.max(zMin, z)); ease = ms;
    if (!zoomLoop) { zoomAt = performance.now(); zoomLoop = requestAnimationFrame(glide); }
  }
  function glide(t) {
    var gone = Math.min(50, Math.max(0, t - zoomAt)), left = Math.log(goal / zoom); zoomAt = t; zoomLoop = 0;
    zoom = Math.abs(left) < 0.003 ? goal : zoom * Math.exp(left * (1 - Math.exp(-gone / ease)));
    if (lens) tune();
    paintZoom();
    if (zoom !== goal) zoomLoop = requestAnimationFrame(glide);
  }
  function paintZoom() {
    live.style.setProperty("--z", lens ? 1 : zoom);
    var on = 0; stops.forEach(function (s, i) { if (zoom >= s - 0.02) on = i; });
    Array.prototype.forEach.call($("zoom").children, function (b, i) {
      var t = i === on ? zoomName(zoom) + "×" : zoomName(stops[i]);
      if (b.textContent !== t) b.textContent = t;
      b.setAttribute("aria-pressed", i === on);
    });
  }
  function resetZoom() { cancelAnimationFrame(zoomLoop); zoomLoop = 0; zoom = goal = 1; }
  (function () {
    var box = $("zoom"), at = {}, pinch = null, drag = null, slid = 0;
    function gap() { var k = Object.keys(at); return k.length === 2 ? Math.max(20, Math.hypot(at[k[0]].x - at[k[1]].x, at[k[0]].y - at[k[1]].y)) : 0; }
    function lift(e) { delete at[e.pointerId]; pinch = null; }
    // two fingers on the picture
    stage.addEventListener("pointerdown", function (e) { if (e.isPrimary) at = {}; at[e.pointerId] = { x: e.clientX, y: e.clientY }; pinch = gap() ? { d: gap(), z: zoom } : null; });
    stage.addEventListener("pointermove", function (e) {
      if (!at[e.pointerId]) return;
      at[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (pinch && !$("shutter").disabled) zoomTo(pinch.z * gap() / pinch.d, 45);
    });
    stage.addEventListener("pointerup", lift); stage.addEventListener("pointercancel", lift);
    // a thumb on the numbers: tap one, or slide along them
    box.addEventListener("pointerdown", function (e) { e.stopPropagation(); if (e.isPrimary) drag = { id: e.pointerId, x: e.clientX, z: zoom, moved: false }; });
    box.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 8) return;
      if (!drag.moved) { drag.moved = true; drag.x = e.clientX; dx = 0; try { box.setPointerCapture(e.pointerId); } catch (x) {} }
      zoomTo(drag.z * Math.pow(2, dx / 70), 45);
    });
    ["pointerup", "pointercancel"].forEach(function (n) { box.addEventListener(n, function () { if (drag && drag.moved) slid = Date.now(); drag = null; }); });
    box.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b && Date.now() - slid > 400) zoomTo(+b.dataset.z, 90); });
    // Safari's own pinch would enlarge the whole page
    document.addEventListener("gesturestart", function (e) { if (now === "camera") e.preventDefault(); });
  })();

  // ---------- looks ----------
  var look = 0;
  function layout() {
    if (now === "camera") {
      var w = stage.clientWidth, h = stage.clientHeight, k = Math.min(window.devicePixelRatio || 1, 2);
      if (!w || !h) return;
      over.width = Math.round(w * k); over.height = Math.round(h * k);
      L.dress(over.getContext("2d"), over.width, over.height, L.list[rec ? 0 : look], eventNow(), lift() * k);
      live.style.filter = live.style.webkitFilter = L.css(L.list[rec ? 0 : look]);   // videos are plain, so show them plain
    }
    each(".rounds button", function (b) { b.setAttribute("aria-pressed", +b.dataset.look === look); });
  }
  function each(q, f) { Array.prototype.forEach.call(document.querySelectorAll(q), f); }
  function lift() { var d = document.querySelector(".deck"); return d.offsetWidth < stage.clientWidth ? 0 : d.offsetHeight; }   // held sideways, the buttons are at the side
  function rounds(n) { // a small round picture of each look, made from our own drawing
    var arch = $("arch"), side = 132, art = newCanvas(arch.naturalWidth, arch.naturalHeight), a = art.width && art.getContext("2d");
    if (a) {
      a.drawImage(arch, 0, 0);
      if (!a.getImageData(450, 1000, 1, 1).data[3] && !(n > 50)) { free(art); setTimeout(function () { rounds((n || 0) + 1); }, 100); return; }   // Safari can draw nothing from a picture it is still opening: try again
    }
    each(".rounds", function (box) {
      L.list.forEach(function (k, i) {
        var b = document.createElement("button"), c = newCanvas(side, side), x = c.getContext("2d"), t = document.createElement("span");
        b.type = "button"; b.dataset.look = i; b.setAttribute("aria-label", k.name); t.textContent = k.short;
        b.appendChild(c); b.appendChild(t); box.appendChild(b);
        x.fillStyle = "#E9D3B0"; x.fillRect(0, 0, side, side);
        if (k.frame) { // the whole frame, small, on our red
          var w = 74, h = 100, s = newCanvas(w * 3, h * 3), y = s.getContext("2d");
          if (art.width) y.drawImage(art, 238, 700, 480, 649, 0, 0, s.width, s.height);
          L.dress(y, s.width, s.height, k, eventNow());
          x.fillStyle = "#6A1728"; x.fillRect(0, 0, side, side); x.imageSmoothingQuality = "high"; x.drawImage(s, (side - w) / 2, (side - h) / 2, w, h); free(s);
        } else {
          if (art.width) x.drawImage(art, 278, 846, 400, 400, 0, 0, side, side);
          L.colour(x, side, side, k); L.dress(x, side, side, k);
        }
        b.addEventListener("click", function () { turnLook(i - look); });
      });
    });
    free(art); layout();
  }
  function turnLook(d) {
    if (rec || clip || $("send").disabled) return;
    look = (look + d + L.list.length) % L.list.length;
    layout();
    each('.rounds [data-look="' + look + '"]', function (b) { var x = b.parentNode; x.scrollLeft = b.offsetLeft - (x.clientWidth - b.offsetWidth) / 2; });
    if (now === "preview") compose();
    var e = $("look-now"); e.textContent = L.list[look].name; e.classList.remove("on"); void e.offsetWidth; e.classList.add("on");
  }
  window.addEventListener("resize", layout);

  function swipes(el, tap2) {
    var x = 0, y = 0, t = 0, id = null, last = 0;
    el.addEventListener("pointerdown", function (e) { if (!e.isPrimary) { id = null; return; } id = e.pointerId; x = e.clientX; y = e.clientY; t = Date.now(); });
    el.addEventListener("pointercancel", function () { id = null; });
    el.addEventListener("pointerup", function (e) {
      if (id !== e.pointerId) return; id = null;
      var dx = e.clientX - x, dy = e.clientY - y, fast = Date.now() - t < 900;
      if (x > 18 && x < window.innerWidth - 18 && fast && Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.3) { turnLook(dx < 0 ? 1 : -1); last = 0; }
      else if (tap2 && Math.abs(dx) < 14 && Math.abs(dy) < 14) { if (Date.now() - last < 340) { last = 0; tap2(); } else last = Date.now(); }
    });
  }

  // ---------- taking the picture ----------
  // raw = the plain picture, already small enough to send. final = the same with its look on, which is what goes.
  var raw = null, shot = null, making = 0;
  function newCanvas(w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
  function free(c) { if (c) c.width = c.height = 0; }   // gives the memory back at once on iPhones
  function clearShot() {
    making++; free(raw); raw = null; shot = null;
    if (clip) { clipView.pause(); clipView.removeAttribute("src"); clipView.load(); URL.revokeObjectURL(clip.url); clip = null; }
  }
  function fit(w, h) { var k = Math.min(1, C.longSide / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; }

  function grab() { // exactly the part of the camera picture that is on the screen
    var vw = live.videoWidth, vh = live.videoHeight, sw = stage.clientWidth, sh = stage.clientHeight;
    var k = Math.max(sw / vw, sh / vh), cw = sw / k, ch = sh / k, s = fit(cw, ch), z = lens ? 1 : zoom, c = newCanvas(s[0], s[1]), x = c.getContext("2d");
    if (live.classList.contains("mirror")) { x.translate(s[0], 0); x.scale(-1, 1); }
    x.imageSmoothingQuality = "high";
    x.drawImage(live, (vw - cw / z) / 2, (vh - ch / z) / 2, cw / z, ch / z, 0, 0, s[0], s[1]);
    return c;
  }
  var still0 = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  function move(el, steps, ms) { if (still0.matches || !el.animate) return null; return el.animate(steps, { duration: ms, easing: "ease-out" }); }
  function buzz() { if (android && navigator.vibrate) navigator.vibrate(12); }
  function blink() { buzz(); move($("blink"), [{ opacity: 0.85 }, { opacity: 0 }], 160); }
  function hintDone() { S.remember("took", "1"); $("hint").hidden = true; }   // the hint has done its job after the first one
  function later(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function setTorch(on) { torchOn = on; return tune(); }
  function take() {
    if (!stream || !live.videoWidth || $("shutter").disabled) return;
    $("shutter").disabled = true;
    var mine = turn, stay = visit, selfie = live.classList.contains("mirror"), before = Promise.resolve();
    if (flash && selfie) { $("white").hidden = false; before = later(650); }
    else if (flash && torch) before = setTorch(true).then(function () { return later(700); });
    before.then(function () {
      if (mine !== turn || stay !== visit) { $("white").hidden = true; return; }
      var c = null;
      blink();
      try { c = grab(); } catch (e) {}
      $("white").hidden = true;
      if (flash && torch && !selfie) setTorch(false);
      if (!c) { $("shutter").disabled = false; toast("That did not work. Please try again."); return; }
      useRaw(c);
    });
  }

  // ---------- short videos: hold the round button, let go and it keeps filming, touch it again to stop ----------
  // Recorded straight from the camera, with no frame or colour: recording a drawn picture is not dependable on iPhones.
  var rec = null, clip = null, press = null, skipClick = 0, mic = null, asking = false, cannot = false, kind0, badKinds = {};
  function videoType() { // the kind that plays on the most phones, first
    if (kind0 !== undefined) return kind0;
    kind0 = null;
    if (window.MediaRecorder && MediaRecorder.isTypeSupported) ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", iOS ? "video/mp4" : "", "video/mp4;codecs=avc1.42E01E,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].some(function (t) { if (t && !badKinds[t] && MediaRecorder.isTypeSupported(t)) { kind0 = t; return true; } });
    return kind0;
  }
  function canVideo() { return !cannot && (C.video === true || (C.video === "practice" && practice)) && !!videoType(); }
  function microphone() { // asked for only when the first video is made; without it the video simply has no sound
    if (mic === "no") return Promise.resolve(null);
    asking = true;
    return navigator.mediaDevices.getUserMedia({ audio: true, video: false }).then(function (s) { asking = false; mic = "yes"; return s.getAudioTracks()[0]; }, function () { asking = false; mic = "no"; return null; });
  }
  function holding() {
    var p = press, mine = turn, stay = visit, first = mic === null, t0 = Date.now();
    if (!p || asking || !stream) return;
    p.held = true;
    var say = first ? setTimeout(function () { toast("Tap Allow for sound, then hold again", 30000); }, 250) : 0;
    microphone().then(function (a) {
      clearTimeout(say);
      var question = first && Date.now() - t0 > 600, here = mine === turn && stay === visit && now === "camera" && !document.hidden;
      if (question) $("toast").hidden = true;
      if (here && !question) { startRec(a); return; }
      if (a) a.stop();
      if (question && press === p) press = null;   // the finger may have been lifted behind the phone's question
      if (here && first) toast(a ? "Ready. Hold again for a video." : "Videos will have no sound. Hold again for a video.", 5000);
      if (here) check();   // the question can stop the picture for a moment
    });
  }
  function startRec(audio) {
    var me = { parts: [], size: 0, audio: audio, t0: Date.now() }, tracks = [stream.getVideoTracks()[0]], type = videoType();
    if (audio) tracks.push(audio);
    try {
      me.poster = poster();
      me.r = new MediaRecorder(new MediaStream(tracks), { mimeType: type, videoBitsPerSecond: 3000000, audioBitsPerSecond: 96000 });
      me.r.ondataavailable = function (e) { if (e.data && e.data.size) { me.parts.push(e.data); me.size += e.data.size; if (me.size > C.videoMB * 1048576) endRec(); } };
      me.r.onstop = function () { doneRec(me); };
      me.r.onerror = function () { if (me.parts.length || me.ending) endRec(); else nextKind(me, type); };
      me.r.start(1000);   // in one second pieces: in one piece, newer iPhones freeze the picture part way
    } catch (e) { if (audio) audio.stop(); cannot = true; $("camera").classList.remove("can-hold"); toast("This phone cannot record videos here. Tap for a photo.", 4500); return; }
    rec = me;
    if (!lens) zoomTo(1, 90);   // show what is really being recorded
    if (press) press.z = zoom;
    $("slide").textContent = press ? "You can let go. Touch again to stop." : "Touch again to stop";
    shutter.setAttribute("aria-label", "Stop the video");
    if (flash && torch && !live.classList.contains("mirror")) { me.torch = true; setTorch(true); }
    $("camera").classList.add("recording");
    layout(); tick();
    me.clock = setInterval(tick, 200);
  }
  function nextKind(me, type) { // some phones say they can make a kind of video and then cannot: try the next kind
    if (rec !== me) return;
    var a = me.audio; me.audio = null; badKinds[type] = true; kind0 = undefined;
    dropRec(); startRec(a);   // with no kinds left, startRec says so and photos carry on
  }
  function tick() {
    var s = (Date.now() - rec.t0) / 1000;
    $("rec").textContent = (rec.audio ? "Recording " : "Recording, no sound ") + Math.min(C.videoSeconds, Math.floor(s)) + " of " + C.videoSeconds + " s";
    $("shutter").style.setProperty("--done", Math.min(1, s / C.videoSeconds));
    if (s >= C.videoSeconds) endRec();
  }
  function endRec() {
    var me = rec; if (!me || me.ending) return;
    me.ending = true; clearInterval(me.clock);
    try { me.r.stop(); } catch (e) {}
    me.late = setTimeout(function () { doneRec(me); }, 3000);   // in case the phone never says it has finished
  }
  function tidyRec(me) {
    clearInterval(me.clock); clearTimeout(me.late);
    if (me.audio) me.audio.stop();
    if (me.torch && stream) setTorch(false);
    rec = null; $("camera").classList.remove("recording"); shutter.setAttribute("aria-label", "Take the picture"); layout();
  }
  function dropRec() { var me = rec; if (!me) return; me.r.ondataavailable = me.r.onstop = me.r.onerror = null; try { me.r.stop(); } catch (e) {} tidyRec(me); }
  function doneRec(me) {
    if (rec !== me) return;
    tidyRec(me);
    if (document.hidden && !iOS) { endStream(); resetZoom(); }
    var k = /mp4/.test(me.r.mimeType || videoType()) ? "mp4" : "webm", blob = new Blob(me.parts, { type: "video/" + k }), mine = ++making;
    if (blob.size < 5000) { toast("That video did not work. Please try again.", 4500); if (now === "camera") wake(); return; }
    $("shutter").disabled = true;
    toJpeg(me.poster, 0.74).then(function (th) {
      free(me.poster);
      if (mine !== making || now !== "camera") return;
      useClip({ blob: blob, kind: k, th: th });
    }).catch(function () { $("shutter").disabled = false; toast("That video did not work. Please try again.", 4500); });
  }
  function poster() { // the whole camera picture, small, as it will be in the video
    var k = Math.min(1, C.thumbSide / Math.max(live.videoWidth, live.videoHeight)), c = newCanvas(Math.round(live.videoWidth * k), Math.round(live.videoHeight * k)), x = c.getContext("2d");
    x.imageSmoothingQuality = "high"; x.drawImage(live, 0, 0, c.width, c.height); return c;
  }
  function useClip(c) {
    hintDone(); clearShot(); fromPhone = false; clip = c; clip.url = URL.createObjectURL(c.blob);
    $("preview").classList.add("is-clip"); $("save").disabled = false; $("again").textContent = "Retake";
    show("preview");
    clipView.muted = false; clipView.src = clip.url;
    var go = clipView.play(); if (go && go.catch) go.catch(function () { if (!clip) return; clipView.muted = true; var g = clipView.play(); if (g && g.catch) g.catch(function () {}); });
  }
  clipView.addEventListener("loadedmetadata", function () { sizeFinal(); });

  var shutter = $("shutter");
  shutter.addEventListener("pointerdown", function (e) {
    if (!e.isPrimary || e.button || shutter.disabled) return;
    if (rec) { // the touch that stops it. A video needs about a second to be worth keeping.
      var me = rec; skipClick = Date.now();
      setTimeout(function () { if (rec === me) endRec(); }, Math.max(0, 1000 - (Date.now() - me.t0))); return;
    }
    try { shutter.setPointerCapture(e.pointerId); } catch (x) {}
    skipClick = 0;   // the click to skip belonged to the press before this one
    press = { at: Date.now(), y: e.clientY, t: canVideo() ? setTimeout(holding, mic === null ? 800 : 600) : 0 };   // a slow tap must not bring up the microphone question
  });
  shutter.addEventListener("pointermove", function (e) { // while filming, the same finger slides up to zoom in and down to zoom out
    if (!rec || !lens || !press || !press.z || !e.isPrimary) return;
    var up = press.y - e.clientY, far = Math.max(0, Math.abs(up) - 18);
    zoomTo(press.z * Math.pow(2, (up < 0 ? -far : far) / 90), 60);
  });
  function letGo(e) {
    var p = press; if (!p) return;
    press = null; clearTimeout(p.t);
    var up = e.type === "pointerup";
    if (!p.held) { if (up && Date.now() - p.at > 300) { skipClick = Date.now(); fromPhone = false; take(); } return; }   // some phones send no click after a slow press
    skipClick = Date.now();   // filming carries on by itself
    $("slide").textContent = "Touch again to stop";
  }
  ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (n) { shutter.addEventListener(n, letGo); });
  shutter.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  function useRaw(c) { if (!fromPhone) hintDone(); clearShot(); raw = c; $("preview").classList.remove("is-clip"); show("preview"); $("again").textContent = fromPhone ? "Choose again" : "Retake"; compose(); }

  function compose() {
    if (!raw) return;
    var mine = ++making, w = raw.width, h = raw.height, k = L.list[look];
    shot = null; $("save").disabled = true;
    final.width = w; final.height = h;
    sizeFinal();
    var x = final.getContext("2d");
    x.drawImage(raw, 0, 0); L.colour(x, w, h, k); L.dress(x, w, h, k, eventNow());
    layout();
    var p = Promise.all([toJpeg(final, C.quality), thumb(final)]).then(function (r) {
      if (mine !== making) return null;
      shot = { img: r[0], th: r[1] }; $("save").disabled = false; return shot;
    });
    compose.done = p;
  }
  function sizeFinal() { // show the whole picture, as large as it will go
    if (now !== "preview" || !(raw || clip)) return;
    var pic = raw || { width: clipView.videoWidth, height: clipView.videoHeight }, el = raw ? final : clipView;
    if (!pic.width) return;
    var b = $("shot"), W = b.clientWidth - 16, H = b.clientHeight - 8 - parseFloat(getComputedStyle(b).paddingTop), k = Math.min(W / pic.width, H / pic.height);
    el.style.width = Math.floor(pic.width * k) + "px"; el.style.height = Math.floor(pic.height * k) + "px";
  }
  window.addEventListener("resize", sizeFinal);
  // A picture re-drawn on a canvas carries no location, time or phone details: only the picture itself.
  function toJpeg(c, q) {
    return new Promise(function (ok, no) { c.toBlob(function (b) { b ? ok(b) : no(new Error("jpeg")); }, "image/jpeg", q); })
      .then(function (b) { return b.size > 3000000 && q > 0.5 ? toJpeg(c, q - 0.12) : b; });
  }
  function thumb(from) {
    var k = Math.min(1, C.thumbSide / Math.max(from.width, from.height)), c = newCanvas(Math.round(from.width * k) || 1, Math.round(from.height * k) || 1), x = c.getContext("2d");
    x.imageSmoothingQuality = "high"; x.drawImage(from, 0, 0, c.width, c.height);
    return toJpeg(c, 0.74).then(function (b) { free(c); return b; });
  }
  function bytes(b) {
    if (b.arrayBuffer) return b.arrayBuffer();
    return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = no; r.readAsArrayBuffer(b); });
  }

  // ---------- a picture from the phone's own photos or own camera ----------
  var fromPhone = false;
  function choose(which) { fromPhone = which; awayFrom = Date.now(); (which === "camera" ? $("file-camera") : $("file-pick")).click(); }
  function picked(e) {
    backAgain();
    var l = Array.prototype.slice.call(e.target.files || []); e.target.value = "";
    if (!l.length) return;
    if (l.length > 1) { pickedMany(l); return; }
    toast("Opening your picture", 20000);
    openPicture(l[0]).then(function (c) { $("toast").hidden = true; look = 0; useRaw(c); }, function (e) { toast(e.say || "This picture would not open. Take a screenshot of it, then choose the screenshot.", 6000); });
  }
  function openPicture(f) { // gives back a canvas, already small enough to send
    return new Promise(function (ok, no) {
      if (f.type && f.type.indexOf("image/") !== 0) { no({ say: "That is not a picture. Please choose a photo." }); return; }
      if (f.size > C.maxPickMB * 1048576) { no({ say: "That picture is too big to open. Please choose another one." }); return; }
      var url = URL.createObjectURL(f), im = new Image();
      im.onerror = function () { URL.revokeObjectURL(url); no({}); };
      im.onload = function () {
        try {
          var s = fit(im.naturalWidth, im.naturalHeight), c = newCanvas(s[0], s[1]), x = c.getContext("2d");
          x.fillStyle = "#fff"; x.fillRect(0, 0, s[0], s[1]);      // see-through pictures get a white back, not black
          x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, s[0], s[1]);
          im.onload = im.onerror = null; im.src = ""; URL.revokeObjectURL(url);
          ok(c);
        } catch (err) { no({}); }
      };
      im.src = url;
    });
  }

  // Several at once: opened one after the other, so an older phone never holds more than one big picture.
  var batch = [], round = 0, MOST = 20, manyNote = "";
  function dropBatch() { round++; batch.forEach(function (q) { URL.revokeObjectURL(q.url); }); batch = []; $("many-grid").textContent = ""; }
  function sayMany(opening) {
    var n = batch.length;
    $("many-say").textContent = opening || (n ? "Tap a picture to leave it out." : "No pictures here. Go back to the camera, then tap From my phone.") + manyNote;
    $("many-send").disabled = !!opening || !n; $("many-send").textContent = opening ? "One moment" : n ? "Send " + plural(n, "picture") : "Send";
  }
  function pickedMany(l) {
    dropBatch(); clearShot();
    var mine = round, extra = l.length > MOST, i = 0, bad = 0;
    l = l.slice(0, MOST); manyNote = ""; show("many");
    (function next() {
      if (mine !== round) return;
      if (i >= l.length) {
        manyNote = (bad ? " " + plural(bad, "picture") + " would not open." : "") + (extra ? " These are the first " + MOST + ". Send them, then choose more." : "");
        sayMany(); return;
      }
      sayMany("Opening " + (i + 1) + " of " + l.length);
      openPicture(l[i++]).then(function (c) {
        return Promise.all([toJpeg(c, C.quality), thumb(c)]).then(function (r) { free(c); return r; }, function (e) { free(c); throw e; });
      }).then(function (r) {
        if (mine !== round) return;
        var b = document.createElement("button"), q = { img: r[0], th: r[1], url: URL.createObjectURL(r[1]), box: b };
        b.type = "button"; b.setAttribute("aria-label", "Leave this picture out"); b.style.backgroundImage = "url(" + q.url + ")";
        batch.push(q); $("many-grid").appendChild(b);
      }, function () { bad++; }).then(next);
    })();
  }
  function sendMany() {
    var b = $("many-send"), l = batch.slice(), by = $("by").value.trim(), at = Date.now(), kept = true;
    if (b.disabled || !l.length) return;
    b.disabled = true; b.dataset.busy = "1"; b.textContent = "One moment"; buzz();
    storing = l.reduce(function (before, q, i) { // each one leaves the page as soon as it is stored, so a second try never stores it twice
      return before.then(function () { return Promise.all([bytes(q.img), bytes(q.th)]); })
        .then(function (r) { return S.add({ ev: folder(), side: C.side, by: by, msg: "", at: at + i, img: r[0], th: r[1] }); })
        .then(function (r) { kept = kept && r.kept; batch.splice(batch.indexOf(q), 1); q.box.remove(); URL.revokeObjectURL(q.url); });
    }, Promise.resolve()).then(function () {
      delete b.dataset.busy; dropBatch(); thank(by, l.length === 1 ? "picture is" : "pictures are", kept); if (now === "many") toCamera();
    }, function () { delete b.dataset.busy; sayMany(); toast("That did not work. Please tap Send again.", 4500); });
  }

  // ---------- sending ----------
  var storing = Promise.resolve(), leaving = false;
  function send() {
    var b = $("send"); if (b.disabled || !(raw || clip)) return;
    b.disabled = $("again").disabled = true; buzz();
    var by = $("by").value.trim(), msg = $("msg").value.trim(), film = clip, what = film ? "video" : "photo";
    storing = (film ? Promise.resolve({ img: film.blob, th: film.th }) : compose.done).then(function (s) {
      s = s || shot; if (!s) throw new Error("not ready");
      return Promise.all([bytes(s.img), bytes(s.th)]);
    }).then(function (r) {
      S.remember("by", by);
      var p = { ev: folder(), side: C.side, by: by, msg: msg, at: Date.now(), img: film ? null : r[0], th: r[1] };
      if (film) p.vid = film.kind;
      return S.add(p, film ? r[0] : null);
    }).then(function (r) {
      b.disabled = false; $("msg").value = ""; $("fields").hidden = true; $("add-words").setAttribute("aria-expanded", "false");
      var from = (film ? clipView : final).getBoundingClientRect(), small = film ? film.th : shot && shot.th;
      thank(by, what + " is", r.kept); toCamera();
      if (now === "camera" && small) fly(small, from);
    }).catch(function () { b.disabled = false; toast("That did not work. Please tap Send again.", 4500); }).then(function () { $("again").disabled = false; });
  }

  // The full thank-you once; after that the photo just slips into the corner. It never says "Sent": only My photos does, once the other end has it.
  function thank(by, what, kept) {
    var off = navigator.onLine === false, first = !S.recall("thanked." + folder()), them = / are$/.test(what) ? "They" : "It";
    var say = !kept ? "Please keep this page open until your " + what + " sent." : off ? "No internet right now. Your " + what + " safe on this phone and will go when the signal is back." : "Your " + what + " on the way to Aafia and Irfan.";
    if (!first) { if (!kept || off) toast(!kept ? say : "No internet. " + them + " will go when the signal is back.", 3400); return; }
    S.remember("thanked." + folder(), "1");
    $("thanks-big").textContent = by ? "Thank you, " + by.split(/\s+/)[0] + "!" : "Thank you!";
    $("thanks-small").textContent = say; $("thanks").hidden = false;
    clearTimeout(thank.t); thank.t = setTimeout(function () { $("thanks").hidden = true; }, !kept || off ? 3400 : 1700);
  }
  function fly(small, a) { // the photo shrinks into the My photos corner
    var z = document.querySelector(".mini").getBoundingClientRect(), im = new Image(), u = URL.createObjectURL(small);
    im.className = "fly"; im.alt = ""; im.src = u;
    im.style.left = a.left + "px"; im.style.top = a.top + "px"; im.style.width = a.width + "px"; im.style.height = a.height + "px";
    document.body.appendChild(im);
    var go = move(im, [{ transform: "none", opacity: 1 }, { transform: "translate(" + (z.left - a.left) + "px," + (z.top - a.top) + "px) scale(" + z.width / a.width + "," + z.height / a.height + ")", opacity: 0.7 }], 260);
    setTimeout(function () { im.remove(); URL.revokeObjectURL(u); }, go ? 260 : 0);
  }

  function save() {
    if (!shot && !clip) return;
    var data = clip ? clip.blob : shot.img, name = "Aafia-and-Irfan-" + eventNow() + (clip ? "." + clip.kind : ".jpg"), file = null;
    try { file = new File([data], name, { type: data.type }); } catch (e) {}
    if (iOS && file && navigator.canShare && navigator.canShare({ files: [file] })) { // the iPhone's own sheet, which has Save Image
      navigator.share({ files: [file] }).catch(function (e) { if (e && e.name !== "AbortError") { if (clip) toast("That did not work. Please try again."); else hold(); } });
      return;
    }
    if ((inApp || iOS) && !clip) { hold(); return; }
    var a = document.createElement("a"), u = URL.createObjectURL(data);
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
    toast("Saved to your phone");
  }
  function hold() { var r = new FileReader(); r.onload = function () { $("hold-img").src = r.result; show("hold"); }; r.readAsDataURL(shot.img); }

  // ---------- what this phone has sent ----------
  var photos = [], why = "", urls = {}, openId = null;
  function plural(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  function count(l) { // "2 photos", "1 video", "2 photos and 1 video"
    var v = l.filter(function (p) { return p.vid; }).length, n = l.length - v;
    return !v ? plural(n, "photo") : !n ? plural(v, "video") : plural(n, "photo") + " and " + plural(v, "video");
  }
  function inState(st) { return photos.filter(function (p) { return p.st === st; }); }
  function words(p) {
    if (p.st === "sent") return "Sent";
    if (p.st === "removing") return "Removing";
    if (p.st === "no") return "Not sent";
    return S.sending() === p.id && !why ? "Sending" : "Waiting to send";
  }
  S.onchange(function (list, note) {
    photos = list.filter(function (p) { return practice || p.ev !== "practice"; }); why = note;
    var w = inState("wait"), n0 = inState("no"), wait = w.length, no = n0.length, chip = $("chip");
    chip.hidden = !wait && !no;
    chip.textContent = wait ? (why ? "Waiting to send: " + wait : "Sending " + count(w)) : count(n0) + " not sent";
    var first = photos.filter(function (p) { return p.st !== "removing"; })[0];
    document.querySelector(".mini").style.backgroundImage = first ? "url(" + url(first) + ")" : "";
    Object.keys(urls).forEach(function (k) { if (!photos.some(function (p) { return p.id === k; })) { URL.revokeObjectURL(urls[k]); delete urls[k]; } });
    drawList();
    if (now === "one") { var p = photos.filter(function (q) { return q.id === openId; })[0]; if (p) fillOne(p); else show("list"); }
  });
  function url(p) { return urls[p.id] || (urls[p.id] = URL.createObjectURL(new Blob([p.th], { type: "image/jpeg" }))); }
  function drawList() {
    var w = inState("wait"), wait = w.length, no = inState("no").length, t;
    if (!photos.length) t = "Nothing sent yet. What you send will show here.";
    else if (wait) t = why === "closed" ? "Sending is switched off for now. What you took is safe on this phone and will go when it is back on."
      : why === "offline" || why === "weak" ? count(w) + " waiting to send. They are safe on this phone. Keep this page open, or open it again when the internet is better."
      : why === "off" ? count(w) + " waiting to send. They are safe on this phone."
      : "Sending " + count(w) + ". Please keep this page open.";
    else if (no) t = "Some were not sent. Tap one to see why.";
    else t = "All sent. Thank you!";
    $("list-status").textContent = t;
    var g = $("grid"), keep = {};
    photos.forEach(function (p, i) {
      var b = g.querySelector('[data-id="' + p.id + '"]');
      if (!b) { b = document.createElement("button"); b.type = "button"; b.dataset.id = p.id; b.appendChild(document.createElement("span")); b.style.backgroundImage = "url(" + url(p) + ")"; b.setAttribute("aria-label", p.vid ? "Open this video" : "Open this photo"); }
      b.className = p.st + (p.vid ? " film" : ""); var say = words(p); if (b.firstChild.textContent !== say) b.firstChild.textContent = say;
      if (g.children[i] !== b) g.insertBefore(b, g.children[i] || null);
      keep[p.id] = 1;
    });
    Array.prototype.slice.call(g.children).forEach(function (b) { if (!keep[b.dataset.id]) b.remove(); });
  }
  function fillOne(p) {
    var what = p.vid ? "video" : "photo"; $("one-img").alt = "Your " + what;
    $("one-img").src = url(p);
    $("one-text").textContent = p.st === "sent" ? "Sent to Aafia and Irfan." : p.st === "removing" ? "Removing it. This finishes when the internet allows."
      : p.st === "no" ? (p.why === "space" ? "There is no more room for videos right now, but photos still work. This one is still here on your phone." : "This " + what + " could not be accepted. It is still here on your phone.")
      : "Waiting to send. It is safe on this phone.";
    $("one-remove").hidden = p.st === "removing"; $("one-retry").hidden = p.st !== "no";
    $("one-remove").textContent = "Remove this " + what; $("one-remove").dataset.sure = "";
  }

  // ---------- when the live camera will not open ----------
  function help(kind) {
    var t = $("help-title"), x = $("help-text"), app = iOS ? "Safari" : "Chrome", list = function (a) { return "<ol>" + a.map(function (s) { return "<li>" + s + "</li>"; }).join("") + "</ol>"; };
    useLive = kind === "busy";
    var say = $("help-say"); say.textContent = ""; x.innerHTML = "";
    if (kind === "blocked") {
      t.textContent = "Take a picture with your phone’s camera";
      say.textContent = inApp ? "This app does not open our camera. This button works, or open the page in " + app + "." : "This browser cannot open our camera. This button still works.";
    } else if (kind === "denied") {
      t.textContent = "The camera is not allowed yet";
      x.innerHTML = '<p class="help">Or allow our camera:</p>' + (iOS ? list(["Tap the page button beside the web address.", "Tap <b>Website Settings</b>. You may need the three dots first.", "Set <b>Camera</b> to <b>Allow</b>.", "Come back here and tap <b>Try again</b>."])
        : list(["Tap the small sign to the left of the web address.", "Tap <b>Permissions</b>.", "Turn <b>Camera</b> on.", "Come back here and tap <b>Try again</b>."]));
    } else if (kind === "none") { t.textContent = "No camera was found"; say.textContent = "You can still choose a picture and send it."; }
    else if (kind === "phone") { t.textContent = "Take another picture"; }
    else { t.textContent = "The camera is busy"; say.textContent = "Another app may be using it. Close that app, then tap Try again."; }
    var b = $("help-browser"), here = location.host + location.pathname + location.search;
    b.hidden = !(inApp && location.protocol === "https:");
    b.textContent = "Open in " + app;
    b.href = iOS && /Instagram/.test(ua) ? "instagram://extbrowser/?url=" + encodeURIComponent("https://" + here) : iOS ? "x-safari-https://" + here : "intent://" + here + "#Intent;scheme=https;package=com.android.chrome;end";
    $("help-copy").hidden = !inApp;
    $("help-again").textContent = kind === "phone" ? "Try the live camera" : "Try again";
    show("help");
  }
  function tryAgain() { // Safari keeps refusing until the page is loaded again. Photos are stored first; any that could not be are not risked.
    $("help-again").disabled = true;
    storing.catch(function () {}).then(function () {
      $("help-again").disabled = false;
      if (!S.safe()) { useLive = true; show("camera"); startCamera("tap"); return; }
      try { sessionStorage.setItem(C.keep + "again", "1"); } catch (e) {}
      leaving = true; location.reload();
    });
  }
  function copyLink() {
    var say = function () { toast("Copied. Paste it in " + (iOS ? "Safari" : "Chrome") + ".", 4500); };
    var old = function () { var i = document.createElement("input"); i.value = location.href; document.body.appendChild(i); i.select(); i.setSelectionRange(0, 999); try { document.execCommand("copy"); } catch (e) {} i.remove(); say(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(location.href).then(say, old); else old();
  }

  // ---------- buttons ----------
  function on(id, f) { $(id).addEventListener("click", f); }
  on("cover-go", function () { if (stream && !ready) { veil(OPENING); live.play().catch(function () {}); } else if (stream) { veil(); check(); } else startCamera("tap"); });
  on("cover-pick", function () { choose("pick"); });
  on("tip-open", function () { $("tip").hidden = true; show("steps"); });
  on("tip-close", function () { $("tip").hidden = true; });
  on("steps-close", function () { toCamera(true); });
  on("pick", function () { choose("pick"); });
  on("help-pick", function () { choose("pick"); });
  on("help-phone", function () { choose("camera"); });
  on("help-again", tryAgain);
  on("help-copy", copyLink);
  // leaving for another browser leaves waiting photos behind in this one, so say so first
  $("help-browser").addEventListener("click", function (e) {
    var l = inState("wait");
    if (l.length && !confirm(count(l) + " still waiting to send from here. They only go while this page is open. Leave anyway?")) e.preventDefault();
  });
  on("flip", flip);
  on("flash", function () { setFlash(!flash); });
  on("shutter", function (e) { if (rec && !e.detail) { endRec(); return; } if (rec || Date.now() - skipClick < 700) return; fromPhone = false; take(); });
  on("mine", function () { show("list"); drawList(); });
  on("chip", function () { show("list"); drawList(); });
  on("many-back", function () { dropBatch(); toCamera(true); });
  on("many-send", sendMany);
  $("many-grid").addEventListener("click", function (e) { // tap one to leave it out
    var b = e.target.closest("button"), i = batch.findIndex(function (q) { return q.box === b; }); if (i < 0 || $("many-send").dataset.busy) return;
    URL.revokeObjectURL(batch[i].url); batch.splice(i, 1); b.remove(); sayMany();
  });
  on("thanks", function () { $("thanks").hidden = true; });
  on("list-back", function () { toCamera(true); });
  on("again", function () { if (fromPhone) choose(fromPhone); else toCamera(true); });
  on("save", save);
  on("send", send);
  on("hold-close", function () { show("preview"); sizeFinal(); });
  on("add-words", function () { var f = $("fields"); f.hidden = !f.hidden; this.setAttribute("aria-expanded", !f.hidden); if (!f.hidden) $("by").focus(); sizeFinal(); });
  $("grid").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    var p = photos.filter(function (q) { return q.id === b.dataset.id; })[0]; if (!p) return;
    openId = p.id; fillOne(p); show("one");
  });
  on("one-close", function () { show("list"); });
  on("one-retry", function () { S.retry(openId); show("list"); });
  on("one-remove", function () {
    if (!this.dataset.sure) { this.dataset.sure = "1"; this.textContent = "Yes, remove it"; return; }
    var id = openId; openId = null; show("list"); S.remove(id);
  });
  $("file-pick").addEventListener("change", picked);
  $("file-camera").addEventListener("change", picked);
  ["file-pick", "file-camera"].forEach(function (id) { $(id).addEventListener("cancel", returned); });
  swipes(stage, flip);
  swipes($("shot"));
  document.addEventListener("dblclick", function (e) { e.preventDefault(); });
  window.addEventListener("beforeunload", function (e) { if (!leaving && photos.some(function (p) { return p.st === "wait"; })) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- start ----------
  $("start-date").textContent = C.events[eventNow()].date;
  $("practice").hidden = !practice;
  $("by").value = S.recall("by") || "";
  $("hint").hidden = !!S.recall("took");
  L.load(); L.whenReady(function () {
    var art = $("arch"), go = function () { rounds(); if (now === "preview") compose(); };
    if (art.complete) go(); else art.onload = art.onerror = go;
  });
  S.start(); countVisit(); settle(); begin();
  if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("sw.js").catch(function () {});
})();
