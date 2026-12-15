// 离线缓存：更新任何文件后把 VERSION 改大，已安装的应用才会拿到新版
const VERSION = "jizhang-v1.2.0";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/style.css",
  "./js/categories.js",
  "./js/sync.js",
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
  // 只处理同源 GET；WebDAV 同步请求是跨域的，直接走网络，不会被缓存
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  if (req.mode === "navigate") {
    // 页面：网络优先，断网用缓存
    e.respondWith(
      fetch(req).then((res) => { const c = res.clone(); caches.open(VERSION).then((x) => x.put("./index.html", c)); return res; })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }
  // 静态资源：缓存优先
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const c = res.clone(); caches.open(VERSION).then((x) => x.put(req, c)); }
      return res;
    }))
  );
});
