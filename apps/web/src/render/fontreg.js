// Las fuentes que puede usar un fragmento del texto (`f`): las 13 familias del modelo y las que agregaron los usuarios.
// Las agregadas se cargan desde su archivo (con su URL firmada: ver app/files.js) la primera vez que se registran.
import { FMAP, fontStack } from '@soulnet/model/constants';
import { fresh, failed, src, ref } from '../app/files.js';

const custom = new Map(); // id -> familia

export function registerFonts(list) {
  for (const f of list || []) {
    if (!f || FMAP[f.id] || custom.has(f.id)) continue;
    // la familia ya viene validada por el servidor (letras, números, espacios, "-" y "_")
    const family = String(f.family || '').replace(/[^\p{L}\p{N} _-]/gu, '');
    if (!family) continue;
    custom.set(f.id, family);
    if (f.file) loadFile(family, f.file);
  }
}

// Carga el archivo de una fuente con una URL que no está por vencer. Si falla, pide la URL nueva y reintenta una vez;
// si vuelve a fallar, el texto queda con la fuente de su estilo.
async function loadFile(family, id) {
  if (typeof FontFace === 'undefined') return;
  let url = await fresh(id);
  for (let k = 0; url && k < 2; k++) {
    try {
      const ff = new FontFace(family, `url("${encodeURI(url)}")`, { display: 'swap' });
      await ff.load();
      document.fonts.add(ff);
      return;
    } catch {
      if (k) return;
      await failed(id, url);
      url = src(ref(id));
    }
  }
}

// La familia CSS de una fuente, o null si no se conoce (entonces el fragmento usa la de su estilo de texto).
export function fontFamilyOf(id) {
  if (!id) return null;
  if (FMAP[id]) return fontStack(id);
  return custom.has(id) ? `'${custom.get(id)}',system-ui,sans-serif` : null;
}
