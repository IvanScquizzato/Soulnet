// Decimotercera prueba: los lotes, el orden por la hora de llegada y el color de la placa, en la PC
// (node --import ./tools/t12/reg.mjs --test tools/t13/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { clean } from '@soulnet/model';
import { Builder3 } from '../../src/render/arm3.js';
import { cardColor, NEUTRAL } from '../../src/render/card.js';
import { flingCurve, flingMotion, dragMotion, passOf, splinePos, splineTime } from '../../src/render/hora.js';

let s0 = 11;
const rnd = () => { s0 = (s0 * 1103515245 + 12345) & 0x7fffffff; return s0 / 0x7fffffff; };
const ri = (a, b) => Math.floor(a + rnd() * (b - a + 1));

// un reloj de mentira: Date.now() es el de la simulación
let T = 1e6;
const realNow = Date.now;
const withClock = (fn) => { Date.now = () => T; try { return fn(); } finally { Date.now = realNow; } };

// Un armado de mentira con dos hilos: cada uno dibuja sus lotes en orden; una caja tarda `boxMs` y preparar un post, `prepMs`
function sim({ n = 60, H = 700, vh = 850, boxes = 20, side = 300, nA8 = 40, nRgba = 20, ov = 30, boxMs = 1, prepMs = 10, lote = true, hora = true, limit = false }) {
  let y = 0;
  const log = [];
  const dead = new Set();
  const held = new Set();
  const drawn = new Map(); // parte:caja -> veces
  const cuts = { dead: 0, hold: 0 };
  const Feed = { slotDead: (p) => dead.add(p), partHold: (p, on) => { if (on) held.add(p); else held.delete(p); }, building() {}, now: () => T, cpuNow: () => 0, pending: () => ({ bytes: 0 }) };
  const W = [{ q: [] }, { q: [] }];
  const span = (i) => [i * H - ov, i * H + H - 20 + ov];
  const B = new Builder3({
    n, vh, nA8, nRgba, pool: W, mesh: true, lote, hora, card: (i) => [i * H, i * H + H - 20], span, scroll: () => y,
    push: (it) => log.push(...it.map((x) => ({ ...x, at: T }))), publish: (R) => log.push({ t: 'prog', i: R.i, at: T }),
    prepare: () => { T += prepMs; return { P: {}, fondo: [], G: { sprites: Array.from({ length: boxes }, (_, k) => ({ lx: 0, ly: 0, lw: side, lh: side, kx: 1, ky: 1, a8: k % 5 !== 0, d: { f: 'x' }, blur: k % 4 === 3 ? 5 : 0 })) } }; },
  }, { Feed });
  B.runLot = function (lot) {
    this.inflight++;
    this.start(lot.part);
    for (const b of lot.boxes) { assert.equal(b.state, 'todo'); b.state = 'run'; }
    this.st.lots.n++;
    let k = 0;
    if (this.lots[1] < this.lots[0]) k = 1;
    this.lots[k]++;
    W[k].q.push({ lot, k, rs: [], t0: T });
  };
  // hasta el instante t, los hilos trabajan
  const work = (t) => {
    while (T < t) {
      T += boxMs;
      for (const w of W) {
        const j = w.q[0];
        if (!j) continue;
        const { part, boxes: L } = j.lot;
        let cut = null;
        if (dead.has(part.id)) cut = 'dead'; else if (held.has(part.id)) cut = 'hold';
        if (!cut) {
          const b = L[j.rs.length];
          const key = part.id + ':' + b.k;
          drawn.set(key, (drawn.get(key) || 0) + 1);
          j.rs.push({ dead: false, bytes: 1, empty: [] });
          if (j.rs.length < L.length) continue;
        } else cuts[cut]++;
        w.q.shift();
        B.lots[j.k]--;
        B.doneLot(j.lot, { rs: j.rs, cut, end: T }, j.t0);
      }
    }
  };
  return { B, log, W, work, drawn, cuts, span, H, set: (v) => { y = v; B.onScroll(T); }, raw: (v) => { y = v; }, get y() { return y; } };
}
const seen = (S, y, vh = 850) => (i) => { const [a, b] = S.span(i); return a < y + vh && b > y; };
// un lanzamiento: v px/s con densidad 2.75; cada 16 ms el scroll avanza por la curva
function fling(S, sign, v = 14000, onFrame = null, cutAt = Infinity) {
  const { dist, ms } = flingCurve(v, 2.75 * 160);
  const D = (sign * dist) / 2.75;
  const y0 = S.y;
  const max = 60 * S.H - 850;
  const stop = Math.max(0, Math.min(max, y0 + D));
  let tg = 0;
  for (let i = 0; i < 60; i++) if (i * S.H <= stop + 425) tg = i;
  S.B.setFling(tg, stop, { y0, dist: D, ms });
  const t0 = T;
  while (T - t0 < ms && T - t0 < cutAt) {
    S.work(T + 16);
    const y = Math.max(0, Math.min(max, y0 + D * splinePos((T - t0) / ms)));
    S.set(y);
    if (onFrame) onFrame(y);
  }
  S.B.setFling(null);
  return { tg, stop };
}

