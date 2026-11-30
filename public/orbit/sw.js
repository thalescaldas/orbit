const cacheName = "astromelya-orbit-v7";
const shell = ["/orbit", "/orbit/orbit.css", "/orbit/orbit.js", "/orbit/icon.svg", "/orbit/enchiridion.svg", "/orbit/manifest.webmanifest"];
const assets = new Set(shell);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith("astromelya-orbit-") && key !== cacheName)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !assets.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(request);
      if (response.ok && !url.search) {
        try { await cache.put(url.pathname, response.clone()); } catch { /* Rede disponível. */ }
      }
      return response;
    } catch {
      return (await cache.match(url.pathname)) ?? Response.error();
    }
  })());
});
