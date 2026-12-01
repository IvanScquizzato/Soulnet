import { asSample } from './convert.js';

// Lo que ya se cargó, para no empezar de cero al volver a una pantalla (y para la vista previa del editor).
export const cache = {
  homeTab: 'para',
  feed: {}, // 'para' | 'sig' -> { posts, next }
};

export function clearCache() {
  cache.feed = {};
}

// El post que se tocó para ver sus respuestas: la pantalla de respuestas lo muestra enseguida, mientras carga el resto
// (así puede viajar desde la feed hasta su lugar). id -> post
export const peek = new Map();

// La vista previa de la pantalla de creación: tu post (null) entre los de tu feed, si ya se cargó.
export function feedPreview() {
  const ps = [...(cache.feed.para?.posts || []), ...(cache.feed.sig?.posts || [])].filter((p) => !p.deleted);
  const seen = new Set();
  const o = ps.filter((p) => !seen.has(p.id) && seen.add(p.id)).slice(0, 5).map(asSample);
  if (!o.length) return null;
  const k = Math.min(2, o.length);
  return [...o.slice(0, k), null, ...o.slice(k)];
}
