// Mallas ajustadas (docs/tecnologia.md, "Pintar solo donde hay algo"): en lugar del rectángulo de la caja, uno o varios
// polígonos convexos que rodean lo que no es transparente (alfa mayor que 1/255). Uno por franja de filas con algo,
// separadas por filas vacías (así un texto de varias líneas va con un polígono por línea, sin el espacio entre ellas).
// Cada polígono: la intersección de 16 semiplanos (cada 22,5°) que tocan lo que hay en la franja: entre 8 y 16 vértices.
// Formato (Float32Array): [nPolígonos, n1, u, v, u, v, …, n2, …], con (u, v) en fracciones de la caja (sin girar).
// px: los píxeles de la caja tal como están en la página (rw × rh; girada 90° si rot), bpp 1 (un canal) o 4 (RGBA).

const DIRS = 16;
const MAXBANDS = 6;

// las 16 direcciones (también las usa armnat en C++: ver Skia.Feed.meshDirs)
export function meshDirs() {
  'worklet';
  const cs = [];
  const sn = [];
  for (let j = 0; j < DIRS; j++) { const a = (2 * Math.PI * j) / DIRS; cs.push(Math.cos(a)); sn.push(Math.sin(a)); }
  return { cs, sn };
}

export function meshOf(px, rw, rh, bpp, rot) {
  'worklet';
  // extremos de cada fila (en las coordenadas de la caja guardada)
  const L = new Int32Array(rh);
  const R = new Int32Array(rh);
  const off = bpp === 4 ? 3 : 0;
  for (let y = 0; y < rh; y++) {
    const row = y * rw * bpp + off;
    let l = -1;
    for (let x = 0; x < rw; x++) if (px[row + x * bpp] > 1) { l = x; break; }
    L[y] = l;
    if (l < 0) { R[y] = -1; continue; }
    let r = l;
    for (let x = rw - 1; x > l; x--) if (px[row + x * bpp] > 1) { r = x; break; }
    R[y] = r;
  }
  // franjas de filas con algo (separadas por 3 filas vacías o más)
  const bands = [];
  let y0 = -1;
  let gap = 0;
  for (let y = 0; y <= rh; y++) {
    const has = y < rh && L[y] >= 0;
    if (has) {
      if (y0 < 0) y0 = y;
      gap = 0;
    } else if (y0 >= 0) {
      gap++;
      if (gap >= 3 || y === rh) { bands.push([y0, y - gap + 1]); y0 = -1; gap = 0; }
    }
  }
  if (!bands.length) return null;
  // muchas franjas: se juntan las más cercanas
  while (bands.length > MAXBANDS) {
    let bi = 0;
    let bg = Infinity;
    for (let i = 0; i + 1 < bands.length; i++) { const g = bands[i + 1][0] - bands[i][1]; if (g < bg) { bg = g; bi = i; } }
    bands.splice(bi, 2, [bands[bi][0], bands[bi + 1][1]]);
  }
  const out = [bands.length];
  const { cs, sn } = meshDirs();
  // (la caja sin girar mide w × h; guardada girada, rw = h y rh = w)
  const w = rot ? rh : rw;
  const h = rot ? rw : rh;
  for (let b = 0; b < bands.length; b++) {
    const d = new Float64Array(DIRS).fill(-Infinity);
    for (let y = bands[b][0]; y < bands[b][1]; y++) {
      if (L[y] < 0) continue;
      // las 4 esquinas de los píxeles de los extremos (con medio píxel de margen por el filtrado)
      const xs0 = L[y] - 0.5;
      const xs1 = R[y] + 1.5;
      const ya = y - 0.5;
      const yb = y + 1.5;
      for (let j = 0; j < DIRS; j++) {
        const c = cs[j];
        const s = sn[j];
        const xm = c >= 0 ? xs1 : xs0;
        const ym = s >= 0 ? yb : ya;
        const v = xm * c + ym * s;
        if (v > d[j]) d[j] = v;
      }
    }
    // vértices: intersección de cada par de semiplanos seguidos
    const pts = [];
    for (let j = 0; j < DIRS; j++) {
      const k = (j + 1) % DIRS;
      const det = cs[j] * sn[k] - sn[j] * cs[k];
      let x = (d[j] * sn[k] - sn[j] * d[k]) / det;
      let y = (cs[j] * d[k] - d[j] * cs[k]) / det;
      x = x < 0 ? 0 : x > rw ? rw : x;
      y = y < 0 ? 0 : y > rh ? rh : y;
      const n = pts.length;
      if (n && Math.abs(pts[n - 2] - x) < 0.25 && Math.abs(pts[n - 1] - y) < 0.25) continue;
      pts.push(x, y);
    }
    if (pts.length > 2 && Math.abs(pts[0] - pts[pts.length - 2]) < 0.25 && Math.abs(pts[1] - pts[pts.length - 1]) < 0.25) pts.length -= 2;
    out.push(pts.length / 2);
    for (let i = 0; i < pts.length; i += 2) {
      // a fracciones de la caja sin girar (girada: x = by, y = rw − bx)
      const bx = pts[i];
      const by = pts[i + 1];
      if (rot) out.push(by / w, (rw - bx) / h);
      else out.push(bx / w, by / h);
    }
  }
  return out;
}

