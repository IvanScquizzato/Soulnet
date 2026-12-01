// Fuentes agregadas por los usuarios: se cargan con @font-face desde su archivo (las del catálogo inicial ya están).
const done = new Set();
export function fontFace(f) {
  if (!f.url || done.has(f.id)) return;
  done.add(f.id);
  const st = document.createElement('style');
  // la familia ya viene validada por el servidor (letras, números, espacios, "-" y "_")
  const family = f.family.replace(/[^\p{L}\p{N} _-]/gu, '');
  st.textContent = `@font-face{font-family:'${family}';src:url("${encodeURI(f.url)}");font-display:swap}`;
  document.head.append(st);
}
