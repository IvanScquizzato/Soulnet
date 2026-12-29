// Animaciones de los elementos.
// Cada animación da una fase v (en ciclos): con tiempo, t / duración; con scroll, p × ciclos / 2, donde p va de −1
// (el post entra por abajo) a 1 (sale por arriba) y vale 0 con el post al centro; con los dos, la suma.
// En reposo (v = 0) el elemento está en su lugar. La animación es solo visual: no cambia los datos.

const reduceMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

// sets: [{ list: animaciones, p: avance del post, w: peso (para mezclar dos durante la transformación del fondo) }]
// Girar (spin) y Arcoíris (rainbow) son ángulos que crecen sin límite con el tiempo. Al mezclar los de dos posts
// (la transformación del Fondo) no se multiplican por el peso, porque el ángulo acumulado desde que se abrió la página
// daría decenas de vueltas en un tramo corto de scroll: se mezclan como direcciones (la suma de los vectores de cada post,
// con su peso), así pasa de un ángulo al otro por el camino más corto. Con un solo post, el ángulo es el de siempre.
export function animOut(sets, t) {
  const o = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, op: 1, hue: 0 };
  // con "reducir movimiento", las animaciones del usuario no se reproducen (las fijas sí: son el paso entre posts)
  if (reduceMotion.matches) return o;
  let rx = 0;
  let ry = 0;
  let hx = 0;
  let hy = 0;
  for (const { list, p, w } of sets) {
    let turns = 0; // vueltas de spin de este post
    let hueTurns = 0; // y de rainbow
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

// Se aplica a la caja del elemento (así lo que tiene dentro lo acompaña); el cambio de color, solo al elemento.
// El giro y la escala son alrededor del centro del elemento (transform-origin lo pone el renderer).
export function applyAnim(g, el, o, baseOp = 1) {
  const still = o.dx === 0 && o.dy === 0 && o.rot === 0 && o.sx === 1 && o.sy === 1;
  g.style.transform = still ? '' : `translate(${(o.dx * 100).toFixed(3)}%,${(o.dy * 100).toFixed(3)}%) rotate(${(o.rot % 360).toFixed(2)}deg) scale(${o.sx.toFixed(4)},${o.sy.toFixed(4)})`;
  g.style.opacity = baseOp * o.op === 1 ? '' : (baseOp * o.op).toFixed(3);
  const hue = o.hue ? `hue-rotate(${(o.hue % 360).toFixed(1)}deg)` : '';
  if (el && el.style.filter !== hue) el.style.filter = hue;
}

// Lo animado va en su propia capa del navegador: moverlo no vuelve a pintar lo que tiene alrededor.
// Lo que crece o se achica se vuelve a dibujar a su tamaño, para que no se vea borroso; en una pantalla densa no hace falta.
const grows = (a) => a.fx === 'pulse' || a.fx === 'stretch';
export const layerHint = (sets) => ((window.devicePixelRatio || 1) < 2 && sets.some((x) => (x.list || []).some(grows)) ? 'opacity' : 'transform, opacity');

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
export const slotP = (slot) => slotsP([slot])[0];
// Los de varios posts de una vez: se miden todos juntos, antes de escribir nada (medir y escribir de a uno obliga al
// navegador a recalcular la página entera por cada post, en cada cuadro).
export function slotsP(slots) {
  const r = stage && slots.length ? stageArea() : null;
  return slots.map((slot) => {
    if (!stage || !slot) return 0;
    if (profP.has(slot)) return profP.get(slot);
    const q = slot.getBoundingClientRect();
    return Math.max(-1, Math.min(1, (r.top + r.height / 2 - (q.top + q.height / 2)) / (r.height / 2 + q.height / 2)));
  });
}
// Lo que la feed le pone a cada post al deslizar: cuánto se ve lo de Alrededor (--aw) y el enfoque (--focus). Solo se
// escribe si cambió: los posts lejos del centro quedan igual de un cuadro al otro.
export function setSlotVars(slot, aw, focus) {
  const v = [aw.toFixed(3), focus.toFixed(3)];
  ['--aw', '--focus'].forEach((k, i) => { if (slot.style.getPropertyValue(k) !== v[i]) slot.style.setProperty(k, v[i]); });
}

// ---------- un solo bucle para todo lo animado ----------
const reg = new Map(); // caja -> { list, el, slot }
let raf = 0;
let feedTick = null;
let feedOn = false;
let feedUntil = 0; // se repinta el fondo en cada cuadro hasta este momento (al transformarse entre vistas)
let feedKeep = null; // y mientras esto diga que sí (una transformación entre vistas en curso)

// Los posts que están fuera de la pantalla no se animan (con media pantalla de margen, para que al llegar ya estén listos)
const isNear = (slot) => {
  const q = slot.getBoundingClientRect();
  const m = window.innerHeight / 2;
  return q.bottom > -m && q.top < window.innerHeight + m;
};

function tick() {
  raf = 0;
  const t = performance.now() / 1000;
  const on = new Set(); // los posts con algo animado, si se ven
  for (const [g, a] of reg) {
    if (!g.isConnected) { reg.delete(g); continue; }
    if (!a.slot || !a.slot.isConnected) a.slot = g.closest('.slot');
    if (a.slot) on.add(a.slot);
  }
  const ps = slotsP([...on]);
  const pc = new Map([...on].map((s, i) => [s, { p: ps[i], near: isNear(s) }]));
  for (const [g, a] of reg) {
    const q = a.slot && pc.get(a.slot);
    if (!q) continue;
    if (a.near !== q.near) {
      a.near = q.near;
      g.style.willChange = q.near ? layerHint([a]) : '';
      if (a.el) a.el.style.willChange = q.near && a.list.some((x) => x.fx === 'rainbow') ? 'filter' : '';
    }
    if (q.near) applyAnim(g, a.el, animOut([{ list: a.list, p: q.p, w: 1 }], t));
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
  g.style.willChange = '';
  if (a.el) a.el.style.filter = a.el.style.willChange = '';
}

// el fondo de la feed se repinta en cada cuadro mientras tenga algo animado
export function setFeedTick(fn) { feedTick = fn; }
// deja de repintar con `fn`, si sigue siendo la actual (otra vista pudo haber puesto la suya mientras tanto)
export function clearFeedTick(fn) { if (feedTick === fn) { feedTick = null; feedOn = false; } }
export function setFeedAnimated(on) { feedOn = on; if (on) start(); }
// repinta el fondo en cada cuadro durante `ms` (mientras se transforma de una vista a otra)
export function setFeedKeep(fn) { feedKeep = fn; }
export function repaintFeedFor(ms) { feedUntil = Math.max(feedUntil, performance.now() + ms); start(); }
