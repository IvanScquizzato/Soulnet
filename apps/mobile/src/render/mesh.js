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

// ---------- (decimosexta prueba) ----------
// vmesh3, mallas con los lados justos: un lado se queda solo si ahorra más píxeles de los que cuesta. Se saca, de a uno, el
// lado que menos área suma al sacarlo (se prolongan los dos vecinos hasta que se cruzan), mientras esa área no pase de `th`
// (px de la pantalla). Mínimo, 3 lados. m: la malla de meshOf; sx, sy: los px de la pantalla que mide la caja, sin animar.
// El cruce tiene que caer adentro de la caja (afuera, la textura es de otra) y, con varias franjas, antes de la mitad del
// espacio con la de al lado: si no, lo de una franja se dibujaría dos veces.
export function meshReduce(m, sx, sy, th) {
  'worklet';
  if (!m || !(th > 0)) return m;
  const np = m[0];
  const K = sx * sy;
  const lo = [];
  const hi = [];
  let o = 1;
  for (let b = 0; b < np; b++) {
    const n = m[o];
    let a = Infinity;
    let c = -Infinity;
    for (let i = 0; i < n; i++) { const v = m[o + 2 + 2 * i]; if (v < a) a = v; if (v > c) c = v; }
    lo.push(a);
    hi.push(c);
    o += 1 + 2 * n;
  }
  const out = [np];
  o = 1;
  for (let b = 0; b < np; b++) {
    let n = m[o];
    const X = [];
    const Y = [];
    for (let i = 0; i < n; i++) { X.push(m[o + 1 + 2 * i]); Y.push(m[o + 2 + 2 * i]); }
    o += 1 + 2 * n;
    const y0 = b > 0 ? (hi[b - 1] + lo[b]) / 2 : 0;
    const y1 = b + 1 < np ? (hi[b] + lo[b + 1]) / 2 : 1;
    while (n > 3) {
      let best = Infinity;
      let bi = -1;
      let bx = 0;
      let by = 0;
      for (let i = 0; i < n; i++) {
        const ia = (i + n - 1) % n;
        const ic = (i + 1) % n;
        const id = (i + 2) % n;
        // el lado de b a c; los vecinos, de a a b y de d a c, prolongados
        const rx = X[i] - X[ia];
        const ry = Y[i] - Y[ia];
        const qx = X[ic] - X[id];
        const qy = Y[ic] - Y[id];
        const ex = X[ic] - X[i];
        const ey = Y[ic] - Y[i];
        const d1 = rx * qy;
        const d2 = ry * qx;
        const det = d1 - d2;
        if (Math.abs(det) < 1e-12) continue;
        const t1 = ex * qy;
        const t2 = ey * qx;
        const t = (t1 - t2) / det;
        const s1 = ex * ry;
        const s2 = ey * rx;
        const s = (s1 - s2) / det;
        if (!(t >= 0) || !(s >= 0)) continue;
        const tx = rx * t;
        const ty = ry * t;
        const px = X[i] + tx;
        const py = Y[i] + ty;
        if (px < 0 || px > 1 || py < y0 || py > y1) continue;
        const a1 = tx * ey;
        const a2 = ty * ex;
        // (para adentro, en un vértice que quedó apenas cóncavo al acotarlo a la caja: no, porque sacaría área)
        if (a1 - a2 < -1e-12) continue;
        const ar = (Math.abs(a1 - a2) / 2) * K;
        if (ar < best) { best = ar; bi = i; bx = px; by = py; }
      }
      if (bi < 0 || !(best <= th)) break;
      const ic = (bi + 1) % n;
      X[bi] = bx;
      Y[bi] = by;
      X.splice(ic, 1);
      Y.splice(ic, 1);
      n--;
    }
    out.push(n);
    for (let i = 0; i < n; i++) out.push(X[i], Y[i]);
  }
  return out;
}

