// Decimocuarta prueba: la preparación en C++ (native/skia/SpikePrep.h) contra la de JavaScript (prep.js, atlas.js y
// template() de arm3.js). Se corre en el celular con `soulnetspike3://check?only=num14`.
// - Números: el alto, las cajas, los nodos, las animaciones, las operaciones, el Fondo y las plantillas de cada post;
//   1e-3 px de tolerancia en las medidas y lo demás exacto (los trazados, por su SVG).
// - Cajas: cada una dibujada en C++ contra la de JavaScript (drawSprite), píxel a píxel.
// - En paralelo: preparar dos posts a la vez, uno por hilo de armado, da lo mismo que de a uno.
// - Los posts: todos los de las feeds de la prueba y otros al azar, con semilla, que cubren todos los tipos de elemento,
//   3 niveles de anidado, grupos con herencia, estilos de texto y todas las formas de galería, marco y sombra.
import { Skia, ClipOp, BlendMode } from '@shopify/react-native-skia';
import { runOnRuntimeAsync } from 'react-native-worklets';
import { AFXK, DEF, ENUM, SHAPEK, TEXK, clean, cleanRuns } from '@soulnet/model';
import { prepPost, prepFondo } from './prep.js';
import { buildProgram, buildFondo, pxSize, OPTS } from './atlas.js';
import { Builder3, isMask } from './arm3.js';
import { packFEl } from './feedc.js';
import { drawSprite, workers } from './raster.js';
import { startCpp, addPosts, dropPosts, flatTpl } from './prepcpp.js';
import { checkMesh } from './check16.js';
import { feed as makeFeed, rng } from '../data/gen.js';
import { TEST_PNG, FINE_PNG } from '../data/img.js';

const TOL = 1e-3;
const TOT = { a8: 1024, rgba: 384 };
const COLS = ['#ff38d1', '#6b47ff', '#12a46f', '#2ef2ff', '#ffe600', '#ff5a36', '#1d1a52', '#ffffff', '#16161a'];

