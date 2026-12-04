// Lo que comparten las hojas (entrar, los filtros de la búsqueda): el teclado del celular, arrastrarlas para cerrarlas y el foco.
import { useEffect, useRef, useState } from 'react';

// Cuánto tapa el teclado del celular, que no achica lo que está fijo en la pantalla (iOS).
export function useKeyboard() {
  const [h, setH] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const fit = () => setH(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    fit();
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, []);
  return h;
}

// Arrastrar la hoja hacia abajo la cierra (menos desde un campo de texto, para poder elegir lo escrito).
// `from`: desde dónde se la puede arrastrar, si no es desde cualquier lugar (una hoja con contenido que se desliza).
export function useDragDown(ref, onClose, from = null) {
  const drag = useRef(null);
  const stop = useRef(false); // lo que sigue a un arrastre no es un toque
  const set = (y, anim) => {
    const el = ref.current;
    if (!el) return;
    el.style.transition = anim ? 'transform .25s cubic-bezier(.22,.9,.24,1)' : 'none';
    el.style.transform = y ? `translateY(${y}px)` : '';
  };
  const end = (e) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.on) return;
    const y = e.clientY - d.y;
    const fast = y / Math.max(1, e.timeStamp - d.t) > 0.5;
    if (e.type === 'pointerup' && (y > ref.current.offsetHeight * 0.3 || (fast && y > 40))) onClose(); else set(0, true);
  };
  return {
    onPointerDown: (e) => {
      stop.current = false;
      if (!e.isPrimary || e.button || e.target.closest('input, .grow-x') || ref.current.scrollTop > 0 || (from && !e.target.closest(from))) return;
      drag.current = { y: e.clientY, t: e.timeStamp, id: e.pointerId, on: false };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      const y = e.clientY - d.y;
      if (!d.on) {
        if (y < 8) return;
        d.on = true;
        stop.current = true;
        // la animación de entrada terminada sigue mandando sobre `transform`
        ref.current.style.animation = 'none';
        ref.current.setPointerCapture(d.id);
      }
      set(Math.max(0, y), false);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClickCapture: (e) => { if (stop.current) { stop.current = false; e.preventDefault(); e.stopPropagation(); } },
  };
}

// El foco queda adentro mientras está abierta, y al cerrarse vuelve a donde estaba. Escape la cierra.
// Si hay una sobre otra (la hoja para entrar sobre la de filtros), las teclas son de la de más arriba.
const open = [];
export function useDialog(ref, onClose) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    open.push(ref);
    const prev = document.activeElement;
    if (ref.current && !ref.current.contains(document.activeElement)) ref.current.focus();
    const key = (e) => {
      if (open[open.length - 1] !== ref) return;
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
      if (e.key !== 'Tab' || !ref.current) return;
      const els = [...ref.current.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled)')].filter((x) => x.tabIndex >= 0);
      if (!els.length) return;
      const i = els.indexOf(document.activeElement);
      if (e.shiftKey ? i <= 0 : i < 0 || i === els.length - 1) { e.preventDefault(); els[e.shiftKey ? els.length - 1 : 0].focus(); }
    };
    document.addEventListener('keydown', key, true);
    return () => { open.splice(open.indexOf(ref), 1); document.removeEventListener('keydown', key, true); if (prev && prev.focus && prev.isConnected) prev.focus({ preventScroll: true }); };
  }, [ref]);
}
