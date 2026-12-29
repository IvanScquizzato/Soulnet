// Transiciones entre vistas, con la View Transitions API del navegador (si no la tiene, o con "reducir movimiento", el
// cambio es inmediato). Cada cambio dice para dónde va:
// - 'fwd' / 'back': avanzar o volver (la vista nueva entra de costado, la vieja sale para el otro lado);
// - 'up' / 'down': abrir o cerrar algo que se apila (Nuevo post, la pantalla de creación, responder): sube y baja.
// - 'swap': cambiar de lista en el mismo lugar ("Para vos / Siguiendo"): nada se desliza; los posts se funden, el Fondo
//   se transforma y lo de Alrededor se desvanece y aparece, como al deslizar de un post al siguiente.
// Lo que está en las dos vistas no se va y vuelve: las barras de vidrio, el Fondo de la pantalla y tu post mientras se
// publica se transforman de una vista a la otra (view-transition-name en app.css). Y el post que se tocó para ver sus
// respuestas ("hero") viaja desde su lugar en la feed hasta arriba de sus respuestas, y de vuelta.
import { flushSync } from 'react-dom';
import { fondoNow, fondoFrom, fondoGo, fondoEnd } from '../render/feed.js';
import { repaintFeedFor } from '../render/anim.js';
import { desk } from './desk.js';

export const canVT = typeof document !== 'undefined' && !!document.startViewTransition;
if (typeof document !== 'undefined' && !canVT) document.documentElement.classList.add('novt');
const reduce = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

let hero = null;
let heroHint = null;
// el post que se va a transformar en la vista siguiente (por su id). `el`: la tarjeta que se tocó, si no es la del post
// en su lugar de la feed (la mini de una cita, que viaja y crece hasta arriba de las respuestas del citado)
export const setHero = (id, el = null) => { heroHint = el || (id === hero ? heroHint : null); hero = id; };

function heroEl() {
  if (!hero) return null;
  const vh = window.innerHeight;
  // solo si se ve: si está fuera de la pantalla, no viaja desde ahí
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < vh && r.height > 0;
  };
  if (heroHint && heroHint.isConnected && seen(heroHint)) return heroHint;
  const id = CSS.escape(hero);
  for (const el of document.querySelectorAll(`.slot[data-pid="${id}"] .post`)) if (seen(el)) return el;
  // si no está en la vista como post, la mini de una cita que lo muestra (al volver de sus respuestas)
  for (const el of document.querySelectorAll(`.qt[data-qid="${id}"] .post`)) if (seen(el)) return el;
  return null;
}
const clearHero = () => {
  for (const el of document.querySelectorAll('.post')) if (el.style.viewTransitionName === 'hero') el.style.viewTransitionName = '';
};

// Lo de Alrededor del post centrado (el que se ve): el de detrás (.aw, fuera de la tarjeta) y el de delante (.aw.af,
// dentro de ella). Al cambiar de vista se comporta como al deslizar de un post al siguiente: lo del post que se va se
// desvanece en su lugar mientras aparece lo del que llega (no se desliza con el contenido). Si el post centrado es el
// mismo en las dos vistas (el que se tocó para ver sus respuestas, tu post mientras publicás), viaja con él.
function centeredAround() {
  let best = null;
  let bw = 0.5;
  // (lo de Alrededor de un perfil va con su tarjeta)
  for (const sl of document.querySelectorAll('.slot:not(.prf):not(.dback *)')) {
    const w = parseFloat(sl.style.getPropertyValue('--aw'));
    if (w >= bw) { best = sl; bw = w; }
  }
  if (!best) return null;
  return {
    id: best.dataset.pid || (best.classList.contains('mine') ? 'mine' : null),
    back: best.querySelector('.aw:not(.af)'),
    front: best.querySelector('.aw.af'),
    pie: best.querySelector('.post > .pa'),
  };
}
// El pie del post va siempre encima de todo lo del post, también de lo de Alrededor que va delante. Como eso va en su
// propia capa, el pie del post centrado también: se va o llega igual que el contenido (las mismas animaciones, con el
// mismo centro para achicarse: el del contenido, que se pasa en --<nombre>-o), o viaja con el post si es el mismo.
function nameAround(c, pre, pie) {
  if (!c) return;
  if (c.back) c.back.style.viewTransitionName = pre + '-b';
  if (c.front) c.front.style.viewTransitionName = pre + '-f';
  if (c.pie) {
    c.pie.style.viewTransitionName = pie;
    const st = c.pie.closest('.stage') || document.documentElement;
    const a = st.getBoundingClientRect();
    const b = c.pie.getBoundingClientRect();
    document.documentElement.style.setProperty(`--${pie}-o`, `${a.left + a.width / 2 - b.left}px ${a.top + a.height / 2 - b.top}px`);
  }
}
const clearAround = () => {
  for (const el of document.querySelectorAll('.aw, .post > .pa')) if (el.style.viewTransitionName) el.style.viewTransitionName = '';
};

