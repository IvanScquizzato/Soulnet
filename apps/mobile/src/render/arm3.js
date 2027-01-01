// Duodécima prueba: el atlas en mosaicos (docs/tecnologia.md, "El atlas en mosaicos"; opción arm3, siempre con armnat).
// Corre en el hilo de JS; las cajas se dibujan enteras en los hilos de armado (raster.js) y C++ las corta en pedazos
// (Skia.Feed.finishPcs).
// 1. Cada página de 2048 es una grilla de 8 × 8 mosaicos de 256. Un mosaico está libre o es de una sola parte (el borrador
//    o lo completo de un post). Administrar el lugar es contar mosaicos libres.
// 2. La plantilla (template): en qué mosaicos, numerados desde 0, va cada pedazo de cada caja. Se calcula una vez por post.
//    Los pedazos enteros (254 × 254 más 1 px de margen por lado) van solos en su mosaico; los restos y las cajas chicas se
//    juntan (MaxRects dentro de un mosaico); una máscara de más de 254 px va entera en un bloque de mosaicos contiguos.
// 3. Una sola regla de prioridad: la distancia a la pantalla (tasks). Un post se ve si se ve su tarjeta o lo de Alrededor.
// 4. Nunca se suelta nada de un post que se ve: es una condición de releasePart, con el scroll de ese momento.
import { MaxRects, PAGE, PAGE_BYTES, SS, pxSize, sprVals, takePageId } from './atlas.js';
import { batchOn, dropRec, rasterOn, sendRec } from './raster.js';
import { dragMotion, flingMotion, passOf } from './hora.js';

export const TILE = 256;
export const INNER = 254;
const N = PAGE / TILE; // mosaicos por lado
const KINDS = ['a8', 'rgba'];
const DRAFT = 0.25;
const SCALES = [1, 0.75, 0.5, 0.35]; // la escala fija de lo completo
const NEAR = 6; // borradores de los que no se ven, entre los dos lados
const KEEP = 6; // lo preparado se guarda a 6 posts o menos de los que se ven
const HYST = 240; // dp: para soltar algo de un post para otro que no se ve, el otro está al menos esto más cerca
// (no es del documento) al soltar, un post a menos de esto de la pantalla cuenta como que se ve: el scroll sigue mientras
// la orden de soltar llega al hilo de render
const VIS_PAD = 48;
const LATE = 50; // ms: un aviso del scroll que llega después cuenta como tarde
const STRIP = 256 * 1024;
const QUEUE = 2; // cajas (o lotes, con armlote) por hilo de armado: lo que dibuja y lo siguiente
// (decimotercera prueba, armlote) lo completo, en lotes de hasta 8 cajas o 512 × 512 px, lo que se cumpla primero
const LOT_N = 8;
const LOT_PX = 512 * 512;
const BOX_COST = 60 * 60; // (no es del documento) el costo fijo de una caja, en px: para repartir parejo un borrador
// (armhora) desde qué velocidad vale la hora de llegada en un arrastre, en dp por ms; cuánto le tiene que quedar a un post
// en pantalla cuando su borrador esté listo; cuánto tarda un borrador al empezar, y de cuántos sale la mediana
const FAST = 1.5;
const LEFT = 100;
const DUR0 = 60;
const DURN = 8;
// (no es del documento) lo completo de un post al empezar, para saber si termina antes de que salga (solo en un arrastre)
const FULL0 = 250;
// (no es del documento) sin avisos del scroll en este tiempo, el dedo está quieto (a FAST llega uno cada 64 ms)
const STILL = 150;
const SPAN_V = 120; // ms de avisos con los que se mide la velocidad del dedo
// (decimocuarta prueba) prepguarda: cuántos posts preparados se guardan; prepantes: cuántos se preparan antes, en la
// dirección del scroll y hacia el otro lado; desde cuánto cuenta que una preparación adelantada demoró un borrador (ms)
const KEPT = 60;
const AHEAD = 12;
const BACK = 3;
const ADV_LATE = 50;
let BUILDER = 0;
// (los ids de las partes viajan en un float32: por debajo de 2^24; y lejos de los lugares de arm2, que comparten slotDead)
let PART = 1 << 23;

const now = () => Date.now();
export const isMask = (sp) => !!sp.d && (sp.d.f === 'kclip' || sp.d.f === 'letters');

// ---------- la plantilla de una parte ----------
// list: [{ k, size: { w, h, kind }, q, mask }]. Devuelve { n: mosaicos sueltos por clase, blocks: [{ kind, tw, th }],
// tiles: el total por clase, boxes: [{ ...b, pcs: [{ t | b, ox, oy, sx, sy, sw, sh, own }] }] }: el pedazo (sx, sy, sw, sh)
// de la caja va en (ox, oy) del mosaico suelto t o del bloque b (ya con el margen de 1 px); own: solo en su mosaico.
export function template(list) {
  const out = { n: { a8: 0, rgba: 0 }, blocks: [], tiles: { a8: 0, rgba: 0 }, boxes: [], px: { a8: 0, rgba: 0 } };
  const rests = [];
  for (const b of list) {
    const { w, h, kind } = b.size;
    const box = { ...b, pcs: [] };
    out.boxes.push(box);
    out.px[kind] += w * h;
    if (b.mask && (w > INNER || h > INNER)) {
      const tw = Math.ceil((w + 2) / TILE);
      const th = Math.ceil((h + 2) / TILE);
      box.pcs.push({ b: out.blocks.length, ox: 1, oy: 1, sx: 0, sy: 0, sw: w, sh: h, own: false });
      out.blocks.push({ kind, tw, th });
      out.tiles[kind] += tw * th;
      continue;
    }
    for (let y = 0; y < h; y += INNER) {
      for (let x = 0; x < w; x += INNER) {
        const p = { t: -1, ox: 1, oy: 1, sx: x, sy: y, sw: Math.min(INNER, w - x), sh: Math.min(INNER, h - y), own: false };
        box.pcs.push(p);
        if (p.sw === INNER && p.sh === INNER) { p.own = true; p.t = out.n[kind]++; } else rests.push({ p, kind });
      }
    }
  }
  rests.sort((a, b) => Math.max(b.p.sw, b.p.sh) - Math.max(a.p.sw, a.p.sh) || b.p.sw * b.p.sh - a.p.sw * a.p.sh);
  const bins = { a8: [], rgba: [] };
  for (const { p, kind } of rests) {
    let best = null;
    let bb = null;
    for (const B of bins[kind]) {
      const r = B.m.find(p.sw + 2, p.sh + 2);
      if (r && (!best || r.ss < best.ss || (r.ss === best.ss && r.ls < best.ls))) { best = r; bb = B; }
    }
    if (!best) {
      bb = { m: new MaxRects(TILE, TILE), t: out.n[kind]++ };
      bins[kind].push(bb);
      best = bb.m.find(p.sw + 2, p.sh + 2);
    }
    bb.m.place(best);
    p.t = bb.t;
    p.ox = best.x + 1;
    p.oy = best.y + 1;
  }
  for (const k of KINDS) out.tiles[k] += out.n[k];
  return out;
}

