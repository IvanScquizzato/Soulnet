// Escritorio (docs/interfaz.md, "Escritorio"): en ventanas de 1000 px de ancho o más, y más anchas que altas, los menús van a
// los costados de la columna de posts, que es la del celular (390 px) escalada entera por `k`.
// Las medidas quedan en <html>: las clases `desk` y `desk-s` (ventana angosta: la barra va solo con íconos) y las variables
// --k (la escala de la columna) y --cx (dónde está su centro).
import { createContext, useContext, useSyncExternalStore } from 'react';

const MIN_W = 1000;
const WIDE = 1280; // desde acá, la barra de navegación lleva los nombres
const PAD = 16; // el margen alrededor y entre las partes
const COL = 390;
export const scaleFor = (H, free = Infinity) => Math.max(1, Math.min(1.4, H / 700, (free - 48) / COL)); // *ajustable*

// las medidas de una ventana de escritorio de W × H
export function measure(W, H) {
  const narrow = W < WIDE;
  const nav = narrow ? 76 : 232;
  const panel = narrow ? 300 : 340;
  const free = W - 4 * PAD - nav - panel;
  return { narrow, nav, panel, k: scaleFor(H, free), cx: 2 * PAD + nav + free / 2 };
}

let state = { on: false, narrow: false, k: 1 };
const subs = new Set();
function read() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const on = W >= MIN_W && W > H;
  const m = measure(W, H);
  const next = { on, narrow: on && m.narrow, k: on ? m.k : 1 };
  const root = document.documentElement;
  root.classList.toggle('desk', on);
  root.classList.toggle('desk-s', next.narrow);
  root.style.setProperty('--k', next.k);
  root.style.setProperty('--cx', m.cx + 'px');
  if (next.on === state.on && next.narrow === state.narrow && next.k === state.k) return;
  state = next;
  for (const f of subs) f();
}
if (typeof window !== 'undefined') {
  read();
  window.addEventListener('resize', read);
}
export const desk = () => state;
export const useDesk = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, desk);

// Los menús de los costados (Shell.jsx): `on` y los lugares del panel donde cada vista pone lo suyo: `top` (lo que en el
// celular va en la barra de arriba) y `body` (lo de abajo). Lo que se abre como columna de 390 px (Nuevo post) no los tiene.
export const NO_SHELL = { on: false, top: null, body: null };
export const ShellCtx = createContext(NO_SHELL);
export const useShell = () => useContext(ShellCtx);

// ---------- la vista de atrás ----------
// Nuevo post se abre sobre la vista en la que se estaba, atenuada: es una copia quieta de lo que se veía.
let shot = null; // { node, scrolls }
export const backdrop = () => shot;
export function takeBackdrop() {
  shot = null;
  const scr = state.on && document.querySelector('.scr:not(.npd)');
  if (!scr) return;
  const node = scr.cloneNode(true);
  const from = [...scr.querySelectorAll('*')];
  const scrolls = [...node.querySelectorAll('*')].flatMap((el, i) => {
    const o = from[i];
    for (const a of ['id', 'data-pid', 'data-qid', 'data-loading', 'role', 'aria-live']) el.removeAttribute(a);
    el.style.viewTransitionName = '';
    return o.scrollTop || o.scrollLeft ? [[el, o.scrollTop, o.scrollLeft]] : [];
  });
  node.querySelectorAll('.gload, .gmenu, .gsheet, .wbar').forEach((el) => el.remove());
  shot = { node, scrolls };
}
