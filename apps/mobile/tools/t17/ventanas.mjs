// Decimoséptima prueba, paso 1: qué ventanas dibujan mientras se desliza. De una traza de Perfetto (.pftrace), sin
// trace_processor: los cuadros de cada capa de cualquier proceso (FrameTimeline, ActualSurfaceFrameStart) y los que compuso
// SurfaceFlinger (ActualDisplayFrameStart). Y, de dos `dumpsys gpu --gpuwork`, el trabajo de la GPU de cada uid.
//   node tools/t17/ventanas.mjs <traza.pftrace> [gpuwork.txt]
import { readFileSync } from 'node:fs';
import { fields, msg } from '../t3/ftl.mjs';

// gpu_id, uid, activo (ns) e inactivo (ns), por fila; se suman las GPU de un mismo uid
export function gpuWork(t) {
  const o = {};
  for (const l of String(t).split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(l);
    if (m) o[m[2]] = (o[m[2]] || 0) + +m[3];
  }
  return o;
}
export function ventanas(file, g0 = '', g1 = '', ms = 0) {
  const b = readFileSync(file);
  const n = new Map(); // capa -> { pid, n, t0, t1 }
  let disp = 0, a = null, z = null;
  for (const [f, w, r] of fields(b, 0, b.length)) {
    if (f !== 1 || w !== 2) continue;
    let ts = null, ev = null;
    for (const [pf, pw, pv] of fields(b, r[0], r[1])) {
      if (pf === 8 && pw === 0) ts = Number(pv);
      else if (pf === 76 && pw === 2) ev = pv;
    }
    if (!ev || ts == null) continue;
    for (const [ef, ew, er] of fields(b, ev[0], ev[1])) {
      if (ew !== 2 || (ef !== 2 && ef !== 4)) continue;
      a = a == null ? ts : Math.min(a, ts);
      z = z == null ? ts : Math.max(z, ts);
      if (ef === 2) { disp++; continue; }
      const m = msg(b, er);
      const layer = m[5] ? b.toString('utf8', m[5][0], m[5][1]) : '?';
      const x = n.get(layer) || { pid: m[4], n: 0 };
      x.n++;
      n.set(layer, x);
    }
  }
  const secs = a == null ? 0 : (z - a) / 1e9;
  const capas = [...n].map(([capa, x]) => ({ capa, pid: x.pid, n: x.n, porS: secs ? +(x.n / secs).toFixed(1) : null })).sort((p, q) => q.n - p.n);
  const A = gpuWork(g0), B = gpuWork(g1);
  const uids = Object.keys(B).map((u) => ({ uid: +u, pct: ms ? +((100 * (B[u] - (A[u] || 0))) / 1e6 / ms).toFixed(1) : null })).filter((x) => x.pct > 0.1).sort((p, q) => q.pct - p.pct);
  return { secs: +secs.toFixed(2), pantalla: disp, pantallaPorS: secs ? +(disp / secs).toFixed(1) : null, capas, gpuPorUid: uids };
}
if (process.argv[1] && process.argv[1].endsWith('ventanas.mjs')) {
  const [g0, rest] = process.argv[3] ? readFileSync(process.argv[3], 'utf8').split(/\n===== /) : ['', ''];
  const m = /^(\d+) ms =====\n([\s\S]*)$/.exec(rest || '');
  console.log(JSON.stringify(ventanas(process.argv[2], g0, m ? m[2] : '', m ? +m[1] : 0), null, 1));
}