// área de los polígonos (en fracciones de la caja): para saber cuánto se ahorra
export function meshArea(m) {
  'worklet';
  if (!m) return 1;
  let a = 0;
  let o = 1;
  for (let p = 0; p < m[0]; p++) {
    const n = m[o];
    o++;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      a += m[o + 2 * i] * m[o + 2 * j + 1] - m[o + 2 * j] * m[o + 2 * i + 1];
    }
    o += 2 * n;
  }
  return Math.abs(a) / 2;
}

// ---------- (octava prueba) ----------
// vmesh2, mallas más ajustadas al armar: en lugar de un polígono convexo por franja, uno que sigue lo que no es
// transparente en una grilla de 8 px, simplificado a 64 vértices como mucho por franja. Va como rects apilados (cada uno
// un polígono de 4 vértices del formato de siempre), que juntos forman ese polígono no convexo y no se superponen. Una
// franja por renglón en los textos (las franjas se separan por filas vacías, como en meshOf, hasta 24).
const MAXBANDS2 = 24;
const CELL = 8;
const MAXR = 16;
export function meshOf2(px, rw, rh, bpp, rot) {
  'worklet';
  const L = new Int32Array(rh);
  const R = new Int32Array(rh);
  const off = bpp === 4 ? 3 : 0;
  for (let y = 0; y < rh; y++) {
    const row = y * rw * bpp + off;
    let l = -1;
    for (let x = 0; x < rw; x++) if (px[row + x * bpp] > 1) { l = x; break; }
    L[y] = l;
    if (l < 0) { R[y] = -1; continue; }
    let r = l;
    for (let x = rw - 1; x > l; x--) if (px[row + x * bpp] > 1) { r = x; break; }
    R[y] = r;
  }
  const bands = [];
  let y0 = -1;
  let gap = 0;
  for (let y = 0; y <= rh; y++) {
    const has = y < rh && L[y] >= 0;
    if (has) {
      if (y0 < 0) y0 = y;
      gap = 0;
    } else if (y0 >= 0) {
      gap++;
      if (gap >= 3 || y === rh) { bands.push([y0, y - gap + 1]); y0 = -1; gap = 0; }
    }
  }
  if (!bands.length) return null;
  while (bands.length > MAXBANDS2) {
    let bi = 0;
    let bg = Infinity;
    for (let i = 0; i + 1 < bands.length; i++) { const g = bands[i + 1][0] - bands[i][1]; if (g < bg) { bg = g; bi = i; } }
    bands.splice(bi, 2, [bands[bi][0], bands[bi + 1][1]]);
  }
  const w = rot ? rh : rw;
  const h = rot ? rw : rh;
  const out = [0];
  // un rect en las coordenadas de la caja guardada, a fracciones de la caja sin girar (4 vértices)
  const put = (x0, y0q, x1, y1q) => {
    out[0]++;
    out.push(4);
    const cs = [[x0, y0q], [x1, y0q], [x1, y1q], [x0, y1q]];
    for (const [bx, by] of cs) {
      if (rot) out.push(by / w, (rw - bx) / h);
      else out.push(bx / w, by / h);
    }
  };
  for (let b = 0; b < bands.length; b++) {
    const [b0, b1] = bands[b];
    // las filas de celdas: el ancho de lo que hay en ellas y en las 2 filas de al lado (por el filtrado)
    const rows = [];
    for (let y = b0; y < b1; y += CELL) {
      const e = Math.min(b1, y + CELL);
      let l = Infinity;
      let r = -Infinity;
      for (let q = Math.max(b0, y - 2); q < Math.min(b1, e + 2); q++) if (L[q] >= 0) { if (L[q] < l) l = L[q]; if (R[q] > r) r = R[q]; }
      rows.push({ y0: y, y1: e, l, r });
    }
    // se juntan las filas seguidas que menos área suman, hasta MAXR
    while (rows.length > MAXR) {
      let bi = 0;
      let bc = Infinity;
      for (let i = 0; i + 1 < rows.length; i++) {
        const a = rows[i];
        const c = rows[i + 1];
        const l = Math.min(a.l, c.l);
        const r = Math.max(a.r, c.r);
        const wa = (x) => (x.r >= x.l ? x.r - x.l + 2 : 0) * (x.y1 - x.y0);
        const cost = (r >= l ? r - l + 2 : 0) * (c.y1 - a.y0) - wa(a) - wa(c);
        if (cost < bc) { bc = cost; bi = i; }
      }
      const a = rows[bi];
      const c = rows[bi + 1];
      rows.splice(bi, 2, { y0: a.y0, y1: c.y1, l: Math.min(a.l, c.l), r: Math.max(a.r, c.r) });
    }
    for (let i = 0; i < rows.length; i++) {
      const q = rows[i];
      if (!(q.r >= q.l)) continue;
      // (medio píxel de margen a los costados, como meshOf; arriba y abajo solo en los bordes de la franja)
      const top = i === 0 ? Math.max(0, q.y0 - 0.5) : q.y0;
      const bot = i === rows.length - 1 ? Math.min(rh, q.y1 + 1.5) : q.y1;
      put(Math.max(0, q.l - 0.5), top, Math.min(rw, q.r + 1.5), bot);
    }
  }
  return out[0] ? out : null;
}

