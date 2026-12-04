// Lo que hace falta para entrar (docs/cuentas.md) y que no es interfaz:
// - las acciones que piden cuenta: qué dice la hoja para entrar según cuál la abrió;
// - lo que se guarda antes de ir a la página de Google o Apple, para retomarlo al volver (la aplicación se recarga);
// - lo que se borra del dispositivo al cerrar sesión.
import { idbClear, idbDelete, idbGet, idbPut } from '../editor/media.js';
import { api } from './api.js';
import { clearLastStyle } from './ctx.js';
import * as files from './files.js';
import { forgetSearch } from '../search/state.js';
import { forgetVersions } from './SaveSheet.jsx';
import { clearCache, peek } from './store.js';
import * as versions from './versions.js';
import { clearViews } from './viewstate.js';

// ---------- acciones pendientes ----------
// Una acción es { do, …datos }: 'enter' (solo entrar), 'like', 'reply', 'quote', 'new', 'publish', 'saveStyle', 'follow',
// 'following', 'styles', 'profile', 'filter' (aplicar una búsqueda con un filtro que depende de quién mira: `p`, sus
// parámetros; `mine`, si es por los estilos propios), 'stay' (quedarse: la pantalla vuelve a pedir lo suyo) y 'retry' (`run`, repetir algo).
// Además puede traer: `why` (el motivo, si no es el de siempre), `onCancel` (si se cierra sin entrar) y `keep` (guardar
// lo que haga falta antes de salir de la aplicación). Las hace Root.jsx (runAction).
const WHY = {
  like: () => 'dar me gusta',
  reply: () => 'responder',
  quote: () => 'citar este post',
  new: () => 'publicar',
  publish: () => 'publicar',
  saveStyle: () => 'guardar este estilo',
  follow: (a) => `seguir a @${a.username}`,
  following: () => 'ver los posts de quienes seguís',
  styles: () => 'tener tus estilos',
  profile: () => 'tener tu perfil',
  filter: (a) => (a.mine ? 'filtrar por tus estilos' : 'filtrar por las cuentas que seguís'),
};
export function reasonOf(action) {
  const why = action && (action.why || (WHY[action.do] && WHY[action.do](action)));
  return why ? `Para ${why}, entrá o creá tu cuenta.` : 'Mirá todo lo que quieras. Para participar, entrá o creá tu cuenta.';
}

// ---------- métodos ----------
export const PROVIDER = { google: 'Google', apple: 'Apple' };
let methodsP = null;
// los que el servidor tiene configurados (se piden una vez; si falla, la próxima se vuelve a pedir)
export function loadMethods() {
  if (!methodsP) methodsP = api.authMethods().catch((e) => { methodsP = null; throw e; });
  return methodsP;
}

// ---------- ir a Google o Apple y volver ----------
const KEY = 'soulnet-entrar';
const MAX_AGE = 30 * 60 * 1000;
// Se vuelve a la aplicación sin la ruta: la trae lo guardado.
export const backUrl = () => location.origin + location.pathname;

export function keepReturn(provider, action) {
  // (lo que no se puede guardar, como repetir algo que estaba en memoria, queda en volver a la misma pantalla)
  const a = !action || action.do === 'retry' ? { do: 'enter' } : action;
  try { sessionStorage.setItem(KEY, JSON.stringify({ provider, hash: location.hash, action: a, at: Date.now() })); } catch { /* sin almacenamiento */ }
}

// Lo guardado antes de irse (o null). Se lee una sola vez.
export function takeReturn() {
  try {
    const r = JSON.parse(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return r && Date.now() - r.at < MAX_AGE ? r : null;
  } catch { return null; }
}

// Al arrancar: si se vuelve de un proveedor, la dirección vuelve a ser la de la pantalla donde se estaba.
function arrive() {
  const r = takeReturn();
  const q = new URLSearchParams(location.search);
  const error = q.has('error');
  if (!r && !error) return null;
  // (sin los pasos que esa pantalla hubiera anotado en el historial: arranca de cero)
  const { pf, k, d, ...state } = history.state || {}; // eslint-disable-line no-unused-vars
  history.replaceState(state, '', location.pathname + (r ? r.hash : location.hash));
  return { provider: r && r.provider, action: (r && r.action) || { do: 'enter' } };
}
export const returned = typeof window === 'undefined' ? null : arrive();

// ---------- el post que se estaba escribiendo ----------
// Si hay que salir de la aplicación para volver a entrar, lo escrito espera en IndexedDB, con sus fotos y videos.
const DRAFT = 'borrador';
export async function keepDraft(d) {
  const media = {};
  for (const [id, url] of Object.entries(d.draft.media)) {
    media[id] = /^(blob|data):/.test(url) ? await (await fetch(url)).blob() : url;
  }
  await idbPut(DRAFT, { ...d, draft: { ...d.draft, media } });
}
export async function takeDraft() {
  const d = await idbGet(DRAFT);
  if (!d) return null;
  await idbDelete(DRAFT);
  const media = Object.fromEntries(Object.entries(d.draft.media).map(([id, v]) => [id, v instanceof Blob ? URL.createObjectURL(v) : v]));
  return { ...d, draft: { ...d.draft, media } };
}

// ---------- cerrar sesión ----------
// Borra del dispositivo lo que era del usuario.
export async function forgetUser() {
  clearCache();
  clearViews();
  forgetSearch();
  peek.clear();
  forgetVersions();
  files.clear();
  clearLastStyle();
  await Promise.all([versions.clear(), idbClear(), clearFilesCache()]);
}
// Lo que guardó el service worker. Si está activo, lo borra él (tiene su propio índice de lo guardado).
async function clearFilesCache() {
  try {
    const sw = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
    if (sw && sw.active) {
      const ch = new MessageChannel();
      const done = new Promise((res) => { ch.port1.onmessage = res; setTimeout(res, 2000); });
      sw.active.postMessage('clear', [ch.port2]);
      await done;
    }
    if ('caches' in window) for (const k of await caches.keys()) if (k.startsWith('soulnet-archivos-')) await caches.delete(k);
  } catch { /* sin Cache Storage */ }
}
