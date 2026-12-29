// Service worker de Soulnet (CLAUDE.md, "Archivos: URLs firmadas que viajan con los datos").
// Guarda en Cache Storage las imágenes y las fuentes del almacenamiento con una clave sin la firma (origen + ruta,
// por ejemplo …/images/<id>), así no las vuelve a bajar aunque cambie la firma. Un archivo nunca cambia: cada uno tiene
// su propia clave en el almacenamiento.
// - Si tiene el archivo, responde desde su caché sin usar la red. Si no, lo pide con la URL firmada en modo "cors" y lo
//   guarda solo si la respuesta es correcta (nunca guarda un error). Si la firma venció, devuelve el error tal cual: la
//   renovación la hace la página.
// - Guarda hasta 150 MB; al pasarse, borra lo guardado hace más tiempo.
// - Los videos no pasan por acá (el navegador los pide de a pedazos): usan el caché normal del navegador.
// - Si cambia la forma de guardar, se cambia el nombre del caché y el anterior se borra al activarse el nuevo.
// - No toma el control de las páginas ya abiertas: la primera vez, los archivos de esa carga van por la red.

const CACHE = 'soulnet-archivos-v1';
const MAX_BYTES = 150 * 1024 * 1024;
// Ruta de un objeto del almacenamiento: (/<bucket>)/images/<id> o /fonts/<id>
const PATH = /\/(images|fonts)\/[A-Za-z0-9]+$/;
// Encabezados propios con los que se guarda cada respuesta (para saber su tamaño y cuándo se guardó)
const H_SIZE = 'x-soulnet-size';
const H_SAVED = 'x-soulnet-saved';

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('soulnet-archivos-') && k !== CACHE).map((k) => caches.delete(k)))));
});

// Solo los GET de archivos del almacenamiento con URL firmada.
function isStored(req) {
  if (req.method !== 'GET') return false;
  const u = new URL(req.url);
  return u.searchParams.has('X-Amz-Signature') && PATH.test(u.pathname);
}

// Al cerrar sesión, la página pide borrar lo guardado.
self.addEventListener('message', (e) => {
  if (e.data !== 'clear') return;
  e.waitUntil(caches.delete(CACHE).then(() => { index = null; if (e.ports[0]) e.ports[0].postMessage('ok'); }));
});

self.addEventListener('fetch', (e) => {
  if (!isStored(e.request)) return;
  e.respondWith(serve(e.request));
});

async function serve(req) {
  const u = new URL(req.url);
  const key = u.origin + u.pathname; // sin la firma
  const cache = await caches.open(CACHE);
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
  if (res.ok && res.status === 200) {
    // se guarda en segundo plano; la página recibe la respuesta enseguida
    save(cache, key, res.clone()).catch(() => {});
  }
  return res;
}

// Índice de lo guardado (clave → { size, saved }), armado la primera vez que hace falta.
let index = null;
async function loadIndex(cache) {
  if (index) return index;
  index = new Map();
  for (const r of await cache.keys()) {
    const m = await cache.match(r);
    if (!m) continue;
    index.set(r.url, { size: Number(m.headers.get(H_SIZE)) || 0, saved: Number(m.headers.get(H_SAVED)) || 0 });
  }
  return index;
}

async function save(cache, key, res) {
  const body = await res.blob();
  const headers = new Headers(res.headers);
  const saved = Date.now();
  headers.set(H_SIZE, String(body.size));
  headers.set(H_SAVED, String(saved));
  await cache.put(key, new Response(body, { status: 200, statusText: res.statusText, headers }));
  const idx = await loadIndex(cache);
  idx.set(key, { size: body.size, saved });
  // si se pasa de 150 MB, se borra lo guardado hace más tiempo
  let total = 0;
  for (const v of idx.values()) total += v.size;
  if (total <= MAX_BYTES) return;
  const old = [...idx.entries()].sort((a, b) => a[1].saved - b[1].saved);
  for (const [k, v] of old) {
    if (total <= MAX_BYTES) break;
    if (k === key) continue;
    await cache.delete(k);
    idx.delete(k);
    total -= v.size;
  }
}
