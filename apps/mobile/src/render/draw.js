// Dibujo de un post y del Fondo con Skia, en cada cuadro (worklets: corren en el hilo de UI).
// Lo que no cambia ya viene armado de prep.js; acá solo se aplican las animaciones, el scroll y las opacidades.
import { Skia, BlendMode, ClipOp, PaintStyle, StrokeCap, BlurStyle, FilterMode, MipmapMode } from '@shopify/react-native-skia';
import { animOut, hueMatrix } from './anim.js';

// (novena prueba, arreglo 1) las imágenes de los elementos, suavizadas como en la web: filtrado lineal, y con mipmaps
// cuando se achican (con drawImageRect, Skia usa el píxel más cercano). Como números, para los worklets.
const FM_LIN = FilterMode.Linear;
const MM_LIN = MipmapMode.Linear;

// pinturas de uso: una por nivel, para no crear objetos en cada elemento de cada cuadro
function P(i) {
  'worklet';
  const g = globalThis;
  if (!g.__snp) g.__snp = [];
  let p = g.__snp[i];
  if (!p) { p = Skia.Paint(); g.__snp[i] = p; }
  p.reset();
  p.setAntiAlias(true);
  return p;
}
// (diagnóstico: globalThis.__snNoLayer cambia las capas por save; __snNoBlur saca los desenfoques)
function SL(c, p, b) {
  'worklet';
  if (globalThis.__snNoLayer) c.save();
  else c.saveLayer(p, b);
}
function IF(p, f) {
  'worklet';
  if (!globalThis.__snNoBlur) p.setImageFilter(f);
}
const hueCF = (h) => {
  'worklet';
  return Skia.ColorFilter.MakeMatrix(hueMatrix(h % 360));
};
const isStill = (o) => {
  'worklet';
  return o.dx === 0 && o.dy === 0 && o.rot === 0 && o.sx === 1 && o.sy === 1;
};

// contenido de una textura o una imagen, en su caja (con la esquina en (0, 0))
function content(c, B, pnt) {
  'worklet';
  c.save();
  c.translate(-B.bw / 2, -B.bh / 2);
  if (B.t === 'tex') {
    if (B.shader) {
      pnt.setShader(B.shader);
      c.drawRect(Skia.XYWHRect(0, 0, B.bw, B.bh), pnt);
    }
  } else if (B.img) {
    c.clipRect(Skia.XYWHRect(0, 0, B.bw, B.bh), ClipOp.Intersect, true);
    c.drawImageRectOptions(B.img, Skia.XYWHRect(0, 0, B.img.width(), B.img.height()), B.dst, FM_LIN, MM_LIN, pnt);
  } else {
    // si falta la imagen, un recuadro gris
    pnt.setColor(Skia.Color('rgba(127,127,127,0.35)'));
    c.drawRect(Skia.XYWHRect(0, 0, B.bw, B.bh), pnt);
  }
  c.restore();
}

// El cuerpo de un elemento (sin lo que tiene dentro), centrado en (0, 0). op: opacidad; hue: giro del color.
export function drawBody(c, E, op, hue) {
  'worklet';
  const B = E.body;
  if (!B) return;
  if (B.t === 'text') {
    const layer = op < 0.999 || hue;
    if (layer) {
      const lp = P(1);
      lp.setAlphaf(op);
      if (hue) lp.setColorFilter(hueCF(hue));
      SL(c, lp, E.bounds);
    }
    c.save();
    c.clipRect(B.box, ClipOp.Intersect, true);
    B.para.paint(c, B.px, B.py);
    c.restore();
    if (layer) c.restore();
    return;
  }
  if (B.t === 'fig') {
    const p = P(1);
    if (B.shader) p.setShader(B.shader);
    else p.setColor(Skia.Color(B.color));
    if (op < 0.999) p.setAlphaf(op);
    if (hue) p.setColorFilter(hueCF(hue));
    if (B.mode === 'poly') {
      if (B.blurF) IF(p, B.blurF);
      c.drawPath(B.path, p);
    } else if (B.mode === 'oval' && !B.soft) c.drawPath(B.path, p);
    else c.drawRect(B.box, p);
    return;
  }
  // textura o imagen: el contenido, recortado por la forma o con la máscara de la transición
  const cp = P(2);
  if (B.cf) cp.setColorFilter(hue ? Skia.ColorFilter.MakeCompose(hueCF(hue), B.cf) : B.cf);
  else if (hue) cp.setColorFilter(hueCF(hue));
  if (!B.soft) {
    if (op < 0.999) cp.setAlphaf(op);
    c.save();
    if (B.path) c.clipPath(B.path, ClipOp.Intersect, true);
    content(c, B, cp);
    c.restore();
    return;
  }
  const lp = P(1);
  if (op < 0.999) lp.setAlphaf(op);
  SL(c, lp, E.bounds);
  content(c, B, cp);
  const mp = P(3);
  mp.setBlendMode(BlendMode.DstIn);
  if (B.mode === 'poly') {
    mp.setColor(Skia.Color('black'));
    IF(mp, B.blurF);
    c.drawPath(B.path, mp);
  } else {
    mp.setShader(B.shader);
    c.drawRect(B.box, mp);
  }
  c.restore();
}