test('la curva del lanzamiento va y vuelve, y crece siempre', () => {
  for (let k = 0; k <= 200; k++) assert.ok(Math.abs(splineTime(splinePos(k / 200)) - k / 200) < 2e-3);
  for (let k = 1; k <= 200; k++) assert.ok(splinePos(k / 200) >= splinePos((k - 1) / 200));
  const M = flingMotion({ y0: 1000, dist: -4000, ms: 2000, stop: 0 }, 900);
  assert.equal(M.at(950), 0);
  assert.equal(M.at(-10), Infinity);
  assert.ok(M.at(500) > 0 && M.at(200) > M.at(500));
  const G = dragMotion(-2, 1000, 5000);
  assert.equal(G.at(800), 100);
  assert.deepEqual(passOf([2000, 2500], 1000, 850, dragMotion(2, 1000, 1e5)), { in: 75, out: 750 });
  assert.equal(passOf([0, 900], 1000, 850, dragMotion(2, 1000, 1e5)).out, -1);
});

test('lotes: ninguna caja se pierde ni se dibuja dos veces, con cortes y pausas', () => withClock(() => {
  for (const hora of [false, true]) {
    const S = sim({ hora });
    S.B.kick();
    for (let r = 0; r < 25; r++) {
      if (rnd() < 0.7) fling(S, rnd() < 0.6 ? 1 : -1, ri(3000, 22000), null, rnd() < 0.4 ? ri(50, 900) : Infinity);
      else { for (let k = 0; k < 20; k++) { S.work(T + 16); S.set(Math.max(0, Math.min(41000, S.y + ri(-60, 60)))); } }
    }
    // (quieto: el armado termina solo)
    S.set(S.y);
    T += 400;
    S.set(S.y + 1);
    S.B.kick();
    S.work(T + 5000);
    assert.equal(S.B.inflight, 0);
    assert.ok(S.B.settled());
    for (const [k, c] of S.drawn) assert.equal(c, 1, `${k} se dibujó ${c} veces`);
    for (const R of S.B.recs.values()) for (const p of [R.draft, R.full]) if (p) for (const b of p.boxes) assert.ok(b.state !== 'run', 'una caja perdida');
    assert.equal(S.B.st.visTry, 0);
    if (hora) assert.ok(S.cuts.hold > 0, 'nunca se cortó por una pausa');
  }
}));

test('el borrador va en un lote por hilo, parejo; lo completo, de hasta 8 cajas o 512 x 512', () => withClock(() => {
  const S = sim({ boxes: 60 });
  const R = S.B.rec(0);
  R.draft = S.B.alloc(R, 'draft', { type: 'D', i: 0, vis: true, rank: 0 });
  const a = S.B.lotOf(R.draft.boxes[0]);
  const b = S.B.lotOf(R.draft.boxes[0]);
  assert.equal(a.boxes.length + b.boxes.length, R.draft.boxes.length);
  assert.equal(new Set([...a.boxes, ...b.boxes]).size, R.draft.boxes.length);
  assert.ok(Math.abs(a.cost - b.cost) <= Math.max(...R.draft.boxes.map((x) => 3600 + x.size.w * x.size.h)));
  R.full = S.B.alloc(R, 'full', { type: 'F', i: 0, vis: true, rank: 1 });
  const got = new Set();
  for (let g = 0; g < 100; g++) {
    const l = S.B.todo(R.full);
    if (!l) break;
    const L = S.B.lotOf(l);
    const px = L.boxes.reduce((q, x) => q + x.size.w * x.size.h, 0);
    assert.ok(L.boxes.length === 1 || (L.boxes.length <= 8 && px <= 512 * 512));
    for (const x of L.boxes) { assert.ok(!got.has(x)); got.add(x); x.state = 'run'; }
  }
  assert.equal(got.size, R.full.boxes.length);
}));

test('en un lanzamiento el destino nunca se saltea y llega con su borrador; nunca se suelta nada que se ve', () => withClock(() => {
  for (const o of [{}, { boxMs: 4, prepMs: 60 }, { nA8: 3, nRgba: 2 }]) {
    const S = sim(o);
    S.B.kick();
    S.work(T + 2000);
    for (let r = 0; r < 12; r++) {
      const plan = S.B.planHora.bind(S.B);
      S.B.planHora = (M) => { const p = plan(M); if (S.B.fling && !(S.B.recs.get(S.B.fling.target) || {}).published) { const t = S.B.fling.target; assert.ok(!p.skip.some((x) => x.i === t)); if (passOf(S.span(t), S.B.y, 850, M).out >= 0) assert.ok(p.list.some((x) => x.type === 'D' && x.i === t)); } return p; };
      const n0 = S.log.length;
      let from = n0;
      const f = fling(S, r % 3 === 2 ? -1 : 1, ri(8000, 20000), (y) => { for (const e of S.log.slice(from)) if (e.t === 'unprog') assert.ok(!seen(S, y)(e.i), 'soltó uno que se ve'); from = S.log.length; });
      S.B.planHora = plan;
      if (!o.nA8) assert.ok(S.B.recs.get(f.tg) && S.B.recs.get(f.tg).published, 'el destino, sin borrador al frenar');
      assert.equal(S.B.st.visTry, 0);
    }
  }
}));

