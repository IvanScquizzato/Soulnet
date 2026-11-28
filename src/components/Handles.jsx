// Puntos arrastrables de los elementos (posición: solo arrastrando) y asas en los bordes del elegido (tamaño).
// `isFeed`: los puntos de Fondo se muestran sobre toda la pantalla; los demás, sobre el post.
import { useRef } from 'react';
import { KNAME } from '../editor/tools.js';
import { resolveTS } from '../render/look.js';

const EDGE_LABEL = { l: 'Borde izquierdo', r: 'Borde derecho', t: 'Borde de arriba', b: 'Borde de abajo' };
const MIN = 0.05;
const r3 = (v) => +v.toFixed(3);

// nueva geometría de un elemento al arrastrar su punto o un borde (fx, fy en fracciones de la referencia)
export function dragPatch(l, edge, fx, fy) {
  const lo = l.space === 'around' ? -1 : 0;
  const hi = l.space === 'around' ? 2 : 1;
  const lim = (v) => Math.min(hi, Math.max(lo, v));
  if (!edge) return { x: r3(lim(fx)), y: r3(lim(fy)) };
  // se arrastra un borde: el opuesto queda fijo, así cambian el tamaño y el centro
  if (edge === 'l' || edge === 'r') {
    const L0 = l.x - l.w / 2;
    const R0 = l.x + l.w / 2;
    const a = edge === 'l' ? Math.min(fx, R0 - MIN) : L0;
    const b = edge === 'r' ? Math.max(fx, L0 + MIN) : R0;
    return { w: r3(Math.min(3, b - a)), x: r3(lim((a + b) / 2)) };
  }
  const T0 = l.y - l.h / 2;
  const B0 = l.y + l.h / 2;
  const a = edge === 't' ? Math.min(fy, B0 - MIN) : T0;
  const b = edge === 'b' ? Math.max(fy, T0 + MIN) : B0;
  return { h: r3(Math.min(3, b - a)), y: r3(lim((a + b) / 2)) };
}

export default function Handles({ className, style, label, s, sel, isFeed, getLayers, onSelect, onMove, onEnd, onNudge }) {
  const ov = useRef(null);
  const drag = useRef(null);
  const layers = s.layers;
  const mine = (l) => isFeed === (l.space === 'feed');

  const start = (e, i, edge) => {
    e.preventDefault();
    e.stopPropagation();
    if (!edge) onSelect(i);
    drag.current = { id: e.pointerId, i, edge, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const l = getLayers()[d.i];
    if (!l) return;
    const r = ov.current.getBoundingClientRect();
    onMove(d.i, dragPatch(l, d.edge, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
    d.moved = true;
  };
  const end = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (d.moved) onEnd();
  };
  // con teclado, las flechas mueven el punto enfocado
  const key = (e, i) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!mv) return;
    e.preventDefault();
    onNudge(i, mv[0], mv[1]);
  };

  const cnt = {};
  const names = layers.map((l) => KNAME[l.kind] + ' ' + (cnt[l.kind] = (cnt[l.kind] || 0) + 1));
  const cur = sel != null && sel >= 0 ? layers[Math.min(sel, layers.length - 1)] : null;
  const show = cur && mine(cur);
  const pos = cur && { l: [cur.x - cur.w / 2, cur.y], r: [cur.x + cur.w / 2, cur.y], t: [cur.x, cur.y - cur.h / 2], b: [cur.x, cur.y + cur.h / 2] };

  return (
    <div className={className} style={style} ref={ov} aria-label={label} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      {show && (
        <div className="ol" style={{
          left: (cur.x - cur.w / 2) * 100 + '%', top: (cur.y - cur.h / 2) * 100 + '%', width: cur.w * 100 + '%', height: cur.h * 100 + '%',
          borderRadius: cur.shape === 'circle' ? '50%' : '2px',
        }} />
      )}
      {layers.map((l, i) => (mine(l) ? (
        <button
          key={i}
          type="button"
          className={'dot' + (i === sel ? ' on' : '')}
          style={{ left: l.x * 100 + '%', top: l.y * 100 + '%' }}
          aria-label={`${names[i]}: arrastrá para moverlo`}
          onPointerDown={(e) => start(e, i, null)}
          onKeyDown={(e) => key(e, i)}
        >
          <u style={{ background: l.kind === 'text' ? resolveTS(s, l.ts).color : l.color || '#ffffff' }} />
        </button>
      ) : null))}
      {show && ['l', 'r', 't', 'b'].map((e) => (
        <button
          key={e}
          type="button"
          className="rh"
          data-e={e}
          style={{ left: pos[e][0] * 100 + '%', top: pos[e][1] * 100 + '%' }}
          aria-label={`${EDGE_LABEL[e]}: arrastrá para cambiar el tamaño`}
          onPointerDown={(ev) => start(ev, sel, e)}
        >
          <u />
        </button>
      ))}
    </div>
  );
}
