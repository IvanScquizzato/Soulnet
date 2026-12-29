// Galería: presentación (función pura del estilo) y reproducción de los videos según el scroll.
import { GAL_RATIO } from '@soulnet/model/constants';
import { clipOf } from '@soulnet/model/shapes';
import { slotP } from './anim.js';

// Todas las fotos y videos comparten la caja. "Original" usa la proporción del primero, acotada entre 9:16 y 2:1.
export const galRatioOf = (s, items) => (s.galRatio === 'orig' ? Math.min(2, Math.max(9 / 16, (items[0] || {}).ar || 1)) : GAL_RATIO[s.galRatio]);

// estilo -> presentación: caja, ancho (con margen o al ras de la tarjeta) y recorte con la forma
export function galCss(s, items) {
  return {
    box: { aspectRatio: String(galRatioOf(s, items)), margin: `12px ${s.galWide ? -s.pad : 0}px`, '--fit': s.galFit },
    // con clip-path (no border-radius) así también recorta los videos
    clip: { clipPath: s.galShape === 'rect' ? `inset(0 round ${s.galRadius}px)` : clipOf(s.galShape) },
  };
}

export const reduceMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

// Los videos se reproducen solos, sin sonido y en bucle, mientras su post está centrado (|p| < 0.15) y son los que
// se ven en la galería; se pausan al salir. Con "reducir movimiento" no se reproducen solos (salvo que se toque play).
export function galPlay(root = document) {
  root.querySelectorAll('.gal:not([data-still])').forEach((el) => {
    const slot = el.closest('.slot');
    const on = !!slot && Math.abs(slotP(slot)) < 0.15;
    const i = +el.dataset.i || 0;
    el.querySelectorAll('.gi').forEach((g, j) => {
      const v = g.querySelector('video');
      if (!v) return;
      const cur = on && j === i;
      if (cur && (!reduceMotion.matches || v.dataset.user)) {
        if (v.paused) v.play().catch(() => {});
      } else {
        if (!v.paused) v.pause();
        if (!cur) delete v.dataset.user;
        if (!on && !v.muted) v.muted = true;
      }
    });
  });
}

// Al activar el sonido de un video, se silencia cualquier otro.
export function soloSound(v) {
  document.querySelectorAll('.gal video').forEach((x) => { if (x !== v && !x.muted) x.muted = true; });
}

// Un arrastre de la galería no cuenta como toque (no elige elementos ni abre el teclado).
let swiped = false;
let swipeT = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    if (!swiped) return;
    e.stopPropagation();
    e.preventDefault();
    swiped = false;
  }, true);
}
export function markSwiped() {
  swiped = true;
  clearTimeout(swipeT);
  swipeT = setTimeout(() => { swiped = false; }, 60);
}
