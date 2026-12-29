// Render por atlas (docs/tecnologia.md, "Render por atlas"): el programa de un post. Corre en el hilo de JS.
// Cada elemento se dibuja una sola vez, como imagen (una "caja"), en páginas de 2048 × 2048 compartidas entre posts; en
// cada cuadro el renderer propio (native/skia/SpikeVk.h) solo calcula dónde va cada caja y de qué color.
// - Lo de un solo color se guarda sin color (un canal, A8): figuras desenfocadas, texturas, textos y cada capa de un texto
//   con efectos. El color va por vértice. Lo de varios colores (imágenes, un elemento con lo de adentro quieto, el
//   contenido de la tarjeta) va a color (RGBA), en otras páginas.
// - Las figuras sólidas sin desenfoque no ocupan lugar: son triángulos que apuntan a un bloque blanco de la página.
// - Lo desenfocado se guarda en grilla gruesa (2,5 puntos por desvío, como soft.js de la web).
// Dónde va cada caja y cuándo se arma lo decide arm3.js. La app prepara los posts en C++ (native/skia/SpikePrep.h), que es
// una copia de esto; esta versión es la fuente y con la que se compara (check14.js): si cambia una, cambia la otra.
// Cada caja es un descriptor (raster.js, drawSprite), no una función: así se puede dibujar en otro hilo.
import { Skia } from '@shopify/react-native-skia';
import { POLY, rgb } from '@soulnet/model';
import { fondoBlur } from './draw.js';

export const PAGE = 2048;
export const GAP = 2; // px vacíos entre cajas
const PER = 2.5; // puntos de la grilla gruesa por desvío del desenfoque
export const PAGE_BYTES = { a8: PAGE * PAGE, rgba: PAGE * PAGE * 4 };

// las opciones (las pone App.js, setOpts)
export const OPTS = {};

// ---------- códigos del programa (los mismos en SpikeFeed.h) ----------
export const OP = { QUAD: 1, TRI: 2, CLIP_RRECT: 3, CLIP_PATH: 4, POP: 5, LAYER: 6, LAYER_PLAIN: 7, MASK: 8, QUAD_BOX: 9, LOW_BEGIN: 10, LOW_END: 11, MCLIP_BEGIN: 12, MCLIP_END: 13 };
export const OPS = 8; // largo de cada operación
export const NS = 10; // largo de cada nodo: par, cx, cy, w, h, RW, RH, animOff, animN, flags
export const SS = 14; // largo de cada caja: page, a8, lx, ly, lw, lh, u0, v0, u1, v1, u2, v2, u3, v3
const FX = { float: 0, sway: 1, orbit: 2, pulse: 3, stretch: 4, rock: 5, spin: 6, blink: 7, rainbow: 8 };
const BY = { time: 0, scroll: 1, both: 2 };
export const NF = { GROUP: 1, LAYER: 2 };

const colOf = (c) => {
  if (!c) return [0, 0, 0];
  if (c[0] === '#') return rgb(c);
  const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(c);
  return m ? [+m[1], +m[2], +m[3]] : [0, 0, 0];
};
const has = (anims, fx) => !!(anims && anims.some((a) => a.fx === fx));
const grows = (anims) => has(anims, 'pulse') || has(anims, 'stretch');

// ---------- MaxRects ----------
// (para juntar los restos dentro de un mosaico, arm3.js; sin girar: una caja girada no se dibuja exactamente igual)
export class MaxRects {
  constructor(w, h) {
    this.free = [{ x: 0, y: 0, w, h }];
    this.used = 0;
  }
  // el hueco donde (w, h) queda más justo por el lado más corto
  find(w, h) {
    let best = null;
    let bs = Infinity;
    let bl = Infinity;
    const fr = this.free;
    for (let i = 0; i < fr.length; i++) {
      const f = fr[i];
      if (w <= f.w && h <= f.h) {
        const a = f.w - w;
        const b = f.h - h;
        const ss = a < b ? a : b;
        const ls = a < b ? b : a;
        if (ss < bs || (ss === bs && ls < bl)) { best = { x: f.x, y: f.y, w, h }; bs = ss; bl = ls; }
      }
    }
    // (undécima prueba: lo justo que queda, para elegir entre páginas)
    if (best) { best.ss = bs; best.ls = bl; }
    return best;
  }
  place(r) {
    const keep = [];
    const add = [];
    const fr = this.free;
    for (let i = 0; i < fr.length; i++) {
      const f = fr[i];
      if (r.x >= f.x + f.w || r.x + r.w <= f.x || r.y >= f.y + f.h || r.y + r.h <= f.y) { keep.push(f); continue; }
      if (r.x > f.x) add.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h });
      if (r.x + r.w < f.x + f.w) add.push({ x: r.x + r.w, y: f.y, w: f.x + f.w - r.x - r.w, h: f.h });
      if (r.y > f.y) add.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y });
      if (r.y + r.h < f.y + f.h) add.push({ x: f.x, y: r.y + r.h, w: f.w, h: f.y + f.h - r.y - r.h });
    }
    const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
    // (solo hace falta comparar lo nuevo con todo: lo que ya estaba no se contenía entre sí)
    const add2 = [];
    for (let i = 0; i < add.length; i++) {
      const a = add[i];
      let out = false;
      for (let j = 0; j < keep.length && !out; j++) if (inside(a, keep[j])) out = true;
      for (let j = 0; j < add.length && !out; j++) if (j !== i && inside(a, add[j]) && (!inside(add[j], a) || j < i)) out = true;
      if (!out) add2.push(a);
    }
    const keep2 = [];
    for (let j = 0; j < keep.length; j++) {
      let out = false;
      for (let i = 0; i < add2.length && !out; i++) if (inside(keep[j], add2[i])) out = true;
      if (!out) keep2.push(keep[j]);
    }
    this.free = keep2.concat(add2);
    this.used += r.w * r.h;
  }
}

