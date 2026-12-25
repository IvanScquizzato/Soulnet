import { clean, cleanRuns, DEF, SHAPEK, AFXK, TEXK } from '../../../../packages/model/src/index.js';
import { createRequire } from 'module'; const require = createRequire(import.meta.url);
const TEST_PNG = '';
const SAMPLES = require('../../src/data/samples.json');
// Posts generados para la prueba de rendimiento (docs/tecnologia.md, "Prueba de rendimiento").
// Todo sale de una semilla fija: cada corrida da exactamente los mismos posts. Todo pasa por clean().
// Lo usan la app (Skia) y la página de referencia de la web, así las dos dibujan lo mismo.

// generador con semilla (mulberry32)
export function rng(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (a0, b0) => a0 + (b0 - a0) * r();
  r.pick = (l) => l[Math.floor(r() * l.length)];
  r.int = (a0, b0) => Math.floor(r.range(a0, b0 + 1));
  return r;
}

const BYS = ['time', 'scroll', 'both'];
const PAL = ['#ff38d1', '#6b47ff', '#3a55e8', '#12a46f', '#3dff8f', '#2ef2ff', '#ffe600', '#ff9f1c', '#ff5a36', '#ffb3e6', '#c6ebfc', '#fff9c4', '#1d1a52', '#5a1a0f'];

const WORDS = ('la luz de la tarde entra por la ventana y todo parece más lento hoy probé una receta nueva salió mal pero el '
  + 'olor quedó en toda la casa mañana vuelvo a intentarlo con menos azúcar y más paciencia el colectivo tardó una hora '
  + 'y igual llegué a tiempo nadie sabe cómo funciona el tiempo en esta ciudad').split(' ');
function words(r, n) {
  const out = [];
  let len = 0;
  while (len < n) { const w = r.pick(WORDS); out.push(w); len += w.length + 1; }
  return out.join(' ');
}

// 4 animaciones que recorren los 9 efectos y los 3 modos (k: el número de elemento, para repartirlos parejo)
function anims(r, k, onlyBy = null) {
  return [0, 1, 2, 3].map((j) => ({
    fx: AFXK[(k * 4 + j) % AFXK.length],
    by: onlyBy || BYS[(k + j) % 3],
    amt: +r.range(0.15, 0.55).toFixed(2),
    per: +r.range(2, 9).toFixed(2),
    cyc: +r.range(0.3, 1.4).toFixed(2),
  }));
}

