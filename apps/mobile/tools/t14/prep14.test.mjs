// Decimocuarta prueba: guardar lo preparado (prepguarda) y preparar en los ratos libres (prepantes), en la PC
// (node --import ./tools/t12/reg.mjs --test tools/t14/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Builder3 } from '../../src/render/arm3.js';

const H = 700, VH = 850;
// un armado cuyos lotes terminan cuando la prueba lo dice, con un setTimeout que también maneja la prueba
function sim({ n = 60, guarda = true, antes = false, guardaN = 0, start = 0 } = {}) {
  let y = start;
  const made = [];
  const timers = [];
  const real = globalThis.setTimeout, realC = globalThis.clearTimeout;
  const wrap = (fn) => { globalThis.setTimeout = (f) => { const t = { f }; timers.push(t); return t; }; globalThis.clearTimeout = (t) => { const k = timers.indexOf(t); if (k >= 0) timers.splice(k, 1); }; try { return fn(); } finally { globalThis.setTimeout = real; globalThis.clearTimeout = realC; } };
  const Q = [];
  const pubs = [];
  const old = Builder3.prototype.runLot;
  Builder3.prototype.runLot = function (lot) { this.inflight++; this.start(lot.part); for (const b of lot.boxes) b.state = 'run'; this.lots[0]++; Q.push(lot); };
  const Feed = { slotDead() {}, partHold() {}, building() {}, now: () => Date.now(), cpuNow: () => 0, coreNow: () => 3, pending: () => ({ bytes: 0 }) };
  let B;
  wrap(() => {
    B = new Builder3({
      n, vh: VH, nA8: 40, nRgba: 20, pool: [{}, {}], mesh: true, lote: true, guarda, antes, guardaN,
      card: (i) => [i * H, i * H + H - 20], span: (i) => [i * H - 30, i * H + H + 10], scroll: () => y, push() {}, publish: (R) => pubs.push(R.i),
      prepare: (i) => { made.push(i); return { P: {}, fondo: [], cost: { txt: 1 }, G: { sprites: Array.from({ length: 10 }, (_, k) => ({ lx: 0, ly: 0, lw: 200, lh: 200, kx: 1, ky: 1, a8: k % 5 !== 0, d: { f: 'x' }, blur: 0 })) } }; },
    }, { Feed });
    B.kick();
  });
  Builder3.prototype.runLot = old;
  const run = Builder3.prototype.runLot;
  B.runLot = function (lot) { this.inflight++; this.start(lot.part); for (const b of lot.boxes) b.state = 'run'; this.lots[0]++; Q.push(lot); };
  void run;
  const S = {
    B, made, pubs, Q, timers,
    set: (v) => wrap(() => { y = v; B.onScroll(Date.now()); }),
    work: () => wrap(() => { while (Q.length) { const l = Q.shift(); B.lots[0]--; B.doneLot(l, { rs: l.boxes.map(() => ({ bytes: 1, empty: [] })), cut: null, end: Date.now() }, Date.now()); } }),
    tick: () => wrap(() => { const t = timers.shift(); if (t) t.f(); return !!t; }),
    wrap,
  };
  return S;
}

test('prepguarda: un post que vuelve a entrar no se prepara otra vez, y se vuelve a armar igual', () => {
  const S = sim();
  S.work();
  for (let i = 1; i < 40; i++) { S.set(i * H); S.work(); }
  for (let i = 39; i >= 0; i--) { S.set(i * H); S.work(); }
  assert.equal(S.made.length, new Set(S.made).size);
  assert.ok(S.B.st.p14.reused > 20);
  assert.ok(S.pubs.filter((i) => i === 2).length >= 2, 'el post 2 se soltó y se volvió a publicar');
  assert.ok(S.B.complete(S.B.recs.get(0)));
});
test('sin las opciones, lo preparado se tira como antes', () => {
  const S = sim({ guarda: false });
  S.work();
  for (let i = 1; i < 30; i++) { S.set(i * H); S.work(); }
  for (let i = 29; i >= 0; i--) { S.set(i * H); S.work(); }
  assert.ok(S.made.length > new Set(S.made).size);
  assert.equal(S.timers.length, 0);
});
test('prepguarda: al pasarse del límite sale el usado hace más tiempo, nunca uno que se ve o se está armando', () => {
  const S = sim({ guardaN: 16 });
  S.work();
  for (let i = 1; i < 40; i++) {
    S.set(i * H);
    S.work();
    assert.ok(S.B.kept.size <= Math.max(16, S.B.recs.size), `guardados ${S.B.kept.size}`);
    for (const k of S.B.recs.keys()) assert.ok(S.B.kept.has(k), `el ${k} está en uso y se soltó`);
  }
  assert.ok(!S.B.kept.has(0));
  assert.ok(S.B.st.p14.evicted > 10);
  // con un límite más chico que lo que está en uso, no sale nada en uso
  const Z = sim({ guardaN: 2 });
  Z.work();
  for (let i = 1; i < 12; i++) { Z.set(i * H); Z.work(); for (const k of Z.B.recs.keys()) assert.ok(Z.B.kept.has(k)); }
});
test('prepantes: no empieza con un borrador por mandar de uno que se ve o de los dos siguientes; de a uno; no ocupa mosaicos', () => {
  const S = sim({ antes: true });
  // (los lotes no volvieron: queda por mandar)
  if (S.B.draftsLeft()) { const n = S.made.length; S.tick(); assert.equal(S.made.length, n); }
  S.work();
  assert.ok(!S.B.draftsLeft());
  const free = JSON.stringify(S.B.A.free);
  const recs = S.B.recs.size;
  let n = S.made.length;
  let k = 0;
  while (S.timers.length && k < 100) { S.tick(); assert.ok(S.made.length - n <= 1); n = S.made.length; k++; }
  assert.equal(JSON.stringify(S.B.A.free), free);
  assert.equal(S.B.recs.size, recs);
  assert.equal(Math.max(...S.made), S.B.want.last + 12);
  assert.equal(S.made.length, new Set(S.made).size);
  for (const x of S.B.st.p14.list) assert.equal(typeof x.adv, 'boolean');
});
test('prepantes: 12 en la dirección del scroll y 3 hacia el otro lado, del más cercano al más lejano', () => {
  const S = sim({ antes: true, start: 30 * H });
  S.work();
  while (S.timers.length) S.tick();
  const f = S.B.want.first, l = S.B.want.last;
  for (let i = f - 3; i <= l + 12; i++) assert.ok(S.B.kept.has(i), String(i));
  assert.ok(!S.B.kept.has(l + 13));
  const ahead = S.B.st.p14.list.filter((x) => x.adv && x.i > l).map((x) => x.i);
  assert.deepEqual(ahead, [...ahead].sort((a, b) => a - b));
});
test('prepantes: en un lanzamiento, primero los que faltan hasta donde va a frenar', () => {
  const S = sim({ antes: true });
  S.work();
  S.wrap(() => S.B.setFling(25, 25 * H));
  S.work();
  while (S.timers.length) { S.tick(); S.work(); }
  for (let i = 0; i <= 25; i++) assert.ok(S.B.kept.has(i), String(i));
  S.wrap(() => S.B.stop());
  assert.equal(S.B.kept.size, 0);
});
