// La vista previa del editor en escritorio (docs/editor.md, "Disposición en escritorio"): las medidas del marco, lo que va encima
// de él (el borde, los menús de muestra, el contorno y las ocho asas del elegido) y la barrita de estilos de texto.
import { useLayoutEffect, useRef, useState } from 'react';
import { absBox, byId } from '@soulnet/model/tree';
import { measure } from '../app/desk.js';
import { outlinePath, posRange, resizePatch, toLocal } from '../components/Handles.jsx';
import { TsBar } from './Panel.jsx';

export const FRAMES = { cel: { W: 390, H: 844 }, esc: { W: 1440, H: 900 } };
const WIN = measure(FRAMES.esc.W, FRAMES.esc.H);
const PAD = 16;
const TOP = 64; // la franja del contraste y de "Celular / Escritorio"
const FOOT = 44; // la línea que dice qué se está viendo

// cómo entra el marco en un espacio de W × H: { z, left, top, k } (k: la escala de la columna en la ventana de escritorio)
export function frameIn(id, W, H) {
  const f = FRAMES[id];
  const fit = (top) => Math.max(0.2, Math.min((W - 2 * PAD) / f.W, (H - top - FOOT) / f.H));
  // el celular sube hasta arriba si a los costados hay lugar para lo que va en la franja
  let top = PAD;
  let z = fit(top);
  if (id === 'esc' || (W - f.W * z) / 2 < 190) { top = TOP; z = fit(top); }
  return { z, left: (W - f.W * z) / 2, top: top + (H - top - FOOT - f.H * z) / 2, k: id === 'esc' ? WIN.k : 1, cx: WIN.cx };
}

const EDGES = ['tl', 't', 'tr', 'r', 'br', 'b', 'bl', 'l'];
const EDGE_LABEL = { l: 'borde izquierdo', r: 'borde derecho', t: 'borde de arriba', b: 'borde de abajo', tl: 'esquina de arriba a la izquierda', tr: 'esquina de arriba a la derecha', bl: 'esquina de abajo a la izquierda', br: 'esquina de abajo a la derecha' };

function Outline({ s, l, sel, onGrab }) {
  const B = absBox(s, l);
  const d = outlinePath(l);
  return (
    <div className={'dol' + (sel ? ' sel' : '')} style={{ left: (B.x - B.w / 2) * 100 + '%', top: (B.y - B.h / 2) * 100 + '%', width: B.w * 100 + '%', height: B.h * 100 + '%' }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path className="o1" d={d} /><path className="o2" d={d} /></svg>
      {onGrab && EDGES.map((e) => (
        <i key={e} className="dh" data-e={e} title={e.length === 2 ? 'Con Mayúsculas mantiene la proporción' : undefined} aria-label={`Arrastrá el ${EDGE_LABEL[e]} para cambiar el tamaño`}
          style={{ left: (e.includes('l') ? 0 : e.includes('r') ? 100 : 50) + '%', top: (e.includes('t') ? 0 : e.includes('b') ? 100 : 50) + '%' }}
          onPointerDown={(ev) => onGrab(ev, l.id, e)}><u /></i>
      ))}
    </div>
  );
}

// Encima del marco. `cardOv` y `tabsOv` son las capas que el editor pone sobre la tarjeta y sobre las pestañas (siguen a la feed).
export function FrameOverlay({ frame, s, sel, hover, cardOv, tabsOv, onGrab }) {
  const of = (spaces) => [hover !== sel && hover, sel].filter((l) => l && spaces.includes(l.space))
    .map((l) => <Outline key={l === sel ? 'sel' : 'hover'} s={s} l={l} sel={l === sel} onGrab={l === sel ? onGrab : null} />);
  return (
    <>
      {frame === 'esc' && (
        <div className="dmock" aria-hidden="true">
          <i style={{ left: 16, top: 16, width: WIN.nav, height: 430, borderRadius: 30 }} />
          <i style={{ right: 16, top: 16, width: WIN.panel, height: 56 }} />
          <i style={{ right: 16, top: 84, width: WIN.panel, height: 300 }} />
        </div>
      )}
      <div className="dring" aria-hidden="true" />
      <div className="dovs">
        <div className="dov full">{of(['feed'])}</div>
        <div className="dov" ref={cardOv}>{of(['post', 'around'])}</div>
        <div className="dov" ref={tabsOv}>{of(['tabs'])}</div>
      </div>
    </>
  );
}

// Arrastrar un elemento (`edge` null) o una de sus asas. `frac(space, x, y)`: un punto de la pantalla en fracciones de la
// referencia de esa ubicación. Mover empieza a los 3 px (menos es un clic).
export function dragLayer(e, { id, edge, frac, getS, onStart, onMove, onEnd }) {
  const s0 = getS();
  const l0 = byId(s0, id);
  if (!l0) return;
  const at = (ev) => toLocal(getS(), l0, ...frac(l0.space, ev.clientX, ev.clientY));
  const [x0, y0] = at(e);
  const [lo, hi] = posRange(s0, l0);
  const pid = e.pointerId;
  let on = !!edge;
  if (on) onStart();
  const r3 = (v) => +Math.min(hi, Math.max(lo, v)).toFixed(3);
  const move = (ev) => {
    if (ev.pointerId !== pid) return;
    if (!on) {
      if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      on = true;
      onStart();
    }
    const [x, y] = at(ev);
    onMove(id, edge ? resizePatch(l0, edge, x - x0, y - y0, ev.shiftKey, [lo, hi]) : { x: r3(l0.x + x - x0), y: r3(l0.y + y - y0) });
  };
  const up = (ev) => {
    if (ev.pointerId !== pid) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (on) onEnd();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

// Mientras se escribe, los estilos de texto en una barrita sobre lo elegido (o sobre el cursor).
// `area`: la vista previa, de la que no se sale; `tick` cambia cuando se desliza la feed.
export function FloatBar({ area, text, ...bar }) {
  const ref = useRef(null);
  const [, setTick] = useState(0);
  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current;
      const pb = text.current && text.current.el();
      const sel = document.getSelection();
      if (!el || !pb) return;
      const rg = sel.rangeCount && pb.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
      const rs = rg ? [...rg.getClientRects()].filter((r) => r.height) : [];
      const b = pb.getBoundingClientRect();
      const r = rs.length
        ? { left: Math.min(...rs.map((x) => x.left)), right: Math.max(...rs.map((x) => x.right)), top: Math.min(...rs.map((x) => x.top)), bottom: Math.max(...rs.map((x) => x.bottom)) }
        : { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
      const a = area.current.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const x = Math.min(a.right - w - 8, Math.max(a.left + 8, (r.left + r.right) / 2 - w / 2));
      const up = r.top - h - 10;
      const y = up >= a.top + 8 ? up : Math.min(a.bottom - h - 8, r.bottom + 10);
      el.style.left = x - a.left + 'px';
      el.style.top = y - a.top + 'px';
    };
    place();
    const on = () => requestAnimationFrame(place);
    document.addEventListener('selectionchange', on);
    const A = area.current;
    A.addEventListener('scroll', on, true);
    window.addEventListener('resize', on);
    const t = setTimeout(() => setTick(1), 60); // (el cursor termina de ubicarse)
    return () => { clearTimeout(t); document.removeEventListener('selectionchange', on); A.removeEventListener('scroll', on, true); window.removeEventListener('resize', on); };
  });
  return <div className="dfloat" ref={ref}><TsBar {...bar} /></div>;
}
