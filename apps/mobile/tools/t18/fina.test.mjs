// Las mallas finas de la decimoctava prueba: C++ (g++) contra mesh.js y lo que tienen que cumplir, con formas dibujadas acá.
//   node --import ./tools/t12/reg.mjs --test tools/t18/fina.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fineMesh, fineMeshOf, meshCost, meshOf } from '../../src/render/mesh.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const F = {
  lleno: () => 1,
  elipse: (x, y, e) => Math.min(1, Math.max(0, (1 - Math.hypot(x, y)) / e + 0.5)),
  difusa: (x, y) => Math.min(1, Math.max(0, (1 - Math.hypot(x, y)) / 0.4)),
  anillo: (x, y) => { const r = Math.hypot(x, y); return r < 0.98 && r > 0.6 ? 1 : 0; },
  marco: (x, y) => (Math.max(Math.abs(x), Math.abs(y)) > 0.8 ? 1 : 0),
  estrella: (x, y) => { const r = Math.hypot(x, y), a = Math.atan2(y, x); return r < 0.55 + 0.4 * Math.cos(5 * a) ? 1 : 0; },
  ele: (x, y) => ((x < -0.4 || y > 0.4) && Math.abs(x) < 0.95 && Math.abs(y) < 0.95 ? 1 : 0),
  letras: (x, y) => (Math.abs(((y + 1) * 2.5) % 1 - 0.5) < 0.3 && Math.sin(23 * x + 5 * Math.floor((y + 1) * 2.5)) > -0.3 && x < 0.9 - 0.3 * Math.floor((y + 1) * 2.5) ? 1 : 0),
  dos: (x, y) => (Math.hypot(x + 0.6, y + 0.6) < 0.3 || Math.hypot(x - 0.6, y - 0.6) < 0.3 ? 1 : 0),
  diagonal: (x, y) => (Math.abs(x - y) < 0.12 ? 1 : 0),
  casi: (x, y) => (Math.abs(x) < 0.5 && Math.abs(y) < 0.5 ? 1 : 1 / 255),
  nada: () => 0,
};
const cases = [], R = rng(18);
for (const [name, f] of Object.entries(F)) for (let v = 0; v < 6; v++) {
  const w = 2 + Math.floor(R() * (v < 2 ? 70 : 330)), h = 2 + Math.floor(R() * (v < 2 ? 70 : 330)), bpp = v % 2 ? 4 : 1, k = 0.7 + 2.5 * R(), e = 2 / Math.max(4, Math.min(w, h));
  const px = new Uint8Array(w * h * bpp).fill(bpp === 4 ? 77 : 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[(y * w + x) * bpp + (bpp === 4 ? 3 : 0)] = Math.round(255 * f((2 * (x + 0.5)) / w - 1, (2 * (y + 0.5)) / h - 1, e));
  cases.push({ name: `${name} ${w}×${h}×${bpp}`, px, w, h, bpp, sx: w * k, sy: h * k * (0.8 + 0.4 * R()) });
}
for (let v = 0; v < 60; v++) {
  const w = 20 + Math.floor(R() * 240), h = 20 + Math.floor(R() * 240), px = new Uint8Array(w * h);
  const B = Array.from({ length: 1 + Math.floor(R() * 7) }, () => [R() * w, R() * h, (0.03 + 0.25 * R()) * Math.min(w, h)]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (B.some(([a, b, r]) => Math.hypot(x - a, y - b) < r)) px[y * w + x] = 255;
  for (let q = 0; q < v % 7; q++) px[Math.floor(R() * w * h)] = 40;
  cases.push({ name: `manchas ${v}`, px, w, h, bpp: 1, sx: w * 3, sy: h * 3 });
}
for (const c of cases) { c.m = meshOf(c.px, c.w, c.h, c.bpp, false); c.f = fineMesh(c.px, c.w, c.h, c.bpp, c.sx, c.sy); }

const cpp = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'sn18-')), exe = join(dir, 'fina.exe');
  execFileSync(process.env.GXX || 'C:/TDM-GCC-64/bin/g++.exe', ['-std=c++17', '-O2', '-ffp-contract=off', fileURLToPath(new URL('./fina_test.cpp', import.meta.url)), '-o', exe], { stdio: 'inherit' });
  const parts = [];
  for (const c of cases) { const m = c.m || []; parts.push(Buffer.from(new Float64Array([c.w, c.h, c.bpp, c.sx, c.sy, m.length, ...m]).buffer), Buffer.from(c.px)); }
  writeFileSync(join(dir, 'in'), Buffer.concat(parts));
  execFileSync(exe, [join(dir, 'in'), join(dir, 'out')]);
  const b = readFileSync(join(dir, 'out')), D = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  let o = 0;
  const next = () => { const n = D[o], v = [...D.subarray(o + 1, o + 1 + n)]; o += 1 + n; return v; };
  return cases.map(() => ({ f: next(), costo: next() }));
})();
const polys = (m) => { const L = []; let o = 1; for (let q = 0; q < m[0]; q++) { const n = m[o++]; L.push(Array.from({ length: n }, (_, i) => [m[o + 2 * i], m[o + 2 * i + 1]])); o += 2 * n; } return L; };
// (adentro o en el borde de un convexo, sin importar el sentido; con margen en px de la caja)
const dentro = (p, x, y, w, h, eps) => {
  let mas = false, menos = false;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], ex = (b[0] - a[0]) * w, ey = (b[1] - a[1]) * h, l = Math.hypot(ex, ey);
    if (l < 1e-9) continue;
    const d = (ex * (y - a[1] * h) - ey * (x - a[0] * w)) / l;
    if (d > eps) mas = true;
    if (d < -eps) menos = true;
  }
  return !(mas && menos);
};

