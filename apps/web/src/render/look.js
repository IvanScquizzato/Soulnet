// Renderer: funciones puras estilo (datos) -> presentación (objetos de estilo de React).
// El mismo estilo se ve igual en cualquier plataforma: nada de acá lee el DOM.
import { fontStack } from '@soulnet/model/constants';
import { rgb, rgba, tsColor, ratio, bgHex, autoOn } from '@soulnet/model/color';
import { POLY, isPoly, polyCSS, clipOf } from '@soulnet/model/shapes';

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
// Todo en % de la referencia (el post, o la caja del elemento que lo contiene), centrado en (x, y).
// Rectángulo: caja de (w + 2·soft) × (h + 2·soft), con máscara que se desvanece en `soft` por lado.
// Óvalo: f = 1 + soft / ((w + h) / 4), caja de (w·f) × (h·f) con degradado radial sólido hasta 1/f.
// Las demás formas: caja de (w + 2·soft) × (h + 2·soft); sin transición se recortan con el polígono; con transición,
// una máscara con el polígono engrosado y desenfocado.

// máscara de un polígono con transición: el polígono se engrosa media transición y se desenfoca otra media,
// así queda sólido dentro de la forma y se desvanece hacia afuera a lo largo de `soft`
const maskCache = {};
export function polyMask(sh, w, h, soft) {
  const key = [sh, w, h, soft].map((v) => (typeof v === 'number' ? v.toFixed(3) : v)).join();
  if (maskCache[key]) return maskCache[key];
  const W = (w + 2 * soft) * 100;
  const H = (h + 2 * soft) * 100;
  const pts = POLY[sh].map(([u, v]) => `${((soft + u * w) * 100).toFixed(2)},${((soft + v * h) * 100).toFixed(2)}`).join(' ');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${W.toFixed(2)} ${H.toFixed(2)}' preserveAspectRatio='none'><filter id='b' filterUnits='userSpaceOnUse' x='0' y='0' width='${W.toFixed(2)}' height='${H.toFixed(2)}'><feGaussianBlur stdDeviation='${((soft * 100) / 4).toFixed(2)}'/></filter><polygon points='${pts}' fill='#000' stroke='#000' stroke-width='${(soft * 100).toFixed(2)}' stroke-linejoin='round' filter='url(#b)'/></svg>`;
  if (Object.keys(maskCache).length > 400) for (const k in maskCache) delete maskCache[k];
  maskCache[key] = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  return maskCache[key];
}

const imageCss = (l, assets) => {
  const src = assets && assets[l.src];
  return {
    backgroundImage: src ? `url("${src}")` : 'none',
    backgroundColor: src ? 'transparent' : 'rgba(127,127,127,.35)', // si falta la imagen, un recuadro gris
    backgroundSize: l.fit, backgroundPosition: 'center', backgroundRepeat: 'no-repeat',
  };
};
const boxCss = (x, y, W, H) => ({ position: 'absolute', left: `${(x - W / 2) * 100}%`, top: `${(y - H / 2) * 100}%`, width: `${W * 100}%`, height: `${H * 100}%` });

