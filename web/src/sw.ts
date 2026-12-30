/// <reference lib="webworker" />
/** Робота без інтернету: уся версія програми лежить у телефоні й оновлюється цілком. */
declare const self: ServiceWorkerGlobalScope;
declare const __PRECACHE__: string[];
declare const __CACHE_VERSION__: string;

const APP_CACHE = `astra-app-${__CACHE_VERSION__}`;
/** Рушій розпізнавання чеків важить кілька мегабайтів: зберігаємо після першого використання. */
const OCR_CACHE = 'astra-ocr-1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(__PRECACHE__.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => keys.filter((k) => k !== APP_CACHE && k !== OCR_CACHE))
      .then((old) => Promise.all(old.map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.includes('/ocr/')) {
    event.respondWith(cacheFirst(OCR_CACHE, request));
  } else if (request.mode === 'navigate') {
    event.respondWith(shell(request));
  } else {
    event.respondWith(cacheFirst(APP_CACHE, request));
  }
});

async function shell(request: Request): Promise<Response> {
  return (await (await caches.open(APP_CACHE)).match('./', { ignoreVary: true })) ?? fetch(request);
}

async function cacheFirst(name: string, request: Request): Promise<Response> {
  const cache = await caches.open(name);
  const saved = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok && name === OCR_CACHE) await cache.put(request, response.clone());
  return response;
}

export {};
