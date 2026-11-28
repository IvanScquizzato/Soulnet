// Renderer: funciones puras estilo (datos) -> presentación (objetos de estilo de React).
// El mismo estilo se ve igual en cualquier plataforma: nada de acá lee el DOM.
import { fontStack } from '../model/constants.js';
import { rgb, rgba, tsColor, ratio, bgHex, mixHex } from '../model/color.js';

export function textShadow(fx, a, size) {
  if (fx === 'soft') return '0 2px 6px rgba(0,0,0,.35)';
  if (fx === 'hard') return `.08em .08em 0 ${a}`;
  if (fx === 'glow') return `0 0 .12em ${rgba(a, 0.9)},0 0 .45em ${rgba(a, 0.6)}`;
  if (fx === 'outline') {
    const p = Math.max(1, Math.round(size / 14));
    return [[-p, -p], [p, -p], [-p, p], [p, p], [0, p], [0, -p], [p, 0], [-p, 0]].map(([x, y]) => `${x}px ${y}px 0 ${a}`).join(',');
  }
  if (fx === '3d') {
    const n = Math.max(3, Math.round(size / 6));
    return Array.from({ length: n }, (_, i) => `${i + 1}px ${i + 1}px 0 ${a}`).join(',');
  }
  return 'none';
}

export function boxShadow(s) {
  if (s.shadow === 'soft') return '0 14px 34px -12px rgba(0,0,0,.45),0 2px 6px rgba(0,0,0,.12)';
  if (s.shadow === 'hard') return `6px 6px 0 ${s.accent}`;
  if (s.shadow === 'glow') return `0 0 0 1px ${rgba(s.accent, 0.6)},0 0 28px ${rgba(s.accent, 0.55)}`;
  return 'none';
}

