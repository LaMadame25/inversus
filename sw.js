/* Inversus · service worker
   Rende il sito installabile e utilizzabile anche senza rete.
   Strategia: prima la rete (così ogni aggiornamento arriva subito); se la rete non c'è o è troppo lenta
   si usa l'ultima copia salvata. Le chiamate all'archivio online (profili, classifica) non vengono toccate. */
var CACHE = 'inversus-v2';
var SHELL = ['./', './index.html', './config.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './og.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (ks) {
      return Promise.all(ks.filter(function (k) { return k !== CACHE && k.indexOf('inversus-') === 0; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function fromCache(key) {
  return caches.open(CACHE).then(function (c) { return c.match(key, { ignoreSearch: true }); });
}

/* rete per prima; se fallisce (o supera i 4 secondi) si usa la copia salvata */
function netFirst(req, key) {
  return new Promise(function (resolve) {
    var settled = false;
    var timer = setTimeout(function () {
      fromCache(key).then(function (r) { if (r && !settled) { settled = true; resolve(r); } });
    }, 4000);
    fetch(req).then(function (res) {
      clearTimeout(timer);
      if (res && res.ok && res.type === 'basic') {
        var cp = res.clone();
        caches.open(CACHE).then(function (c) { c.put(key, cp); });
      }
      if (!settled) { settled = true; resolve(res); }
    }, function () {
      clearTimeout(timer);
      fromCache(key).then(function (r) { if (!settled) { settled = true; resolve(r || Response.error()); } });
    });
  });
}

/* caratteri di Google: subito la copia salvata, e intanto si aggiorna */
function swr(req) {
  return caches.open(CACHE).then(function (c) {
    return c.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && (res.ok || res.type === 'opaque')) { c.put(req, res.clone()); }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) { return; }
  var url = new URL(req.url);
  if (url.origin === location.origin) {
    /* voto e regia devono arrivare sempre dalla rete: mai la home al loro posto, mai salvate come home */
    if (/\/(voto|regia)(\.html)?$/.test(url.pathname)) { return; }
    if (req.mode === 'navigate') {
      e.respondWith(netFirst(req, new Request('./index.html')));
    } else {
      e.respondWith(netFirst(req, req));
    }
    return;
  }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(swr(req));
  }
  /* tutto il resto (archivio online, Instagram, Maps) passa dalla rete senza che il service worker intervenga */
});