// ---------- posts al azar ----------
export function randomPost(seed) {
  const r = rng(seed);
  const chance = (p) => r() < p;
  let id = 0;
  const layers = [];
  const anims = (p) => (chance(p) ? Array.from({ length: r.int(1, 3) }, () => ({ fx: r.pick(AFXK), by: r.pick(['time', 'scroll', 'both']), amt: r(), per: r.range(1, 9), cyc: r.range(0.2, 2) })) : undefined);
  const TXT = ['Straße y ñandú', 'hola\nmundo', 'ﬁn de año 🎉', 'luz', 'texto un poco más largo para que corte en varias líneas', 'ǆ İi'];
  const el = (o, lvl) => {
    const kind = o.kind || r.pick(['fig', 'fig', 'tex', 'image', 'text', 'group']);
    const l = {
      id: 'e' + ++id, kind, shape: r.pick(SHAPEK), color: r.pick(COLS), soft: chance(0.5) ? r.range(0.02, 0.3) : 0, x: r.range(0.1, 0.9), y: r.range(0.1, 0.9), w: r.range(0.15, 0.9), h: r.range(0.1, 0.7),
      keep: chance(0.2), anims: anims(0.4), ...o,
    };
    if (kind === 'tex') Object.assign(l, { tex: TEXK[seed + id < 0 ? 0 : (seed + id) % TEXK.length], alpha: r.range(0.1, 1), scale: r.range(4, 40) });
    if (kind === 'image') Object.assign(l, { src: r.pick(['a1', 'a2', 'a9']), fit: r.pick(['cover', 'contain']) });
    if (kind === 'text' || kind === 'group') l.ts = r.pick(['base', 't1', 't2', 't3', 't4']);
    if (kind === 'text') Object.assign(l, { text: r.pick(TXT), align: r.pick(['left', 'center', 'right']) });
    layers.push(l);
    if (lvl < 3 && chance(kind === 'group' ? 1 : 0.45)) for (let k = r.int(1, 3); k > 0; k--) el({ in: l.id, inh: chance(0.5) ? ['color', 'shape', 'soft', 'ts'].filter(() => chance(0.6)) : undefined }, lvl + 1);
  };
  for (let k = r.int(1, 4); k > 0; k--) el({ space: 'feed' }, 1);
  for (let k = r.int(0, 2); k > 0; k--) el({ space: 'around', front: chance(0.5), x: r.range(-0.3, 1.3), y: r.range(-0.3, 1.3) }, 1);
  if (chance(0.6)) el({ space: 'post', kind: 'fig', shape: 'rect', soft: chance(0.5) ? 0.03 : 0, x: 0.5, y: 0.5, w: 1, h: 1, anims: undefined, keep: false }, 3);
  for (let k = r.int(2, 6); k > 0; k--) el({ space: 'post' }, 1);
  const ts = (i) => ({ id: 't' + i, name: 'T' + i, font: r.pick(['base', ...ENUM.font]), scale: r.range(0.6, 2.5), color: r.pick(['text', 'accent', ...COLS]), bold: chance(0.5), italic: chance(0.3), upper: chance(0.4), tracking: r.range(-0.05, 0.3), fx: r.pick(['base', ...ENUM.textFx]) });
  const s = clean({
    ...DEF, font: r.pick(ENUM.font), nameFont: r.pick(['base', ...ENUM.font]), size: r.range(12, 40), leading: r.range(1, 2.2), tracking: r.range(-0.05, 0.3), align: r.pick(ENUM.align), bold: chance(0.3), italic: chance(0.3), upper: chance(0.3),
    text: r.pick(COLS), accent: r.pick(COLS), textFx: ENUM.textFx[seed % ENUM.textFx.length], textStyles: [1, 2, 3, 4].map(ts), layers,
    border: chance(0.7) ? r.range(0, 8) : 0, borderStyle: ENUM.borderStyle[seed % 4], borderColor: r.pick(COLS), borderLayer: ENUM.borderLayer[seed % 3], radius: r.range(0, 40), pad: r.range(12, 48), shadow: ENUM.shadow[(seed >> 2) % 4], tilt: r.range(-4, 4),
    galShape: chance(0.5) ? 'rect' : r.pick(SHAPEK), galRatio: ENUM.galRatio[seed % ENUM.galRatio.length], galFit: r.pick(ENUM.galFit), galDots: r.pick(ENUM.galDots), galRadius: r.range(0, 40), galWide: chance(0.5),
  });
  const run = (t) => ({ t, s: r.pick(['base', 't1', 't2', 't3', 't9']), ...(chance(0.3) ? { f: r.pick(ENUM.font) } : null) });
  const runs = cleanRuns([run('Primer párrafo con ñ y ß.'), run(' Sigue\n'), run('Segundo'), run(' párrafo\n\nTercero 🎈'), run(' y el final')]);
  const gal = chance(0.5);
  return {
    key: 'r' + seed, name: r.pick(['Ana Paz', 'ß', 'Émile de la Cruz', '']), handle: '@x' + seed, time: 'hace 2 h', likes: r.int(0, 2000), comments: r.int(0, 9), quotes: r.int(0, 9),
    s, runs, assets: { a1: TEST_PNG, a2: FINE_PNG }, gallery: gal ? { at: r.int(0, 6), items: Array.from({ length: r.int(1, 4) }, (_, k) => ({ id: 'm' + (k + 1), type: 'image', ar: r.range(0.4, 2.5) })) } : null, media: gal ? { m1: chance(0.7) ? FINE_PNG : undefined } : null,
  };
}

// un post al azar con copias de sus elementos (los que no tienen nada adentro), al lado o en el mismo centro: lo que "lo que se mueve igual, junto" junta
export function conCopias(p, seed) {
  const r = rng(seed);
  let id = Math.max(...p.s.layers.map((l) => +l.id.slice(1) || 0));
  const layers = p.s.layers.flatMap((l) => {
    if (p.s.layers.some((k) => k.in === l.id) || r() < 0.3) return [l];
    const d = r() < 0.5 ? 0 : 0.05, k = r.range(0.6, 1);
    return [{ ...l, soft: 0 }, { ...l, soft: 0, id: 'e' + ++id, x: l.x + d, y: l.y + d, w: l.w * k, h: l.h * k, anims: l.anims ? [...l.anims].reverse().map((a) => ({ ...a })) : undefined }];
  });
  return { ...p, key: p.key + 'c', s: clean({ ...p.s, layers }) };
}

