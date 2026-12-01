// Las fuentes que puede usar un fragmento del texto (`f`): las 13 familias del modelo y las que agregaron los usuarios.
// Las agregadas se cargan con @font-face desde su archivo la primera vez que se registran.
import { FMAP, fontStack } from '@soulnet/model/constants';

const custom = new Map(); // id -> familia

export function registerFonts(list) {
  for (const f of list || []) {
    if (!f || FMAP[f.id] || custom.has(f.id)) continue;
    // la familia ya viene validada por el servidor (letras, números, espacios, "-" y "_")
    const family = String(f.family || '').replace(/[^\p{L}\p{N} _-]/gu, '');
    if (!family) continue;
    custom.set(f.id, family);
    if (f.url) {
      const st = document.createElement('style');
      st.textContent = `@font-face{font-family:'${family}';src:url("${encodeURI(f.url)}");font-display:swap}`;
      document.head.append(st);
    }
  }
}

// La familia CSS de una fuente, o null si no se conoce (entonces el fragmento usa la de su estilo de texto).
export function fontFamilyOf(id) {
  if (!id) return null;
  if (FMAP[id]) return fontStack(id);
  return custom.has(id) ? `'${custom.get(id)}',system-ui,sans-serif` : null;
}
