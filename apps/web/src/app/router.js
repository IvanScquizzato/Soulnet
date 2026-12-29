// Rutas de la aplicación en el hash de la URL (#/post/abc), así compartir un post no cambia el dominio.
import { useEffect, useRef, useState } from 'react';
import { vt, setHero } from './vt.js';
import { takeBackdrop } from './desk.js';
import { snapshot, setEntry, newEntryKey, arrive, entryKey } from './viewstate.js';

export const href = (path) => '#' + path;
export const go = (path) => { location.hash = path; };
// reemplaza la pantalla actual en el historial (Atrás no vuelve a ella): se usa al salir de un formulario
export const replace = (path) => { location.replace(location.pathname + location.search + '#' + path); };

// Cambia la dirección del lugar actual del historial sin cambiar de vista: lo usa Buscar al cambiar de pestaña o de
// filtros (la pantalla es la misma, y Atrás no los recorre).
let shown = typeof window === 'undefined' ? '' : location.hash; // la dirección que se ve
export const rewrite = (path) => { history.replaceState(history.state, '', location.pathname + location.search + '#' + path); shown = location.hash; };

// La pantalla de creación (el editor) es un formulario: mientras está abierta tiene su propia entrada en el historial,
// con la misma dirección, así Atrás (el de la aplicación o el del sistema) la cierra sin publicar ni guardar.
const ED = 'soulnetEditor';
export const editorOnTop = () => !!(history.state && history.state[ED]);
export const pushEditor = () => { if (!editorOnTop()) history.pushState({ [ED]: 1, i: curI }, '', location.href); };

export function parse(hash = location.hash) {
  const raw = hash.replace(/^#/, '') || '/';
  const [path, q = ''] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(q));
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { path, parts, query };
}

// Para dónde va el cambio de vista (ver vt.js): Atrás vuelve; "+" (Nuevo post) sube y, al volver, baja; entre las
// secciones de la barra de abajo (Inicio, Buscar, Mis estilos, Perfil) se desliza según su orden; lo demás avanza.
// Cada entrada del historial guarda su posición (`i`): al cambiar de dirección se sabe si se volvió (una posición
// menor) o se avanzó (mayor, o una entrada nueva). Y su clave (`vk`), con la que se guarda cómo estaba la vista al irse
// de ella (viewstate.js), para que al volver arranque igual.
let curI = 0;
if (typeof window !== 'undefined') {
  const st = history.state;
  if (st && typeof st.i === 'number') curI = st.i;
  const vk = (st && st.vk) || newEntryKey();
  history.replaceState({ ...(st || {}), i: curI, vk }, '');
  setEntry(vk);
}
let isNew = false; // la entrada a la que se llegó es nueva (no se volvió ni se avanzó a una que ya existía)
function stepDir() {
  const st = history.state;
  isNew = !(st && typeof st.i === 'number');
  if (st && typeof st.i === 'number') {
    const back = st.i < curI;
    curI = st.i;
    let vk = st.vk;
    if (!vk) { vk = newEntryKey(); history.replaceState({ ...st, vk }, ''); }
    setEntry(vk);
    return back;
  }
  curI += 1;
  const vk = newEntryKey();
  history.replaceState({ ...(st || {}), i: curI, vk }, '');
  setEntry(vk);
  return false;
}
const RANK = { '': 0, buscar: 1, estilos: 2, u: 3 };
// las secciones de la barra de abajo: Inicio, Buscar, Mis estilos y los perfiles (la barra lleva al tuyo)
function sectionOf(r) {
  const a = r.parts[0] || '';
  if (a === '' || a === 'buscar' || a === 'estilos') return '/' + a;
  if (a === 'u' && r.parts[1]) return '/u/' + r.parts[1];
  return null;
}
function dirOf(prev, next, back) {
  const a = prev.parts[0] || '';
  const b = next.parts[0] || '';
  if (b === 'nuevo' && a !== 'nuevo') return back ? 'back' : 'up';
  if (a === 'nuevo' && b !== 'nuevo') return back ? 'down' : 'fwd';
  if (back) return 'back';
  if (a in RANK && b in RANK && a !== b) return RANK[b] > RANK[a] ? 'fwd' : 'back';
  return 'fwd';
}

export function useRoute() {
  // `vk`: la clave de ese lugar del historial
  const [r, setR] = useState(() => ({ ...parse(), vk: entryKey() }));
  const cur = useRef(r);
  useEffect(() => {
    const on = () => {
      // cómo estaba la vista que se deja (todavía se ve)
      snapshot(sectionOf(cur.current));
      const next = parse();
      const dir = dirOf(cur.current, next, stepDir());
      next.vk = entryKey();
      shown = location.hash;
      arrive(sectionOf(next), isNew);
      // el post que viaja: al avanzar, el de las respuestas a las que se entra; al volver, el de las que se dejan.
      // Si no hay un post de por medio, ninguno (si quedara marcado el de antes, flotaría sobre la vista que se va).
      // (si se llega desde "Responde a", viaja la respuesta que se tocó, que queda primera)
      const pid = (r) => (r.parts[0] === 'post' && r.parts[1] && (r.query.first || r.parts[1])) || null;
      setHero(dir === 'back' || dir === 'down' ? pid(cur.current) : pid(next));
      // Nuevo post se abre o se cierra encima de la vista (en escritorio, atenuada detrás)
      const was = cur.current.parts[0] === 'nuevo';
      const flat = (next.parts[0] === 'nuevo') !== was;
      if (flat && !was) takeBackdrop();
      cur.current = next;
      vt(() => setR(next), dir, { flat });
    };
    // dos lugares seguidos del historial pueden tener la misma dirección (ver rewrite): ir de uno al otro no la cambia
    const pop = () => { const st = history.state; if (location.hash === shown && st && typeof st.i === 'number' && st.i !== curI) on(); };
    window.addEventListener('hashchange', on);
    window.addEventListener('popstate', pop);
    return () => { window.removeEventListener('hashchange', on); window.removeEventListener('popstate', pop); };
  }, []);
  return r;
}

// enlace público a un post (el mismo dominio en el que se está)
export const postLink = (id) => location.origin + location.pathname + '#/post/' + id;
