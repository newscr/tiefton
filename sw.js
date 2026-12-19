/* Tiefton: Kopie der Seite für die Arbeit ohne Verbindung (Vorbild: SymChange net habitat).
   Hält die Seite, ihr Programm und die Symbole auf dem Gerät, damit sie überall startet.
   Liegt die Seite unter derselben Adresse wie andere Seiten (etwa SymChange bird capture), berührt sie nur
   Zwischenspeicher, deren Name mit tiefton- beginnt. Aufnahmen gehen nie durch diese Datei. */
'use strict';

const CACHE = 'tiefton-v1.1.0';
const SHELL = ['./', 'index.html', 'app.js', 'rec-worklet.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

function keyFor(u) { const x = new URL(u, self.location.href); return x.origin + x.pathname; }

/* Safari öffnet keine Seite aus einer gespeicherten Antwort, die über eine Umleitung kam: ohne diese Marke neu bauen */
async function clean(res) {
  if (!res.redirected) return res;
  const body = await res.blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}
async function fetchFresh(key) {
  const res = await fetch(new Request(key, { cache: 'no-cache' }));
  if (!res || !res.ok || res.type !== 'basic') return res;
  return clean(res);
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map(async u => {
      try { const key = keyFor(u), res = await fetchFresh(key); if (res && res.ok) await cache.put(key, res); }
      catch (e) { /* eine fehlende Datei darf die Einrichtung nicht aufhalten */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith('tiefton-') && n !== CACHE).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const key = url.origin + url.pathname;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(key);
    const refresh = fetchFresh(key)
      .then(async res => { if (res && res.ok && res.type !== 'opaque') await cache.put(key, res.clone()); return res; })
      .catch(() => null);
    /* sofort vom Gerät antworten, eine neuere Fassung im Hintergrund für den nächsten Start holen */
    if (hit) { event.waitUntil(refresh); return hit; }
    const res = await refresh;
    if (res) return res;
    if (req.mode === 'navigate') {
      const page = (await cache.match(keyFor('index.html'))) || (await cache.match(keyFor('./')));
      if (page) return page;
    }
    return new Response('Keine Verbindung, und diese Datei liegt noch nicht auf dem Gerät.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  })());
});
