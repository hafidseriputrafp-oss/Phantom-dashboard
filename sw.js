/*
 * Service worker PHANTOM: hanya menyimpan file statis situs ini (HTML/CSS/JS/ikon/manifest).
 * Request ke Ubidots, CDN, dan stream kamera (beda origin) tidak pernah lewat cache ini.
 */
const CACHE = "phantom-20261137";
const STATIS = /\.(html|css|js|json|png|svg|ico)$/;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function jaringanDulu(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const lama = await cache.match(req, { ignoreSearch: true });
    if (lama) return lama;
    throw err;
  }
}

async function cacheDulu(req) {
  const cache = await caches.open(CACHE);
  const ada = await cache.match(req);
  if (ada) return ada;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const halaman = req.mode === "navigate" || url.pathname.endsWith("/");
  if (!halaman && !STATIS.test(url.pathname)) return;
  if (!halaman && url.searchParams.has("v")) {
    e.respondWith(cacheDulu(req));
    return;
  }
  e.respondWith(jaringanDulu(req));
});
