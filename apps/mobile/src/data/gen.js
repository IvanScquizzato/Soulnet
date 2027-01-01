// Posts generados para la prueba de rendimiento (docs/tecnologia.md, "Prueba de rendimiento").
// Todo sale de una semilla fija: cada corrida da exactamente los mismos posts. Todo pasa por clean().
// Lo usan la app (Skia) y la página de referencia de la web, así las dos dibujan lo mismo.
import { clean, cleanRuns, DEF, SHAPEK, AFXK, TEXK } from '@soulnet/model';
import { TEST_PNG, FINE_PNG } from './img.js';
import SAMPLES from './samples.json';
import exhibicion from './exhibicion.js';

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
  const add = (o) => { const l = { id: 'e' + ++id, anims: [], ...o }; layers.push(l); return l; }; // (duodécima prueba: antes 'c1'…, y clean() les quitaba el contenedor)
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

// (novena prueba, arreglo 1) las imágenes suavizadas: la de 128 × 128 agrandada (casi todo el ancho del post) y la de
// 512 × 512 achicada (un sexto del ancho), quietas y sin desenfoque, para compararlas con la web
function imgsPost(i) {
  const layers = [
    { id: 'e1', space: 'post', kind: 'image', src: 'a1', shape: 'rect', fit: 'cover', soft: 0, x: 0.5, y: 0.3, w: 0.9, h: 0.45 },
    { id: 'e2', space: 'post', kind: 'image', src: 'a2', shape: 'rect', fit: 'cover', soft: 0, x: 0.2, y: 0.78, w: 0.17, h: 0.12 },
    { id: 'e3', space: 'post', kind: 'image', src: 'a2', shape: 'rect', fit: 'cover', soft: 0, x: 0.5, y: 0.78, w: 0.3, h: 0.2 },
  ];
  const s = clean({ ...DEF, font: 'inter', size: 18, text: '#16161a', layers, radius: 18, pad: 24 });
  return { s, runs: cleanRuns([{ t: words(rng(900 + i), 160), s: 'base' }]), assets: { a1: TEST_PNG, a2: FINE_PNG }, gallery: null, media: null };
}

