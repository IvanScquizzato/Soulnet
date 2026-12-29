// Dibujar una caja del atlas en la CPU (variante C). Cada caja es un descriptor ({ f, ... }) en lugar de una función,
// para poder dibujarla en otro hilo (docs/tecnologia.md, "Cliente: armar sin tirones"): todo lo de acá son worklets.
// Los hilos de armado son runtimes de worklets propios (fuera de los hilos de JS y de UI); cada caja se dibuja sin
// depender de las otras, así que se reparten entre ellos. Al hilo de JS vuelven los píxeles (SkData) y la malla.
import { Skia, ClipOp, BlendMode, ColorType, AlphaType } from '@shopify/react-native-skia';
import { createWorkletRuntime, runOnRuntimeAsync } from 'react-native-worklets';
import { drawBody, drawEl, drawShadows, drawBorder, drawContent, fondoBody } from './draw.js';
import { meshOf, meshOf2, occOf } from './mesh.js';

// lo de adentro (quieto) de un contenedor, recortado por su forma o sus letras, en las coordenadas de su centro
function drawKids(c, E) {
  'worklet';
  c.save();
  c.translate(-E.w / 2, -E.h / 2);
  if (E.kclip) c.clipPath(E.kclip, ClipOp.Intersect, true);
  const box = Skia.XYWHRect(0, 0, E.w, E.h);
  if (E.letters) c.saveLayer(undefined, box);
  for (let i = 0; i < E.kids.length; i++) drawEl(c, { ...E.kids[i], anims: null }, 0, 0, false);
  if (E.letters) {
    const mp = Skia.Paint();
    mp.setBlendMode(BlendMode.DstIn);
    c.saveLayer(mp, box);
    E.letters.para.paint(c, 0, E.letters.y);
    c.restore();
    c.restore();
  }
  c.restore();
}

export function drawSprite(c, d) {
  'worklet';
  const f = d.f;
  if (f === 'body') drawBody(c, d.E, 1, 0);
  else if (f === 'para') {
    const B = d.B;
    c.save();
    c.clipRect(B.box, ClipOp.Intersect, true);
    B[d.w].paint(c, B.px, B.py);
    c.restore();
  } else if (f === 'el') drawEl(c, { ...d.E, cx: 0, cy: 0, anims: null }, 0, 0, false);
  else if (f === 'kids') drawKids(c, d.E);
  else if (f === 'letters') { c.translate(-d.E.w / 2, -d.E.h / 2); d.E.letters.para.paint(c, 0, d.E.letters.y); } else if (f === 'kclip') {
    // la forma del contenedor (su núcleo), para recortar lo de adentro con un shader
    const p = Skia.Paint();
    p.setAntiAlias(true);
    p.setColor(Skia.Color('#ffffff'));
    c.translate(-d.E.w / 2, -d.E.h / 2);
    c.drawPath(d.E.kclip, p);
  } else if (f === 'card') {
    const r = d.r;
    c.save();
    c.clipRect(Skia.XYWHRect(r.lx, r.ly, r.lw, r.lh), ClipOp.Intersect, false);
    if (d.what === 'shadows') drawShadows(c, d.F);
    else drawBorder(c, d.F);
    c.restore();
  } else if (f === 'content') drawContent(c, [d.it]);
  else if (f === 'fondo') fondoBody(c, d.fd, d.bx, 1, 0, d.bf || null);
  else if (f === 'merged') {
    // elementos seguidos quietos o que se mueven igual, en una sola caja (cada uno en su lugar dentro de su contenedor; si
    // se mueven, medida desde el centro del nodo con el que se mueven)
    c.translate(-(d.ox || 0), -(d.oy || 0));
    for (let i = 0; i < d.list.length; i++) drawEl(c, { ...d.list[i], anims: null }, 0, 0, false);
  }
}

