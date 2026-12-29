// Figuras del Fondo con transición: un polígono desenfocado.
// Lo que está desenfocado no tiene detalles más finos que su desenfoque, así que se calcula en una grilla gruesa (PER
// puntos por cada desvío) y el navegador agranda el lienzo. A la vista es igual que desenfocarlo a tamaño real (el error es
// de alrededor de un nivel de color), pero cuesta lo mismo con una figura chica que con una del tamaño de la ventana. Un
// `filter: blur()` que cambia en cada cuadro tiene que desenfocar cada píxel, y con esos radios no llega a 60 por segundo.
// El cálculo es propio (no el de shadowBlur, que cada navegador aproxima a su manera): se ve igual en todos.
import { rgb } from '@soulnet/model/color';

const PER = 2.5;
const R = 8; // hasta dónde llega el desenfoque, en puntos (algo más de 3 desvíos)
const CELLS = 60000; // con más puntos que estos (un desenfoque de pocos px en algo muy grande) conviene el del navegador
const STEP = 16; // el lienzo crece de a tantos puntos: cambiarle el tamaño en cada cuadro es caro

// pesos del desenfoque (simétricos). La cobertura de cada punto ya promedia su celda: se descuenta ese desvío (1/12)
const K = (() => {
  const v = PER * PER - 1 / 12;
  const w = Array.from({ length: R + 1 }, (_, i) => Math.exp((-i * i) / (2 * v)));
  const t = w.reduce((a, b, i) => a + (i ? 2 * b : b), 0);
  return w.map((x) => x / t);
})();

let A = new Float32Array(0);
let B = A;
const same = (a, b) => a && a.length === b.length && a.every((v, i) => v === b[i]);

// La parte del lado (x0, y0)-(x1, y1) en cada celda: al sumar una fila de izquierda a derecha queda cuánto la cubre el
// polígono. Lo que cae a la izquierda de la grilla cuenta en la primera columna, y lo de la derecha, en la última.
function side(a, W, H, x0, y0, x1, y1) {
  if (y0 === y1) return;
  const dir = y0 < y1 ? 1 : -1;
  if (dir < 0) [x0, y0, x1, y1] = [x1, y1, x0, y0];
  const dx = (x1 - x0) / (y1 - y0);
  const top = Math.max(0, y0);
  const end = Math.min(H, y1);
  const lim = W - 1.001;
  for (let j = Math.floor(top); j < end; j++) {
    const ya = Math.max(top, j);
    const yb = Math.min(end, j + 1);
    const d = (yb - ya) * dir;
    let xa = Math.min(lim, Math.max(0, x0 + (ya - y0) * dx));
    let xb = Math.min(lim, Math.max(0, x0 + (yb - y0) * dx));
    if (xa > xb) [xa, xb] = [xb, xa];
    const i0 = Math.floor(xa);
    const i1 = Math.floor(xb);
    const row = j * W;
    if (i0 === i1) {
      const m = (xa + xb) / 2 - i0;
      a[row + i0] += d * (1 - m);
      a[row + i0 + 1] += d * m;
    } else {
      // el lado cruza varias columnas en esta fila: lo que le toca a cada una, por diferencia de áreas
      const s = 1 / (xb - xa);
      let prev = 0;
      for (let i = i0; i <= i1; i++) {
        // cuánto de la celda i queda a la derecha del lado: entera por donde el lado ya pasó, y en parte por donde la cruza
        const l = Math.max(xa, i);
        const r = Math.min(xb, i + 1);
        const c = (l - xa + (r - l) * (i + 1 - (l + r) / 2)) * s;
        a[row + i] += d * (c - prev);
        prev = c;
      }
      a[row + i1 + 1] += d * (1 - prev);
    }
  }
}

