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
  var practice = C.practice === true && query.has("practice");

  // ---------- which event, which side ----------
  function eventNow() {
    var e = query.get("e");
    return C.events[e] ? e : (Date.now() >= Date.parse(C.walimaFrom) ? "walima" : "shadi");
  }
  function folder() { return practice ? "practice" : eventNow(); }
  function side() { var s = S.recall("side." + folder()); return s === "men" || s === "women" ? s : null; }
  var sideName = { men: "Men’s side", women: "Women’s side" };

  // ---------- moving between screens ----------
  var screens = ["start", "side", "camera", "preview", "list", "one", "help", "hold"], now = "start", afterSide = null;
  function show(id) {
    screens.forEach(function (s) { $(s).hidden = s !== id; });
    now = id;
    if (id !== "start" && !(history.state && history.state.cam)) try { history.pushState({ cam: 1 }, ""); } catch (e) {}
    if (id !== "camera") stopCamera();
    if (id !== "preview") clipView.pause();
    window.scrollTo(0, 0);
  }
  window.addEventListener("popstate", function () { // the phone's Back button goes back one screen, not out of the page
    if (now === "one") { show("list"); }
    else if (now === "hold") show("preview");
    else if (now === "list" || now === "preview" || (now === "side" && (shot || clip))) { if (now === "side") show("preview"); else toCamera(); }
    else { show("start"); return; }
  });
  function toast(t, ms) { var e = $("toast"); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { e.hidden = true; }, ms || 3200); }

  // ---------- the live camera ----------
  var stream = null, turn = 0, facing = S.recall("facing") === "user" ? "user" : "environment", flash = false, torch = false, useLive = true;

  function stopCamera() {
    turn++;
    if (rec) dropRec();
    if (stream) stream.getTracks().forEach(function (t) { t.onended = null; t.stop(); });
    stream = null; live.srcObject = null;
  }
  function toCamera() {
    clearShot();
    if (!useLive) { help("phone"); return; }
    show("camera"); startCamera();
  }
  function startCamera() {
    stopCamera();
    var mine = turn;
    $("opening").hidden = false; $("shutter").disabled = true;
    layout();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { help("blocked"); return; }
    var want = { audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } } };
    if (canZoom && android && !noZoomAsk) want.video.zoom = true;   // Chrome on Android only lets a page zoom if it asks here; no extra question comes up
    var slow = setTimeout(function () { if (mine === turn && inApp) help("blocked"); }, 15000);
    navigator.mediaDevices.getUserMedia(want).catch(function (e) {
      if (!want.video.zoom) throw e;
      noZoomAsk = true; delete want.video.zoom;   // never lose the camera over the zoom
      return navigator.mediaDevices.getUserMedia(want);
    }).catch(function (e) {
      if (e && (e.name === "OverconstrainedError" || e.name === "TypeError")) return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      throw e;
    }).then(function (s) {
      clearTimeout(slow);
      if (mine !== turn) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s;
      var track = s.getVideoTracks()[0], set = track.getSettings ? track.getSettings() : {}, caps = {};
      try { caps = track.getCapabilities ? track.getCapabilities() : {}; } catch (e) {}
      torch = !!caps.torch;
      $("camera").classList.toggle("can-hold", canVideo());
      live.classList.toggle("mirror", (set.facingMode || facing) === "user");
      $("flash").style.visibility = facing === "user" || torch ? "" : "hidden";
      live.srcObject = s;
      track.onended = function () { if (mine !== turn) return; if (rec) endRec(); else if (!document.hidden) startCamera(); };
      var go = live.play(); if (go && go.catch) go.catch(function () {});
      waitForPicture(mine, 0);
    }, function (e) {
      clearTimeout(slow);
      if (mine !== turn) return;
      var n = e && e.name;
      help(inApp ? "blocked" : n === "NotAllowedError" || n === "SecurityError" || n === "PermissionDeniedError" ? "denied" : n === "NotFoundError" ? "none" : "busy");
    });
  }
  function waitForPicture(mine, n) {
    if (mine !== turn) return;
    if (live.videoWidth > 0 && live.readyState >= 2) { $("opening").hidden = true; $("shutter").disabled = false; setUpZoom(); layout(); return; }
    if (n > 120) { help("busy"); return; }
    setTimeout(function () { waitForPicture(mine, n + 1); }, 100);
  }
  document.addEventListener("visibilitychange", function () {
    if (now !== "camera") return;
    if (rec) { if (document.hidden) endRec(); return; }   // what was recorded so far is kept, and shown
    if (document.hidden) { stopCamera(); resetZoom(); } else startCamera();
  });
  function flip() {
    if (rec) return;
    facing = facing === "user" ? "environment" : "user"; S.remember("facing", facing);
    resetZoom();
    setFlash(false); startCamera();
  }
  function setFlash(on) {
    flash = on; var b = $("flash"); b.setAttribute("aria-pressed", on); b.querySelector("span").textContent = on ? "Flash on" : "Flash off";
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
      L.dress(over.getContext("2d"), over.width, over.height, L.list[rec ? 0 : look], eventNow());
      live.style.filter = live.style.webkitFilter = L.css(L.list[rec ? 0 : look]);   // videos are plain, so show them plain
    }
    Array.prototype.forEach.call(document.querySelectorAll(".look"), function (e) { e.textContent = L.list[look].name; });
  }
  function turnLook(d) {
    if (rec || clip) return;
    look = (look + d + L.list.length) % L.list.length;
    layout();
    if (now === "preview") { compose(); var e = $("look-now"); e.classList.remove("on"); void e.offsetWidth; e.classList.add("on"); }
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
  function later(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function setTorch(on) { torchOn = on; return tune(); }
  function take() {
    if (!stream || !live.videoWidth || $("shutter").disabled) return;
    $("shutter").disabled = true;
    var mine = turn, selfie = live.classList.contains("mirror"), before = Promise.resolve();
    if (flash && selfie) { $("white").hidden = false; before = later(650); }
    else if (flash && torch) before = setTorch(true).then(function () { return later(700); });
    before.then(function () {
      if (mine !== turn) { $("white").hidden = true; return; }
      var c = null;
      try { c = grab(); } catch (e) {}
      $("white").hidden = true;
      if (flash && torch && !selfie) setTorch(false);
      if (!c) { $("shutter").disabled = false; toast("That did not work. Please try again."); return; }
      useRaw(c);
    });
  }

  // ---------- short videos: hold the round button ----------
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
    var p = press, mine = turn, first = mic === null;
    if (!p || asking || !stream) return;
    p.held = true;
    microphone().then(function (a) {
      if (mine === turn && press === p && !document.hidden) { startRec(a); return; }
      if (a) a.stop();
      if (first && now === "camera") toast(a ? "Ready. Press and hold to record." : "Videos will have no sound. Press and hold to record.", 5000);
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
    if (flash && torch && !live.classList.contains("mirror")) { me.torch = true; setTorch(true); }
    $("camera").classList.add("recording");
    layout(); tick();
    me.clock = setInterval(tick, 200);
  }
  function nextKind(me, type) { // some phones say they can make a kind of video and then cannot: try the next kind while the finger is still down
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
    rec = null; $("camera").classList.remove("recording"); layout();
  }
  function dropRec() { var me = rec; if (!me) return; me.r.ondataavailable = me.r.onstop = me.r.onerror = null; try { me.r.stop(); } catch (e) {} tidyRec(me); }
  function doneRec(me) {
    if (rec !== me) return;
    tidyRec(me);
    var k = /mp4/.test(me.r.mimeType || videoType()) ? "mp4" : "webm", blob = new Blob(me.parts, { type: "video/" + k }), mine = ++making;
    if (blob.size < 5000) { toast("That video did not work. Please try again.", 4500); if (!stream || document.hidden) return; startCamera(); return; }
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
    clearShot(); fromPhone = false; clip = c; clip.url = URL.createObjectURL(c.blob);
    $("preview").classList.add("is-clip"); $("save").disabled = false; $("again").textContent = "Retake";
    show("preview"); sideLine();
    clipView.muted = false; clipView.src = clip.url;
    var go = clipView.play(); if (go && go.catch) go.catch(function () { if (!clip) return; clipView.muted = true; var g = clipView.play(); if (g && g.catch) g.catch(function () {}); });
  }
  clipView.addEventListener("loadedmetadata", function () { sizeFinal(); });

  var shutter = $("shutter");
  shutter.addEventListener("pointerdown", function (e) {
    if (!e.isPrimary || e.button || shutter.disabled || rec) return;
    try { shutter.setPointerCapture(e.pointerId); } catch (x) {}
    press = { at: Date.now(), y: e.clientY, t: canVideo() ? setTimeout(holding, mic === null ? 800 : 450) : 0 };   // a slow tap must not bring up the microphone question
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
    skipClick = Date.now();
    if (!rec) return;
    if (Date.now() - rec.t0 < 700) { dropRec(); if (up) { fromPhone = false; take(); } }   // a slow tap, not a video
    else endRec();
  }
  ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (n) { shutter.addEventListener(n, letGo); });
  shutter.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  function useRaw(c) { clearShot(); raw = c; $("preview").classList.remove("is-clip"); show("preview"); $("again").textContent = fromPhone ? "Choose again" : "Retake"; sideLine(); compose(); }

  function compose() {
    if (!raw) return;
    var mine = ++making, w = raw.width, h = raw.height, k = L.list[look];
    shot = null; $("save").disabled = true;
    final.width = w; final.height = h;
    sizeFinal();
    var x = final.getContext("2d");
    x.drawImage(raw, 0, 0); L.colour(x, w, h, k); L.dress(x, w, h, k, eventNow());
    layout();
    var p = Promise.all([toJpeg(final, C.quality), thumb()]).then(function (r) {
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
  function thumb() {
    var k = Math.min(1, C.thumbSide / Math.max(final.width, final.height)), c = newCanvas(Math.round(final.width * k) || 1, Math.round(final.height * k) || 1), x = c.getContext("2d");
    x.imageSmoothingQuality = "high"; x.drawImage(final, 0, 0, c.width, c.height);
    return toJpeg(c, 0.74).then(function (b) { free(c); return b; });
  }
  function bytes(b) {
    if (b.arrayBuffer) return b.arrayBuffer();
    return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = no; r.readAsArrayBuffer(b); });
  }

  // ---------- a picture from the phone's own photos or own camera ----------
  var fromPhone = false;
  function choose(which) { fromPhone = which; withSide(function () { (which === "camera" ? $("file-camera") : $("file-pick")).click(); }); }
  function picked(e) {
    var f = e.target.files && e.target.files[0]; e.target.value = "";
    if (!f) return;
    if (f.type && f.type.indexOf("image/") !== 0) { toast("That is not a picture. Please choose a photo.", 4500); return; }
    if (f.size > C.maxPickMB * 1048576) { toast("That picture is too big to open. Please choose another one.", 4500); return; }
    toast("Opening your picture", 20000);
    var url = URL.createObjectURL(f), im = new Image();
    var bad = function () { URL.revokeObjectURL(url); toast("This picture would not open. Take a screenshot of it, then choose the screenshot.", 6000); };
    im.onerror = bad;
    im.onload = function () {
      try {
        var s = fit(im.naturalWidth, im.naturalHeight), c = newCanvas(s[0], s[1]), x = c.getContext("2d");
        x.fillStyle = "#fff"; x.fillRect(0, 0, s[0], s[1]);      // see-through pictures get a white back, not black
        x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, s[0], s[1]);
        URL.revokeObjectURL(url); im.src = ""; im.onload = im.onerror = null;
        $("toast").hidden = true;
        look = 0; useRaw(c);
      } catch (err) { bad(); }
    };
    im.src = url;
  }

  // ---------- the side question ----------
  function withSide(f) { if (side()) { f(); return; } afterSide = f; show("side"); }
  function sideLine() { $("change-side").textContent = side() ? sideName[side()] + " (change)" : "Which side?"; }

  // ---------- sending ----------
  function send() {
    var b = $("send"); if (b.disabled || !(raw || clip)) return;
    b.disabled = true;
    var by = $("by").value.trim(), msg = $("msg").value.trim(), film = clip, what = film ? "video" : "photo";
    (film ? Promise.resolve({ img: film.blob, th: film.th }) : compose.done).then(function (s) {
      s = s || shot; if (!s) throw new Error("not ready");
      return Promise.all([bytes(s.img), bytes(s.th)]);
    }).then(function (r) {
      S.remember("by", by);
      var p = { ev: folder(), side: side(), by: by, msg: msg, at: Date.now(), img: film ? null : r[0], th: r[1] };
      if (film) p.vid = film.kind;
      return S.add(p, film ? r[0] : null);
    }).then(function (r) {
      b.disabled = false; $("msg").value = "";
      var off = navigator.onLine === false;
      $("thanks-big").textContent = by ? "Thank you, " + by.split(/\s+/)[0] + "!" : "Thank you!";
      $("thanks-small").textContent = !r.kept ? "Please keep this page open until your " + what + " is sent." : off ? "No internet right now. Your " + what + " is safe on this phone and will go when the signal is back." : "Your " + what + " is on its way to Aafia and Irfan.";
      $("thanks").hidden = false;
      setTimeout(function () { $("thanks").hidden = true; }, !r.kept || off ? 3400 : 1500);
      toCamera();
    }).catch(function () { b.disabled = false; toast("That did not work. Please tap Send again.", 4500); });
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
    x.innerHTML = "";
    if (kind === "blocked") {
      t.textContent = "Take a picture with your phone’s camera";
      x.innerHTML = '<p class="help">' + (inApp ? "This app does not open our camera. The button below works, or open this page in " + app + "." : "This browser cannot open our camera. The button below still works.") + "</p>";
    } else if (kind === "denied") {
      t.textContent = "The camera is not allowed yet";
      x.innerHTML = iOS ? list(["Tap the small page button beside the web address.", "Tap the three dots if you see them, then <b>Website Settings</b>.", "Set <b>Camera</b> to <b>Allow</b>.", "Come back here and tap <b>Try again</b>."])
        : list(["Tap the small sign to the left of the web address.", "Tap <b>Permissions</b>.", "Turn <b>Camera</b> on.", "Come back here and tap <b>Try again</b>."]);
    } else if (kind === "none") { t.textContent = "No camera was found"; x.innerHTML = '<p class="help">You can still choose a picture and send it.</p>'; }
    else if (kind === "phone") { t.textContent = "Take another picture"; }
    else { t.textContent = "The camera is busy"; x.innerHTML = '<p class="help">Another app may be using it. Close that app, then tap Try again.</p>'; }
    var b = $("help-browser"), here = location.host + location.pathname + location.search;
    b.hidden = !(inApp && location.protocol === "https:");
    b.textContent = "Open in " + app;
    b.href = iOS ? "x-safari-https://" + here : "intent://" + here + "#Intent;scheme=https;package=com.android.chrome;end";
    $("help-copy").hidden = !inApp;
    $("help-again").textContent = kind === "phone" ? "Try the live camera" : "Try again";
    show("help");
  }
  function copyLink() {
    var say = function () { toast("Copied. Paste it in " + (iOS ? "Safari" : "Chrome") + ".", 4500); };
    var old = function () { var i = document.createElement("input"); i.value = location.href; document.body.appendChild(i); i.select(); i.setSelectionRange(0, 999); try { document.execCommand("copy"); } catch (e) {} i.remove(); say(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(location.href).then(say, old); else old();
  }

  // ---------- buttons ----------
  function on(id, f) { $(id).addEventListener("click", f); }
  on("open", function () { useLive = true; withSide(toCamera); });
  on("start-pick", function () { choose("pick"); });
  on("pick", function () { choose("pick"); });
  on("help-pick", function () { choose("pick"); });
  on("help-phone", function () { choose("camera"); });
  on("help-again", function () { useLive = true; toCamera(); });
  on("help-copy", copyLink);
  // leaving for another browser leaves waiting photos behind in this one, so say so first
  $("help-browser").addEventListener("click", function (e) {
    var l = inState("wait");
    if (l.length && !confirm(count(l) + " still waiting to send from here. They only go while this page is open. Leave anyway?")) e.preventDefault();
  });
  on("flip", flip);
  on("flash", function () { setFlash(!flash); });
  on("shutter", function () { if (rec || Date.now() - skipClick < 700) return; fromPhone = false; take(); });
  on("mine", function () { show("list"); drawList(); });
  on("chip", function () { show("list"); drawList(); });
  on("list-back", function () { useLive ? withSide(toCamera) : help("phone"); });
  on("again", function () { if (fromPhone) choose(fromPhone); else toCamera(); });
  on("save", save);
  on("send", send);
  on("hold-close", function () { show("preview"); sizeFinal(); });
  on("change-side", function () { afterSide = function () { show("preview"); sideLine(); sizeFinal(); }; show("side"); });
  on("add-words", function () { var f = $("fields"); f.hidden = !f.hidden; this.setAttribute("aria-expanded", !f.hidden); if (!f.hidden) $("by").focus(); sizeFinal(); });
  Array.prototype.forEach.call(document.querySelectorAll("[data-side]"), function (b) {
    b.addEventListener("click", function () { S.remember("side." + folder(), b.dataset.side); var f = afterSide; afterSide = null; (f || toCamera)(); });
  });
  Array.prototype.forEach.call(document.querySelectorAll(".arrow"), function (b) { b.addEventListener("click", function () { turnLook(+b.dataset.step); }); });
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
  swipes(stage, flip);
  swipes($("shot"));
  document.addEventListener("dblclick", function (e) { e.preventDefault(); });
  window.addEventListener("beforeunload", function (e) { if (photos.some(function (p) { return p.st === "wait"; })) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- start ----------
  $("start-date").textContent = C.events[eventNow()].date;
  $("practice").hidden = !practice;
  $("by").value = S.recall("by") || "";
  L.load(); L.whenReady(function () { layout(); if (now === "preview") compose(); });
  S.start();
  if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("sw.js").catch(function () {});
  window.addEventListener("pageshow", function (e) { if (e.persisted && now === "camera") startCamera(); });
})();