// ---------- texturas ----------
const grainCache = {};
function grain(hex, a) {
  const key = hex + a;
  if (grainCache[key]) return grainCache[key];
  const [r, g, b] = rgb(hex).map((v) => (v / 255).toFixed(3));
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} ${(a * 2.2).toFixed(2)} 0 0 0 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`;
  grainCache[key] = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  return grainCache[key];
}

// patrón -> { backgroundImage, backgroundSize }
export function texBackground(tex, hex, a, z) {
  const c = rgba(hex, a);
  let img = [];
  let size = [];
  switch (tex) {
    case 'dots': img = [`radial-gradient(${c} ${(z * 0.14).toFixed(1)}px,transparent ${(z * 0.14 + 0.8).toFixed(1)}px)`]; size = [`${z}px ${z}px`]; break;
    case 'grid': img = [`linear-gradient(${c} 1px,transparent 1px)`, `linear-gradient(90deg,${c} 1px,transparent 1px)`]; size = [`${z}px ${z}px`, `${z}px ${z}px`]; break;
    case 'stripes': img = [`repeating-linear-gradient(45deg,${c} 0 ${z / 4}px,transparent ${z / 4}px ${z / 2}px)`]; size = ['auto']; break;
    case 'checker': img = [`conic-gradient(${c} 25%,transparent 0 50%,${c} 0 75%,transparent 0)`]; size = [`${z}px ${z}px`]; break;
    case 'lines': img = [`linear-gradient(transparent calc(100% - 1px),${c} 0)`]; size = [`100% ${z}px`]; break;
    case 'scan': img = [`repeating-linear-gradient(0deg,${c} 0 1px,transparent 1px ${Math.max(2, z / 4)}px)`]; size = ['auto']; break;
    case 'grain': img = [grain(hex, a)]; size = ['180px 180px']; break;
    default: break;
  }
  return { backgroundImage: img.join(',') || 'none', backgroundSize: size.join(',') || 'auto' };
}

// ---------- texto ----------
// Cómo se ve un texto con un estilo de texto (Base o uno extra); lo extra hereda de Base lo que no cambia.
export function resolveTS(s, id) {
  const base = {
    font: fontStack(s.font), size: s.size, color: s.text, bold: s.bold, italic: s.italic, upper: s.upper, tracking: s.tracking,
    shadow: textShadow(s.textFx, s.accent, s.size),
  };
  const t = id === 'base' ? null : s.textStyles.find((x) => x.id === id);
  if (!t) return base;
  const size = s.size * t.scale;
  return {
    font: t.font === 'base' ? base.font : fontStack(t.font), size, color: tsColor(t, s), bold: t.bold, italic: t.italic, upper: t.upper,
    tracking: t.tracking, shadow: t.fx === 'base' ? base.shadow : textShadow(t.fx, s.accent, size),
  };
}

export const lookCss = (k, align, leading) => ({
  fontFamily: k.font, fontSize: k.size + 'px', color: k.color, fontWeight: k.bold ? 700 : 400, fontStyle: k.italic ? 'italic' : 'normal',
  textTransform: k.upper ? 'uppercase' : 'none', letterSpacing: k.tracking + 'em', textShadow: k.shadow, lineHeight: leading, textAlign: align,
  display: 'grid', alignContent: 'center', overflow: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
});

// Un fragmento con un estilo extra: lo que vale 'base' se hereda del párrafo por CSS.
export function spanCss(t, s) {
  if (!t) return {};
  return {
    fontFamily: t.font === 'base' ? '' : fontStack(t.font),
    fontSize: t.scale + 'em',
    color: t.color === 'text' ? '' : tsColor(t, s),
    fontWeight: t.bold ? 700 : 400,
    fontStyle: t.italic ? 'italic' : 'normal',
    textTransform: t.upper ? 'uppercase' : 'none',
    letterSpacing: t.tracking + 'em',
    textShadow: t.fx === 'base' ? '' : textShadow(t.fx, s.accent, s.size * t.scale),
  };
}

export const bodyCss = (s) => ({
  fontSize: s.size + 'px', fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? 'italic' : 'normal',
  textTransform: s.upper ? 'uppercase' : 'none', letterSpacing: s.tracking + 'em', lineHeight: s.leading, textAlign: s.align,
  textShadow: textShadow(s.textFx, s.accent, s.size),
});

// ---------- elementos de Post y Alrededor ----------
// Todo en % del post, centrado en (x, y).
// Rectángulo: caja de (w + 2·soft) × (h + 2·soft), con máscara que se desvanece en `soft` por lado.
// Óvalo: f = 1 + soft / ((w + h) / 4), caja de (w·f) × (h·f) con degradado radial sólido hasta 1/f.
export function layerCss(l, assets) {
  if (l.kind === 'text') {
    return { position: 'absolute', left: `${(l.x - l.w / 2) * 100}%`, top: `${(l.y - l.h / 2) * 100}%`, width: `${l.w * 100}%`, height: `${l.h * 100}%` };
  }
  const tx = l.kind === 'tex' || l.kind === 'image';
  const ov = l.shape === 'circle';
  const f = ov ? 1 + l.soft / ((l.w + l.h) / 4) : 1;
  const W = ov ? l.w * f : l.w + 2 * l.soft;
  const H = ov ? l.h * f : l.h + 2 * l.soft;
  const st = { position: 'absolute', left: `${(l.x - W / 2) * 100}%`, top: `${(l.y - H / 2) * 100}%`, width: `${W * 100}%`, height: `${H * 100}%` };
  if (l.kind === 'image') {
    const src = assets && assets[l.src];
    st.backgroundImage = src ? `url("${src}")` : 'none';
    st.backgroundColor = src ? 'transparent' : 'rgba(127,127,127,.35)'; // si falta la imagen, un recuadro gris
    st.backgroundSize = l.fit;
    st.backgroundPosition = 'center';
    st.backgroundRepeat = 'no-repeat';
  }
  if (l.kind === 'tex') Object.assign(st, texBackground(l.tex, l.color, l.alpha, l.scale));
  let m = null;
  if (ov) {
    if (l.soft > 0) {
      if (tx) m = `radial-gradient(ellipse closest-side,#000 ${(100 / f).toFixed(2)}%,transparent 100%)`;
      else st.backgroundImage = `radial-gradient(ellipse closest-side,${l.color} ${(100 / f).toFixed(2)}%,${rgba(l.color, 0)} 100%)`;
    } else {
      if (!tx) st.backgroundColor = l.color;
      st.borderRadius = '50%';
    }
  } else {
    if (!tx) st.backgroundColor = l.color;
    if (l.soft > 0) {
      const ax = +((l.soft / W) * 100).toFixed(2);
      const ay = +((l.soft / H) * 100).toFixed(2);
      m = `linear-gradient(to right,transparent,#000 ${ax}%,#000 ${100 - ax}%,transparent),linear-gradient(to bottom,transparent,#000 ${ay}%,#000 ${100 - ay}%,transparent)`;
    }
  }
  if (m) {
    st.WebkitMaskImage = m;
    st.maskImage = m;
    if (!ov) {
      st.WebkitMaskComposite = 'source-in';
      st.maskComposite = 'intersect';
    }
  }
  return st;
}