// Un post exigente con `n` elementos. opts: { seed, textLen, texts (campos de texto con máscara de letras),
// groups (cadenas de grupos con herencia), fondo, front, behind }
export function heavyPost(n, opts = {}) {
  const r = rng(opts.seed ?? 1);
  const layers = [];
  let id = 0;
  const nid = () => 'e' + ++id;
  const left = () => n - layers.length;
  const fig = (o) => ({ kind: 'fig', shape: r.pick(SHAPEK), color: r.pick(PAL), soft: +r.range(0.04, 0.2).toFixed(2), ...o });
  const add = (o) => { const l = { id: nid(), ...o, anims: anims(r, layers.length, o.by) }; delete l.by; layers.push(l); return l; };

  const nFondo = opts.fondo ?? Math.max(1, Math.round(n * 0.1));
  const nFront = opts.front ?? Math.max(1, Math.round(n * 0.1));
  const nBehind = opts.behind ?? Math.max(1, Math.round(n * 0.05));
  const nTexts = opts.texts ?? Math.max(1, Math.round(n * 0.06));
  const nGroups = opts.groups ?? Math.max(1, Math.round(n * 0.03));

  // Fondo: un rectángulo que cubre todo y figuras grandes con transición
  add({ space: 'feed', ...fig({ shape: 'rect', color: r.pick(['#0d0b2e', '#05010c', '#1d1a52', '#0f1c15']) }), x: 0.5, y: 0.5, w: 1.3, h: 1.3, soft: 0.05 });
  for (let i = 1; i < nFondo; i++) add({ space: 'feed', ...fig(), x: r(), y: r(), w: r.range(0.3, 0.8), h: r.range(0.3, 0.8), soft: +r.range(0.1, 0.35).toFixed(2) });
  // Alrededor, detrás del post
  for (let i = 0; i < nBehind; i++) add({ space: 'around', ...fig(), x: r.pick([-0.05, 1.05]), y: r(), w: r.range(0.15, 0.35), h: r.range(0.1, 0.25) });
  // Alrededor, delante del post: animados con scroll
  for (let i = 0; i < nFront; i++) add({ space: 'around', front: true, ...fig(), x: r.range(-0.08, 1.08), y: r.pick([r.range(-0.08, 0.1), r.range(0.9, 1.08)]), w: r.range(0.08, 0.2), h: r.range(0.05, 0.12), by: r() < 0.5 ? 'scroll' : 'both' });
  // Dentro del post: un fondo
  add({ space: 'post', ...fig({ shape: 'rect', color: r.pick(['#fff4fa', '#0c0418', '#f1ede2', '#07150d']) }), x: 0.5, y: 0.5, w: 1, h: 1, soft: 0.03 });
  // campos de texto con máscara de letras: adentro, una textura y una imagen
  for (let i = 0; i < nTexts && left() >= 3; i++) {
    const t = add({ space: 'post', kind: 'text', text: r.pick(['soul', 'net', 'luz', 'hoy', 'sí', 'wow', 'mar']), ts: ['t1', 't2', 't3'][i % 3], align: 'center', x: r.range(0.2, 0.8), y: r.range(0.15, 0.85), w: r.range(0.35, 0.6), h: r.range(0.12, 0.2) });
    add({ in: t.id, kind: 'tex', tex: TEXK[i % TEXK.length], shape: r.pick(SHAPEK), color: r.pick(PAL), alpha: 0.6, scale: r.int(8, 24), soft: 0.1, x: 0.35, y: 0.5, w: 0.8, h: 1 });
    add({ in: t.id, kind: 'image', src: 'a1', shape: r.pick(SHAPEK), fit: 'cover', soft: 0.1, x: 0.7, y: 0.5, w: 0.6, h: 1 });
  }
  // grupos con herencia: grupo > figura (hereda color y forma) > figura > textura, 3 niveles
  for (let i = 0; i < nGroups && left() >= 4; i++) {
    const g = add({ space: 'post', kind: 'group', shape: r.pick(SHAPEK), color: r.pick(PAL), soft: 0.12, ts: 'base', x: r.range(0.2, 0.8), y: r.range(0.2, 0.8), w: 0.5, h: 0.4 });
    const a = add({ in: g.id, ...fig(), inh: ['color', 'shape'], x: 0.5, y: 0.5, w: 0.9, h: 0.9 });
    const b = add({ in: a.id, ...fig(), x: 0.5, y: 0.5, w: 0.6, h: 0.6 });
    add({ in: b.id, kind: 'tex', tex: r.pick(TEXK), shape: r.pick(SHAPEK), color: '#ffffff', alpha: 0.5, scale: 10, soft: 0.1, x: 0.5, y: 0.5, w: 1, h: 1 });
  }
  // el resto: figuras, texturas e imágenes de todas las formas, algunas con algo dentro
  for (let k = 0; left() > 0; k++) {
    const kind = k % 5 === 3 ? 'tex' : k % 7 === 5 ? 'image' : 'fig';
    // (big: elementos grandes, de la mitad del post o más, encimados)
    const o = { space: 'post', ...fig(), kind, x: r(), y: r(), w: opts.big ? r.range(0.5, 1) : r.range(0.1, 0.4), h: opts.big ? r.range(0.5, 1) : r.range(0.06, 0.25) };
    if (kind === 'tex') Object.assign(o, { tex: TEXK[k % TEXK.length], alpha: +r.range(0.2, 0.6).toFixed(2), scale: r.int(8, 30) });
    if (kind === 'image') Object.assign(o, { src: 'a1', fit: 'cover' });
    const l = add(o);
    if (k % 4 === 0 && left() > 0) add({ in: l.id, ...fig(), x: 0.5, y: 0.5, w: 0.6, h: 0.6 });
  }

  const s = clean({
    ...DEF,
    font: r.pick(['inter', 'fraunces', 'unbounded', 'spacemono']), size: 18, leading: 1.45, text: '#16161a', accent: '#ff38d1', textFx: 'none',
    textStyles: [
      { id: 't1', name: 'Brillo', font: 'archivo', scale: 2.4, color: '#ffffff', bold: true, fx: 'glow' },
      { id: 't2', name: 'Contorno', font: 'bungee', scale: 2.2, color: '#ffe600', fx: 'outline' },
      { id: 't3', name: '3D', font: 'unbounded', scale: 2.2, color: '#2ef2ff', bold: true, fx: '3d' },
    ],
    layers,
    border: 3, borderStyle: 'solid', borderColor: '#2ef2ff', borderLayer: 'over', radius: 22, pad: 26, shadow: 'glow', tilt: 1.5,
  });
  const runs = cleanRuns([
    { t: words(r, Math.max(10, (opts.textLen ?? 220) * 0.2)), s: 't1' },
    { t: '\n' + words(r, (opts.textLen ?? 220) * 0.8), s: 'base' },
  ]);
  return { s, runs, assets: { a1: TEST_PNG }, gallery: null, media: null };
}

