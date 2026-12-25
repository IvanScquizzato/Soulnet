// Decimocuarta prueba, prepcpp: lo que se puede probar en la PC (la cuenta en C++ se compara en el celular, check14.js)
// (node --import ./tools/t12/reg.mjs --test tools/t14/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { clean } from '@soulnet/model';
import { Builder3, template } from '../../src/render/arm3.js';
import { packPost, readTpl, flatTpl } from '../../src/render/prepcpp.js';
import { randomPost } from '../../src/render/check14.js';
import { feed, rng } from '../../src/data/gen.js';

test('C++ solo recibe estilos pasados por clean()', () => {
  const p = randomPost(3);
  const sucio = { ...p, s: { ...p.s, size: 9999, borderColor: 'red', css: 'x{}', layers: [...p.s.layers, { id: 'e999', kind: 'script', space: 'post', x: 7, js: 1 }] } };
  const s = packPost(sucio, () => null).s;
  assert.equal(s.size, 40);
  assert.match(s.borderColor, /^#[0-9a-f]{6}$/i);
  assert.ok(!('css' in s));
  assert.ok(s.layers.every((l) => !('js' in l)));
  // y pasar por clean() otra vez uno ya limpio no lo cambia
  for (const f of ['samples', 'varios', 'mezclada']) for (const q of feed(f)) assert.deepEqual(clean(q.s), q.s);
});
test('las mayúsculas y las iniciales van hechas, sin tocar el texto', () => {
  const p = { ...randomPost(5), name: 'ana ñandú paz', runs: [{ t: 'Straße', s: 'base' }, { t: 'YA', s: 'base' }] };
  const o = packPost(p, () => null);
  assert.equal(o.ini, 'AÑ');
  assert.deepEqual(o.runs.map((r) => [r.t, r.tu]), [['Straße', 'STRASSE'], ['YA', undefined]]);
});
test('los posts al azar cubren todos los tipos, 3 niveles, grupos y estilos de texto', () => {
  const kinds = new Set(), fx = new Set(), ts = new Set();
  let n3 = 0, inh = 0;
  for (let i = 0; i < 80; i++) {
    const { s } = randomPost(1000 + i);
    for (const l of s.layers) {
      kinds.add(l.kind); ts.add(l.ts); for (const a of l.anims || []) fx.add(a.fx);
      if (l.inh) inh++;
      const up = s.layers.find((x) => x.id === l.in);
      if (up && up.in) n3++;
    }
  }
  assert.equal(kinds.size, 5); assert.equal(fx.size, 9); assert.ok(ts.size >= 5); assert.ok(n3 > 50); assert.ok(inh > 20);
});
test('la plantilla que vuelve de C++ se lee igual que la de JavaScript', () => {
  const r = rng(9);
  const list = Array.from({ length: 40 }, (_, k) => ({ k, size: { w: r.int(1, 900), h: r.int(1, 700), kind: r() < 0.6 ? 'a8' : 'rgba' }, q: 0, mask: r() < 0.2 }));
  const T = template(list);
  const v = Int32Array.from(flatTpl(T));
  const B = readTpl(v);
  assert.deepEqual(flatTpl(B), [...v]);
  assert.deepEqual(B.tiles, T.tiles);
  assert.deepEqual(B.boxes.map((b) => b.pcs.length), T.boxes.map((b) => b.pcs.length));
});

// un armado con una preparación simulada en dos hilos, cada uno con su cola en orden
function sim({ n = 60, antes = true, falla = -1 } = {}) {
  let y = 0;
  let t = 0;
  const H = 700, VH = 850;
  const q = [[], []];
  const log = [];
  const pubs = [];
  const drops = [];
  const pool = [{ id: 0 }, { id: 1 }];
  const job = (w, o) => new Promise((res) => { q[w.id].push({ ...o, res }); });
  const cpp = {
    run: (w, i, key) => { log.push(['P', i, w.id]); return job(w, { tipo: 'P', i, key }); },
    read: (key) => {
      const list = Array.from({ length: 10 }, (_, k) => ({ k, size: { w: 50, h: 50, kind: k % 5 ? 'a8' : 'rgba' }, q: 1, mask: false }));
      return { P: null, G: { sprites: list.map(() => ({ lx: 0, ly: 0, lw: 200, lh: 200 })) }, n: 10, hasDraft: new Array(10).fill(true), hasFull: true, tplD: template(list), tplF: template(list.map((b) => ({ ...b, size: { ...b.size, w: 200, h: 200 }, q: 0 }))), level: 0, tplMs: 0, key };
    },
    drop: (key, pend) => drops.push([key, !!pend]),
    batch: (w, key, part, boxes) => { log.push(['B', key, w.id]); return job(w, { tipo: 'B', boxes }); },
  };
  const Feed = { slotDead() {}, partHold() {}, building() {}, now: () => t, cpuNow: () => 0, coreNow: () => 3, pending: () => ({ bytes: 0 }) };
  const B = new Builder3({ n, vh: VH, nA8: 16, nRgba: 6, pool, mesh: true, lote: true, guarda: true, antes, cpp, card: (i) => [i * H, i * H + H - 20], span: (i) => [i * H - 30, i * H + H + 10], scroll: () => y, push() {}, publish: (R) => pubs.push(R.i), prepare: () => assert.fail('en JavaScript no se prepara nada') }, { Feed });
  const flush = async () => { for (let k = 0; k < 6; k++) await Promise.resolve(); await new Promise((r) => setImmediate(r)); };
  const step = async () => {
    // termina lo primero de cada hilo (a la vez)
    const now = q.map((l) => l.shift()).filter(Boolean);
    const t0 = t;
    t += 20;
    for (const j of now) j.res(j.tipo === 'P' ? (j.i === falla ? { error: 'x' } : [1, 1, 1, 1, 1, 1, 1, 6, 20, 0, 6, t0, t]) : { rs: j.boxes.map(() => ({ bytes: 1, empty: [] })), cut: null, workMs: 1, end: t, begin: t0 });
    await flush();
    return now;
  };
  return { B, q, log, pubs, drops, step, run: async (m = 4000) => { let k = 0; while ((q[0].length || q[1].length) && k++ < m) await step(); return k; }, set: async (v) => { y = v; B.onScroll(Date.now()); await flush(); }, start: async () => { B.kick(); await flush(); }, H };
}
test('prepcpp: cada post se prepara una vez, en los hilos de armado, y todo termina armado', async () => {
  const S = sim();
  await S.start();
  await S.run();
  for (let i = 1; i < 60; i++) { await S.set(i * S.H); await S.run(); }
  for (let i = 58; i >= 0; i--) { await S.set(i * S.H); await S.run(); }
  const P = S.log.filter((x) => x[0] === 'P').map((x) => x[1]);
  assert.equal(P.length, 60);
  assert.equal(new Set(P).size, 60);
  assert.ok(S.B.settled());
  assert.equal(S.B.inflight, 0);
  assert.equal(S.B.nAdv, 0);
  assert.ok(S.B.st.p14.list.every((x) => x.th === 'cpp'));
});
test('prepcpp: dos posts a la vez, uno por hilo, y lo adelantado nunca con un borrador por mandar', async () => {
  const S = sim();
  const old = S.B.runPrep;
  S.B.runPrep = function (i, adv) { if (adv) assert.equal(this.draftsLeft(), false); return old.call(this, i, adv); };
  await S.start();
  assert.deepEqual(S.log.slice(0, 2).map((x) => [x[0], x[2]]), [['P', 0], ['P', 1]]);
  await S.run();
  for (let i = 1; i < 30; i++) { await S.set(i * S.H); await S.step(); }
  await S.run();
  assert.ok(S.B.settled());
});
test('prepcpp: uno que falla no traba a los demás ni se vuelve a pedir', async () => {
  const S = sim({ falla: 4 });
  await S.start();
  await S.run();
  for (let i = 1; i < 12; i++) { await S.set(i * S.H); await S.run(); }
  assert.equal(S.log.filter((x) => x[0] === 'P' && x[1] === 4).length, 1);
  assert.ok(S.pubs.includes(5) && S.pubs.includes(11) && !S.pubs.includes(4));
});
test('prepcpp: al desmontar se suelta todo, también lo que se estaba preparando', async () => {
  const S = sim();
  await S.start();
  const keys = [...S.B.pend.values()].map((x) => x.key);
  S.B.stop();
  assert.ok(keys.length > 0);
  for (const k of keys) assert.ok(S.drops.some(([d, p]) => d === k && p));
  await S.run();
  assert.equal(S.pubs.length, 0);
  assert.equal(S.B.kept.size, 0);
});
