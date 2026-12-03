// Color y contraste.
import { isPoly, inside } from './shapes.js';
import { kidsOf, roots } from './tree.js';

export const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const rgba = (h, a) => {
  const [r, g, b] = rgb(h);
  return `rgba(${r},${g},${b},${a})`;
};
export const hexOf = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const lerp = (a, b, t) => a + (b - a) * t;
export const mixHex = (a, b, t) => {
  const x = rgb(a);
  const y = rgb(b);
  return hexOf(x.map((v, i) => lerp(v, y[i], t)));
};
export const lum = (h) => {
  const c = rgb(h).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const ratio = (a, b) => {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

// color resuelto de un estilo de texto extra
export const tsColor = (t, s) => (t.color === 'text' ? s.text : t.color === 'accent' ? s.accent : t.color);

// Cuánto cubre un elemento el punto (x, y), en fracciones de su referencia. Igual que el renderer.
export function layerAlpha(l, x, y) {
  const sf = l.soft;
  if (isPoly(l.shape)) {
    // triángulo, estrella…: sólido dentro; afuera, la transición se aproxima por la distancia a la caja
    if (inside(l, x, y)) return 1;
    if (!sf) return 0;
    const d = Math.max(Math.abs(x - l.x) - l.w / 2, Math.abs(y - l.y) - l.h / 2, 0);
    return Math.max(0, 1 - d / sf) * 0.5;
  }
  if (l.shape === 'circle') {
    // óvalo: la transición crece en proporción a cada radio
    const rx = l.w / 2;
    const ry = l.h / 2;
    const rm = (rx + ry) / 2;
    const de = Math.hypot((x - l.x) / rx, (y - l.y) / ry);
    return de <= 1 ? 1 : sf > 0 ? Math.max(0, 1 - (de - 1) / (sf / rm)) : 0;
  }
  const f = (d) => (d <= 0 ? 1 : sf > 0 ? Math.max(0, 1 - d / sf) : 0);
  return f(Math.abs(x - l.x) - l.w / 2) * f(Math.abs(y - l.y) - l.h / 2);
}

// Color del post en un punto, mezclando solo las figuras de Post. Lo que está dentro de otro elemento cuenta
// solo dentro de su núcleo (en coordenadas de ese contenedor); lo que está dentro de un campo de texto no cuenta.
const MAT = [47, 95, 79];
// `space`: 'post', o 'tabs' para la barra de pestañas de un perfil.
export function bgAt(s, x, y, space = 'post') {
  let c = MAT;
  const walk = (list, px, py) => {
    for (const l of list) {
      if (l.kind === 'fig') {
        const a = layerAlpha(l, px, py);
        if (a > 0) {
          const k = rgb(l.color);
          c = c.map((v, i) => v * (1 - a) + k[i] * a);
        }
      }
      if (l.kind === 'group' || (l.kind !== 'text' && inside(l, px, py))) {
        const ks = kidsOf(s, l);
        if (ks.length) walk(ks, (px - l.x + l.w / 2) / l.w, (py - l.y + l.h / 2) / l.h);
      }
    }
  };
  walk(roots(s, space), x, y);
  return c;
}
export const bgHex = (s, x = 0.5, y = 0.5, space = 'post') => hexOf(bgAt(s, x, y, space));

// contraste del peor punto de la zona donde va el texto
export function ratioOn(col, s) {
  let m = 99;
  for (let y = 0.2; y < 0.92; y += 0.1) {
    for (let x = 0.08; x < 0.95; x += 0.12) {
      const r = ratio(col, bgHex(s, x, y));
      if (r < m) m = r;
    }
  }
  return m;
}

// El peor contraste del texto del post, contando los estilos de texto que se usan.
export function postContrast(s, runs) {
  const used = new Set(runs.map((r) => r.s));
  let r = ratioOn(s.text, s);
  for (const t of s.textStyles) if (used.has(t.id)) r = Math.min(r, ratioOn(tsColor(t, s), s));
  return r;
}

// ---------- perfil (docs/editor-de-perfil.md) ----------
// Automático: blanco o casi negro, el que más contraste dé.
export const INK = '#16161a';
export const autoOn = (bg) => (ratio('#ffffff', bg) >= ratio(INK, bg) ? '#ffffff' : INK);
export const refColor = (v, s) => (v === 'accent' ? s.accent : v === 'text' ? s.text : v);

// Botón Seguir: `on` = "Siguiendo", que se ve al revés (Contorno; o relleno, si la forma ya es Contorno).
export function followLook(s, on = false) {
  const color = refColor(s.followColor, s);
  const outline = (s.followShape === 'outline') !== on;
  return { outline, color, radius: s.followShape === 'rect' ? 8 : 22, text: outline ? color : s.followText === 'auto' ? autoOn(color) : s.followText };
}

// Colores de la barra de pestañas: el indicador, el rótulo elegido y los demás (que se dibujan al 72%).
export function tabColors(s) {
  const mark = refColor(s.tabMarkColor, s);
  const on = s.tabOn !== 'auto' ? s.tabOn : s.tabMark === 'fill' ? autoOn(mark) : s.tabMark === 'none' ? mark : s.text;
  return { mark, on, off: refColor(s.tabOff, s) };
}

// El peor contraste de un perfil: la bio y el nombre sobre la tarjeta, los rótulos sobre las pestañas (el elegido sobre
// el indicador, si es Relleno) y el texto del botón Seguir sobre su color (o sobre la tarjeta, si es Contorno).
export function profileContrast(s, bio = []) {
  let r = postContrast(s, [...bio, { t: '', s: s.nameTs }]);
  const c = tabColors(s);
  const xs = [0.125, 0.375, 0.625, 0.875];
  for (const x of xs) {
    const bg = bgHex(s, x, 0.5, 'tabs');
    r = Math.min(r, ratio(mixHex(bg, c.off, 0.72), bg), ratio(c.on, s.tabMark === 'fill' ? c.mark : bg));
  }
  const f = followLook(s);
  if (!f.outline) return Math.min(r, ratio(f.text, f.color));
  const [x, y] = s.layout === 'center' ? [0.5, 0.88] : [0.85, 0.2];
  return Math.min(r, ratio(f.color, bgHex(s, x, y)));
}

export function contrastLabel(r) {
  return r >= 7 ? 'Se lee perfecto.' : r >= 4.5 ? 'Se lee bien.' : r >= 3 ? 'Justo: alcanza para letra grande.' : 'Cuesta leerlo.';
}
export const contrastDot = (r) => (r >= 4.5 ? '#22a356' : r >= 3 ? '#e0a100' : '#e0442b');
