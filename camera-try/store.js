// Keeps photos and short videos safe on the phone and sends them one at a time, however long that takes.
// A photo leaves this phone's waiting list only after the other end has said, in words, that it has it.
(function () {
  "use strict";
  var DB = window.CAMERA.store, KEEP = window.CAMERA.keep, db = null, mem = {}, films = {}, useMem = false, listeners = [], busy = false, timer = 0, note = "";
  var busyId = null;

  function open() {
    return new Promise(function (ok) {
      var done = false, fin = function (v) { if (!done) { done = true; if (!v) useMem = true; ok(); } };
      setTimeout(function () { fin(db); }, 4000);
      try {
        var r = indexedDB.open(DB, 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("photos", { keyPath: "id" }); r.result.createObjectStore("kv"); };
        r.onsuccess = function () { db = r.result; db.onversionchange = function () { db.close(); }; fin(true); };
        r.onerror = r.onblocked = function () { fin(false); };
      } catch (e) { fin(false); }
    });
  }
  function tx(store, mode, fn) {
    return new Promise(function (ok, no) {
      var t = db.transaction(store, mode), q = fn(t.objectStore(store));
      t.oncomplete = function () { ok(q && q.result); };
      t.onerror = t.onabort = function () { no(t.error || new Error("storage")); };
    });
  }
  // Writes to the phone's storage; if that is full or blocked, holds the photo in memory instead.
  function put(p) {
    if (useMem || mem[p.id]) { mem[p.id] = p; return Promise.resolve(false); }
    return tx("photos", "readwrite", function (s) { return s.put(p); }).then(function () { return true; }, function () { mem[p.id] = p; return false; });
  }
  // A video is big, so it sits beside the list and is only opened when its turn comes to be sent.
  function putVideo(p, film) {
    var hold = function () { mem[p.id] = p; films[p.id] = film; return false; };
    if (useMem) return Promise.resolve(hold());
    return new Promise(function (ok, no) {
      var t = db.transaction(["photos", "kv"], "readwrite");
      t.objectStore("kv").put(film, "film." + p.id); t.objectStore("photos").put(p);
      t.oncomplete = function () { ok(true); }; t.onerror = t.onabort = function () { no(t.error); };
    }).catch(hold);
  }
  function film(id) { return films[id] ? Promise.resolve(films[id]) : tx("kv", "readonly", function (s) { return s.get("film." + id); }); }
  function dropFilm(id) { delete films[id]; return db ? tx("kv", "readwrite", function (s) { return s.delete("film." + id); }).catch(function () {}) : Promise.resolve(); }
  function drop(id) {
    delete mem[id];
    return db ? tx("photos", "readwrite", function (s) { return s.delete(id); }).catch(function () {}).then(function () { return dropFilm(id); }) : dropFilm(id);
  }
  function get(id) {
    if (mem[id]) return Promise.resolve(mem[id]);
    return db ? tx("photos", "readonly", function (s) { return s.get(id); }).catch(function () {}) : Promise.resolve();
  }
  function all() {
    var m = Object.keys(mem).map(function (k) { return mem[k]; });
    return (db ? tx("photos", "readonly", function (s) { return s.getAll(); }).catch(function () { return []; }) : Promise.resolve([]))
      .then(function (l) { return l.filter(function (p) { return !mem[p.id]; }).concat(m).sort(function (a, b) { return b.at - a.at; }); });
  }

  function random(n) {
    var a = new Uint8Array(n); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  // small things to remember: this phone's own number, the guest's name
  function remember(k, v) { try { localStorage.setItem(KEEP + k, v); } catch (e) {} small[k] = v; }
  var small = {};
  function recall(k) { if (small[k] !== undefined) return small[k]; try { return localStorage.getItem(KEEP + k); } catch (e) { return null; } }
  function phone() { var d = recall("phone"); if (!d) { d = random(12); remember("phone", d); } return d; }

  function b64(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return btoa(s);
  }

  // Text, not JSON, in the header: that way the browser sends it straight away without asking first.
  function call(url, body, ms) {
    var stop = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (stop) stop.abort(); }, ms || 30000);
    return fetch(url, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "text/plain;charset=utf-8" }, credentials: "omit", redirect: "follow", signal: stop ? stop.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) { clearTimeout(t); return j; }, function (e) { clearTimeout(t); throw e; });
  }

  function wait(tries) { // 2s, 4s, 8s ... up to a minute, each stretched or shrunk at random so phones do not all retry together
    return Math.min(60000, 2000 * Math.pow(2, Math.min(tries, 6))) * (0.5 + Math.random());
  }

  function add(p, movie) {
    p.id = random(16); p.key = random(16); p.st = "wait"; p.tries = 0; p.next = 0;
    return (movie ? putVideo(p, movie) : put(p)).then(function (kept) {
      keepSafe();
      changed(); kick(); return { id: p.id, kept: kept };
    });
  }

  function keepSafe() { // asks the phone not to clear our storage: once per phone, and never in Firefox, which would put up a question
    if (recall("asked") || /Firefox|FxiOS/.test(navigator.userAgent)) return;
    remember("asked", "1");
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
  }

  function changed() { all().then(function (l) { listeners.forEach(function (f) { f(l, note); }); }); }

  function kick(now) {
    clearTimeout(timer);
    if (busy) return;
    if (now) return all().then(function (l) { var when = Date.now() + Math.random() * 1500; return Promise.all(l.filter(function (p) { return p.next && p.st !== "sent" && p.st !== "no"; }).map(function (p) { p.next = when; return put(p); })); }).then(function () { kick(); });
    busy = true;
    var work = function () { return step().catch(function () { return 5000; }); };
    // with two tabs open, only one of them sends
    var run = navigator.locks && navigator.locks.request ? navigator.locks.request(DB + "-send", { ifAvailable: true }, function (lock) { return lock ? work() : 4000; }) : work();
    run.then(function (ms) { busy = false; busyId = null; changed(); if (ms !== null) timer = setTimeout(kick, ms); }, function () { busy = false; timer = setTimeout(kick, 5000); });
  }

  // Asks every place the photo could be, since one sent from the wrong side may have been moved across.
  function takeBack(body) {
    var u = window.CAMERA.sendTo, l = [u.men, u.women].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    return Promise.all(l.map(function (x) { return call(x, body, 45000); })).then(function (r) { return r.filter(function (j) { return !j || j.ok !== true; })[0] || r[0]; });
  }

  // Does one thing, then says how long to wait before the next (null = nothing left to do).
  function step() {
    return all().then(function (l) {
      var todo = l.filter(function (p) { return p.st === "wait" || p.st === "removing"; });
      if (!todo.length) { note = ""; return null; }
      // of those whose turn has come, photos go before videos; if none is ready, wait for the first that will be
      var t = Date.now(), ready = todo.filter(function (p) { return (p.next || 0) - t <= 50; });
      if (!ready.length) return Math.min(60000, Math.min.apply(null, todo.map(function (p) { return p.next - t; })));
      ready.sort(function (a, b) { return (a.vid ? 1 : 0) - (b.vid ? 1 : 0) || (a.next || 0) - (b.next || 0) || a.at - b.at; });
      var p = ready[0];
      var url = window.CAMERA.sendTo[p.side];
      if (!url) { note = "off"; return 60000; }
      busyId = p.id; changed();
      var again0 = !!p.tries || !!p.began, body = function () {
        if (removing) return Promise.resolve({ a: "remove", id: p.id, key: p.key });
        return (p.vid ? film(p.id) : Promise.resolve(p.img)).then(function (buf) {
          return { a: "send", ev: p.ev, side: p.side, id: p.id, key: p.key, dev: phone(), by: p.by || "", msg: p.msg || "", at: p.at, again: again0, img: b64(buf), th: b64(p.th) };
        });
      };
      // noted before it goes, so that taking it back always asks the other end too
      var removing = p.st === "removing", mark = p.began ? Promise.resolve() : (p.began = true, put(p));
      return mark.then(function () { return body(); }).then(function (o) { return removing ? takeBack(o) : call(url, o, p.vid ? 300000 : 150000); }).then(function (r) {
        return get(p.id).then(function (q) { // it may have been removed on the phone while it was being sent
          if (!q) return 0;
          if (r && r.ok === true && r.id === p.id) {
            note = "";
            if (p.st === "removing") return drop(p.id).then(function () { return 0; });
            if (q.st === "removing") { q.next = 0; return put(q).then(function () { return 0; }); }
            q.st = "sent"; q.img = null; q.next = 0; q.sentAt = Date.now();
            return put(q).then(function () { return q.vid ? dropFilm(q.id) : 0; }).then(function () { return 0; });
          }
          if (r && r.code === "closed") { note = "closed"; q.next = Date.now() + 45000 + Math.random() * 30000; return put(q).then(function () { return 30000; }); }
          if (r && (r.code === "space" || r.code === "bad")) { q.st = "no"; q.why = r.code; return put(q).then(function () { return 0; }); }
          return again(q);
        });
      }, function () { return get(p.id).then(function (q) { return q ? again(q) : 0; }); });
    });
    function again(q) {
      q.tries = (q.tries || 0) + 1; var ms = wait(q.tries); q.next = Date.now() + ms; note = navigator.onLine === false ? "offline" : "weak";
      return put(q).then(function () { return Math.min(ms, 60000); });
    }
  }

  // Taking a photo back. If it never left the phone it simply goes; otherwise the other end is asked, until it agrees.
  function remove(id) {
    return get(id).then(function (p) {
      if (!p) return;
      var neverLeft = (p.st === "wait" && !p.began && busyId !== id) || p.st === "no";
      if (neverLeft) return drop(id);
      p.st = "removing"; p.next = 0; p.img = null; return put(p).then(function () { return p.vid ? dropFilm(id) : 0; });
    }).then(function () { changed(); kick(); });
  }
  function retry(id) { return get(id).then(function (p) { if (p) { p.st = "wait"; p.next = 0; return put(p); } }).then(function () { changed(); kick(); }); }

  window.addEventListener("online", function () { kick(true); });
  window.addEventListener("offline", function () { note = "offline"; changed(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) kick(true); });

  window.STORE = {
    start: function () { return open().then(function () { changed(); kick(true); }); },
    add: add, get: get, all: all, remove: remove, retry: retry, kick: kick,
    remember: remember, recall: recall, call: call,
    onchange: function (f) { listeners.push(f); },
    sending: function () { return busyId; },
    // false when a photo still to be sent is only in memory, so closing or reloading the page would lose it
    safe: function () { return !Object.keys(mem).some(function (k) { return mem[k].st !== "sent"; }); }
  };
})();