// ---------- los mosaicos ----------
// rows: por página, 8 bytes con los mosaicos ocupados (un bit por mosaico: 64 bits por página)
const bits8 = (x) => { let n = 0; for (let v = x; v; v &= v - 1) n++; return n; };
export class Tiles {
  constructor({ nA8, nRgba, ids, skew }) {
    this.pages = { a8: [], rgba: [] };
    for (let k = 0; k < nA8; k++) this.pages.a8.push(ids ? ids() : takePageId());
    for (let k = 0; k < nRgba; k++) this.pages.rgba.push(ids ? ids() : takePageId());
    this.rows = { a8: this.pages.a8.map(() => new Uint8Array(N)), rgba: this.pages.rgba.map(() => new Uint8Array(N)) };
    this.free = { a8: nA8 * N * N, rgba: nRgba * N * N };
    // (control de la verificación: tres mosaicos de cada página ocupados desde el principio, para que todo caiga en otro lugar)
    if (skew) for (const k of KINDS) for (const r of this.rows[k]) { r[0] |= 7; this.free[k] -= 3; }
    this.total = { ...this.free };
    this.cap = nA8 * PAGE_BYTES.a8 + nRgba * PAGE_BYTES.rgba;
    this.exactN = 0; // (no se usa: está para el resumen, que es el mismo de arm2)
  }
  // Asigna los mosaicos de una plantilla: { got } o { fail: 'lugar' | 'bloque', kind }. freed: mosaicos que se cuentan
  // como sueltos (para saber si alcanza antes de soltar). Con commit, quedan ocupados.
  plan(tpl, freed, commit) {
    if (!freed) for (const k of KINDS) if (tpl.tiles[k] > this.free[k]) return { fail: 'lugar', kind: k };
    const rows = { a8: this.rows.a8.map((r) => r.slice()), rgba: this.rows.rgba.map((r) => r.slice()) };
    const free = { ...this.free };
    if (freed) {
      for (const t of freed) { rows[t.kind][t.p][t.c >> 3] &= ~(1 << (t.c & 7)); free[t.kind]++; }
      for (const k of KINDS) if (tpl.tiles[k] > free[k]) return { fail: 'lugar', kind: k };
    }
    const used = {};
    for (const k of KINDS) used[k] = rows[k].map((r) => { let n = 0; for (let y = 0; y < N; y++) n += bits8(r[y]); return n; });
    const got = { t: { a8: [], rgba: [] }, b: [] };
    // los bloques de las máscaras (los más grandes primero), en la página más llena donde entren
    const ord = tpl.blocks.map((_, i) => i).sort((a, b) => tpl.blocks[b].tw * tpl.blocks[b].th - tpl.blocks[a].tw * tpl.blocks[a].th);
    for (const i of ord) {
      const { kind, tw, th } = tpl.blocks[i];
      const pg = rows[kind].map((_, p) => p).sort((a, b) => used[kind][b] - used[kind][a] || a - b);
      let hit = null;
      for (const p of pg) {
        if (used[kind][p] + tw * th > N * N) continue;
        const R = rows[kind][p];
        for (let y = 0; y + th <= N && !hit; y++) {
          let occ = 0;
          for (let d = 0; d < th; d++) occ |= R[y + d];
          const m = (1 << tw) - 1;
          for (let x = 0; x + tw <= N; x++) if (!(occ & (m << x))) { hit = { p, x, y }; break; }
        }
        if (hit) break;
      }
      if (!hit) return { fail: 'bloque', kind };
      const m = ((1 << tw) - 1) << hit.x;
      for (let d = 0; d < th; d++) rows[kind][hit.p][hit.y + d] |= m;
      used[kind][hit.p] += tw * th;
      free[kind] -= tw * th;
      got.b[i] = { kind, p: hit.p, x: hit.x, y: hit.y, tw, th };
    }
    // los sueltos, de las páginas más llenas
    for (const k of KINDS) {
      let need = tpl.n[k];
      if (!need) continue;
      const pg = rows[k].map((_, p) => p).filter((p) => used[k][p] < N * N).sort((a, b) => used[k][b] - used[k][a] || a - b);
      for (const p of pg) {
        const R = rows[k][p];
        for (let c = 0; c < N * N && need; c++) {
          if (R[c >> 3] & (1 << (c & 7))) continue;
          R[c >> 3] |= 1 << (c & 7);
          got.t[k].push({ kind: k, p, c });
          need--;
        }
        if (!need) break;
      }
      if (need) return { fail: 'lugar', kind: k };
      free[k] -= tpl.n[k];
    }
    if (commit) { this.rows = rows; this.free = free; }
    return { got };
  }
  give(t) {
    const R = this.rows[t.kind][t.p];
    const m = 1 << (t.c & 7);
    if (!(R[t.c >> 3] & m)) throw new Error('arm3: un mosaico soltado dos veces');
    R[t.c >> 3] &= ~m;
    this.free[t.kind]++;
  }
  occupancy() {
    const o = {};
    for (const k of KINDS) {
      let pages = 0;
      let u = 0;
      for (const r of this.rows[k]) { let n = 0; for (let y = 0; y < N; y++) n += bits8(r[y]); if (n) pages++; u += n; }
      o[k] = { pages, of: this.rows[k].length, occ: pages ? u / (pages * N * N) : 0, freeTiles: this.free[k], tiles: this.total[k] };
    }
    return o;
  }
}

// ---------- el armado ----------
// env: { n, span(i) -> [arriba, abajo] con lo de Alrededor, card(i) -> [arriba, abajo] (dp del contenido), vh, scroll() (el de
//        ahora), nA8, nRgba, pool, mesh, occ, log, push(items), prepare(i) -> { P, G, fondo }, publish(R, SPR, MS, Q, B) }
export class Builder3 {
  constructor(env, skia) {
    this.env = env;
    this.F = skia.Feed;
    this.A = new Tiles({ nA8: env.nA8, nRgba: env.nRgba, skew: env.skew });
    this.recs = new Map();
    this.y = 0;
    this.dir = 1; // la última dirección
    this.turn = 0; // dónde empezó el tramo en esta dirección
    this.want = { first: 0, last: 0, center: 0 };
    this.fling = null; // { target, y }
    this.inflight = 0;
    this.dead = false;
    this.gen = 0;
    this.hist = [];
    // (decimotercera prueba)
    this.id = ++BUILDER;
    this.nPrep = 0;
    this.pre = null; // (prepya) lo preparado de todos los posts
    this.lots = env.lote ? env.pool.map(() => 0) : null; // lotes por hilo: el que dibuja y el siguiente
    this.moves = []; // los últimos avisos del scroll: { t, y }
    this.durs = []; // los últimos borradores: { ms, boxes }
    this.fulls = []; // y lo último completo, en ms
    this.lastPub = 0;
    this.skips = new Map(); // los que se saltean ahora: { ready }
    this.timer = null;
    this.prepCpu = 0;
    // (decimocuarta prueba) lo preparado que se guarda (en orden de uso: el primero es el usado hace más tiempo) y la
    // última preparación adelantada: { t0, t1 }
    this.kept = env.guarda || env.antes || env.cpp ? new Map() : null;
    // (prepcpp) lo que se está preparando en los hilos de armado: { key, adv, t }; las que fallaron; cuántas adelantadas
    // hay en camino y cuándo corrió la última de cada hilo
    this.pend = new Map();
    this.bad = new Set();
    this.nAdv = 0;
    this.advRun = env.pool ? env.pool.map(() => null) : [];
    this.keptMax = env.guardaN || KEPT;
    this.idleT = null;
    this.adv = null;
    this.advLate = 0;
    this.resetStats();
    this.refresh(0);
  }
  resetStats() {
    const part = () => ({ boxes: 0, redraws: 0, redrawsRel: 0, redrawsBack: 0, released: 0, rebuilt: 0, freedNoRoom: 0, noFit: 0, bytes: 0, cpuMs: 0, wallMs: 0, parts: 0 });
    this.st = {
      t0: now(), parts: { draft: part(), full: part(), up: part() }, opened: 0, classMiss: 0, blurrier: 0, pagesMax: { a8: 0, rgba: 0 },
      occ: [], prep: [], pack: [], tpl: [], box: { draw: [], drawW: [], read: [], mesh: [], cut: [], wait: [] }, chk: { boxes: 0, bad: 0, occ: 0, badList: [], cover: 0, coverBad: 0 },
      reduced: 0, levels: [0, 0, 0, 0], flings: [], deadDrop: 0, partMB: [], noRoom: [], queueMaxMB: 0,
      // (duodécima prueba)
      visTry: 0, noTiles: 0, noBlock: 0, noFullVis: 0, notices: 0, late: 0, lateMax: 0, freeMin: { ...this.A.free }, skipQueued: 0, pcs: 0, pcsEmpty: 0, tilesBack: 0,
      // (decimotercera prueba) la CPU del hilo de JS en elegir, mandar y recibir (sin la preparación de los posts), los
      // lotes, los salteados, lo que se equivocan las horas calculadas y los borradores durante los lanzamientos
      js: { pick: 0, send: 0, recv: 0, rec: 0, prep: 0, trips: 0, boxes: 0 }, lots: { n: 0, boxes: [], draft: 0, full: 0, cutDead: 0, cutHold: 0, back: 0 },
      skip: { n: 0, back: 0, would: 0, gone: 0, list: [] }, eta: { enter: [], ready: [] }, fl: { ms: 0, t0: this.fling ? now() : null, pubs: 0 }, durs: [], holds: 0, horaPlans: 0,
      // (decimocuarta prueba) cada preparación, las que se volvieron a usar, las que salieron por el límite y los borradores
      // que demoró una preparación adelantada
      p14: { list: [], reused: 0, evicted: 0, late: 0, lateMax: 0 },
    };
    if (this.env.pool) for (const w of this.env.pool) { w.busyMs = 0; w.boxes = 0; w.workMs = 0; }
  }

