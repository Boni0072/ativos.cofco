const CACHE_NAME = "obra360-shell-v1";
const PRECACHE_URLS = ["/", "/cofco.png", "/pwa-192.png", "/pwa-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const pageResponse = await fetch("/");
      if (!pageResponse.ok) {
        throw new Error("Não foi possível carregar a página inicial para o cache.");
      }

      const pageHtml = await pageResponse.clone().text();
      const assets = new Set(PRECACHE_URLS);
      for (const match of pageHtml.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
        const assetUrl = new URL(match[1], self.location.origin);
        if (
          assetUrl.origin === self.location.origin &&
          assetUrl.pathname.startsWith("/assets/")
        ) {
          assets.add(assetUrl.href);
        }
      }

      const cache = await caches.open(CACHE_NAME);
      await cache.put("/", pageResponse);
      await Promise.all(
        [...assets]
          .filter((assetUrl) => assetUrl !== "/")
          .map(async (assetUrl) => {
            const response = await fetch(assetUrl);
            if (!response.ok) {
              throw new Error(`Não foi possível armazenar ${assetUrl} offline.`);
            }
            await cache.put(assetUrl, response);
          }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter(
              (cacheName) =>
                cacheName.startsWith("obra360-shell-") &&
                cacheName !== CACHE_NAME,
            )
            .map((cacheName) => caches.delete(cacheName)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch (error) {
    console.error("Mensagem push inválida.", error);
    return;
  }

  const data = payload.data ?? payload;
  const notification = payload.notification ?? {};
  const title = data.title ?? notification.title ?? "Obra360";
  const body = data.body ?? notification.body ?? "";
  const targetUrl = new URL(data.url ?? "/notifications", self.location.origin);
  const url =
    targetUrl.origin === self.location.origin
      ? targetUrl.href
      : new URL("/notifications", self.location.origin).href;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/pwa-192.png",
      badge: "/pwa-192.png",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url;
  const url = new URL(targetUrl ?? "/notifications", self.location.origin);
  const safeUrl =
    url.origin === self.location.origin
      ? url.href
      : new URL("/notifications", self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(
      async (clients) => {
        for (const client of clients) {
          if (client.url.startsWith(self.location.origin) && "focus" in client) {
            await client.navigate(safeUrl);
            return client.focus();
          }
        }
        return self.clients.openWindow(safeUrl);
      },
    ),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/")
  ) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put("/", response.clone());
          }
          return response;
        })
        .catch(async () => {
          const cachedPage = await caches.match("/");
          return (
            cachedPage ??
            new Response("O sistema está indisponível offline.", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            })
          );
        }),
    );
    return;
  }

  if (
    !url.pathname.startsWith("/assets/") &&
    !/\.(?:png|svg|ico|woff2?)$/i.test(url.pathname)
  ) {
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (cachedResponse) =>
        cachedResponse ??
        fetch(request).then(async (response) => {
          if (response.ok) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(request, response.clone());
          }
          return response;
        }),
    ),
  );
});