// Las barras de vidrio de cada vista (las de nombre topbar, nav y np-panel): cuáles hay y si son de vidrio. Con eso,
// app.css pone el desenfoque en la capa que une las dos capturas (html.vtp-<nombre>) o en la captura que entra o sale
// (html.vto-<nombre>).
// (dnav, dtop, dfield y dbody: los menús de escritorio)
const BARS = { topbar: '.gtop', nav: '.gnav', sfield: '.sfield:not(.dbar)', dnav: '.dnav', dtop: '.dbar:not(.sfield)', dfield: '.dbar.sfield', dbody: '.dpanel .dcard', 'np-panel': '.npsheet, .wbar, .app>.ctl' };
const scanBars = () => Object.fromEntries(Object.entries(BARS).map(([n, q]) => {
  const el = document.querySelector(q);
  return [n, el ? { glass: el.classList.contains('gbar') } : null];
}));
const clearBarCls = (root) => { for (const c of [...root.classList]) if (/^vt[po]-/.test(c)) root.classList.remove(c); };
function markBars(root, a, b) {
  for (const n of Object.keys(BARS)) {
    const x = a[n];
    const y = b[n];
    if (x && y) { if (x.glass || y.glass) root.classList.add('vtp-' + n); } else if ((x && x.glass) || (y && y.glass)) root.classList.add('vto-' + n);
  }
}

// Mientras se captura la vista nueva, el navegador no pinta: si se capturara enseguida, la vista entraría vacía
// ("Cargando…") y su contenido aparecería de golpe al terminar. Se espera a que tenga su contenido: que no quede ningún
// "Cargando…" y que nada cambie por un momento (con un máximo, para que tocar nunca se sienta trabado). Se usa
// setTimeout y no requestAnimationFrame, que también se pausa mientras tanto.
function settle(max = 350) {
  return new Promise((res) => {
    const t0 = performance.now();
    let last = t0;
    const mo = new MutationObserver(() => { last = performance.now(); });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    const tick = () => {
      const now = performance.now();
      // "Cargando…" visible, o una pantalla que avisa que le falta algo (data-loading)
      const loading = document.querySelector('.gload, [data-loading]');
      // quieto un cuadro alcanza: la respuesta al toque tiene que ser rápida (lo que tarda es lo que viene de la API)
      if (now - t0 >= max || (!loading && now - last >= 18)) { mo.disconnect(); res(); } else setTimeout(tick, 6);
    };
    setTimeout(tick, 6);
  });
}

let running = null;
// la transición que todavía no empezó a animarse: está capturando la vista vieja o armando la nueva
let pending = null; // { queue: [cambios], inUpdate, merged }
// una transición está armando su vista nueva: lo que aparece ahora entra con ella (no necesita su propia animación)
export const vtPreparing = () => !!(pending && pending.inUpdate);
// un cambio sin transición: si hay una por armar su vista, entra en ella después de lo que ya espera (si no, lo pisaría)
export const vtless = (update) => { if (pending && !pending.inUpdate) pending.queue.push(update); else update(); };

