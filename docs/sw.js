// Offline: la carta, las boyas y la app quedan guardadas; la situación del río se pide fresca y si no hay señal se usa la última.
const V = 'costanero-v146';
const BASE = ['./', 'index.html', 'estilo.css', 'app.js', 'manifest.webmanifest', 'icono-192.png', 'icono-512.png',
  'datos/delta.geojson', 'datos/nombres_delta.json', 'datos/rios.geojson', 'datos/boyas.json', 'datos/clubes.json', 'datos/veriles.json', 'datos/pasos_mitre.json', 'datos/referencias.json', 'datos/peligros.json', 'datos/boyas_uy.json', 'datos/mareas_uy.json', 'datos/prediccion.json', 'datos/darsenas.json', 'datos/cauces.json', 'datos/corrientes.json',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdn.jsdelivr.net/npm/leaflet-rotate@0.2.8/dist/leaflet-rotate.js'];
// cache: 'reload' → al instalar una versión nueva se baja todo de la red (no una copia vieja del navegador)
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(BASE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== 'costanero-prot').map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.hostname.endsWith('hidro.gob.ar') || u.hostname.endsWith('supabase.co')) return; // supabase: cuentas y datos protegidos los maneja la app
  if (u.hostname.endsWith('hidro.gob.ar')) return; // alturas SHN en vivo: siempre a la red, sin guardar
  const fresco = e.request.mode === 'navigate' || u.pathname.endsWith('/') || u.pathname.endsWith('index.html') || u.pathname.endsWith('.js') || u.pathname.endsWith('.css') || u.pathname.endsWith('.webmanifest') || (u.pathname.includes('/datos/') && !u.pathname.endsWith('carta.geojson') && !u.pathname.endsWith('delta.geojson') && !u.pathname.endsWith('profundidad.json')) || u.hostname.includes('open-meteo');
  if (fresco) { // red primero, cache si no hay señal
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
  } else { // cache primero (carta, app, fuentes)
    e.respondWith(caches.match(e.request).then(m => m || fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; })));
  }
});
