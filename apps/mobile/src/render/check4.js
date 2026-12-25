// Cuarta prueba: las pruebas de la cuenta en C++ (CLAUDE.md, "Para la app mobile"). Se corren en el celular con
// `soulnetspike3://check` (App.js) y el resultado sale en el registro (SNRUN {"ev":"check"}).
// - Nodos: Skia.Feed.testNodes (native/skia/SpikeAnim.h, evalNode) contra la misma cuenta hecha con animOut() de JS,
//   para los 9 efectos, los 3 modos y contenedores anidados (hasta 3 niveles, con grupos y capas), con t y p al azar
//   con semilla fija, y para los nodos de los posts de las feeds de prueba.
// - Fondo: Skia.Feed.testFondo (SpikeFeed.h, morphList + animOut) contra withPC/morphC de fondoc.js y animOut() de JS:
//   Fondos al azar (todos los efectos y modos, anidados, con pares compatibles y no compatibles) y los de las feeds de
//   prueba, quietos y transformándose de un post al siguiente.
// Tolerancia: 1e-4 (relativa a los valores mayores que 1; el tono, en grados y módulo 360).
import { Skia } from '@shopify/react-native-skia';
import { animOut } from './anim.js';
import { withPC, morphC } from './fondoc.js';
import { prepPost, prepFondo } from './prep.js';
import { buildProgram, buildFondo } from './atlas.js';
import { packFEl, packProg } from './feedc.js';
import { feed as makeFeed } from '../data/gen.js';

const FXN = ['float', 'sway', 'orbit', 'pulse', 'stretch', 'rock', 'spin', 'blink', 'rainbow'];
const BYN = ['time', 'scroll', 'both'];
const KIND = { fig: 0, tex: 1, image: 2, text: 3, group: 4 };
const NS = 10;
const ST = 17;
const TOL = 1e-4;

// mulberry32: números al azar con semilla fija
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- comparar ----------
function cmp(R, name, c, j, hueIdx) {
  R.n++;
  if (c.length !== j.length) { R.fails.push({ name, msg: `largo ${c.length} != ${j.length}` }); return; }
  for (let k = 0; k < j.length; k++) {
    let d;
    let lim;
    if (hueIdx && hueIdx(k)) {
      d = Math.abs(((((c[k] - j[k]) % 360) + 540) % 360) - 180);
      lim = TOL * 360;
    } else {
      d = Math.abs(c[k] - j[k]);
      lim = TOL * Math.max(1, Math.abs(j[k]));
    }
    R.vals++;
    if (!(d <= lim)) {
      R.bad++;
      if (R.fails.length < 12) R.fails.push({ name, k, c: c[k], js: j[k], d });
    }
    if (d > R.maxD && d === d) R.maxD = d;
  }
}

// ---------- nodos ----------
// la cuenta de evalNodes (SpikeAnim.h) hecha con animOut() de JS
function refNodes(N, A, t, p, post) {
  const n = N.length / NS;
  const ne = new Float64Array(n * ST);
  for (let i = 0; i < n; i++) {
    const b = i * NS;
    const par = N[b];
    let src = post;
    let so = 0;
    let pa = 1;
    let ph = 0;
    if (par >= 0) { src = ne; so = par * ST + 6; pa = ne[par * ST + 13]; ph = ne[par * ST + 16]; }
    const list = [];
    for (let k = 0; k < N[b + 8]; k++) {
      const a = (N[b + 7] + k) * 5;
      list.push({ fx: FXN[A[a]], by: BYN[A[a + 1]], amt: A[a + 2], per: A[a + 3], cyc: A[a + 4] });
    }
    const o = animOut([{ list, p, w: 1 }], t);
    const tx = N[b + 1] + o.dx * N[b + 5];
    const ty = N[b + 2] + o.dy * N[b + 6];
    const a0 = src[so]; const b0 = src[so + 1]; const c0 = src[so + 2]; const d0 = src[so + 3];
    const e = a0 * tx + c0 * ty + src[so + 4];
    const f = b0 * tx + d0 * ty + src[so + 5];
    let aa = a0; let bb = b0; let cc = c0; let dd = d0;
    if (o.rot) {
      const r = ((o.rot % 360) * Math.PI) / 180;
      const cs = Math.cos(r);
      const sn = Math.sin(r);
      aa = a0 * cs + c0 * sn; bb = b0 * cs + d0 * sn; cc = -a0 * sn + c0 * cs; dd = -b0 * sn + d0 * cs;
    }
    aa *= o.sx; bb *= o.sx; cc *= o.sy; dd *= o.sy;
    const w = i * ST;
    ne[w] = aa; ne[w + 1] = bb; ne[w + 2] = cc; ne[w + 3] = dd; ne[w + 4] = e; ne[w + 5] = f;
    const hw = N[b + 3] / 2;
    const hh = N[b + 4] / 2;
    ne[w + 6] = aa; ne[w + 7] = bb; ne[w + 8] = cc; ne[w + 9] = dd;
    ne[w + 10] = e - aa * hw - cc * hh;
    ne[w + 11] = f - bb * hw - dd * hh;
    const flags = N[b + 9];
    const layer = flags & 2;
    const group = flags & 1;
    ne[w + 12] = layer ? pa : pa * o.op;
    ne[w + 13] = layer ? pa : pa * o.op;
    ne[w + 14] = o.op;
    ne[w + 15] = group ? ph : ph + o.hue;
    ne[w + 16] = group ? ph + o.hue : ph;
  }
  return ne;
}
const nodeHue = (k) => k % ST === 15 || k % ST === 16;

