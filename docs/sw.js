// Service worker: permite instalar la app y abrir la pantalla aunque no haya red.
// La API (/api/...) y los archivos adjuntos NUNCA se guardan en caché.
const V = 'agenda-v2';
const BASE = ['./', 'index.html', 'style.css', 'app.js', 'alarmas.js', 'manifest.webmanifest', 'icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Primero la red (así siempre llegan las versiones nuevas); si no hay red, lo guardado
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || /\/api\//.test(u.pathname)) return;
  e.respondWith(
    fetch(r).then(res => {
      if (res.ok && res.type === 'basic') { const copia = res.clone(); caches.open(V).then(c => c.put(r, copia)); }
      return res;
    }).catch(() => caches.match(r).then(m => m || caches.match('index.html')))
  );
});

// Al tocar una notificación de alarma se abre (o se trae al frente) la app
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => 'focus' in x);
    return c ? c.focus() : self.clients.openWindow('./');
  }));
});

// Notificación push del servidor (avisos de eventos con la app cerrada). Si la app está abierta y a la vista,
// ya avisa ella misma con sonido y no se duplica (salvo la notificación de prueba).
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (d.tag !== 'prueba' && cs.some(c => c.visibilityState === 'visible')) return;
    await self.registration.showNotification(d.titulo || 'Mi Agenda', {
      body: d.cuerpo || '', tag: d.tag || 'agenda', renotify: true, requireInteraction: true,
      vibrate: [300, 150, 300, 150, 300], icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
    });
  })());
});