const NAMES = ['Ana Paz', 'Bruno Ríos', 'Caro Vidal', 'Dani Sosa', 'Eli Ortiz', 'Fede Luna', 'Gabi Rey', 'Hugo Sol'];
const meta = (i) => ({ name: NAMES[i % NAMES.length], handle: '@' + NAMES[i % NAMES.length].toLowerCase().replace(/[^a-z]/g, ''), time: `hace ${i + 2} min`, likes: (i * 7) % 90, comments: i % 9 });

// los posts de ejemplo, otra vez por clean()
export const samples = () => SAMPLES.map((p) => ({ ...p, s: clean(p.s), runs: cleanRuns(p.runs) }));

export const pesado = (seed) => heavyPost(40, { seed, fondo: 4, front: 4, behind: 2, texts: 2, groups: 1, textLen: 200 });
export const extremo = (seed, n = 100, textLen = 260, big = false) => heavyPost(n, { seed, fondo: Math.max(2, Math.round(n / 10)), front: Math.max(2, Math.round(n / 10)), behind: Math.max(1, Math.round(n / 20)), texts: Math.max(1, Math.round(n * 0.06)), groups: Math.max(1, Math.round(n * 0.03)), textLen, big });

// (séptima prueba, "antes de medir") el posible error de la página de capas: un grupo con `blink` (una capa, que con
// prelayer se arma antes del cuadro) y, justo después, figuras sólidas (sin desenfoque: triángulos que leen el bloque
// blanco de su página). Si una cae en la tanda de la caja de la capa, lee un píxel de la página de capas.
export function capasPost(seed) {
  const r = rng(seed);
  let id = 0;
  const layers = [];
  const add = (o) => { const l = { id: 'c' + ++id, anims: [], ...o }; layers.push(l); return l; };
  const blink = (per) => [{ fx: 'blink', by: 'time', amt: 0.5, per, cyc: 1 }];
  const sway = [{ fx: 'sway', by: 'time', amt: 0.3, per: 3, cyc: 1 }];
  const rock = [{ fx: 'rock', by: 'time', amt: 0.3, per: 4, cyc: 1 }];
  add({ space: 'feed', kind: 'fig', shape: 'rect', color: '#1d1a52', soft: 0.05, x: 0.5, y: 0.5, w: 1.3, h: 1.3 });
  add({ space: 'post', kind: 'fig', shape: 'rect', color: '#f1ede2', soft: 0.03, x: 0.5, y: 0.5, w: 1, h: 1 });
  for (let i = 0; i < 3; i++) {
    const y = 0.2 + i * 0.3;
    const g = add({ space: 'post', kind: 'group', shape: 'rect', color: r.pick(PAL), soft: 0.1, ts: 'base', x: r.range(0.3, 0.7), y, w: 0.6, h: 0.25, anims: blink(r.range(2, 4)) });
    // (lo de adentro, animado: si no, el grupo no es una capa)
    add({ in: g.id, kind: 'fig', shape: r.pick(SHAPEK), color: r.pick(PAL), soft: 0.12, x: 0.3, y: 0.5, w: 0.5, h: 0.8, anims: sway });
    add({ in: g.id, kind: 'tex', tex: TEXK[i % TEXK.length], shape: 'rect', color: '#ffffff', alpha: 0.5, scale: 12, soft: 0.1, x: 0.7, y: 0.5, w: 0.5, h: 0.8, anims: sway });
    // las figuras sólidas, justo después del grupo (una encima de la capa y otra al lado)
    // (animadas: si no, se juntan con lo quieto en una caja y no son triángulos)
    add({ space: 'post', kind: 'fig', shape: r.pick(SHAPEK), color: r.pick(PAL), soft: 0, x: r.range(0.3, 0.7), y: y + 0.03, w: 0.2, h: 0.1, anims: rock });
    add({ space: 'post', kind: 'fig', shape: 'rect', color: r.pick(PAL), soft: 0, x: r.pick([0.12, 0.88]), y, w: 0.12, h: 0.12, anims: rock });
  }
  const s = clean({ ...DEF, font: 'inter', size: 18, text: '#16161a', layers, radius: 18, pad: 24 });
  return { s, runs: cleanRuns([{ t: words(r, 120), s: 'base' }]), assets: {}, gallery: null, media: null };
}

