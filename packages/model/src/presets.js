// Estilos completos, paletas, Sorpréndeme y posts de ejemplo de la feed.
import { clean, DEF } from './clean.js';
import { ENUM, FONTS } from './constants.js';
import { kidsOf, roots, absBox } from './tree.js';

const full = (c) => [{ shape: 'rect', color: c, x: 0.5, y: 0.5, w: 1, h: 1, soft: 0 }];
const Rc = (color, x, y, w, h, soft = 0) => ({ shape: 'rect', color, x, y, w, h, soft });
const Ci = (color, x, y, w, h, soft = 0) => ({ shape: 'circle', color, x, y, w, h, soft });

// Valores de galería acordes a la estética de cada estilo completo (el resto, por defecto).
const GALP = {
  Terminal: { galRadius: 4 }, Fanzine: { galRadius: 2 }, Y2K: { galRadius: 28 }, Arcade: { galRadius: 0 }, Diario: { galRadius: 4 },
  Brutal: { galRadius: 0, galWide: true }, Editorial: { galRadius: 2, galWide: true }, Chicle: { galRadius: 36 }, 'Neón': { galRadius: 14 },
};

// Se escriben con las claves viejas (bg, feedBg, around, textura global): clean() las migra a `layers`.
// Terminal, Diario, Brutal e Y2K se reemplazan más abajo por los estilos de los posts de ejemplo.
const BASE_PRESETS = [
  ['Limpio', {}],
  ['Terminal', { around: [{ ...Ci('#3dff8f', 1, 0, 0.26, 0.34, 0.25), anims: [{ fx: 'pulse', by: 'time', amt: 0.35, per: 2.4 }] }], feedBg: [...full('#030b06'), Ci('#0d3a20', 0.2, 0.3, 0.9, 0.9, 0.35)], font: 'vt323', size: 24, leading: 1.3, text: '#3dff8f', accent: '#3dff8f', textFx: 'glow', bg: full('#07150d'), tex: 'scan', texColor: '#3dff8f', texAlpha: 0.08, texScale: 12, border: 1, borderColor: '#3dff8f', radius: 4, shadow: 'glow', pad: 22 }],
  ['Fanzine', { feedBg: [...full('#d8d2c4'), Rc('#bfb7a6', 0.5, 0.82, 1.2, 0.35, 0.05)], font: 'elite', size: 19, leading: 1.55, text: '#151515', accent: '#151515', bg: full('#f1ede2'), tex: 'grain', texColor: '#000000', texAlpha: 0.2, border: 3, borderColor: '#151515', radius: 2, shadow: 'hard', tilt: -1.5 }],
  ['Y2K', { feedBg: [...full('#ffd6f1'), Ci('#b9f0ff', 0.15, 0.85, 0.9, 0.9, 0.4), Ci('#fff3a8', 0.85, 0.15, 0.5, 0.5, 0.3)], font: 'unbounded', size: 18, bold: true, text: '#2a1170', accent: '#ff3fae', bg: [...full('#ffb3e6'), Ci('#a8e8ff', 1, 1, 1.2, 1.2, 0.8)], tex: 'dots', texColor: '#ffffff', texAlpha: 0.55, texScale: 14, border: 3, borderColor: '#ffffff', radius: 30, shadow: 'glow', pad: 26 }],
  ['Arcade', { feedBg: [...full('#0d0b2e'), Rc('#241f6b', 0.5, 0.78, 1.4, 0.5)], font: 'pixel', size: 13, leading: 1.9, text: '#ffe45e', accent: '#ff3d7f', textFx: 'hard', bg: full('#1d1a52'), tex: 'grid', texColor: '#6b63ff', texAlpha: 0.35, texScale: 20, border: 4, borderColor: '#ff3d7f', radius: 0, shadow: 'hard' }],
  ['Diario', { around: [{ ...Rc('#ece2cc', 0.52, 0.53, 1, 1), anims: [{ fx: 'rock', by: 'scroll', amt: 0.12, cyc: 0.5 }] }], feedBg: [...full('#f6efe0'), Rc('#e9d8b8', 0.5, 0.88, 1.2, 0.3, 0.08)], font: 'caveat', size: 27, leading: 1.25, text: '#23306a', accent: '#d23b5a', bg: full('#fffdf6'), tex: 'lines', texColor: '#5b8bd6', texAlpha: 0.35, texScale: 34, radius: 6, tilt: 1, pad: 26 }],
  ['Brutal', { feedBg: [...full('#111111'), { ...Rc('#ffe600', 0.25, 0.35, 0.45, 0.45), anims: [{ fx: 'spin', by: 'scroll', cyc: 0.5 }] }, { ...Rc('#ff3d00', 0.78, 0.72, 0.35, 0.35), anims: [{ fx: 'spin', by: 'scroll', cyc: 0.75 }] }], font: 'archivo', size: 24, upper: true, leading: 1.15, tracking: -0.01, text: '#000000', accent: '#000000', bg: full('#ffe600'), border: 4, borderColor: '#000000', radius: 0, shadow: 'hard' }],
  ['Editorial', { feedBg: [...full('#0f1c15'), Ci('#2a4a37', 0.7, 0.3, 0.9, 0.9, 0.4)], font: 'fraunces', size: 22, leading: 1.45, text: '#f3ead9', accent: '#e9b872', bg: full('#1f3328'), tex: 'grain', texColor: '#ffffff', texAlpha: 0.1, radius: 3, pad: 32 }],
  ['Chicle', { around: [{ ...Ci('#ffc4e1', -0.02, 0.12, 0.22, 0.3), anims: [{ fx: 'float', by: 'time', amt: 0.4, per: 3 }] }, { ...Ci('#ffd9ec', 1.03, 0.86, 0.26, 0.36), anims: [{ fx: 'float', by: 'time', amt: 0.4, per: 4 }] }], feedBg: [...full('#ffe3f1'), Ci('#ffc4e1', 0.2, 0.2, 0.6, 0.6, 0.25), Ci('#ffd9ec', 0.8, 0.8, 0.7, 0.7, 0.25)], font: 'pacifico', size: 20, leading: 1.6, text: '#b0105f', accent: '#ff5aa8', bg: full('#fff4fa'), tex: 'checker', texColor: '#ffc4e1', texAlpha: 0.55, texScale: 28, border: 3, borderStyle: 'dashed', borderColor: '#ff6fb5', radius: 24, shadow: 'none' }],
  ['Neón', { around: [Ci('#ff38d1', 0.5, 0.5, 1.1, 1.15, 0.3)], feedBg: [...full('#05010c'), { ...Ci('#3a0a6e', 0.85, 0.2, 0.8, 0.8, 0.4), anims: [{ fx: 'orbit', by: 'time', amt: 0.8, per: 14 }] }, Ci('#08345c', 0.15, 0.85, 0.8, 0.8, 0.4)], font: 'bungee', size: 20, leading: 1.35, text: '#ffe9fb', accent: '#ff38d1', textFx: 'glow', bg: [...full('#0c0418'), Ci('#2b0b62', 0.9, 1, 1, 1, 0.6), Ci('#3d0634', 0.05, 0, 0.5, 0.5, 0.5)], border: 2, borderColor: '#2ef2ff', radius: 14, shadow: 'glow', pad: 26 }],
].map(([n, p]) => [n, clean({ ...DEF, ...GALP[n], ...p })]);