// vnucleo, la malla interior: solo píxeles del todo opacos (alfa 254 o más)
const CDIRS = 128;
const CV = 16;
export function coreDirs() {
  'worklet';
  const cs = [];
  const sn = [];
  for (let j = 0; j < CDIRS; j++) { const a = (2 * Math.PI * j) / CDIRS; cs.push(Math.cos(a)); sn.push(Math.sin(a)); }
  return { cs, sn };
}
// ¿Todos los píxeles que toca el filtrado de un triángulo (x, y en píxeles) son opacos?
function solidTri(px, w, h, bpp, off, x0, y0, x1, y1, x2, y2) {
  'worklet';
  const X = [x0, x1, x2];
  const Y = [y0, y1, y2];
  const v0 = Math.min(y0, y1, y2);
  const v1 = Math.max(y0, y1, y2);
  const r0 = Math.floor(v0 - 0.5);
  const r1 = Math.ceil(v1 + 0.5);
  if (r0 < 0 || r1 > h) return false;
  for (let y = r0; y < r1; y++) {
    const ya = y - 0.5;
    const yb = y + 1.5;
    let xa = Infinity;
    let xb = -Infinity;
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if (Y[i] >= ya && Y[i] <= yb) { if (X[i] < xa) xa = X[i]; if (X[i] > xb) xb = X[i]; }
      for (let k = 0; k < 2; k++) {
        const yy = k ? yb : ya;
        const q1 = Y[i] - yy;
        const q2 = Y[j] - yy;
        if (q1 * q2 < 0) {
          const num = (X[j] - X[i]) * (yy - Y[i]);
          const x = X[i] + num / (Y[j] - Y[i]);
          if (x < xa) xa = x;
          if (x > xb) xb = x;
        }
      }
    }
    if (xa > xb) continue;
    const c0 = Math.floor(xa - 0.5);
    const c1 = Math.ceil(xb + 0.5);
    if (c0 < 0 || c1 > w) return false;
    for (let x = c0; x < c1; x++) if (px[(y * w + x) * bpp + off] < 254) return false;
  }
  return true;
}
function solidRect(px, w, h, bpp, off, x0, y0, x1, y1) {
  'worklet';
  const c0 = Math.floor(x0 - 0.5);
  const c1 = Math.ceil(x1 + 0.5);
  const r0 = Math.floor(y0 - 0.5);
  const r1 = Math.ceil(y1 + 0.5);
  if (c0 < 0 || r0 < 0 || c1 > w || r1 > h) return false;
  // (primero el borde, que casi siempre es lo que falla)
  for (let x = c0; x < c1; x++) if (px[(r0 * w + x) * bpp + off] < 254 || px[((r1 - 1) * w + x) * bpp + off] < 254) return false;
  for (let y = r0; y < r1; y++) for (let x = c0; x < c1; x++) if (px[(y * w + x) * bpp + off] < 254) return false;
  return true;
}
// La malla interior de una caja (w × h píxeles, sin girar): desde el centro de lo opaco se avanza en 128 direcciones hasta
// donde deja de serlo, menos 1 texel; 16 vértices, cada uno con la distancia más corta de las direcciones de alrededor (4 de
// cada lado). Se comprueba entera; si un píxel no es opaco, se achica un 10 %, hasta 3 veces. minA: lo mínimo que tiene que
// medir (px de la pantalla) para que valga la pena. Además, el rectángulo opaco con el mismo centro (vfondoc).
// Devuelve lo que se agrega al final de la malla: [-2, 16, cu, cv, u, v, … ] y [-3, u0, v0, u1, v1] (cada uno, si lo hay).
export function coreOf(px, w, h, bpp, sx, sy, minA) {
  'worklet';
  const off = bpp === 4 ? 3 : 0;
  let n = 0;
  let mx = 0;
  let my = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (px[(y * w + x) * bpp + off] >= 254) { n++; mx += x; my += y; }
  const out = [];
  if (!n) return out;
  const cx = Math.floor(mx / n) + 0.5;
  const cy = Math.floor(my / n) + 0.5;
  if (px[((cy - 0.5) * w + (cx - 0.5)) * bpp + off] < 254) return out;
  const { cs, sn } = coreDirs();
  const r = [];
  for (let j = 0; j < CDIRS; j++) {
    let t = 0;
    for (;;) {
      const fx = cs[j] * t;
      const fy = sn[j] * t;
      const X = Math.floor(cx + fx);
      const Y = Math.floor(cy + fy);
      if (X < 0 || Y < 0 || X >= w || Y >= h || px[(Y * w + X) * bpp + off] < 254) break;
      t += 0.5;
    }
    r.push(Math.max(0, t - 1));
  }
  const kx = sx / w;
  const ky = sy / h;
  const VX = [];
  const VY = [];
  for (let k = 0; k < CV; k++) {
    let m = Infinity;
    for (let q = -4; q <= 4; q++) { const v = r[(8 * k + q + CDIRS) % CDIRS]; if (v < m) m = v; }
    const vx = cs[8 * k] * m;
    const vy = sn[8 * k] * m;
    VX.push(vx);
    VY.push(vy);
  }
  for (let q = 0; q < 4; q++) {
    let a = 0;
    for (let k = 0; k < CV; k++) { const j = (k + 1) % CV; const p1 = VX[k] * VY[j]; const p2 = VX[j] * VY[k]; a += p1 - p2; }
    if (!((Math.abs(a) / 2) * kx * ky >= minA)) break;
    let ok = true;
    for (let k = 0; ok && k < CV; k++) { const j = (k + 1) % CV; ok = solidTri(px, w, h, bpp, off, cx, cy, cx + VX[k], cy + VY[k], cx + VX[j], cy + VY[j]); }
    if (ok) {
      out.push(-2, CV, cx / w, cy / h);
      for (let k = 0; k < CV; k++) { const X = cx + VX[k]; const Y = cy + VY[k]; out.push(X / w, Y / h); }
      break;
    }
    for (let k = 0; k < CV; k++) { VX[k] *= 0.9; VY[k] *= 0.9; }
  }
  // el rectángulo
  for (let q = 0; q < 26; q++) {
    const g = q * 0.02;
    const f = 1 - g;
    const ra = r[64] * f;
    const rb = r[0] * f;
    const rc = r[96] * f;
    const rd = r[32] * f;
    const x0 = cx - ra;
    const x1 = cx + rb;
    const y0 = cy - rc;
    const y1 = cy + rd;
    if (!((x1 - x0) * (y1 - y0) * kx * ky >= minA)) break;
    if (!solidRect(px, w, h, bpp, off, x0, y0, x1, y1)) continue;
    out.push(-3, x0 / w, y0 / h, x1 / w, y1 / h);
    break;
  }
  return out;
}