export function layerCss(l, assets) {
  if (l.kind === 'text' || l.kind === 'group') return boxCss(l.x, l.y, l.w, l.h);
  const tx = l.kind === 'tex' || l.kind === 'image';
  if (isPoly(l.shape)) {
    // triángulo, rombo, pentágono, hexágono, estrella, corazón
    const st = boxCss(l.x, l.y, l.w + 2 * l.soft, l.h + 2 * l.soft);
    if (l.kind === 'image') Object.assign(st, imageCss(l, assets));
    else if (l.kind === 'tex') Object.assign(st, texBackground(l.tex, l.color, l.alpha, l.scale));
    else st.backgroundColor = l.color;
    if (l.soft > 0) {
      const m = polyMask(l.shape, l.w, l.h, l.soft);
      Object.assign(st, { WebkitMaskImage: m, maskImage: m, WebkitMaskSize: '100% 100%', maskSize: '100% 100%', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat' });
    } else st.clipPath = polyCSS(POLY[l.shape]);
    return st;
  }
  const ov = l.shape === 'circle';
  const f = ov ? 1 + l.soft / ((l.w + l.h) / 4) : 1;
  const W = ov ? l.w * f : l.w + 2 * l.soft;
  const H = ov ? l.h * f : l.h + 2 * l.soft;
  const st = boxCss(l.x, l.y, W, H);
  if (l.kind === 'image') Object.assign(st, imageCss(l, assets));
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

// Caja de lo que un elemento tiene dentro: su núcleo (w × h), recortado por su forma.
// El grupo no recorta; en un campo de texto recortan las letras (máscara aparte, se mide en pantalla).
export function containerCss(l) {
  const st = boxCss(l.x, l.y, l.w, l.h);
  if (l.kind !== 'group') st.overflow = 'hidden';
  if (l.kind !== 'text' && l.kind !== 'group') st.clipPath = clipOf(l.shape);
  return st;
}

// la caja del elemento (con lo de adentro) gira y escala alrededor de su centro
export const groupCss = (l) => ({ position: 'absolute', inset: 0, pointerEvents: 'none', transformOrigin: `${l.x * 100}% ${l.y * 100}%` });

// Las palabras que coinciden con una búsqueda (docs/busqueda.md, "Resultados"): el acento del post detrás y, adelante, el
// color de la tarjeta (el de su figura de Dentro del post más grande). Si ese par no llega al contraste mínimo, la letra va
// en negro o en blanco, el que contraste más.
const MIN_CONTRAST = 4.5;
export function markLook(s) {
  const figs = s.layers.filter((l) => l.kind === 'fig' && l.space === 'post' && !l.in);
  const big = figs.reduce((a, l) => (!a || l.w * l.h > a.w * a.h ? l : a), null);
  const card = big ? big.color : bgHex(s);
  return { background: s.accent, color: ratio(card, s.accent) >= MIN_CONTRAST ? card : autoOn(s.accent) };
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
// ---------- perfil (docs/editor-de-perfil.md) ----------
// el nombre visible usa un estilo de texto de la versión (si no existe, se ve como Base)
// (el tamaño va en --ns: si una palabra no entra en su lugar, la tarjeta lo achica: components/Profile.jsx)
export function nameCss(s) {
  const k = resolveTS(s, s.nameTs);
  return {
    fontFamily: k.font, '--ns': k.size + 'px', color: k.color, fontWeight: k.bold ? 700 : 400, fontStyle: k.italic ? 'italic' : 'normal',
    textTransform: k.upper ? 'uppercase' : 'none', letterSpacing: k.tracking + 'em', textShadow: k.shadow, lineHeight: 1.15,
  };
}
// los rótulos de las pestañas
export const tabFontCss = (s) => ({
  fontFamily: s.tabFont === 'app' ? 'var(--ui)' : fontStack(s.tabFont === 'base' ? s.font : s.tabFont),
  // en la fuente de la aplicación, los rótulos ya van en seminegrita
  fontWeight: s.tabBold ? 700 : s.tabFont === 'app' ? 500 : 400, textTransform: s.tabUpper ? 'uppercase' : 'none',
});
// la barra tiene un alto fijo: la capa del borde va por dentro
export const tabsBorderCss = (s) => ({
  inset: 0, boxSizing: 'border-box', borderRadius: s.tabRadius + 'px',
  border: s.tabBorder ? `${s.tabBorder}px ${s.tabBorderStyle} ${s.tabBorderColor}` : '0', zIndex: s.tabBorderLayer === 'under' ? 0 : 2,
});

export function avatarCss(s) {
  const bh = bgHex(s, 0.1, 0.1);
  return { background: s.accent, color: ratio(s.accent, bh) > ratio(s.accent, '#ffffff') ? bh : '#ffffff' };
}