// Si llega otro cambio antes de que la transición empiece a animarse (por ejemplo, tocar Perfil mientras Mis estilos
// todavía se prepara), no se arranca otra: el cambio entra en la misma, que va de lo que se veía a donde se termina.
// Así nunca hay dos transiciones pisándose (cortar una muestra su final de golpe, y la siguiente tiene que esperar).
// Si ya se estaba animando, se corta y empieza la nueva.
// opts.cls: una clase que lleva <html> mientras dura (por ejemplo, 'vt-tabs': al cambiar de pestaña en el perfil, la
// cabecera queda quieta y solo se desliza lo de abajo)
// opts.flat: en escritorio, lo que se abre o se cierra (Nuevo post, la pantalla de creación) va encima de toda la vista: sube o
// baja entero, y lo de atrás solo se funde (desk.css, html.vt-flat). En el celular no cambia nada.
export function vt(update, dir = 'fwd', opts = {}) {
  if (!canVT || reduce()) { update(); return; }
  const root = document.documentElement;
  if (pending) {
    // cambió más de una vez: se puede terminar en la misma vista, así que solo se funde
    pending.merged = true;
    root.dataset.nav = 'fade';
    if (pending.inUpdate) update(); else pending.queue.push(update);
    return;
  }
  if (running) running.skipTransition();
  root.dataset.nav = dir;
  // mientras dura, las barras de vidrio no desenfocan lo de atrás (app.css, html.vting): Chrome dibuja ese desenfoque
  // en un rectángulo que se sale de la pastilla redondeada, un recuadro borroso alrededor de las barras
  root.classList.add('vting');
  root.classList.remove('vtf');
  for (const c of [...root.classList]) if (c.startsWith('vt-')) root.classList.remove(c);
  clearBarCls(root);
  const oldBars = scanBars();
  if (opts.cls) root.classList.add(opts.cls);
  const flat = !!opts.flat && desk().on;
  if (flat) root.classList.add('vt-flat');
  // el Fondo que se ve ahora: el de la vista nueva se transforma desde este, como al deslizar de un post al siguiente
  const from = flat ? null : fondoNow();
  let fh = null;
  clearHero();
  clearAround();
  const oldAround = flat ? null : centeredAround();
  nameAround(oldAround, 'aw', 'pie');
  const a = flat ? null : heroEl();
  if (a) a.style.viewTransitionName = 'hero';
  const p = { queue: [update], inUpdate: false, merged: false };
  pending = p;
  const t = document.startViewTransition(async () => {
    clearHero();
    p.inUpdate = true;
    // mientras se arma, la vista nueva pinta el Fondo viejo; la transformación arranca cuando la transición se ve
    fh = fondoFrom(from);
    try {
      flushSync(() => { for (const u of p.queue) u(); });
      p.queue = [];
      await settle();
    } finally {
      // lo que todavía llegue va como cualquier cambio (ya no entra en esta captura)
      if (pending === p) pending = null;
    }
    const b = flat ? null : heroEl();
    if (b) b.style.viewTransitionName = 'hero';
    clearAround();
    const newAround = flat ? null : centeredAround();
    const same = !!(oldAround && newAround && newAround.id && newAround.id === oldAround.id);
    nameAround(newAround, same ? 'aw' : 'awn', same ? 'pie' : 'pien');
    // si la vista nueva no tiene Fondo (Mis estilos), el viejo se funde como cualquier captura
    if (fh && !document.querySelector('.fv>.fbg, .dfr>.fbg')) { fondoEnd(fh); fh = null; }
    // con Fondo en las dos vistas, no se funden las capturas: se ve en vivo el de la nueva, que se transforma
    if (fh) root.classList.add('vtf');
    markBars(root, oldBars, scanBars());
  });
  running = t;
  // si otra transición la reemplaza, el navegador rechaza estas promesas: no es un error
  t.ready.then(() => {
    fondoGo(fh);
    // Mientras dura la transición, la vista nueva no se puede tocar (Chrome no lo deja, ni con pointer-events). Así que
    // se da por terminada en cuanto ya llegó: al 85% del tiempo, con la curva de app.css (--vt-e), todo está a más del
    // 99% de su recorrido y lo que falta no se ve. El Fondo, que se pinta en vivo, termina solo.
    const anims = document.getAnimations().filter((x) => x.effect && x.effect.pseudoElement && x.effect.pseudoElement.startsWith('::view-transition'));
    const end = Math.max(0, ...anims.map((x) => Number(x.effect.getComputedTiming().endTime) || 0));
    if (end > 0) {
      setTimeout(() => {
        // (si alguien las pausó, por ejemplo para revisarlas cuadro por cuadro, no se corta)
        if (running === t && !anims.some((x) => x.playState === 'paused')) t.skipTransition();
      }, end * 0.85);
    }
  }, () => { fondoEnd(fh); repaintFeedFor(60); });
  t.updateCallbackDone.catch(() => {});
  t.finished.catch(() => {}).finally(() => {
    if (pending === p) pending = null;
    if (running !== t) return;
    running = null;
    clearHero();
    clearAround();
    delete root.dataset.nav;
    root.classList.remove('vting');
    root.classList.remove('vtf');
    if (opts.cls) root.classList.remove(opts.cls);
    root.classList.remove('vt-flat');
    clearBarCls(root);
  });
}
