import test from 'node:test';
import assert from 'node:assert/strict';
import { barrido, juzgar, dudoso, mediana } from './barrido.mjs';

const bien = { ui: 60, drop: 0.5, dropS: 0.5, dropF: 0.5, nd: 0, ndF: 0, gone: 0 };
const mal = { ...bien, ui: 45, drop: 25, dropS: 25, dropF: 25 };
const cae = { ...mal, ui: 20, drop: 66 };
const cerca = (l, x) => { assert.ok(l[0] <= x && l[1] > x, `${l} y ${x}`); assert.ok(l[1] - l[0] <= 1 || l[1] <= l[0] * 1.1, String(l)); };

test('encuentra los tres límites, y no mide dos veces lo mismo', async () => {
  for (const [c, t, z] of [[29, 22, 71], [64, 64, 180], [11, 7, 44], [100, 37, 300]]) {
    const vistos = [];
    const r = await barrido(async (n, k) => { vistos.push(`${n}.${k}`); return n > z ? cae : n > c ? mal : n > t ? { ...bien, ndF: 500 } : bien; });
    cerca(r.cuadro, c); cerca(r.todo, t); cerca(r.colapso, z);
    assert.equal(new Set(vistos).size, vistos.length);
  }
});
test('si 5 no cumple, baja hasta 1', async () => {
  const f = (t) => barrido(async (n) => (n > 40 ? cae : n > t ? mal : bien));
  assert.deepEqual((await f(3)).todo, [3, 4]);
  assert.deepEqual((await f(0)).todo, [null, 1]);
});
test('si nada colapsa, para en max y lo dice', async () => {
  const r = await barrido(async () => bien, { max: 80 });
  assert.deepEqual([r.cuadro, r.todo, r.colapso], [[80, null], [80, null], [80, null]]);
  assert.equal(r.puntos.at(-1).n, 80);
});
test('una corrida lenta cerca del límite no lo mueve; una que falla por mucho no se repite', async () => {
  let n20 = 0;
  const r = await barrido(async (n, k) => { if (n === 20) n20++; return n > 60 ? cae : n > 30 ? mal : n === 20 && k === 1 ? { ...bien, nd: 147 } : bien; });
  assert.equal(n20, 3);
  cerca(r.todo, 30);
  assert.equal(r.puntos.find((p) => p.n === 40).corridas, 1);
});
test('también se repite lo que cumple por poco', () => {
  assert.ok(dudoso({ ...bien, drop: 4.5 }) && dudoso({ ...bien, ndF: 90 }) && dudoso({ ...bien, ui: 31 }));
  assert.ok(!dudoso(bien) && !dudoso(mal) && !dudoso({ crash: 'x' }));
});
test('los criterios, en el borde', () => {
  assert.ok(juzgar({ ...bien, nd: 100, dropF: 4.99 }).todo);
  for (const x of [{ nd: 101 }, { ndF: 101 }, { dropF: 5 }, { dropS: 5 }, { gone: 1 }]) { const j = juzgar({ ...bien, ...x }); assert.ok(j.cuadro && !j.todo, JSON.stringify(x)); }
  assert.ok(!juzgar({ ...bien, drop: 5 }).cuadro);
  assert.ok(juzgar({ ...bien, nd: 10001 }).colapso && juzgar({ crash: 'x' }).colapso);
});
test('la mediana: un cierre de tres no decide, dos sí, y una desaparición cuenta siempre', () => {
  assert.equal(mediana([{ crash: 'x' }, bien, bien]).crash, undefined);
  assert.equal(mediana([{ crash: 'x' }, bien, { crash: 'y' }]).crash, 'x');
  assert.equal(mediana([bien, { ...bien, gone: 1 }, bien]).gone, 1);
});