// ---------- (decimoctava prueba) ----------
// Las mallas finas: varios polígonos convexos por caja en lugar de uno por renglón, para no pintar lo vacío que hay entre las
// letras, en los huecos de un marco o entre las puntas de una estrella. Es la misma cuenta que native/skia/SpikeMalla18.h (ahí
// está explicada), con las operaciones en el mismo orden para que den exactamente lo mismo. Acá las celdas van en bytes: en C++,
// en números de 64 bits, que solo cambian la velocidad.
const NS_PX = 0.19;
const NS_V = 60;
const PROF = 6;
function halfHull(s) {
  const T = [];
  const V = [];
  const A = [];
  return {
    T, V, A,
    pon(t, v) {
      while (T.length && T[T.length - 1] === t) { if (s * (v - V[V.length - 1]) <= 0) return; T.pop(); V.pop(); A.pop(); }
      for (;;) {
        const n = T.length;
        if (n < 2 || !(s * ((V[n - 1] - V[n - 2]) * (t - T[n - 2]) - (v - V[n - 2]) * (T[n - 1] - T[n - 2])) <= 0)) break;
        T.pop(); V.pop(); A.pop();
      }
      const n = T.length;
      A.push(n ? A[n - 1] + ((t - T[n - 1]) * (v + V[n - 1])) / 2 : 0);
      T.push(t);
      V.push(v);
    },
  };
}
function polyArea(p) {
  let a = 0;
  for (let k = 0; k < p.length; k++) { const u = p[k], v = p[(k + 1) % p.length]; a += u[0] * v[1] - v[0] * u[1]; }
  return Math.abs(a) / 2;
}
// cuánto cuesta dibujar una malla (ns), con S px de la pantalla en toda la caja
export function meshCost(m, S) {
  let c = 0;
  let o = 1;
  for (let q = 0; q < m[0]; q++) {
    const n = m[o++];
    let a = 0;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += m[o + 2 * i] * m[o + 2 * j + 1] - m[o + 2 * j] * m[o + 2 * i + 1]; }
    c += (Math.abs(a) / 2) * S * NS_PX + n * NS_V;
    o += 2 * n;
  }
  return c;
}
// la malla fina, como la de meshOf ([nPolígonos, n, u, v, …]); null si la caja está vacía. sx, sy: los px de la pantalla que
// mide la caja, sin animar
export function fineMesh(px, w, h, bpp, sx, sy) {
  const W = w + 1, H = h + 1, esc = (sx / w) * (sy / h);
  // la celda (a, b) pinta algo si alguno de sus 4 texels tiene alfa de más de 1
  const F = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * bpp + (bpp === 4 ? 3 : 0)] > 1) { const k = y * W + x; F[k] = F[k + 1] = F[k + W] = F[k + W + 1] = 1; }
  // (los cortes se buscan en una grilla 4 veces más gruesa)
  const GW = (W + 3) >> 2, GH = (H + 3) >> 2, G = new Uint8Array(GW * GH);
  for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) if (F[b * W + a]) G[(b >> 2) * GW + (a >> 2)] = 1;
  // el primero y el último prendido de una línea (e: 0 una fila, 1 una columna), entre a y b; -1: ninguno
  const primero = (M, mw, e, u, a, b) => { for (let k = a; k < b; k++) if (M[e ? k * mw + u : u * mw + k]) return k; return -1; };
  const ultimo = (M, mw, e, u, a, b) => { for (let k = b - 1; k >= a; k--) if (M[e ? k * mw + u : u * mw + k]) return k; return -1; };
  const tx = (a) => (a <= 0 ? 0 : a >= W ? W - 1 : a - 0.5);
  const ty = (b) => (b <= 0 ? 0 : b >= H ? H - 1 : b - 0.5);
  // el área de la envolvente de las líneas [u0, k) para cada k; con inv, la de las líneas [k, u1)
  const acumula = (e, u0, u1, v0, v1, inv) => {
    const O = new Float64Array(u1 - u0 + 1), ca = halfHull(1), cb = halfHull(-1);
    let ar = 0;
    for (let z = 0; z < u1 - u0; z++) {
      const u = inv ? u1 - 1 - z : u0 + z, l = primero(G, GW, e, u, v0, v1);
      if (l >= 0) {
        const m = ultimo(G, GW, e, u, v0, v1) + 1, t0 = inv ? -(u + 1) : u, t1 = t0 + 1;
        ca.pon(t0, m); ca.pon(t1, m);
        cb.pon(t0, l); cb.pon(t1, l);
        ar = ca.A[ca.A.length - 1] - cb.A[cb.A.length - 1];
      }
      O[inv ? u - u0 : u - u0 + 1] = ar;
    }
    return O;
  };
  // la envolvente de lo que hay en el nodo, en texels, y cuántas celdas tienen algo
  const envolvente = (n) => {
    const ca = halfHull(1), cb = halfHull(-1);
    let hay = 0;
    for (let b = n.b0; b < n.b1; b++) {
      const l = primero(F, W, 0, b, n.a0, n.a1);
      if (l < 0) continue;
      const m = ultimo(F, W, 0, b, n.a0, n.a1) + 1;
      ca.pon(ty(b), tx(m)); ca.pon(ty(b + 1), tx(m));
      cb.pon(ty(b), tx(l)); cb.pon(ty(b + 1), tx(l));
      for (let a = n.a0; a < n.a1; a++) hay += F[b * W + a];
    }
    const p = ca.T.map((t, k) => [ca.V[k], t]);
    for (let k = cb.T.length - 1; k >= 0; k--) p.push([cb.V[k], cb.T[k]]);
    return { p, hay };
  };
  // menos lados, siempre hacia afuera y sin salir del rectángulo del nodo
  const simplifica = (n, p) => {
    const X0 = tx(n.a0), X1 = tx(n.a1), Y0 = ty(n.b0), Y1 = ty(n.b1), th = NS_V / NS_PX / esc;
    for (let k = 0; k < p.length && p.length > 3;) {
      const m = p.length, a = p[(k + m - 1) % m], b = p[k], c = p[(k + 1) % m];
      if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) < 1e-9) p.splice(k, 1); else k++;
    }
    let q = null;
    const saca = (i) => {
      const m = p.length, a = p[(i + m - 1) % m], b = p[i], c = p[(i + 1) % m], d = p[(i + 2) % m];
      const rx = b[0] - a[0], ry = b[1] - a[1], qx = c[0] - d[0], qy = c[1] - d[1], ex = c[0] - b[0], ey = c[1] - b[1], det = rx * qy - ry * qx;
      if (Math.abs(det) < 1e-12) return Infinity;
      const t = (ex * qy - ey * qx) / det, s = (ex * ry - ey * rx) / det;
      if (!(t >= 0) || !(s >= 0)) return Infinity;
      const x = b[0] + rx * t, y = b[1] + ry * t;
      if (x < X0 - 1e-9 || x > X1 + 1e-9 || y < Y0 - 1e-9 || y > Y1 + 1e-9) return Infinity;
      q = [Math.min(Math.max(x, X0), X1), Math.min(Math.max(y, Y0), Y1)];
      return Math.abs(rx * t * ey - ry * t * ex) / 2;
    };
    for (const lim of [th / 60, th / 20, th / 6]) {
      for (let i = 0; i < p.length && p.length > 8;) {
        if (saca(i) <= lim) { const c = (i + 1) % p.length; p[i] = q; p.splice(c, 1); if (c < i) i--; }
        i++;
      }
    }
    while (p.length > 3) {
      let best = th, bi = p.length, bq = null;
      for (let i = 0; i < p.length; i++) { const a = saca(i); if (a <= best) { best = a; bi = i; bq = q; } }
      if (bi === p.length) break;
      const c = (bi + 1) % p.length;
      p[bi] = bq;
      p.splice(c, 1);
    }
  };
  const costo = (p) => (p.length < 3 ? 0 : polyArea(p) * esc * NS_PX + p.length * NS_V);
  const ajusta = (n) => {
    while (n.b0 < n.b1 && primero(F, W, 0, n.b0, n.a0, n.a1) < 0) n.b0++;
    while (n.b1 > n.b0 && primero(F, W, 0, n.b1 - 1, n.a0, n.a1) < 0) n.b1--;
    if (n.b0 >= n.b1) return false;
    while (primero(F, W, 1, n.a0, n.b0, n.b1) < 0) n.a0++;
    while (primero(F, W, 1, n.a1 - 1, n.b0, n.b1) < 0) n.a1--;
    return true;
  };
  const parte = (a0, a1, b0, b1, prof) => {
    const n = { a0, a1, b0, b1, h: null };
    if (!ajusta(n)) return null;
    const { p, hay } = envolvente(n);
    simplifica(n, p);
    n.p = p;
    n.costo = costo(p);
    if (prof >= PROF) return n;
    if ((polyArea(p) - hay) * esc * NS_PX < 4 * NS_V) return n;
    let best = Infinity, corte = -1, vert = false;
    for (let e = 0; e < 2; e++) {
      const u0 = e ? n.a0 : n.b0, u1 = e ? n.a1 : n.b1, v0 = e ? n.b0 : n.a0, v1 = e ? n.b1 : n.a1, g0 = u0 >> 2, g1 = (u1 + 3) >> 2;
      const P = acumula(e, g0, g1, v0 >> 2, (v1 + 3) >> 2, false), Q = acumula(e, g0, g1, v0 >> 2, (v1 + 3) >> 2, true);
      for (let k = 1; k < g1 - g0; k++) { const s = P[k] + Q[k]; if (s < best) { best = s; corte = (g0 + k) << 2; vert = e === 1; } }
    }
    if (corte < 0) return n;
    const h0 = vert ? parte(n.a0, corte, n.b0, n.b1, prof + 1) : parte(n.a0, n.a1, n.b0, corte, prof + 1);
    const h1 = vert ? parte(corte, n.a1, n.b0, n.b1, prof + 1) : parte(n.a0, n.a1, corte, n.b1, prof + 1);
    const c = (h0 ? h0.costo : 0) + (h1 ? h1.costo : 0);
    if (c < n.costo) { n.h = [h0, h1]; n.costo = c; }
    return n;
  };
  const r = parte(0, W, 0, H, 0);
  if (!r) return null;
  const L = [];
  const hojas = (n) => { if (!n) return; if (!n.h || (!n.h[0] && !n.h[1])) { if (n.p.length >= 3) L.push(n.p); return; } hojas(n.h[0]); hojas(n.h[1]); };
  hojas(r);
  // en un corte, los dos lados llevan los mismos vértices
  const S = L.map((p, q) => {
    const o = [];
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length], vx = a[0] === b[0], hy = a[1] === b[1];
      o.push(a);
      if (vx === hy) return;
      const k = vx ? 1 : 0, t0 = Math.min(a[k], b[k]), t1 = Math.max(a[k], b[k]), m = [];
      L.forEach((z, j) => { if (j !== q) for (const c of z) if (c[1 - k] === a[1 - k] && c[k] > t0 + 1e-6 && c[k] < t1 - 1e-6) m.push(c[k]); });
      const u = [...new Set(m)].sort((x, y) => x - y);
      if (!(b[k] > a[k])) u.reverse();
      for (const t of u) o.push(vx ? [a[0], t] : [t, a[1]]);
    });
    return o;
  });
  // cada abanico arranca en un vértice con lugar a los dos lados, para que no haya triángulos sin área
  const out = [S.length];
  for (const p of S) {
    const n = p.length, cr = (i, j, k) => Math.abs((p[j][0] - p[i][0]) * (p[k][1] - p[i][1]) - (p[k][0] - p[i][0]) * (p[j][1] - p[i][1]));
    let mejor = -1, s = 0;
    if (n >= 4) for (let i = 0; i < n; i++) { const v = Math.min(cr(i, (i + 1) % n, (i + 2) % n), cr(i, (i + n - 1) % n, (i + n - 2) % n)); if (v > mejor * 1.0001 + 1e-9) { mejor = v; s = i; } }
    out.push(n);
    for (let i = 0; i < n; i++) { const c = p[(s + i) % n]; out.push(c[0] / w, c[1] / h); }
  }
  return out;
}
// la que se usa: la fina si ahorra más de medio microsegundo contra m (la de siempre); si no, null
export function fineMeshOf(px, w, h, bpp, sx, sy, m) {
  const f = fineMesh(px, w, h, bpp, sx, sy);
  return f && meshCost(f, sx * sy) + 500 < meshCost(m, sx * sy) ? f : null;
}
