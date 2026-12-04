// Caché de versiones de estilo (CLAUDE.md, "Versiones de estilo: se mandan una sola vez").
// Una versión no cambia nunca, así que se guarda: en memoria y en IndexedDB (la comparten las pestañas y sobrevive al
// cerrar la aplicación), hasta 200, con `data` ya pasado por clean() (principio 2). Al pasarse, se borra la usada hace
// más tiempo. Cada pedido de posts avisa con X-Known-Versions cuáles se tienen, y la respuesta trae solo las que faltan.
import { clean } from '@soulnet/model/clean';

export const MAX = 200;
const KEY = /^[0-9a-z]{1,10}$/;

const mem = new Map(); // clave -> { key, id, styleId, number, type, name, data, images, used }

// ---------- IndexedDB ----------

let dbP = null;
function db() {
  if (!dbP) {
    dbP = new Promise((res, rej) => {
      try {
        const r = indexedDB.open('soulnet-cache', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('versions', { keyPath: 'key' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    });
  }
  return dbP;
}

const tx = (mode, f) => db().then((d) => new Promise((res, rej) => {
  const t = d.transaction('versions', mode);
  const out = f(t.objectStore('versions'));
  t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
  t.onerror = () => rej(t.error);
}));

// Lo que ya estaba guardado (de antes, o de otra pestaña) entra a memoria al arrancar.
const ready = tx('readonly', (s) => s.getAll())
  .then((all) => { for (const v of all || []) if (v && KEY.test(v.key) && !mem.has(v.key)) mem.set(v.key, v); })
  .catch(() => {});

const valid = (v) => v && typeof v === 'object' && typeof v.key === 'string' && KEY.test(v.key);

// ---------- uso ----------

// Las marcas de uso se guardan juntas, un rato después (dibujar una feed marca muchas a la vez).
const dirty = new Set();
let flushT = 0;
function flush() {
  flushT = 0;
  const list = [...dirty].map((k) => mem.get(k)).filter(Boolean);
  dirty.clear();
  if (list.length) tx('readwrite', (s) => { for (const v of list) s.put(v); }).catch(() => {});
}
function save(v) {
  dirty.add(v.key);
  if (!flushT) flushT = setTimeout(flush, 500);
}

// Si hay más de 200, se borran las usadas hace más tiempo.
function evict() {
  if (mem.size <= MAX) return;
  const old = [...mem.values()].sort((a, b) => a.used - b.used).slice(0, mem.size - MAX).map((v) => v.key);
  for (const k of old) { mem.delete(k); dirty.delete(k); }
  tx('readwrite', (s) => { for (const k of old) s.delete(k); }).catch(() => {});
}

// Cada vez que se dibuja un post se marca su versión como usada.
export function touch(key) {
  const v = mem.get(key);
  if (!v) return;
  v.used = Date.now();
  save(v);
}

// ---------- API ----------

// Las claves que se tienen, de la usada más recientemente a la más vieja, hasta 200 (para X-Known-Versions).
export async function knownKeys() {
  await ready;
  return [...mem.values()].sort((a, b) => b.used - a.used).slice(0, MAX).map((v) => v.key);
}

// Al cerrar sesión: puede haber versiones privadas.
export async function clear() {
  await ready;
  mem.clear();
  dirty.clear();
  await tx('readwrite', (s) => { s.clear(); }).catch(() => {});
}

// Guarda las versiones que llegaron en una respuesta (`versions`: clave -> versión).
export function absorb(versions) {
  if (!versions || typeof versions !== 'object') return;
  const now = Date.now();
  for (const raw of Object.values(versions)) {
    if (!valid(raw)) continue;
    const v = {
      key: raw.key, id: raw.id, styleId: raw.styleId, number: raw.number, type: raw.type === 'profile' ? 'profile' : 'post', name: raw.name ?? null,
      data: clean(raw.data), images: raw.images && typeof raw.images === 'object' ? raw.images : {}, used: now,
    };
    mem.set(v.key, v);
    save(v);
  }
  evict();
}

// Una versión por su clave: en memoria, después en IndexedDB (otra pestaña pudo haberla guardado) y, si no está (caso
// raro: se borró del caché mientras el pedido estaba en camino), se pide con `fetchOne`.
export async function get(key, fetchOne) {
  if (!KEY.test(key || '')) return null;
  await ready;
  if (mem.has(key)) return mem.get(key);
  const stored = await tx('readonly', (s) => s.get(key)).catch(() => null);
  if (valid(stored)) { mem.set(key, stored); evict(); return stored; }
  try {
    absorb({ [key]: await fetchOne(key) });
  } catch {
    return null;
  }
  return mem.get(key) || null;
}
