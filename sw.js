// Service worker minimal: pagina se poate instala pe telefon si se deschide si fara semnal
// (din cache), iar cand e internet ia mereu versiunea noua (network-first).
const CACHE = "thermo-v1";
const FILES = ["./", "index.html", "thermostat-ui.js", "mqtt.min.js", "manifest.webmanifest", "icon.svg"];

self.addEventListener("install", (e) => {
  // fara cache (ex. mod privat) pagina merge oricum, doar nu se deschide fara semnal
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}); return r; })
      .catch(() => caches.match(e.request))
  );
});
