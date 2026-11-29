// Formas de los elementos: puntos dentro de una caja 0–1, en sentido horario y empezando arriba al centro.
// Toda forma llena la caja de ancho × alto del elemento y se estira con ella.
import { SHAPEK } from './constants.js';

// ajusta una lista de puntos a la caja 0–1
const fitBox = (p) => {
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const dx = Math.max(...xs) - x0;
  const dy = Math.max(...ys) - y0;
  return p.map(([x, y]) => [+((x - x0) / dx).toFixed(4), +((y - y0) / dy).toFixed(4)]);
};
// polígono regular de n lados con una punta arriba (o estrella, con radio interior `inner`)
const regular = (n, inner) => fitBox(Array.from({ length: inner ? n * 2 : n }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI * 2) / (inner ? n * 2 : n);
  const r = inner && i % 2 ? inner : 1;
  return [Math.cos(a) * r, Math.sin(a) * r];
}));

export const POLY = {
  rect: [[0.5, 0], [1, 0], [1, 1], [0, 1], [0, 0]],
  circle: Array.from({ length: 48 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 24;
    return [0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2];
  }),
  tri: [[0.5, 0], [1, 1], [0, 1]],
  diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  pent: regular(5),
  hex: [[0.5, 0], [1, 0.25], [1, 0.75], [0.5, 1], [0, 0.75], [0, 0.25]],
  star: regular(5, 0.45),
  heart: fitBox(Array.from({ length: 44 }, (_, i) => {
    const t = (i * Math.PI * 2) / 44;
    return [16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))];
  })),
};

// triángulo, rombo, pentágono, hexágono, estrella y corazón (rectángulo y círculo tienen su propio render)
export const isPoly = (sh) => sh !== 'rect' && sh !== 'circle';

// La misma forma con 64 puntos repartidos a igual distancia a lo largo del borde:
// así cualquier forma se puede transformar en otra interpolando punto a punto.
export const NPTS = 64;
const sampled = {};
export function samplePts(sh) {
  const key = SHAPEK.includes(sh) ? sh : 'rect';
  if (sampled[key]) return sampled[key];
  const p = POLY[key];
  const seg = p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
  const tot = seg.reduce((a, b) => a + b, 0);
  const out = [];
  for (let k = 0, i = 0, acc = 0; k < NPTS; k++) {
    const d = (k * tot) / NPTS;
    while (acc + seg[i] < d) { acc += seg[i]; i++; }
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const t = (d - acc) / seg[i];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  sampled[key] = out;
  return out;
}

export const polyCSS = (p) => `polygon(${p.map(([x, y]) => `${(x * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`).join(',')})`;

// recorte del núcleo de una forma (sin la transición), en su propia caja
export const clipOf = (sh) => (sh === 'rect' ? 'inset(0)' : sh === 'circle' ? 'ellipse(50% 50% at 50% 50%)' : polyCSS(POLY[sh]));

export function inPoly(p, u, v) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i];
    const [xj, yj] = p[j];
    if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// ¿el punto (x, y) cae en el núcleo de la forma? (mismas coordenadas que el elemento)
export function inside(l, x, y) {
  const u = (x - l.x) / l.w + 0.5;
  const v = (y - l.y) / l.h + 0.5;
  if (u < 0 || u > 1 || v < 0 || v > 1) return false;
  if (l.kind === 'text' || l.kind === 'group' || l.shape === 'rect') return true;
  if (l.shape === 'circle') return (u - 0.5) ** 2 + (v - 0.5) ** 2 <= 0.25;
  return inPoly(POLY[l.shape] || POLY.rect, u, v);
}