// ---------- posts de ejemplo ----------
// Cada uno muestra herramientas distintas: formas, elementos dentro de otros, letras rellenas, grupos y animaciones.
const custom = (name, over) => clean({ ...BASE_PRESETS.find((p) => p[0] === name)[1], ...over });
const F = (id, space, shape, color, x, y, w, h, extra = {}) => ({ id, kind: 'fig', space, shape, color, x, y, w, h, ...extra });

// Imágenes de la galería de ejemplo de Sofía (dibujos en SVG, así no dependen de archivos).
const svgURL = (x) => 'data:image/svg+xml,' + encodeURIComponent(x);
const SOFI_PICS = [
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 500'><defs><linearGradient id='a' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#6b47ff'/><stop offset='.55' stop-color='#ff7ac8'/><stop offset='1' stop-color='#ffd36e'/></linearGradient></defs><rect width='400' height='500' fill='url(#a)'/><circle cx='200' cy='300' r='92' fill='#fff3a8'/><g fill='#ff7ac8'><rect y='300' width='400' height='9'/><rect y='324' width='400' height='13'/><rect y='352' width='400' height='17'/></g><rect y='390' width='400' height='110' fill='#2a1170'/><path d='M0 390H400M0 420H400M0 455H400' stroke='#2ef2ff' stroke-width='3' opacity='.8'/><path d='M200 390L40 500M200 390L360 500M200 390V500' stroke='#2ef2ff' stroke-width='3' opacity='.8'/></svg>",
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 500'><defs><radialGradient id='b' cx='.3' cy='.25' r='.9'><stop offset='0' stop-color='#e9fbff'/><stop offset='1' stop-color='#4fb6ff'/></radialGradient><linearGradient id='c' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#ffffff'/><stop offset='.5' stop-color='#9aa7c7'/><stop offset='1' stop-color='#f5f7ff'/></linearGradient></defs><rect width='400' height='500' fill='url(#b)'/><path d='M200 100l38 92 99 8-75 65 23 97-85-52-85 52 23-97-75-65 99-8z' fill='url(#c)' stroke='#ffffff' stroke-width='5' stroke-linejoin='round'/><circle cx='78' cy='420' r='34' fill='#ff3fae' opacity='.85'/><circle cx='330' cy='405' r='20' fill='#fff3a8'/><circle cx='340' cy='80' r='10' fill='#ffffff'/></svg>",
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 500'><defs><pattern id='p' width='50' height='50' patternUnits='userSpaceOnUse'><rect width='50' height='50' fill='#ffd6f1'/><rect width='25' height='25' fill='#ffb3e6'/><rect x='25' y='25' width='25' height='25' fill='#ffb3e6'/></pattern></defs><rect width='400' height='500' fill='url(#p)'/><path d='M200 400C60 300 70 170 140 160c35-5 55 15 60 40 5-25 25-45 60-40 70 10 80 140-60 240z' fill='#ff3fae' stroke='#ffffff' stroke-width='8' stroke-linejoin='round'/><text x='200' y='465' text-anchor='middle' font-family='sans-serif' font-weight='700' font-size='36' fill='#2a1170'>xoxo</text></svg>",
];