// Una caja: dibuja el descriptor en una superficie de la CPU del tamaño de la caja (girada si va girada en la página) y
// devuelve los píxeles en tiras de hasta `strip` bytes (cada una un SkData, para subirlas de a partes) y su malla.
// (octava prueba) occ: los centros opacos posibles (atlas.js, occCands): el primero que cae entero sobre píxeles opacos
// va al final de la malla ([-1, n, u, v, …]); mesh2: las mallas más ajustadas (mesh.js, meshOf2)
// (undécima prueba) nat: { page, x, y, slot, ring, native, chk } con el armado revisado (arm2). Con native (armnat), la
// caja se termina en C++ (Skia.Feed.finishBox: lee los píxeles, calcula la malla y el centro opaco y pone las tiras en la
// cola del hilo de render); a JavaScript vuelven solo la malla y los tiempos. chk: además, la malla y el centro opaco
// calculados en JavaScript (mesh.js), para compararlos. Siempre devuelve los tiempos de cada paso (tm, ms): draw (de CPU
// del hilo) y drawW (de reloj), read, mesh, cut, y end (el reloj del motor al terminar, para la espera hasta el hilo de JS)
// (armnat) una superficie por hilo de armado, que se reutiliza: el lienzo de getCanvas() guarda la superficie y no se puede
// soltar (solo el GC del hilo lo suelta), así que una superficie nueva por caja queda viva hasta que corre el GC, y sin la
// basura del camino de JavaScript corre poco (el heap nativo crecía a 700 MB). La caja se dibuja arriba a la izquierda,
// recortada a su tamaño.
const BOX_MAX = 2048;
function boxSurface() {
  'worklet';
  const G = globalThis;
  if (!G.__snBox) {
    const s = Skia.Surface.Make(BOX_MAX, BOX_MAX);
    if (!s) return null;
    G.__snBox = { s, c: s.getCanvas(), clear: Skia.Color('transparent') };
  }
  return G.__snBox;
}
function drawBoxOn(c, d, lx, ly, lw, lh, w, h, rot, rw) {
  'worklet';
  if (rot) { c.translate(rw, 0); c.rotate(90, 0, 0); }
  c.scale(w / lw, h / lh);
  c.translate(-lx, -ly);
  drawSprite(c, d);
}
export function rasterBox(d, lx, ly, lw, lh, w, h, rot, a8, strip, wantMesh, occ, mesh2, nat) {
  'worklet';
  const T = Skia.traceBegin;
  if (T) Skia.traceBegin('sn.caja');
  const F = Skia.Feed;
  // (duodécima prueba, arm3) lo que esperaba en la cola de este hilo y ya se soltó: no se dibuja
  if (nat && nat.pcs && F.partDead(nat.part)) { if (T) Skia.traceEnd(); return { dead: true, skipped: true, workMs: 0 }; }
  const tm = nat && F && F.cpuNow ? { c0: F.cpuNow(), w0: F.now() } : null;
  const rw = rot ? h : w;
  const rh = rot ? w : h;
  const B = nat && nat.native && rw <= BOX_MAX && rh <= BOX_MAX ? boxSurface() : null;
  const surf = B ? B.s : Skia.Surface.Make(rw, rh);
  if (!surf) { if (T) Skia.traceEnd(); return null; }
  const c = B ? B.c : surf.getCanvas();
  if (T) Skia.traceBegin('sn.caja.dibujar');
  if (B) {
    c.save();
    c.clipRect(Skia.XYWHRect(0, 0, rw, rh), ClipOp.Intersect, false);
    c.drawColor(B.clear, BlendMode.Src);
  }
  drawBoxOn(c, d, lx, ly, lw, lh, w, h, rot, rw);
  if (B) c.restore();
  surf.flush();
  if (T) Skia.traceEnd();
  if (tm) { tm.draw = F.cpuNow() - tm.c0; tm.drawW = F.now() - tm.w0; }
  if (nat && nat.native) {
    // (armnat) lo demás, en C++
    if (T) Skia.traceBegin('sn.caja.nativo');
    if (nat.pcs) {
      // (arm3) la caja se corta en pedazos al subirla, y su malla también (native/skia/SpikeFeed.h, finishPcs)
      const o3 = F.finishPcs(surf, a8, wantMesh, occ || null, lx, ly, lw, lh, w, h, nat.part, nat.k, nat.pcs, strip, !!nat.chk);
      if (T) Skia.traceEnd();
      if (!B && surf.dispose) surf.dispose();
      if (T) Skia.traceEnd();
      if (o3.error) return null;
      const e3 = F.now();
      return {
        rw, rh, parts: null, mesh: null, dead: o3.dead, empty: o3.empty, bytes: o3.bytes, chk: nat.chk ? { same: true, cover: o3.cover, overlap: o3.overlap } : null, workMs: e3 - tm.w0,
        tm: { draw: tm.draw, drawW: tm.drawW, read: o3.read, mesh: o3.meshMs, cut: o3.cut, end: e3 },
      };
    }
    const o = F.finishBox(surf, a8, rot, wantMesh && !mesh2, occ || null, lx, ly, lw, lh, w, h, nat.page, nat.x, nat.y, strip, nat.slot, !!nat.ring);
    if (T) Skia.traceEnd();
    let chk = null;
    if (nat.chk && !o.error) {
      // (verificación) lo mismo en JavaScript, con los mismos píxeles
      const im = surf.makeImageSnapshot();
      const px2 = im.readPixels(0, 0, { width: rw, height: rh, colorType: a8 ? ColorType.Alpha_8 : ColorType.RGBA_8888, alphaType: AlphaType.Premul });
      if (im.dispose) im.dispose();
      let m2 = wantMesh && px2 ? meshOf(px2, rw, rh, a8 ? 1 : 4, rot) : null;
      let occN = 0;
      if (m2 && occ) {
        const oc = occOf(px2, rw, rh, a8 ? 1 : 4, rot, occ, lx, ly, lw, lh, w, h);
        if (oc) { m2 = m2.concat([-1, oc.length / 2], oc); occN = 1; }
      }
      const m1 = o.mesh;
      let same = (m1 == null) === (m2 == null);
      let diff = null;
      if (same && m1) { same = m1.length === m2.length; for (let i = 0; same && i < m1.length; i++) if (m1[i] !== m2[i]) { same = false; diff = { i, a: m1[i], b: m2[i] }; } }
      if (!same && !diff) diff = { l1: m1 ? m1.length : -1, l2: m2 ? m2.length : -1 };
      if (diff) { diff.rot = rot; diff.a8 = a8; diff.rw = rw; diff.rh = rh; diff.occ = occN; diff.m1 = m1 ? m1.slice(0, 60) : null; diff.m2 = m2 ? m2.slice(0, 60) : null; }
      // (y la superficie reutilizada da los mismos píxeles que una nueva del tamaño de la caja)
      let pxSame = null;
      if (B && px2) {
        const s2 = Skia.Surface.Make(rw, rh);
        drawBoxOn(s2.getCanvas(), d, lx, ly, lw, lh, w, h, rot, rw);
        s2.flush();
        const i2 = s2.makeImageSnapshot();
        const px3 = i2.readPixels(0, 0, { width: rw, height: rh, colorType: a8 ? ColorType.Alpha_8 : ColorType.RGBA_8888, alphaType: AlphaType.Premul });
        if (i2.dispose) i2.dispose();
        if (s2.dispose) s2.dispose();
        pxSame = !!px3 && px3.length === px2.length;
        for (let i = 0; pxSame && i < px3.length; i++) if (px3[i] !== px2[i]) pxSame = false;
      }
      chk = { same, occ: occN, n: m1 ? m1.length : 0, pxSame, diff };
    }
    if (!B && surf.dispose) surf.dispose();
    if (T) Skia.traceEnd();
    if (o.error) return null;
    return { rw, rh, parts: null, mesh: o.mesh, dead: o.dead, chk, workMs: F.now() - tm.w0, tm: { draw: tm.draw, drawW: tm.drawW, read: o.read, mesh: o.meshMs, cut: o.cut + o.enq, end: F.now() } };
  }
  const c1 = tm ? F.cpuNow() : 0;
  const img = surf.makeImageSnapshot();
  const bpp = a8 ? 1 : 4;
  const px = img.readPixels(0, 0, { width: rw, height: rh, colorType: a8 ? ColorType.Alpha_8 : ColorType.RGBA_8888, alphaType: AlphaType.Premul });
  if (img.dispose) img.dispose();
  if (surf.dispose) surf.dispose();
  if (!px) { if (T) Skia.traceEnd(); return null; }
  const c2 = tm ? F.cpuNow() : 0;
  let mesh = wantMesh ? (mesh2 ? meshOf2(px, rw, rh, bpp, rot) : meshOf(px, rw, rh, bpp, rot)) : null;
  if (mesh && occ) {
    const oc = occOf(px, rw, rh, bpp, rot, occ, lx, ly, lw, lh, w, h);
    if (oc) mesh = mesh.concat([-1, oc.length / 2], oc);
  }
  const c3 = tm ? F.cpuNow() : 0;
  // tiras de filas enteras
  const rowB = rw * bpp;
  const rows = strip > 0 ? Math.max(1, Math.floor(strip / rowB)) : rh;
  const parts = [];
  for (let y = 0; y < rh; y += rows) {
    const n = Math.min(rows, rh - y);
    // (slice y no subarray: Data.fromBytes copia el buffer entero desde el principio, sin mirar el desplazamiento)
    parts.push({ y, h: n, data: Skia.Data.fromBytes(n === rh ? px : px.slice(y * rowB, (y + n) * rowB)) });
  }
  if (T) Skia.traceEnd();
  if (tm) { const c4 = F.cpuNow(); return { rw, rh, parts, mesh, tm: { draw: tm.draw, drawW: tm.drawW, read: c2 - c1, mesh: c3 - c2, cut: c4 - c3, end: F.now() } }; }
  return { rw, rh, parts, mesh };
}