// (duodécima prueba, vin) el estilo "Vidriera": ventanas chicas con cosas mucho más grandes que ellas moviéndose detrás.
// Casi todo lo de adentro queda fuera de su contenedor, que es lo que descarta vin. Seis ventanas por post, de cuatro
// tipos que rotan con la semilla:
// - panorama: una foto de 3 × 3 veces la ventana, que pasa por detrás con el scroll y con el tiempo;
// - rueda: una textura de 2,8 × 2,8 que gira;
// - tira: un grupo con 7 figuras en fila, de las que entran 2 o 3 por vez (las demás quedan enteras afuera);
// - doble: una ventana dentro de la ventana, con su propia foto grande (lo de adentro puede salirse de cualquiera de las dos).
// Y un texto grande relleno con una foto de 3 × 3 (la máscara son las letras).
export function ventanasPost(seed) {
  const r = rng(seed);
  let id = 0;
  const layers = [];
  const add = (o) => { const l = { id: 'e' + ++id, anims: [], ...o }; layers.push(l); return l; };
  const an = (fx, by, amt, per = 4, cyc = 1) => ({ fx, by, amt, per: +per.toFixed(2), cyc });
  const [bg, card, frame] = r.pick([['#0d0b2e', '#fff4fa', '#ff38d1'], ['#0f1c15', '#f1ede2', '#12a46f'], ['#1d1a52', '#c6ebfc', '#3a55e8'], ['#5a1a0f', '#fff9c4', '#ff5a36']]);
  const photo = (o) => ({ kind: 'image', src: 'a2', fit: 'cover', shape: 'rect', soft: 0, x: 0.5, y: 0.5, ...o });
  add({ space: 'feed', kind: 'fig', shape: 'rect', color: bg, soft: 0.05, x: 0.5, y: 0.5, w: 1.3, h: 1.3 });
  for (let i = 0; i < 3; i++) add({ space: 'feed', kind: 'fig', shape: r.pick(SHAPEK), color: r.pick(PAL), soft: 0.25, x: r(), y: r(), w: r.range(0.3, 0.6), h: r.range(0.2, 0.4), anims: [an('float', 'both', 0.4, r.range(5, 9))] });
  add({ space: 'post', kind: 'fig', shape: 'rect', color: card, soft: 0, x: 0.5, y: 0.5, w: 1, h: 1 });
  const win = {
    panorama: (c) => add({ in: c.id, ...photo({ w: 3, h: 3 }), anims: [an('sway', 'scroll', 1, 4, 1), an('float', 'time', 0.8, r.range(6, 10))] }),
    rueda: (c) => {
      add({ in: c.id, kind: 'tex', tex: r.pick(TEXK), shape: 'circle', color: r.pick(PAL), alpha: 0.8, scale: r.int(12, 24), soft: 0, x: 0.5, y: 0.5, w: 2.8, h: 2.8, anims: [an('spin', 'time', 1, r.range(12, 20))] });
      add({ in: c.id, kind: 'fig', shape: 'star', color: r.pick(PAL), soft: 0, x: 0.5, y: 0.5, w: 0.5, h: 0.5, anims: [an('pulse', 'time', 0.6)] });
    },
    tira: (c) => {
      const g = add({ in: c.id, kind: 'group', shape: 'rect', color: r.pick(PAL), soft: 0, ts: 'base', x: 0.5, y: 0.5, w: 1, h: 1, anims: [an('sway', 'both', 1, r.range(5, 8), 2)] });
      for (let k = 0; k < 7; k++) add({ in: g.id, ...(k % 2 ? photo({ shape: r.pick(SHAPEK) }) : { kind: 'tex', tex: TEXK[k % TEXK.length], shape: r.pick(SHAPEK), color: r.pick(PAL), alpha: 0.8, scale: 10, soft: 0 }), x: -1 + k * 0.5, y: 0.5, w: 0.45, h: 0.7, anims: [an('rock', 'time', 0.4, r.range(2, 5))] });
    },
    doble: (c) => {
      const d = add({ in: c.id, ...photo({ shape: 'circle', x: r.pick([0.15, 0.85]), y: r.pick([0.2, 0.8]), w: 1.4, h: 1.1 }), anims: [an('orbit', 'time', 1, r.range(5, 9))] });
      add({ in: d.id, ...photo({ w: 2.4, h: 2.4 }), anims: [an('sway', 'both', 1, r.range(5, 8)), an('rock', 'time', 0.5, r.range(4, 7))] });
    },
  };
  const kinds = Object.keys(win);
  for (let i = 0; i < 6; i++) {
    // (el marco de la ventana, un poco más grande, y la ventana)
    const o = { space: 'post', x: i % 2 ? 0.75 : 0.25, y: 0.275 + Math.floor(i / 2) * 0.2, w: 0.4, h: 0.16 };
    const shape = ['rect', 'rect', 'circle', 'hex'][(seed + i) % 4];
    add({ ...o, kind: 'fig', shape, color: frame, soft: 0, w: 0.43, h: 0.18 });
    const c = add({ ...o, kind: 'fig', shape, color: bg, soft: 0, anims: i % 3 === 0 ? [an('rock', 'time', 0.15, r.range(4, 7))] : [] });
    win[kinds[(seed + i) % kinds.length]](c);
  }
  const t = add({ space: 'post', kind: 'text', text: r.pick(['VIDRIERA', 'MIRAME', 'VENTANA']), ts: 't1', align: 'center', x: 0.5, y: 0.85, w: 0.92, h: 0.13 });
  add({ in: t.id, ...photo({ w: 3, h: 3 }), anims: [an('sway', 'both', 1, r.range(5, 8)), an('float', 'time', 1, r.range(5, 8))] });
  const s = clean({
    ...DEF, font: 'inter', size: 16, text: '#16161a', accent: frame, layers, radius: 18, pad: 22, shadow: 'soft',
    textStyles: [{ id: 't1', name: 'Vidriera', font: 'archivo', scale: 2.5, color: frame, bold: true, fx: 'none' }],
  });
  // (el texto del post, corto: el alto lo da un párrafo vacío debajo, donde van las ventanas)
  return { s, runs: cleanRuns([{ t: words(r, 40) + '\n'.repeat(22), s: 'base' }]), assets: { a1: TEST_PNG, a2: FINE_PNG }, gallery: null, media: null };
}

