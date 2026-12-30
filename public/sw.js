const CACHE_VERSION = "golpoghor-v2.0.23";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const PRECACHE_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/logo.png",
  "/pwa-192x192.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      // Cache each asset individually so a single missing optional asset never aborts SW install
      await Promise.allSettled(
        PRECACHE_ASSETS.map((url) => cache.add(url))
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !key.startsWith(CACHE_VERSION))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (event.data && event.data.type === "CLEAR_CACHE") {
    caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))));
  }
});

// Push notification support (FCM / Web Push ready)
function resolveSafeSameOriginUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "/"), self.location.origin);
    if (parsed.origin !== self.location.origin) {
      return `${self.location.origin}/`;
    }
    return parsed.href;
  } catch {
    return `${self.location.origin}/`;
  }
}

self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload = {
    title: "GolpoGhor — গল্পঘর",
    body: "আপনার নতুন আপডেট এসেছে।",
    url: "/",
    tag: "golpoghor-update",
  };
  try {
    const json = event.data.json();
    payload = {
      title: json.notification?.title || json.data?.title || json.title || payload.title,
      body: json.notification?.body || json.data?.body || json.body || payload.body,
      url: json.data?.url || json.fcmOptions?.link || json.url || "/",
      tag: json.data?.tag || json.tag || payload.tag,
    };
  } catch {
    payload.body = event.data.text() || payload.body;
  }
  const safeUrl = resolveSafeSameOriginUrl(payload.url);
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/pwa-192x192.png",
      badge: "/pwa-192x192.png",
      tag: payload.tag,
      renotify: true,
      data: { url: safeUrl },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = resolveSafeSameOriginUrl(event.notification.data?.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client && client.url && resolveSafeSameOriginUrl(client.url).startsWith(self.location.origin)) {
          if (typeof client.navigate === "function") {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (!request || request.method !== "GET") return;

  const url = new URL(request.url);
  // Skip non-origin requests (Firebase Auth/Firestore/Storage APIs) and Vite dev internals
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/@") || url.pathname.startsWith("/api/")) return;

  // Navigation requests: Network-first with cached shell fallback
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match("/index.html").then((res) => res || caches.match("/")))
    );
    return;
  }

  // App code (JS/CSS): Network-first so installed PWAs pick up new releases promptly
  const isCodeAsset =
    request.destination === "script" ||
    request.destination === "style" ||
    /\.(?:js|mjs|css)$/i.test(url.pathname);

  if (isCodeAsset) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Images/icons/other static assets: Stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => null);

      return cached || networkFetch;
    })
  );
});