// ---------- hilos de armado ----------
let POOL = null;
export function workers(n) {
  if (POOL && POOL.length === n) return POOL;
  POOL = [];
  // (undécima prueba) busyMs: cuánto trabajó cada hilo (de reloj, desde que se le manda la caja hasta que vuelve)
  for (let i = 0; i < n; i++) POOL.push({ rt: createWorkletRuntime({ name: `sn-armado-${i + 1}` }), busy: 0, busyMs: 0, workMs: 0, boxes: 0 });
  return POOL;
}
// dibuja una caja en el hilo menos ocupado
export function rasterOn(pool, ...args) {
  let w = pool[0];
  for (const x of pool) if (x.busy < w.busy) w = x;
  w.busy++;
  // (décima prueba) el motor anota en cada cuadro cuántas cajas se están dibujando en los hilos de armado
  const bf = Skia.Feed && Skia.Feed.building;
  if (bf) Skia.Feed.building(0, 1);
  const t0 = Date.now();
  // (duodécima prueba) workMs: lo que el hilo trabajó de verdad, sin la espera en su cola ni la del hilo de JS
  return runOnRuntimeAsync(w.rt, rasterBox, ...args).then((r) => { if (r && r.workMs) w.workMs = (w.workMs || 0) + r.workMs; return r; }).finally(() => { w.busy--; w.busyMs += Date.now() - t0; w.boxes++; if (bf) Skia.Feed.building(0, -1); });
}

