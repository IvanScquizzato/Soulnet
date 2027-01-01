// Decimosexta prueba: las mallas de una caja. Lo que calculó C++ (Skia.Feed.meshCmp) contra mesh.js (tiene que dar exactamente
// lo mismo) y lo que tienen que cumplir: la reducida contiene a la de siempre, tiene 3 lados o más y no se sale de la caja, y la
// interior cae entera sobre píxeles opacos. La usan check14.js (en el celular, todas las cajas) y tools/t16/core.test.mjs.
import { meshOf, meshReduce, coreOf, fineMesh } from './mesh.js';

export const THS = [250, 1000, 4000];
const same = (a, b) => a.length === b.length && a.every((x, k) => x === b[k]);
export function polys(m) {
  const out = [];
  let o = 1;
  for (let b = 0; b < m[0]; b++) { const n = m[o]; out.push(Array.from({ length: n }, (_, i) => [m[o + 1 + 2 * i], m[o + 2 + 2 * i]])); o += 1 + 2 * n; }
  return { polys: out, end: o };
}
// ¿el polígono convexo P contiene al punto? (eps en fracciones de la caja)
const inside = (P, q, eps) => {
  let s = 0;
  for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length]; s += A[0] * B[1] - B[0] * A[1]; }
  const g = s > 0 ? 1 : -1;
  for (let i = 0; i < P.length; i++) {
    const A = P[i], B = P[(i + 1) % P.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (L > 1e-12 && (g * ((B[0] - A[0]) * (q[1] - A[1]) - (B[1] - A[1]) * (q[0] - A[0]))) / L < -eps) return false;
  }
  return true;
};
export function contains(big, small, eps = 1e-7) {
  const A = polys(big).polys, B = polys(small).polys;
  return A.length === B.length && B.every((p, k) => A[k].length >= 3 && p.every((q) => inside(A[k], q, eps))) && A.every((p) => p.every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1));
}
// C: { m, r250, r1000, r4000, c, px } de C++ (opaco: los puntos de la malla interior sobre un píxel que no lo es, que cuenta C++
// con otra cuenta). minA: el de C++ (CORE_MIN)
export function checkMesh(C, w, h, bpp, sx, sy, minA = 1000) {
  const bad = [];
  const m = meshOf(C.px, w, h, bpp, false);
  if (!m) return { bad: C.m ? ['la de siempre'] : [], lados: 0, red: [0, 0, 0], core: 0, rect: 0 };
  if (!C.m || !same(m, C.m)) return { bad: ['la de siempre'], lados: 0, red: [0, 0, 0], core: 0, rect: 0 };
  const lados = polys(m).polys.reduce((a, p) => a + p.length, 0);
  const red = THS.map((th) => {
    const r = meshReduce([...m], sx, sy, th), c = C['r' + th];
    if (!same(r, c)) bad.push(`reducida ${th}: distinta`);
    if (!contains(c, m)) bad.push(`reducida ${th}: no contiene`);
    return polys(c).polys.reduce((a, p) => a + p.length, 0);
  });
  if (!(red[0] >= red[1] && red[1] >= red[2] && lados >= red[0])) bad.push('más lados con más umbral');
  const k = coreOf(C.px, w, h, bpp, sx, sy, minA);
  if (!same(k, C.c)) bad.push('interior: distinta');
  if (C.opaco) bad.push(`interior: ${C.opaco} puntos sobre un píxel no opaco`);
  // (decimoctava prueba) la malla fina
  if (C.f !== undefined) { const f = fineMesh(C.px, w, h, bpp, sx, sy); if (!same(f || [], C.f || [])) bad.push('fina: distinta'); }
  return { bad, lados, red, core: C.c.length && C.c[0] === -2 ? 1 : 0, rect: C.c.includes(-3) ? 1 : 0 };
}
