// Duodécima prueba: el asignador de mosaicos, la plantilla y las prioridades de arm3 (node --import ./tools/t12/reg.mjs --test tools/t12/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { template, Tiles, Builder3, INNER, TILE } from '../../src/render/arm3.js';

let s0 = 7;
const rnd = () => { s0 = (s0 * 1103515245 + 12345) & 0x7fffffff; return s0 / 0x7fffffff; };
const ri = (a, b) => Math.floor(a + rnd() * (b - a + 1));

test('la plantilla cubre cada caja una sola vez y nada se pisa en un mosaico', () => {
  for (let it = 0; it < 200; it++) {
    const list = Array.from({ length: ri(1, 30) }, (_, k) => ({ k, q: 0, mask: rnd() < 0.1, size: { w: ri(1, rnd() < 0.3 ? 1900 : 300), h: ri(1, rnd() < 0.3 ? 1900 : 300), kind: rnd() < 0.7 ? 'a8' : 'rgba' } }));
    const T = template(list);
    const by = new Map();
    for (const b of T.boxes) {
      assert.equal(b.pcs.reduce((a, p) => a + p.sw * p.sh, 0), b.size.w * b.size.h);
      for (const p of b.pcs) {
        if (p.b != null) { const B = T.blocks[p.b]; assert.ok(p.sw + 2 <= B.tw * TILE && p.sh + 2 <= B.th * TILE); continue; }
        assert.ok(p.sw <= INNER && p.sh <= INNER && p.ox >= 1 && p.oy >= 1 && p.ox + p.sw + 1 <= TILE && p.oy + p.sh + 1 <= TILE);
        const k = b.size.kind + p.t;
        const L = by.get(k) || [];
        for (const q of L) assert.ok(p.ox - 1 >= q.ox + q.sw + 1 || q.ox - 1 >= p.ox + p.sw + 1 || p.oy - 1 >= q.oy + q.sh + 1 || q.oy - 1 >= p.oy + p.sh + 1, 'se pisan');
        L.push(p);
        by.set(k, L);
      }
    }
    assert.equal([...by.keys()].filter((k) => k.startsWith('a8')).length, T.n.a8);
  }
});

test('un mosaico nunca es de dos partes, y al soltar vuelven todos', () => {
  let id = 1;
  const A = new Tiles({ nA8: 5, nRgba: 3, ids: () => id++ });
  const live = [];
  const own = new Map();
  let fails = 0;
  for (let it = 0; it < 3000; it++) {
    if (live.length && rnd() < 0.35) {
      const p = live.splice(ri(0, live.length - 1), 1)[0];
      for (const t of p) { own.delete(t.kind + t.p + ',' + t.c); A.give(t); }
    } else {
      const list = Array.from({ length: ri(1, 12) }, (_, k) => ({ k, q: 0, mask: rnd() < 0.2, size: { w: ri(1, 900), h: ri(1, 900), kind: rnd() < 0.7 ? 'a8' : 'rgba' } }));
      const T = template(list);
      const r = A.plan(T, null, true);
      if (r.fail) { fails++; continue; }
      const ts = [...r.got.t.a8, ...r.got.t.rgba];
      for (const b of r.got.b) for (let y = 0; y < b.th; y++) for (let x = 0; x < b.tw; x++) ts.push({ kind: b.kind, p: b.p, c: (b.y + y) * 8 + b.x + x });
      assert.equal(ts.length, T.tiles.a8 + T.tiles.rgba);
      for (const t of ts) { const k = t.kind + t.p + ',' + t.c; assert.ok(!own.has(k), 'de dos partes'); own.set(k, 1); }
      live.push(ts);
    }
    assert.equal(A.total.a8 + A.total.rgba - A.free.a8 - A.free.rgba, own.size);
  }
  assert.ok(fails > 0);
  for (const p of live) for (const t of p) A.give(t);
  assert.deepEqual(A.free, A.total);
});