// ---------- lo mismo, en JavaScript ----------
const bit = (x) => (x ? 1 : 0);
function objNums(o) {
  if (o.pts) return [0, o.bw, o.bh, 0, 0, 0, 0, 0, ...o.pts.flat()];
  if (o.rect) return [2, 0, 0, o.rect.x, o.rect.y, o.rect.width, o.rect.height, o.rx];
  if (typeof o.w === 'number') return [1, 0, 0, o.x, o.y, o.w, o.h, 0];
  return [3];
}
const svg = (p) => (p ? p.toSVGString() : null);
function felJs(f) {
  const p = packFEl({ ...f, kids: [] });
  return {
    ck: p.ck, n: [p.k, p.shape, p.x, p.y, p.w, p.h, p.soft, p.op, p.RW, p.RH, p.bw, p.bh, p.alpha, p.size, ...p.rgb, p.sp, bit(p.tri), bit(p.blurEl)],
    anims: p.anims ? [...p.anims] : [], pts: p.pts ? [...p.pts] : [], clip: svg(p.kclip), kids: f.kids.map(felJs),
  };
}
export function jsPrep(post, { W, vw, vh, dpr, fonts }) {
  const P = prepPost(post, W, fonts, { atlas: true });
  const G = buildProgram(P, dpr);
  const fondo = buildFondo(prepFondo(post.s, post.assets, { W: vw, H: vh }, fonts), vw, vh, dpr, G);
  const X = Builder3.prototype.prep.call({ env: { prepare: () => ({ P, G, fondo, cost: null }), lote: false }, id: 0, nPrep: 0, A: { total: TOT }, cpu: () => 0 }, 0);
  const q = OPTS.occl ? G.opaque : null;
  return {
    G,
    d: {
      m: [P.W, P.H, P.tilt || 0, P.ovTop, P.ovBottom, P.count, P.animated, X.level, bit(q), ...(q ? [q.x, q.y, q.w, q.h, q.r, q.node] : [0, 0, 0, 0, 0, -1])],
      N: [...G.nodes], A: [...G.anims], ops: [...G.ops], S: G.sprites.flatMap((s) => [s.lx, s.ly, s.lw, s.lh, s.kx, s.ky, bit(s.a8), bit(s.blur), bit(isMask(s))]),
      tD: flatTpl(X.tplD), tF: flatTpl(X.tplF), objs: G.objs.map(objNums), fondo: fondo.map(felJs),
    },
  };
}
// compara: { bad: [{ at, js, cpp }], max } (exact: sin tolerancia; tol(k): la de cada lugar)
export function cmpNums(at, a, b, tol, out) {
  if (a.length !== b.length) { out.bad.push({ at: at + '.largo', js: a.length, cpp: b.length }); return; }
  for (let k = 0; k < a.length; k++) {
    out.n++;
    const d = Math.abs(a[k] - b[k]);
    if (d > out.max) out.max = d;
    if (!(d <= tol(k))) out.bad.push({ at: `${at}[${k}]`, js: a[k], cpp: b[k] });
  }
}
const all = () => TOL;
const none = () => 0;
function cmpF(at, a, b, out) {
  if (a.ck !== b.ck) out.bad.push({ at: at + '.ck', js: a.ck, cpp: b.ck });
  if (a.clip !== b.clip) out.bad.push({ at: at + '.clip', js: String(a.clip).slice(0, 80), cpp: String(b.clip).slice(0, 80) });
  cmpNums(at + '.n', a.n, b.n, (k) => (k < 2 || k > 13 ? 0 : TOL), out);
  cmpNums(at + '.anims', a.anims, b.anims, none, out);
  cmpNums(at + '.pts', a.pts, b.pts, all, out);
  if (a.kids.length !== b.kids.length) out.bad.push({ at: at + '.kids', js: a.kids.length, cpp: b.kids.length });
  else a.kids.forEach((k, i) => cmpF(`${at}.${i}`, k, b.kids[i], out));
}
export function cmpPrep(j, c) {
  const out = { n: 0, max: 0, bad: [] };
  cmpNums('medidas', j.m, c.m, (k) => ((k >= 5 && k <= 8) || k === 14 ? 0 : TOL), out);
  cmpNums('nodos', j.N, c.N, (k) => (k % 10 >= 1 && k % 10 <= 6 ? TOL : 0), out);
  cmpNums('animaciones', j.A, c.A, none, out);
  // (LOW_BEGIN lleva la escala, que es una medida; lo demás son números enteros)
  cmpNums('operaciones', j.ops, c.ops, (k) => (j.ops[k - (k % 8)] === 10 ? TOL : 0), out);
  cmpNums('cajas', j.S, c.S, (k) => (k % 9 < 6 ? TOL : 0), out);
  cmpNums('borrador', j.tD, c.tD, none, out);
  cmpNums('completo', j.tF, c.tF, none, out);
  if (j.objs.length !== c.objs.length) out.bad.push({ at: 'objetos', js: j.objs.length, cpp: c.objs.length });
  else j.objs.forEach((o, i) => cmpNums(`objeto ${i}`, o, c.objs[i], (k) => (k ? TOL : 0), out));
  if (j.fondo.length !== c.fondo.length) out.bad.push({ at: 'Fondo', js: j.fondo.length, cpp: c.fondo.length });
  else j.fondo.forEach((f, i) => cmpF(`Fondo ${i}`, f, c.fondo[i], out));
  return out;
}

