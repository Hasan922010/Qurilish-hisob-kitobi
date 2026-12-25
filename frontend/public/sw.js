const CACHE_NAME = "binohisob-v3";
const SHELL_ASSETS = ["/", "/manifest.webmanifest", "/favicon.svg", "/logo.svg", "/icon-192.png", "/icon-512.png"];
const MAX_ASSET_ENTRIES = 60;

async function trimAssetCache(cache) {
  const keys = await cache.keys();
  const assetKeys = keys.filter((k) => new URL(k.url).pathname.startsWith("/assets/"));
  if (assetKeys.length > MAX_ASSET_ENTRIES) {
    await Promise.all(assetKeys.slice(0, assetKeys.length - MAX_ASSET_ENTRIES).map((k) => cache.delete(k)));
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws/")) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && (url.pathname.startsWith("/assets/") || SHELL_ASSETS.includes(url.pathname))) {
          const copy = res.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(req, copy).then(() => trimAssetCache(cache)))
            .catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
