// Decimotercera prueba, la placa (docs/tecnologia.md, "La placa: que nunca se vea un agujero"; opción vplaca): de qué color
// se ve la tarjeta de un post mientras no tiene su borrador. Función pura del estilo (ya limpio): más adelante va en
// packages/model.
//  1. la figura de primer nivel de Dentro que cubre el 90 % de la tarjeta o más (la de más adelante si hay varias);
//  2. si no hay, el promedio de los colores de sus figuras de primer nivel, según el área que cubre cada una, con la
//     opacidad del área total que cubren;
//  3. si no tiene figuras, un gris neutro al 25 %.
// Lo que cubre una figura es su núcleo (sin la transición del borde), en las fracciones que guarda el estilo y sin sus
// animaciones; se mide con una grilla fija de puntos, así que el mismo estilo da siempre lo mismo.
import { POLY, isPoly, roots, rgb } from '@soulnet/model';

export const COVER = 0.9;
const G = 48; // puntos por lado
export const NEUTRAL = { rgb: [128, 128, 128], a: 0.25 };

function inPoly(pts, u, v) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function covers(l, x, y) {
  if (!(l.w > 0) || !(l.h > 0)) return false;
  const u = (x - l.x) / l.w + 0.5;
  const v = (y - l.y) / l.h + 0.5;
  if (u < 0 || u > 1 || v < 0 || v > 1) return false;
  if (l.shape === 'circle') return (u - 0.5) ** 2 + (v - 0.5) ** 2 <= 0.25;
  return isPoly(l.shape) ? inPoly(POLY[l.shape], u, v) : true;
}

// -> { rgb: [r, g, b] (0-255, enteros), a: 0-1 }
export function cardColor(style) {
  const figs = roots(style, 'post').filter((l) => l.kind === 'fig');
  if (!figs.length) return { rgb: [...NEUTRAL.rgb], a: NEUTRAL.a };
  const n = figs.map(() => 0);
  let any = 0;
  for (let j = 0; j < G; j++) {
    for (let i = 0; i < G; i++) {
      const x = (i + 0.5) / G;
      const y = (j + 0.5) / G;
      let hit = false;
      for (let k = 0; k < figs.length; k++) if (covers(figs[k], x, y)) { n[k]++; hit = true; }
      if (hit) any++;
    }
  }
  for (let k = figs.length - 1; k >= 0; k--) if (n[k] >= COVER * G * G) return { rgb: rgb(figs[k].color).map(Math.round), a: 1 };
  const tot = n.reduce((a, b) => a + b, 0);
  // (figuras que no tocan la tarjeta: como si no tuviera)
  if (!tot) return { rgb: [...NEUTRAL.rgb], a: NEUTRAL.a };
  const c = [0, 0, 0];
  figs.forEach((l, k) => rgb(l.color).forEach((v, q) => { c[q] += (v * n[k]) / tot; }));
  return { rgb: c.map(Math.round), a: any / (G * G) };
}

// Lo que el motor necesita para la placa de cada post, 9 números: el radio, la inclinación (grados), el grosor del borde, el
// color del relleno (r, g, b de 0 a 255 y su opacidad) y el del borde (rgb en un solo número, -1 sin borde), y un 0
export const PLW = 9;
export function plates(posts) {
  const out = new Float32Array(posts.length * PLW);
  posts.forEach((p, i) => {
    const { s } = p;
    const c = cardColor(s);
    const [r, g, b] = rgb(s.borderColor || '#000000');
    out.set([s.radius || 0, s.tilt || 0, s.border || 0, ...c.rgb, c.a, s.border ? r * 65536 + g * 256 + b : -1, 0], i * PLW);
  });
  return out;
}