// La feed de ejemplo; `null` marca dónde va tu post. `preset`: el estilo completo que define.
export const SAMPLE = [
  {
    preset: 'Terminal', name: 'Lucía Ferreyra', handle: '@lu.bytes', time: 'hace 12 min', likes: 48, comments: 6,
    runs: [{ t: 'compilé a la primera y sin un solo warning.\nno confío en nada de lo que está pasando.', s: 'base' }],
    s: custom('Terminal', {
      textStyles: [{ id: 't1', name: 'Etiqueta', scale: 0.85, color: '#030b06', upper: true, tracking: 0.05 }],
      layers: [
        F('e1', 'feed', 'rect', '#030b06', 0.5, 0.5, 1, 1),
        F('e2', 'feed', 'circle', '#0d3a20', 0.2, 0.3, 0.9, 0.9, { soft: 0.35, anims: [{ fx: 'orbit', by: 'time', amt: 0.9, per: 16 }] }),
        { id: 'e3', kind: 'tex', space: 'feed', tex: 'grid', color: '#3dff8f', alpha: 0.07, scale: 28, x: 0.5, y: 0.5, w: 1.2, h: 1.2, anims: [{ fx: 'float', by: 'scroll', amt: 0.6, cyc: 0.5 }] },
        F('e4', 'around', 'circle', '#3dff8f', 1, 0, 0.26, 0.34, { soft: 0.25, anims: [{ fx: 'pulse', by: 'time', amt: 0.35, per: 2.4 }] }),
        // etiqueta "build ok" delante del post, con el texto dentro de la figura
        F('e5', 'around', 'rect', '#3dff8f', 0.8, -0.03, 0.42, 0.13, { front: true, anims: [{ fx: 'rock', by: 'scroll', amt: 0.2, cyc: 0.5 }] }),
        { id: 'e6', kind: 'text', in: 'e5', text: '✔ build ok', ts: 't1', align: 'center', x: 0.5, y: 0.5, w: 1, h: 1 },
        F('e7', 'post', 'rect', '#07150d', 0.5, 0.5, 1, 1),
        { id: 'e8', kind: 'tex', space: 'post', tex: 'scan', color: '#3dff8f', alpha: 0.08, scale: 12, x: 0.5, y: 0.5, w: 1, h: 1 },
        // cursor que parpadea
        F('e9', 'post', 'rect', '#3dff8f', 0.9, 0.87, 0.035, 0.07, { anims: [{ fx: 'blink', by: 'time', amt: 1, per: 1.1 }] }),
      ],
    }),
  },
  null,
  {
    preset: 'Diario', name: 'Martina Sosa', handle: '@martu.anota', time: 'hace 1 h', likes: 131, comments: 17,
    runs: [{ t: 'hoy el colectivo pasó ', s: 'base' }, { t: 'justo', s: 't1' }, { t: ' cuando llegué a la parada. lo anoto acá porque mañana no me lo voy a creer ni yo.', s: 'base' }],
    s: custom('Diario', {
      textStyles: [{ id: 't1', name: 'Subrayado', color: 'accent', scale: 1.15, bold: true }, { id: 't2', name: 'Fecha', scale: 1.6, color: '#e9b9a6', bold: true }],
      layers: [
        F('e1', 'feed', 'rect', '#f6efe0', 0.5, 0.5, 1, 1),
        F('e2', 'feed', 'circle', '#f3d2c1', 0.85, 0.2, 0.7, 0.7, { soft: 0.3 }),
        { id: 'e3', kind: 'tex', space: 'feed', tex: 'dots', color: '#c9b48f', alpha: 0.25, scale: 22, x: 0.5, y: 0.5, w: 1, h: 1 },
        F('e6', 'around', 'rect', '#ece2cc', 0.52, 0.53, 1, 1, { anims: [{ fx: 'rock', by: 'scroll', amt: 0.12, cyc: 0.5 }] }),
        // cinta de papel con rayas y un corazón que late, delante del post
        F('e7', 'around', 'rect', '#f6b8c8', 0.5, -0.01, 0.34, 0.07, { front: true }),
        { id: 'e8', kind: 'tex', in: 'e7', tex: 'stripes', color: '#ffffff', alpha: 0.5, scale: 10, x: 0.5, y: 0.5, w: 1, h: 1 },
        F('e9', 'around', 'heart', '#d23b5a', 0.96, 0.92, 0.17, 0.13, { front: true, anims: [{ fx: 'pulse', by: 'time', amt: 0.35, per: 1.2 }] }),
        F('e10', 'post', 'rect', '#fffdf6', 0.5, 0.5, 1, 1),
        { id: 'e11', kind: 'tex', space: 'post', tex: 'lines', color: '#5b8bd6', alpha: 0.35, scale: 34, x: 0.5, y: 0.5, w: 1, h: 1 },
        F('e12', 'post', 'rect', '#e8a0a0', 0.09, 0.5, 0.006, 1),
        // fecha grande arriba a la derecha, con renglones rojos dentro de las letras
        { id: 'e4', kind: 'text', space: 'post', text: '28·11', ts: 't2', align: 'right', x: 0.76, y: 0.1, w: 0.42, h: 0.16 },
        { id: 'e5', kind: 'tex', in: 'e4', tex: 'lines', color: '#d23b5a', alpha: 0.6, scale: 6, x: 0.5, y: 0.5, w: 1, h: 1 },
      ],
    }),
  },
  {
    preset: 'Brutal', name: 'Rami Ocampo', handle: '@rami.hace.ruido', time: 'hace 3 h', likes: 22, comments: 41,
    runs: [{ t: 'Vendo batería.', s: 't1' }, { t: '\nNo pregunten por qué. ', s: 'base' }, { t: 'Los vecinos saben.', s: 't2' }],
    s: custom('Brutal', {
      textStyles: [{ id: 't1', name: 'Grito', scale: 1.7, tracking: -0.02 }, { id: 't2', name: 'Chiquito', font: 'spacemono', scale: 0.65, upper: false }, { id: 't3', name: 'Sticker', scale: 0.95, color: '#ffffff' }],
      layers: [
        F('e1', 'feed', 'rect', '#111111', 0.5, 0.5, 1, 1),
        F('e2', 'feed', 'rect', '#ffe600', 0.25, 0.35, 0.45, 0.45, { anims: [{ fx: 'spin', by: 'scroll', cyc: 0.5 }] }),
        F('e3', 'feed', 'rect', '#ff3d00', 0.78, 0.72, 0.35, 0.35, { anims: [{ fx: 'spin', by: 'scroll', cyc: 0.75 }] }),
        { id: 'e4', kind: 'tex', space: 'feed', tex: 'stripes', color: '#ffffff', alpha: 0.05, scale: 30, x: 0.5, y: 0.5, w: 1, h: 1 },
        // estrella de oferta delante del post, con el texto recortado por la estrella
        F('e5', 'around', 'star', '#ff3d00', 0.9, 0.02, 0.4, 0.34, { front: true, anims: [{ fx: 'rock', by: 'time', amt: 0.3, per: 1.6 }] }),
        { id: 'e6', kind: 'text', in: 'e5', text: '¡OJO!', ts: 't3', align: 'center', x: 0.5, y: 0.56, w: 1, h: 0.5 },
        F('e7', 'post', 'rect', '#ffe600', 0.5, 0.5, 1, 1),
        { id: 'e8', kind: 'tex', space: 'post', shape: 'tri', tex: 'stripes', color: '#000000', alpha: 0.8, scale: 16, x: 0.6, y: 0.95, w: 0.3, h: 0.14 },
        // el bombo: un grupo de círculos que late; los negros toman el color del grupo
        { id: 'e9', kind: 'group', space: 'post', color: '#000000', x: 0.95, y: 0.97, w: 0.3, h: 0.3, anims: [{ fx: 'pulse', by: 'time', amt: 0.12, per: 0.55 }] },
        F('e10', 'post', 'circle', '#000000', 0.5, 0.5, 1, 1, { in: 'e9', inh: ['color'] }),
        F('e11', 'post', 'circle', '#ff3d00', 0.5, 0.5, 0.72, 0.72, { in: 'e9' }),
        F('e12', 'post', 'circle', '#000000', 0.5, 0.5, 0.2, 0.2, { in: 'e9', inh: ['color'] }),
      ],
    }),
  },
  {
    preset: 'Y2K', name: 'Sofía Benítez', handle: '@sofi.brilla', time: 'hace 5 h', likes: 312, comments: 58,
    // una galería de tres imágenes entre sus dos párrafos
    gallery: { at: 1, items: SOFI_PICS.map((_, i) => ({ id: 'm' + (i + 1), type: 'image', ar: 0.8 })) },
    media: Object.fromEntries(SOFI_PICS.map((x, i) => ['m' + (i + 1), svgURL(x)])),
    runs: [{ t: 'y2k nunca murió.', s: 't2' }, { t: '\nsolo se fue a cargar la batería del celu y ya vuelve.', s: 'base' }],
    s: custom('Y2K', {
      textStyles: [{ id: 't1', name: 'Sticker', font: 'bungee', scale: 2.3, color: '#ff3fae' }, { id: 't2', name: 'Grande', scale: 1.35, color: 'accent' }],
      layers: [
        F('e1', 'feed', 'rect', '#ffd6f1', 0.5, 0.5, 1, 1),
        F('e2', 'feed', 'circle', '#b9f0ff', 0.15, 0.85, 0.9, 0.9, { soft: 0.4 }),
        // grupo de estrellas que flotan juntas; dos toman el color del grupo
        { id: 'e3', kind: 'group', space: 'feed', color: '#fff3a8', x: 0.5, y: 0.5, w: 1, h: 1, anims: [{ fx: 'float', by: 'time', amt: 0.25, per: 5 }] },
        F('e4', 'feed', 'star', '#fff3a8', 0.85, 0.14, 0.2, 0.12, { in: 'e3', inh: ['color'], anims: [{ fx: 'spin', by: 'time', per: 12 }] }),
        F('e5', 'feed', 'star', '#fff3a8', 0.1, 0.32, 0.1, 0.06, { in: 'e3', inh: ['color'] }),
        F('e6', 'feed', 'star', '#ffffff', 0.72, 0.72, 0.12, 0.07, { in: 'e3' }),
        F('e7', 'around', 'circle', '#a8e8ff', -0.04, 0.88, 0.4, 0.36, { soft: 0.2, anims: [{ fx: 'float', by: 'time', amt: 0.4, per: 4 }] }),
        // stickers delante del post, agrupados y balanceándose juntos
        { id: 'e8', kind: 'group', space: 'around', front: true, color: '#ff3fae', x: 1.02, y: 0.12, w: 0.3, h: 0.3, anims: [{ fx: 'rock', by: 'time', amt: 0.35, per: 3 }] },
        F('e9', 'around', 'heart', '#ff3fae', 0.45, 0.55, 0.85, 0.72, { in: 'e8', inh: ['color'] }),
        F('e10', 'around', 'star', '#fff3a8', 0.85, 0.2, 0.42, 0.38, { in: 'e8' }),
        // "4EVER" con cuadros dentro de las letras y tono que cambia
        { id: 'e11', kind: 'text', space: 'around', front: true, text: '4EVER', ts: 't1', align: 'left', x: 0.32, y: 1.04, w: 0.62, h: 0.18, anims: [{ fx: 'rainbow', by: 'time', per: 6 }] },
        { id: 'e12', kind: 'tex', in: 'e11', tex: 'checker', color: '#2a1170', alpha: 0.8, scale: 8, x: 0.5, y: 0.5, w: 1, h: 1 },
        F('e13', 'post', 'rect', '#ffb3e6', 0.5, 0.5, 1, 1),
        F('e14', 'post', 'circle', '#a8e8ff', 1, 1, 1.2, 1.2, { soft: 0.8 }),
        { id: 'e15', kind: 'tex', space: 'post', tex: 'dots', color: '#ffffff', alpha: 0.55, scale: 14, x: 0.5, y: 0.5, w: 1, h: 1 },
      ],
    }),
  },
  // dreamcore: cielo pastel, nubes, piso a cuadros que se pierde, estrellas que titilan, un ojo que mira y la hora 3:33
  {
    preset: 'Dreamcore', name: 'Ámbar Quiroga', handle: '@ambar.en.loop', time: 'hace 3 h 33 min', likes: 333, comments: 0,
    runs: [{ t: '¿te acordás de este lugar?', s: 't3' }, { t: '\nyo tampoco. pero lo extraño todos los días.', s: 'base' }],
    s: custom('Limpio', {
      font: 'fraunces', size: 20, italic: true, leading: 1.5, text: '#5b4a8a', accent: '#ff8fd0', textFx: 'none',
      border: 2, borderStyle: 'dotted', borderColor: '#ffffff', radius: 26, shadow: 'glow', pad: 26, tilt: 0, galRadius: 26,
      textStyles: [{ id: 't1', name: 'Eco', font: 'vt323', scale: 1.9, color: '#a9c8ff', fx: 'glow' }, { id: 't2', name: 'Susurro', font: 'vt323', scale: 1, color: '#ffffff', fx: 'glow' }, { id: 't3', name: 'Pregunta', scale: 1.15, color: 'accent', bold: true }],
      layers: [
        F('e1', 'feed', 'rect', '#bfe3ff', 0.5, 0.5, 1, 1),
        F('e2', 'feed', 'circle', '#ffd1ec', 0.5, 1.05, 1.6, 0.8, { soft: 0.5 }),
        F('e3', 'feed', 'circle', '#fff7c2', 0.8, 0.12, 0.25, 0.14, { soft: 0.25, anims: [{ fx: 'pulse', by: 'time', amt: 0.2, per: 6 }] }),
        // nubes: un grupo blanco que se desplaza despacio; todas toman el color del grupo
        { id: 'e4', kind: 'group', space: 'feed', color: '#ffffff', x: 0.5, y: 0.5, w: 1, h: 1, anims: [{ fx: 'sway', by: 'time', amt: 0.25, per: 20 }] },
        F('e5', 'feed', 'circle', '#ffffff', 0.2, 0.18, 0.35, 0.08, { in: 'e4', inh: ['color'], soft: 0.15 }),
        F('e6', 'feed', 'circle', '#ffffff', 0.32, 0.15, 0.22, 0.07, { in: 'e4', inh: ['color'], soft: 0.1 }),
        F('e7', 'feed', 'circle', '#ffffff', 0.75, 0.3, 0.4, 0.07, { in: 'e4', inh: ['color'], soft: 0.2 }),
        F('e8', 'feed', 'circle', '#ffffff', 0.62, 0.27, 0.2, 0.06, { in: 'e4', inh: ['color'], soft: 0.1 }),
        // piso a cuadros que se desvanece hacia arriba y sube con el scroll
        { id: 'e9', kind: 'tex', space: 'feed', tex: 'checker', color: '#ffffff', alpha: 0.55, scale: 44, x: 0.5, y: 0.94, w: 1, h: 0.2, soft: 0.08, anims: [{ fx: 'float', by: 'scroll', amt: 0.3, cyc: 0.5 }] },
        F('e10', 'feed', 'star', '#ffffff', 0.12, 0.42, 0.04, 0.025, { anims: [{ fx: 'blink', by: 'time', amt: 0.9, per: 2.3 }] }),
        F('e11', 'feed', 'star', '#ffffff', 0.9, 0.55, 0.05, 0.03, { anims: [{ fx: 'blink', by: 'time', amt: 0.9, per: 3.1 }] }),
        // halo detrás del post
        F('e12', 'around', 'circle', '#fff6b3', 0.5, 0.5, 1.25, 1.2, { soft: 0.25, anims: [{ fx: 'pulse', by: 'time', amt: 0.08, per: 5 }] }),
        // el ojo: un grupo que flota; el iris va dentro del blanco del ojo (que lo recorta) y mira de un lado a otro
        // mantiene su forma (keep): no se alarga si el post se alarga
        { id: 'e13', kind: 'group', space: 'around', front: true, keep: true, color: '#ffffff', x: 0.83, y: 0.86, w: 0.3, h: 0.14, anims: [{ fx: 'float', by: 'time', amt: 0.3, per: 4.5 }] },
        F('e14', 'around', 'circle', '#ffffff', 0.5, 0.5, 1, 0.62, { in: 'e13', inh: ['color'] }),
        F('e15', 'around', 'circle', '#7ec8ff', 0.5, 0.5, 0.34, 0.95, { in: 'e14', anims: [{ fx: 'sway', by: 'time', amt: 0.6, per: 5 }] }),
        F('e16', 'around', 'circle', '#1b1033', 0.5, 0.5, 0.45, 0.45, { in: 'e15' }),
        F('e17', 'around', 'circle', '#ffffff', 0.68, 0.32, 0.22, 0.22, { in: 'e15' }),
        // frase que aparece y desaparece debajo del post
        { id: 'e18', kind: 'text', space: 'around', front: true, text: 'no deberías estar acá', ts: 't2', align: 'right', x: 0.6, y: 1.07, w: 0.8, h: 0.08, anims: [{ fx: 'blink', by: 'time', amt: 0.8, per: 5 }] },
        F('e19', 'post', 'rect', '#fdf6ff', 0.5, 0.5, 1, 1),
        F('e20', 'post', 'circle', '#d9ecff', 0, 0, 1, 0.9, { soft: 0.5 }),
        F('e21', 'post', 'circle', '#ffe0f3', 1, 1, 1, 0.9, { soft: 0.5 }),
        { id: 'e22', kind: 'tex', space: 'post', tex: 'grain', color: '#5b4a8a', alpha: 0.18, x: 0.5, y: 0.5, w: 1, h: 1 },
        // "3:33" con un brillo tornasolado dentro de las letras
        { id: 'e23', kind: 'text', space: 'post', text: '3:33', ts: 't1', align: 'right', x: 0.78, y: 0.12, w: 0.4, h: 0.18 },
        F('e24', 'post', 'circle', '#ff8fd0', 0.3, 0.5, 0.9, 1.4, { in: 'e23', soft: 0.3, anims: [{ fx: 'rainbow', by: 'time', per: 5 }] }),
      ],
    }),
  },
  // Frutiger Aero: cielo brillante, destellos, colinas verdes, burbujas con reflejo, un orbe de vidrio y un post brillante
  {
    preset: 'Frutiger Aero', name: 'Tomás Aguirre', handle: '@tomi.aero', time: 'hace 2 días', likes: 207, comments: 23,
    runs: [{ t: 'extraño cuando la tecnología parecía hecha de ', s: 'base' }, { t: 'agua, burbujas y pasto recién cortado', s: 't1' }, { t: '.', s: 'base' }],
    s: custom('Limpio', {
      font: 'inter', size: 18, leading: 1.5, text: '#0b3d62', accent: '#1590d8', textFx: 'none',
      border: 1, borderStyle: 'solid', borderColor: '#ffffff', radius: 22, shadow: 'soft', pad: 24, tilt: 0, galRadius: 18,
      textStyles: [{ id: 't1', name: 'Brillo', color: 'accent', bold: true }, { id: 't2', name: 'Aero', font: 'unbounded', scale: 1.5, color: '#1590d8', bold: true }],
      layers: [
        F('e1', 'feed', 'rect', '#4fc2ff', 0.5, 0.5, 1, 1),
        F('e2', 'feed', 'circle', '#e9fbff', 0.5, -0.05, 1.6, 0.9, { soft: 0.45 }),
        F('e3', 'feed', 'circle', '#ffffff', 0.82, 0.1, 0.18, 0.1, { soft: 0.2, anims: [{ fx: 'pulse', by: 'time', amt: 0.15, per: 4 }] }),
        // destellos de lente: un grupo que se corre con el scroll
        { id: 'e4', kind: 'group', space: 'feed', color: '#ffffff', x: 0.5, y: 0.5, w: 1, h: 1, anims: [{ fx: 'sway', by: 'scroll', amt: 0.4, cyc: 0.5 }] },
        F('e5', 'feed', 'circle', '#ffffff', 0.7, 0.2, 0.06, 0.035, { in: 'e4', inh: ['color'], soft: 0.03 }),
        F('e6', 'feed', 'circle', '#ffffff', 0.6, 0.3, 0.03, 0.02, { in: 'e4', inh: ['color'] }),
        F('e7', 'feed', 'circle', '#ffffff', 0.52, 0.4, 0.09, 0.05, { in: 'e4', inh: ['color'], soft: 0.08 }),
        // colinas
        F('e8', 'feed', 'circle', '#7ed957', 0.3, 1.05, 1.6, 0.42, { soft: 0.04 }),
        F('e9', 'feed', 'circle', '#43b833', 0.85, 1.1, 1.4, 0.36, { soft: 0.04 }),
        // burbujas con su reflejo, que flotan juntas
        { id: 'e10', kind: 'group', space: 'feed', color: '#bff0ff', x: 0.5, y: 0.5, w: 1, h: 1, anims: [{ fx: 'float', by: 'time', amt: 0.25, per: 6 }] },
        F('e11', 'feed', 'circle', '#bff0ff', 0.12, 0.6, 0.12, 0.066, { in: 'e10', soft: 0.04 }),
        F('e31', 'feed', 'circle', '#ffffff', 0.33, 0.3, 0.38, 0.28, { in: 'e11', soft: 0.12 }),
        F('e12', 'feed', 'circle', '#bff0ff', 0.88, 0.42, 0.08, 0.044, { in: 'e10', soft: 0.04 }),
        F('e32', 'feed', 'circle', '#ffffff', 0.33, 0.3, 0.38, 0.28, { in: 'e12', soft: 0.12 }),
        F('e13', 'feed', 'circle', '#bff0ff', 0.2, 0.82, 0.06, 0.033, { in: 'e10', soft: 0.04 }),
        F('e33', 'feed', 'circle', '#ffffff', 0.33, 0.3, 0.38, 0.28, { in: 'e13', soft: 0.12 }),
        F('e14', 'around', 'circle', '#9fe6ff', 0.5, 0.55, 1.2, 1.15, { soft: 0.22 }),
        // orbe de vidrio delante del post: un grupo con el cuerpo, el brillo de abajo y el reflejo de arriba
        { id: 'e15', kind: 'group', space: 'around', front: true, color: '#1590d8', x: 0.93, y: 0.93, w: 0.22, h: 0.36, anims: [{ fx: 'float', by: 'time', amt: 0.25, per: 3.5 }] },
        F('e16', 'around', 'circle', '#1590d8', 0.5, 0.5, 1, 1, { in: 'e15', inh: ['color'] }),
        F('e17', 'around', 'circle', '#7fe0ff', 0.5, 0.8, 0.85, 0.5, { in: 'e16', soft: 0.25 }),
        F('e18', 'around', 'circle', '#ffffff', 0.5, 0.24, 0.72, 0.38, { in: 'e16', soft: 0.08 }),
        // una burbuja suelta que sube con el scroll
        { id: 'e19', kind: 'group', space: 'around', front: true, color: '#bff0ff', x: 0, y: 0.5, w: 0.13, h: 0.21, anims: [{ fx: 'float', by: 'scroll', amt: 0.8, cyc: 0.5 }] },
        F('e20', 'around', 'circle', '#bff0ff', 0.5, 0.5, 1, 1, { in: 'e19', soft: 0.04 }),
        F('e34', 'around', 'circle', '#ffffff', 0.33, 0.3, 0.38, 0.28, { in: 'e20', soft: 0.12 }),
        F('e21', 'post', 'rect', '#f2fbff', 0.5, 0.5, 1, 1),
        F('e22', 'post', 'circle', '#bfe9ff', 0.5, 1.1, 1.4, 0.7, { soft: 0.4 }),
        // reflejo brillante en la mitad de arriba
        F('e23', 'post', 'rect', '#ffffff', 0.5, 0.16, 1, 0.32, { soft: 0.08 }),
        // "aero" con las letras de vidrio: verde abajo, reflejo arriba
        { id: 'e24', kind: 'text', space: 'post', text: 'aero', ts: 't2', align: 'right', x: 0.8, y: 0.12, w: 0.36, h: 0.16 },
        F('e25', 'post', 'rect', '#43b833', 0.5, 0.85, 1, 0.5, { in: 'e24', soft: 0.12 }),
        F('e26', 'post', 'rect', '#ffffff', 0.5, 0.18, 1, 0.32, { in: 'e24', soft: 0.06 }),
      ],
    }),
  },
];
export const MINE_INDEX = SAMPLE.indexOf(null);

