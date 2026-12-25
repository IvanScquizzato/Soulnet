// Barridos de la decimocuarta prueba: hasta cuántos elementos por post se cumple cada criterio, buscando por bisección.
// Sin celular ni archivos (los pone run3.mjs), para poder probarlo: medir(n, k) da los valores de una corrida.
//   { ui, drop, dropS, dropF, nd, ndF, gone, crash }
//   drop: el de los barridos anteriores (hilo, al deslizar); dropS y dropF: en la pantalla, al deslizar y en los
//   lanzamientos; nd y ndF: lo más que se vio un post sin su borrador (ms); gone: desapariciones
export const med = (L) => { const v = L.filter((x) => typeof x === 'number' && !Number.isNaN(x)).sort((a, b) => a - b); return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : null; };

// cuadro: el criterio de siempre, para comparar con las pruebas anteriores. todo: además, lo que pide la decimocuarta.
export function juzgar(v) {
  if (v.crash) return { colapso: `se cerró: ${v.crash}`, cuadro: false, todo: false };
  const colapso = v.ui < 30 ? 'menos de 30 fps' : Math.max(v.nd, v.ndF) > 10000 ? 'un post más de 10 s sin su borrador' : null;
  const cuadro = !colapso && v.drop < 5;
  return { colapso, cuadro, todo: cuadro && v.dropS < 5 && v.dropF < 5 && v.nd <= 100 && v.ndF <= 100 && !v.gone };
}
// cerca del límite, para un lado o para el otro: se mide dos veces más y vale la mediana (la regla de la prueba)
export const dudoso = (v) => {
  if (v.crash || v.ui < 27) return false;
  if (v.ui < 33) return true;
  const D = [v.drop, v.dropS, v.dropF], N = [v.nd, v.ndF];
  if (D.some((x) => x >= 15) || N.some((x) => x > 1000)) return false; // (ya no cumple, por mucho)
  return D.some((x) => x >= 3.5 && x < 10) || N.some((x) => x > 50 && x <= 300);
};
export function mediana(L) {
  const C = L.filter((v) => v.crash);
  if (C.length * 2 > L.length) return C[0];
  const V = L.filter((v) => !v.crash);
  const o = {};
  for (const k of ['ui', 'drop', 'dropS', 'dropF', 'nd', 'ndF']) o[k] = med(V.map((v) => v[k]));
  o.gone = V.reduce((s, v) => s + (v.gone || 0), 0); // (una desaparición en cualquiera ya no cumple)
  return o;
}

export async function barrido(medir, { max = 640, aviso = () => {} } = {}) {
  const P = new Map();
  const punto = async (n) => {
    if (P.has(n)) return P.get(n);
    const L = [await medir(n, 1)];
    if (dudoso(L[0])) for (const k of [2, 3]) L.push(await medir(n, k));
    const v = L.length > 1 ? mediana(L) : L[0];
    const p = { n, corridas: L.length, v, ...juzgar(v) };
    P.set(n, p);
    aviso(p);
    return p;
  };
  for (let n = 5; n <= max; n *= 2) if ((await punto(n)).colapso) break;
  if (!P.get(5).todo) for (const n of [4, 3, 2, 1]) if ((await punto(n)).todo) break;
  // [el mayor que cumple, el menor que no]; null: ninguno cumple, o ninguno deja de cumplir hasta max
  const limite = async (ok) => {
    const X = () => [...P.values()].sort((a, b) => a.n - b.n);
    const no = X().find((p) => !ok(p));
    let hi = no ? no.n : null;
    const si = X().filter((p) => ok(p) && (hi == null || p.n < hi)).pop();
    let lo = si ? si.n : null;
    while (lo != null && hi != null && hi - lo > 1 && hi > lo * 1.1) {
      const mid = Math.min(hi - 1, Math.max(lo + 1, Math.round(Math.sqrt(lo * hi))));
      if (ok(await punto(mid))) lo = mid; else hi = mid;
    }
    return [lo, hi];
  };
  const cuadro = await limite((p) => p.cuadro);
  const todo = await limite((p) => p.todo);
  const colapso = await limite((p) => !p.colapso);
  return { cuadro, todo, colapso, puntos: [...P.values()].sort((a, b) => a.n - b.n) };
}