  // ---------- qué se ve y a qué distancia está lo demás ----------
  sees(i, y, pad) {
    const [a, b] = this.env.span(i);
    return a < y + this.env.vh + pad && b > y - pad;
  }
  // cuánto falta deslizar para que se vea, en dp (0: se ve)
  gap(i, y) {
    const [a, b] = this.env.span(i);
    return a >= y + this.env.vh ? a - (y + this.env.vh) : b <= y ? y - b : 0;
  }
  // la distancia: lo que queda atrás, por 2, pero solo después de media pantalla seguida en la misma dirección
  dist(i) {
    const g = this.gap(i, this.y);
    if (!g || Math.abs(this.y - this.turn) < this.env.vh / 2) return g;
    const [a] = this.env.span(i);
    const below = a >= this.y + this.env.vh;
    return below === this.dir > 0 ? g : 2 * g;
  }
  refresh(y) {
    const { env } = this;
    if (y !== this.y) {
      const d = y > this.y ? 1 : -1;
      if (d !== this.dir) { this.dir = d; this.turn = this.y; }
      this.y = y;
    }
    let first = -1;
    let last = -1;
    let center = 0;
    const c = y + env.vh / 2;
    for (let i = 0; i < env.n; i++) {
      if (this.sees(i, y, 0)) { if (first < 0) first = i; last = i; }
      if (env.card(i)[0] <= c) center = i;
    }
    if (first < 0) { first = center; last = center; }
    this.want = { first, last, center };
  }
  // un aviso del scroll (del hilo de UI: cuando cambia qué se ve o cada 96 dp). Vale siempre el scroll de ahora, así que de
  // varios avisos juntos cuenta el último
  onScroll(t) {
    const late = now() - t;
    this.noteAdv(t);
    this.st.notices++;
    if (late > LATE) this.st.late++;
    if (late > this.st.lateMax) this.st.lateMax = Math.round(late);
    const y = this.env.scroll();
    if (y === this.y && this.seenY === y) return;
    this.seenY = y;
    const tt = now();
    if (this.env.hora) { this.moves.push({ t: tt, y }); while (this.moves.length > 2 && tt - this.moves[0].t > SPAN_V) this.moves.shift(); }
    this.refresh(y);
    for (let i = this.want.first; i <= this.want.last; i++) { const R = this.recs.get(i); if (R && !R.tl.seen) { R.tl.seen = tt; if (R.tl.eta && R.tl.eta.enter > R.tl.eta.t) this.st.eta.enter.push(tt - R.tl.eta.enter); } }
    this.closeSkips();
    this.trim();
    this.kick();
  }
  // un lanzamiento: el post donde va a frenar y con qué scroll (null al terminar)
  // curve (decimotercera prueba): { y0, dist, ms }, la curva entera (dp, con signo)
  setFling(target, y, curve) {
    const fl = this.st.fl;
    if (fl.t0 != null) { fl.ms += now() - fl.t0; fl.t0 = null; }
    this.fling = target == null ? null : { target: Math.max(0, Math.min(this.env.n - 1, target)), y: y == null ? null : y, curve: curve || null };
    if (this.fling) fl.t0 = now();
    // (al cortarlo con el dedo, la velocidad se mide de nuevo)
    this.moves = [];
    if (!this.fling) { this.refresh(this.env.scroll()); this.closeSkips(); }
    this.kick();
  }
  // el destino, si todavía no se ve (si ya se ve, no cambia nada)
  target() { return this.fling && this.gap(this.fling.target, this.y) > 0 ? this.fling.target : -1; }
  // ---------- (decimotercera prueba, armhora) el orden, por la hora de llegada ----------
  // cómo se mueve el scroll ahora: la curva del lanzamiento o la velocidad del dedo; null si está quieto o va despacio
  motion() {
    if (!this.env.hora) return null;
    const { fling } = this;
    if (fling) return fling.curve && fling.y != null && fling.curve.dist ? flingMotion({ ...fling.curve, stop: fling.y }, this.y) : null;
    const L = this.moves;
    if (L.length < 2) return null;
    const a = L[0];
    const b = L[L.length - 1];
    if (now() - b.t > STILL || b.t - a.t < 8) return null;
    const v = (b.y - a.y) / (b.t - a.t);
    return Math.abs(v) >= FAST ? dragMotion(v, this.y, Math.max(0, this.env.span(this.env.n - 1)[1] - this.env.vh)) : null;
  }
  // cuánto falta para que esté el borrador de un post (0: ya está): la mediana de los últimos 8, según sus cajas
  estDraft(i) {
    const R = this.recs.get(i);
    if (R && R.published) return 0;
    const L = this.durs;
    if (!L.length) return DUR0;
    const mid = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const boxes = R ? R.n : this.pre && this.pre.get(i) ? this.pre.get(i).G.sprites.length : 0;
    const ms = boxes ? mid(L.map((x) => x.ms / Math.max(1, x.boxes))) * boxes : mid(L.map((x) => x.ms));
    // (uno empezado: lo que le falta)
    return R && R.draft && R.draft.boxes.length ? Math.max(4, ms * (1 - R.draft.done / R.draft.boxes.length)) : ms;
  }
  estFull(i) {
    if (this.complete(this.recs.get(i))) return 0;
    const s = [...this.fulls].sort((a, b) => a - b);
    return s.length ? s[s.length >> 1] : FULL0;
  }
  // { list: como tasks(), skip: [{ i, ready }] }
  planHora(M) {
    const { env, y } = this;
    const { first, last } = this.want;
    const P = (i) => passOf(env.span(i), y, env.vh, M);
    const tg = this.fling && M.stop != null ? this.fling.target : -1;
    const list = [];
    const seen = new Set();
    const add = (type, i, vis, eta) => { const k = type + i; if (!seen.has(k)) { seen.add(k); list.push({ type, i, vis, rank: list.length, eta }); } };
    const c = [];
    const cand = (i) => { const p = P(i); if (p.out >= 0 && p.in !== Infinity) c.push({ i, in: p.in, out: p.out }); };
    const lo = Math.max(0, first - NEAR);
    const hi = Math.min(env.n - 1, last + NEAR);
    for (let i = lo; i <= hi; i++) cand(i);
    if (tg >= 0 && (tg < lo || tg > hi)) cand(tg);
    // 1. los borradores: los que se ven, primero el que se va a ver más tiempo; después, por hora de entrada
    c.sort((a, b) => ((a.in > 0) - (b.in > 0)) || (a.in > 0 ? a.in - b.in : (b.out === a.out ? a.i - b.i : b.out - a.out)));
    let t = 0;
    const skip = [];
    const put = (x) => { t += this.estDraft(x.i); add('D', x.i, x.in === 0, { enter: x.in, ready: t }); };
    const T = c.find((x) => x.i === tg) || null;
    let placed = !T;
    for (const x of c) {
      if (x === T) { if (!placed) { placed = true; put(T); } continue; }
      const e = this.estDraft(x.i);
      // (el del destino pasa adelante solo si, con este antes, llegaría tarde)
      if (e > 0 && !placed && t + e + this.estDraft(tg) > T.in) { placed = true; put(T); }
      if (e > 0 && t + e > x.out - LEFT) { skip.push({ i: x.i, ready: t + e }); continue; }
      put(x);
    }
    if (tg >= 0) {
      // 2 y 3. lo completo del destino y de los que se van a seguir viendo; 4. los borradores de sus vecinos
      const mid = M.stop + env.vh / 2;
      const cd = (i) => { const [a, b] = env.card(i); return a > mid ? a - mid : b < mid ? mid - b : 0; };
      const stay = [];
      const near = [];
      for (let i = Math.max(0, tg - NEAR); i <= Math.min(env.n - 1, tg + NEAR); i++) {
        if (i === tg) continue;
        if (this.sees(i, M.stop, 0)) stay.push(i); else near.push({ i, d: this.gap(i, M.stop) });
      }
      const vis = (i) => this.gap(i, y) === 0;
      add('F', tg, vis(tg));
      stay.sort((a, b) => cd(a) - cd(b));
      for (const i of stay) add('F', i, vis(i));
      near.sort((a, b) => a.d - b.d);
      for (const x of near.slice(0, 2)) add('D', x.i, vis(x.i));
    } else {
      // (un arrastre: no se sabe dónde frena; lo completo de lo que termina antes de que salga)
      for (const x of c) {
        if (!seen.has('D' + x.i)) continue;
        const e = this.estFull(x.i);
        if (t + e > x.out) continue;
        t += e;
        add('F', x.i, x.in === 0);
      }
    }
    return { list, skip };
  }
  // la lista de ahora, con sus pausas y sus salteados
  plan() {
    const M = this.motion();
    if (!M) { this.pause(null, null); return this.tasks0(); }
    const { list, skip } = this.planHora(M);
    const t = now();
    this.st.horaPlans++;
    const D = new Set();
    const F = new Set();
    for (const x of list) (x.type === 'D' ? D : F).add(x.i);
    for (const x of skip) {
      if (this.skips.has(x.i) || (D.has(x.i))) continue;
      this.skips.set(x.i, { ready: t + x.ready });
      this.st.skip.n++;
      if (this.st.skip.list.length < 100) this.st.skip.list.push({ i: x.i, ready: Math.round(x.ready), y: Math.round(this.y) });
    }
    for (const i of [...this.skips.keys()]) if (D.has(i)) { this.skips.delete(i); this.st.skip.back++; }
    this.pause(D, F);
    return list;
  }
  // En pausa, lo empezado que no está en la lista (con lo que subió: no se suelta). Sin listas, nada queda en pausa
  pause(D, F) {
    for (const R of this.recs.values()) {
      if (R.full) this.hold(R.full, !!F && !F.has(R.i) && R.full.done < R.full.boxes.length);
      if (R.draft) this.hold(R.draft, !!D && !R.published && !D.has(R.i));
    }
  }
  hold(p, on) {
    if (!!p.held === on) return;
    p.held = on;
    if (on) this.st.holds++;
    if (this.F.partHold) this.F.partHold(p.id, on);
  }
  // los salteados que ya salieron de la pantalla: ¿habrían llegado? (y, si el scroll frenó, los que se ven vuelven a la lista)
  closeSkips() {
    if (!this.skips.size) return;
    const M = this.motion();
    const t = now();
    for (const [i, x] of [...this.skips]) {
      const [a, b] = this.env.span(i);
      const past = (M ? M.dir : this.dir) > 0 ? b <= this.y : a >= this.y + this.env.vh;
      if (!past) { if (!M) { this.skips.delete(i); this.st.skip.back++; } continue; }
      this.skips.delete(i);
      this.st.skip.gone++;
      if (x.ready <= t - LEFT) this.st.skip.would++;
    }
  }
  // Lo que hay que tener armado, en orden: [{ type: 'D' | 'F', i, vis }]
  tasks() { const M = this.motion(); return M ? this.planHora(M).list : this.tasks0(); }
  tasks0() {
    const { first, last } = this.want;
    const { n, vh } = this.env;
    const out = [];
    const seen = new Set();
    const add = (type, i, vis) => { const k = type + i; if (!seen.has(k)) { seen.add(k); out.push({ type, i, vis, rank: out.length }); } };
    const vis = [];
    const near = [];
    for (let i = Math.max(0, first - NEAR); i <= Math.min(n - 1, last + NEAR); i++) {
      const g = this.gap(i, this.y);
      if (g === 0 || (i >= first && i <= last)) vis.push(i);
      else near.push({ i, d: this.dist(i) });
    }
    const c = this.y + vh / 2;
    const cd = (i) => { const [a, b] = this.env.card(i); return a > c ? a - c : b < c ? c - b : 0; };
    vis.sort((a, b) => cd(a) - cd(b));
    near.sort((a, b) => a.d - b.d);
    const tg = this.target();
    for (const i of vis) add('D', i, true);
    if (tg >= 0) add('D', tg, false);
    for (const x of near.slice(0, 2)) add('D', x.i, false);
    for (const i of vis) add('F', i, true);
    if (tg >= 0) add('F', tg, false);
    else for (const x of near.slice(0, 2)) add('F', x.i, false);
    for (const x of near.slice(0, NEAR)) add('D', x.i, false);
    return out;
  }
  // lo que queda a más de 6 posts de los que se ven se suelta entero, también lo preparado
  trim() {
    const { first, last } = this.want;
    // (vplaca: tampoco el post del último Fondo dibujado, que se sigue viendo mientras el siguiente no esté)
    const fp = this.env.fondo ? this.env.fondo() : -1;
    for (const [i, R] of [...this.recs]) if (i !== fp && (i < first - KEEP || i > last + KEEP) && !(this.fling && Math.abs(this.fling.target - i) <= (this.env.hora ? 2 : 0))) this.dropPost(R);
    this.evict();
  }

