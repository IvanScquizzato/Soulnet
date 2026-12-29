// Decimoséptima prueba: lo que se saca del registro por cuadro (<id>.scroll.csv, <id>.still-N.csv).
import { existsSync, readFileSync } from 'node:fs';

const TRAMO = 24;
const media = (L) => (L.length ? L.reduce((a, b) => a + b, 0) / L.length : null);
const pct = (L, p) => { if (!L.length) return null; const S = [...L].sort((a, b) => a - b); return S[Math.min(S.length - 1, Math.floor(p * S.length))]; };

export function leer(texto) {
  const L = texto.trim().split('\n');
  const H = L.shift().split(',');
  return L.map((l) => { const v = l.split(','); const o = {}; H.forEach((h, k) => { o[h] = h === 'ritmos' ? v[k] : +v[k]; }); return o; });
}
// Lo que sobra: el tiempo medio entre cuadros menos la GPU media, solo en los tramos de 24 cuadros con la GPU media por
// encima de lo que dura un cuadro. Con la hora en que se mostró cada uno si está; si no, con la del cuadro
export function sobra(R, hz) {
  const per = 1000 / hz;
  const pres = R.filter((r) => r.pres > 0).length > 0.8 * R.length;
  const T = (r) => (pres ? r.pres : r.vsync) / 1e6;
  const S = [];
  for (let k = 0; k + TRAMO < R.length; k += TRAMO) {
    const W = R.slice(k, k + TRAMO);
    if (W.some((r) => !(r.gpu >= 0)) || !(T(R[k]) > 0) || !(T(R[k + TRAMO]) > 0)) continue;
    const g = media(W.map((r) => r.gpu));
    if (g <= per) continue;
    const dt = (T(R[k + TRAMO]) - T(R[k])) / TRAMO;
    if (dt <= 0 || dt > 100) continue;
    S.push(dt - g);
  }
  return { tramos: S.length, ms: S.length ? media(S) : null };
}
export function resumen(R, hz) {
  const G = R.filter((r) => r.gpu >= 0);
  const M = G.filter((r) => r.morph === 1);
  const de = (L, k) => media(L.map((r) => r[k]).filter((x) => x != null && !Number.isNaN(x)));
  const A = G.filter((r) => r.pasos_hechos > 0);
  const D = [];
  for (let k = 1; k < R.length; k++) { const d = (R[k].pres - R[k - 1].pres) / 1e6; if (R[k].pres > 0 && R[k - 1].pres > 0 && d > 0 && d < 100) D.push(d); }
  const per = 1000 / hz;
  return {
    n: R.length, hzReal: D.length ? 1000 / pct(D, 0.5) : null,
    gpu: de(G, 'gpu'), suave: de(G, 'g_suave'), cpu: de(G, 'cpu'),
    morphN: M.length, gpuM: de(M, 'gpu'), suaveM: de(M, 'g_suave'),
    vivas: de(M, 'f_vivas'), desenf: de(M, 'f_desenf'), pasos: de(M, 'f_pasos'),
    // (con la feed quieta: en qué parte de los cuadros se desenfocó algo)
    conDesenf: R.length ? (100 * R.filter((r) => r.f_desenf > 0).length) / R.length : null,
    // los cuadros que arman pasos: su GPU, contra la de los 5 de cada lado que no arman, y la CPU de armarlos
    arma: {
      n: A.length, pasos: R.reduce((a, r) => a + (r.pasos_hechos || 0), 0), gpu: de(A, 'gpu'), p95: pct(A.map((r) => r.gpu), 0.95), suave: de(A, 'g_suave'),
      cerca: (() => { const s = new Set(); R.forEach((r, k) => { if (r.pasos_hechos > 0) for (let q = Math.max(0, k - 5); q < Math.min(R.length, k + 6); q++) if (!(R[q].pasos_hechos > 0) && R[q].gpu >= 0) s.add(q); }); return media([...s].map((q) => R[q].gpu)); })(),
      sobrePer: A.length ? (100 * A.filter((r) => r.gpu > per).length) / A.length : null, ms: de(A, 'ms_pasos'), msMax: A.length ? Math.max(...A.map((r) => r.ms_pasos)) : null,
    },
    sobra: sobra(R, hz),
  };
}
export const cuadros = (file, hz) => { if (!existsSync(file)) return null; const R = leer(readFileSync(file, 'utf8')); return R.length < 10 ? null : resumen(R, hz); };
