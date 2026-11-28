// Estilos completos, paletas y posts de ejemplo de la feed.
import { clean, DEF } from './clean.js';
import { FONTS } from './constants.js';

const full = (c) => [{ shape: 'rect', color: c, x: 0.5, y: 0.5, w: 1, h: 1, soft: 0 }];
const Rc = (color, x, y, w, h, soft = 0) => ({ shape: 'rect', color, x, y, w, h, soft });
const Ci = (color, x, y, w, h, soft = 0) => ({ shape: 'circle', color, x, y, w, h, soft });

// Se escriben con las claves viejas (bg, feedBg, around, textura global): clean() las migra a `layers`.
export const PRESETS = [
  ['Limpio', {}],
  ['Terminal', { around: [Ci('#3dff8f', 1, 0, 0.26, 0.34, 0.25)], feedBg: [...full('#030b06'), Ci('#0d3a20', 0.2, 0.3, 0.9, 0.9, 0.35)], font: 'vt323', size: 24, leading: 1.3, text: '#3dff8f', accent: '#3dff8f', textFx: 'glow', bg: full('#07150d'), tex: 'scan', texColor: '#3dff8f', texAlpha: 0.08, texScale: 12, border: 1, borderColor: '#3dff8f', radius: 4, shadow: 'glow', pad: 22 }],
  ['Fanzine', { feedBg: [...full('#d8d2c4'), Rc('#bfb7a6', 0.5, 0.82, 1.2, 0.35, 0.05)], font: 'elite', size: 19, leading: 1.55, text: '#151515', accent: '#151515', bg: full('#f1ede2'), tex: 'grain', texColor: '#000000', texAlpha: 0.2, border: 3, borderColor: '#151515', radius: 2, shadow: 'hard', tilt: -1.5 }],
  ['Y2K', { feedBg: [...full('#ffd6f1'), Ci('#b9f0ff', 0.15, 0.85, 0.9, 0.9, 0.4), Ci('#fff3a8', 0.85, 0.15, 0.5, 0.5, 0.3)], font: 'unbounded', size: 18, bold: true, text: '#2a1170', accent: '#ff3fae', bg: [...full('#ffb3e6'), Ci('#a8e8ff', 1, 1, 1.2, 1.2, 0.8)], tex: 'dots', texColor: '#ffffff', texAlpha: 0.55, texScale: 14, border: 3, borderColor: '#ffffff', radius: 30, shadow: 'glow', pad: 26 }],
  ['Arcade', { feedBg: [...full('#0d0b2e'), Rc('#241f6b', 0.5, 0.78, 1.4, 0.5)], font: 'pixel', size: 13, leading: 1.9, text: '#ffe45e', accent: '#ff3d7f', textFx: 'hard', bg: full('#1d1a52'), tex: 'grid', texColor: '#6b63ff', texAlpha: 0.35, texScale: 20, border: 4, borderColor: '#ff3d7f', radius: 0, shadow: 'hard' }],
  ['Diario', { around: [Rc('#ece2cc', 0.52, 0.53, 1, 1)], feedBg: [...full('#f6efe0'), Rc('#e9d8b8', 0.5, 0.88, 1.2, 0.3, 0.08)], font: 'caveat', size: 27, leading: 1.25, text: '#23306a', accent: '#d23b5a', bg: full('#fffdf6'), tex: 'lines', texColor: '#5b8bd6', texAlpha: 0.35, texScale: 34, radius: 6, tilt: 1, pad: 26 }],
  ['Brutal', { feedBg: [...full('#111111'), Rc('#ffe600', 0.25, 0.35, 0.45, 0.45), Rc('#ff3d00', 0.78, 0.72, 0.35, 0.35)], font: 'archivo', size: 24, upper: true, leading: 1.15, tracking: -0.01, text: '#000000', accent: '#000000', bg: full('#ffe600'), border: 4, borderColor: '#000000', radius: 0, shadow: 'hard' }],
  ['Editorial', { feedBg: [...full('#0f1c15'), Ci('#2a4a37', 0.7, 0.3, 0.9, 0.9, 0.4)], font: 'fraunces', size: 22, leading: 1.45, text: '#f3ead9', accent: '#e9b872', bg: full('#1f3328'), tex: 'grain', texColor: '#ffffff', texAlpha: 0.1, radius: 3, pad: 32 }],
  ['Chicle', { around: [Ci('#ffc4e1', -0.02, 0.12, 0.22, 0.3), Ci('#ffd9ec', 1.03, 0.86, 0.26, 0.36)], feedBg: [...full('#ffe3f1'), Ci('#ffc4e1', 0.2, 0.2, 0.6, 0.6, 0.25), Ci('#ffd9ec', 0.8, 0.8, 0.7, 0.7, 0.25)], font: 'pacifico', size: 20, leading: 1.6, text: '#b0105f', accent: '#ff5aa8', bg: full('#fff4fa'), tex: 'checker', texColor: '#ffc4e1', texAlpha: 0.55, texScale: 28, border: 3, borderStyle: 'dashed', borderColor: '#ff6fb5', radius: 24, shadow: 'none' }],
  ['Neón', { around: [Ci('#ff38d1', 0.5, 0.5, 1.1, 1.15, 0.3)], feedBg: [...full('#05010c'), Ci('#3a0a6e', 0.85, 0.2, 0.8, 0.8, 0.4), Ci('#08345c', 0.15, 0.85, 0.8, 0.8, 0.4)], font: 'bungee', size: 20, leading: 1.35, text: '#ffe9fb', accent: '#ff38d1', textFx: 'glow', bg: [...full('#0c0418'), Ci('#2b0b62', 0.9, 1, 1, 1, 0.6), Ci('#3d0634', 0.05, 0, 0.5, 0.5, 0.5)], border: 2, borderColor: '#2ef2ff', radius: 14, shadow: 'glow', pad: 26 }],
].map(([n, p]) => [n, clean({ ...DEF, ...p })]);

