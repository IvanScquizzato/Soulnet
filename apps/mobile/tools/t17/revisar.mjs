// Decimoséptima prueba, revisión de los datos crudos (sin celular): node tools/t17/revisar.mjs
import { readFileSync, existsSync } from 'node:fs';
import { leer } from './cuadros.mjs';
const D = new URL('../../results/t17/', import.meta.url);
const rd = (id) => { const f = new URL(`${id}.scroll.csv`, D); return existsSync(f) ? leer(readFileSync(f, 'utf8')) : null; };
const m = (L) => (L.length ? L.reduce((a, b) => a + b, 0) / L.length : NaN);
const q = (L, p) => { const S = [...L].sort((a, b) => a - b); return S[Math.min(S.length - 1, Math.floor(p * S.length))]; };
const f = (x, n = 2) => (Number.isFinite(x) ? x.toFixed(n) : '-');
const P = ['g_sub', 'g_suave', 'g_baja', 'g_capas', 'g_princ'];
console.log('1. los cuadros que arman pasos contra los de al lado (5 de cada lado): GPU por pasada y cuadros perdidos (el siguiente llega más de 1,5 cuadros después)');
for (const [id, hz] of [['t17-extrema-dos-2-1', 120], ['t17-extrema-dos-2-2', 120], ['t17-extrema-dos-2-3', 120], ['t17-varios-dos-2-1', 120], ['t17-extrema-dos.rec-3-120', 120], ['t17-varios-dos.rec-3-120', 120], ['t17-extrema-dos.rec-3-90', 90], ['t17-varios-dos.rec-3-90', 90]]) {
  const R = rd(id); if (!R) continue; const per = 1000 / hz;
  const per1 = (k) => k + 1 < R.length && R[k + 1].pres > 0 && R[k].pres > 0 && (R[k + 1].pres - R[k].pres) / 1e6 > 1.5 * per;
  const A = [], C = new Set(); R.forEach((r, k) => { if (r.pasos_hechos > 0) { A.push(k); for (let z = Math.max(0, k - 5); z < Math.min(R.length, k + 6); z++) if (!(R[z].pasos_hechos > 0)) C.add(z); } });
  const B = [...C]; const d = P.map((p) => `${p.slice(2)} ${f(m(A.map((k) => R[k][p])) - m(B.map((k) => R[k][p])))}`);
  console.log(' ', id, `arman ${A.length}, GPU +${f(m(A.map((k) => R[k].gpu)) - m(B.map((k) => R[k].gpu)))}:`, d.join(', '), `| up_kb ${f(m(A.map((k) => R[k].up_kb)), 0)} / ${f(m(B.map((k) => R[k].up_kb)), 0)}`, `| pierden ${f(100 * m(A.map(per1).map(Number)), 1)} % / ${f(100 * m(B.map(per1).map(Number)), 1)} %`);
}
console.log('2. los picos: GPU p95 y p99 y peor hueco entre cuadros, base contra pasos');
for (const id of ['extrema-base-2-1', 'extrema-dos-2-1', 'extrema-base-2-2', 'extrema-dos-2-2', 'extrema-base-2-3', 'extrema-dos-2-3', 'varios-base-2-1', 'varios-dos-2-1']) {
  const R = rd(`t17-${id}`); const G = R.map((r) => r.gpu).filter((x) => x >= 0); const H = R.slice(1).map((r, k) => (r.pres - R[k].pres) / 1e6).filter((x) => x > 0 && x < 500);
  console.log(' ', id, `p50 ${f(q(G, 0.5))} p95 ${f(q(G, 0.95))} p99 ${f(q(G, 0.99))} | huecos p99 ${f(q(H, 0.99), 1)} máx ${f(Math.max(...H), 1)} | más de 30 ms: ${H.filter((x) => x > 30).length}`);
}
console.log('3. lo que sobra por tramo, ordenado');
for (const id of ['extrema-base-1-1', 'extrema-rec-1-1', 'extrema-rec-1-2', 'varios-rec-1-1', 'extrema-rec-traza', 'extrema-dos.rec-3-120', 'varios-dos.rec-3-120']) {
  const R = rd(`t17-${id}`), S = [];
  for (let k = 0; k + 24 < R.length; k += 24) { const g = m(R.slice(k, k + 24).map((r) => r.gpu)); const dt = (R[k + 24].pres - R[k].pres) / 24e6; if (g > 1000 / 120 && dt > 0 && dt < 100) S.push([dt - g, k]); }
  const V = S.map((x) => x[0]); console.log(' ', id, `n ${V.length} media ${f(m(V))} mediana ${f(q(V, 0.5))} p10 ${f(q(V, 0.1))} p90 ${f(q(V, 0.9))} | primera mitad ${f(m(S.filter((x) => x[1] < R.length / 2).map((x) => x[0])))} segunda ${f(m(S.filter((x) => x[1] >= R.length / 2).map((x) => x[0])))}`);
}