// vocc: el primer polígono de cands (en las coordenadas del elemento) que cae entero sobre píxeles opacos (alfa 255),
// con 1,5 texels de margen por el filtrado; en fracciones de la caja
export function occOf(px, rw, rh, bpp, rot, cands, lx, ly, lw, lh, w, h) {
  'worklet';
  const off = bpp === 4 ? 3 : 0;
  const kx = w / lw;
  const ky = h / lh;
  const M = 1.5;
  for (let c = 0; c < cands.length; c++) {
    const P = cands[c];
    const n = P.length / 2;
    if (n < 3) continue;
    const U = new Float64Array(n);
    const V = new Float64Array(n);
    let v0 = Infinity;
    let v1 = -Infinity;
    for (let i = 0; i < n; i++) {
      U[i] = (P[2 * i] - lx) * kx;
      V[i] = (P[2 * i + 1] - ly) * ky;
      if (V[i] < v0) v0 = V[i];
      if (V[i] > v1) v1 = V[i];
    }
    let ok = v0 - M >= 0 && v1 + M <= h;
    for (let y = Math.floor(v0 - M); ok && y < Math.ceil(v1 + M); y++) {
      // (el ancho del polígono en la franja [y - M, y + 1 + M])
      const ya = y - M;
      const yb = y + 1 + M;
      let xa = Infinity;
      let xb = -Infinity;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const pi = V[i] >= ya && V[i] <= yb;
        if (pi) { if (U[i] < xa) xa = U[i]; if (U[i] > xb) xb = U[i]; }
        for (const yy of [ya, yb]) {
          if ((V[i] - yy) * (V[j] - yy) < 0) {
            const x = U[i] + ((U[j] - U[i]) * (yy - V[i])) / (V[j] - V[i]);
            if (x < xa) xa = x;
            if (x > xb) xb = x;
          }
        }
      }
      if (xa > xb) continue;
      const x0 = Math.floor(xa - M);
      const x1 = Math.ceil(xb + M);
      if (x0 < 0 || x1 > w) { ok = false; break; }
      for (let x = x0; x < x1; x++) {
        const sx = rot ? rw - 1 - y : x;
        const sy = rot ? x : y;
        if (px[(sy * rw + sx) * bpp + off] < 255) { ok = false; break; }
      }
    }
    if (!ok) continue;
    const o = [];
    for (let i = 0; i < n; i++) o.push((P[2 * i] - lx) / lw, (P[2 * i + 1] - ly) / lh);
    return o;
  }
  return null;
}
