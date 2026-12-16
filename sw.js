// İnternet yokken de açılsın: önce ağ, cevap gelmezse son kaydedilen kopya. Bildirimleri de bu dosya gösterir.
const CACHE = "yapilacaklar-1";
const FILES = ["./", "sync.js", "araclar.js", "manifest.webmanifest", "icons/icon-192.png"];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("yapilacaklar-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function answer(req) {
  const cache = await caches.open(CACHE);
  const page = req.mode === "navigate", key = page ? "./" : req;
  const saved = await cache.match(key, { ignoreSearch: true });
  // Sayfa açılışında eski bir kopya kalmasın diye sunucuya her seferinde sorulur
  const net = fetch(page ? req.url : req, { cache: "no-cache" }).then((res) => {
    if (res.ok && (!page || new URL(req.url).pathname.replace(/index\.html$/, "") === new URL("./", self.registration.scope).pathname)) cache.put(key, res.clone());
    return res;
  });
  if (!saved) return net;
  net.catch(() => {});
  return Promise.race([net.catch(() => saved), new Promise((ok) => setTimeout(() => ok(saved.clone()), 4000))]);
}
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(answer(e.request));
});

self.addEventListener("push", (e) => {
  let d = {}; try { d = e.data.json(); } catch (err) {}
  e.waitUntil(self.registration.showNotification(d.title || "Yapılacaklar", {
    body: d.body || "Bugünün listesine bak.", icon: "icons/icon-192.png", tag: "gunluk", lang: "tr",
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((all) => (all.length ? all[0].focus() : self.clients.openWindow("./"))));
});