// Dónde va la grilla: { q: px por punto, x, y: su esquina (px), W, H: puntos }, o null si conviene el desenfoque del navegador.
// l: la forma intermedia (feed.js), en una caja de RW × RH px. blur: el desvío (px). vis: lo que se ve de esa caja
// ({ x0, y0, x1, y1 }, px) o null (todo): lo de afuera no se calcula.
export function softGrid(l, RW, RH, blur, vis) {
  const q = blur / PER;
  const w = (l.w + l.soft) * RW;
  const h = (l.h + l.soft) * RH;
  const r = blur * 3;
  let x0 = l.x * RW - w / 2 - r;
  let y0 = l.y * RH - h / 2 - r;
  let x1 = x0 + w + 2 * r;
  let y1 = y0 + h + 2 * r;
  if (vis) {
    // (un punto más por lado: el borde del lienzo queda afuera de lo que se ve)
    x0 = Math.max(x0, vis.x0 - q);
    y0 = Math.max(y0, vis.y0 - q);
    x1 = Math.min(x1, vis.x1 + q);
    y1 = Math.min(y1, vis.y1 + q);
  }
  const n = (v) => Math.max(0, Math.ceil(v / q / STEP) * STEP);
  const W = n(x1 - x0);
  const H = n(y1 - y0);
  return W * H > CELLS ? null : { q, x: x0, y: y0, W, H };
}

// Una figura en su propio lienzo, puesto en su lugar.
export function paintSoft(cv, l, RW, RH, g) {
  const st = cv.style;
  st.display = g.W && g.H ? '' : 'none';
  if (st.display) return;
  st.left = `${g.x.toFixed(2)}px`;
  st.top = `${g.y.toFixed(2)}px`;
  st.width = `${(g.W * g.q).toFixed(2)}px`;
  st.height = `${(g.H * g.q).toFixed(2)}px`;
  softImage(cv, l, RW, RH, g);
}

// La figura calculada en su grilla, en un lienzo de W × H.
function softImage(cv, l, RW, RH, g) {
  const key = [l.pts, l.color, l.x, l.y, l.w, l.h, l.soft, RW, RH, g.x, g.y, g.W, g.H];
  if (same(cv.key, key)) return;
  cv.key = key;
  const { q, W, H } = g;
  // la grilla, con lugar alrededor para lo que se desenfoca hacia adentro
  const w = W + 2 * R;
  const h = H + 2 * R;
  const n = w * h;
  if (A.length < n) { A = new Float32Array(n); B = new Float32Array(n); } else A.fill(0, 0, n);
  const bw = ((l.w + l.soft) * RW) / q;
  const bh = ((l.h + l.soft) * RH) / q;
  const bx = (l.x * RW - g.x) / q + R - bw / 2;
  const by = (l.y * RH - g.y) / q + R - bh / 2;
  const p = l.pts;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    side(A, w, h, bx + a[0] * bw, by + a[1] * bh, bx + b[0] * bw, by + b[1] * bh);
  }
  for (let j = 0; j < h; j++) {
    let s = 0;
    for (let i = j * w, e = i + w; i < e; i++) { s += A[i]; A[i] = Math.min(1, Math.abs(s)); }
  }
  // de costado y después de arriba abajo
  for (let j = 0; j < h; j++) {
    for (let i = j * w + R, e = i + W; i < e; i++) {
      let s = A[i] * K[0];
      for (let k = 1; k <= R; k++) s += (A[i - k] + A[i + k]) * K[k];
      B[i] = s;
    }
  }
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; cv.img = null; }
  const c = cv.getContext('2d');
  const img = cv.img || (cv.img = c.createImageData(W, H));
  const px = new Uint32Array(img.data.buffer);
  const [cr, cg, cb] = rgb(l.color);
  const col = (cb << 16) | (cg << 8) | cr;
  for (let j = 0; j < H; j++) {
    for (let i = (j + R) * w + R, e = i + W, o = j * W; i < e; i++, o++) {
      let s = B[i] * K[0];
      for (let k = 1, d = w; k <= R; k++, d += w) s += (B[i - d] + B[i + d]) * K[k];
      px[o] = ((s * 255 + 0.5) << 24) | col;
    }
  }
  c.putImageData(img, 0, 0);
}