// bg1: primer color del post; bg2: los demás colores (post y alrededor); texColor: las texturas.
export const PALS = [
  ['Tinta', { bg1: '#ffffff', bg2: '#eef0f5', text: '#1b1d1c', accent: '#3a55e8', borderColor: '#1b1d1c', texColor: '#000000' }],
  ['Noche', { bg1: '#101420', bg2: '#24305a', text: '#e9ecf5', accent: '#7aa2ff', borderColor: '#7aa2ff', texColor: '#ffffff' }],
  ['Pomelo', { bg1: '#ffe1d6', bg2: '#ffb89c', text: '#5a1a0f', accent: '#e8401c', borderColor: '#5a1a0f', texColor: '#5a1a0f' }],
  ['Menta', { bg1: '#dff7ec', bg2: '#afe8cf', text: '#0e3b2c', accent: '#0f8f60', borderColor: '#0e3b2c', texColor: '#0e3b2c' }],
  ['Lavanda', { bg1: '#ece6ff', bg2: '#d2c4ff', text: '#2b1b5e', accent: '#6b47ff', borderColor: '#2b1b5e', texColor: '#2b1b5e' }],
  ['Carbón', { bg1: '#1f1f1f', bg2: '#3a3a3a', text: '#f2f2f2', accent: '#ffd23f', borderColor: '#ffd23f', texColor: '#ffffff' }],
  ['Limón', { bg1: '#fff9c4', bg2: '#fff06a', text: '#3b3500', accent: '#c98a00', borderColor: '#3b3500', texColor: '#3b3500' }],
  ['Hielo', { bg1: '#f2fbff', bg2: '#c6ebfc', text: '#0d3550', accent: '#1590cc', borderColor: '#0d3550', texColor: '#0d3550' }],
];

// Una paleta pinta el primer color del post con su color principal, los demás colores (post y alrededor)
// con el secundario y las texturas con su color de textura. No toca el Fondo, ni textos ni imágenes.
export function palColors(layers, p) {
  let k = 0;
  return layers.map((l) => {
    if (l.space === 'feed' || l.kind === 'text' || l.kind === 'image') return l.color;
    if (l.kind === 'tex') return p.texColor;
    return l.space === 'post' && k++ === 0 ? p.bg1 : p.bg2;
  });
}
export function withPalette(s, p) {
  const { bg1, bg2, texColor, ...rest } = p;
  const cs = palColors(s.layers, p);
  return { ...s, ...rest, layers: s.layers.map((l, i) => (cs[i] === undefined ? l : { ...l, color: cs[i] })) };
}
export function palOn(s, p) {
  const cs = palColors(s.layers, p);
  return s.layers.every((l, i) => l.color === cs[i]) && ['text', 'accent', 'borderColor'].every((k) => s[k] === p[k]);
}

// Clave para saber si el estilo actual es un estilo completo (los estilos de texto no cuentan).
export const look = (s) => {
  const { textStyles, ...r } = s;
  return JSON.stringify(r);
};

