// Lets the camera page open again when the hall internet drops. It only ever handles files inside /camera-try/.
var KEY = "camera-try-", NAME = KEY + "8";
var FILES = ["./", "style.css?v=8", "config.js?v=8", "looks.js?v=8", "store.js?v=8", "app.js?v=8", "art/arch.webp?v=1", "art/garland.webp?v=1", "art/bush.webp?v=1", "art/names.webp?v=1", "art/date-shadi.webp?v=1", "art/date-walima.webp?v=1"];
self.addEventListener("install", function (e) { e.waitUntil(caches.open(NAME).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.filter(function (n) { return n.indexOf(KEY) === 0 && n !== NAME; }).map(function (n) { return caches.delete(n); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url), base = new URL("./", self.location).pathname;
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.indexOf(base) !== 0 || u.pathname.indexOf(base + "review") === 0) return;
  var page = e.request.mode === "navigate", key = page ? new Request(base) : e.request;
  // newest copy first; the kept copy if the internet is slow or gone
  e.respondWith(caches.open(NAME).then(function (c) {
    return c.match(key).then(function (old) {
      var net = fetch(e.request).then(function (r) { if (r.ok) c.put(key, r.clone()); return r; });
      if (!old) return net;
      return Promise.race([net.catch(function () { return old; }), new Promise(function (ok) { setTimeout(function () { ok(old); }, 2500); })]);
    });
  }));
});
