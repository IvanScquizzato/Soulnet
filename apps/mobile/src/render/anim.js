// Animaciones de los elementos: la misma cuenta que apps/web/src/render/anim.js (animOut), como worklet.
// Cada animación da una fase v (en ciclos): con tiempo, t / duración; con scroll, p × ciclos / 2; con los dos, la suma.
// sets: [{ list, p, w }] (w: peso, para mezclar dos durante la transformación del Fondo)
// spin y rainbow se mezclan como direcciones (no se multiplica el ángulo acumulado por el peso: daba decenas de vueltas
// en un tramo corto de scroll). Igual que la web.
export function animOut(sets, t) {
  'worklet';
  const o = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, op: 1, hue: 0 };
  let rx = 0;
  let ry = 0;
  let hx = 0;
  let hy = 0;
  for (let s = 0; s < sets.length; s++) {
    const { list, p, w } = sets[s];
    let turns = 0;
    let hueTurns = 0;
    for (let i = 0; list && i < list.length; i++) {
      const a = list[i];
      const v = (a.by === 'scroll' ? 0 : t / a.per) + (a.by === 'time' ? 0 : (p * a.cyc) / 2);
      const S = Math.sin(2 * Math.PI * v);
      const C = Math.cos(2 * Math.PI * v);
      const m = a.amt * w;
      switch (a.fx) {
        case 'float': o.dy -= S * m * 0.15; break;
        case 'sway': o.dx += S * m * 0.15; break;
        case 'orbit': o.dx += S * m * 0.12; o.dy -= (1 - C) * m * 0.12; break;
        case 'pulse': { const k = 1 + S * m * 0.3; o.sx *= k; o.sy *= k; break; }
        case 'stretch': o.sx *= 1 + S * m * 0.3; o.sy *= 1 - S * m * 0.3; break;
        case 'rock': o.rot += S * m * 30; break;
        case 'spin': turns += v; break;
        case 'blink': o.op *= 1 - (m * (1 - C)) / 2; break;
        case 'rainbow': hueTurns += v; break;
        default: break;
      }
    }
    rx += w * Math.cos(2 * Math.PI * turns);
    ry += w * Math.sin(2 * Math.PI * turns);
    hx += w * Math.cos(2 * Math.PI * hueTurns);
    hy += w * Math.sin(2 * Math.PI * hueTurns);
  }
  if (ry || rx < 0) o.rot += (Math.atan2(ry, rx) * 180) / Math.PI;
  if (hy || hx < 0) o.hue += ((Math.atan2(hy, hx) * 180) / Math.PI + 360) % 360;
  return o;
}

// la matriz de hue-rotate de CSS (filter: hue-rotate), 4 × 5 para Skia
export function hueMatrix(deg) {
  'worklet';
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0, 0,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0, 0,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

// avance del scroll de un post: −1 entrando por abajo, 0 al centro, 1 saliendo por arriba
export function slotP(scrollY, vh, top, h) {
  'worklet';
  const v = (scrollY + vh / 2 - (top + h / 2)) / (vh / 2 + h / 2);
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

const smooth = (t) => {
  'worklet';
  return t * t * (3 - 2 * t);
};
// enfoque: cuánto se ve lo que está a una distancia `d` del centro (feed.js, focusOf)
export function focusOf(d) {
  'worklet';
  const k = (d - 0.15) / 0.45;
  return 1 - 0.75 * smooth(k < 0 ? 0 : k > 1 ? 1 : k);
}

// Qué Fondo se ve y cuánto pesa cada post (FeedView.jsx, paint): quieto mientras el centro de la pantalla está sobre un post,
// y se transforma de uno al siguiente entre los dos. rs: [{ t, b }] de cada post en el contenido (px). c: el centro (px).
// Devuelve { i, j, t }: se ve el Fondo de i transformándose en el de j con avance t (j = -1: solo el de i).
export function fondoAt(rs, c, vh) {
  'worklet';
  const n = rs.length;
  for (let i = 0; i < n - 1; i++) {
    const mi = Math.min(0.12 * vh, (rs[i].b - rs[i].t) * 0.25);
    const mj = Math.min(0.12 * vh, (rs[i + 1].b - rs[i + 1].t) * 0.25);
    const a = rs[i].b - mi;
    const b = rs[i + 1].t + mj;
    if (c <= a) return { i, j: -1, t: 0 };
    if (c < b) return { i, j: i + 1, t: smooth((c - a) / (b - a)) };
  }
  return { i: n - 1, j: -1, t: 0 };
}
