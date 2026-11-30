/**
 * Sage service worker (architecture 05 section 9). Caches the static shell only: build assets
 * under /_next/static (content-hashed, so never stale), the app icons and the offline page.
 * Private data never enters the cache: API calls and pages always go to the network, and a page
 * that cannot load while offline shows the offline page instead. Bump VERSION to drop old caches.
 * Push shows the title a notification carries and a click opens its in-app path.
 */
const VERSION = "sage-shell-v1";
const OFFLINE_PAGE = "/offline.html";
const PRECACHE = [OFFLINE_PAGE, "/icons/icon-192.png", "/icons/icon-512.png"];
const { location: home, clients } = self;

/** Only same-origin GETs of public, content-addressed files are ever cached. */
function isShellAsset(url) {
  const { origin, pathname } = url;
  return (
    origin === home.origin &&
    (pathname.startsWith("/_next/static/") || pathname.startsWith("/icons/"))
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))),
      )
      .then(() => clients.claim()),
  );
});

async function fromCacheOrNetwork(request) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(request);
  if (cached !== undefined) return cached;
  const response = await fetch(request);
  const { ok, type } = response;
  if (ok && type === "basic") await cache.put(request, response.clone());
  return response;
}

async function pageOrOffline(request) {
  try {
    return await fetch(request);
  } catch {
    const offline = await caches.match(OFFLINE_PAGE);
    return offline ?? Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { method, url: href, mode } = request;
  if (method !== "GET") return;
  const url = new URL(href);
  if (mode === "navigate") {
    event.respondWith(pageOrOffline(request));
    return;
  }
  if (isShellAsset(url)) event.respondWith(fromCacheOrNetwork(request));
});

/** A push carries a short public title and an in-app path only (NTF-5); anything else is dropped. */
function pushMessage(data) {
  try {
    const { title, url } = data.json();
    const isPath = typeof url === "string" && url.startsWith("/") && !url.startsWith("//");
    if (typeof title !== "string" || title === "") return null;
    return { title: title.slice(0, 120), url: isPath ? url : "/notifications" };
  } catch {
    return null;
  }
}

self.addEventListener("push", (event) => {
  const { data } = event;
  const message = data === null ? null : pushMessage(data);
  const { title, url } = message ?? { title: "Sage", url: "/notifications" };
  event.waitUntil(
    self.registration.showNotification(title, {
      icon: "/icons/icon-192.png",
      data: { url },
    }),
  );
});

async function openPath(path) {
  const target = new URL(path, home.origin).href;
  const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
  const [existing] = windows;
  if (existing === undefined) return clients.openWindow(target);
  await existing.focus();
  return existing.navigate(target);
}

self.addEventListener("notificationclick", (event) => {
  const { notification } = event;
  notification.close();
  const { url } = notification.data ?? {};
  event.waitUntil(openPath(typeof url === "string" ? url : "/notifications"));
});
