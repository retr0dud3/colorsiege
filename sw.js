'use strict';
/* ColorSiege service worker (GDD v2.3 step 9) — cache-first για τα δικά μας assets, offline fallback.
   Το Firebase leaderboard απλώς αποτυγχάνει ήπια offline (το game έχει ήδη local fallback). */
// ΠΡΟΣΟΧΗ: bump το όνομα cache σε ΚΑΘΕ release (ίδιο με το ?v= στο index.html) —
// αλλιώς τα παλιά cache μένουν και τα τηλέφωνα τρέχουν stale/mixed build forever.
const CACHE = 'colorsiege-v3.11';
const ASSETS = [
  './',
  'index.html',
  'css/style.css',
  'js/config.js', 'js/audio.js', 'js/entities.js', 'js/grid.js', 'js/mobile.js',
  'js/save.js', 'js/leaderboard.js', 'js/perks.js', 'js/ads.js', 'js/game.js',
  'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Firebase/gstatic → network only (offline = ήπια αποτυχία στο leaderboard)
  if (url.origin !== location.origin) return;
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(e.request).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return res;
      }).catch(() => {
        // navigation offline → index.html από cache
        if (e.request.mode === 'navigate') return caches.match('index.html');
        return Response.error();
      });
    })
  );
});