// (duodécima prueba, verificación de las uniones) cajas grandes, que el atlas en mosaicos parte, giradas (spin, rock) y
// agrandadas (pulse, stretch), también dentro de un contenedor que gira. Con patrones y fotos: una línea en una unión se ve.
export function unionesPost(seed) {
  const r = rng(seed);
  let id = 0;
  const layers = [];
  const add = (o) => { const l = { id: 'e' + ++id, anims: [], ...o }; layers.push(l); return l; };
  const an = (fx, amt, per) => ({ fx, by: 'time', amt, per: +per.toFixed(2), cyc: 1 });
  add({ space: 'feed', kind: 'fig', shape: 'rect', color: '#1d1a52', soft: 0, x: 0.5, y: 0.5, w: 1.3, h: 1.3 });
  add({ space: 'post', kind: 'fig', shape: 'rect', color: '#f1ede2', soft: 0, x: 0.5, y: 0.5, w: 1, h: 1 });
  const fx = ['spin', 'rock', 'pulse', 'stretch'];
  for (let i = 0; i < 4; i++) {
    const o = { space: 'post', x: i % 2 ? 0.7 : 0.3, y: 0.28 + Math.floor(i / 2) * 0.44, w: r.range(0.6, 0.8), h: r.range(0.35, 0.45), soft: 0 };
    const an2 = [an(fx[(seed + i) % 4], 0.8, r.range(4, 9)), an(fx[(seed + i + 1) % 4], 0.5, r.range(4, 9))];
    if (i % 2) add({ ...o, kind: 'image', src: 'a2', fit: 'cover', shape: r.pick(['rect', 'circle']), anims: an2 });
    else {
      const c = add({ ...o, kind: 'fig', shape: r.pick(['rect', 'hex', 'star']), color: r.pick(PAL), anims: an2 });
      add({ in: c.id, kind: 'tex', tex: TEXK[(seed + i) % TEXK.length], shape: 'rect', color: '#ffffff', alpha: 0.6, scale: 14, soft: 0, x: 0.5, y: 0.5, w: 1.2, h: 1.2, anims: [an('spin', 0.6, r.range(8, 14))] });
    }
  }
  const s = clean({ ...DEF, font: 'inter', size: 18, text: '#16161a', layers, radius: 18, pad: 24 });
  return { s, runs: cleanRuns([{ t: words(r, 60) + '\n'.repeat(18), s: 'base' }]), assets: { a1: TEST_PNG, a2: FINE_PNG }, gallery: null, media: null };
}

