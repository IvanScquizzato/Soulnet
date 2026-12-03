// Elementos que mantienen su forma (`keep`): su alto se guarda en fracciones del ANCHO de su referencia (el post, la
// pantalla o la caja del elemento que lo contiene), no de su alto. Así, si el post se alarga (por ejemplo, con más
// texto), el elemento no se estira: crece y se achica solo con el ancho, como en cualquier dispositivo (principio 6).
// Antes de dibujar (o de tocar, medir o mover), el estilo se "resuelve" para el tamaño real de sus referencias: el alto
// de cada elemento con `keep` pasa a ser una fracción del alto, como el de los demás.

// post, screen y tabs (la barra de pestañas de un perfil): { W, H } en px (el que falte se toma cuadrado: el alto queda igual).
// Devuelve { s: el estilo con los altos resueltos, ref: id -> { W, H } de la referencia de cada elemento }.
export function resolveKeep(s, post, screen, tabs) {
  if (!s || !s.layers.some((l) => l.keep)) return { s, ref: null };
  const ok = (r) => (r && r.W > 0 && r.H > 0 ? r : { W: 1, H: 1 });
  const ref = new Map();
  const done = new Map();
  const layers = s.layers.map((l) => {
    let R;
    // la lista va ordenada: cada contenedor antes de lo que tiene dentro
    const c = l.in && done.get(l.in);
    if (c) { const cr = ref.get(c.id); R = { W: c.w * cr.W, H: c.h * cr.H }; } else R = ok(l.space === 'feed' ? screen : l.space === 'tabs' ? tabs : post);
    ref.set(l.id, R);
    const r = l.keep ? { ...l, h: (l.h * R.W) / R.H } : l;
    done.set(l.id, r);
    return r;
  });
  return { s: { ...s, layers }, ref };
}

// Al revés: un alto en fracciones del alto de la referencia -> el que se guarda (en fracciones del ancho, si tiene keep).
export const storedH = (l, h, R) => (l.keep && R ? (h * R.H) / R.W : h);
