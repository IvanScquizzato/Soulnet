// Las fuentes que agregaron los usuarios. Un estilo, un estilo de texto o un fragmento las nombra por su id, y su familia CSS
// sale de ese id (fontStack, en el modelo): se puede dibujar antes de tenerlas y el texto cambia solo cuando llegan.
// Acá se cargan sus archivos (con su URL firmada: ver app/files.js) y se guardan sus nombres.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { FMAP, USER_FONT, fontFamily, fontStack, isFont } from '@soulnet/model/constants';
import { fresh, failed, src, ref } from '../app/files.js';

const names = new Map(); // id -> nombre
let ver = 0;
const subs = new Set();
const sub = (f) => { subs.add(f); return () => subs.delete(f); };

export function registerFonts(list) {
  let n = 0;
  for (const f of list || []) {
    if (!f || !USER_FONT.test(f.id) || names.has(f.id)) continue;
    names.set(f.id, String(f.name || 'Fuente'));
    n++;
    if (f.file) loadFile(fontFamily(f.id), f.file);
  }
  if (n) { ver++; for (const f of [...subs]) f(); }
}

// Carga el archivo de una fuente con una URL que no está por vencer. Si falla, pide la URL nueva y reintenta una vez;
// si vuelve a fallar, el texto queda con la fuente del sistema.
async function loadFile(family, id) {
  if (typeof FontFace === 'undefined') return;
  let url = await fresh(id);
  for (let k = 0; url && k < 2; k++) {
    // (la URL ya viene codificada: codificarla de nuevo rompe la firma)
    const ff = new FontFace(family, `url("${url.replace(/["\\\s]/g, encodeURIComponent)}")`, { display: 'swap' });
    try {
      // (se agrega antes de cargarla: así avisa al llegar, y las letras que recortan se vuelven a medir)
      document.fonts.add(ff);
      await ff.load();
      return;
    } catch {
      document.fonts.delete(ff);
      if (k) return;
      await failed(id, url);
      url = src(ref(id));
    }
  }
}

// ---------- el catálogo ----------
let io = null; // { all, mine }: los pedidos; los da api.js (así este módulo no depende de él)
export const configure = (o) => { io = o; };
let loading = null;
export function loadFonts() {
  loading ||= io.all().then(registerFonts).finally(() => { loading = null; });
  return loading;
}
// Las que usa algo que se va a dibujar. Si alguna no está (se agregó después de abrir la aplicación), se vuelve a pedir el
// catálogo, una vez por fuente.
const asked = new Set();
export function wantFonts(ids) {
  const miss = ids.filter((id) => USER_FONT.test(id) && !names.has(id) && !asked.has(id));
  if (!miss.length || !io) return;
  for (const id of miss) asked.add(id);
  Promise.resolve(loading).catch(() => {})
    .then(() => (miss.some((id) => !names.has(id)) ? loadFonts() : null))
    .catch(() => { for (const id of miss) asked.delete(id); });
}

// La familia CSS de la fuente propia de un fragmento, o null si no tiene (entonces usa la de su estilo de texto).
export const fontFamilyOf = (id) => (isFont(id) ? fontStack(id) : null);
export const fontName = (id) => (FMAP[id] ? FMAP[id][1] : names.get(id) || 'Fuente');
// para volver a dibujar cuando llegan los nombres
export const useFontNames = () => useSyncExternalStore(sub, () => ver);

// Las que agregaron los usuarios y tenés guardadas, para elegirlas en el editor.
export function useMyFonts() {
  const [ids, setIds] = useState([]);
  useFontNames();
  useEffect(() => {
    let off = false;
    if (io) io.mine().then((l) => { registerFonts(l); if (!off) setIds(l.map((f) => f.id).filter((id) => USER_FONT.test(id))); }).catch(() => {});
    return () => { off = true; };
  }, []);
  return ids;
}
