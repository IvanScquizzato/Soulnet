// Duodécima prueba, verificación de las uniones: ¿las diferencias entre dos capturas forman una línea recta?
//   node tools/t12/lineas.mjs <a.png> <b.png>
// Los píxeles que difieren en más de `min` niveles, contra todas las rectas (Hough: 1° y 2 px). Una unión que se ve deja una
// recta larga y casi llena: se da por línea si algún tramo de 64 px tiene al menos el 70 % de sus píxeles distintos y los
// que están a 3 px de cada lado, menos de la mitad que eso (si no, es una zona y no una línea).
import { readFileSync } from 'node:fs';
export async function lineas(a, b, min = 1) {
  const { PNG } = await import('pngjs');
  const A = PNG.sync.read(readFileSync(a)), B = PNG.sync.read(readFileSync(b));
  const { width: W, height: H } = A;
  const D = new Uint8Array(W * H);
  const P = [];
  let max = 0, n = 0, n1 = 0, n3 = 0;
  for (let i = 0; i < W * H; i++) {
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(A.data[4 * i + c] - B.data[4 * i + c]));
    if (d) n++;
    if (d > 1) n1++;
    if (d > 3) n3++;
    if (d > max) max = d;
    if (d >= min) { D[i] = 1; P.push(i); }
  }
  const at = (x, y) => { const X = Math.round(x), Y = Math.round(y); return X >= 0 && Y >= 0 && X < W && Y < H && D[Y * W + X]; };
  const found = [];
  if (P.length) {
    const step = Math.max(1, Math.ceil(P.length / 60000));
    const R = Math.ceil(Math.hypot(W, H) / 2) + 2;
    const acc = Array.from({ length: 180 }, () => new Uint32Array(2 * R + 1));
    const cs = [], sn = [];
    for (let t = 0; t < 180; t++) { cs.push(Math.cos((t * Math.PI) / 180)); sn.push(Math.sin((t * Math.PI) / 180)); }
    for (let k = 0; k < P.length; k += step) { const x = P[k] % W, y = (P[k] / W) | 0; for (let t = 0; t < 180; t++) acc[t][Math.round((x * cs[t] + y * sn[t]) / 2) + R]++; }
    const C = [];
    for (let t = 0; t < 180; t++) for (let r = 0; r <= 2 * R; r++) if (acc[t][r] * step >= 45) C.push([acc[t][r], t, (r - R) * 2]);
    C.sort((x, y) => y[0] - x[0]);
    for (const [, t0, r0] of C.slice(0, 400)) {
      let best = null;
      // (afinado: medio grado y medio píxel)
      for (let dt = -0.5; dt <= 0.5; dt += 0.25) for (let dr = -1.5; dr <= 1.5; dr += 0.5) {
        const th = ((t0 + dt) * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th), r = r0 + dr;
        const L = Math.hypot(W, H);
        let run = [], on = 0;
        for (let u = -L; u < L; u++) {
          const x = r * c - u * s, y = r * s + u * c;
          if (x < 0 || y < 0 || x >= W || y >= H) { run = []; on = 0; continue; }
          const v = at(x, y) ? 1 : 0;
          run.push([v, x, y]); on += v;
          if (run.length > 64) on -= run.shift()[0];
          if (run.length === 64 && on >= 45 && (!best || on > best.on)) {
            let s1 = 0, s2 = 0;
            for (const q of run) { s1 += at(q[1] + 3 * c, q[2] + 3 * s) ? 1 : 0; s2 += at(q[1] - 3 * c, q[2] - 3 * s) ? 1 : 0; }
            if (s1 < on / 2 && s2 < on / 2) best = { on, t: t0 + dt, r, x: Math.round(run[32][1]), y: Math.round(run[32][2]) };
          }
        }
      }
      if (best && !found.some((f) => Math.hypot(f.x - best.x, f.y - best.y) < 40)) found.push(best);
      if (found.length >= 10) break;
    }
  }
  return { distintos: n, mas1: n1, mas3: n3, pct: +((100 * n) / (W * H)).toFixed(3), max, lineas: found };
}
if (process.argv[1] && process.argv[1].endsWith('lineas.mjs')) console.log(JSON.stringify({ f: process.argv[3].split(/[\\/]/).pop(), ...(await lineas(process.argv[2], process.argv[3], +(process.argv[4] || 1))) }));
