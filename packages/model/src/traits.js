// Rasgos de un estilo (docs/busqueda.md, "Rasgos de un estilo"): etiquetas cortas que dicen qué tiene (`fuente:fraunces`,
// `color:rojo`, `anim:spin`…), para buscar por cómo se ve. Función pura: el mismo estilo da siempre los mismos rasgos.
// Recibe los datos ya pasados por clean().
import { FMAP } from './constants.js';
import { lum } from './color.js';
import { colorWeights, satHue } from './vector.js';

// Qué fórmula calculó los rasgos (StyleVersion.traitsVersion). Si la fórmula cambia, sube en uno y se recalculan todos
// con `npm run db:vectors`.
export const TRAITS_VERSION = 1;

// Números ajustables.
export const TRAITS = {
  colorMin: 0.15, // qué parte del total tiene que pesar un color para contar
  neutralSat: 0.15, // con menos saturación, es blanco, gris o negro
  white: 0.85,
  black: 0.15,
  light: 0.6, // luminosidad media de la tarjeta
  dark: 0.3,
  vivid: 0.5, // saturación media
  dull: 0.2,
  // hasta qué tono (en grados) llega cada color; lo que pasa del último vuelve al rojo
  hues: [[15, 'rojo'], [45, 'naranja'], [70, 'amarillo'], [165, 'verde'], [195, 'cian'], [255, 'azul'], [290, 'violeta'], [345, 'rosa'], [361, 'rojo']],
};

// El nombre de un color: uno de los 11 que se pueden buscar.
export function colorName(hex) {
  const { sat, hue } = satHue(hex);
  if (sat < TRAITS.neutralSat) {
    const l = lum(hex);
    return l > TRAITS.white ? 'blanco' : l < TRAITS.black ? 'negro' : 'gris';
  }
  return TRAITS.hues.find(([to]) => hue * 60 < to)[1];
}

const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

export function styleTraits(s) {
  const out = new Set();
  const add = (k, v) => out.add(k + ':' + v);
  const profile = s.type === 'profile';
  const ls = s.layers;
  add('tipo', profile ? 'perfil' : 'post');

  // letras
  for (const f of [s.font, s.nameFont, profile && s.tabFont, ...s.textStyles.map((t) => t.font)]) if (f && Object.hasOwn(FMAP, f)) add('fuente', f);
  for (const fx of [s.textFx, ...s.textStyles.map((t) => t.fx)]) if (fx !== 'none' && fx !== 'base') add('efecto', fx);

  // colores
  const colors = colorWeights(s);
  const total = sum(colors, ([, w]) => w);
  const by = {};
  for (const [hex, w] of colors) { const n = colorName(hex); by[n] = (by[n] || 0) + w / total; }
  for (const n of Object.keys(by)) if (by[n] >= TRAITS.colorMin - 1e-9) add('color', n);
  const sat = sum(colors, ([hex, w]) => satHue(hex).sat * w) / total;
  if (sat >= TRAITS.vivid) out.add('colorido');
  if (sat <= TRAITS.dull) out.add('apagado');
  const card = colorWeights(s, 'post');
  const area = sum(card, ([, w]) => w);
  if (area > 0) {
    const l = sum(card, ([hex, w]) => lum(hex) * w) / area;
    if (l >= TRAITS.light) add('luz', 'clara');
    if (l <= TRAITS.dark) add('luz', 'oscura');
  }

  // elementos
  const texts = new Set(ls.filter((l) => l.kind === 'text').map((l) => l.id));
  for (const l of ls) {
    add('elemento', l.kind);
    if (l.kind === 'fig' || l.kind === 'tex' || l.kind === 'image') add('forma', l.shape);
    if (l.kind === 'tex') add('textura', l.tex);
    if (l.space === 'feed') add('lugar', 'fondo');
    if (l.space === 'around') add('lugar', 'alrededor');
    if (l.in && texts.has(l.in)) out.add('letras-rellenas');
  }

  // movimiento
  const anims = ls.flatMap((l) => l.anims || []);
  out.add(anims.length ? 'animado' : 'quieto');
  for (const a of anims) {
    add('anim', a.fx);
    for (const k of a.by === 'both' ? ['time', 'scroll'] : [a.by]) add('anim-por', k);
  }

  // marco
  if (s.border > 0) add('borde', s.borderStyle);
  if (s.shadow !== 'none') add('sombra', s.shadow);
  if (s.tilt) out.add('inclinado');
  add('esquinas', s.radius <= 0 ? 'rectas' : s.radius <= 16 ? 'redondeadas' : 'muy-redondeadas');

  if (profile) {
    add('tarjeta', s.layout);
    add('avatar', s.avShape);
    add('seguir', s.followShape);
    add('pestanas', s.tabMark);
  }
  return [...out];
}