test('lo que no llega se saltea, y vuelve a la lista si el scroll frena antes', () => withClock(() => {
  // (un armado lento: 300 ms por borrador)
  const S = sim({ boxMs: 25, prepMs: 60 });
  S.B.kick();
  S.work(T + 5000);
  fling(S, 1, 45000);
  assert.ok(S.B.st.skip.n > 0, 'no salteó ninguno');
  const S2 = sim({ boxMs: 25, prepMs: 60 });
  S2.B.kick();
  S2.work(T + 5000);
  fling(S2, 1, 45000, null, 900);
  assert.ok(S2.B.st.skip.n > 0);
  const y = S2.y;
  T += 400;
  S2.set(y + 1);
  S2.work(T + 5000);
  assert.equal(S2.B.skips.size, 0);
  for (let i = 0; i < 60; i++) if (seen(S2, y + 1)(i)) assert.ok(S2.B.complete(S2.B.recs.get(i)), `el post ${i} se ve y no está completo`);
}));

test('sin las opciones nuevas, el orden es el de la duodécima', () => withClock(() => {
  const S = sim({ hora: false });
  S.B.kick();
  S.B.setFling(12, 8000, { y0: 0, dist: 8000, ms: 1500 });
  assert.equal(S.B.motion(), null);
  assert.deepEqual(S.B.plan(), S.B.tasks0());
  assert.equal(S.B.st.skip.n, 0);
}));

test('cardColor', () => {
  const st = (layers) => clean({ layers });
  const fig = (o) => ({ kind: 'fig', space: 'post', shape: 'rect', x: 0.5, y: 0.5, w: 1, h: 1, soft: 0, color: '#ff0000', ...o });
  const full = st([fig({ id: 'e1' })]);
  assert.deepEqual(cardColor(full), { rgb: [255, 0, 0], a: 1 });
  assert.deepEqual(cardColor(full), cardColor(JSON.parse(JSON.stringify(full))));
  assert.deepEqual(cardColor(st([fig({ id: 'e1' }), fig({ id: 'e2', color: '#0000ff' })])).rgb, [0, 0, 255]);
  const half = cardColor(st([fig({ id: 'e1', x: 0.25, w: 0.5 }), fig({ id: 'e2', x: 0.75, w: 0.5, h: 0.5, color: '#0000ff' })]));
  assert.ok(Math.abs(half.a - 0.75) < 0.01 && Math.abs(half.rgb[0] - 170) <= 1 && Math.abs(half.rgb[2] - 85) <= 1, JSON.stringify(half));
  assert.deepEqual(cardColor(st([{ id: 'e1', kind: 'tex', space: 'post', tex: 'dots', x: 0.5, y: 0.5, w: 1, h: 1 }])), NEUTRAL);
});

test('vplaca: el post del último Fondo dibujado nunca se queda sin nada, aunque falte lugar', () => withClock(() => {
  for (const hora of [false, true]) {
    const S = sim({ hora, nA8: 3, nRgba: 2 });
    S.B.kick();
    S.work(T + 2000);
    // (el Fondo que se ve quedó en el post 0 y el scroll se fue lejos)
    S.B.env.fondo = () => 0;
    assert.ok(S.B.recs.get(0).published);
    for (let r = 0; r < 8; r++) {
      fling(S, 1, 12000);
      S.work(T + 1500);
      const R = S.B.recs.get(0);
      assert.ok(R && R.published && (R.draft || R.full), 'se soltó el del Fondo');
    }
    assert.ok(!S.log.some((e) => e.t === 'unprog' && e.i === 0));
    // y cuando el Fondo pasa a otro, se suelta como cualquiera
    S.B.env.fondo = () => S.B.want.center;
    S.set(S.y + 1);
    assert.ok(!S.B.recs.has(0));
  }
}));

test('prepya: no se arma nada hasta tener todos los posts preparados, y ninguno se prepara dos veces', async () => {
  const S = sim({ n: 12, prepMs: 0 });
  const prep = S.B.env.prepare;
  const times = new Map();
  S.B.env.prepare = (i) => { times.set(i, (times.get(i) || 0) + 1); return prep(i); };
  const p = S.B.prepAll();
  S.set(100);
  S.B.kick();
  assert.equal(S.B.inflight, 0);
  await p;
  assert.equal(times.size, 12);
  S.B.kick();
  assert.ok(S.B.inflight > 0);
  S.work(T + 3000);
  for (const [i, c] of times) assert.equal(c, 1, `el post ${i} se preparó ${c} veces`);
});