// (lo que se mueve igual, junto) adornos copiados con la misma animación y encimados, como en un post armado a mano. Cada
// post usa un efecto (i % 9) solo o con otro. Los que giran o escalan son concéntricos; los que se corren, no. Tienen que
// juntarse todas las tandas menos las de rainbow y las del final del post: la misma animación con otro centro, con otra
// duración y con blink.
// La foto es la lisa (a1): la de líneas de 1 px (a2) cambia mucho con un corrimiento de menos de un píxel y tapa lo demás.
export const JUNTOS_FX = ['float', 'sway', 'orbit', 'rock', 'spin', 'pulse', 'stretch', 'float', 'rainbow'];
export function juntosPost(i) {
  const r = rng(800 + i);
  let id = 0;
  const layers = [];
  const add = (o) => { const l = { id: 'e' + ++id, anims: [], soft: 0, shape: 'rect', ...o }; layers.push(l); return l; };
  const fx = JUNTOS_FX[i % 9];
  const an = (f, per) => ({ fx: f, by: ['time', 'both', 'scroll'][i % 3], amt: 0.7, per, cyc: 1 });
  const lista = (per) => [an(fx, per), ...(i % 9 === 7 ? [an('rock', per + 1)] : []), ...(i >= 9 && fx !== 'sway' ? [an('sway', per + 2)] : [])];
  const centro = ['rock', 'spin', 'pulse', 'stretch'].includes(fx) || i % 9 === 7;
  add({ space: 'feed', kind: 'fig', color: '#1d1a52', x: 0.5, y: 0.5, w: 1.3, h: 1.3 });
  add({ space: 'post', kind: 'fig', color: '#f1ede2', x: 0.5, y: 0.5, w: 1, h: 1 });
  // una tanda: una figura, una textura, una foto, un texto, un grupo y una figura con algo adentro
  const tanda = (up, x, y, w, h, anims) => {
    const at = (dx, dy, k) => ({ ...up, x: centro ? x : x + dx * w, y: centro ? y : y + dy * h, w: w * k, h: h * k, anims: anims.map((a) => ({ ...a })) });
    add({ ...at(0, 0, 1), kind: 'fig', shape: r.pick(SHAPEK), color: r.pick(PAL) });
    add({ ...at(0.1, 0.05, 0.9), kind: 'tex', tex: r.pick(TEXK), shape: 'circle', color: r.pick(PAL), alpha: 0.7, scale: 14 });
    add({ ...at(-0.1, 0.05, 0.6), kind: 'image', src: 'a1', fit: 'cover', shape: r.pick(SHAPEK) });
    const g = add({ ...at(0.05, -0.05, 0.6), kind: 'group', color: r.pick(PAL), ts: 'base' });
    add({ in: g.id, kind: 'fig', shape: 'star', color: r.pick(PAL), x: 0.3, y: 0.4, w: 0.5, h: 0.6 });
    add({ in: g.id, kind: 'fig', shape: 'circle', color: r.pick(PAL), x: 0.7, y: 0.6, w: 0.5, h: 0.5 });
    const c = add({ ...at(0, 0.1, 0.4), kind: 'fig', shape: 'hex', color: r.pick(PAL) });
    add({ in: c.id, kind: 'tex', tex: 'checker', color: '#ffffff', alpha: 0.6, scale: 10, x: 0.5, y: 0.5, w: 1, h: 1 });
    add({ ...at(0, 0, 0.9), kind: 'text', text: 'COPIA', ts: 't1', align: 'center' });
  };
  tanda({ space: 'post' }, 0.3, 0.3, 0.42, 0.26, lista(4));
  // dentro de un contenedor que se mueve por su cuenta
  const box = add({ space: 'post', kind: 'fig', shape: 'circle', color: '#c6ebfc', x: 0.72, y: 0.36, w: 0.46, h: 0.4, anims: [{ fx: 'rock', by: 'time', amt: 0.4, per: 5, cyc: 1 }] });
  tanda({ in: box.id }, 0.5, 0.5, 0.7, 0.6, lista(3));
  tanda({ space: 'around', front: true }, 0.9, 0.95, 0.3, 0.2, lista(6));
  // lo que no se junta
  const no = (o) => add({ space: 'post', kind: 'fig', shape: 'circle', color: r.pick(PAL), y: 0.78, w: 0.16, h: 0.12, ...o });
  no({ x: 0.2, anims: [an('spin', 4)] }); no({ x: 0.24, shape: 'star', anims: [an('spin', 4)] });
  no({ x: 0.45, anims: [an('float', 3)] }); no({ x: 0.45, shape: 'star', anims: [an('float', 4)] });
  no({ x: 0.7, anims: [an('blink', 3)] }); no({ x: 0.72, shape: 'star', anims: [an('blink', 3)] });
  const s = clean({
    ...DEF, font: 'inter', size: 18, text: '#16161a', layers, radius: 18, pad: 24,
    textStyles: [{ id: 't1', name: 'Copia', font: 'archivo', scale: 1.3, color: '#16161a', bold: true, fx: ['none', '3d', 'outline', 'glow'][i % 4] }],
  });
  return { s, runs: cleanRuns([{ t: words(r, 40) + '\n'.repeat(16), s: 'base' }]), assets: { a1: TEST_PNG, a2: FINE_PNG }, gallery: null, media: null };
}

