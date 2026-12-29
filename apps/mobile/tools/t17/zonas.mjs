// Decimoséptima prueba, paso 0: la diferencia entre dos capturas, aparte en las zonas desenfocadas que se transforman (los
// rectángulos de sus figuras, en px, con el margen de la baja resolución) y afuera. La zona que da la app no sirve acá: con
// vlow es el tramo entero, casi siempre toda la pantalla.
const MARGEN = 10;
export function zonas(A, B, W, H, rects) {
  const m = new Uint8Array(W * H);
  for (const [x0, y0, x1, y1] of rects)
    for (let y = Math.max(0, Math.floor(y0) - MARGEN); y < Math.min(H, Math.ceil(y1) + MARGEN); y++) m.fill(1, y * W + Math.max(0, Math.min(W, Math.floor(x0) - MARGEN)), y * W + Math.max(0, Math.min(W, Math.ceil(x1) + MARGEN)));
  const o = { zona: 0, suma: 0, max: 0, distintos: 0, fuera: 0, fueraMax: 0, mas1: 0, mas3: 0 };
  for (let i = 0; i < W * H; i++) {
    const p = 4 * i, r = Math.abs(A[p] - B[p]), g = Math.abs(A[p + 1] - B[p + 1]), b = Math.abs(A[p + 2] - B[p + 2]), d = Math.max(r, g, b);
    if (d > 1) o.mas1++;
    if (d > 3) o.mas3++;
    if (m[i]) { o.zona++; o.suma += d; o.max = Math.max(o.max, d); if (d) o.distintos++; } else if (d) { o.fuera++; o.fueraMax = Math.max(o.fueraMax, d); }
  }
  return { zonaPct: (100 * o.zona) / (W * H), media: o.zona ? o.suma / o.zona : 0, max: o.max, distintosPct: o.zona ? (100 * o.distintos) / o.zona : 0, fuera: o.fuera, fueraMax: o.fueraMax, px: W * H, mas1: o.mas1, mas3: o.mas3 };
}
