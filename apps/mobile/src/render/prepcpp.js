// Decimocuarta prueba, prepcpp ("La preparación, en C++", docs/tecnologia.md): lo que del lado de JavaScript hace falta para
// preparar los posts y dibujar sus cajas en los hilos de armado (native/skia/SpikePrep.h). La fuente sigue siendo prep.js,
// atlas.js y draw.js; check14.js compara las dos.
// - start(): las formas, las fuentes y las proporciones de @soulnet/model, una sola vez; add(): cada post, en JSON, una sola
//   vez cuando llega a la feed, siempre pasado por clean() acá mismo (principio 2: C++ nunca recibe otra cosa).
// - Las imágenes van una sola vez, por número. Las mayúsculas y las iniciales van hechas (necesitan las tablas de Unicode).
import { Skia } from '@shopify/react-native-skia';
import { runOnRuntimeAsync } from 'react-native-worklets';
import { FMAP, GAL_RATIO, POLY, SHAPEK, clean, samplePts } from '@soulnet/model';
import { shapeCode } from './feedc.js';
import { initialsOf } from './prep.js';

const ASSETS = new Map(); // url -> número
let nAsset = 0;
let nPost = 0;
let started = false;

export function startCpp(fonts) {
  if (started) return;
  started = true;
  const each = (f) => Object.fromEntries(SHAPEK.map((k) => [k, f(k)]));
  Skia.Feed.prepInit(JSON.stringify({ poly: each((k) => POLY[k]), pts: each(samplePts), shape: each(shapeCode), fonts: Object.keys(FMAP), ratio: GAL_RATIO }), fonts);
}
const SVG = 'data:image/svg+xml,';
function assetId(url) {
  if (!url) return null;
  if (ASSETS.has(url)) return ASSETS.get(url);
  const m = /^data:image\/(png|jpeg|webp|gif);base64,(.*)$/.exec(url);
  let id = null;
  if (m || url.startsWith(SVG)) {
    id = ++nAsset;
    Skia.Feed.prepAsset(id, !m, m ? m[2] : decodeURIComponent(url.slice(SVG.length)));
  }
  ASSETS.set(url, id);
  return id;
}
const ids = (o) => (o ? Object.fromEntries(Object.entries(o).map(([k, u]) => [k, assetId(u)]).filter((x) => x[1] != null)) : null);
const up = (o, t) => { const u = t.toUpperCase(); return u === t ? o : { ...o, tu: u }; };
// el post como lo lee C++
export function packPost(p, idsOf = ids) {
  const s = clean(p.s);
  return {
    s: { ...s, layers: s.layers.map((l) => (l.kind === 'text' ? up(l, l.text) : l)) },
    runs: (p.runs || []).map((r) => up(r, r.t)),
    gallery: p.gallery || null, media: idsOf(p.media), assets: idsOf(p.assets),
    name: p.name || '', handle: p.handle || '', time: p.time || '', likes: p.likes || 0, comments: p.comments || 0, quotes: p.quotes || 0, ini: initialsOf(p.name),
  };
}
// los posts de una feed: devuelve sus números
export function addPosts(posts) {
  return posts.map((p) => { const id = ++nPost; Skia.Feed.prepPost(id, JSON.stringify(packPost(p))); return id; });
}
export function dropPosts(list) { for (const id of list) Skia.Feed.prepPost(id, null); }

// ---------- los hilos de armado ----------
function runW(...a) { 'worklet'; return Skia.Feed.prepRun(...a); }
function batchW(lot) { 'worklet'; return Skia.Feed.prepBatch(lot); }
function onW(w, n, fn, ...args) {
  w.busy++;
  Skia.Feed.building(0, 1);
  const t0 = Date.now();
  return runOnRuntimeAsync(w.rt, fn, ...args).finally(() => { w.busy--; w.busyMs += Date.now() - t0; w.boxes += n; Skia.Feed.building(0, -1); });
}

