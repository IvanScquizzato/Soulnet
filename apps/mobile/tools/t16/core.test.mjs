// Las mallas de la decimosexta prueba: C++ (g++) contra mesh.js y lo que tienen que cumplir, con formas dibujadas acá.
//   node --import ./tools/t12/reg.mjs --test tools/t16/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { meshOf, meshReduce, coreDirs } from '../../src/render/mesh.js';
import { checkMesh, contains, polys, THS } from '../../src/render/check16.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// una forma: la cobertura de cada píxel (0-1), en coordenadas -1..1
const F = {
  rect: (x, y) => (Math.abs(x) < 0.9 && Math.abs(y) < 0.85 ? 1 : 0),
  lleno: () => 1,
  elipse: (x, y, e) => Math.min(1, Math.max(0, (1 - Math.hypot(x, y)) / e + 0.5)),
  difusa: (x, y) => Math.min(1, Math.max(0, (1 - Math.hypot(x, y)) / 0.4)),
  anillo: (x, y) => { const r = Math.hypot(x, y); return r < 0.98 && r > 0.5 ? 1 : 0; },
  estrella: (x, y) => { const r = Math.hypot(x, y), a = Math.atan2(y, x); return r < 0.55 + 0.4 * Math.cos(5 * a) ? 1 : 0; },
  triangulo: (x, y) => (y > -0.95 && y < 0.95 && Math.abs(x) < (y + 0.95) / 2 ? 1 : 0),
  ele: (x, y) => ((x < -0.4 || y > 0.4) && Math.abs(x) < 0.95 && Math.abs(y) < 0.95 ? 1 : 0),
  franjas: (x, y) => (Math.abs(((y + 1) * 2.5) % 1 - 0.5) < 0.3 && Math.abs(x) < 0.5 + 0.4 * Math.sin(9 * y) ? 1 : 0),
  agujero: (x, y) => (Math.abs(x) < 0.9 && Math.abs(y) < 0.9 && Math.hypot(x - 0.3, y - 0.2) > 0.05 ? 1 : 0),
  casi: (x, y) => (Math.abs(x) < 0.9 && Math.abs(y) < 0.9 ? 253 / 255 : 0),
  nada: () => 0,
};
const cases = [];
const R = rng(16);
for (const [name, f] of Object.entries(F)) for (let v = 0; v < 6; v++) {
  const w = 3 + Math.floor(R() * (v < 2 ? 60 : 300)), h = 3 + Math.floor(R() * (v < 2 ? 60 : 300)), bpp = v % 2 ? 4 : 1, rot = v > 3 ? R() * 3 : 0, k = 0.5 + 2 * R();
  const px = new Uint8Array(w * h * bpp);
  const e = 2 / Math.max(4, Math.min(w, h));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = (2 * (x + 0.5)) / w - 1, Y = (2 * (y + 0.5)) / h - 1, c = Math.cos(rot), s = Math.sin(rot);
    px[(y * w + x) * bpp + (bpp === 4 ? 3 : 0)] = Math.round(255 * f(c * X - s * Y, s * X + c * Y, e));
  }
  cases.push({ name: `${name} ${w}×${h}×${bpp}`, px, w, h, bpp, sx: w * k, sy: h * k });
}
// (manchas al azar: huecos y puntas donde el algoritmo se achica o se rinde)
for (let v = 0; v < 60; v++) {
  const w = 20 + Math.floor(R() * 200), h = 20 + Math.floor(R() * 200), px = new Uint8Array(w * h);
  const B = Array.from({ length: 1 + Math.floor(R() * 5) }, () => [R() * w, R() * h, (0.1 + 0.5 * R()) * Math.min(w, h)]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (B.some(([a, b, r]) => Math.hypot(x - a, y - b) < r)) px[y * w + x] = 255;
  for (let q = 0; q < v % 7; q++) px[Math.floor(R() * w * h)] = 0;
  cases.push({ name: `manchas ${v}`, px, w, h, bpp: 1, sx: w * 3, sy: h * 3 });
}

const dir = mkdtempSync(join(tmpdir(), 'sn16-'));
const cpp = (() => {
  const exe = join(dir, 'core.exe');
  execFileSync(process.env.GXX || 'C:/TDM-GCC-64/bin/g++.exe', ['-std=c++17', '-O2', '-ffp-contract=off', fileURLToPath(new URL('./core_test.cpp', import.meta.url)), '-o', exe], { stdio: 'inherit' });
  const d = coreDirs();
  const parts = [Buffer.from(new Float64Array([...d.cs, ...d.sn]).buffer)];
  for (const c of cases) { c.m = meshOf(c.px, c.w, c.h, c.bpp, false); const m = c.m || []; parts.push(Buffer.from(new Float64Array([c.w, c.h, c.bpp, c.sx, c.sy, m.length, ...m]).buffer), Buffer.from(c.px)); }
  writeFileSync(join(dir, 'in'), Buffer.concat(parts));
  execFileSync(exe, [join(dir, 'in'), join(dir, 'out')]);
  const b = readFileSync(join(dir, 'out'));
  const D = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  let o = 0;
  const next = () => { const n = D[o]; const v = [...D.subarray(o + 1, o + 1 + n)]; o += 1 + n; return v; };
  return cases.map(() => ({ r250: next(), r1000: next(), r4000: next(), c: next(), opaco: next()[0] }));
})();

test('C++ da lo mismo que mesh.js, la reducida contiene a la de siempre y la interior es toda opaca', () => {
  let core = 0, rect = 0, red = 0;
  cases.forEach((c, k) => {
    const r = checkMesh({ ...cpp[k], m: c.m, px: c.px }, c.w, c.h, c.bpp, c.sx, c.sy);
    assert.deepEqual(r.bad, [], c.name);
    core += r.core; rect += r.rect; if (r.red[1] < r.lados) red++;
  });
  // (que haya de las dos y que se hayan sacado lados: si no, no se probó nada)
  assert.ok(core > 30 && rect > 30 && red > 50, `${core} interiores, ${rect} rectángulos, ${red} reducidas de ${cases.length}`);
});
test('la reducida no agrega más área por lado que el umbral, y con 0 queda igual', () => {
  const area = (P) => Math.abs(P.reduce((a, p, i) => { const q = P[(i + 1) % P.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  for (const c of cases) {
    if (!c.m) continue;
    assert.deepEqual(meshReduce([...c.m], c.sx, c.sy, 0), c.m);
    for (const th of THS) {
      const A = polys(c.m).polys, B = polys(meshReduce([...c.m], c.sx, c.sy, th)).polys;
      A.forEach((p, i) => { const more = (area(B[i]) - area(p)) * c.sx * c.sy; assert.ok(more > -1e-6 && more <= (p.length - B[i].length) * th + 1e-6, `${c.name} ${th}`); });
    }
  }
});
test('la comprobación ve una malla que no contiene y una interior sobre píxeles que no son opacos', () => {
  const c = cases.find((x) => x.name.startsWith('elipse') && x.m && x.w > 60);
  const chica = [...c.m]; for (let i = 2; i < chica.length; i++) chica[i] = 0.5 + (chica[i] - 0.5) * 0.98;
  assert.equal(contains(c.m, c.m), true);
  assert.equal(contains(chica, c.m), false);
});
