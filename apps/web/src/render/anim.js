// Animaciones de los elementos.
// Cada animación da una fase v (en ciclos): con tiempo, t / duración; con scroll, p × ciclos / 2, donde p va de −1
// (el post entra por abajo) a 1 (sale por arriba) y vale 0 con el post al centro; con los dos, la suma.
// En reposo (v = 0) el elemento está en su lugar. La animación es solo visual: no cambia los datos.

const reduceMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

// sets: [{ list: animaciones, p: avance del post, w: peso (para mezclar dos durante la transformación del fondo) }]
export function animOut(sets, t) {
  const o = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, op: 1, hue: 0 };
  // con "reducir movimiento", las animaciones del usuario no se reproducen (las fijas sí: son el paso entre posts)
  if (reduceMotion.matches) return o;
  for (const { list, p, w } of sets) {
    for (const a of list || []) {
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
        case 'spin': o.rot += 360 * v * w; break;
        case 'blink': o.op *= 1 - (m * (1 - C)) / 2; break;
        case 'rainbow': o.hue += 360 * v * w; break;
        default: break;
      }
    }
  }
  return o;
}

// Se aplica a la caja del elemento (así lo que tiene dentro lo acompaña); el cambio de color, solo al elemento.
// El giro y la escala son alrededor del centro del elemento (transform-origin lo pone el renderer).
export function applyAnim(g, el, o, baseOp = 1) {
  const still = o.dx === 0 && o.dy === 0 && o.rot === 0 && o.sx === 1 && o.sy === 1;
  g.style.transform = still ? '' : `translate(${(o.dx * 100).toFixed(3)}%,${(o.dy * 100).toFixed(3)}%) rotate(${(o.rot % 360).toFixed(2)}deg) scale(${o.sx.toFixed(4)},${o.sy.toFixed(4)})`;
  g.style.opacity = baseOp * o.op === 1 ? '' : (baseOp * o.op).toFixed(3);
  const hue = o.hue ? `hue-rotate(${(o.hue % 360).toFixed(1)}deg)` : '';
  if (el && el.style.filter !== hue) el.style.filter = hue;
}

// ---------- avance del scroll de un post ----------
let stage = null;
let stageView = null;
// view (opcional): (stage) => { top, bottom }, lo que tapan arriba y abajo las barras o las hojas (px). El centro es el
// del espacio libre entre ellas (por ejemplo, en Nuevo post, entre la barra de arriba y la hoja para elegir el estilo).
export const setStage = (el, view = null) => { stage = el; stageView = view; };
// el espacio libre de la feed, en coordenadas de la pantalla: { top, height }
export function stageArea(el = stage, view = el === stage ? stageView : null) {
  const r = el.getBoundingClientRect();
  const v = view ? view(el) : null;
  const top = v ? Math.max(0, v.top) : 0;
  const bottom = v ? Math.max(0, v.bottom) : 0;
  return { top: r.top + top, height: Math.max(1, r.height - top - bottom) };
}
// −1 entrando por abajo, 0 al centro, 1 saliendo por arriba
// La cabecera de un perfil tiene su propio avance (docs/editor-de-perfil.md): 0 arriba de todo y 1 con el primer post al
// centro; lo pone la feed al deslizar.
const profP = new WeakMap();
export const setProfileP = (slot, p) => { profP.set(slot, p); };
export function slotP(slot) {
  if (!stage || !slot) return 0;
  if (profP.has(slot)) return profP.get(slot);
  const r = stageArea();
  const q = slot.getBoundingClientRect();
  return Math.max(-1, Math.min(1, (r.top + r.height / 2 - (q.top + q.height / 2)) / (r.height / 2 + q.height / 2)));
}

// ---------- un solo bucle para todo lo animado ----------
const reg = new Map(); // caja -> { list, el, slot }
let raf = 0;
let feedTick = null;
let feedOn = false;
let feedUntil = 0; // se repinta el fondo en cada cuadro hasta este momento (al transformarse entre vistas)
let feedKeep = null; // y mientras esto diga que sí (una transformación entre vistas en curso)

function tick() {
  raf = 0;
  const t = performance.now() / 1000;
  const pc = new Map();
  for (const [g, a] of reg) {
    if (!g.isConnected) { reg.delete(g); continue; }
    if (!a.slot || !a.slot.isConnected) a.slot = g.closest('.slot');
    if (!a.slot) continue;
    if (!pc.has(a.slot)) pc.set(a.slot, slotP(a.slot));
    applyAnim(g, a.el, animOut([{ list: a.list, p: pc.get(a.slot), w: 1 }], t));
  }
  const forced = performance.now() < feedUntil + 50 || !!(feedKeep && feedKeep());
  if ((feedOn || forced) && feedTick) feedTick();
  if (reg.size || feedOn || forced) start();
}
function start() { if (!raf) raf = requestAnimationFrame(tick); }

// Registra (o actualiza) un elemento animado. Solo se animan los que están en un post de la feed (o en un perfil).
export function register(g, el, list) {
  if (!g) return;
  if (!list || !list.length) { unregister(g); return; }
  const slot = g.closest('.slot');
  if (!slot) { unregister(g); return; }
  reg.set(g, { list, el, slot });
  applyAnim(g, el, animOut([{ list, p: slotP(slot), w: 1 }], performance.now() / 1000));
  start();
}
export function unregister(g) {
  const a = reg.get(g);
  if (!a) return;
  reg.delete(g);
  g.style.transform = '';
  g.style.opacity = '';
  if (a.el) a.el.style.filter = '';
}

// el fondo de la feed se repinta en cada cuadro mientras tenga algo animado
export function setFeedTick(fn) { feedTick = fn; }
// deja de repintar con `fn`, si sigue siendo la actual (otra vista pudo haber puesto la suya mientras tanto)
export function clearFeedTick(fn) { if (feedTick === fn) { feedTick = null; feedOn = false; } }
export function setFeedAnimated(on) { feedOn = on; if (on) start(); }
// repinta el fondo en cada cuadro durante `ms` (mientras se transforma de una vista a otra)
export function setFeedKeep(fn) { feedKeep = fn; }
export function repaintFeedFor(ms) { feedUntil = Math.max(feedUntil, performance.now() + ms); start(); }