function postMatrix(r) {
  const tilt = (r() - 0.5) * 8;
  const a = (tilt * Math.PI) / 180;
  return [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 18 + r() * 40, (r() - 0.5) * 2000];
}

// nodos al azar: cadenas de hasta 3 niveles, cada uno con 0 a 4 animaciones; `fx` y `by` fijos para la primera
function randomNodes(r, fx, by) {
  const N = [];
  const A = [];
  const levels = 1 + Math.floor(r() * 3);
  for (let l = 0; l < 3; l++) {
    const i = N.length / NS;
    const par = l === 0 ? -1 : l < levels ? i - 1 : Math.floor(r() * i) - (r() < 0.3 ? 1 : 0);
    const off = A.length / 5;
    const na = l === 0 ? 1 + Math.floor(r() * 3) : Math.floor(r() * 5);
    for (let k = 0; k < na; k++) {
      const f = l === 0 && k === 0 ? fx : Math.floor(r() * 9);
      const b = l === 0 && k === 0 ? by : Math.floor(r() * 3);
      A.push(f, b, 0.2 + r() * 1.8, 0.5 + r() * 9.5, 0.5 + r() * 3.5);
    }
    const flags = (r() < 0.3 ? 1 : 0) | (r() < 0.2 ? 2 : 0);
    N.push(Math.max(-1, par), (r() - 0.5) * 300, (r() - 0.5) * 300, 10 + r() * 300, 10 + r() * 300, 10 + r() * 390, 10 + r() * 600, off, na, flags);
  }
  return { N: Float32Array.from(N), A: Float64Array.from(A) };
}

function checkNodes(R, r, progs) {
  // los 9 efectos × los 3 modos, anidados, con varios t y p
  for (let fx = 0; fx < 9; fx++) {
    for (let by = 0; by < 3; by++) {
      for (let rep = 0; rep < 8; rep++) {
        const { N, A } = randomNodes(r, fx, by);
        const t = r() * 1000;
        const p = r() * 2 - 1;
        const post = postMatrix(r);
        const c = Skia.Feed.testNodes(N, A, t, p, post);
        cmp(R, `nodos ${FXN[fx]}/${BYN[by]} #${rep}`, c, refNodes(N, A, t, p, Float32Array.from(post)), nodeHue);
      }
    }
  }
  // los de los posts de prueba
  for (const { name, G } of progs) {
    const N = Float32Array.from(G.nodes);
    const A = Float64Array.from(G.anims);
    for (let rep = 0; rep < 4; rep++) {
      const t = r() * 1000;
      const p = r() * 2 - 1;
      const post = postMatrix(r);
      const c = Skia.Feed.testNodes(N, A, t, p, post);
      cmp(R, `nodos ${name} #${rep}`, c, refNodes(N, A, t, p, Float32Array.from(post)), nodeHue);
    }
  }
}

