// Preparación de un post para dibujarlo con Skia (hilo de JS): el estilo, ya limpio, se convierte en un árbol de
// elementos con sus medidas en px y los objetos de Skia que no cambian de un cuadro al otro (trazados, degradados,
// patrones, imágenes y párrafos). Lo que se mueve (animaciones, scroll) lo calcula draw.js en cada cuadro.
// Sigue el "Render de referencia" de docs/modelo-de-estilo.md y el renderer web (apps/web/src/render/look.js).
import { Skia, TileMode, BlendMode, PaintStyle, StrokeJoin, FilterMode, TextAlign, FontWeight, FontSlant } from '@shopify/react-native-skia';
import { POLY, isPoly, samplePts, kidsOf, roots, aroundOf, resolveKeep, rgb, tsColor, galPos, splitRuns, GAL_RATIO, FMAP } from '@soulnet/model';

// ---------- colores ----------
const cs = (hex, a = 1) => {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${a})`;
};
const col = (hex, a = 1) => Skia.Color(cs(hex, a));

// ---------- tipografías ----------
const famOf = (id) => [Object.hasOwn(FMAP, id) ? id : 'inter', 'inter'];
const UI = ['inter'];

// text-shadow de CSS (look.js, textShadow) -> sombras de Skia. El desenfoque de CSS es 2 desvíos; Skia pide el desvío.
function shadows(fx, accent, size) {
  if (globalThis.__snNoTextFx) return []; // (diagnóstico: sin efectos de texto)
  if (fx === 'soft') return [{ color: Skia.Color('rgba(0,0,0,0.35)'), offset: { x: 0, y: 2 }, blurRadius: 3 }];
  if (fx === 'hard') return [{ color: col(accent), offset: { x: 0.08 * size, y: 0.08 * size }, blurRadius: 0 }];
  if (fx === 'glow') return [{ color: col(accent, 0.9), offset: { x: 0, y: 0 }, blurRadius: 0.06 * size }, { color: col(accent, 0.6), offset: { x: 0, y: 0 }, blurRadius: 0.225 * size }];
  if (fx === 'outline') {
    const p = Math.max(1, Math.round(size / 14));
    return [[-p, -p], [p, -p], [-p, p], [p, p], [0, p], [0, -p], [p, 0], [-p, 0]].map(([x, y]) => ({ color: col(accent), offset: { x, y }, blurRadius: 0 }));
  }
  if (fx === '3d') {
    const n = Math.max(3, Math.round(size / 6));
    return Array.from({ length: n }, (_, i) => ({ color: col(accent), offset: { x: i + 1, y: i + 1 }, blurRadius: 0 }));
  }
  return [];
}

// Cómo se ve un texto con un estilo de texto (look.js, resolveTS)
export function resolveTS(s, id) {
  const base = { font: s.font, size: s.size, color: s.text, bold: s.bold, italic: s.italic, upper: s.upper, tracking: s.tracking, fx: s.textFx };
  const t = id === 'base' ? null : s.textStyles.find((x) => x.id === id);
  if (!t) return base;
  return {
    font: t.font === 'base' ? s.font : t.font, size: s.size * t.scale, color: tsColor(t, s), bold: t.bold, italic: t.italic, upper: t.upper,
    tracking: t.tracking, fx: t.fx === 'base' ? s.textFx : t.fx,
  };
}
// plain: letras negras sin sombras (máscara); layer (variante C): 'fx' solo el efecto (letras transparentes), 'letters'
// solo las letras
const tstyle = (k, s, leading, plain = false, layer = null) => ({
  fontFamilies: famOf(k.font), fontSize: k.size, color: plain ? Skia.Color('black') : layer === 'fx' ? Skia.Color('transparent') : col(k.color),
  fontStyle: { weight: k.bold ? FontWeight.Bold : FontWeight.Normal, slant: k.italic ? FontSlant.Italic : FontSlant.Upright },
  letterSpacing: k.tracking * k.size, heightMultiplier: leading, halfLeading: true,
  shadows: plain || layer === 'letters' ? [] : shadows(k.fx, s.accent, k.size),
});
const ALIGN = { left: TextAlign.Left, center: TextAlign.Center, right: TextAlign.Right };

// (decimocuarta prueba) la CPU de armar los textos, para separarla del resto de la preparación
export const TXT = { ms: 0 };
function para(fonts, pieces, align, width) {
  const F = Skia.Feed;
  const c0 = F && F.cpuNow ? F.cpuNow() : 0;
  const b = Skia.ParagraphBuilder.Make({ textAlign: ALIGN[align] ?? TextAlign.Left }, fonts);
  for (const [st, txt] of pieces) b.pushStyle(st).addText(txt).pop();
  const p = b.build();
  p.layout(width);
  if (c0) TXT.ms += F.cpuNow() - c0;
  return p;
}

// ---------- texturas (look.js, texBackground) ----------
// patrón -> { shader, cf } anclado en la esquina de la caja (0, 0); bh: alto de la caja (para los degradados que repiten)
function tileShader(z, draw) {
  const rec = Skia.PictureRecorder();
  const c = rec.beginRecording(Skia.XYWHRect(0, 0, z, z));
  draw(c);
  const pic = rec.finishRecordingAsPicture();
  return pic.makeShader(TileMode.Repeat, TileMode.Repeat, FilterMode.Linear, undefined, Skia.XYWHRect(0, 0, z, z));
}
const fillP = (c) => { const p = Skia.Paint(); p.setColor(c); p.setAntiAlias(true); return p; };
const texCache = new Map();
export function texShader(tex, hex, a, z, bh) {
  const key = [tex, hex, a, z, tex === 'stripes' || tex === 'scan' ? bh : 0].join();
  if (texCache.has(key)) return texCache.get(key);
  const c = col(hex, a);
  const clear = col(hex, 0);
  let out = null;
  switch (tex) {
    case 'dots': out = { shader: tileShader(z, (cv) => cv.drawCircle(z / 2, z / 2, z * 0.14 + 0.4, fillP(c))) }; break;
    case 'grid': out = { shader: tileShader(z, (cv) => { cv.drawRect(Skia.XYWHRect(0, 0, z, 1), fillP(c)); cv.drawRect(Skia.XYWHRect(0, 1, 1, z - 1), fillP(c)); }) }; break;
    case 'checker': out = { shader: tileShader(z, (cv) => { cv.drawRect(Skia.XYWHRect(z / 2, 0, z / 2, z / 2), fillP(c)); cv.drawRect(Skia.XYWHRect(0, z / 2, z / 2, z / 2), fillP(c)); }) }; break;
    case 'lines': out = { shader: tileShader(z, (cv) => cv.drawRect(Skia.XYWHRect(0, z - 1, z, 1), fillP(c))) }; break;
    case 'stripes': {
      // repeating-linear-gradient(45deg, c 0 z/4, transparent z/4 z/2): empieza en la esquina de abajo a la izquierda
      const d = (z / 2) / Math.SQRT2;
      out = { shader: Skia.Shader.MakeLinearGradient({ x: 0, y: bh }, { x: d, y: bh - d }, [c, c, clear, clear], [0, 0.5, 0.5, 1], TileMode.Repeat) };
      break;
    }
    case 'scan': {
      const q = Math.max(2, z / 4);
      out = { shader: Skia.Shader.MakeLinearGradient({ x: 0, y: bh }, { x: 0, y: bh - q }, [c, c, clear, clear], [0, 1 / q, 1 / q, 1], TileMode.Repeat) };
      break;
    }
    case 'grain': {
      // feTurbulence (fractalNoise, .85, 2 octavas) y feColorMatrix: el color fijo y alfa = 2.2 · a · rojo del ruido
      const [r, g, b] = rgb(hex).map((v) => v / 255);
      out = {
        shader: Skia.Shader.MakeFractalNoise(0.85, 0.85, 2, 0, 180, 180),
        cf: Skia.ColorFilter.MakeMatrix([0, 0, 0, 0, r, 0, 0, 0, 0, g, 0, 0, 0, 0, b, a * 2.2, 0, 0, 0, 0]),
      };
      break;
    }
    default: out = { shader: null };
  }
  if (texCache.size > 500) texCache.clear();
  texCache.set(key, out);
  return out;
}

// ---------- imágenes ----------
const imgCache = new Map();
export function imageOf(url) {
  if (!url) return null;
  if (imgCache.has(url)) return imgCache.get(url);
  let img = null;
  const m = /^data:image\/(png|jpeg|webp|gif);base64,(.*)$/.exec(url);
  if (m) img = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(m[2]));
  imgCache.set(url, img);
  return img;
}
const svgCache = new Map();
export function svgOf(url) {
  if (!url || !url.startsWith('data:image/svg+xml,')) return null;
  if (svgCache.has(url)) return svgCache.get(url);
  const svg = Skia.SVG.MakeFromString(decodeURIComponent(url.slice('data:image/svg+xml,'.length)));
  svgCache.set(url, svg);
  return svg;
}
// background-size cover / contain centrado: rectángulo de la imagen dentro de la caja (x, y, w, h)
function fitRect(img, fit, x, y, w, h) {
  const iw = img.width();
  const ih = img.height();
  const k = fit === 'contain' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
  return { x: x + (w - iw * k) / 2, y: y + (h - ih * k) / 2, width: iw * k, height: ih * k };
}

// ---------- formas ----------
// polígono de la forma dentro de la caja (x0, y0, w, h)
const polyPath = (sh, x0, y0, w, h) => Skia.Path.Polygon(POLY[sh].map(([u, v]) => ({ x: x0 + u * w, y: y0 + v * h })), true);
// el núcleo de una forma, para recortar lo de adentro (shapes.js, clipOf), en su caja (0, 0, w, h)
export function clipPathOf(sh, w, h) {
  if (sh === 'rect') return Skia.Path.Rect(Skia.XYWHRect(0, 0, w, h));
  if (sh === 'circle') return Skia.Path.Oval(Skia.XYWHRect(0, 0, w, h));
  return polyPath(sh, 0, 0, w, h);
}
// Máscara de un polígono con transición (look.js, polyMask): el polígono con un trazo de `soft` de grosor (esquinas
// redondeadas), en fracciones de la referencia (así el trazo se estira con ella, como el SVG con preserveAspectRatio none).
// Se desenfoca al dibujar con un desvío de soft / 4 de cada lado (ImageFilter, que admite desvíos distintos en x e y).
function softPolyPath(sh, w, h, soft, RW, RH, bx, by) {
  const pts = POLY[sh].map(([u, v]) => ({ x: soft + u * w, y: soft + v * h }));
  const fill = Skia.Path.Polygon(pts, true);
  const stroke = Skia.Path.Stroke(fill, { width: soft, join: StrokeJoin.Round });
  const both = (stroke && Skia.Path.MakeFromOp(fill, stroke, 2)) || fill;
  const m = Skia.Matrix();
  m.translate(bx, by);
  m.scale(RW, RH);
  return Skia.PathBuilder.Make().addPath(both, m).build();
}

// ---------- elementos de Post y Alrededor ----------
// Un elemento, en la referencia de RW × RH px. Todo lo del cuerpo va centrado en (0, 0): draw.js se traslada al centro.
function prepEl(l, s, RW, RH, ctx) {
  const E = { id: l.id, k: l.kind, cx: l.x * RW, cy: l.y * RH, w: l.w * RW, h: l.h * RH, RW, RH, anims: l.anims || null, kids: [], body: null };
  if (E.anims) ctx.animated++;
  ctx.count++;
  const tx = l.kind === 'tex' || l.kind === 'image';
  if (l.kind === 'text') {
    const k = resolveTS(s, l.ts);
    const txt = k.upper ? l.text.toUpperCase() : l.text;
    const p = para(ctx.fonts, [[tstyle(k, s, s.leading), txt]], l.align, E.w);
    const ph = p.getHeight();
    E.body = { t: 'text', para: p, px: -E.w / 2, py: -E.h / 2 + (E.h - ph) / 2, box: Skia.XYWHRect(-E.w / 2, -E.h / 2, E.w, E.h), hueAll: true };
    if (ctx.atlas) {
      // variante C: el efecto y las letras por separado, cada uno de un color
      const fx = globalThis.__snNoTextFx ? 'none' : k.fx;
      Object.assign(E.body, { fx, textColor: k.color, fxColor: fx === 'soft' ? '#000000' : s.accent });
      if (fx !== 'none') {
        E.body.paraFx = para(ctx.fonts, [[tstyle(k, s, s.leading, false, 'fx'), txt]], l.align, E.w);
        E.body.paraPlain = para(ctx.fonts, [[tstyle(k, s, s.leading, false, 'letters'), txt]], l.align, E.w);
      }
    }
    E.bounds = Skia.XYWHRect(-E.w / 2 - 0.3 * k.size, -E.h / 2 - 0.3 * k.size, E.w + 0.6 * k.size, E.h + 0.6 * k.size);
  } else if (l.kind === 'group') {
    E.body = null;
  } else {
    const ov = l.shape === 'circle';
    const poly = isPoly(l.shape);
    const f = ov ? 1 + l.soft / ((l.w + l.h) / 4) : 1;
    const bw = ov ? l.w * f * RW : (l.w + 2 * l.soft) * RW;
    const bh = ov ? l.h * f * RH : (l.h + 2 * l.soft) * RH;
    const box = Skia.XYWHRect(-bw / 2, -bh / 2, bw, bh);
    const soft = l.soft > 0;
    const B = { t: l.kind, box, bw, bh, color: l.kind === 'fig' ? cs(l.color) : null, hex: l.color, shape: l.shape, mode: poly ? 'poly' : ov ? 'oval' : 'rect', soft };
    // contenido de texturas e imágenes (se dibuja en la caja, con su esquina en (0, 0))
    if (l.kind === 'tex') Object.assign(B, texShader(l.tex, l.color, l.alpha, Math.round(l.scale), bh));
    if (l.kind === 'image') {
      const img = imageOf(ctx.assets && ctx.assets[l.src]);
      B.img = img;
      if (img) B.dst = fitRect(img, l.fit, 0, 0, bw, bh);
    }
    if (poly) {
      if (soft) {
        B.path = softPolyPath(l.shape, l.w, l.h, l.soft, RW, RH, -bw / 2, -bh / 2);
        B.blur = [(l.soft * RW) / 4, (l.soft * RH) / 4];
        B.blurF = Skia.ImageFilter.MakeBlur(B.blur[0], B.blur[1], TileMode.Decal, null);
      } else B.path = polyPath(l.shape, -bw / 2, -bh / 2, bw, bh);
    } else if (ov) {
      if (soft) {
        const m = Skia.Matrix();
        m.scale(bw / 2, bh / 2);
        const c = tx ? Skia.Color('black') : col(l.color);
        const c0 = tx ? Skia.Color('transparent') : col(l.color, 0);
        B.shader = Skia.Shader.MakeRadialGradient({ x: 0, y: 0 }, 1, [c, c, c0], [0, 1 / f, 1], TileMode.Clamp, m);
      } else B.path = Skia.Path.Oval(box);
    } else if (soft) {
      // máscara que se desvanece en `soft` por cada lado: un degradado de costado y otro de arriba abajo
      const ax = (l.soft * RW) / bw;
      const ay = (l.soft * RH) / bh;
      const c = tx ? Skia.Color('black') : col(l.color);
      const c0 = tx ? Skia.Color('transparent') : col(l.color, 0);
      const gx = Skia.Shader.MakeLinearGradient({ x: -bw / 2, y: 0 }, { x: bw / 2, y: 0 }, [c0, c, c, c0], [0, ax, 1 - ax, 1], TileMode.Clamp);
      const gy = Skia.Shader.MakeLinearGradient({ x: 0, y: -bh / 2 }, { x: 0, y: bh / 2 }, [Skia.Color('transparent'), Skia.Color('black'), Skia.Color('black'), Skia.Color('transparent')], [0, ay, 1 - ay, 1], TileMode.Clamp);
      B.shader = Skia.Shader.MakeBlend(BlendMode.DstIn, gx, gy);
    }
    E.body = B;
    const pad = B.blur ? 3 * Math.max(B.blur[0], B.blur[1]) : 0;
    E.bounds = Skia.XYWHRect(-bw / 2 - pad, -bh / 2 - pad, bw + 2 * pad, bh + 2 * pad);
  }
  // lo que tiene dentro: en la caja de su núcleo (w × h), recortado por su forma o por sus letras
  const kids = kidsOf(s, l);
  if (kids.length) {
    E.kids = kids.map((k) => prepEl(k, s, E.w, E.h, ctx));
    if (l.kind === 'text') {
      const k = resolveTS(s, l.ts);
      const txt = k.upper ? l.text.toUpperCase() : l.text;
      const p = para(ctx.fonts, [[tstyle(k, s, s.leading, true), txt]], l.align, E.w);
      E.letters = { para: p, y: (E.h - p.getHeight()) / 2 };
      E.kclip = Skia.Path.Rect(Skia.XYWHRect(0, 0, E.w, E.h));
    } else if (l.kind !== 'group') E.kclip = clipPathOf(l.shape, E.w, E.h);
  }
  E.sub = !!E.anims || E.kids.some((k) => k.sub);
  return E;
}

// ---------- recorrido de lo de Alrededor (gap.js, reach / overhang) ----------
function reach(s, l, W, H) {
  const cx = l.x * W;
  const cy = l.y * H;
  let hw;
  let hh;
  if (l.kind === 'group') {
    const gw = l.w * W;
    const gh = l.h * H;
    const ox = cx - gw / 2;
    const oy = cy - gh / 2;
    const ks = kidsOf(s, l).map((k) => reach(s, k, gw, gh)).filter(Boolean);
    if (!ks.length) return null;
    hw = Math.max(...ks.map((b) => Math.max(cx - (ox + b.l), ox + b.r - cx)));
    hh = Math.max(...ks.map((b) => Math.max(cy - (oy + b.t), oy + b.b - cy)));
  } else if (l.shape === 'circle' && l.kind !== 'text') {
    const f = 1 + l.soft / ((l.w + l.h) / 4);
    hw = (l.w * f * W) / 2;
    hh = (l.h * f * H) / 2;
  } else {
    hw = (l.w / 2 + l.soft) * W;
    hh = (l.h / 2 + l.soft) * H;
  }
  let k = 1;
  let rot = false;
  let up = 0;
  let down = 0;
  let side = 0;
  for (const a of l.anims || []) {
    const amt = a.amt;
    if (a.fx === 'float') { up += 0.15 * amt * H; down += 0.15 * amt * H; } else if (a.fx === 'sway') side += 0.15 * amt * W;
    else if (a.fx === 'orbit') { side += 0.12 * amt * W; up += 0.24 * amt * H; } else if (a.fx === 'pulse' || a.fx === 'stretch') k *= 1 + 0.3 * amt;
    else if (a.fx === 'rock' || a.fx === 'spin') rot = true;
  }
  if (rot) { hw = Math.hypot(hw, hh); hh = hw; }
  hw *= k;
  hh *= k;
  return { l: cx - hw - side, r: cx + hw + side, t: cy - hh - up, b: cy + hh + down };
}
export function overhang(s, W, H) {
  const out = { top: 0, bottom: 0 };
  for (const l of [...aroundOf(s, false), ...aroundOf(s, true)]) {
    const b = reach(s, l, W, H);
    if (!b) continue;
    out.top = Math.max(out.top, -b.t);
    out.bottom = Math.max(out.bottom, b.b - H);
  }
  return out;
}

// ---------- el contenido de la tarjeta ----------
export const initialsOf = (name) => (name || '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
function bodyPieces(s, runs) {
  const m = new Map(s.textStyles.map((t) => [t.id, t]));
  const base = { font: s.font, size: s.size, color: s.text, bold: s.bold, italic: s.italic, upper: s.upper, tracking: s.tracking, fx: s.textFx };
  return runs.map((r) => {
    const t = r.s !== 'base' ? m.get(r.s) : null;
    let k = base;
    if (t) {
      const size = s.size * t.scale;
      k = { font: t.font === 'base' ? s.font : t.font, size, color: tsColor(t, s), bold: t.bold, italic: t.italic, upper: t.upper, tracking: t.tracking, fx: t.fx === 'base' ? s.textFx : t.fx };
    }
    if (r.f && Object.hasOwn(FMAP, r.f)) k = { ...k, font: r.f };
    return [tstyle(k, s, s.leading), k.upper ? r.t.toUpperCase() : r.t];
  });
}
const galRatioOf = (s, items) => (s.galRatio === 'orig' ? Math.min(2, Math.max(9 / 16, (items[0] || {}).ar || 1)) : GAL_RATIO[s.galRatio]);

// Arma el contenido (encabezado, texto, galería y pie) en una columna de ancho `cw`; devuelve sus piezas y su alto.
function prepContent(post, s, W, fonts) {
  const b = s.border;
  const x0 = b + s.pad;
  const cw = W - 2 * x0;
  let y = b + s.pad;
  const items = [];
  // encabezado: avatar, nombre (tipografía del nombre) y @usuario con la fecha (fuente de la aplicación)
  const hs = Math.min(20, Math.max(13, s.size * 0.8));
  const av = 2.6 * hs;
  const nameFont = s.nameFont && s.nameFont !== 'base' ? s.nameFont : s.font;
  const name = para(fonts, [[{ fontFamilies: famOf(nameFont), fontSize: hs, color: col(s.accent), fontStyle: { weight: FontWeight.Bold }, heightMultiplier: 1.25, halfLeading: true }, post.name || '']], 'left', cw - av - 10);
  const hd = para(fonts, [[{ fontFamilies: UI, fontSize: 0.82 * hs, color: col(s.text, 0.62), heightMultiplier: 1.3, halfLeading: true }, `${post.handle || ''}, ${post.time || ''}`]], 'left', cw - av - 10);
  const hh = Math.max(av, name.getHeight() + hd.getHeight());
  const ini = para(fonts, [[{ fontFamilies: UI, fontSize: 0.9 * hs, color: Skia.Color('#ffffff'), fontStyle: { weight: FontWeight.Bold } }, initialsOf(post.name)]], 'center', av);
  items.push({ t: 'avatar', x: x0 + av / 2, y: y + hh / 2, r: av / 2, color: cs(s.accent), ini, iy: y + hh / 2 - ini.getHeight() / 2, ix: x0 });
  const ty = y + (hh - name.getHeight() - hd.getHeight()) / 2;
  items.push({ t: 'para', p: name, x: x0 + av + 10, y: ty, w: cw - av - 10, mono: s.accent });
  items.push({ t: 'para', p: hd, x: x0 + av + 10, y: ty + name.getHeight(), w: cw - av - 10, mono: s.text });
  y += hh + 14;
  // texto, con la galería después del párrafo número `at`
  const runs = post.runs || [];
  const g = post.gallery;
  const parts = g ? splitRuns(runs, galPos(runs, g.at)) : [runs];
  parts.forEach((rs, i) => {
    const pieces = bodyPieces(s, rs.map((r, j) => (i === 1 && j === 0 ? { ...r, t: r.t.replace(/^\n/, '') } : r)));
    if (i === 0 && g && pieces.length) { const last = pieces[pieces.length - 1]; last[1] = last[1].replace(/\n$/, ''); }
    if (pieces.some((p) => p[1].length)) {
      const p = para(fonts, pieces, s.align, cw);
      items.push({ t: 'para', p, x: x0, y, w: cw, m: Math.ceil(s.size * 1.2) });
      y += p.getHeight();
    }
    if (i === 0 && g) {
      // galería: solo fotos; se dibuja la primera (y los puntos de cuántas hay)
      const gw = s.galWide ? W - 2 * b : cw;
      const gh = gw / galRatioOf(s, g.items);
      y += 12;
      const url = post.media && post.media[g.items[0].id];
      const gx = s.galWide ? b : x0;
      items.push({
        t: 'gallery', x: gx, y, w: gw, h: gh, svg: svgOf(url), img: imageOf(url),
        clip: s.galShape === 'rect' ? null : (() => { const p = clipPathOf(s.galShape, gw, gh); return p; })(), radius: s.galRadius, n: g.items.length, dots: s.galDots,
        accent: cs(s.accent), dim: cs(s.text, 0.3),
      });
      y += gh + 12;
    }
  });
  // pie: respuestas, citas y me gusta (fuente de la aplicación)
  y += 14;
  const foot = para(fonts, [[{ fontFamilies: UI, fontSize: 14, color: col(s.text, 0.7) }, `💬 ${post.comments || 0}     ↻ ${post.quotes || 0}     ♡ ${post.likes || 0}`]], 'left', cw);
  items.push({ t: 'para', p: foot, x: x0, y: y + (30 - foot.getHeight()) / 2, w: cw });
  y += 30;
  return { items, H: y + s.pad + b };
}

// ---------- Fondo (feed.js, toF / feedF) ----------
// toda forma es un polígono de 64 puntos en una caja de (w + soft) × (h + soft); las figuras con transición se desenfocan
function prepF(l, s, ctx, RW, RH) {
  const f = {
    id: l.id, k: l.kind, color: l.color, alpha: l.alpha, scale: l.scale, tex: l.tex,
    x: l.x, y: l.y, w: l.w, h: l.h, soft: l.soft, shape: l.kind === 'text' ? 'rect' : l.shape, pts: samplePts(l.kind === 'text' ? 'rect' : l.shape), op: 1,
    anims: l.anims || null, kids: kidsOf(s, l).map((k) => prepF(k, s, ctx, l.w * RW, l.h * RH)),
  };
  // (src: la clave de la imagen para la transformación del Fondo en C++, feedc.js)
  if (l.kind === 'image') { f.img = imageOf(ctx.assets && ctx.assets[l.src]); f.src = l.src; }
  if (l.kind === 'tex') Object.assign(f, texShader(l.tex, l.color, l.alpha, Math.round(l.scale), (l.h + l.soft) * RH));
  if (l.kind === 'text') {
    const k = resolveTS(s, l.ts);
    f.text = l.text;
    f.font = k.font;
    f.size = k.size;
    f.para = para(ctx.fonts, [[tstyle(k, s, s.leading), k.upper ? l.text.toUpperCase() : l.text]], l.align, l.w * RW);
    f.fx = globalThis.__snNoTextFx ? 'none' : k.fx;
    f.textColor = k.color;
  }
  return f;
}
// screen: { W, H } del Fondo (la pantalla)
export function prepFondo(s, assets, screen, fonts) {
  const rs = resolveKeep(s, null, screen).s;
  return roots(rs, 'feed').map((l) => prepF(l, rs, { assets, fonts }, screen.W, screen.H));
}

// Solo las medidas (para ubicar los posts en la lista antes de dibujarlos): alto de la tarjeta y cuánto sobresale
// lo de Alrededor.
export function measurePost(post, W, fonts) {
  const H = prepContent(post, post.s, W, fonts).H;
  const rs = resolveKeep(post.s, { W, H }).s;
  const ov = overhang(rs, W, H);
  return { H, top: ov.top, bottom: ov.bottom };
}

// ---------- el post entero ----------
// W: ancho de la tarjeta. Devuelve el árbol y las medidas del lienzo (que incluye lo de Alrededor que sobresale).
export const EDGE = 40; // margen del lienzo para sombras, inclinación y desenfoques
export function prepPost(post, W, fonts, opts = {}) {
  const t0 = Date.now();
  const s = post.s;
  const content = prepContent(post, s, W, fonts);
  const H = content.H;
  const rs = resolveKeep(s, { W, H }).s;
  const ctx = { fonts, assets: post.assets, count: 0, animated: 0, atlas: !!opts.atlas };
  const ov = overhang(rs, W, H);
  const P = {
    key: post.key, s, W, H, tilt: s.tilt, radius: s.radius, border: s.border,
    behind: aroundOf(rs, false).map((l) => prepEl(l, rs, W, H, ctx)),
    post: roots(rs, 'post').map((l) => prepEl(l, rs, W, H, ctx)),
    front: aroundOf(rs, true).map((l) => prepEl(l, rs, W, H, ctx)),
    content: content.items,
    ovTop: Math.ceil(ov.top) + EDGE, ovBottom: Math.ceil(ov.bottom) + EDGE,
  };
  P.count = ctx.count;
  P.animated = ctx.animated;
  P.hasAnim = [...P.behind, ...P.post, ...P.front].some((e) => e.sub);
  P.frame = prepFrame(s, W, H);
  P.prepMs = Date.now() - t0;
  return P;
}

// marco: sombra y borde de la tarjeta (look.js, boxShadow y borderCss)
function prepFrame(s, W, H) {
  const rr = (x, y, w, h, r) => Skia.RRectXY(Skia.XYWHRect(x, y, w, h), Math.max(0, r), Math.max(0, r));
  const card = rr(0, 0, W, H, s.radius);
  const shadows = [];
  const sh = (dx, dy, blur, spread, c) => shadows.push({ rr: rr(-spread + dx, -spread + dy, W + 2 * spread, H + 2 * spread, s.radius + spread), blur: blur / 2, color: c });
  if (s.shadow === 'soft') { sh(0, 14, 34, -12, 'rgba(0,0,0,0.45)'); sh(0, 2, 6, 0, 'rgba(0,0,0,0.12)'); }
  if (s.shadow === 'hard') sh(6, 6, 0, 0, cs(s.accent));
  if (s.shadow === 'glow') { sh(0, 0, 0, 1, cs(s.accent, 0.6)); sh(0, 0, 28, 0, cs(s.accent, 0.55)); }
  let border = null;
  const b = s.border;
  if (b) {
    const st = s.borderStyle;
    const mk = (inset, width) => ({ rr: rr(inset, inset, W - 2 * inset, H - 2 * inset, s.radius - inset), width });
    const lines = st === 'double' ? [mk(b / 6, b / 3), mk(b - b / 6, b / 3)] : [mk(b / 2, b)];
    border = {
      lines, color: cs(s.borderColor), layer: s.borderLayer,
      dash: st === 'dashed' ? [b * 2, b] : st === 'dotted' ? [0.001, b * 2] : null, round: st === 'dotted',
    };
  }
  return { card, shadows, border };
}

export const PAINT = { PaintStyle };
