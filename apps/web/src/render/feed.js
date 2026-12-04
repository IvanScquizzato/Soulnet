import { resolveKeep } from '@soulnet/model/keep';
// Fondo de la feed: fijo en la pantalla, detrás de todo. Al deslizar, cada elemento de Fondo de un post se transforma
// en el del mismo número del post siguiente.
// Render (distinto del de Post y Alrededor, para que las formas se puedan transformar): toda forma es un polígono de
// 64 puntos en una caja de (w + soft) × (h + soft); transformar una forma en otra es interpolar punto a punto.
// En las figuras, la transición es un desenfoque de soft × (ancho + alto de su referencia) / 8 px.
// Se pinta directo en el DOM porque cambia en cada cuadro mientras se desliza o hay algo animado.
import { mixHex } from '@soulnet/model/color';
import { samplePts, polyCSS } from '@soulnet/model/shapes';
import { kidsOf, roots } from '@soulnet/model/tree';
import { resolveTS, lookCss, texBackground } from './look.js';
import { animOut, applyAnim, repaintFeedFor, setFeedKeep } from './anim.js';
import { setLetterMask } from './letters.js';

const lerp = (a, b, t) => a + (b - a) * t;

// elemento de Fondo -> forma intermedia, con lo que tiene dentro. `p`: avance del post (para las animaciones con scroll).
// `assets`: las imágenes de ese post (id -> url); si no se da, se usan las de ctx.assets al pintar.
export function toF(l, s, p = 0, mine = false, assets = null) {
  const f = {
    id: l.id, mine, kind: l.kind, tex: l.tex, color: l.color, alpha: l.alpha, scale: l.scale,
    x: l.x, y: l.y, w: l.w, h: l.h, soft: l.soft, pts: samplePts(l.kind === 'text' ? 'rect' : l.shape), op: 1,
    anim: [{ list: l.anims || [], p, w: 1 }],
    kids: kidsOf(s, l).map((k) => toF(k, s, p, mine, assets)),
  };
  if (l.kind === 'image') { f.src = l.src; f.fit = l.fit; if (assets) f.url = assets[l.src] || null; }
  if (l.kind === 'text') { f.text = l.text; f.align = l.align; f.look = resolveTS(s, l.ts); f.leading = s.leading; }
  return f;
}
// screen: { W, H } de la pantalla (para lo que mantiene su forma: su alto se resuelve para el tamaño real)
export function feedF(s, p = 0, mine = false, assets = null, screen = null) {
  if (!s) return [];
  const rs = screen ? resolveKeep(s, null, screen).s : s;
  return roots(rs, 'feed').map((l) => toF(l, rs, p, mine, assets));
}

const compatible = (a, b) => a.kind === b.kind && (
  a.kind === 'fig' || a.kind === 'group'
  || (a.kind === 'tex' && a.tex === b.tex)
  || (a.kind === 'image' && a.src === b.src && a.url === b.url)
  || (a.kind === 'text' && a.text === b.text && a.look.font === b.look.font));

// Elemento por elemento: si son compatibles se interpolan (también lo que tienen dentro, con la misma regla);
// si no, uno se desvanece mientras aparece el otro. Las animaciones de los dos se mezclan con el mismo avance.
export function morph(A, B, t) {
  const out = [];
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) {
    const a = A[i];
    const b = B[i];
    if (a && b && compatible(a, b)) {
      const o = {
        ...a, x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t), soft: lerp(a.soft, b.soft, t),
        pts: a.pts.map((q, k) => [lerp(q[0], b.pts[k][0], t), lerp(q[1], b.pts[k][1], t)]),
        op: lerp(a.op ?? 1, b.op ?? 1, t), kids: morph(a.kids, b.kids, t),
        anim: [...a.anim.map((x) => ({ ...x, w: x.w * (1 - t) })), ...b.anim.map((x) => ({ ...x, w: x.w * t }))],
      };
      if (a.color && b.color) o.color = mixHex(a.color, b.color, t);
      if (a.kind === 'tex') { o.alpha = lerp(a.alpha, b.alpha, t); o.scale = lerp(a.scale, b.scale, t); }
      if (a.kind === 'text') o.look = { ...a.look, size: lerp(a.look.size, b.look.size, t), color: mixHex(a.look.color, b.look.color, t) };
      out.push(o);
    } else {
      if (a) out.push({ ...a, op: (a.op ?? 1) * (1 - t) });
      if (b) out.push({ ...b, op: (b.op ?? 1) * t });
    }
  }
  return out;
}