  // ---------- un post ----------
  rec(i) {
    let R = this.recs.get(i);
    if (R) return R;
    const t0 = now();
    const c0 = this.cpu();
    const X = (this.pre && this.pre.get(i)) || this.getPrep(i, false);
    const cp = this.cpu() - c0;
    this.prepCpu += cp;
    this.st.js.prep += cp;
    const { P, G, fondo, n, hasDraft, hasFull, tplD, tplF, level, prepMs, key } = X;
    this.st.prep.push(this.pre ? 0 : prepMs);
    this.st.tpl.push(this.pre ? 0 : X.tplMs);
    if (level) this.st.reduced++;
    this.st.levels[level]++;
    R = {
      i, key, gen: ++this.gen, P, G, fondo, n, hasDraft, hasFull, tplD, tplF, level, published: false,
      dv: new Array(n).fill(null), // lo del borrador de cada caja: { vals, q, part }
      cur: new Array(n).fill(null), // lo que se ve de cada caja
      draft: null, full: null, relN: { draft: 0, full: 0 }, noFit: { draft: false, full: false },
      tl: { win: X.req || t0, prepMs: this.pre ? 0 : prepMs, draft: null, draft0: null, fullStart: null, fullDone: null, fullLevelDone: null, fullWork: 0, block: null, seen: null, center: null, eta: null, ready: X.at, adv: !!X.adv },
    };
    X.req = null;
    this.recs.set(i, R);
    return R;
  }
  cpu() { return this.F.cpuNow ? this.F.cpuNow() : 0; }
  // ---------- (decimocuarta prueba) preparar antes, y una sola vez ----------
  // lo preparado de un post: lo guardado, si está, o se prepara ahora. adv: adelantado, en un rato libre
  getPrep(i, adv) {
    const K = this.kept;
    if (K && K.has(i)) {
      const X = K.get(i);
      K.delete(i);
      K.set(i, X); // (el más usado, al final)
      // (la primera vez que se usa una que se pidió para esto no es volver a usarla)
      if (!this.env.cpp || X.adv || X.used) this.st.p14.reused++;
      X.used = true;
      return X;
    }
    const core0 = this.F.coreNow ? this.F.coreNow() : -1;
    const w0 = now();
    const c0 = this.cpu();
    const X = this.prep(i);
    X.at = now();
    X.adv = adv;
    if (this.st.p14.list.length < 400) this.st.p14.list.push({ i, adv, t: X.at, w: X.at - w0, c: this.cpu() - c0, th: 'js', k: [core0, this.F.coreNow ? this.F.coreNow() : -1], ...(X.cost || null) });
    if (K) { K.set(i, X); this.evict(i); }
    return X;
  }
  // al pasarse del límite sale el usado hace más tiempo, nunca uno que se ve ni uno armado o armándose
  // (keep: el que se acaba de preparar, que todavía no figura entre los armados)
  evict(keep = -1) {
    const K = this.kept;
    if (!K || K.size <= this.keptMax) return;
    const y = this.env.scroll();
    for (const [i, X] of [...K]) {
      if (K.size <= this.keptMax) break;
      if (i === keep || this.recs.has(i) || this.sees(i, y, 0)) continue;
      K.delete(i);
      this.st.p14.evicted++;
      this.dropPrep(X.key);
    }
  }
  dropPrep(key) { if (this.env.cpp) this.env.cpp.drop(key); else if (this.env.lote) dropRec(this.env.pool, key); }
  // (prepcpp) preparar un post en un hilo de armado (el que tiene menos por hacer). adv: adelantado
  runPrep(i, adv) {
    const c0 = this.cpu();
    const key = this.id * 100000 + ++this.nPrep;
    const t = now();
    const m0 = this.F.now();
    this.pend.set(i, { key, adv, t });
    this.inflight++;
    if (adv) this.nAdv++;
    let k = 0;
    for (let j = 1; j < this.lots.length; j++) if (this.lots[j] < this.lots[k]) k = j;
    this.lots[k]++;
    const js = { ms: 0 };
    this.env.cpp.run(this.env.pool[k], i, key, this.A.total).then((r) => r, (e) => ({ error: String((e && e.message) || e) })).then((r) => this.donePrep(i, key, adv, k, r, t, m0, js));
    js.ms = this.cpu() - c0;
    this.st.js.prep += js.ms;
  }
  donePrep(i, key, adv, k, r, t, m0, js) {
    this.lots[k]--;
    this.inflight--;
    if (adv) this.nAdv--;
    this.pend.delete(i);
    if (this.dead) { this.env.cpp.drop(key); return; }
    const c0 = this.cpu();
    const X = r && !r.error ? this.env.cpp.read(key) : null;
    if (!X) {
      this.bad.add(i);
      if (this.env.log) this.env.log({ ev: 'error', where: 'prepcpp', i, msg: r ? r.error || 'sin resultado' : 'sin resultado' });
    } else {
      X.at = now();
      X.adv = adv;
      X.req = adv ? null : t;
      X.prepMs = r[8];
      if (adv) this.advRun[k] = { t0: r[11], t1: r[12] };
      this.kept.set(i, X);
      this.evict(i);
      js.ms += this.cpu() - c0;
      if (this.st.p14.list.length < 400) this.st.p14.list.push({ i, adv, t: X.at, w: r[8], c: r[7], th: 'cpp', hilo: k, k: [r[9], r[10]], json: r[1], txt: r[2], el: r[3], prog: r[4], fondo: r[5], tpl: r[6], send: 0, js: js.ms, wait: r[11] - m0, back: X.at - t });
    }
    this.st.js.prep += this.cpu() - c0;
    this.kick();
  }
  // ¿queda por mandar algo del borrador de un post que se ve o de los dos siguientes (y del destino de un lanzamiento)?
  draftsLeft() {
    const { first, last } = this.want;
    const L = [];
    for (let i = first; i <= last; i++) L.push(i);
    for (let k = 1; k <= 2; k++) L.push(this.dir > 0 ? last + k : first - k);
    for (const i of L) {
      if (i < 0 || i >= this.env.n || this.bad.has(i)) continue;
      const R = this.recs.get(i);
      if (R && R.published) continue;
      if (!R) return true;
      // (sin lugar: no se puede mandar, y no tiene sentido esperarlo)
      if (!R.draft) { if (R.noFit.draft) continue; return true; }
      if (this.todo(R.draft)) return true;
    }
    return false;
  }
  // el próximo para preparar antes (-1: ninguno)
  nextAhead() {
    const { first, last } = this.want;
    const { n } = this.env;
    const K = this.kept;
    const ok = (i) => i >= 0 && i < n && !K.has(i) && !this.recs.has(i) && !this.pend.has(i) && !this.bad.has(i);
    const d = this.dir > 0 ? 1 : -1;
    const from = d > 0 ? last : first;
    const back = d > 0 ? first : last;
    // en un lanzamiento, primero los que faltan hasta donde va a frenar
    const tg = this.fling ? this.fling.target : -1;
    if (tg >= 0) { const s = tg >= from ? 1 : -1; for (let i = from; i !== tg + s; i += s) if (ok(i)) return i; }
    for (let k = 1; k <= AHEAD; k++) {
      if (ok(from + d * k)) return from + d * k;
      if (k <= BACK && ok(back - d * k)) return back - d * k;
    }
    return -1;
  }
  // en un rato libre, un post; después, el hilo atiende lo que haya llegado antes de seguir con otro
  idle() {
    if (!this.env.antes || this.dead || this.idleT || this.waiting) return;
    if (this.env.cpp) {
      // (prepcpp) en los hilos de armado, detrás de los borradores ya mandados: una por vez mientras dibujan, una por hilo
      // si no hay nada más
      while (this.nAdv < (this.inflight > this.nAdv ? 1 : this.env.pool.length)) {
        if (this.draftsLeft()) return;
        const i = this.nextAhead();
        if (i < 0) return;
        this.runPrep(i, true);
      }
      return;
    }
    this.idleT = setTimeout(() => {
      this.idleT = null;
      if (this.dead) return;
      this.refresh(this.env.scroll());
      if (this.draftsLeft()) return; // (al mandarlos o al recibirlos se vuelve a mirar: kick)
      const i = this.nextAhead();
      if (i < 0) return;
      const t0 = now();
      this.getPrep(i, true);
      this.adv = { t0, t1: now() };
      this.idle();
    }, 0);
  }
  // un aviso (del scroll o de un lote terminado) que llegó en t y tuvo que esperar a una preparación adelantada
  noteAdv(t) {
    const A = this.adv;
    if (!A || t < A.t0 || t > A.t1) return;
    this.advLate = Math.max(this.advLate, now() - t);
  }
  // (prepcpp) cuánto esperó un lote de un borrador a una preparación adelantada en su hilo, desde que se mandó
  waitAdv(k, m0, begin) {
    const A = this.advRun[k];
    if (!A) return;
    const ms = Math.min(begin, A.t1) - Math.max(m0, A.t0);
    if (ms > ADV_LATE) { this.st.p14.late++; if (ms > this.st.p14.lateMax) this.st.p14.lateMax = Math.round(ms); }
  }
  // un borrador que se manda o se publica después de esa espera
  countAdv() {
    if (this.advLate > ADV_LATE) { this.st.p14.late++; if (this.advLate > this.st.p14.lateMax) this.st.p14.lateMax = Math.round(this.advLate); }
    this.advLate = 0;
  }
  // (prepya, solo para medir) todos los posts preparados antes de empezar, y con sus descriptores en los hilos de armado
  async prepAll() {
    const pre = new Map();
    this.waiting = true;
    for (let i = 0; i < this.env.n && !this.dead; i++) { pre.set(i, this.prep(i)); await new Promise((r) => setTimeout(r, 0)); } // eslint-disable-line no-await-in-loop
    if (!this.dead) this.pre = pre;
    this.waiting = false;
  }
  // Preparar un post: su programa y las plantillas de sus partes
  prep(i) {
    const t0 = now();
    const { P, G, fondo, cost } = this.env.prepare(i);
    const t1 = now();
    const c1 = this.cpu();
    const sps = G.sprites;
    const n = sps.length;
    // (lo nítido de más de 64 px tiene borrador; lo desenfocado y lo chico va una sola vez, con el borrador)
    const hasDraft = sps.map((sp) => { const s = pxSize(sp, 1); return !sp.blur && s.w * s.h > 64; });
    const dl = [];
    for (let k = 0; k < n; k++) dl.push({ k, size: pxSize(sps[k], hasDraft[k] ? DRAFT : 1), q: hasDraft[k] ? 1 : 0, mask: isMask(sps[k]) });
    const tplD = template(dl);
    // la escala fija de lo completo: 1, salvo que ocupe más de un tercio del tope de alguna clase
    let tplF = null;
    let level = 0;
    for (; level < SCALES.length; level++) {
      const fl = [];
      for (let k = 0; k < n; k++) if (hasDraft[k]) fl.push({ k, size: pxSize(sps[k], SCALES[level]), q: level ? 2 + level : 0, mask: isMask(sps[k]) });
      tplF = template(fl);
      if (KINDS.every((q) => tplF.tiles[q] <= this.A.total[q] / 3)) break;
    }
    level = Math.min(level, SCALES.length - 1);
    const tplMs = now() - t1;
    const hasFull = hasDraft.some(Boolean);
    // (armlote) los descriptores viajan una sola vez; los lotes llevan solo los números de las cajas
    const c2 = this.cpu();
    const key = `${this.id}-${++this.nPrep}`;
    if (this.env.lote) sendRec(this.env.pool, key, sps.map((sp) => ({ d: sp.d, lx: sp.lx, ly: sp.ly, lw: sp.lw, lh: sp.lh, occ: this.env.occ && sp.occ ? sp.occ : null })));
    return { P, G, fondo, n, hasDraft, hasFull, tplD, tplF, level, prepMs: t1 - t0, tplMs, key, at: 0, adv: false, cost: cost ? { ...cost, tpl: c2 - c1, send: this.cpu() - c2 } : null };
  }
  complete(R) { return !!(R && R.published && (R.hasFull ? R.full && R.full.done === R.full.boxes.length : true)); }

