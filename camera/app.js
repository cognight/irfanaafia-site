// The guest camera: screens, live picture, taking, choosing and sending.
(function () {
  "use strict";
  var C = window.CAMERA, S = window.STORE, L = window.LOOKS;
  var $ = function (id) { return document.getElementById(id); };
  var live = $("live"), over = $("over"), stage = $("stage"), final = $("final");
  var ua = navigator.userAgent || "";
  var iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var android = /Android/.test(ua);
  var inApp = /Instagram|FBAN|FBAV|FB_IAB|WhatsApp|Snapchat|Line\/|TikTok|musical_ly|; wv\)/i.test(ua) || (iOS && !/Safari\//.test(ua));
  var query = new URLSearchParams(location.search);
  var practice = query.has("practice");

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
    window.scrollTo(0, 0);
  }
  window.addEventListener("popstate", function () { // the phone's Back button goes back one screen, not out of the page
    if (now === "one") { show("list"); }
    else if (now === "hold") show("preview");
    else if (now === "list" || now === "preview" || (now === "side" && shot)) { if (now === "side") show("preview"); else toCamera(); }
    else { show("start"); return; }
  });
  function toast(t, ms) { var e = $("toast"); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { e.hidden = true; }, ms || 3200); }

  // ---------- the live camera ----------
  var stream = null, turn = 0, facing = S.recall("facing") === "user" ? "user" : "environment", flash = false, torch = false, useLive = true;

  function stopCamera() {
    turn++;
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
    var slow = setTimeout(function () { if (mine === turn && inApp) help("blocked"); }, 15000);
    navigator.mediaDevices.getUserMedia(want).catch(function (e) {
      if (e && (e.name === "OverconstrainedError" || e.name === "TypeError")) return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      throw e;
    }).then(function (s) {
      clearTimeout(slow);
      if (mine !== turn) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s;
      var track = s.getVideoTracks()[0], set = track.getSettings ? track.getSettings() : {}, caps = {};
      try { caps = track.getCapabilities ? track.getCapabilities() : {}; } catch (e) {}
      torch = !!caps.torch;
      live.classList.toggle("mirror", (set.facingMode || facing) === "user");
      $("flash").style.visibility = facing === "user" || torch ? "" : "hidden";
      live.srcObject = s;
      track.onended = function () { if (mine === turn && !document.hidden) startCamera(); };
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
    if (live.videoWidth > 0 && live.readyState >= 2) { $("opening").hidden = true; $("shutter").disabled = false; layout(); return; }
    if (n > 120) { help("busy"); return; }
    setTimeout(function () { waitForPicture(mine, n + 1); }, 100);
  }
  document.addEventListener("visibilitychange", function () {
    if (now !== "camera") return;
    if (document.hidden) stopCamera(); else startCamera();
  });
  function flip() {
    facing = facing === "user" ? "environment" : "user"; S.remember("facing", facing);
    setFlash(false); startCamera();
  }
  function setFlash(on) {
    flash = on; var b = $("flash"); b.setAttribute("aria-pressed", on); b.querySelector("span").textContent = on ? "Flash on" : "Flash off";
  }

  // ---------- looks ----------
  var look = 0;
  function layout() {
    if (now === "camera") {
      var w = stage.clientWidth, h = stage.clientHeight, k = Math.min(window.devicePixelRatio || 1, 2);
      if (!w || !h) return;
      over.width = Math.round(w * k); over.height = Math.round(h * k);
      L.dress(over.getContext("2d"), over.width, over.height, L.list[look], eventNow());
      live.style.filter = live.style.webkitFilter = L.css(L.list[look]);
    }
    Array.prototype.forEach.call(document.querySelectorAll(".look"), function (e) { e.textContent = L.list[look].name; });
  }
  function turnLook(d) {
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
  function clearShot() { making++; free(raw); raw = null; shot = null; }
  function fit(w, h) { var k = Math.min(1, C.longSide / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; }

  function grab() { // exactly the part of the camera picture that is on the screen
    var vw = live.videoWidth, vh = live.videoHeight, sw = stage.clientWidth, sh = stage.clientHeight;
    var k = Math.max(sw / vw, sh / vh), cw = sw / k, ch = sh / k, s = fit(cw, ch), c = newCanvas(s[0], s[1]), x = c.getContext("2d");
    if (live.classList.contains("mirror")) { x.translate(s[0], 0); x.scale(-1, 1); }
    x.imageSmoothingQuality = "high";
    x.drawImage(live, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, s[0], s[1]);
    return c;
  }
  function later(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function setTorch(on) { try { return stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }).catch(function () {}); } catch (e) { return Promise.resolve(); } }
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

  function useRaw(c) { clearShot(); raw = c; show("preview"); $("again").textContent = fromPhone ? "Choose again" : "Retake"; sideLine(); compose(); }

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
    if (now !== "preview" || !raw) return;
    var b = $("shot"), W = b.clientWidth - 16, H = b.clientHeight - 8 - parseFloat(getComputedStyle(b).paddingTop), k = Math.min(W / raw.width, H / raw.height);
    final.style.width = Math.floor(raw.width * k) + "px"; final.style.height = Math.floor(raw.height * k) + "px";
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
    var b = $("send"); if (b.disabled || !raw) return;
    b.disabled = true;
    var by = $("by").value.trim(), msg = $("msg").value.trim();
    compose.done.then(function (s) {
      s = s || shot; if (!s) throw new Error("not ready");
      return Promise.all([bytes(s.img), bytes(s.th)]);
    }).then(function (r) {
      S.remember("by", by);
      return S.add({ ev: folder(), side: side(), by: by, msg: msg, at: Date.now(), img: r[0], th: r[1] });
    }).then(function (r) {
      b.disabled = false; $("msg").value = "";
      var off = navigator.onLine === false;
      $("thanks-big").textContent = by ? "Thank you, " + by.split(/\s+/)[0] + "!" : "Thank you!";
      $("thanks-small").textContent = !r.kept ? "Please keep this page open until your photo is sent." : off ? "No internet right now. Your photo is safe on this phone and will go when the signal is back." : "Your photo is on its way to Aafia and Irfan.";
      $("thanks").hidden = false;
      setTimeout(function () { $("thanks").hidden = true; }, !r.kept || off ? 3400 : 1500);
      toCamera();
    }).catch(function () { b.disabled = false; toast("That did not work. Please tap Send again.", 4500); });
  }

  function save() {
    if (!shot) return;
    var name = "Aafia-and-Irfan-" + eventNow() + ".jpg", file = null;
    try { file = new File([shot.img], name, { type: "image/jpeg" }); } catch (e) {}
    if (iOS && file && navigator.canShare && navigator.canShare({ files: [file] })) { // the iPhone's own sheet, which has Save Image
      navigator.share({ files: [file] }).catch(function (e) { if (e && e.name !== "AbortError") hold(); });
      return;
    }
    if (inApp || iOS) { hold(); return; }
    var a = document.createElement("a"), u = URL.createObjectURL(shot.img);
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
    toast("Saved to your phone");
  }
  function hold() { var r = new FileReader(); r.onload = function () { $("hold-img").src = r.result; show("hold"); }; r.readAsDataURL(shot.img); }

  // ---------- what this phone has sent ----------
  var photos = [], why = "", urls = {}, openId = null;
  function plural(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  function words(p) {
    if (p.st === "sent") return "Sent";
    if (p.st === "removing") return "Removing";
    if (p.st === "no") return "Not sent";
    return S.sending() === p.id && !why ? "Sending" : "Waiting to send";
  }
  S.onchange(function (list, note) {
    photos = list.filter(function (p) { return practice || p.ev !== "practice"; }); why = note;
    var wait = photos.filter(function (p) { return p.st === "wait"; }).length, no = photos.filter(function (p) { return p.st === "no"; }).length, chip = $("chip");
    chip.hidden = !wait && !no;
    chip.textContent = wait ? (why ? "Waiting to send: " + wait : "Sending " + plural(wait, "photo")) : plural(no, "photo") + " not sent";
    var first = photos.filter(function (p) { return p.st !== "removing"; })[0];
    document.querySelector(".mini").style.backgroundImage = first ? "url(" + url(first) + ")" : "";
    Object.keys(urls).forEach(function (k) { if (!photos.some(function (p) { return p.id === k; })) { URL.revokeObjectURL(urls[k]); delete urls[k]; } });
    drawList();
    if (now === "one") { var p = photos.filter(function (q) { return q.id === openId; })[0]; if (p) fillOne(p); else show("list"); }
  });
  function url(p) { return urls[p.id] || (urls[p.id] = URL.createObjectURL(new Blob([p.th], { type: "image/jpeg" }))); }
  function drawList() {
    var wait = photos.filter(function (p) { return p.st === "wait"; }).length, no = photos.filter(function (p) { return p.st === "no"; }).length, t;
    if (!photos.length) t = "Nothing sent yet. Your photos will show here after you send them.";
    else if (wait) t = why === "closed" ? "Sending is switched off for now. Your photos are safe on this phone and will go when it is back on."
      : why === "offline" || why === "weak" ? plural(wait, "photo") + " waiting to send. They are safe on this phone. Keep this page open, or open it again when the internet is better."
      : why === "off" ? plural(wait, "photo") + " waiting to send. They are safe on this phone."
      : "Sending " + plural(wait, "photo") + ". Please keep this page open.";
    else if (no) t = "Some photos were not sent. Tap one to see why.";
    else t = "All sent. Thank you!";
    $("list-status").textContent = t;
    var g = $("grid"), keep = {};
    photos.forEach(function (p, i) {
      var b = g.querySelector('[data-id="' + p.id + '"]');
      if (!b) { b = document.createElement("button"); b.type = "button"; b.dataset.id = p.id; b.appendChild(document.createElement("span")); b.style.backgroundImage = "url(" + url(p) + ")"; b.setAttribute("aria-label", "Open this photo"); }
      b.className = p.st; var w = words(p); if (b.firstChild.textContent !== w) b.firstChild.textContent = w;
      if (g.children[i] !== b) g.insertBefore(b, g.children[i] || null);
      keep[p.id] = 1;
    });
    Array.prototype.slice.call(g.children).forEach(function (b) { if (!keep[b.dataset.id]) b.remove(); });
  }
  function fillOne(p) {
    $("one-img").src = url(p);
    $("one-text").textContent = p.st === "sent" ? "Sent to Aafia and Irfan." : p.st === "removing" ? "Removing it. This finishes when the internet allows."
      : p.st === "no" ? (p.why === "limit" ? "This phone has sent as many photos as we can take. Thank you! This one is still here on your phone." : "This picture could not be accepted. It is still here on your phone.")
      : "Waiting to send. It is safe on this phone.";
    $("one-remove").hidden = p.st === "removing"; $("one-retry").hidden = p.st !== "no";
    $("one-remove").textContent = "Remove this photo"; $("one-remove").dataset.sure = "";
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
    var n = photos.filter(function (p) { return p.st === "wait"; }).length;
    if (n && !confirm(plural(n, "photo") + " still waiting to send from here. They only go while this page is open. Leave anyway?")) e.preventDefault();
  });
  on("flip", flip);
  on("flash", function () { setFlash(!flash); });
  on("shutter", function () { fromPhone = false; take(); });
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
