// Decimotercera prueba, el orden por la hora de llegada (docs/tecnologia.md, "El orden, por la hora de llegada"; opción
// armhora). Solo cuentas, sin Skia: la curva de un lanzamiento de Android y a qué hora el scroll pasa por un lugar.

// la curva de OverScroller (la posición, de 0 a 1, según el tiempo, de 0 a 1), con sus mismas constantes
const NB = 100;
const INFLEXION = 0.35;
const P1 = 0.5 * INFLEXION;
const P2 = 1 - (1 - INFLEXION);
const DEC = Math.log(0.78) / Math.log(0.9);
const POS = (() => {
  const out = new Array(NB + 1);
  let lo = 0;
  for (let i = 0; i < NB; i++) {
    const al = i / NB;
    let hi = 1;
    let x = 0;
    let co = 0;
    for (let n = 0; n < 60; n++) {
      x = lo + (hi - lo) / 2;
      co = 3 * x * (1 - x);
      const tx = co * ((1 - x) * P1 + x * P2) + x * x * x;
      if (Math.abs(tx - al) < 1e-5) break;
      if (tx > al) hi = x; else lo = x;
    }
    out[i] = co * ((1 - x) * 0.5 + x) + x * x * x;
  }
  out[NB] = 1;
  return out;
})();
export function splinePos(u) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  const k = Math.floor(u * NB);
  return POS[k] + (POS[k + 1] - POS[k]) * (u * NB - k);
}
// el tiempo (0 a 1) en que la curva llega a una posición (0 a 1)
export function splineTime(p) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let lo = 0;
  let hi = NB;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (POS[m] <= p) lo = m; else hi = m; }
  return (lo + (p - POS[lo]) / (POS[hi] - POS[lo] || 1)) / NB;
}
// cuánto recorre (px) y cuánto dura (ms) un lanzamiento a v px/s, con la fricción por defecto; ppi: densidad × 160
export function flingCurve(v, ppi) {
  const fr = 0.015 * 9.80665 * 39.37 * ppi * 0.84;
  const l = Math.log((INFLEXION * v) / fr);
  return { dist: fr * Math.exp((DEC / (DEC - 1)) * l), ms: 1000 * Math.exp(l / (DEC - 1)) };
}

// Un movimiento: { dir, stop, at(y) }. at: en cuántos ms, desde ahora, el scroll llega a y (0 si ya lo pasó; Infinity si no
// llega). stop: dónde frena (null: no se sabe).
// Un lanzamiento: empezó en y0, recorre dist (dp, con signo) en ms; stop: dónde frena (dist recortado al contenido); y: el
// scroll de ahora, que dice por dónde va la curva
export function flingMotion({ y0, dist, ms, stop }, y) {
  const dir = dist >= 0 ? 1 : -1;
  const T = (q) => splineTime((q - y0) / dist) * ms;
  const t0 = dist ? T(y) : ms;
  return { dir, stop, at: (q) => ((q - y) * dir <= 0 ? 0 : (q - stop) * dir > 0.5 ? Infinity : Math.max(0, T(q) - t0)) };
}
// Un arrastre, a la velocidad del dedo (dp por ms, con signo); lim: hasta dónde se puede deslizar
export function dragMotion(v, y, lim) {
  const dir = v >= 0 ? 1 : -1;
  return { dir, stop: null, at: (q) => ((q - y) * dir <= 0 ? 0 : q > lim || q < 0 ? Infinity : (q - y) / v) };
}
// cuándo entra y cuándo sale un post que ocupa [a, b], en ms desde ahora (out negativo: ya pasó)
export function passOf([a, b], y, vh, M) {
  const inY = M.dir > 0 ? a - vh : b;
  const outY = M.dir > 0 ? b : a - vh;
  if ((outY - y) * M.dir <= 0) return { in: 0, out: -1 };
  return { in: M.at(inY), out: M.at(outY) };
}