test('C++ da exactamente lo mismo que mesh.js', () => {
  let varios = 0;
  cases.forEach((c, k) => {
    assert.deepEqual(cpp[k].f, c.f || [], c.name);
    if (!c.f) return;
    assert.deepEqual(cpp[k].costo, [meshCost(c.f, c.sx * c.sy), c.m ? meshCost(c.m, c.sx * c.sy) : 0], c.name);
    if (c.f[0] > 1) varios++;
  });
  assert.ok(varios > 40, `${varios} con más de un polígono de ${cases.length}`);
});
test('cubre todo lo que se pinta, sin salir de la caja y sin pintar dos veces', () => {
  for (const c of cases) {
    if (!c.f) { assert.ok(!c.px.some((v, i) => (c.bpp === 4 ? i % 4 === 3 : true) && v > 1), c.name); continue; }
    const P = polys(c.f);
    for (const p of P) for (const [u, v] of p) assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1, c.name);
    // cada celda con algo (4 texels con el filtro) tiene que tener sus cuatro esquinas, el centro y los medios en algún polígono
    const al = (x, y) => (x < 0 || y < 0 || x >= c.w || y >= c.h ? 0 : c.px[(y * c.w + x) * c.bpp + (c.bpp === 4 ? 3 : 0)]);
    const paso = Math.max(1, Math.floor((c.w * c.h) / 6000));
    for (let k = 0; k <= c.w * c.h; k += paso) {
      const a = k % (c.w + 1), b = Math.floor(k / (c.w + 1));
      if (b > c.h || !(al(a, b) > 1 || al(a - 1, b) > 1 || al(a, b - 1) > 1 || al(a - 1, b - 1) > 1)) continue;
      const x0 = Math.max(0, a - 0.5), x1 = Math.min(c.w, a + 0.5), y0 = Math.max(0, b - 0.5), y1 = Math.min(c.h, b + 0.5);
      for (const [x, y] of [[(x0 + x1) / 2, (y0 + y1) / 2], [x0 + 1e-3, y0 + 1e-3], [x1 - 1e-3, y0 + 1e-3], [x0 + 1e-3, y1 - 1e-3], [x1 - 1e-3, y1 - 1e-3]]) {
        assert.ok(P.some((p) => dentro(p, x, y, c.w, c.h, 1e-6)), `${c.name}: sin cubrir ${x},${y}`);
        assert.ok(P.filter((p) => dentro(p, x, y, c.w, c.h, -1e-4)).length < 2, `${c.name}: dos veces ${x},${y}`);
      }
    }
  }
});
test('solo queda si es más barata que la de siempre', () => {
  let si = 0;
  for (const c of cases) {
    if (!c.m) continue;
    const f = fineMeshOf(c.px, c.w, c.h, c.bpp, c.sx, c.sy, c.m);
    if (f) { si++; assert.ok(meshCost(f, c.sx * c.sy) + 500 < meshCost(c.m, c.sx * c.sy), c.name); }
  }
  assert.ok(si > 20, `${si}`);
});