// ---------- tarjeta ----------
export function cardCss(s) {
  return {
    fontFamily: fontStack(s.font), color: s.text, padding: s.pad + 'px', borderRadius: s.radius + 'px',
    // el borde ocupa su lugar en la tarjeta, pero se dibuja en su propia capa
    border: s.border ? `${s.border}px solid transparent` : '0',
    boxShadow: boxShadow(s), transform: s.tilt ? `rotate(${s.tilt}deg)` : 'none',
  };
}
export const BORDER_Z = { under: 0, over: 2, top: 5 };
export function borderCss(s) {
  return {
    inset: `-${s.border}px`, borderRadius: s.radius + 'px',
    border: s.border ? `${s.border}px ${s.borderStyle} ${s.borderColor}` : '0', zIndex: BORDER_Z[s.borderLayer],
  };
}
export function avatarCss(s) {
  const bh = bgHex(s, 0.1, 0.1);
  return { background: s.accent, color: ratio(s.accent, bh) > ratio(s.accent, '#ffffff') ? bh : '#ffffff' };
}

// ---------- Fondo: elementos que se transforman al deslizar ----------
const lerp = (a, b, t) => a + (b - a) * t;

// elemento de Fondo -> forma intermedia (round 0 = rectángulo, 1 = óvalo)
export function toFeedShape(l, s) {
  const f = { kind: l.kind, tex: l.tex, color: l.color, alpha: l.alpha, scale: l.scale, x: l.x, y: l.y, w: l.w, h: l.h, soft: l.soft, round: l.shape === 'circle' ? 1 : 0, op: 1 };
  if (l.kind === 'image') { f.src = l.src; f.fit = l.fit; }
  if (l.kind === 'text') { f.text = l.text; f.align = l.align; f.look = resolveTS(s, l.ts); f.leading = s.leading; }
  return f;
}
export const feedShapes = (s) => s.layers.filter((l) => l.space === 'feed').map((l) => toFeedShape(l, s));

const compatible = (a, b) => a.kind === b.kind && (
  a.kind === 'color'
  || (a.kind === 'tex' && a.tex === b.tex)
  || (a.kind === 'image' && a.src === b.src)
  || (a.kind === 'text' && a.text === b.text && a.look.font === b.look.font));

// Elemento por elemento: si son compatibles se interpolan; si no, uno se desvanece mientras aparece el otro.
export function morph(A, B, t) {
  const out = [];
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) {
    const a = A[i];
    const b = B[i];
    if (a && b && compatible(a, b)) {
      const o = { ...a, x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t), soft: lerp(a.soft, b.soft, t), round: lerp(a.round, b.round, t), op: 1 };
      if (a.color && b.color) o.color = mixHex(a.color, b.color, t);
      if (a.kind === 'tex') { o.alpha = lerp(a.alpha, b.alpha, t); o.scale = lerp(a.scale, b.scale, t); }
      if (a.kind === 'text') o.look = { ...a.look, size: lerp(a.look.size, b.look.size, t), color: mixHex(a.look.color, b.look.color, t) };
      out.push(o);
    } else {
      if (a) out.push({ ...a, op: 1 - t });
      if (b) out.push({ ...b, op: t });
    }
  }
  return out;
}

// Render del Fondo: rectángulo de esquinas redondeadas de (w + soft) × (h + soft) centrado en (x, y).
// La transición de los colores es un desenfoque de soft × (ancho + alto de la pantalla) / 8 px.
export function feedShapeCss(l, screenW, screenH, assets) {
  const pad = l.kind === 'text' ? 0 : l.soft;
  const bw = l.w + pad;
  const bh = l.h + pad;
  const st = {
    position: 'absolute', left: `${(l.x - bw / 2) * 100}%`, top: `${(l.y - bh / 2) * 100}%`, width: `${bw * 100}%`, height: `${bh * 100}%`,
    borderRadius: `${(l.round * 50).toFixed(1)}%`, opacity: +l.op.toFixed(3),
  };
  if (l.kind === 'text') Object.assign(st, lookCss(l.look, l.align, l.leading));
  else if (l.kind === 'image') {
    const src = assets && assets[l.src];
    Object.assign(st, { backgroundImage: src ? `url("${src}")` : 'none', backgroundColor: src ? 'transparent' : 'rgba(127,127,127,.35)', backgroundSize: l.fit, backgroundPosition: 'center', backgroundRepeat: 'no-repeat' });
  } else if (l.kind === 'tex') Object.assign(st, texBackground(l.tex, l.color, l.alpha, Math.round(l.scale)));
  else {
    st.backgroundColor = l.color;
    st.filter = l.soft > 0.001 ? `blur(${((l.soft * (screenW + screenH)) / 8).toFixed(1)}px)` : 'none';
  }
  return st;
}