// (decimoctava prueba) lo que está dentro de un elemento del Fondo, que se recorta con la forma de su contenedor: las 8
// formas, un texto, una textura y una imagen como contenedores, hasta 3 niveles, girados y agrandados, y con otra forma en el
// post siguiente (a mitad de la transformación el recorte no es convexo, y hasta se cruza a sí mismo). El post no tiene
// tarjeta, así el Fondo se ve entero.
export function recortesPost(i) {
  const r = rng(900 + i);
  let id = 0;
  const layers = [];
  const add = (o) => { const l = { id: 'e' + ++id, anims: [], ...o }; layers.push(l); return l; };
  const an = (fx, amt, per, by = 'time') => ({ fx, by, amt: +amt.toFixed(2), per: +per.toFixed(2), cyc: 1 });
  const FX = ['spin', 'rock', 'pulse', 'stretch', 'orbit', 'sway'];
  const mov = () => (r() < 0.7 ? [an(r.pick(FX), r.range(0.2, 0.8), r.range(3, 9), r.pick(BYS))] : []);
  const caja = (a, b) => ({ x: +r.range(0.1, 0.9).toFixed(3), y: +r.range(0.1, 0.9).toFixed(3), w: +r.range(a, b).toFixed(3), h: +r.range(a, b).toFixed(3) });
  // (lo de adentro: nítido, desenfocado, con patrón, con letras y con una foto; más grande que el contenedor o más chico)
  const dentro = (c, n) => {
    const que = r.int(0, 4), o = { in: c.id, ...caja(0.4, 1.6), anims: mov() };
    if (que === 0) return add({ ...o, kind: 'fig', shape: r.pick(SHAPEK), color: r.pick(PAL), soft: 0 });
    if (que === 1) return add({ ...o, kind: 'fig', shape: r.pick(SHAPEK), color: r.pick(PAL), soft: +r.range(0.05, 0.3).toFixed(2) });
    if (que === 2) return add({ ...o, kind: 'tex', tex: r.pick(TEXK), shape: r.pick(SHAPEK), color: r.pick(PAL), alpha: 0.8, scale: r.int(10, 24), soft: 0.05 });
    if (que === 3) return add({ ...o, kind: 'text', text: r.pick(['FONDO', 'HOLA', 'RECORTE']), ts: 'base', align: 'center' });
    return add({ ...o, kind: 'image', src: n % 2 ? 'a1' : 'a2', fit: 'cover', shape: r.pick(SHAPEK), soft: 0 });
  };
  add({ space: 'feed', kind: 'fig', shape: 'rect', color: r.pick(['#1d1a52', '#0f1c15', '#5a1a0f', '#c6ebfc']), soft: 0.05, x: 0.5, y: 0.5, w: 1.3, h: 1.3 });
  for (let k = 0; k < 5; k++) {
    const o = { space: 'feed', x: [0.28, 0.72, 0.5, 0.25, 0.75][k], y: [0.18, 0.3, 0.52, 0.76, 0.82][k], w: +r.range(0.4, 0.7).toFixed(3), h: +r.range(0.2, 0.36).toFixed(3), anims: mov() };
    const sh = SHAPEK[(i * 3 + k) % SHAPEK.length], que = (i + k) % 7;
    const c = que === 4 ? add({ ...o, kind: 'tex', tex: r.pick(TEXK), shape: sh, color: r.pick(PAL), alpha: 0.9, scale: 14, soft: 0 })
      : que === 5 ? add({ ...o, kind: 'image', src: 'a2', fit: 'cover', shape: sh, soft: 0.04 })
        : que === 6 ? add({ ...o, kind: 'text', text: 'SOUL', ts: 'base', align: 'center' })
          : add({ ...o, kind: 'fig', shape: sh, color: r.pick(PAL), soft: k % 2 ? 0 : 0.06 });
    for (let n = 0; n < 3; n++) {
      const d = dentro(c, n);
      if (n < 2) { const e = dentro(d, n + 1); if (n === 0) dentro(e, n); }
    }
  }
  const s = clean({ ...DEF, font: 'inter', size: 18, text: '#ffffff', layers, radius: 18, pad: 24, border: 0 });
  return { s, runs: cleanRuns([{ t: words(r, 40) + '\n'.repeat(12), s: 'base' }]), assets: { a1: TEST_PNG, a2: FINE_PNG }, gallery: null, media: null };
}