// Un elemento con lo que tiene dentro. t: segundos; p: avance del post. cached: usar las imágenes de la variante B.
export function drawEl(c, E, t, p, cached) {
  'worklet';
  // variante B: un elemento sin nada animado (ni adentro) es una imagen
  if (cached && E.whole && E.whole.img) {
    c.save();
    c.translate(E.cx, E.cy);
    c.drawImageRect(E.whole.img, E.whole.src, E.whole.rect, P(0));
    c.restore();
    return;
  }
  const o = E.anims ? animOut([{ list: E.anims, p, w: 1 }], t) : null;
  c.save();
  c.translate(E.cx, E.cy);
  if (o && !isStill(o)) {
    c.translate(o.dx * E.RW, o.dy * E.RH);
    if (o.rot) c.rotate(o.rot % 360, 0, 0);
    c.scale(o.sx, o.sy);
  }
  const op = o ? o.op : 1;
  const hue = o && o.hue ? o.hue : 0;
  const layer = op < 0.999 && E.kids.length > 0;
  if (layer) {
    const lp = P(0);
    lp.setAlphaf(op);
    SL(c, lp, E.lb || null);
  }
  const bop = layer ? 1 : op;
  if (E.body) {
    if (cached && E.cache && E.cache.img) {
      const ip = P(0);
      if (bop < 0.999) ip.setAlphaf(bop);
      if (hue && E.k !== 'group') ip.setColorFilter(hueCF(hue));
      c.drawImageRect(E.cache.img, E.cache.src, E.cache.rect, ip);
    } else drawBody(c, E, bop, E.k === 'group' ? 0 : hue);
  }
  if (E.kids.length) {
    // lo de adentro: en la caja del núcleo, recortado por su forma (o por sus letras, en un campo de texto)
    const khue = E.k === 'group' ? hue : 0;
    c.save();
    c.translate(-E.w / 2, -E.h / 2);
    if (E.kclip) c.clipPath(E.kclip, ClipOp.Intersect, true);
    const box = Skia.XYWHRect(0, 0, E.w, E.h);
    const letters = E.letters && !globalThis.__snNoLetters; // (diagnóstico: sin máscara de letras)
    if (letters) SL(c, P(0), box);
    if (khue) {
      const hp = P(0);
      hp.setColorFilter(hueCF(khue));
      SL(c, hp, E.klb || null);
    }
    for (let i = 0; i < E.kids.length; i++) drawEl(c, E.kids[i], t, p, cached);
    if (khue) c.restore();
    if (letters) {
      const mp = P(0);
      mp.setBlendMode(BlendMode.DstIn);
      SL(c, mp, box);
      E.letters.para.paint(c, 0, E.letters.y);
      c.restore();
      c.restore();
    }
    c.restore();
  }
  if (layer) c.restore();
  c.restore();
}

// ---------- marco y contenido de la tarjeta ----------
export function drawShadows(c, F) {
  'worklet';
  if (!F.shadows.length) return;
  c.save();
  c.clipRRect(F.card, ClipOp.Difference, true);
  for (let i = 0; i < F.shadows.length; i++) {
    const s = F.shadows[i];
    const p = P(0);
    p.setColor(Skia.Color(s.color));
    if (s.blur > 0) p.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, s.blur, true));
    c.drawRRect(s.rr, p);
  }
  c.restore();
}
export function drawBorder(c, F) {
  'worklet';
  const b = F.border;
  for (let i = 0; i < b.lines.length; i++) {
    const p = P(0);
    p.setStyle(PaintStyle.Stroke);
    p.setColor(Skia.Color(b.color));
    p.setStrokeWidth(b.lines[i].width);
    if (b.dash) p.setPathEffect(Skia.PathEffect.MakeDash(b.dash, 0));
    if (b.round) p.setStrokeCap(StrokeCap.Round);
    c.drawRRect(b.lines[i].rr, p);
  }
}
export function drawContent(c, items) {
  'worklet';
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.t === 'para') it.p.paint(c, it.x, it.y);
    else if (it.t === 'avatar') {
      const p = P(0);
      p.setColor(Skia.Color(it.color));
      c.drawCircle(it.x, it.y, it.r, p);
      it.ini.paint(c, it.ix, it.iy);
    } else if (it.t === 'gallery') {
      c.save();
      c.translate(it.x, it.y);
      if (it.clip) c.clipPath(it.clip, ClipOp.Intersect, true);
      else c.clipRRect(Skia.RRectXY(Skia.XYWHRect(0, 0, it.w, it.h), it.radius, it.radius), ClipOp.Intersect, true);
      if (it.svg) {
        // las fotos de ejemplo son SVG de 400 × 500 (4:5, la misma proporción que la caja)
        c.save();
        c.scale(it.w / 400, it.h / 500);
        c.drawSvg(it.svg, 400, 500);
        c.restore();
      } else if (it.img) c.drawImageRect(it.img, Skia.XYWHRect(0, 0, it.img.width(), it.img.height()), Skia.XYWHRect(0, 0, it.w, it.h), P(0));
      else {
        const p = P(0);
        p.setColor(Skia.Color('rgba(127,127,127,0.35)'));
        c.drawRect(Skia.XYWHRect(0, 0, it.w, it.h), p);
      }
      c.restore();
      if (it.dots === 'dots' && it.n > 1) {
        for (let k = 0; k < it.n; k++) {
          const p = P(0);
          p.setColor(Skia.Color(k === 0 ? it.accent : it.dim));
          c.drawCircle(it.x + it.w / 2 + (k - (it.n - 1) / 2) * 12, it.y + it.h + 8, 3, p);
        }
      }
    }
  }
}