// ---------- el programa de un post ----------
// Recorre el árbol de prep.js y arma: nodos (cada elemento, con sus animaciones), cajas (con su descriptor) y
// operaciones en orden de pintado. Lo de un elemento que se mueve distinto que su contenedor va en un grupo recortado.
class Prog {
  constructor(dpr) {
    this.dpr = dpr;
    this.nodes = [];
    this.anims = [];
    this.ops = [];
    this.sprites = [];
    this.objs = [];
    this.merged = 0;
    this.mergedMov = 0; // (de esos, los que se mueven)
    this.mclips = 0;
  }
  node(E, par) {
    const i = this.nodes.length / NS;
    const off = this.anims.length / 5;
    const list = E.anims || [];
    for (const a of list) this.anims.push(FX[a.fx] ?? 0, BY[a.by] ?? 0, a.amt, a.per, a.cyc);
    // (séptima prueba: el nodo de cada elemento, para el de la figura opaca)
    if (!this.nodeOf) this.nodeOf = new Map();
    this.nodeOf.set(E, i);
    let flags = E.k === 'group' ? NF.GROUP : 0;
    if (has(E.anims, 'blink') && E.kids.some((k) => k.sub)) flags |= NF.LAYER;
    this.nodes.push(par, E.cx, E.cy, E.w, E.h, E.RW, E.RH, off, list.length, flags);
    return i;
  }
  obj(o) {
    this.objs.push(o);
    return this.objs.length - 1;
  }
  op(code, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0) {
    this.ops.push(code, a, b, c, d, e, f, g);
  }
  // una caja: rect local (respecto del centro del nodo), px por unidad, cómo se dibuja
  sprite(o) {
    this.sprites.push(o);
    return this.sprites.length - 1;
  }
  // hueSel: 0, el color del cuerpo; 1, el de lo de adentro (en un grupo, lo tiñe su rainbow)
  quad(n, s, part, hueSel = 0, code = OP.QUAD) {
    const sp = this.sprites[s];
    const c = sp.a8 ? colOf(sp.color) : [255, 255, 255];
    this.op(code, s, n, c[0], c[1], c[2], part, hueSel);
  }
  tri(n, shape, bw, bh, color, part) {
    const c = colOf(color);
    this.op(OP.TRI, this.obj({ pts: POLY[shape] || POLY.rect, bw, bh }), n, c[0], c[1], c[2], part);
  }
}