function runW(...a) { 'worklet'; return Skia.Feed.prepRun(...a); }
let KEY = 900000000;
// feeds: ids de gen.js; azar: cuántos posts al azar; px: comparar también cada caja
export async function check14({ feeds, azar, px, view, fonts, note, log }) {
  startCpp(fonts);
  const low = !!OPTS.low;
  const occl = !!OPTS.occl;
  const pool = workers(2);
  const out = [];
  const sets = feeds.map((f) => [f, makeFeed(f)]);
  if (azar) sets.push(['al azar', Array.from({ length: azar }, (_, i) => randomPost(1000 + i))], ['al azar con copias', Array.from({ length: azar / 2 }, (_, i) => conCopias(randomPost(2000 + i), i))]);
  for (const [name, posts] of sets) {
    note(`números ${name}`);
    const ids = addPosts(posts);
    const args = (i, key) => [ids[i], key, view.W, view.vw, view.vh, view.dpr, TOT.a8, TOT.rgba, low, occl, !!OPTS.merge];
    const R = { feed: name, posts: posts.length, nums: 0, max: 0, badPosts: 0, bad: [], boxes: 0, boxesBad: 0, boxMax: 0, boxDiff: 0, boxList: [], par: 0, parBad: 0, ctl: 0, ctlBad: 0, mallas: { n: 0, bad: 0, list: [], lados: 0, red: [0, 0, 0], core: 0, rect: 0, rechazadas: 0 }, cover: { anims: 0, kinds: {}, nivel3: 0 } };
    const dumps = [];
    const c0 = Skia.Feed.cpuNow();
    let cJs = 0;
    let cCpp = 0;
    for (let i = 0; i < posts.length; i++) {
      await new Promise((r) => setTimeout(r, 0)); // eslint-disable-line no-await-in-loop
      const a0 = Skia.Feed.cpuNow();
      const J = jsPrep(posts[i], { ...view, fonts });
      const a1 = Skia.Feed.cpuNow();
      const key = ++KEY;
      const r = Skia.Feed.prepRun(...args(i, key));
      cCpp += Skia.Feed.cpuNow() - a1;
      cJs += a1 - a0;
      if (!r || r.error) { R.badPosts++; if (R.bad.length < 20) R.bad.push({ i, at: 'preparar', cpp: r ? r.error : 'nada' }); dumps.push(null); continue; }
      const s = Skia.Feed.prepDump(key);
      dumps.push(s);
      const C = JSON.parse(s);
      const d = cmpPrep(J.d, C);
      // (control: con un solo número cambiado en cada parte, la comparación tiene que verlo)
      for (const k of ['m', 'N', 'A', 'ops', 'S', 'tD', 'tF']) {
        if (!C[k].length) continue;
        const at = (i * 7919) % C[k].length;
        const old = C[k][at];
        C[k][at] = old + 0.01;
        R.ctl++;
        if (cmpPrep(J.d, C).bad.length !== d.bad.length + 1) R.ctlBad++;
        C[k][at] = old;
      }
      R.nums += d.n;
      // (lo quieto, junto) cuántos elementos quedaron juntos, en cuántas cajas, y los mosaicos de lo completo (un canal, color)
      R.juntos = (R.juntos || 0) + J.G.merged;
      R.juntosMov = (R.juntosMov || 0) + J.G.mergedMov;
      R.juntas = (R.juntas || 0) + J.G.sprites.filter((x) => x.d.f === 'merged').length;
      R.els = (R.els || 0) + J.d.m[5];
      R.mosaicos = [(R.mosaicos ? R.mosaicos[0] : 0) + J.d.tF[2], (R.mosaicos ? R.mosaicos[1] : 0) + J.d.tF[3]];
      if (d.max > R.max) R.max = d.max;
      if (d.bad.length) { R.badPosts++; for (const b of d.bad.slice(0, 3)) if (R.bad.length < 20) R.bad.push({ i, ...b }); }
      if (px && !d.bad.length) {
        for (let k = 0; k < J.G.sprites.length; k++) {
          const sp = J.G.sprites[k];
          const z = pxSize(sp, 1);
          if (z.w > 2048 || z.h > 2048) continue;
          const surf = Skia.Surface.Make(z.w, z.h);
          const c = surf.getCanvas();
          c.save();
          c.clipRect(Skia.XYWHRect(0, 0, z.w, z.h), ClipOp.Intersect, false);
          c.scale(z.w / sp.lw, z.h / sp.lh);
          c.translate(-sp.lx, -sp.ly);
          drawSprite(c, sp.d);
          c.restore();
          const q = Skia.Feed.prepCmp(key, k, surf, z.w, z.h);
          // (decimosexta prueba) las mallas de la caja: C++ contra mesh.js, y lo que tienen que cumplir
          {
            const M = Skia.Feed.meshCmp(surf, !!sp.a8, z.w, z.h, sp.lw, sp.lh, view.dpr);
            const T = R.mallas;
            T.n++;
            const g = M && checkMesh({ px: new Uint8Array(M.px), m: M.m && new Float64Array(M.m), r250: M.r250 && new Float64Array(M.r250), f: M.f && new Float64Array(M.f), r1000: M.r1000 && new Float64Array(M.r1000), r4000: M.r4000 && new Float64Array(M.r4000), c: M.c && new Float64Array(M.c), opaco: M.opaco || 0 }, z.w, z.h, sp.a8 ? 1 : 4, sp.lw * view.dpr, sp.lh * view.dpr);
            if (!g || g.bad.length) { T.bad++; if (T.list.length < 10) T.list.push({ i, k, f: sp.d.f, w: z.w, h: z.h, bad: g ? g.bad : ['sin datos'] }); }
            if (g) { T.lados += g.lados; g.red.forEach((x, q) => { T.red[q] += x; }); T.core += g.core; T.rect += g.rect; if (M.bad) T.rechazadas++; }
          }
          // (control: la misma caja con una mancha de más tiene que dar distinta, en todas las cajas de más de 16 px)
          if (z.w > 16 && z.h > 16) {
            const pt = Skia.Paint();
            pt.setColor(Skia.Color('#80ff0040'));
            pt.setBlendMode(BlendMode.Xor);
            c.drawRect(Skia.XYWHRect(4, 4, 8, 8), pt);
            const x = Skia.Feed.prepCmp(key, k, surf, z.w, z.h);
            R.ctl++;
            if (!x || x[1] < 30) R.ctlBad++;
          }
          if (surf.dispose) surf.dispose();
          R.boxes++;
          if (!q) { R.boxesBad++; continue; }
          if (q[3] > 0) R.boxDiff++;
          if (q[3] > R.boxMax) R.boxMax = q[3];
          // (el criterio de la imagen: como mucho el 0,1 % de los píxeles con más de 1 nivel y 10 con más de 3)
          if (q[1] > 0.001 * q[0] || q[2] > 10) { R.boxesBad++; if (R.boxList.length < 20) R.boxList.push({ i, k, f: sp.d.f, t: sp.d.E ? sp.d.E.k : null, w: z.w, h: z.h, mas1: q[1], mas3: q[2], max: q[3] }); }
        }
      }
      Skia.Feed.prepDrop(key);
      for (const l of posts[i].s.layers) { R.cover.kinds[l.kind] = (R.cover.kinds[l.kind] || 0) + 1; if (l.anims) R.cover.anims++; const up = posts[i].s.layers.find((x) => x.id === l.in); if (up && up.in) R.cover.nivel3++; }
    }
    // de a dos, uno por hilo
    note(`en paralelo ${name}`);
    for (let i = 0; i < posts.length; i += 2) {
      const pair = [i, i + 1].filter((x) => x < posts.length);
      const keys = pair.map(() => ++KEY);
      await Promise.all(pair.map((x, j) => runOnRuntimeAsync(pool[j].rt, runW, ...args(x, keys[j])))); // eslint-disable-line no-await-in-loop
      pair.forEach((x, j) => { R.par++; if (Skia.Feed.prepDump(keys[j]) !== dumps[x]) R.parBad++; Skia.Feed.prepDrop(keys[j]); });
    }
    dropPosts(ids);
    Object.assign(R, { ms: Math.round(Skia.Feed.cpuNow() - c0), jsPorPost: +(cJs / posts.length).toFixed(1), cppPorPost: +(cCpp / posts.length).toFixed(1), ok: !R.badPosts && !R.boxesBad && !R.mallas.bad && (!px || R.mallas.n > 0) && !R.parBad && !R.ctlBad && R.ctl > 0 && R.nums > 0 });
    out.push(R);
    log({ ev: 'info', what: 'num14', ...R });
  }
  return { ok: out.length > 0 && out.every((x) => x.ok), results: out };
}
