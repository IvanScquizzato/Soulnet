// Máscara con la forma de las letras de un campo de texto: lo que el campo tiene dentro solo se ve en sus letras.
// Se mide dónde cae cada letra en una copia sin girar (así sirve aunque el post esté inclinado) y se dibujan
// las letras con la misma tipografía en una imagen, que se usa como máscara.

let host = null;
const cache = new Map();
const listeners = new Set();
let version = 0;

// las tipografías llegan después: al cargar, se vuelven a medir las letras
if (typeof document !== 'undefined' && document.fonts) {
  document.fonts.addEventListener('loadingdone', () => {
    cache.clear();
    version++;
    listeners.forEach((f) => f());
  });
}
export const fontsVersion = () => version;
export function onFonts(f) { listeners.add(f); return () => listeners.delete(f); }

export function letterMask(el) {
  const W = el.offsetWidth;
  const H = el.offsetHeight;
  const txt = el.textContent;
  if (!W || !H || !txt.trim()) return 'linear-gradient(transparent,transparent)';
  const es = el.style;
  const key = [W, H, txt, es.fontFamily, es.fontSize, es.fontWeight, es.fontStyle, es.textTransform, es.letterSpacing, es.lineHeight, es.textAlign].join('|');
  if (cache.has(key)) return cache.get(key);
  if (!host) {
    host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;contain:layout';
    document.body.append(host);
  }
  const c = el.cloneNode(true);
  Object.assign(c.style, { position: 'absolute', left: '0', top: '0', width: W + 'px', height: H + 'px', transform: 'none', opacity: '1' });
  host.append(c);
  const cs = getComputedStyle(c);
  const base = c.getBoundingClientRect();
  const node = c.firstChild;
  const up = cs.textTransform === 'uppercase';
  const k = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(W * k);
  cv.height = Math.ceil(H * k);
  const ctx = cv.getContext('2d');
  ctx.scale(k, k);
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';
  const asc = ctx.measureText('Hg').fontBoundingBoxAscent;
  // las letras seguidas en la misma línea se dibujan juntas (conserva el interletrado de la tipografía)
  let run = '';
  let rx = 0;
  let ry = 0;
  let rh = 0;
  const flush = () => { if (run.trim()) ctx.fillText(up ? run.toUpperCase() : run, rx, ry + (asc || rh * 0.8)); };
  const r = document.createRange();
  for (let i = 0; node && node.nodeType === 3 && i < node.data.length; i++) {
    const ch = node.data[i];
    if (ch === '\n') { flush(); run = ''; continue; }
    r.setStart(node, i);
    r.setEnd(node, i + 1);
    const b = [...r.getClientRects()].find((q) => q.width > 0 || q.height > 0);
    if (!b) continue;
    const x = b.left - base.left;
    const y = b.top - base.top;
    if (run && Math.abs(y - ry) < 1) run += ch;
    else { flush(); run = ch; rx = x; ry = y; rh = b.height; }
  }
  flush();
  c.remove();
  const url = `url("${cv.toDataURL('image/png')}")`;
  if (cache.size > 60) cache.clear();
  cache.set(key, url);
  return url;
}

export function setLetterMask(box, el) {
  const m = letterMask(el);
  const st = box.style;
  st.webkitMaskImage = m;
  st.maskImage = m;
  st.webkitMaskSize = '100% 100%';
  st.maskSize = '100% 100%';
  st.webkitMaskRepeat = 'no-repeat';
  st.maskRepeat = 'no-repeat';
}
