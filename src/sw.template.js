// Service worker TEMPLATE. scripts/stamp-sw.mjs replaces "__BUILD__" with the
// commit sha and writes public/sw.js on every build — don't edit public/sw.js
// (it's gitignored). Every deploy changes these bytes, which is what makes
// browsers pick up a new worker.
const BUILD = "__BUILD__";
const PREFIX = "bd-";
const STATIC_CACHE = `${PREFIX}static-${BUILD}`;
// Hashed build chunks live in their own cache, capped so a long-lived
// install doesn't pile up chunks it will never request again.
const ASSET_CACHE = `${PREFIX}assets-${BUILD}`;
const MAX_ASSET_ENTRIES = 200;
const OFFLINE_URL = "/offline.html";

const PRECACHE_URLS = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png", "/favicon.ico"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

// Cache Storage is shared across the origin — only delete our own (bd-*)
// caches from previous builds. Safe to skipWaiting/claim: we never cache
// HTML or API data, only hashed assets and icons, wiped per build.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(PREFIX) && key !== STATIC_CACHE && key !== ASSET_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Navigations (HTML documents) are intentionally network-only, never cached.
// This app forces Cache-Control: no-store on HTML routes to work around a
// Telegram Desktop WebView bug that serves stale pages (see next.config.mjs)
// — caching navigations here would reintroduce that exact bug. We only fall
// back to a static offline page when the network request fails outright.
async function handleNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(STATIC_CACHE);
    return (await cache.match(OFFLINE_URL)) ?? Response.error();
  }
}

// Drops the oldest entries (Cache keys come back in insertion order) once the
// cache grows past `max`.
async function trimCache(cache, max) {
  const keys = await cache.keys();
  const excess = keys.length - max;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}

// Hashed Next.js build assets and local images are immutable — safe to
// cache-first. The cache is per build, so old deploys' assets go with it.
async function handleStaticAsset(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok) {
    // Caching is best-effort — a failed write (e.g. QuotaExceededError) must
    // not fail a request the network already answered.
    try {
      await cache.put(request, response.clone());
      trimCache(cache, MAX_ASSET_ENTRIES).catch(() => {});
    } catch {
      // ignore
    }
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API responses — always fresh, subscription/wallet data included.
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(handleStaticAsset(request));
  }
});

// ── Push notifications (like CeyFi's) ──────────────────────────────────────
// The backend sends { id, kind, category, title, body, url, tag }. `url` is an
// app path; anything else falls back to the dashboard, so a push can only
// ever open this app.
const openUrl = (data) => {
  try {
    const url = new URL(data && data.url ? data.url : "/dashboard", self.location.origin);
    return url.origin === self.location.origin
      ? url.pathname + url.search + url.hash
      : "/dashboard";
  } catch {
    return "/dashboard";
  }
};

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    Promise.all([
      // Always shown: browsers require a visible notification for every push
      // (Safari revokes push otherwise).
      self.registration.showNotification(data.title || "Bitcoin Deepa", {
        body: data.body || "",
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        tag: data.tag || undefined,
        renotify: !!data.tag,
        data: { url: openUrl(data), kind: data.kind || null },
      }),
      // An open app refreshes its data at once instead of waiting for its next poll.
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((list) =>
          list.forEach((c) => c.postMessage({ type: "push", kind: data.kind || null }))
        ),
    ])
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/dashboard";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const client = list.find((c) => new URL(c.url).origin === self.location.origin);
      if (client) {
        // Navigate the running app (keeps it signed in and its state).
        return client
          .focus()
          .then((focused) => (focused || client).navigate(url).catch(() => undefined));
      }
      return self.clients.openWindow(url);
    })
  );
});

// The push service rotated the subscription. Resubscribe with the same key;
// the app uploads the new endpoint on its next start (the worker has no
// session to call the API with).
self.addEventListener("pushsubscriptionchange", (event) => {
  const options = event.oldSubscription && event.oldSubscription.options;
  if (!options || !options.applicationServerKey) return;
  event.waitUntil(
    self.registration.pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey: options.applicationServerKey })
      .catch(() => {})
  );
});
