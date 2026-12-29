// Vector estético de un estilo (docs/feed.md, "Vector estético"): una lista de números entre 0 y 1 que resume cómo se
// ve. Función pura: el mismo estilo da siempre el mismo vector. Recibe los datos ya pasados por clean().
// Son cinco grupos (tipografía, color, composición, movimiento y marco); cada uno se lleva a largo 1 por separado, así
// ninguno pesa más por tener más números, y uno sin nada queda en ceros.
// Las imágenes de decoración y la galería no cuentan.
import { ABYK, AFXK, ENUM, KINDS, RANGE, SHAPEK, SPACES, TEXK } from './constants.js';
import { lum, rgb } from './color.js';

// Qué fórmula calculó un vector (StyleVersion.vectorVersion). Si la fórmula cambia, sube en uno y se recalculan todos
// con `npm run db:vectors`.
export const VECTOR_VERSION = 1;

const HUES = 6; // sectores de 60°
const ACCENT_WEIGHT = 0.25;

const at = (v, [a, b]) => Math.min(1, Math.max(0, (v - a) / (b - a)));
const oneHot = (list, v) => list.map((k) => (k === v ? 1 : 0));
// qué parte de `items` tiene cada valor de la lista (todo ceros si no hay ninguno)
const share = (list, items, f) => {
  const n = items.length || 1;
  return list.map((k) => items.reduce((c, x) => c + (f(x) === k ? 1 : 0), 0) / n);
};

// Saturación y tono de un color. La saturación es la diferencia entre el canal más fuerte y el más débil (0–1): así los
// casi blancos y los casi negros cuentan como grises, que es como se ven.
export function satHue(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const sat = mx - Math.min(r, g, b);
  if (!sat) return { sat: 0, hue: 0 };
  const h = mx === r ? (g - b) / sat : mx === g ? (b - r) / sat + 2 : (r - g) / sat + 4;
  return { sat, hue: (h + 6) % 6 }; // en sectores: 0–6
}

const typography = (s) => [
  ...oneHot(ENUM.font, s.font),
  s.bold ? 1 : 0, s.italic ? 1 : 0, s.upper ? 1 : 0,
  at(s.size, RANGE.size), at(s.tracking, RANGE.tracking),
  ...oneHot(ENUM.textFx, s.textFx),
];

// Los colores de un estilo con su peso: figuras y texturas por su área (la parte que entra en su referencia) y el acento.
// Con `space`, solo los de esa ubicación (sin el acento, que no está en ninguna).
export function colorWeights(s, space = null) {
  const list = space ? [] : [[s.accent, ACCENT_WEIGHT]];
  for (const l of s.layers) if ((l.kind === 'fig' || l.kind === 'tex') && (!space || l.space === space)) list.push([l.color, Math.min(1, l.w) * Math.min(1, l.h)]);
  return list;
}

function color(s) {
  const list = colorWeights(s);
  const total = list.reduce((t, [, w]) => t + w, 0);
  const hues = new Array(HUES).fill(0);
  let light = 0;
  let sat = 0;
  for (const [hex, w] of list) {
    const c = satHue(hex);
    light += (w * lum(hex)) / total;
    sat += (w * c.sat) / total;
    hues[Math.floor(c.hue) % HUES] += (w * c.sat) / total;
  }
  return [light, sat, ...hues];
}

function composition(s) {
  const ls = s.layers;
  return [
    Math.min(1, ls.length / 20),
    ...share(KINDS, ls, (l) => l.kind),
    ...share(SPACES, ls, (l) => l.space),
    ...share(SHAPEK, ls, (l) => l.shape),
    ...share(TEXK, ls.filter((l) => l.kind === 'tex'), (l) => l.tex),
    ls.reduce((t, l) => t + l.soft, 0) / (ls.length || 1),
  ];
}

function movement(s) {
  const an = s.layers.flatMap((l) => l.anims || []);
  return [Math.min(1, an.length / 10), ...share(AFXK, an, (a) => a.fx), ...share(ABYK, an, (a) => a.by)];
}

const frame = (s) => [
  at(s.border, RANGE.border), at(s.radius, RANGE.radius), at(s.pad, RANGE.pad), at(Math.abs(s.tilt), [0, RANGE.tilt[1]]),
  ...oneHot(ENUM.shadow, s.shadow),
];

const unit = (g) => {
  const len = Math.hypot(...g);
  return len ? g.map((v) => v / len) : g;
};

// Los grupos, en orden.
const GROUPS = [typography, color, composition, movement, frame];

export const styleVector = (s) => GROUPS.flatMap((f) => unit(f(s)));

// Cuántos números tiene cada grupo, en orden, y el vector entero.
export const VECTOR_GROUPS = [
  ENUM.font.length + 5 + ENUM.textFx.length,
  2 + HUES,
  2 + KINDS.length + SPACES.length + SHAPEK.length + TEXK.length,
  1 + AFXK.length + ABYK.length,
  4 + ENUM.shadow.length,
];
export const VECTOR_SIZE = VECTOR_GROUPS.reduce((a, b) => a + b, 0);
