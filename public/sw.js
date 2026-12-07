// Versioned service worker (installable app; ARCHITECTURE_V2_INTEGRITY §8). It caches the
// app shell so the site opens offline, and NEVER reloads an open tab by itself — the new
// version is picked up only when the founder reloads (UI-95). Same-origin only: it never
// intercepts Google / Anthropic / font requests.
const CACHE = "gtm-shell-v1";
const SHELL = ["/"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // cross-origin stays on the network
  // The operator status flag (GC-I2, BP-09b) is never answered from a cache: the browser
  // fetches it from the network (cache "no-store"), and a missing or unreachable file stops
  // sending (fail closed) instead of an old cached "on".
  if (url.pathname === "/status.json") return;

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match("/", { ignoreSearch: true }));
    }),
  );
});