  // Los mosaicos de una parte. Si no alcanzan, se suelta lo de menos prioridad (del final de la lista hacia arriba), y solo
  // si con eso alcanza. Nada de un post que se ve.
  alloc(R, type, t) {
    const t0 = now();
    const tpl = type === 'draft' ? R.tplD : R.tplF;
    let res = this.A.plan(tpl, null, true);
    if (res.fail) {
      const rm = new Map();
      for (const x of this.tasks()) rm.set((x.type === 'D' ? 'draft' : 'full') + x.i, x.rank);
      // (la distancia del destino de un lanzamiento se cuenta desde donde va a frenar)
      const tg = !t.vis && this.fling && t.i === this.fling.target && this.fling.y != null;
      const D = (i) => (tg ? this.gap(i, this.fling.y) : this.dist(i));
      let mine = tg ? 0 : this.dist(R.i);
      let gapMin = HYST;
      let DD = D;
      // (armhora) mientras se mueve rápido, la distancia es la hora de entrada: lo que ya pasó, lo más lejos
      const M = this.motion();
      if (M) {
        DD = (i) => { const p = passOf(this.env.span(i), this.y, this.env.vh, M); return p.out < 0 ? 1e9 + this.gap(i, this.y) : p.in === Infinity ? 1e8 + this.gap(i, this.y) : p.in; };
        mine = DD(R.i);
        gapMin = 0;
      }
      const cands = [];
      const fp = this.env.fondo ? this.env.fondo() : -1;
      for (const Q of this.recs.values()) {
        if (Q === R || this.sees(Q.i, this.y, VIS_PAD)) continue;
        const d = DD(Q.i);
        if (!t.vis && d < mine + gapMin) continue;
        const rf = rm.has('full' + Q.i) ? rm.get('full' + Q.i) : Infinity;
        const rd = rm.has('draft' + Q.i) ? rm.get('draft' + Q.i) : Infinity;
        // (vplaca: del post del último Fondo dibujado se puede soltar lo completo si queda el borrador, nunca todo)
        if (Q.full && rf > t.rank && (Q.i !== fp || Q.draft)) cands.push({ p: Q.full, r: rf, d, o: 0 });
        if (Q.draft && rd > t.rank && (!Q.full || rf > t.rank) && Q.i !== fp) cands.push({ p: Q.draft, r: rd, d, o: 1 });
      }
      cands.sort((a, b) => (b.r !== a.r ? (b.r > a.r ? 1 : -1) : b.d - a.d || a.o - b.o));
      const freed = [];
      const drop = [];
      for (const x of cands) {
        for (const tl of x.p.tiles) if (tl.alive) freed.push(tl);
        drop.push(x.p);
        res = this.A.plan(tpl, freed, false);
        if (!res.fail) break;
      }
      if (!res.fail) {
        let ok = true;
        for (const p of drop) if (!this.releasePart(p, true)) ok = false;
        res = ok ? this.A.plan(tpl, null, true) : { fail: 'lugar', kind: 'a8' };
      }
    }
    this.st.pack.push(now() - t0);
    if (res.fail) {
      // (se cuenta una vez por espera, no en cada intento)
      if (!R.noFit[type]) {
        R.noFit[type] = true;
        this.st.parts[type].noFit++;
        if (res.fail === 'bloque') this.st.noBlock++; else this.st.noTiles++;
        if (type === 'full' && t.vis) this.st.noFullVis++;
        if (this.st.noRoom.length < 80) this.st.noRoom.push({ type, i: R.i, vis: t.vis, rank: t.rank, fail: res.fail, kind: res.kind, need: { ...tpl.tiles }, free: { ...this.A.free }, y: Math.round(this.y) });
      }
      R.tl.block = { t: now(), why: 'lugar', what: type };
      if (type === 'full' && R.tl.fullBlocked == null) R.tl.fullBlocked = now();
      return null;
    }
    R.noFit[type] = false;
    const { got } = res;
    const tiles = [];
    const mk = (x) => { const o = { kind: x.kind, p: x.p, c: x.c, alive: true }; tiles.push(o); return o; };
    const T = { a8: got.t.a8.map(mk), rgba: got.t.rgba.map(mk) };
    for (const b of got.b) for (let y = 0; y < b.th; y++) for (let x = 0; x < b.tw; x++) mk({ kind: b.kind, p: b.p, c: (b.y + y) * N + b.x + x });
    const part = { id: PART++, type, R, level: type === 'full' ? R.level : 0, tiles, boxes: [], done: 0, cancelled: false, start: null };
    part.boxes = tpl.boxes.map((b) => {
      const ids = this.A.pages[b.size.kind];
      const flat = [];
      const own = [];
      for (const p of b.pcs) {
        if (p.b != null) { const g = got.b[p.b]; flat.push(ids[g.p], g.x * TILE + p.ox, g.y * TILE + p.oy, p.sx, p.sy, p.sw, p.sh); own.push(null); continue; }
        const g = T[b.size.kind][p.t];
        flat.push(ids[g.p], (g.c & 7) * TILE + p.ox, (g.c >> 3) * TILE + p.oy, p.sx, p.sy, p.sw, p.sh);
        own.push(p.own ? g : null);
      }
      return { k: b.k, size: b.size, q: b.q, flat, own, part, state: 'todo', tries: 0 };
    });
    if (type === 'full') part.boxes.sort((a, b) => b.size.w * b.size.h - a.size.w * a.size.h);
    this.st.parts[type].parts++;
    if (this.st.partMB.length < 200) this.st.partMB.push({ type, i: R.i, level: part.level, a8: +(tpl.tiles.a8 / 16).toFixed(1), rgba: +(tpl.tiles.rgba / 4).toFixed(1), px: { a8: +(tpl.px.a8 / 1048576).toFixed(1), rgba: +(tpl.px.rgba / 262144).toFixed(1) }, n: part.boxes.length });
    for (const k of KINDS) {
      if (this.A.free[k] < this.st.freeMin[k]) this.st.freeMin[k] = this.A.free[k];
      let u = 0;
      for (const r of this.A.rows[k]) if (r.some((x) => x)) u++;
      if (u > this.st.pagesMax[k]) this.st.pagesMax[k] = u;
    }
    if (R.relN[type]) this.st.parts[type].rebuilt++;
    return part;
  }
  freeTiles(p) {
    for (const t of p.tiles) if (t.alive) { t.alive = false; this.A.give(t); }
    // (lo que esté en la cola o dibujándose de esta parte ya no se sube, y sus pedazos se olvidan)
    this.F.slotDead(p.id);
    if (p.held) this.hold(p, false);
  }
  // Soltar una parte. Nunca la de un post que se ve (con el scroll de este momento): si pasa, se cuenta y no se suelta.
  releasePart(p) {
    if (!p || p.cancelled) return true;
    const R = p.R;
    if (this.sees(R.i, this.env.scroll(), 0)) { this.st.visTry++; return false; }
    if (p.type === 'draft' && R.full && !this.releasePart(R.full)) return false;
    p.cancelled = true;
    this.st.parts[p.type].released++;
    R.relN[p.type]++;
    if (p.type === 'full') {
      const items = [];
      for (const b of p.boxes) {
        const c = R.cur[b.k];
        if (b.state !== 'done' || !R.published || !c || c.part !== p.id) continue;
        R.cur[b.k] = R.dv[b.k];
        items.push(this.sprItem(R, b.k, R.dv[b.k]));
      }
      if (items.length) this.env.push(items);
      R.full = null;
      Object.assign(R.tl, { fullDone: null, fullStart: null, fullWork: 0 });
    } else {
      if (R.published) { this.env.push([{ t: 'unprog', i: R.i, gen: R.gen }]); R.published = false; }
      R.draft = null;
      R.dv.fill(null);
      R.cur.fill(null);
    }
    this.freeTiles(p);
    return true;
  }
  dropPost(R, force) {
    if (!force && this.sees(R.i, this.env.scroll(), 0)) { this.st.visTry++; return; }
    this.recs.delete(R.i);
    if (R.published) this.env.push([{ t: 'unprog', i: R.i, gen: R.gen }]);
    for (const p of [R.full, R.draft]) if (p) { p.cancelled = true; this.freeTiles(p); }
    R.tl.out = now();
    this.hist.push({ i: R.i, gen: R.gen, ...R.tl, level: R.full ? R.full.level : null });
    if (this.env.lote && !this.pre && !this.kept) dropRec(this.env.pool, R.key);
  }

