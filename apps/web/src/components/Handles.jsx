// Puntos arrastrables de los elementos (posición: solo arrastrando) y asas en los bordes del elegido (tamaño).
// `spaces`: las ubicaciones que muestra. Los puntos de Fondo se muestran sobre toda la pantalla; los demás, sobre el post (en
// un perfil, sobre la tarjeta o sobre la barra de pestañas).
// Lo que está dentro de otro elemento aparece en su lugar real en pantalla, con el borde del punto punteado,
// y se arrastra dentro de la caja de su contenedor.
import { useRef } from 'react';
import { byId, absBox, elNames } from '@soulnet/model/tree';
import { POLY } from '@soulnet/model/shapes';
import { resolveTS } from '../render/look.js';

const EDGE_LABEL = { l: 'Borde izquierdo', r: 'Borde derecho', t: 'Borde de arriba', b: 'Borde de abajo' };
const MIN = 0.05;
const r3 = (v) => +v.toFixed(3);

// límites de la posición de un elemento según dónde está
export function posRange(s, l) {
  const par = l.in && byId(s, l.in);
  if (par) return par.kind === 'group' ? [-1, 2] : [0, 1];
  return l.space === 'around' ? [-1, 2] : [0, 1];
}

// un punto de la pantalla o del post (fracciones) en las coordenadas del contenedor del elemento
export function toLocal(s, l, fx, fy) {
  if (!l.in) return [fx, fy];
  const P = absBox(s, byId(s, l.in));
  return [(fx - (P.x - P.w / 2)) / P.w, (fy - (P.y - P.h / 2)) / P.h];
}

// nueva geometría de un elemento al arrastrar su punto o un borde (fx, fy en fracciones de su referencia)
export function dragPatch(l, edge, fx, fy, [lo, hi]) {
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

// En escritorio (editor/DeskStage.jsx): la geometría nueva al arrastrar un asa dx, dy (fracciones de la referencia) desde la que
// tenía al empezar, `l0`. `edge` lleva los bordes que se mueven: 'l', 't', 'br'… Lo opuesto queda fijo. `same`: en una esquina,
// mantener la proporción.
export function resizePatch(l0, edge, dx, dy, same, [lo, hi]) {
  const lim = (v) => Math.min(hi, Math.max(lo, v));
  const has = (c) => edge.includes(c);
  const size = (v) => Math.min(3, Math.max(MIN, v));
  let w = size(l0.w + (has('r') ? dx : has('l') ? -dx : 0));
  let h = size(l0.h + (has('b') ? dy : has('t') ? -dy : 0));
  if (same && edge.length === 2) {
    const k = Math.min(3 / l0.w, 3 / l0.h, Math.max(w / l0.w, h / l0.h, MIN / Math.min(l0.w, l0.h)));
    w = l0.w * k;
    h = l0.h * k;
  }
  const out = {};
  if (has('l') || has('r')) Object.assign(out, { w: r3(w), x: r3(lim(l0.x + ((has('r') ? 1 : -1) * (w - l0.w)) / 2)) });
  if (has('t') || has('b')) Object.assign(out, { h: r3(h), y: r3(lim(l0.y + ((has('b') ? 1 : -1) * (h - l0.h)) / 2)) });
  return out;
}

// contorno de la forma en una caja de 100 × 100
export const outlinePath = (l) => {
  if (l.kind !== 'text' && l.kind !== 'group' && l.shape === 'circle') return 'M50 0A50 50 0 1 1 50 100A50 50 0 1 1 50 0Z';
  const pts = POLY[l.kind === 'text' || l.kind === 'group' ? 'rect' : l.shape];
  return 'M' + pts.map(([x, y]) => `${x * 100} ${y * 100}`).join('L') + 'Z';
};

export default function Handles({ className, style, label, s, selId, spaces, visible, getS, onSelect, onMove, onEnd, onNudge }) {
  const ov = useRef(null);
  const drag = useRef(null);
  const mine = (l) => spaces.includes(l.space);

  const start = (e, id, edge) => {
    e.preventDefault();
    e.stopPropagation();
    if (!edge) onSelect(id);
    drag.current = { pid: e.pointerId, id, edge, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pid) return;
    const cs = getS();
    const l = byId(cs, d.id);
    if (!l) return;
    const r = ov.current.getBoundingClientRect();
    const [fx, fy] = toLocal(cs, l, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    onMove(d.id, dragPatch(l, d.edge, fx, fy, posRange(cs, l)));
    d.moved = true;
  };
  const end = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pid) return;
    drag.current = null;
    if (d.moved) onEnd();
  };
  // con teclado, las flechas mueven el punto enfocado
  const key = (e, id) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!mv) return;
    e.preventDefault();
    onNudge(id, mv[0], mv[1]);
  };

  const names = elNames(s);
  const cur = selId ? byId(s, selId) : null;
  const show = cur && mine(cur);
  const B = cur && absBox(s, cur);
  const pos = B && { l: [B.x - B.w / 2, B.y], r: [B.x + B.w / 2, B.y], t: [B.x, B.y - B.h / 2], b: [B.x, B.y + B.h / 2] };
  const d = show ? outlinePath(cur) : '';

  return (
    <div className={className} style={style} ref={ov} aria-label={label} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      {show && (
        <div className="ol" style={{ left: (B.x - B.w / 2) * 100 + '%', top: (B.y - B.h / 2) * 100 + '%', width: B.w * 100 + '%', height: B.h * 100 + '%' }}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path className="o1" d={d} /><path className="o2" d={d} /></svg>
        </div>
      )}
      {s.layers.map((l) => {
        if (!mine(l) || !visible(l)) return null;
        const b = absBox(s, l);
        return (
          <button
            key={l.id}
            type="button"
            className={'dot' + (l.id === selId ? ' on' : '') + (l.in ? ' kid' : '')}
            style={{ left: b.x * 100 + '%', top: b.y * 100 + '%' }}
            aria-label={`${names.get(l.id)}${l.in ? ' (dentro de ' + names.get(l.in) + ')' : ''}: arrastrá para moverlo`}
            onPointerDown={(e) => start(e, l.id, null)}
            onKeyDown={(e) => key(e, l.id)}
          >
            <u style={{ background: l.kind === 'text' ? resolveTS(s, l.ts).color : l.color || '#ffffff' }} />
          </button>
        );
      })}
      {show && ['l', 'r', 't', 'b'].map((e) => (
        <button
          key={e}
          type="button"
          className="rh"
          data-e={e}
          style={{ left: pos[e][0] * 100 + '%', top: pos[e][1] * 100 + '%' }}
          aria-label={`${EDGE_LABEL[e]}: arrastrá para cambiar el tamaño`}
          onPointerDown={(ev) => start(ev, cur.id, e)}
        >
          <u />
        </button>
      ))}
    </div>
  );
}