// Los estilos de los posts de ejemplo también son estilos completos (reemplazan al del mismo nombre o se agregan al final).
export const PRESETS = BASE_PRESETS.slice();
for (const p of SAMPLE) {
  if (!p || !p.preset) continue;
  const i = PRESETS.findIndex((x) => x[0] === p.preset);
  if (i >= 0) PRESETS[i] = [p.preset, p.s];
  else PRESETS.push([p.preset, p.s]);
}

export const DEFAULT_RUNS = [
  { t: 'Primer post en Soulnet.', s: 't1' },
  { t: '\nTodavía no sé qué estética me representa, así que voy a probarlas ', s: 'base' },
  { t: 'todas', s: 't2' },
  { t: ' hasta que alguna se sienta mía.', s: 'base' },
];

// Aplicar un estilo completo: reemplaza todo menos los estilos de texto. Si sus campos de texto (o grupos) usan estilos
// de texto propios del preset, esos se agregan a los tuyos: si ya tenés uno idéntico salvo el nombre, se reusa;
// si el nombre ya está ocupado, se numera ("Susurro 2"). Los tuyos no cambian.
export function presetWith(ps, mine, runs) {
  const out = mine.map((t) => ({ ...t }));
  const map = {};
  const same = (a, b) => JSON.stringify({ ...a, id: 0, name: '' }) === JSON.stringify({ ...b, id: 0, name: '' });
  let mx = Math.max(0, ...[...out.map((t) => t.id), ...runs.map((r) => r.s)].map((x) => +String(x).slice(1) || 0));
  // (en un perfil, también el estilo de texto del nombre)
  for (const id of new Set([...ps.layers.map((l) => l.ts), ps.nameTs].filter((x) => x && x !== 'base'))) {
    const t = ps.textStyles.find((x) => x.id === id);
    if (!t) continue;
    const m = out.find((c) => same(c, t));
    if (m) { map[id] = m.id; continue; }
    const nid = 't' + ++mx;
    let nm = t.name;
    let n = 2;
    while (out.some((c) => c.name === nm)) nm = t.name.slice(0, 15) + ' ' + n++;
    out.push({ ...t, id: nid, name: nm });
    map[id] = nid;
  }
  return {
    ...ps,
    ...(map[ps.nameTs] ? { nameTs: map[ps.nameTs] } : {}),
    layers: ps.layers.map((l) => (l.ts && map[l.ts] ? { ...l, ts: map[l.ts] } : l)),
    textStyles: out,
  };
}

