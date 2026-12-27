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

// D273: Google access follows the founder from page to page in this worker's memory. Only this
// variable ever holds it: never a cache, a database or storage (GC-G4). See auth/token-holder.ts.
let held = { signin: null, gmail: null };
const live = (t) => (t && t.expiresAtMs > Date.now() ? t : null);

self.addEventListener("message", (event) => {
  if (event.origin !== self.location.origin) return;
  const type = event.data && event.data.type;
  if (type === "gtm-token-put") held = { signin: live(event.data.tokens.signin), gmail: live(event.data.tokens.gmail) };
  else if (type === "gtm-token-clear") held = { signin: null, gmail: null };
  else if (type === "gtm-token-get") {
    held = { signin: live(held.signin), gmail: live(held.gmail) };
    event.ports[0].postMessage(held);
  }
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

  const isStatic = url.pathname.startsWith("/_next/static/"); // hashed file names: never change
  const store = (res) => {
    // Only good answers are kept; a 404/500 during a deploy switch must not stick.
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
    }
    return res;
  };

  event.respondWith(
    isStatic
      ? caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then(store))
      : // Pages and other files: network first, so a reload after a deploy shows the new
        // version; the cache answers only when the network does not (offline).
        fetch(req)
          .then(store)
          .catch((err) =>
            caches
              .match(req, { ignoreSearch: true })
              .then((hit) => hit || (req.mode === "navigate" ? caches.match("/", { ignoreSearch: true }) : undefined))
              .then((hit) => {
                if (hit) return hit;
                throw err; // not a page we have: fail as a network error, never HTML for a script
              }),
          ),
  );
});