// ---------- lo que vuelve ----------
const KINDS = ['a8', 'rgba'];
// la plantilla de una parte, como la que arma template() en arm3.js (ver Tpl en SpikePrep.h)
export function readTpl(v) {
  const nb = v[6];
  const n = v[7];
  const out = { n: { a8: v[0], rgba: v[1] }, tiles: { a8: v[2], rgba: v[3] }, px: { a8: v[4], rgba: v[5] }, blocks: new Array(nb), boxes: new Array(n) };
  let o = 8;
  for (let i = 0; i < nb; i++, o += 3) out.blocks[i] = { kind: KINDS[v[o]], tw: v[o + 1], th: v[o + 2] };
  for (let i = 0; i < n; i++) {
    const np = v[o + 5];
    const pcs = new Array(np);
    const b = { k: v[o], size: { w: v[o + 1], h: v[o + 2], kind: KINDS[v[o + 3]] }, q: v[o + 4], pcs };
    o += 6;
    for (let j = 0; j < np; j++, o += 9) {
      const p = { ox: v[o + 2], oy: v[o + 3], sx: v[o + 4], sy: v[o + 5], sw: v[o + 6], sh: v[o + 7], own: v[o + 8] === 1 };
      if (v[o]) p.b = v[o + 1]; else p.t = v[o + 1];
      pcs[j] = p;
    }
    out.boxes[i] = b;
  }
  return out;
}
// (y al revés, para comparar)
export function flatTpl(t) {
  const out = [t.n.a8, t.n.rgba, t.tiles.a8, t.tiles.rgba, t.px.a8, t.px.rgba, t.blocks.length, t.boxes.length];
  for (const b of t.blocks) out.push(KINDS.indexOf(b.kind), b.tw, b.th);
  for (const b of t.boxes) {
    out.push(b.k, b.size.w, b.size.h, KINDS.indexOf(b.size.kind), b.q, b.pcs.length);
    for (const p of b.pcs) out.push(p.b != null ? 1 : 0, p.b != null ? p.b : p.t, p.ox, p.oy, p.sx, p.sy, p.sw, p.sh, p.own ? 1 : 0);
  }
  return out;
}
// lo que necesita el armado (arm3.js) de un post preparado en C++
export function readPrep(key) {
  const g = Skia.Feed.prepGet(key);
  if (!g) return null;
  const S = new Float64Array(g.S);
  const sprites = new Array(g.n);
  for (let k = 0; k < g.n; k++) sprites[k] = { lx: S[9 * k], ly: S[9 * k + 1], lw: S[9 * k + 2], lh: S[9 * k + 3] };
  const hasDraft = [...new Uint8Array(g.draft)].map((x) => x === 1);
  return { P: null, G: { sprites }, fondo: null, n: g.n, hasDraft, hasFull: hasDraft.some(Boolean), tplD: readTpl(new Int32Array(g.D)), tplF: readTpl(new Int32Array(g.F)), level: g.level, tplMs: 0, key, at: 0, adv: false };
}
// el resultado de un lote, como el de rasterBatch (raster.js)
const CUT = [null, 'dead', 'hold'];
function takeLot(lot, r, chk) {
  const v = new Float64Array(Skia.Feed.prepTake(lot));
  const rs = [];
  let o = 1;
  for (let k = 0; k < v[0]; k++) {
    const n = v[o + 9];
    const empty = [];
    for (let j = 0; j < n; j++) empty.push(v[o + 10 + j]);
    rs.push(v[o] === 2 ? null : {
      dead: v[o] === 1, bytes: v[o + 1], empty, chk: chk ? { same: true, cover: v[o + 7], overlap: v[o + 8] } : null,
      tm: { draw: v[o + 2], drawW: v[o + 3], read: v[o + 4], mesh: v[o + 5], cut: v[o + 6] },
    });
    o += 10 + n;
  }
  return { rs, cut: CUT[r[0]], workMs: r[1], end: r[2], begin: r[3] };
}
// lo que usa Builder3 (arm3.js, env.cpp). view: { W, vw, vh, dpr, low, occl, merge }
export function cppEnv(list, view) {
  return {
    run: (w, i, key, tot) => onW(w, 0, runW, list[i], key, view.W, view.vw, view.vh, view.dpr, tot.a8, tot.rgba, view.low, view.occl, !!view.merge).then((r) => { if (r && r.length) w.workMs = (w.workMs || 0) + r[8]; return r; }),
    read: readPrep,
    drop: (key, pend) => Skia.Feed.prepDrop(key, !!pend),
    // boxes: las de Builder3 ({ k, size, flat })
    batch: (w, key, part, boxes, strip, mesh, chk, draft) => {
      let n = 0;
      for (const b of boxes) n += 5 + b.flat.length;
      const f = new Float64Array(n);
      let o = 0;
      for (const b of boxes) {
        f[o] = b.k; f[o + 1] = b.size.w; f[o + 2] = b.size.h; f[o + 3] = b.size.kind === 'a8' ? 1 : 0; f[o + 4] = b.flat.length / 7;
        f.set(b.flat, o + 5);
        o += 5 + b.flat.length;
      }
      const lot = Skia.Feed.prepLot(key, part, strip, mesh, chk, f, !!draft);
      return onW(w, boxes.length, batchW, lot).then((r) => { w.workMs = (w.workMs || 0) + r[1]; return takeLot(lot, r, chk); });
    },
  };
}
