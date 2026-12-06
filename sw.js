// Fonctionnement hors ligne : l'app, les pictogrammes déjà vus et le modèle de suivi de tête restent en cache.
const VERSION = 'voixlibre-v2';
const SHELL = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest',
  'js/app.js', 'js/data.js', 'js/grammar.js', 'js/predictor.js', 'js/context.js', 'js/head.js', 'js/ai.js', 'js/progress.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];
const RUNTIME = 'voixlibre-runtime';
// Ressources externes gardées en cache après le premier chargement.
const CACHEABLE = ['static.arasaac.org', 'cdn.jsdelivr.net', 'storage.googleapis.com', 'esm.sh'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== RUNTIME).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // L'app elle-même : réseau d'abord (mises à jour), cache si hors ligne.
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r ?? caches.match('index.html'))));
    return;
  }

  // Recherche de pictogrammes : réseau d'abord, cache en secours.
  if (url.hostname === 'api.arasaac.org') {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(RUNTIME).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req)));
    return;
  }

  // Images, bibliothèques et modèle : cache d'abord.
  if (CACHEABLE.includes(url.hostname)) {
    e.respondWith(caches.match(req).then((hit) => hit ?? fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(RUNTIME).then((c) => c.put(req, copy)); }
      return res;
    })));
  }
  // Le reste (API Claude) passe directement au réseau.
});