// El avance de un perfil y, mientras el primer post no llegó al centro, cuánto pesa su Fondo y cuál se ve
// (docs/editor-de-perfil.md, "Al recorrer el perfil"). `top`: cuánto se deslizó; `s1`: el desplazamiento con el que el
// primer post queda al centro (null: no hay posts, el Fondo queda fijo).
const smooth = (t) => t * t * (3 - 2 * t);
export function profileScroll(top, s1) {
  const p = s1 === null ? 0 : Math.max(0, top) / Math.max(1, s1);
  return { p, w: 1 - smooth(Math.min(1, p)) };
}
// enfoque: cuánto se ve lo que está a una distancia `d` del centro (hasta 25%)
export const focusOf = (d) => 1 - 0.75 * smooth(Math.min(1, Math.max(0, (d - 0.15) / 0.45)));

export const hasAnim = (l) => l.anim.some((a) => a.list.length) || l.kids.some(hasAnim);

// ---------- el Fondo al pasar de una vista a otra ----------
// Al cambiar de vista, el Fondo se transforma igual que al deslizar de un post al siguiente: el de la vista nueva se
// pinta interpolando (morph) desde el que se veía hasta el suyo, elemento por elemento. Lo usan las transiciones entre
// vistas (app/vt.js); la feed y el editor pintan su Fondo con paintFondo.
let lastFondo = null; // lo último que se pintó: { box, ls, assets }
let hand = null; // la transformación en curso: { from, t0, dur }
// mientras está en curso (y ya se ve), el Fondo se repinta en cada cuadro
// (con un límite, por si la vista que la pintaba ya no está)
setFeedKeep(() => !!(hand && hand.go && performance.now() - hand.go < 4000));
// la misma duración y la misma curva que lo que llega en las transiciones (app.css, --vt-in y --vt-e: frena sin cola)
export const VT_MS = 300;
const easeOut = (t) => 1 - (1 - t) ** 3;
// las imágenes con su url (el Fondo viejo puede venir de una vista que las resolvía con sus propios assets)
const withUrls = (ls, assets) => ls.map((l) => ({
  ...l,
  ...(l.kind === 'image' && l.url === undefined ? { url: (assets && assets[l.src]) || null } : null),
  kids: withUrls(l.kids || [], assets),
}));
// el Fondo que se ve ahora (null si no hay ninguno en pantalla)
export function fondoNow() {
  return lastFondo && lastFondo.box.isConnected ? withUrls(lastFondo.ls, lastFondo.assets) : null;
}
// prepara una transformación desde `from`: queda quieta en `from` hasta fondoGo. Devuelve su marca.
export function fondoFrom(from, dur = VT_MS) {
  hand = from ? { from, t0: null, go: 0, dur } : null;
  return hand;
}
// la transición ya se ve: la transformación arranca (o, si la vista nueva todavía no tiene posts, cuando lleguen)
export function fondoGo(h) {
  if (!h || hand !== h || h.go) return;
  h.go = performance.now();
  // toda la transformación (y un poco más): aunque el primer cuadro tarde, alguien la pinta
  repaintFeedFor(h.dur + 250);
}
// termina (o cancela) esa transformación, si sigue siendo la actual
export function fondoEnd(h) { if (h && hand === h) hand = null; }
// ctx.wait: la vista todavía no tiene qué mostrar (cargando): el Fondo viejo se queda quieto, no se desvanece a la nada
export function paintFondo(box, ls, RW, RH, ctx) {
  let out = ls;
  const h = hand;
  if (h) {
    const now = performance.now();
    if (ctx.wait) {
      // si nunca llega (un error), al rato se deja
      if (h.go && now - h.go > 2500) hand = null;
      else out = h.t0 == null ? h.from : morph(h.from, ls, easeOut(Math.min(1, (now - h.t0) / h.dur)));
    } else {
      if (h.go && h.t0 == null) h.t0 = now;
      const k = h.t0 == null ? 0 : (now - h.t0) / h.dur;
      if (k >= 1) hand = null;
      else out = morph(h.from, ls, easeOut(Math.max(0, k)));
    }
  }
  lastFondo = { box, ls: out, assets: ctx.assets };
  paintFeedList(box, out, RW, RH, ctx);
  // se sigue repintando hasta que termine (no por un tiempo fijo: si se pierden cuadros, no queda a mitad de camino)
  if (hand && hand.go) repaintFeedFor(250);
}

