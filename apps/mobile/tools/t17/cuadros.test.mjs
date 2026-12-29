// node --test tools/t17/cuadros.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { leer, resumen, sobra } from './cuadros.mjs';
import { gpuWork } from './ventanas.mjs';

const fila = (k, o = {}) => ({ pres: 1e9 + k * (o.dt || 11e6), vsync: 1e9 + k * 8.33e6, gpu: 9, morph: 0, g_suave: 0.5, cpu: 4, f_vivas: 0, f_desenf: 0, f_pasos: 0, pasos_hechos: 0, ms_pasos: 0, ...o });
test('lo que sobra: solo en los tramos con la GPU por encima de un cuadro', () => {
  const s = sobra(Array.from({ length: 100 }, (_, k) => fila(k)), 120);
  assert.equal(s.tramos, 4);
  assert.ok(Math.abs(s.ms - 2) < 1e-6);
  assert.deepEqual(sobra(Array.from({ length: 100 }, (_, k) => fila(k, { gpu: 8 })), 120), { tramos: 0, ms: null });
  // (a 90 Hz un cuadro dura 11,1 ms: 9 ms de GPU no alcanzan)
  assert.equal(sobra(Array.from({ length: 100 }, (_, k) => fila(k)), 90).tramos, 0);
});
test('las medias en los cuadros con transformación y los que arman pasos', () => {
  const R = Array.from({ length: 100 }, (_, k) => fila(k, k >= 50 ? { morph: 1, gpu: 10, f_pasos: 9 } : k >= 20 && k < 25 ? { pasos_hechos: 3, gpu: 9.5, ms_pasos: 0.1 } : {}));
  const r = resumen(R, 120);
  assert.equal(r.morphN, 50);
  assert.equal(r.gpuM, 10);
  assert.equal(r.pasos, 9);
  assert.equal(r.arma.n, 5);
  assert.equal(r.arma.pasos, 15);
  assert.equal(r.arma.cerca, 9);
  assert.ok(Math.abs(r.hzReal - 1000 / 11) < 0.01);
});
test('el CSV y el trabajo de la GPU por uid', () => {
  assert.deepEqual(leer('gpu,ritmos\n1.5,3:120|4:60\n'), [{ gpu: 1.5, ritmos: '3:120|4:60' }]);
  assert.deepEqual(gpuWork('GPU work information.\ngpu_id uid total_active_duration_ns total_inactive_duration_ns\n0 1000 500 20\n0 10234 700 1\n1 1000 5 0\n'), { 1000: 505, 10234: 700 });
});
test('las zonas desenfocadas y lo de afuera', async () => {
  const { zonas } = await import('./zonas.mjs');
  const W = 100, H = 60, A = new Uint8Array(4 * W * H), B = new Uint8Array(4 * W * H);
  for (let y = 30; y < 40; y++) for (let x = 30; x < 40; x++) B[4 * (y * W + x) + 1] = 3;
  B[4 * (5 * W + 90)] = 7;
  const z = zonas(A, B, W, H, [[30, 30, 40, 40]]);
  assert.equal(z.zonaPct, 15); // (30 × 30, con el margen de 10)
  assert.ok(Math.abs(z.media - 300 / 900) < 1e-9);
  assert.deepEqual([z.max, z.fuera, z.fueraMax], [3, 1, 7]);
  assert.equal(zonas(A, B, W, H, []).fuera, 101);
});
