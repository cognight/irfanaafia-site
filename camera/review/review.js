// Private review page. The link opens one side of the hall only, and the other end checks that on every request.
(function () {
  "use strict";
  var C = window.CAMERA, $ = function (id) { return document.getElementById(id); };
  var key = location.hash.slice(1) || read("key") || "", side = key.charAt(0) === "w" ? "women" : "men", url = C.sendTo[side];
  var token = read("token"), list = [], show = "", ev = Date.now() >= Date.parse(C.walimaFrom) ? "walima" : "shadi", at = -1, thumbs = {}, round = 0, open = true;
  function read(k) { try { return localStorage.getItem("review." + k); } catch (e) { return null; } }
  function keep(k, v) { try { v === null ? localStorage.removeItem("review." + k) : localStorage.setItem("review." + k, v); } catch (e) {} }
  function toast(t, ms) { var e = $("toast"); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { e.hidden = true; }, ms || 3200); }
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function call(body, n, to) { // a busy moment is tried again by itself
    n = n || 0;
    return fetch(to || url, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "text/plain;charset=utf-8" }, credentials: "omit" })
      .then(function (r) { return r.json(); }).then(function (j) { if (j.code === "again") throw new Error("busy"); return j; })
      .catch(function (e) { if (n >= 5) throw e; return wait((800 * Math.pow(2, n)) * (0.5 + Math.random())).then(function () { return call(body, n + 1, to); }); })
      .then(function (j) { if (j.code === "login" && token) { token = null; keep("token", null); start(); throw new Error("login"); } return j; });
  }

  // ---------- coming in ----------
  function start() {
    $("in").hidden = false; $("all").hidden = $("big").hidden = true;
    if (!/^[mw][0-9a-f]{40}$/.test(key)) { $("in-help").textContent = "Please open this page with your own private link."; return; }
    if (!url) { $("in-help").textContent = "Saving is not connected yet."; return; }
    if (token) { enter(); return; }
    call({ a: "login", key: key }).then(function (r) {
      if (!r.ok) { $("in-help").textContent = r.code === "wait" ? "Too many tries. Please wait 10 minutes." : "This link does not work any more."; return; }
      $("in-title").textContent = side === "women" ? "Women’s side photos" : "Men’s side photos";
      $("in-help").textContent = r.first ? "Choose a passcode, 6 or more letters or numbers. Only you should know it." : "Enter your passcode.";
      $("pass").autocomplete = r.first ? "new-password" : "current-password";
      $("in-fields").hidden = false; $("pass").focus();
    }, function () { $("in-help").textContent = "No connection. Please try again in a moment."; });
  }
  $("in-form").addEventListener("submit", function (e) {
    e.preventDefault(); var p = $("pass").value; $("in-go").disabled = true;
    call({ a: "login", key: key, pass: p }).then(function (r) {
      $("in-go").disabled = false; $("pass").value = "";
      if (!r.ok) { $("in-help").textContent = r.code === "short" ? "Please make it 6 or longer." : r.code === "wait" ? "Too many tries. Please wait 10 minutes." : "That passcode is not right."; return; }
      token = r.token; keep("token", token); keep("key", key); history.replaceState(null, "", location.pathname); enter();
    }, function () { $("in-go").disabled = false; $("in-help").textContent = "No connection. Please try again."; });
  });
  function enter() { $("in").hidden = true; $("all").hidden = false; $("all-title").textContent = side === "women" ? "Women’s side" : "Men’s side"; tabs(); load(); }

  // ---------- the wall of small pictures ----------
  function pressed(box, items, now, pick) {
    box.textContent = "";
    items.forEach(function (i) { var b = document.createElement("button"); b.type = "button"; b.textContent = i[1]; b.setAttribute("aria-pressed", i[0] === now); b.onclick = function () { pick(i[0]); }; box.appendChild(b); });
  }
  function tabs() {
    pressed($("events"), [["shadi", "Shadi"], ["walima", "Walima"], ["practice", "Practice"]].filter(function (i) { return C.practice || i[0] !== "practice"; }), ev, function (v) { ev = v; list = []; tabs(); load(); });
    pressed($("marks"), [["", "All"], ["keep", "Kept"], ["hide", "Hidden"]], show, function (v) { show = v; tabs(); draw(); });
  }
  function seen() { return list.filter(function (p) { return show ? p.mark === show : true; }); }
  function load() {
    var mine = ++round; $("count").textContent = "Loading"; $("grid").textContent = "";
    call({ a: "r.list", t: token, ev: ev }).then(function (r) {
      if (mine !== round || !r.ok) return;
      list = r.list; open = r.open; draw();
      $("switch").hidden = false; $("switch").textContent = open ? "Guests can send photos. Turn off" : "Sending is off. Turn on";
      $("space").textContent = r.free < 9000 ? "Free space: " + r.free + " GB" : "";
    }, function (e) { if (mine === round && e.message !== "login") $("count").textContent = "No connection. Tap Refresh."; });
  }
  function count(l) {
    var v = l.filter(function (p) { return p.k; }).length, n = l.length - v, s = function (n, w) { return n + " " + w + (n === 1 ? "" : "s"); };
    return !v ? s(n, "photo") : !n ? s(v, "video") : s(n, "photo") + " and " + s(v, "video");
  }
  function draw() {
    var l = seen(), g = $("grid"); g.textContent = "";
    $("count").textContent = l.length ? count(l) : show ? "Nothing here." : "No photos yet.";
    l.forEach(function (p, i) {
      var b = document.createElement("button"); b.type = "button"; b.className = p.mark + (p.k ? " film" : ""); b.dataset.id = p.id; b.setAttribute("aria-label", (p.k ? "Video" : "Photo") + (p.by ? " from " + p.by : ""));
      if (p.by) { var s = document.createElement("span"); s.textContent = p.by; b.appendChild(s); }
      if (thumbs[p.id]) b.style.backgroundImage = "url(" + thumbs[p.id] + ")"; else if (watch) watch.observe(b); else want.push(p.id);
      b.onclick = function () { at = i; big(); }; g.appendChild(b);
    });
    pump();
  }
  // small pictures are fetched a dozen at a time, as they come into view
  var want = [], running = 0;
  var watch = window.IntersectionObserver ? new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { watch.unobserve(e.target); want.push(e.target.dataset.id); } }); pump(); }, { rootMargin: "600px" }) : null;
  function pump() {
    while (running < 3 && want.length) {
      var ids = want.splice(0, 12).filter(function (id) { return !thumbs[id] && list.some(function (p) { return p.id === id; }); });
      if (!ids.length) continue;
      running++; (function (ids) {
        var refs = ids.map(function (id) { return list.filter(function (p) { return p.id === id; })[0].th; });
        call({ a: "r.thumbs", t: token, r: refs }).then(function (r) {
          (r.pics || []).forEach(function (s, i) { if (!s) return; thumbs[ids[i]] = "data:image/jpeg;base64," + s; var b = document.querySelector('[data-id="' + ids[i] + '"]'); if (b) b.style.backgroundImage = "url(" + thumbs[ids[i]] + ")"; });
        }).catch(function () {}).then(function () { running--; pump(); });
      })(ids);
    }
  }

  // ---------- one picture ----------
  var full = {}, reel = null;   // reel: the one video held at a time, since they are big
  function blobOf(s, type) { var t = atob(s), b = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return new Blob([b], { type: type }); }
  function dropReel() { var v = $("big-video"); v.pause(); v.hidden = true; if (v.getAttribute("src")) { v.removeAttribute("src"); v.load(); } if (reel && reel.url) URL.revokeObjectURL(reel.url); reel = null; }
  function getReel(p) {
    if (reel && reel.id === p.id) return reel.job;
    dropReel(); var mine = reel = { id: p.id };
    mine.job = call({ a: "r.photo", t: token, r: p.r }).then(function (r) {
      if (!r.pic) throw new Error("none");
      mine.b64 = r.pic; mine.blob = blobOf(r.pic, "video/" + p.k); if (reel === mine) mine.url = URL.createObjectURL(mine.blob); return mine;
    });
    mine.job.catch(function () { if (reel === mine) reel = null; });
    return mine.job;
  }
  function get(p) { if (p.k) return getReel(p).then(function (v) { return v.b64; }); return full[p.id] ? Promise.resolve(full[p.id]) : call({ a: "r.photo", t: token, r: p.r }).then(function (r) { if (!r.pic) throw new Error("none"); var k = Object.keys(full); if (k.length > 8) delete full[k[0]]; return (full[p.id] = r.pic); }); }
  function big() {
    var l = seen(), p = l[at]; if (!p || !reel || reel.id !== p.id) dropReel(); if (!p) { $("big").hidden = true; $("all").hidden = false; draw(); return; }
    $("all").hidden = true; $("big").hidden = false;
    $("big-img").src = full[p.id] ? "data:image/jpeg;base64," + full[p.id] : thumbs[p.id] || "";
    var when = new Date(p.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
    $("big-who").textContent = (p.by ? p.by + ", " : "") + when + (p.msg ? ": " + p.msg : "");
    $("keep").setAttribute("aria-pressed", p.mark === "keep"); $("hide").setAttribute("aria-pressed", p.mark === "hide");
    $("prev").hidden = at === 0; $("next").hidden = at === l.length - 1; $("move").hidden = side !== "men" || !C.sendTo.women; $("move").dataset.sure = ""; $("move").textContent = "This belongs on the women’s side";
    $("play").hidden = !p.k; $("play").disabled = false; $("play").textContent = "Play the video"; $("big-video").hidden = true; $("big-img").hidden = false;
    if (!p.k) get(p).then(function (b) { if (seen()[at] === p && !$("big").hidden) $("big-img").src = "data:image/jpeg;base64," + b; }, function () { toast("The big picture did not load. Try again."); });
  }
  $("play").onclick = function () {
    var b = this, p = seen()[at]; b.disabled = true; b.textContent = "Loading the video";
    getReel(p).then(function (v) {
      if (seen()[at] !== p || $("big").hidden) return;
      var e = $("big-video"); e.src = v.url; e.hidden = false; $("big-img").hidden = true; b.hidden = true;
      var go = e.play(); if (go && go.catch) go.catch(function () {});   // if the phone wants one more tap, its own play button is there
    }, function () { if (seen()[at] === p) { b.disabled = false; b.textContent = "Play the video"; toast("The video did not load. Try again."); } });
  };
  function mark(m) {
    var p = seen()[at], old = p.mark, v = old === m ? "" : m; p.mark = v;
    if (show && v !== show) { big(); } else { $("keep").setAttribute("aria-pressed", v === "keep"); $("hide").setAttribute("aria-pressed", v === "hide"); }
    call({ a: "r.mark", t: token, r: p.r, mark: v }).then(function (r) { if (!r.ok) throw 0; }).catch(function () { p.mark = old; toast("That was not saved. Please try again."); });
  }
  $("keep").onclick = function () { mark("keep"); }; $("hide").onclick = function () { mark("hide"); };
  $("prev").onclick = function () { at--; big(); }; $("next").onclick = function () { at++; big(); };
  $("big-close").onclick = function () { var id = (seen()[at] || {}).id; dropReel(); $("big").hidden = true; $("all").hidden = false; draw(); var b = document.querySelector('[data-id="' + id + '"]'); if (b) b.scrollIntoView({ block: "center" }); };
  document.addEventListener("keydown", function (e) { if ($("big").hidden) return; if (e.key === "ArrowLeft" && at > 0) $("prev").click(); if (e.key === "ArrowRight" && !$("next").hidden) $("next").click(); if (e.key === "Escape") $("big-close").click(); });
  $("down").onclick = function () {
    var p = seen()[at];
    var phone = /iPhone|iPad/.test(navigator.userAgent), here = p.k && reel && reel.id === p.id && reel.blob;
    if (p.k && !here) toast("Getting the video", 60000);
    get(p).then(function (s) {
      if (p.k && !here && phone) { toast("Ready. Tap Save again.", 6000); return; }   // an iPhone only opens its Save sheet straight after a tap
      var type = p.k ? "video/" + p.k : "image/jpeg", f = new File([p.k && reel && reel.blob || blobOf(s, type)], "wedding-" + p.id.slice(0, 6) + "." + (p.k || "jpg"), { type: type });
      if (phone && navigator.canShare && navigator.canShare({ files: [f] })) return navigator.share({ files: [f] }).catch(function () {});
      var a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); toast("Saved");
    }, function () { toast("That did not work. Please try again."); });
  };
  // sent from the wrong side: it goes across first, and only leaves here once the other side has it
  $("move").onclick = function () {
    var b = this, p = seen()[at]; if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Yes, move it to Aafia’s page"; return; }
    b.textContent = "Moving";
    // the small copy must be the real small copy, so fetch it if the page has not shown it yet
    var small = thumbs[p.id] ? Promise.resolve(thumbs[p.id].split(",")[1]) : call({ a: "r.thumbs", t: token, r: [p.th] }).then(function (r) { if (!r.pics || !r.pics[0]) throw new Error("none"); return r.pics[0]; });
    Promise.all([get(p), small]).then(function (x) {
      return call({ a: "send", ev: ev, side: "women", id: p.id, kh: p.kh, dev: "00000000000000000000beef", by: p.by, msg: p.msg, at: p.at, img: x[0], th: x[1] }, 0, C.sendTo.women);
    }).then(function (r) { if (!r.ok) throw new Error(r.code); return call({ a: "r.moved", t: token, r: p.r }); })
      .then(function (r) { if (!r.ok) throw new Error(r.code); list = list.filter(function (x) { return x !== p; }); delete full[p.id]; delete thumbs[p.id]; toast("Moved"); big(); })
      .catch(function () { toast("It was not moved. Please try again."); big(); });
  };
  $("fresh").onclick = load;
  $("switch").onclick = function () { var b = this; b.disabled = true; call({ a: "r.switch", t: token, open: !open }).then(function (r) { open = r.open; b.textContent = open ? "Guests can send photos. Turn off" : "Sending is off. Turn on"; b.disabled = false; toast(open ? "Guests can send again" : "Sending is off"); }, function () { b.disabled = false; toast("That did not work. Please try again."); }); };
  start();
})();