// Feeds de la prueba. Cada post: { key, name, handle, time, likes, comments, s, runs, assets, gallery, media }
export const SWEEP = [20, 40, 80, 160, 320];
export const FEEDS = {
  mezclada: 'Mezclada',
  extrema: 'Toda extrema',
  varios: 'Varios a la vez',
  exhibicion: 'Exhibición',
  ventanas: 'Vidriera',
  ...Object.fromEntries(SWEEP.map((n) => ['b' + n, `Barrido ${n}`])),
};
export function feed(id) {
  // (decimocuarta prueba) mezclada60, extrema60 y varios60: las mismas con 60 posts; los primeros 30 no cambian
  const m60 = /^(mezclada|extrema|varios)60$/.exec(id);
  const N = m60 ? 60 : 30;
  if (m60) id = m60[1]; // eslint-disable-line no-param-reassign
  if (id === 'mezclada') {
    const ex = samples();
    let e = 0;
    return Array.from({ length: N }, (_, i) => (i % 3 === 1
      ? { key: 'm' + i, ...meta(i), ...pesado(100 + i) }
      : { key: 'm' + i, ...ex[e++ % ex.length] }));
  }
  if (id === 'extrema') return Array.from({ length: N }, (_, i) => ({ key: 'x' + i, ...meta(i), ...extremo(200 + i) }));
  if (id === 'varios') return Array.from({ length: N }, (_, i) => ({ key: 'v' + i, ...meta(i), ...extremo(300 + i, 100, 30) }));
  if (id === 'ventanas') return Array.from({ length: 30 }, (_, i) => ({ key: 'w' + i, ...meta(i), ...ventanasPost(600 + i) }));
  // los nueve estilos de exhibición, de 281 a 822 elementos por post (tools/export-exhibicion.mjs)
  if (id === 'exhibicion') return exhibicion().map((p, i) => ({ key: 'e' + i, ...p, s: clean(p.s), runs: cleanRuns(p.runs) }));
  if (id === 'samples') return samples().map((p, i) => ({ key: 's' + i, ...p }));
  if (id === 'capas') return Array.from({ length: 12 }, (_, i) => ({ key: 'c' + i, ...meta(i), ...capasPost(500 + i) }));
  if (id === 'juntos') return Array.from({ length: 18 }, (_, i) => ({ key: 'j' + i, ...meta(i), ...juntosPost(i) }));
  if (id === 'recortes') return Array.from({ length: 12 }, (_, i) => ({ key: 'r' + i, ...meta(i), ...recortesPost(i) }));
  if (id === 'uniones') return Array.from({ length: 12 }, (_, i) => ({ key: 'n' + i, ...meta(i), ...unionesPost(700 + i) }));
  if (id === 'imgs') return [0, 1].map((i) => ({ key: 'i' + i, ...meta(i), ...imgsPost(i) }));
  if (id === 'uno') return [{ key: 'u0', ...meta(0), ...extremo(200) }];
  // barridos: b<n> (elementos chicos), g<n> (grandes), v<n> (3 o 4 posts en pantalla, texto corto), vg<n>
  const m = /^(b|g|v|vg)(\d+)$/.exec(id);
  if (!m) return [];
  const n = +m[2];
  const multi = m[1][0] === 'v';
  return Array.from({ length: 20 }, (_, i) => ({ key: id + '-' + i, ...meta(i), ...extremo(400 + i, n, multi ? 30 : 260, m[1].includes('g')) }));
}
