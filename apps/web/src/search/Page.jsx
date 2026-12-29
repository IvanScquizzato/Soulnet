// Una pantalla de Buscar con el fondo neutro (Buscar vacío, Perfiles, Estilos y la cuadrícula de Posts): se desliza por
// detrás de las barras. Las animaciones de los elementos siguen andando, también las que van con el scroll.
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { setStage } from '../render/anim.js';
import { vtPreparing } from '../app/vt.js';

// restore: dónde estaba ({ top }), o en qué resultado centrarse ({ key }, si se viene de la otra vista).
const Page = forwardRef(function Page({ restore = null, onNearEnd, children }, ref) {
  const box = useRef(null);
  const inner = useRef(null);
  const back = useRef(restore && { ...restore, until: 0 });
  const near = useRef(onNearEnd);
  near.current = onNearEnd;
  // lo que llega tarde (la vista ya se ve) entra con un fundido
  const [late] = useState(() => !restore && !vtPreparing());
  const check = () => {
    const el = box.current;
    if (near.current && el.scrollTop + el.clientHeight > el.scrollHeight - el.clientHeight) near.current();
  };
  useImperativeHandle(ref, () => ({
    top: () => { box.current.scrollTop = 0; },
    // dónde está, y el resultado que se ve más al centro
    snap: () => {
      const r = box.current.getBoundingClientRect();
      const dist = (el) => { const q = el.getBoundingClientRect(); return Math.abs(q.top + q.height / 2 - r.top - r.height / 2); };
      const best = [...box.current.querySelectorAll('[data-pid]')].reduce((a, el) => (!a || dist(el) < dist(a) ? el : a), null);
      return { top: box.current.scrollTop, key: best ? best.dataset.pid : null };
    },
  }), []);
  useLayoutEffect(() => {
    const el = box.current;
    setStage(el);
    // mientras se acomoda (tipografías, tarjetas que se miden), se queda donde estaba
    const fit = () => {
      const b = back.current;
      if (b && (!b.until || performance.now() < b.until)) {
        if (!b.until) b.until = performance.now() + 1000;
        const it = b.top === undefined && b.key ? el.querySelector(`[data-pid="${CSS.escape(b.key)}"]`) : null;
        if (it) { const r = it.getBoundingClientRect(); el.scrollTop += r.top - el.getBoundingClientRect().top - (el.clientHeight - r.height) / 2; }
        else if (b.top) el.scrollTop = b.top;
      }
      check();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(inner.current);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const free = () => { back.current = null; };
  return (
    <main className="spage" ref={box} onScroll={check} onPointerDown={free} onWheel={free} onTouchStart={free}>
      <div className={'spage-in' + (late ? ' late' : '')} ref={inner}>{children}</div>
    </main>
  );
});
export default Page;