// Cada elemento: caja (opacidad y animación) > [desenfoque > forma] + caja recortada con lo que tiene dentro.
// ctx: { assets, t (segundos), dim(f) -> { dim, anc } }
export function paintFeedList(box, ls, RW, RH, ctx) {
  while (box.children.length < ls.length) {
    const g = document.createElement('div');
    const bl = document.createElement('div');
    g.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    bl.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    bl.append(document.createElement('div'));
    g.append(bl);
    box.append(g);
  }
  while (box.children.length > ls.length) box.lastChild.remove();
  ls.forEach((l, i) => {
    const g = box.children[i];
    const bl = g.firstChild;
    const el = bl.firstChild;
    const st = el.style;
    const pad = l.kind === 'text' ? 0 : l.soft;
    const bw = l.w + pad;
    const bh = l.h + pad;
    g.style.transformOrigin = `${l.x * 100}% ${l.y * 100}%`;
    const d = ctx.dim(l);
    g.classList.toggle('sdim', d.dim);
    el.classList.toggle('sdim', d.anc);
    st.cssText = 'position:absolute';
    st.left = (l.x - bw / 2) * 100 + '%';
    st.top = (l.y - bh / 2) * 100 + '%';
    st.width = bw * 100 + '%';
    st.height = bh * 100 + '%';
    bl.style.filter = 'none';
    if (l.kind !== 'text') {
      st.clipPath = polyCSS(l.pts);
      if (el.firstChild) el.textContent = '';
    }
    if (l.kind === 'group') st.display = 'none';
    else if (l.kind === 'text') {
      Object.assign(st, lookCss(l.look, l.align, l.leading));
      if (el.textContent !== l.text) el.textContent = l.text;
    } else if (l.kind === 'image') {
      const src = l.url !== undefined ? l.url : ctx.assets && ctx.assets[l.src];
      Object.assign(st, { backgroundImage: src ? `url("${src}")` : 'none', backgroundColor: src ? '' : 'rgba(127,127,127,.35)', backgroundSize: l.fit, backgroundPosition: 'center', backgroundRepeat: 'no-repeat' });
    } else if (l.kind === 'tex') {
      // las texturas no se desenfocan (el patrón se perdería)
      Object.assign(st, texBackground(l.tex, l.color, l.alpha, Math.round(l.scale)));
    } else {
      st.background = l.color;
      if (l.soft > 0.001) bl.style.filter = `blur(${((l.soft * (RW + RH)) / 8).toFixed(1)}px)`;
    }
    let clip = g.children[1];
    if (l.kids && l.kids.length) {
      if (!clip) { clip = document.createElement('div'); g.append(clip); }
      clip.style.cssText = `position:absolute;left:${(l.x - l.w / 2) * 100}%;top:${(l.y - l.h / 2) * 100}%;width:${l.w * 100}%;height:${l.h * 100}%;pointer-events:none`
        + (l.kind === 'group' ? '' : ';overflow:hidden') + (l.kind === 'text' || l.kind === 'group' ? '' : `;clip-path:${polyCSS(l.pts)}`);
      paintFeedList(clip, l.kids, RW * l.w, RH * l.h, ctx);
      if (l.kind === 'text') setLetterMask(clip, el);
    } else if (clip) clip.remove();
    applyAnim(g, l.kind === 'group' ? (g.children[1] || el) : el, animOut(l.anim, ctx.t), l.op);
  });
}