// Sorpréndeme: cambia solo colores y texturas de Post (conserva textos e imágenes) y el resto del estilo.
const pick = (a) => a[Math.floor(Math.random() * a.length)];
export function surprise(s) {
  const f = pick(FONTS);
  const pal = pick(PALS)[1];
  const { bg1, bg2, texColor, ...prest } = pal;
  const layers = full(bg1);
  const k = pick([0, 1, 1, 2]);
  for (let i = 0; i < k; i++) {
    const w = pick([0.7, 1, 1.3]);
    layers.push({ shape: 'circle', color: i ? pal.accent : bg2, x: pick([0, 1, 0.2, 0.8]), y: pick([0, 1, 0.15, 0.85]), w, h: w, soft: pick([0.3, 0.5, 0.7]) });
  }
  const tx = pick(['none', 'none', 'dots', 'grid', 'stripes', 'checker', 'lines', 'scan', 'grain']);
  if (tx !== 'none') layers.push({ kind: 'tex', tex: tx, color: texColor, alpha: pick([0.1, 0.18, 0.3]), scale: pick([12, 18, 26]) });
  return {
    ...s,
    ...prest,
    layers: [
      ...s.layers.filter((l) => l.space !== 'post'),
      ...layers.map((l) => ({ ...l, space: 'post' })),
      ...s.layers.filter((l) => l.space === 'post' && (l.kind === 'text' || l.kind === 'image')),
    ],
    font: f[0],
    size: f[4] + pick([-1, 0, 0, 2]),
    bold: Math.random() < 0.2,
    italic: Math.random() < 0.15,
    upper: ['archivo', 'bungee', 'unbounded'].includes(f[0]) && Math.random() < 0.5,
    tracking: 0,
    leading: f[0] === 'pixel' ? 1.9 : pick([1.3, 1.45, 1.55]),
    align: pick(['left', 'left', 'center']),
    textFx: pick(['none', 'none', 'soft', 'hard', 'glow', 'outline', '3d']),
    border: pick([0, 0, 1, 2, 3, 4]),
    borderStyle: pick(['solid', 'solid', 'dashed', 'dotted', 'double']),
    radius: pick([0, 4, 12, 20, 30]),
    pad: pick([20, 24, 30]),
    shadow: pick(['none', 'soft', 'soft', 'hard', 'glow']),
    tilt: pick([0, 0, 0, -1.5, 1]),
  };
}

const preset = (n, ts) => clean({ ...PRESETS.find((p) => p[0] === n)[1], textStyles: ts || [] });

// La feed de ejemplo; `null` marca dónde va tu post.
export const SAMPLE = [
  { name: 'Lucía Ferreyra', handle: '@lu.bytes', time: 'hace 12 min', likes: 48, comments: 6, runs: [{ t: 'compilé a la primera y sin un solo warning.\nno confío en nada de lo que está pasando.', s: 'base' }], s: preset('Terminal') },
  null,
  {
    name: 'Martina Sosa', handle: '@martu.anota', time: 'hace 1 h', likes: 131, comments: 17,
    runs: [{ t: 'hoy el colectivo pasó ', s: 'base' }, { t: 'justo', s: 't1' }, { t: ' cuando llegué a la parada. lo anoto acá porque mañana no me lo voy a creer ni yo.', s: 'base' }],
    s: preset('Diario', [{ id: 't1', name: 'Subrayado', color: 'accent', scale: 1.15, bold: true }]),
  },
  {
    name: 'Rami Ocampo', handle: '@rami.hace.ruido', time: 'hace 3 h', likes: 22, comments: 41,
    runs: [{ t: 'Vendo batería.', s: 't1' }, { t: '\nNo pregunten por qué. ', s: 'base' }, { t: 'Los vecinos saben.', s: 't2' }],
    s: preset('Brutal', [{ id: 't1', name: 'Grito', scale: 1.7, tracking: -0.02 }, { id: 't2', name: 'Chiquito', font: 'spacemono', scale: 0.65 }]),
  },
];
export const MINE_INDEX = SAMPLE.indexOf(null);

export const DEFAULT_RUNS = [
  { t: 'Primer post en Soulnet.', s: 't1' },
  { t: '\nTodavía no sé qué estética me representa, así que voy a probarlas ', s: 'base' },
  { t: 'todas', s: 't2' },
  { t: ' hasta que alguna se sienta mía.', s: 'base' },
];