// ---------- paletas ----------
// bg1: la primera figura del post; bg2: las demás figuras (post y alrededor) y los grupos; texColor: las texturas.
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

// Una paleta pinta la primera figura del post con su color principal, las demás figuras (post y alrededor, también las
// que están dentro de otras) y los grupos con el secundario, y las texturas con su color de textura.
// No toca el Fondo, ni textos ni imágenes. En un perfil, la primera figura de las pestañas también lleva el principal.
export function palColors(layers, p) {
  const k = { post: 0, tabs: 0 };
  return layers.map((l) => {
    if (l.space === 'feed' || l.kind === 'text' || l.kind === 'image') return l.color;
    if (l.kind === 'tex') return p.texColor;
    if (l.kind === 'group') return p.bg2;
    return l.space in k && k[l.space]++ === 0 ? p.bg1 : p.bg2;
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

// Clave para saber qué estilo completo está aplicado: no cuentan los estilos de texto (ni a cuál apuntan los textos).
export const look = (s) => {
  const { textStyles, ...r } = s;
  return JSON.stringify(r, (k, v) => (k === 'ts' || k === 'nameTs' ? undefined : v));
};

// Sorpréndeme: cambia tipografía, colores, marco y las figuras y texturas del post (con lo que tienen dentro).
// Se conservan los textos, las imágenes (con lo que tienen dentro), los grupos, los estilos de texto y lo de Fondo y
// Alrededor; si el contenedor de un texto o una imagen se reemplaza, queda suelto en el post, en su mismo lugar.
// En un perfil, además, la disposición, la forma del avatar y la del botón, el indicador y las figuras y texturas de las pestañas.
const pick = (a) => a[Math.floor(Math.random() * a.length)];
export function surprise(s) {
  const f = pick(FONTS);
  const pal = pick(PALS)[1];
  const { bg1, bg2, texColor, ...prest } = pal;
  const profile = s.type === 'profile';
  const layers = full(bg1);
  const k = pick([0, 1, 1, 2]);
  for (let i = 0; i < k; i++) {
    const w = pick([0.7, 1, 1.3]);
    layers.push({ shape: pick(['circle', 'circle', 'circle', 'hex', 'star', 'diamond']), color: i ? pal.accent : bg2, x: pick([0, 1, 0.2, 0.8]), y: pick([0, 1, 0.15, 0.85]), w, h: w, soft: pick([0.3, 0.5, 0.7]) });
  }
  const tx = pick(['none', 'none', 'dots', 'grid', 'stripes', 'checker', 'lines', 'scan', 'grain']);
  if (tx !== 'none') layers.push({ kind: 'tex', tex: tx, color: texColor, alpha: pick([0.1, 0.18, 0.3]), scale: pick([12, 18, 26]) });
  const gone = new Set();
  const mark = (l) => {
    if (l.kind === 'text' || l.kind === 'image' || l.kind === 'group') return;
    gone.add(l.id);
    kidsOf(s, l).forEach(mark);
  };
  roots(s, 'post').forEach(mark);
  if (profile) roots(s, 'tabs').forEach(mark);
  const keep = s.layers.filter((l) => (l.space === 'post' || l.space === 'tabs') && !gone.has(l.id)).map((l) => {
    if (l.in && gone.has(l.in)) {
      const o = { ...l, ...absBox(s, l) };
      delete o.in;
      return o;
    }
    return { ...l };
  });
  const tabs = [];
  if (profile) {
    tabs.push(...full(bg1));
    if (Math.random() < 0.4) tabs.push({ shape: pick(['circle', 'hex', 'diamond']), color: bg2, x: pick([0, 1]), y: 0.5, w: pick([0.3, 0.5]), h: pick([1, 1.6]), soft: pick([0.3, 0.5]) });
    if (Math.random() < 0.3) tabs.push({ kind: 'tex', tex: pick(['dots', 'grid', 'stripes', 'checker']), color: texColor, alpha: pick([0.1, 0.18]), scale: pick([10, 14]) });
  }
  return {
    ...s,
    ...prest,
    ...(profile ? {
      layout: pick(ENUM.layout), avShape: pick(['circle', 'circle', ...ENUM.avShape]), followShape: pick(ENUM.followShape),
      tabMark: pick(ENUM.tabMark), tabMarkRadius: pick([0, 8, 22]),
    } : {}),
    layers: [
      ...s.layers.filter((l) => l.space !== 'post' && l.space !== 'tabs'),
      ...layers.map((l) => ({ ...l, space: 'post' })), ...tabs.map((l) => ({ ...l, space: 'tabs' })), ...keep,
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
