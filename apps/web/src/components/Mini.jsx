// Miniaturas de ancho y alto fijos, para recorrer muchas de una vez (docs/busqueda.md, "Resultados"). Como la cita, se arman
// con el ancho de referencia y se achican enteras, en proporción: todo lo que está en px se achica junto (principio 4).
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { PostCard } from './Post.jsx';
import { CutBody } from './Quote.jsx';

// Un post de `w` × `h`: su tarjeta, con sus elementos de Dentro del post, su marco, su encabezado y su texto, cortado con
// "…" donde no entra. Sin Fondo, sin Alrededor y sin pie. W: el ancho de un post sin achicar. `meta` null: sin encabezado.
// `quotesUser`: el @usuario del post que cita, si cita a uno. `id`: para que viaje al abrirlo (vt.js).
export default function Mini({ s, assets, meta, runs, gallery, media, quotesUser, W, w, h, id }) {
  const k = w / W;
  const H = h / k;
  const box = useRef(null);
  const [max, setMax] = useState(0); // el alto que le queda al texto
  const read = useCallback(() => {
    const pb = box.current && box.current.querySelector('.pb');
    if (!pb) return;
    const line = box.current.querySelector('.qline');
    setMax(Math.max(24, Math.floor(H - 2 * s.border - s.pad - pb.offsetTop - (line ? line.offsetHeight + 12 : 0))));
  }, [H, s]);
  useLayoutEffect(() => {
    read();
    const head = box.current.querySelector('.ph');
    if (!head) return undefined;
    const ro = new ResizeObserver(read); // el encabezado cambia de alto cuando llega su tipografía
    ro.observe(head);
    return () => ro.disconnect();
  }, [read]);
  return (
    <div className="slot mini" data-pid={id} ref={box} style={{ width: w, height: h }} aria-hidden="true">
      <div className="qin" style={{ width: W, transform: `scale(${k})` }}>
        <PostCard
          mini s={s} assets={assets} meta={meta} cardStyle={{ height: H }}
          body={<CutBody s={s} runs={runs} gallery={gallery} media={media} maxH={max} />}
          quote={quotesUser ? <div className="qline">Cita un post de @{quotesUser}</div> : null}
        />
      </div>
    </div>
  );
}

// Algo que se arma con un ancho de w / k y se achica a `w`, con el alto que tenga.
export function Scaled({ w, k, children, className = '' }) {
  const inner = useRef(null);
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = inner.current;
    const read = () => setH(el.offsetHeight);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={'scaled ' + className} style={{ width: w, height: h * k }}>
      <div ref={inner} style={{ width: w / k, transform: `scale(${k})` }}>{children}</div>
    </div>
  );
}