// ---------- el post entero ----------
// Las partes del post en orden de pintado (Post.jsx, PostCard): lo de Alrededor detrás, la sombra, el borde si va
// debajo, los elementos del post (recortados por la tarjeta), el borde si va encima, el contenido, lo de Alrededor delante
// y el borde si va encima de todo. Cada parte es una lista de entradas: un elemento o, en la variante B, una imagen.
function drawEntries(c, list, t, p, cached) {
  'worklet';
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.img) c.drawImageRect(e.img, e.src, e.rect, P(0));
    else if (e.E) drawEl(c, e.E, t, p, cached);
    else if (e.shadows) drawShadows(c, e.F);
    else if (e.border) drawBorder(c, e.F);
    else if (e.content) drawContent(c, e.items);
    else if (e.clip) {
      c.save();
      c.clipRRect(e.clip, ClipOp.Intersect, true);
      drawEntries(c, e.list, t, p, cached);
      c.restore();
    }
  }
}

// ---------- Fondo (feed.js, paintFeedList) ----------

// desenfoque de una figura del Fondo (se guardan por radio, redondeado a 0.5 px, para no crear uno en cada cuadro)
export const fondoBlur = (f, RW, RH) => {
  'worklet';
  return f.k === 'fig' && f.soft > 0.001 ? (f.soft * (RW + RH)) / 8 : 0;
};
// la caja del cuerpo de un elemento del Fondo (con el margen de la transición), en las coordenadas de su contenedor
export const fondoBox = (f, RW, RH) => {
  'worklet';
  const pad = f.k === 'text' ? 0 : f.soft;
  const bw = (f.w + pad) * RW;
  const bh = (f.h + pad) * RH;
  return { x0: f.x * RW - bw / 2, y0: f.y * RH - bh / 2, bw, bh };
};
// el cuerpo (sin lo de adentro) de un elemento del Fondo
export function fondoBody(c, f, bx, bop, hue, blurF) {
  'worklet';
  const x0 = bx.x0;
  const y0 = bx.y0;
  const bw = bx.bw;
  const bh = bx.bh;
  if (f.k === 'text') {
    const lp = P(1);
    const k = f.sizeK || 1;
    const needs = bop < 0.999 || hue;
    if (needs) { lp.setAlphaf(bop); if (hue) lp.setColorFilter(hueCF(hue)); SL(c, lp, Skia.XYWHRect(x0, y0, bw, bh)); }
    c.save();
    c.clipRect(Skia.XYWHRect(x0, y0, bw, bh), ClipOp.Intersect, true);
    c.translate(x0, y0 + (bh - f.para.getHeight() * k) / 2);
    c.scale(k, k);
    f.para.paint(c, 0, 0);
    c.restore();
    if (needs) c.restore();
    return;
  }
  const pts = [];
  for (let k = 0; k < f.pts.length; k++) pts.push({ x: x0 + f.pts[k][0] * bw, y: y0 + f.pts[k][1] * bh });
  const path = Skia.Path.Polygon(pts, true);
  const p = P(1);
  if (bop < 0.999) p.setAlphaf(bop);
  if (hue) p.setColorFilter(hueCF(hue));
  if (f.k === 'fig') {
    p.setColor(Skia.Color(f.color));
    if (bop < 0.999) p.setAlphaf(bop);
    if (blurF) IF(p, blurF);
    c.drawPath(path, p);
    return;
  }
  c.save();
  c.clipPath(path, ClipOp.Intersect, true);
  if (f.k === 'tex' && f.shader) {
    if (f.cf) p.setColorFilter(hue ? Skia.ColorFilter.MakeCompose(hueCF(hue), f.cf) : f.cf);
    p.setAlphaf(bop * (f.alphaK || 1));
    p.setShader(f.shader);
    c.translate(x0, y0);
    c.drawRect(Skia.XYWHRect(0, 0, bw, bh), p);
  } else if (f.k === 'image' && f.img) {
    c.drawImageRectOptions(f.img, Skia.XYWHRect(0, 0, f.img.width(), f.img.height()), Skia.XYWHRect(x0, y0, bw, bh), FM_LIN, MM_LIN, p);
  } else if (f.k === 'image') {
    p.setColor(Skia.Color('rgba(127,127,127,0.35)'));
    c.drawRect(Skia.XYWHRect(x0, y0, bw, bh), p);
  }
  c.restore();
}

