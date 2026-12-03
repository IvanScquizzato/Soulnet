// Archivos del servidor (CLAUDE.md, "Archivos: URLs firmadas que viajan con los datos").
// Las respuestas nombran los archivos por su id y traen sus URLs firmadas aparte, en `files` (id → { url, expiresAt }).
// Acá se guardan esas URLs y se renuevan:
// - antes de usar una que vence en menos de 1 h, se renueva (todas las que están por vencer, en un solo pedido);
// - si una carga falla igual, se pide la URL nueva y se reintenta una vez; si vuelve a fallar, se ve como un archivo que
//   falta (recuadro gris).
// Dentro de la aplicación, un archivo del servidor se nombra con una referencia "file:<id>" (en `assets` y `media`), así
// convive con las imágenes locales (data: y blob:) que todavía no se subieron. Al dibujar, src() la pasa a su URL.
import { useSyncExternalStore } from 'react';

const REF = 'file:';
const HOUR = 3600 * 1000;
const MAX_IDS = 100; // POST /files/urls acepta hasta 100 ids

export const ref = (id) => (typeof id === 'string' && id ? REF + id : null);
export const idOfRef = (v) => (typeof v === 'string' && v.startsWith(REF) ? v.slice(REF.length) : null);
// Un mapa de ids (por ejemplo `images` de una versión: a1 → id) a referencias.
export const refsOf = (m) => Object.fromEntries(Object.entries(m || {}).map(([k, id]) => [k, ref(id)]));

const urls = new Map(); // id → { url, exp }
const missing = new Set(); // no se pudieron conseguir (o no se pueden ver): recuadro gris
const retried = new Map(); // id → la URL que falló una vez

// ---------- avisar cuando cambian (para volver a dibujar) ----------
let ver = 0;
const subs = new Set();
const bump = () => { ver++; for (const f of subs) f(); };
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const filesVersion = () => ver;
export const useFiles = () => useSyncExternalStore(subscribe, filesVersion, filesVersion);

// Guarda las URLs que llegaron en una respuesta.
export function absorb(map) {
  if (!map || typeof map !== 'object') return;
  let changed = false;
  for (const [id, v] of Object.entries(map)) {
    if (!v || typeof v.url !== 'string') continue;
    const cur = urls.get(id);
    if (cur && cur.url === v.url) continue;
    urls.set(id, { url: v.url, exp: Date.parse(v.expiresAt) || 0 });
    missing.delete(id);
    changed = true;
  }
  if (changed) bump();
}

// Al cerrar sesión: las URLs firmadas pueden ser de archivos que solo veía ese usuario.
export function clear() {
  urls.clear();
  missing.clear();
  retried.clear();
  bump();
}

// ---------- renovar ----------
let renewFn = null; // (ids) → { files }; lo da api.js (así este módulo no depende de él)
export const configure = (o) => { renewFn = o.renew; };

const renewing = new Map(); // id → promesa del pedido que lo trae
let batch = null;
function renew(id) {
  if (renewing.has(id)) return renewing.get(id);
  if (!batch) {
    const ids = new Set();
    // se juntan en un solo pedido las que se piden en el mismo momento
    const p = new Promise((r) => setTimeout(r, 0)).then(() => { batch = null; return send([...ids]); });
    batch = { ids, p };
  }
  batch.ids.add(id);
  renewing.set(id, batch.p);
  return batch.p;
}
async function send(ids) {
  for (let i = 0; i < ids.length; i += MAX_IDS) {
    const chunk = ids.slice(i, i + MAX_IDS);
    try {
      const r = await renewFn(chunk);
      absorb(r && r.files);
      // los que no vinieron no se pueden ver (o no existen)
      const got = (r && r.files) || {};
      let gone = false;
      for (const id of chunk) if (!got[id] && !missing.has(id)) { missing.add(id); gone = true; }
      if (gone) bump();
    } catch {
      // sin conexión: se vuelve a intentar la próxima vez que se use
    } finally {
      for (const id of chunk) renewing.delete(id);
    }
  }
}

// La URL fresca de un archivo (para lo que no se dibuja con src(), como las fuentes). null si no se puede conseguir.
export async function fresh(id) {
  const e = urls.get(id);
  if (!e || e.exp - Date.now() < HOUR) await renew(id);
  return missing.has(id) ? null : (urls.get(id) || {}).url || null;
}

// Una carga falló: se pide la URL nueva y se reintenta una vez (al volver a dibujar con ella).
// Devuelve una promesa que se cumple cuando ya se sabe la URL nueva.
export function failed(id, url) {
  const e = urls.get(id);
  if (!e || e.url !== url || missing.has(id)) return Promise.resolve(); // ya cambió, o ya se dio por perdido
  if (retried.has(id)) { missing.add(id); bump(); return Promise.resolve(); }
  retried.set(id, url);
  return renew(id).then(() => {
    const n = urls.get(id);
    // si la URL no cambió, reintentar con la misma no sirve
    if (!n || n.url === url) { missing.add(id); bump(); }
  });
}

// Las imágenes que se dibujan como fondo de CSS no avisan si fallan: se prueban una vez con un Image().
const probed = new Set();
function probe(id, url) {
  if (probed.has(url) || typeof Image === 'undefined') return;
  probed.add(url);
  const im = new Image();
  im.onerror = () => failed(id, url);
  im.src = url;
}

// Lo que se dibuja: una referencia "file:<id>" pasa a su URL firmada (o null mientras se consigue, o si falta);
// cualquier otra cosa (data:, blob:) queda igual. `img`: es una imagen (se prueba si carga).
export function src(v, img = false) {
  const id = idOfRef(v);
  if (!id) return v || null;
  if (missing.has(id)) return null;
  const e = urls.get(id);
  if (!e) { renew(id); return null; }
  if (e.exp - Date.now() < HOUR) renew(id);
  if (img) probe(id, e.url);
  return e.url;
}

// Un mapa de imágenes (a1 → referencia o URL) con sus URLs para dibujar.
export function resolveAssets(assets) {
  if (!assets) return assets;
  let any = false;
  for (const v of Object.values(assets)) if (idOfRef(v)) { any = true; break; }
  if (!any) return assets;
  return Object.fromEntries(Object.entries(assets).map(([k, v]) => [k, src(v, true)]));
}