// ---------- Fondo ----------
// el recorrido del Fondo, sin dibujar: matriz, alfa, tono, tipo y si cambia de forma de cada elemento (con lo de adentro)
function refWalk(list, bm, RW, RH, t, alphaBase, hueBase, out) {
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if (f.op < 0.002) continue;
    const o = animOut(f.sets, t);
    const tx = f.x * RW + o.dx * RW;
    const ty = f.y * RH + o.dy * RH;
    const [a0, b0, c0, d0] = bm;
    const M = [0, 0, 0, 0, a0 * tx + c0 * ty + bm[4], b0 * tx + d0 * ty + bm[5]];
    let aa = a0; let bb = b0; let cc = c0; let dd = d0;
    if (o.rot) {
      const r = ((o.rot % 360) * Math.PI) / 180;
      const cs = Math.cos(r);
      const sn = Math.sin(r);
      aa = a0 * cs + c0 * sn; bb = b0 * cs + d0 * sn; cc = -a0 * sn + c0 * cs; dd = -b0 * sn + d0 * cs;
    }
    M[0] = aa * o.sx; M[1] = bb * o.sx; M[2] = cc * o.sy; M[3] = dd * o.sy;
    const alpha = alphaBase * f.op * o.op;
    const group = f.k === 'group';
    const hue = hueBase + (group ? 0 : o.hue);
    out.push(...M, alpha, hue, KIND[f.k], f.geo ? 1 : 0);
    if (f.kids.length) {
      const kw = f.w * RW;
      const kh = f.h * RH;
      const K = [M[0], M[1], M[2], M[3], M[4] - M[0] * (kw / 2) - M[2] * (kh / 2), M[5] - M[1] * (kw / 2) - M[3] * (kh / 2)];
      refWalk(f.kids, K, kw, kh, t, alpha, group ? hueBase + o.hue : hueBase, out);
    }
  }
}
const fondoHue = (k) => k % 10 === 7;

const SQ = [[0, 0], [1, 0], [1, 1], [0, 1]];
const DIA = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
// un Fondo al azar: figuras, grupos y texturas (compatibles o no), hasta 3 niveles
function randomFondo(r, RW, RH, depth, fx0, by0) {
  const n = depth === 0 ? 4 : Math.floor(r() * 3);
  const out = [];
  for (let i = 0; i < n; i++) {
    const kr = r();
    const k = kr < 0.55 ? 'fig' : kr < 0.8 ? 'group' : 'tex';
    const shape = r() < 0.5 ? 'rect' : 'diamond';
    const anims = [];
    const na = depth === 0 && i === 0 ? 2 : Math.floor(r() * 4);
    for (let a = 0; a < na; a++) {
      anims.push({
        fx: depth === 0 && i === 0 && a === 0 ? FXN[fx0] : FXN[Math.floor(r() * 9)],
        by: depth === 0 && i === 0 && a === 0 ? BYN[by0] : BYN[Math.floor(r() * 3)],
        amt: 0.2 + r() * 1.8, per: 0.5 + r() * 9.5, cyc: 0.5 + r() * 3.5,
      });
    }
    const w = 0.1 + r() * 0.8;
    const h = 0.1 + r() * 0.8;
    const el = {
      k, shape, pts: shape === 'rect' ? SQ : DIA, x: r(), y: r(), w, h, soft: r() < 0.5 ? 0 : r() * 0.3, op: 0.3 + r() * 0.7,
      RW, RH, anims: anims.length ? anims : null, tex: k === 'tex' ? (r() < 0.5 ? 'dots' : 'lines') : undefined, alpha: 0.5 + r() * 0.5,
      rgbCol: [r() * 255, r() * 255, r() * 255],
    };
    el.kids = depth < 2 ? randomFondo(r, w * RW, h * RH, depth + 1, fx0, by0) : [];
    out.push(el);
  }
  return out;
}

function setProgF(i, fondo, gen) {
  Skia.Feed.setProg(i, {
    gen, level: 0, W: 100, H: 100, tilt: 0, ovTop: 0, ovBottom: 0,
    N: new Float32Array(0), A: new Float32Array(0), ops: new Float32Array(0), SPR: new Float32Array(0), MS: [], objs: [], opaque: null,
    fondoC: fondo.map(packFEl),
  });
}

