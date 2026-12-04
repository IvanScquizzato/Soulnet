// El estado de cada vista, por entrada del historial: al irse de una vista se guarda cómo estaba (el scroll, la pestaña,
// lo que ya se había cargado) y, al volver a esa misma entrada (Atrás o Adelante, el de la aplicación o el del sistema),
// la vista arranca así. Entrar de nuevo a un lugar desde otro lado es otra entrada: arranca de cero.
// Además, las secciones de la barra de abajo (Inicio, Mis estilos, tu perfil) recuerdan cómo se las dejó la última vez:
// al llegar a una tocándola en la barra, arranca así (como en cualquier aplicación con pestañas abajo).
// Se guarda en memoria (al recargar la página se empieza de nuevo).
import { useLayoutEffect, useRef, useState } from 'react';

let cur = null; // la clave de la entrada del historial que se ve
const saved = new Map(); // clave -> { campo: valor }
const readers = new Set(); // las vistas montadas: cada una sabe leer su estado
const MAX = 60; // entradas que se recuerdan (las más viejas se olvidan)
const sections = new Map(); // ruta de la sección ('/', '/estilos', '/u/<usuario>') -> estado
let viaNav = false; // el cambio de vista que viene lo pidió la barra de abajo

export const entryKey = () => cur;
export function setEntry(k) { cur = k; }
export const newEntryKey = () => 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// guarda el estado de la vista que se ve (antes de irse de ella); `section`: si es una sección de la barra de abajo,
// también como la última vez que se dejó esa sección
export function snapshot(section = null) {
  if (!cur) return;
  const o = {};
  for (const r of readers) Object.assign(o, r());
  saved.delete(cur);
  saved.set(cur, o);
  while (saved.size > MAX) saved.delete(saved.keys().next().value);
  if (section) sections.set(section, o);
}
// al cerrar sesión, se olvida todo
export function clearViews() {
  saved.clear();
  sections.clear();
}
// la barra de abajo avisa que el próximo cambio de vista es suyo
export const markSectionNav = () => { viaNav = true; };
// al llegar a una entrada: si es nueva y se llegó a una sección con la barra de abajo, arranca como se la dejó
export function arrive(section, isNew) {
  const v = viaNav;
  viaNav = false;
  if (v && isNew && section && cur && sections.has(section)) saved.set(cur, sections.get(section));
}

// En una vista: `read` devuelve lo que hay que guardar de ella ({ campo: valor }); devuelve lo que se guardó la última
// vez que se estuvo en esta entrada (o null), tal como estaba al montarse.
export function useViewState(read) {
  const [initial] = useState(() => saved.get(cur) || null);
  const ref = useRef(read);
  ref.current = read;
  useLayoutEffect(() => {
    const r = () => ref.current() || {};
    readers.add(r);
    return () => readers.delete(r);
  }, []);
  return initial;
}
