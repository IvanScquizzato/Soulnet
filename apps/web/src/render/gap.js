// Espacio entre posts (CLAUDE.md, "Espacio entre posts"): lo de Alrededor del post centrado nunca tapa a los de al lado.
// Entre un post A y el siguiente, B: 64 px + máx(cuánto sobresale lo de Alrededor de A por debajo, cuánto sobresale lo
// de Alrededor de B por arriba). Se mide con la caja de cada elemento de Alrededor de primer nivel, con su transición,
// lo que tiene dentro y el recorrido máximo de sus animaciones (si gira, el círculo que encierra su caja).
import { kidsOf, aroundOf } from '@soulnet/model/tree';
import { TABS_H } from '@soulnet/model/constants';
import { resolveKeep } from '@soulnet/model/keep';

export const POST_GAP = 64;

// La caja que puede llegar a ocupar un elemento, en px, respecto de su referencia de W × H px.
// Lo que está dentro de una figura, textura, imagen o texto queda recortado por él; dentro de un grupo, no.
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
    const ks = kidsOf(s, l).map((k) => reach(s, k, gw, gh));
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
  // recorrido máximo de las animaciones (desplazamientos en fracciones de la referencia)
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

// Cuánto sobresale lo de Alrededor de un post por arriba y por abajo (px; 0 si no sobresale). `s` null: post borrado.
export function overhang(s, W, H) {
  const out = { top: 0, bottom: 0 };
  if (!s || !W || !H) return out;
  s = resolveKeep(s, { W, H }).s;
  for (const l of [...aroundOf(s, false), ...aroundOf(s, true)]) {
    const b = reach(s, l, W, H);
    if (!b) continue;
    out.top = Math.max(out.top, -b.t);
    out.bottom = Math.max(out.bottom, b.b - H);
  }
  return out;
}

// Cuánto sobresale lo de Alrededor de un perfil por arriba de la tarjeta y por debajo de la barra de pestañas (px).
// `el`: la cabecera (.prf).
export function profileOverhang(s, el) {
  const card = el && el.querySelector('.post');
  if (!s || !card) return { top: 0, bottom: 0 };
  const o = overhang(s, card.offsetWidth, card.offsetHeight);
  return { top: o.top, bottom: Math.max(0, o.bottom - s.tabGap - TABS_H) };
}

// Pone el margen de arriba de cada lugar de la feed. `items`: [{ el (lo que lleva el margen), card (la tarjeta del
// post, o null), s }]. `head`: hay algo antes del primer post (una cabecera, un rótulo).
// Entre la cabecera y el primer post: 26 px más lo que sobresalga lo de Alrededor del primer post por arriba.
// `headOver`: lo que sobresale lo de Alrededor de la cabecera por debajo de ella (un perfil con versión de perfil).
export function spacePosts(items, { head = false, headGap = 26, headOver = 0 } = {}) {
  const ov = items.map((it) => (it.card ? overhang(it.s, it.card.offsetWidth, it.card.offsetHeight) : { top: 0, bottom: 0 }));
  items.forEach((it, i) => {
    if (!it.el) return;
    const m = i === 0 ? (head ? headGap + Math.max(headOver, ov[0].top) : 0) : POST_GAP + Math.max(ov[i - 1].bottom, ov[i].top);
    const px = Math.round(m) + 'px';
    if (it.el.style.marginTop !== px) it.el.style.marginTop = px;
    it.el.style.setProperty('--gap', px);
  });
  return ov;
}