function checkFondo(R, r, vw, vh, pairs) {
  const one = (name, FA, FB, tm, pI, pJ, time) => {
    const c = Skia.Feed.testFondo(0, FB ? 1 : -1, tm, pI, pJ, time, vw, vh);
    const list = FB ? morphC(withPC(FA, pI), withPC(FB, pJ), tm) : withPC(FA, pI);
    const out = [];
    refWalk(list, [1, 0, 0, 1, 0, 0], vw, vh, time, 1, 0, out);
    cmp(R, name, c, out, fondoHue);
  };
  // al azar: todos los efectos y modos (en el primer elemento), quietos y transformándose
  let gen = 1000;
  for (let fx = 0; fx < 9; fx++) {
    for (let by = 0; by < 3; by++) {
      const FA = randomFondo(r, vw, vh, 0, fx, by);
      const FB = randomFondo(r, vw, vh, 0, (fx + 4) % 9, (by + 1) % 3);
      setProgF(0, FA, ++gen);
      setProgF(1, FB, ++gen);
      for (let rep = 0; rep < 3; rep++) {
        const time = r() * 1000;
        const pI = r() * 2 - 1;
        const pJ = r() * 2 - 1;
        one(`fondo ${FXN[fx]}/${BYN[by]} quieto #${rep}`, FA, null, 0, pI, 0, time);
        one(`fondo ${FXN[fx]}/${BYN[by]} morph #${rep}`, FA, FB, r(), pI, pJ, time);
      }
    }
  }
  // los de las feeds de prueba (cada post con el siguiente)
  for (const { name, FA, FB } of pairs) {
    setProgF(0, FA, ++gen);
    setProgF(1, FB, ++gen);
    for (let rep = 0; rep < 3; rep++) {
      const time = r() * 1000;
      const pI = r() * 2 - 1;
      const pJ = r() * 2 - 1;
      one(`fondo ${name} quieto #${rep}`, FA, null, 0, pI, 0, time);
      one(`fondo ${name} morph #${rep}`, FA, FB, r(), pI, pJ, time);
    }
  }
}

// ---------- todo ----------
// vw, vh: la pantalla; W: el ancho de la tarjeta; fonts: las de useFonts; dpr: la densidad
export function check4({ vw, vh, W, fonts, dpr, side }) {
  const t0 = Date.now();
  const r = rng(20261207);
  const R = { n: 0, vals: 0, bad: 0, maxD: 0, fails: [] };
  if (!Skia.Feed) return { ok: false, msg: 'sin Skia.Feed' };
  // (sin el hilo propio: los programas se instalan enseguida)
  Skia.Feed.setLayout(new Float32Array(0), vw, vh, side, dpr, {});
  Skia.Feed.reset();
  // los programas de las feeds de prueba (sin dibujar sus cajas)
  const progs = [];
  const pairs = [];
  for (const id of ['mezclada', 'extrema', 'varios']) {
    const posts = makeFeed(id).slice(0, 8);
    const FF = posts.map((p) => prepFondo(p.s, p.assets, { W: vw, H: vh }, fonts));
    const built = posts.map((p, i) => {
      const P = prepPost(p, W, fonts, { atlas: true });
      const G = buildProgram(P, dpr);
      const fondo = buildFondo(FF[i], vw, vh, dpr, G);
      progs.push({ name: `${id}/${i}`, G });
      // (que también pase por packProg, como en la feed)
      packProg({ gen: 0, N: Float32Array.from(G.nodes), A: Float64Array.from(G.anims), ops: Float32Array.from(G.ops), SPR: new Float32Array(G.sprites.length * 14), MS: [], objs: G.objs, W: P.W, H: P.H, fondo });
      return fondo;
    });
    for (let i = 0; i + 1 < built.length; i++) pairs.push({ name: `${id}/${i}-${i + 1}`, FA: built[i], FB: built[i + 1] });
  }
  checkNodes(R, r, progs);
  checkFondo(R, r, vw, vh, pairs);
  Skia.Feed.reset();
  return { ok: R.bad === 0, checks: R.n, values: R.vals, bad: R.bad, maxDiff: R.maxD, tol: TOL, fails: R.fails, ms: Date.now() - t0 };
}
