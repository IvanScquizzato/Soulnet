// Árbol de elementos: cada elemento puede estar dentro de otro (`in`), hasta 3 niveles.
// La lista está ordenada por ubicación (Fondo, Alrededor, Post) y cada elemento va seguido de lo que tiene dentro.

export const byId = (s, id) => s.layers.find((l) => l.id === id);
export const kidsOf = (s, l) => s.layers.filter((k) => k.in === l.id);
export const depthOf = (s, l) => {
  let d = 0;
  for (let p = l; p && p.in; p = byId(s, p.in)) d++;
  return d;
};
export const heightOf = (s, l) => Math.max(0, ...kidsOf(s, l).map((k) => 1 + heightOf(s, k)));
// el grupo más cercano que lo contiene (aunque haya otros contenedores en el medio)
export const grpOf = (s, l) => {
  for (let p = l.in && byId(s, l.in); p; p = p.in && byId(s, p.in)) if (p.kind === 'group') return p;
  return null;
};
// ¿`id` es `l` o algo que `l` tiene dentro?
export const inSub = (s, l, id) => l.id === id || kidsOf(s, l).some((k) => inSub(s, k, id));
export const rootOf = (s, l) => {
  let r = l;
  while (r.in && byId(s, r.in)) r = byId(s, r.in);
  return r;
};
// hermanos: los del mismo contenedor, o los de primer nivel de la misma ubicación
export const siblings = (s, l) => s.layers.filter((k) => (k.in || '') === (l.in || '') && k.space === l.space);

// los de primer nivel de una ubicación (lo que está dentro se pinta con su contenedor)
export const roots = (s, sp) => s.layers.filter((l) => l.space === sp && !l.in);
// alrededor, lo que va detrás o delante del post
export const aroundOf = (s, front) => s.layers.filter((l) => l.space === 'around' && !l.in && !!l.front === front);

// caja absoluta (en fracciones del post o de la pantalla) de un elemento, atravesando sus contenedores
export function absBox(s, l) {
  if (!l.in) return { x: l.x, y: l.y, w: l.w, h: l.h };
  const p = byId(s, l.in);
  if (!p) return { x: l.x, y: l.y, w: l.w, h: l.h };
  const P = absBox(s, p);
  return { x: P.x - P.w / 2 + l.x * P.w, y: P.y - P.h / 2 + l.y * P.h, w: l.w * P.w, h: l.h * P.h };
}

export const newId = (s) => 'e' + (Math.max(0, ...s.layers.map((l) => +l.id.slice(1) || 0)) + 1);

// nombres "Figura 1", "Textura 2"… en el orden de la lista
export const KNAME = { fig: 'Figura', tex: 'Textura', text: 'Texto', image: 'Imagen', group: 'Grupo' };
export function elNames(s) {
  const cnt = {};
  const m = new Map();
  for (const l of s.layers) m.set(l.id, KNAME[l.kind] + ' ' + (cnt[l.kind] = (cnt[l.kind] || 0) + 1));
  return m;
}
