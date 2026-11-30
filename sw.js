// ç¦»çº¿ç¼“å­˜ï¼šæ›´æ–°ä»»ä½•æ–‡ä»¶åŽæŠŠ VERSION æ”¹å¤§ï¼Œå·²å®‰è£…çš„åº”ç”¨æ‰ä¼šæ‹¿åˆ°æ–°ç‰ˆ
const VERSION = "jizhang-v1.0.1";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/style.css",
  "./js/categories.js",
  "./js/store.js",
  "./js/parse.js",
  "./js/charts.js",
  "./js/app.js",
  "./icons/icon.svg",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable.png",
];

self.addEventListener("install", (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS))));

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("jizhang-") && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  if (req.mode === "navigate") {
    // é¡µé¢ï¼šç½‘ç»œä¼˜å…ˆï¼Œæ–­ç½‘ç”¨ç¼“å­˜
    e.respondWith(
      fetch(req).then((res) => { const c = res.clone(); caches.open(VERSION).then((x) => x.put("./index.html", c)); return res; })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }
  // é™æ€èµ„æºï¼šç¼“å­˜ä¼˜å…ˆ
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const c = res.clone(); caches.open(VERSION).then((x) => x.put(req, c)); }
      return res;
    }))
  );
});
