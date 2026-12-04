// La búsqueda en la aplicación (docs/busqueda.md, "Historial y enlaces"): vive en la ruta (#/buscar?…), con los mismos
// nombres que los parámetros de la API. Acá está lo que no es interfaz: armar una ruta, cambiar una búsqueda, los filtros
// que recuerda cada pestaña, las búsquedas recientes y la vista elegida.
import { cleanSearch, filtersOf, isEmptySearch, searchParams } from '@soulnet/model/search';
import { idbGet, idbPut } from '../editor/media.js';
import { go } from '../app/router.js';
import { SEARCH } from './config.js';

export function pathOf(s) {
  if (s.tab === 'posts' && isEmptySearch(s) && !searchParams(s).orden) return '/buscar';
  // las comas y los dos puntos pueden ir tal cual: el enlace se lee mejor
  return '/buscar?' + new URLSearchParams(searchParams(s)).toString().replace(/%2C/g, ',').replace(/%3A/g, ':');
}
// la misma búsqueda sin la vista, que no cambia los resultados
export const keyOf = (s) => pathOf({ ...s, vista: 'feed' });

// La búsqueda `s` con otros parámetros (null quita uno). El orden que no se eligió pasa a ser el de siempre para la nueva.
export const edit = (s, changes) => cleanSearch({ ...searchParams(s), ...changes });
// con otras opciones en un filtro
export const withFilter = (s, id, list, more = {}) => edit(s, { [id]: list.join(','), ...(list.length ? {} : { [id + 'Modo']: null }), ...more });
export const withoutFilters = (s) => cleanSearch({ tab: s.tab, q: s.q, vista: s.vista, orden: searchParams(s).orden });

// ---------- la vista de los resultados de Posts ----------
const VIEW = 'soulnet-busqueda-vista';
const view = () => { try { return localStorage.getItem(VIEW) === 'grilla' ? 'grilla' : 'feed'; } catch { return 'feed'; } };
export const keepView = (v) => { try { localStorage.setItem(VIEW, v); } catch { /* sin almacenamiento */ } };

// ---------- una búsqueda nueva ----------
// Es un lugar nuevo en el historial. `p`: sus parámetros. `keep`: las otras pestañas conservan sus filtros (se escribió otro
// texto); si no, se empieza de cero.
export function startSearch(p, keep = false) {
  if (!keep) clearSearch();
  go(pathOf(cleanSearch({ vista: view(), ...p })));
}

// ---------- los filtros que recuerda cada pestaña ----------
// Los de estética (y "Parecido a") valen en todas; los demás quedan en la suya.
let mem = { look: {}, own: {} };
export const memory = () => mem;
export const setMemory = (m) => { mem = m; };
export const clearSearch = () => { mem = { look: {}, own: {} }; };

export function remember(s) {
  const p = searchParams(s);
  const look = { ...mem.look };
  const own = {};
  for (const d of filtersOf(s.tab)) {
    const to = d.look ? look : own;
    for (const k of [d.id, d.id + 'Modo']) if (p[k]) to[k] = p[k]; else delete to[k];
  }
  for (const k of ['desde', 'hasta', 'orden']) if (p[k]) own[k] = p[k];
  if (s.tab !== 'perfiles') { if (s.like) look.like = s.like; else delete look.like; }
  mem = { look, own: { ...mem.own, [s.tab]: own } };
}
// la misma búsqueda en otra pestaña
export function inTab(s, tab) {
  remember(s);
  return cleanSearch({ ...mem.look, ...mem.own[tab], q: s.q, tab, vista: view() });
}

// ---------- búsquedas recientes ----------
// Solo en el dispositivo (IndexedDB) y solo con cuenta. [{ p: parámetros, at: el lugar del historial donde se hizo }]
const KEY = 'busquedas';
let recents = null;
const subs = new Set();
const set = (list) => { recents = list; idbPut(KEY, list); for (const f of subs) f(list); };
export async function loadRecents() {
  if (!recents) { const l = await idbGet(KEY); recents = recents || (Array.isArray(l) ? l : []); }
  return recents;
}
export const onRecents = (f) => { subs.add(f); return () => subs.delete(f); };
export async function addRecent(s, at) {
  if (isEmptySearch(s)) return;
  const k = keyOf(s);
  // cambiar los filtros de una búsqueda no deja atrás la de antes
  const rest = (await loadRecents()).filter((r) => r.at !== at && keyOf(cleanSearch(r.p)) !== k);
  set([{ p: searchParams({ ...s, vista: 'feed' }), at }, ...rest].slice(0, SEARCH.recents));
}
export const dropRecent = (r) => set((recents || []).filter((x) => x !== r));
export const dropRecents = () => set([]);

// al cerrar sesión (IndexedDB se vacía aparte, con lo demás del usuario)
export function forgetSearch() {
  recents = null;
  clearSearch();
}