// ---------- decimotercera prueba: el borrador, en lotes (docs/tecnologia.md; opción armlote) ----------
// Lo que hace falta para dibujar las cajas de un post viaja una sola vez a cada hilo de armado, al prepararlo (recSet), y
// queda guardado ahí por su clave hasta que el post se suelta (recDrop). El lote lleva solo los números de sus cajas y
// dónde va cada pedazo.
function recSet(key, sps) {
  'worklet';
  const G = globalThis;
  if (!G.__snRecs) G.__snRecs = {};
  G.__snRecs[key] = sps;
}
function recDrop(key) {
  'worklet';
  if (globalThis.__snRecs) delete globalThis.__snRecs[key];
}
// Un lote: cajas de una misma parte, una detrás de la otra. Antes de cada una mira si la parte se soltó o si quedó en
// pausa, y termina ahí. Devuelve un solo resultado: { rs: [resultado de cada caja dibujada], cut: null | 'dead' | 'hold' }
// boxes: [{ k, w, h, a8, pcs }]
function rasterBatch(key, part, boxes, strip, mesh, chk) {
  'worklet';
  const F = Skia.Feed;
  const w0 = F.now();
  const sps = globalThis.__snRecs ? globalThis.__snRecs[key] : null;
  const rs = [];
  let cut = null;
  if (!sps) cut = 'dead';
  for (let j = 0; j < boxes.length && !cut; j++) {
    if (F.partDead(part)) { cut = 'dead'; break; }
    if (F.partHeld(part)) { cut = 'hold'; break; }
    const b = boxes[j];
    const sp = sps[b.k];
    const r = rasterBox(sp.d, sp.lx, sp.ly, sp.lw, sp.lh, b.w, b.h, false, b.a8, strip, mesh, sp.occ, false, { native: true, part, k: b.k, pcs: b.pcs, whole: false, chk });
    rs.push(r);
    if (r && r.dead) cut = 'dead';
  }
  const end = F.now();
  return { rs, cut, workMs: end - w0, end };
}
export function sendRec(pool, key, sps) {
  for (const w of pool) runOnRuntimeAsync(w.rt, recSet, key, sps);
}
export function dropRec(pool, key) {
  for (const w of pool) runOnRuntimeAsync(w.rt, recDrop, key);
}
// un lote en un hilo dado
export function batchOn(w, ...args) {
  w.busy++;
  const bf = Skia.Feed && Skia.Feed.building;
  if (bf) Skia.Feed.building(0, 1);
  const t0 = Date.now();
  const n = args[2].length;
  return runOnRuntimeAsync(w.rt, rasterBatch, ...args).then((r) => { if (r && r.workMs) w.workMs = (w.workMs || 0) + r.workMs; return r; }).finally(() => { w.busy--; w.busyMs += Date.now() - t0; w.boxes += n; if (bf) Skia.Feed.building(0, -1); });
}
