// Push upozornění (načítá se do service workeru přes workbox importScripts).
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data && event.data.text() }; }
  const title = d.title || "Meteo Chalupa";
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || "",
    tag: d.tag || "meteo",
    renotify: true,
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    lang: "cs",
    data: { url: d.url || self.registration.scope },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope) && "focus" in c) {
        // upozornění jiné stanice: otevřená appka se na ni přepne
        if (url.includes("?stanice=")) c.postMessage({ type: "station", slug: new URL(url).searchParams.get("stanice") });
        return c.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});