  // ---------- qué hacer ahora ----------
  next() {
    this.refresh(this.env.scroll());
    for (const t of this.plan()) {
      if (t.type === 'D') {
        // (prepcpp) sin preparar: primero va eso, a un hilo de armado; si ya está en camino, se sigue con lo demás
        if (this.env.cpp && !this.recs.has(t.i) && !this.kept.has(t.i)) {
          if (this.pend.has(t.i) || this.bad.has(t.i)) continue;
          return { prep: t.i };
        }
        const R = this.rec(t.i);
        if (t.eta && !R.published && !R.tl.eta) R.tl.eta = { t: now(), enter: now() + t.eta.enter, ready: now() + t.eta.ready };
        if (!R.draft) {
          R.draft = this.alloc(R, 'draft', t);
          if (!R.draft) continue;
          if (!R.draft.boxes.length) this.publish(R);
        }
        const b = this.todo(R.draft);
        if (b) return b;
        continue;
      }
      const R = this.recs.get(t.i);
      if (!R || !R.hasFull || !R.published) continue;
      if (!R.full) {
        R.full = this.alloc(R, 'full', t);
        if (!R.full) continue;
      }
      const b = this.todo(R.full);
      if (b) return b;
    }
    return null;
  }
  todo(part) {
    if (!part || part.cancelled || part.held) return null;
    for (const b of part.boxes) if (b.state === 'todo') return b;
    return null;
  }
  kick() {
    if (this.dead || this.kicking || this.waiting) return;
    this.kicking = true;
    try {
      const J = this.st.js;
      const max = QUEUE * this.env.pool.length;
      while (this.inflight < max && !this.dead) {
        // (la CPU de este hilo en elegir, sin preparar, y en mandar)
        const c0 = this.cpu();
        this.prepCpu = 0;
        const b = this.next();
        const c1 = this.cpu();
        J.pick += c1 - c0 - this.prepCpu;
        if (!b) break;
        J.trips++;
        if (b.prep != null) { this.runPrep(b.prep, false); continue; }
        if (b.part.type === 'draft') this.countAdv();
        if (this.lots) this.runLot(this.lotOf(b)); else { this.run(b); J.boxes++; }
        J.send += this.cpu() - c1;
      }
    } finally {
      this.kicking = false;
    }
    // (sin ningún borrador que mandar, lo que esperó no demoró nada)
    this.advLate = 0;
    if (this.F.building) this.F.building(1, this.inflight > 0 ? 1 : 0);
    this.idle();
    // (armhora) si el dedo se queda quieto no llegan más avisos: volver a mirar, para seguir con lo pausado
    if (this.env.hora && !this.fling && this.moves.length && !this.dead && now() - this.moves[this.moves.length - 1].t <= STILL) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => { this.timer = null; this.closeSkips(); this.kick(); }, STILL + 20);
    }
  }

  // ---------- (decimotercera prueba, armlote) los lotes ----------
  // El lote que empieza en una caja: el borrador, repartido parejo entre los hilos según lo que se estima que cuesta cada
  // caja; lo completo, de a pocas (una más grande que el tope va sola)
  lotOf(b) {
    const { part } = b;
    if (part.type === 'draft') {
      if (!part.lots || !part.lots.length) {
        const lots = this.env.pool.map(() => ({ part, boxes: [], cost: 0 }));
        const L = part.boxes.filter((x) => x.state === 'todo').map((x) => ({ x, c: BOX_COST + x.size.w * x.size.h })).sort((p, q) => q.c - p.c);
        for (const { x, c } of L) { let m = lots[0]; for (const l of lots) if (l.cost < m.cost) m = l; m.boxes.push(x); m.cost += c; }
        part.lots = lots.filter((l) => l.boxes.length);
      }
      return part.lots.shift();
    }
    const boxes = [];
    let px = 0;
    for (const x of part.boxes) {
      if (x.state !== 'todo') continue;
      const a = x.size.w * x.size.h;
      if (boxes.length && (boxes.length >= LOT_N || px + a > LOT_PX)) break;
      boxes.push(x);
      px += a;
    }
    return { part, boxes };
  }
  start(part) {
    if (part.start == null) part.start = now();
    if (part.type === 'full' && part.R.tl.fullStart == null) part.R.tl.fullStart = now();
  }
  runLot(lot) {
    const { part, boxes } = lot;
    const { env, st } = this;
    this.inflight++;
    this.start(part);
    for (const b of boxes) b.state = 'run';
    st.parts[part.type].boxes += boxes.length;
    st.lots.n++;
    st.lots[part.type]++;
    st.lots.boxes.push(boxes.length);
    st.js.boxes += boxes.length;
    // el hilo con menos lotes
    let k = 0;
    for (let j = 1; j < this.lots.length; j++) if (this.lots[j] < this.lots[k]) k = j;
    this.lots[k]++;
    const t0 = now();
    const m0 = this.F.now();
    const end = (r) => { this.lots[k]--; if (env.cpp && r && part.type === 'draft') this.waitAdv(k, m0, r.begin); this.doneLot(lot, r, t0); };
    this.send(env.pool[k], lot).then(end, (e) => { if (env.log) env.log({ ev: 'error', where: 'lote', msg: String((e && e.message) || e) }); end(null); });
  }
  send(w, { part, boxes }) {
    const { env } = this;
    if (env.cpp) return env.cpp.batch(w, part.R.key, part.id, boxes, STRIP, !!env.mesh, !!env.chk, part.type === 'draft');
    return batchOn(w, part.R.key, part.id, boxes.map((b) => ({ k: b.k, w: b.size.w, h: b.size.h, a8: b.size.kind === 'a8', pcs: b.flat })), STRIP, !!env.mesh, !!env.chk);
  }
  // un solo aviso por lote, con el resultado de todas sus cajas
  doneLot({ part, boxes }, r, t0) {
    this.inflight--;
    const S = this.st;
    const c0 = this.cpu();
    const wall = now() - t0;
    const rs = r ? r.rs : [];
    if (r) {
      const w = this.F.now() - r.end;
      S.box.wait.push(w);
      if (part.type === 'draft') this.noteAdv(now() - w);
      if (r.cut === 'dead') S.lots.cutDead++;
      if (r.cut === 'hold') S.lots.cutHold++;
    }
    const items = [];
    boxes.forEach((b, j) => {
      // (las que no se dibujaron vuelven a la lista; si el lote entero falló, cuenta como un intento)
      if (r && j >= rs.length) { if (this.alive(part)) { b.state = 'todo'; S.lots.back++; S.parts[part.type].boxes--; } else S.deadDrop++; return; }
      this.take(b, r ? rs[j] : null, wall / boxes.length, items);
    });
    if (items.length) this.env.push(items);
    S.js.recv += this.cpu() - c0;
    this.kick();
  }
  run(b) {
    const { part } = b;
    const { R } = part;
    const { env } = this;
    b.state = 'run';
    this.inflight++;
    this.start(part);
    this.st.parts[part.type].boxes++;
    const sp = R.G.sprites[b.k];
    const nat = { native: true, part: part.id, k: b.k, pcs: b.flat, whole: isMask(sp), chk: !!env.chk };
    const args = [sp.d, sp.lx, sp.ly, sp.lw, sp.lh, b.size.w, b.size.h, false, b.size.kind === 'a8', STRIP, !!env.mesh, env.occ && sp.occ ? sp.occ : null, false, nat];
    const t0 = now();
    rasterOn(env.pool, ...args).then((r) => this.done(b, r, t0), (e) => { if (env.log) env.log({ ev: 'error', where: 'caja3', msg: String((e && e.message) || e) }); this.done(b, null, t0); });
  }
  done(b, r, t0) {
    this.inflight--;
    const c0 = this.cpu();
    if (r && r.tm) this.st.box.wait.push(this.F.now() - r.tm.end);
    const items = [];
    this.take(b, r, now() - t0, items);
    if (items.length) this.env.push(items);
    this.st.js.recv += this.cpu() - c0;
    this.kick();
  }
  alive(part) { return !part.cancelled && !this.dead && this.recs.get(part.R.i) === part.R; }
  // el resultado de una caja; en items queda lo que hay que mandar al motor (el que llama lo manda todo junto)
  take(b, r, wall, items) {
    const { part } = b;
    const { R } = part;
    const S = this.st;
    const pk = part.type;
    S.parts[pk].wallMs += wall;
    if (r && r.tm) {
      const { tm } = r;
      const B = S.box;
      B.draw.push(tm.draw); B.drawW.push(tm.drawW); B.read.push(tm.read); B.mesh.push(tm.mesh); B.cut.push(tm.cut);
      S.parts[pk].cpuMs += tm.draw + tm.read + tm.mesh + tm.cut;
    }
    if (r && r.chk) {
      S.chk.boxes++;
      if (r.chk.cover != null) { S.chk.cover++; if (r.chk.cover > 1e-4 || r.chk.overlap > 1e-4) { S.chk.coverBad++; if (S.chk.badList.length < 20) S.chk.badList.push({ i: R.i, k: b.k, cover: r.chk.cover, overlap: r.chk.overlap }); } }
      if (!r.chk.same) { S.chk.bad++; if (S.chk.badList.length < 20) S.chk.badList.push({ i: R.i, k: b.k, n: r.chk.n, diff: r.chk.diff }); }
    }
    const alive = this.alive(part);
    if (!alive || !r || r.dead) {
      if (r && r.skipped) S.skipQueued++;
      if (alive && !(r && r.dead) && ++b.tries < 3) b.state = 'todo';
      else if (alive) { b.state = 'fail'; part.done++; if (this.env.log) this.env.log({ ev: 'error', where: 'caja3', msg: 'no se pudo dibujar', i: R.i, k: b.k }); } else S.deadDrop++;
      return;
    }
    S.parts[pk].bytes += r.bytes;
    S.pcs += b.own.length;
    // los pedazos transparentes: su mosaico vuelve a la lista (los de los restos, no)
    const gone = new Set(r.empty || []);
    S.pcsEmpty += gone.size;
    for (const j of gone) { const t = b.own[j]; if (t && t.alive) { t.alive = false; this.A.give(t); S.tilesBack++; } }
    // una caja en un solo pedazo va como siempre, con su lugar en la página; una partida, con sus esquinas en px de la caja
    // (cada pedazo suma su corrimiento en el shader de vértices) y la página de un pedazo que se subió
    const sp = R.G.sprites[b.k];
    let vals;
    if (b.own.length === 1) vals = sprVals(sp, { page: { id: b.flat[0] }, x: b.flat[1], y: b.flat[2], rot: false }, b.size.w, b.size.h, b.size.kind);
    else {
      let j = 0;
      while (j < b.own.length - 1 && gone.has(j)) j++;
      vals = sprVals(sp, { page: { id: b.flat[7 * j] }, x: 0, y: 0, rot: false }, b.size.w, b.size.h, b.size.kind);
    }
    const v = { vals, q: b.q, part: part.id };
    b.state = 'done';
    b.v = v;
    part.done++;
    if (pk === 'draft') {
      R.dv[b.k] = v;
      if (part.done === part.boxes.length) this.publish(R);
    } else {
      R.cur[b.k] = v;
      if (R.published) items.push(this.sprItem(R, b.k, v));
      R.tl.fullWork += wall;
      if (part.done === part.boxes.length) { R.tl.fullLevelDone = now(); R.tl.fullDone = now(); this.fulls.push(now() - part.start); if (this.fulls.length > DURN) this.fulls.shift(); }
    }
    if ((S.parts[pk].boxes & 15) === 0 && this.F.pending) { const q = this.F.pending(); const mb = (q && q.bytes ? q.bytes : 0) / 1048576; if (mb > S.queueMaxMB) S.queueMaxMB = +mb.toFixed(1); }
  }
  sprItem(R, k, v) {
    const o = new Float32Array(SS + 2);
    o.set(v.vals);
    o[SS] = v.q;
    o[SS + 1] = v.part;
    return { t: 'spr', i: R.i, gen: R.gen, k, vals: o, mesh: null };
  }
  publish(R) {
    const SPR = new Float32Array(R.n * SS);
    const Q = new Array(R.n).fill(0);
    const B = new Array(R.n).fill(0);
    for (let k = 0; k < R.n; k++) { const v = R.dv[k]; R.cur[k] = v; if (v) { SPR.set(v.vals, k * SS); Q[k] = v.q; B[k] = v.part; } }
    R.published = true;
    const t = now();
    // (la hora del primer borrador no se pisa si se suelta y se vuelve a armar)
    R.tl.draft = t;
    if (R.tl.draft0 == null) R.tl.draft0 = t;
    // (cuánto tardó: desde que se empezó, o desde que terminó el anterior si estaba esperando detrás)
    const from = Math.max(R.relN.draft && R.draft && R.draft.start ? R.draft.start : R.tl.win, this.lastPub);
    this.lastPub = t;
    this.durs.push({ ms: t - from, boxes: R.n });
    if (this.durs.length > DURN) this.durs.shift();
    if (this.st.durs.length < 400) this.st.durs.push(t - from);
    if (R.tl.eta) this.st.eta.ready.push(t - R.tl.eta.ready);
    this.countAdv();
    if (this.fling) this.st.fl.pubs++;
    this.env.publish(R, SPR, [], Q, B);
  }

  // ---------- para medir ----------
  // todo post que se ve (también si solo se ve lo de Alrededor) está completo y no queda nada por hacer
  settled() {
    if (this.inflight) return false;
    this.refresh(this.env.scroll());
    for (let i = this.want.first; i <= this.want.last; i++) if (!this.complete(this.recs.get(i))) return false;
    return !this.next();
  }
  levelsNow() {
    const out = [];
    for (let i = this.want.first; i <= this.want.last; i++) { const R = this.recs.get(i); out.push(!R || !R.published ? -1 : this.complete(R) ? R.level : 9); }
    return out;
  }
  levels() { return this.levelsNow(); }
  stop() {
    this.dead = true;
    if (this.timer) clearTimeout(this.timer);
    for (const R of [...this.recs.values()]) this.dropPost(R, true);
    if (this.idleT) clearTimeout(this.idleT);
    for (const m of [this.pre, this.kept]) if (m) for (const x of m.values()) this.dropPrep(x.key);
    for (const x of this.pend.values()) this.env.cpp.drop(x.key, true);
    if (this.kept) this.kept.clear();
  }
}