// un armado de mentira: n posts de alto H; cada caja se termina al avanzar el reloj
function sim({ n = 30, H = 900, vh = 850, boxes = 10, side = 700, nA8 = 16, nRgba = 6, ov = 0 }) {
  let y = 0;
  const log = [];
  const alive = new Set();
  const Feed = { slotDead: (p) => alive.delete(p), building() {}, now: () => 0, pending: () => ({ bytes: 0 }) };
  const pool = [{}, {}, {}];
  const B = new Builder3({
    n, vh, nA8, nRgba, pool, mesh: true, card: (i) => [i * H, i * H + H - 20], span: (i) => [i * H - ov, i * H + H - 20 + ov], scroll: () => y,
    push: (it) => log.push(...it), publish: (R) => log.push({ t: 'prog', i: R.i }),
    prepare: () => ({ P: {}, fondo: [], G: { sprites: Array.from({ length: boxes }, (_, k) => ({ lx: 0, ly: 0, lw: side, lh: side, kx: 1, ky: 1, a8: k % 5 !== 0, d: { f: 'x' }, blur: k % 4 === 3 ? 5 : 0 })) } }),
  }, { Feed });
  const q = [];
  B.run = function (b) { b.state = 'run'; this.inflight++; this.st.parts[b.part.type].boxes++; q.push(b); };
  const step = (k = 1) => { for (let j = 0; j < k && q.length; j++) { const b = q.shift(); B.done(b, { dead: b.part.cancelled, bytes: 1, empty: [] }, Date.now()); } };
  return { B, log, step, to: (v) => { y = v; B.onScroll(Date.now()); }, drain: () => { let g = 0; while (q.length) { step(); if (++g > 1e5) throw new Error('no termina'); } }, H, get y() { return y; } };
}
const vis = (S, y, H, ov = 0) => (i) => i * H - ov < y + 850 && i * H + H - 20 + ov > y;

test('nunca se suelta nada de un post que se ve, con lugar justo y lanzamientos', () => {
  for (const [nA8, nRgba, ov] of [[16, 6, 0], [5, 3, 0], [4, 3, 200]]) {
    const S = sim({ nA8, nRgba, ov });
    S.B.kick();
    let y = 0;
    for (let it = 0; it < 1500; it++) {
      y = Math.max(0, Math.min(25000, y + ri(-700, 900)));
      const before = S.log.length;
      if (rnd() < 0.1) S.B.setFling(ri(0, 29), ri(0, 25000));
      if (rnd() < 0.1) S.B.setFling(null);
      S.to(y);
      S.step(ri(0, 12));
      for (const e of S.log.slice(before)) if (e.t === 'unprog') assert.ok(!vis(S, y, S.H, ov)(e.i), 'soltó uno que se ve');
    }
    assert.equal(S.B.st.visTry, 0);
    S.B.setFling(null);
    S.drain();
    for (let i = 0; i < 30; i++) if (vis(S, y, S.H, ov)(i)) assert.ok(S.B.recs.get(i).published, 'un post que se ve sin borrador');
  }
});

test('subir y bajar menos de media pantalla con todo armado no suelta ni arma nada', () => {
  const S = sim({});
  S.to(9000);
  S.drain();
  S.to(9000);
  S.drain();
  assert.ok(S.B.settled());
  S.B.resetStats();
  for (let k = 0; k < 40; k++) { S.to(9000 + (k % 2 ? 400 : -400) * rnd()); S.drain(); }
  const { draft, full } = S.B.st.parts;
  assert.equal(draft.released + full.released, 0);
  assert.equal(draft.rebuilt + full.rebuilt, 0);
});

test('una caja no se dibuja otra vez mientras su parte sigue armada', () => {
  const S = sim({ nA8: 6, nRgba: 4 });
  const drawn = new Map();
  const run = S.B.run;
  S.B.run = function (b) { const k = b.part.id + ':' + b.k; assert.ok(!drawn.has(k)); drawn.set(k, 1); run.call(this, b); };
  for (let y = 0; y < 24000; y += 300) { S.to(y); S.step(6); }
  S.drain();
});