// ---------- (octava prueba, vocc) los centros opacos posibles ----------
// Del cuerpo de una figura desenfocada o de una imagen (las figuras sólidas son abanicos: su centro sale del abanico, en
// el hilo de render), en las coordenadas del elemento: polígonos convexos de hasta 16 vértices, del más grande al más
// chico. Las formas convexas, achicadas por su desenfoque; la estrella, con el pentágono de adentro; el corazón, sin
// centro. El armado (raster.js) se queda con el primero que cae entero sobre píxeles opacos de la caja.
function convexInset(P, d) {
  // (sin los puntos alineados; P en sentido horario o antihorario)
  const Q = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[(i + P.length - 1) % P.length];
    const b = P[i];
    const c = P[(i + 1) % P.length];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cr) > 1e-9) Q.push(b);
  }
  if (Q.length < 3) return null;
  let area = 0;
  for (let i = 0; i < Q.length; i++) { const a = Q[i]; const b = Q[(i + 1) % Q.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = area > 0 ? 1 : -1;
  // cada lado, corrido d hacia adentro: n · x = c
  const L = Q.map((a, i) => {
    const b = Q[(i + 1) % Q.length];
    let nx = -(b[1] - a[1]) * sg;
    let ny = (b[0] - a[0]) * sg;
    const len = Math.hypot(nx, ny);
    nx /= len; ny /= len;
    return [nx, ny, nx * a[0] + ny * a[1] + d];
  });
  const R = [];
  for (let i = 0; i < L.length; i++) {
    const [a1, b1, c1] = L[(i + L.length - 1) % L.length];
    const [a2, b2, c2] = L[i];
    const det = a1 * b2 - a2 * b1;
    if (Math.abs(det) < 1e-9) return null;
    R.push([(c1 * b2 - c2 * b1) / det, (a1 * c2 - a2 * c1) / det]);
  }
  let a2 = 0;
  for (let i = 0; i < R.length; i++) { const a = R[i]; const b = R[(i + 1) % R.length]; a2 += a[0] * b[1] - b[0] * a[1]; }
  return a2 * sg > 1e-6 ? R : null;
}
function clipConvex(P, x0, y0, x1, y1) {
  let a = P;
  const ins = [(p) => p[0] - x0, (p) => x1 - p[0], (p) => p[1] - y0, (p) => y1 - p[1]];
  for (const f of ins) {
    const b = [];
    for (let i = 0; i < a.length; i++) {
      const p = a[i];
      const q = a[(i + 1) % a.length];
      const vp = f(p);
      const vq = f(q);
      if (vp >= 0) b.push(p);
      if ((vp >= 0) !== (vq >= 0)) { const t = vp / (vp - vq); b.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    a = b;
    if (a.length < 3) return null;
  }
  return a;
}
function occCands(E) {
  const B = E.body;
  if (!B || (B.t !== 'fig' && B.t !== 'image')) return null;
  if (B.t === 'fig' && !B.soft) return null;
  if (B.t === 'image' && (!B.img || !B.dst)) return null;
  if (B.shape === 'heart') return null;
  // el núcleo: el rect, el óvalo o el polígono del tamaño de lo opaco (sin la transición)
  const w = B.soft ? E.w : B.bw;
  const h = B.soft ? E.h : B.bh;
  const ov = B.mode === 'oval';
  const sig = B.blur ? Math.max(B.blur[0], B.blur[1]) : 0;
  const ins = B.mode === 'poly' && B.soft ? [sig, 2 * sig, 3 * sig, 5 * sig] : [0, 1, 2, 4, 8];
  const out = [];
  for (const d of ins) {
    let P;
    if (ov) {
      const a = w / 2 - d;
      const b = h / 2 - d;
      if (a <= 1 || b <= 1) break;
      P = Array.from({ length: 16 }, (_, i) => { const t = (i * Math.PI) / 8; return [a * Math.cos(t), b * Math.sin(t)]; });
    } else {
      let pts = POLY[B.mode === 'rect' ? 'rect' : B.shape] || POLY.rect;
      if (B.shape === 'star' && B.mode === 'poly') pts = pts.filter((_, i) => i % 2 === 1);
      P = convexInset(pts.map(([u, v]) => [(u - 0.5) * w, (v - 0.5) * h]), d);
      if (!P) break;
    }
    if (B.t === 'image') {
      const r = B.dst;
      P = clipConvex(P, r.x - B.bw / 2 + d, r.y - B.bh / 2 + d, r.x + r.width - B.bw / 2 - d, r.y + r.height - B.bh / 2 - d);
      if (!P) break;
    }
    if (P.length > 16) continue;
    out.push(P.flat());
  }
  return out.length ? out : null;
}

// resolución (px por unidad) de lo que no está desenfocado
const sharpK = (dpr, anims) => dpr * (dpr < 2 && grows(anims) ? 1.3 : 1);

// el cuerpo de un elemento (sin lo de adentro)
function body(E, n, part, G) {
  const B = E.body;
  if (!B) return;
  const dpr = G.dpr;
  const k = sharpK(dpr, E.anims);
  const R = (r) => ({ lx: r.x, ly: r.y, lw: r.width, lh: r.height });
  if (B.t === 'fig') {
    if (!B.soft) {
      const shape = B.mode === 'oval' ? 'circle' : B.mode === 'rect' ? 'rect' : B.shape;
      G.tri(n, shape, B.bw, B.bh, B.color, part);
      return;
    }
    // desenfocada: en grilla gruesa
    let kx;
    let ky;
    if (B.blur) { kx = PER / B.blur[0]; ky = PER / B.blur[1]; } else {
      // (óvalo y rectángulo con transición: degradados; la rampa, con 6 puntos)
      kx = 6 / Math.max(0.5, (B.bw - E.w) / 2);
      ky = 6 / Math.max(0.5, (B.bh - E.h) / 2);
    }
    // (un desvío más de margen que A: el corte de la cola a 3 desvíos se notaba como un borde recto)
    const ex = B.blur ? Math.max(B.blur[0], B.blur[1]) : 0;
    const r0 = R(E.bounds);
    const s = G.sprite({ lx: r0.lx - ex, ly: r0.ly - ex, lw: r0.lw + 2 * ex, lh: r0.lh + 2 * ex, kx: Math.min(dpr, kx), ky: Math.min(dpr, ky), a8: true, color: B.hex, blur: true, d: { f: 'body', E }, occ: G.occ ? occCands(E) : G.core || null });
    G.quad(n, s, part);
    return;
  }
  if (B.t === 'tex') {
    const s = G.sprite({ ...R(E.bounds), kx: k, ky: k, a8: true, color: B.hex, d: { f: 'body', E } });
    G.quad(n, s, part);
    return;
  }
  if (B.t === 'image') {
    const s = G.sprite({ ...R(E.bounds), kx: k, ky: k, a8: false, d: { f: 'body', E }, occ: G.occ ? occCands(E) : G.core || null });
    G.quad(n, s, part);
    return;
  }
  // texto: sin efectos, las letras en un canal; con efectos, una capa por color (el efecto y las letras); con efectos y
  // opacidad animada, a color (si no, se vería el efecto a través de las letras)
  const box = R(B.box);
  if (!B.fx || B.fx === 'none') {
    G.quad(n, G.sprite({ ...box, kx: k, ky: k, a8: true, color: B.textColor, d: { f: 'para', B, w: 'para' } }), part);
  } else if (has(E.anims, 'blink')) {
    G.quad(n, G.sprite({ ...box, kx: k, ky: k, a8: false, d: { f: 'para', B, w: 'para' } }), part);
  } else {
    G.quad(n, G.sprite({ ...box, kx: k, ky: k, a8: true, color: B.fxColor, d: { f: 'para', B, w: 'paraFx' } }), part);
    G.quad(n, G.sprite({ ...box, kx: k, ky: k, a8: true, color: B.textColor, d: { f: 'para', B, w: 'paraPlain' } }), part);
  }
}

// la caja de un elemento con lo que tiene dentro (sin animaciones), respecto de su centro (plan.js, sb)
function sb(E) {
  const U = (a, b) => {
    if (!a) return b;
    if (!b) return a;
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
  };
  let r = E.bounds ? { x: E.bounds.x, y: E.bounds.y, width: E.bounds.width, height: E.bounds.height } : null;
  if (E.kids.length) {
    if (E.k === 'group') {
      for (const k of E.kids) {
        const b = sb(k);
        if (b) r = U(r, { x: b.x + k.cx - E.w / 2, y: b.y + k.cy - E.h / 2, width: b.width, height: b.height });
      }
    } else r = U(r, { x: -E.w / 2, y: -E.h / 2, width: E.w, height: E.h });
  }
  return r;
}

// Una lista de hermanos (con el mismo contenedor). Los seguidos que están quietos ("lo quieto, junto") o que se mueven
// exactamente igual ("lo que se mueve igual, también junto") van en una sola caja a color si su caja junta tiene menos
// área que la suma de las sueltas, es decir, si se superponen. (La regla de memoria de la tercera prueba, con un atlas de
// 48 MB, se sacó: no dejaba juntar nada.) par: el nodo del contenedor (-1: el post).
// moveKey: cómo se mueve un elemento ('': quieto), sin importar el orden de sus animaciones; null: no se junta con nada:
// - algo de adentro se mueve distinto, o una figura desenfocada sin nada adentro (va en grilla gruesa, a baja resolución);
// - blink: aplicado a la caja junta, el de abajo dejaría de verse a través del de arriba;
// - rainbow: donde algo semitransparente tapa a otro, girar el tono de la mezcla no da lo mismo que mezclar los tonos ya
//   girados, porque los colores saturados se recortan (hasta 54 niveles en la verificación).
const CENTRO = new Set(['rock', 'spin', 'pulse', 'stretch']); // (giran o escalan alrededor del centro de cada elemento)
export function moveKey(E) {
  if (E.kids.some((k) => k.sub)) return null;
  if (!E.kids.length && E.body && E.body.t === 'fig' && E.body.soft) return null;
  if (!E.anims || !E.anims.length) return '';
  if (has(E.anims, 'blink') || has(E.anims, 'rainbow')) return null;
  return E.anims.map((a) => [a.fx, a.by, a.amt, a.per, a.cyc].join()).sort().join(';');
}
// hasta dónde llega (sin incluir) la tanda que empieza en i: los que se mueven igual que list[i]
export function sameRun(list, i) {
  const A = list[i];
  const key = moveKey(A);
  let j = i + 1;
  if (key === null) return j;
  const centro = !!key && A.anims.some((a) => CENTRO.has(a.fx));
  const igual = (E) => moveKey(E) === key && (!centro || (Math.abs(E.cx - A.cx) < 0.01 && Math.abs(E.cy - A.cy) < 0.01));
  while (j < list.length && igual(list[j])) j++;
  return j;
}
function emitList(list, par, part, G) {
  let i = 0;
  while (i < list.length) {
    const j = OPTS.merge ? sameRun(list, i) : i + 1;
    if (j - i >= 2) {
      const run = list.slice(i, j);
      let sum = 0;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const E of run) {
        const b = sb(E);
        if (!b) continue;
        sum += b.width * b.height;
        x0 = Math.min(x0, E.cx + b.x);
        y0 = Math.min(y0, E.cy + b.y);
        x1 = Math.max(x1, E.cx + b.x + b.width);
        y1 = Math.max(y1, E.cy + b.y + b.height);
      }
      if (x1 > x0 && (x1 - x0) * (y1 - y0) < sum) {
        const A = run[0];
        const mueve = !!(A.anims && A.anims.length);
        // (la caja junta se mueve con el nodo del primero, así que se mide desde su centro; quieta, no necesita nodo)
        const ox = mueve ? A.cx : 0;
        const oy = mueve ? A.cy : 0;
        const k = sharpK(G.dpr, A.anims);
        const s = G.sprite({ lx: x0 - ox, ly: y0 - oy, lw: x1 - x0, lh: y1 - y0, kx: k, ky: k, a8: false, d: { f: 'merged', list: run, ox, oy }, occ: G.core || null });
        if (mueve) G.quad(G.node(A, par), s, part);
        // (lo de adentro de un contenedor se ubica con la caja del contenedor; lo del post, con el post)
        else G.quad(par, s, part, par >= 0 ? 1 : 0, par >= 0 ? OP.QUAD_BOX : OP.QUAD);
        G.merged += run.length;
        if (mueve) G.mergedMov += run.length;
        i = j;
        continue;
      }
    }
    emitEl(list[i], par, part, G);
    i++;
  }
}
function emitEl(E, par, part, G) {
  const n = G.node(E, par);
  const sub = E.kids.some((k) => k.sub);
  const k = sharpK(G.dpr, E.anims);
  if (!sub) {
    // nada de adentro se mueve distinto: va en la misma imagen (salvo el rainbow de un contenedor, que lo tiñe solo a él)
    if (!E.kids.length) { body(E, n, part, G); return; }
    if (E.k === 'group') {
      const b = sb(E);
      if (b) G.quad(n, G.sprite({ lx: b.x, ly: b.y, lw: b.width, lh: b.height, kx: k, ky: k, a8: false, d: { f: 'el', E } }), part, 1);
      return;
    }
    if (has(E.anims, 'rainbow')) {
      body(E, n, part, G);
      G.quad(n, G.sprite({ lx: -E.w / 2, ly: -E.h / 2, lw: E.w, lh: E.h, kx: k, ky: k, a8: false, d: { f: 'kids', E } }), part, 1);
      return;
    }
    const b = sb(E);
    G.quad(n, G.sprite({ lx: b.x, ly: b.y, lw: b.width, lh: b.height, kx: k, ky: k, a8: false, d: { f: 'el', E } }), part);
    return;
  }
  // algo de adentro se mueve distinto: el cuerpo, y lo de adentro en un grupo recortado por la forma (o las letras)
  const layer = G.nodes[n * NS + 9] & NF.LAYER;
  // (en el programa: índice del rect + 1; 0 = sin rect)
  let lb = 0;
  if (layer && E.k !== 'group' && (E.kclip || E.letters)) {
    const b = sb(E);
    lb = G.obj({ x: b.x - 2, y: b.y - 2, w: b.width + 4, h: b.height + 4 }) + 1;
  }
  // Sexta prueba, mclip: el recorte con la máscara del contenedor (sus letras, o su forma dibujada en el atlas a la
  // densidad de su caja), sin las condiciones de la tercera prueba. Con blink, la capa sigue (la resuelve prelayer).
  // (op[3]: 1 si son letras, para contar)
  if (OPTS.mclip && E.k !== 'group' && (E.kclip || E.letters)) {
    if (layer) { G.op(OP.LAYER, lb, n); G.inLayer = (G.inLayer || 0) + 1; }
    body(E, n, part, G);
    const ms = G.sprite({ lx: -E.w / 2, ly: -E.h / 2, lw: E.w, lh: E.h, kx: k, ky: k, a8: true, color: '#ffffff', d: { f: E.letters ? 'letters' : 'kclip', E } });
    G.op(OP.MCLIP_BEGIN, ms, n, E.letters ? 1 : 0);
    emitList(E.kids, n, part, G);
    G.op(OP.MCLIP_END);
    G.mclips++;
    if (layer) { G.op(OP.POP); G.inLayer--; }
    return;
  }
  // Menos capas en vivo: sin capa (sin blink) y si lo de adentro no tiene a su vez recortes ni capas, el recorte se
  // hace con un shader que lee la máscara del contenedor (sus letras, o su forma dibujada en el atlas)
  const simple = E.kids.every((kd) => !kd.kids.some((g) => g.sub) && !(has(kd.anims, 'blink') && kd.kids.length && kd.kids.some((g) => g.sub)));
  if (OPTS.shader && !layer && E.k !== 'group' && (E.kclip || E.letters) && simple && !G.inLayer) {
    body(E, n, part, G);
    const ms = E.letters
      ? G.sprite({ lx: -E.w / 2, ly: -E.h / 2, lw: E.w, lh: E.h, kx: k, ky: k, a8: true, color: '#ffffff', d: { f: 'letters', E } })
      : G.sprite({ lx: -E.w / 2, ly: -E.h / 2, lw: E.w, lh: E.h, kx: k, ky: k, a8: true, color: '#ffffff', d: { f: 'kclip', E } });
    G.op(OP.MCLIP_BEGIN, ms, n, E.letters ? 1 : 0);
    emitList(E.kids, n, part, G);
    G.op(OP.MCLIP_END);
    G.mclips++;
    return;
  }
  // la capa ocupa solo la caja del contenedor (con su desenfoque) cuando lo de adentro queda recortado por su forma o
  // sus letras; en un grupo, lo de adentro puede ir a cualquier lado y la capa ocupa el ancho del post (lb, arriba)
  if (layer) { G.op(OP.LAYER, lb, n); G.inLayer = (G.inLayer || 0) + 1; }
  if (E.k !== 'group') body(E, n, part, G);
  const clip = E.k !== 'group' && E.kclip;
  if (clip) G.op(OP.CLIP_PATH, G.obj(E.kclip), n);
  if (E.letters) G.op(OP.LAYER_PLAIN, G.obj({ x: -E.w / 2 - 2, y: -E.h / 2 - 2, w: E.w + 4, h: E.h + 4 }) + 1, n);
  if (E.letters) G.inLayer = (G.inLayer || 0) + 1;
  emitList(E.kids, n, part, G);
  if (E.letters) {
    const s = G.sprite({ lx: -E.w / 2, ly: -E.h / 2, lw: E.w, lh: E.h, kx: k, ky: k, a8: true, color: '#ffffff', d: { f: 'letters', E } });
    G.op(OP.MASK, s, n);
    G.op(OP.POP);
    G.inLayer--;
  }
  if (clip) G.op(OP.POP);
  if (layer) { G.op(OP.POP); G.inLayer--; }
}

// Lo desenfocado a baja resolución: los tramos seguidos de cajas desenfocadas de un color (sin nada nítido en el medio)
// se marcan con LOW_BEGIN (densidad que pide su desvío más chico, en px por unidad) y LOW_END. Solo si se encima lo
// suficiente (la suma de sus áreas es al menos 1,3 veces la de su caja junta, sin animar): si no, agrandar la superficie
// costaría lo mismo que pintarlas.
function markLow(G) {
  const O = G.ops;
  const out = [];
  const S = G.sprites;
  let i = 0;
  let mdepth = 0;
  const isBlur = (o) => (O[o] === OP.QUAD) && S[O[o + 1]].blur && S[O[o + 1]].a8;
  const N = G.nodes;
  // la caja de una caja en el post (sin animar; aproximada con el centro de su nodo)
  const rectOf = (o) => {
    const sp = S[O[o + 1]];
    const n = O[o + 2];
    let cx = 0;
    let cy = 0;
    for (let m = n; m >= 0; m = N[m * NS]) {
      cx += N[m * NS + 1];
      cy += N[m * NS + 2];
      const pp = N[m * NS];
      if (pp >= 0) { cx -= N[pp * NS + 3] / 2; cy -= N[pp * NS + 4] / 2; }
    }
    return [cx + sp.lx, cy + sp.ly, cx + sp.lx + sp.lw, cy + sp.ly + sp.lh];
  };
  while (i < O.length) {
    const code = O[i];
    if (code === OP.MCLIP_BEGIN) mdepth++;
    if (code === OP.MCLIP_END) mdepth--;
    if (!mdepth && isBlur(i)) {
      let j = i;
      let den = 0;
      let sum = 0;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      while (j < O.length && isBlur(j)) {
        const sp = S[O[j + 1]];
        den = Math.max(den, sp.kx, sp.ky);
        const r = rectOf(j);
        sum += (r[2] - r[0]) * (r[3] - r[1]);
        x0 = Math.min(x0, r[0]); y0 = Math.min(y0, r[1]); x1 = Math.max(x1, r[2]); y1 = Math.max(y1, r[3]);
        j += OPS;
      }
      // (¼ de la pantalla, o la densidad de la grilla gruesa si pide más)
      den = Math.max(den, G.dpr / 4);
      if (j - i >= 2 * OPS && den <= G.dpr / 2 && sum >= 1.3 * (x1 - x0) * (y1 - y0)) {
        out.push(OP.LOW_BEGIN, den, 0, 0, 0, 0, 0, 0);
        for (let k = i; k < j; k++) out.push(O[k]);
        out.push(OP.LOW_END, 0, 0, 0, 0, 0, 0, 0);
        G.lowRuns = (G.lowRuns || 0) + 1;
      } else for (let k = i; k < j; k++) out.push(O[k]);
      i = j;
      continue;
    }
    for (let k = 0; k < OPS; k++) out.push(O[i + k]);
    i += OPS;
  }
  G.ops = out;
}

// Las partes del post en orden de pintado (como drawPost): Alrededor detrás, sombra, borde debajo, elementos del post
// (recortados por la tarjeta), borde encima, contenido, Alrededor delante y borde encima de todo.
export function buildProgram(P, dpr) {
  const G = new Prog(dpr);
  // (novena prueba: vsplit usa los mismos centros, para el centro plano de las cajas de un canal)
  G.occ = !!(OPTS.vocc || OPTS.vsplit);
  G.core = !!(OPTS.vnucleo || OPTS.vfondoc); // (decimosexta prueba) la malla interior, de sus píxeles (finishPcs, SpikeCore.h)
  const F = P.frame;
  const W = P.W;
  const H = P.H;
  const rr = Math.max(0, P.radius);
  // tiras alrededor de la tarjeta (la sombra y el borde no ocupan el medio)
  const strips = (out, inset) => {
    const t = out + Math.max(inset, rr);
    return [
      { lx: -out, ly: -out, lw: W + 2 * out, lh: t },
      { lx: -out, ly: H - Math.max(inset, rr), lw: W + 2 * out, lh: t },
      { lx: -out, ly: -out + t, lw: t, lh: H + 2 * out - 2 * t },
      { lx: W - Math.max(inset, rr), ly: -out + t, lw: t, lh: H + 2 * out - 2 * t },
    ].filter((r) => r.lw > 0 && r.lh > 0);
  };
  const card = (what, color, out, inset) => {
    for (const r of strips(out, inset)) G.quad(-1, G.sprite({ ...r, kx: dpr, ky: dpr, a8: true, color, d: { f: 'card', what, F, r } }), 0);
  };
  const border = () => {
    const b = F.border;
    card('border', b.color, 2, P.border + 2);
  };
  emitList(P.behind, -1, 1, G);
  if (F.shadows.length) card('shadows', F.shadows[0].color, 60, 2);
  if (F.border && F.border.layer === 'under') border();
  if (P.post.length) {
    G.op(OP.CLIP_RRECT, G.obj(F.card), -1);
    emitList(P.post, -1, 0, G);
    G.op(OP.POP);
  }
  if (F.border && F.border.layer === 'over') border();
  // el contenido: una caja por pieza (los textos de un color, en un canal)
  for (const it of P.content) {
    let r;
    let a8 = false;
    let color = null;
    if (it.t === 'para') {
      const m = it.m || 0;
      r = { lx: it.x - m, ly: it.y - m, lw: it.w + 2 * m, lh: it.p.getHeight() + 2 * m };
      if (it.mono) { a8 = true; color = it.mono; }
    } else if (it.t === 'avatar') r = { lx: it.x - it.r - 1, ly: it.y - it.r - 1, lw: 2 * it.r + 2, lh: 2 * it.r + 2 };
    else if (it.t === 'gallery') r = { lx: it.x, ly: it.y, lw: it.w, lh: it.h + (it.dots === 'dots' && it.n > 1 ? 14 : 0) };
    if (!r) continue;
    G.quad(-1, G.sprite({ ...r, kx: dpr, ky: dpr, a8, color, d: { f: 'content', it } }), 0);
  }
  emitList(P.front, -1, 1, G);
  if (F.border && F.border.layer === 'top') border();
  if (OPTS.low) markLow(G);
  // la zona opaca de la tarjeta: una figura rectangular quieta del post que la cubre (su núcleo, que con transición
  // también es opaco), para no pintar el Fondo debajo ("Sin lo tapado")
  G.opaque = null;
  let best = 0;
  for (const E of P.post) {
    const B = E.body;
    if (E.k !== 'fig' || E.sub || !B || B.mode !== 'rect') continue;
    const x0 = Math.max(0, E.cx - E.w / 2);
    const y0 = Math.max(0, E.cy - E.h / 2);
    const x1 = Math.min(W, E.cx + E.w / 2);
    const y1 = Math.min(H, E.cy + E.h / 2);
    const a = (x1 - x0) * (y1 - y0);
    if (x1 > x0 && y1 > y0 && a > best) { best = a; G.opaque = { x: x0, y: y0, w: x1 - x0, h: y1 - y0, r: rr, node: G.nodeOf?.get(E) ?? -1 }; }
  }
  if (best < 0.3 * W * H) G.opaque = null;
  return G;
}

// ---------- el Fondo de un post ----------
// Un árbol como el de prep.js (prepF), con la caja de cada elemento. Lo usa el hilo de UI quieto y al transformarse.
export function buildFondo(FF, vw, vh, dpr, G) {
  const walk = (f, RW, RH) => {
    const o = { ...f, RW, RH, kids: f.kids.map((k) => walk(k, f.w * RW, f.h * RH)) };
    o.anims = f.anims || null;
    o.rgbCol = colOf(f.color);
    if (f.kids.length && f.k !== 'group') {
      const kw = f.w * RW;
      const kh = f.h * RH;
      o.kclip = f.k === 'text' ? Skia.Path.Rect(Skia.XYWHRect(0, 0, kw, kh)) : Skia.Path.Polygon(f.pts.map(([u, v]) => ({ x: u * kw, y: v * kh })), true);
    }
    if (f.k === 'group') return o;
    const pad = f.k === 'text' ? 0 : f.soft;
    const bw = (f.w + pad) * RW;
    const bh = (f.h + pad) * RH;
    o.bw = bw;
    o.bh = bh;
    const bx = { x0: -bw / 2, y0: -bh / 2, bw, bh };
    const k = sharpK(dpr, f.anims);
    if (f.k === 'fig') {
      if (f.soft <= 0.001) { o.tri = true; return o; }
      const blur = fondoBlur(f, RW, RH);
      const bf = Skia.ImageFilter.MakeBlur(blur, blur, TileModeDecal(), null);
      o.blurEl = true;
      o.den = Math.min(dpr, PER / blur);
      o.sp = G.sprite({ lx: -bw / 2 - 4 * blur, ly: -bh / 2 - 4 * blur, lw: bw + 8 * blur, lh: bh + 8 * blur, kx: Math.min(dpr, PER / blur), ky: Math.min(dpr, PER / blur), a8: true, color: f.color, blur: true, d: { f: 'fondo', fd: stripF(f), bx, bf } });
      return o;
    }
    const a8 = f.k === 'tex' || (f.k === 'text' && (!f.fx || f.fx === 'none'));
    const color = f.k === 'tex' ? f.color : f.k === 'text' ? f.textColor : null;
    o.sp = G.sprite({ lx: -bw / 2, ly: -bh / 2, lw: bw, lh: bh, kx: k, ky: k, a8, color, d: { f: 'fondo', fd: stripF(f), bx, bf: null } });
    if (a8) o.rgbCol = colOf(color);
    return o;
  };
  return FF.map((f) => walk(f, vw, vh));
}
// (el elemento del Fondo sin lo de adentro: para dibujar su cuerpo no hace falta, y así se copia menos a otro hilo)
const stripF = (f) => ({ ...f, kids: [] });
const TileModeDecal = () => 3; // TileMode.Decal

// ---------- las páginas ----------
// Los ids de las páginas no se repiten en toda la sesión: la cola del hilo de render recuerda cuáles se soltaron para
// descartar lo que llega tarde. (Por debajo de los ids reservados del C++: 999995 a 999999.) El atlas en sí, qué va en cada
// página, es de arm3.js.
let NEXT_PAGE = 1;
export const takePageId = () => NEXT_PAGE++;

// tamaño en px de una caja con su escala (sin pasar de la página)
export function pxSize(sp, q) {
  let kx = sp.kx * q;
  let ky = sp.ky * q;
  let w = Math.max(1, Math.ceil(sp.lw * kx));
  let h = Math.max(1, Math.ceil(sp.lh * ky));
  const lim = PAGE - 4 - 2 * GAP;
  if (w > lim || h > lim) {
    const f = Math.min(lim / w, lim / h);
    kx *= f;
    ky *= f;
    w = Math.max(1, Math.ceil(sp.lw * kx));
    h = Math.max(1, Math.ceil(sp.lh * ky));
  }
  return { w, h, kind: sp.a8 ? 'a8' : 'rgba' };
}

// las esquinas de una caja en su página (arriba izq., arriba der., abajo der., abajo izq.)
export function sprVals(sp, pl, w, h, kind) {
  const x = pl.x;
  const y = pl.y;
  const uv = [x, y, x + w, y, x + w, y + h, x, y + h];
  return [pl.page.id, kind === 'a8' ? 1 : 0, sp.lx, sp.ly, sp.lw, sp.lh, ...uv];
}
