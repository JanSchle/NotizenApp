// Service Worker: hält die Oberfläche offline verfügbar.
// API-Antworten werden NICHT im Service Worker gespeichert; die App puffert ihre Daten selbst.
const CACHE = 'aufgaben-shell-v2';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon.svg', '/logo.svg'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Gebaute Dateien haben einen Hash im Namen: zuerst aus dem Cache
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(e.request).then(
        (hit) =>
          hit ||
          fetch(e.request).then((res) => {
            if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
            return res;
          }),
      ),
    );
    return;
  }

  // Seiten und übrige Dateien: zuerst Netz (für Updates), sonst Cache
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const kopie = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request.mode === 'navigate' ? '/' : e.request, kopie));
        }
        return res;
      })
      .catch(() => caches.match(e.request.mode === 'navigate' ? '/' : e.request).then((hit) => hit || Response.error())),
  );
});

// ---------- Push-Mitteilungen ----------
// Die Push-Nachricht ist leer (keine Verschlüsselung nach RFC 8291 nötig). Den Inhalt (nur Zahlen) holt
// der Service Worker über die eigene Verbindung der App mit dem Sitzungs-Cookie. Ohne Sitzung
// (abgemeldet, offline) zeigt er eine allgemeine Mitteilung; Safari verlangt zu jedem Push eine.

const ALLGEMEIN = { titel: 'Aufgaben', text: 'Neues für dich', url: '/#/heute' };

async function pushInhalt() {
  try {
    const res = await fetch('/api/push/inhalt', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return ALLGEMEIN;
    const d = await res.json();
    if (!d || typeof d.text !== 'string' || !d.text) return ALLGEMEIN;
    const url = typeof d.url === 'string' && d.url.startsWith('/') && !d.url.startsWith('//') ? d.url : ALLGEMEIN.url;
    return { titel: typeof d.titel === 'string' && d.titel ? d.titel : ALLGEMEIN.titel, text: d.text, url };
  } catch {
    return ALLGEMEIN;
  }
}

self.addEventListener('push', (e) => {
  e.waitUntil(
    pushInhalt().then((n) =>
      self.registration.showNotification(n.titel, {
        body: n.text,
        tag: 'aufgaben',
        renotify: true,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        data: { url: n.url },
      }),
    ),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const roh = (e.notification.data && e.notification.data.url) || ALLGEMEIN.url;
  const ziel = new URL(roh, self.location.origin);
  const url = ziel.origin === self.location.origin ? ziel.href : new URL(ALLGEMEIN.url, self.location.origin).href;
  e.waitUntil(
    (async () => {
      const fenster = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const app = fenster.find((c) => new URL(c.url).origin === self.location.origin);
      if (app) {
        await app.focus();
        if ('navigate' in app) await app.navigate(url).catch(() => undefined);
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});

// Der Browser hat das Abo erneuert (selten): neues Abo melden, altes löschen
self.addEventListener('pushsubscriptionchange', (e) => {
  const kopf = { 'Content-Type': 'application/json', 'X-Aufgaben': '1' };
  e.waitUntil(
    (async () => {
      if (e.oldSubscription)
        await fetch('/api/push/abo', { method: 'DELETE', credentials: 'same-origin', headers: kopf, body: JSON.stringify({ endpoint: e.oldSubscription.endpoint }) }).catch(() => undefined);
      if (e.newSubscription)
        await fetch('/api/push/abo', { method: 'POST', credentials: 'same-origin', headers: kopf, body: JSON.stringify({ endpoint: e.newSubscription.endpoint, geraet: 'erneuert' }) }).catch(() => undefined);
    })(),
  );
});