// Feeds de la prueba. Cada post: { key, name, handle, time, likes, comments, s, runs, assets, gallery, media }
export const SWEEP = [20, 40, 80, 160, 320];
export const FEEDS = {
  mezclada: 'Mezclada',
  extrema: 'Toda extrema',
  varios: 'Varios a la vez',
  ...Object.fromEntries(SWEEP.map((n) => ['b' + n, `Barrido ${n}`])),
};
export function feed(id) {
  if (id === 'mezclada') {
    const ex = samples();
    let e = 0;
    return Array.from({ length: 30 }, (_, i) => (i % 3 === 1
      ? { key: 'm' + i, ...meta(i), ...pesado(100 + i) }
      : { key: 'm' + i, ...ex[e++ % ex.length] }));
  }
  if (id === 'extrema') return Array.from({ length: 30 }, (_, i) => ({ key: 'x' + i, ...meta(i), ...extremo(200 + i) }));
  if (id === 'varios') return Array.from({ length: 30 }, (_, i) => ({ key: 'v' + i, ...meta(i), ...extremo(300 + i, 100, 30) }));
  if (id === 'samples') return samples().map((p, i) => ({ key: 's' + i, ...p }));
  if (id === 'capas') return Array.from({ length: 12 }, (_, i) => ({ key: 'c' + i, ...meta(i), ...capasPost(500 + i) }));
  if (id === 'uno') return [{ key: 'u0', ...meta(0), ...extremo(200) }];
  // barridos: b<n> (elementos chicos), g<n> (grandes), v<n> (3 o 4 posts en pantalla, texto corto), vg<n>
  const m = /^(b|g|v|vg)(\d+)$/.exec(id);
  if (!m) return [];
  const n = +m[2];
  const multi = m[1][0] === 'v';
  return Array.from({ length: 20 }, (_, i) => ({ key: id + '-' + i, ...meta(i), ...extremo(400 + i, n, multi ? 30 : 260, m[1].includes('g')) }));
}
