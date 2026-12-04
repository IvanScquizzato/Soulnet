import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cardCss, borderCss, avatarCss, spanCss, bodyCss, markLook } from '../render/look.js';
import { fontStack } from '@soulnet/model/constants';
import { roots, aroundOf } from '@soulnet/model/tree';
import { cleanGallery } from '@soulnet/model/clean';
import { galPos, splitRuns } from '@soulnet/model/runs';
import { LayerList } from './Layers.jsx';
import Gallery from './Gallery.jsx';
import Quote from './Quote.jsx';
import { StillActions } from './icons.jsx';
import { fontFamilyOf } from '../render/fontreg.js';
import { resolveKeep } from '@soulnet/model/keep';
import { src, useFiles } from '../app/files.js';

// El tamaño en px de un elemento (solo si el estilo tiene elementos que mantienen su forma: ahí hace falta medir).
export function useBox(ref, on) {
  const [box, setBox] = useState(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return undefined;
    const read = () => setBox((b) => (b && b.W === el.offsetWidth && b.H === el.offsetHeight ? b : { W: el.offsetWidth, H: el.offsetHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, on]);
  return box;
}
export const hasKeep = (s) => !!s && s.layers.some((l) => l.keep);
// el estilo con los altos de lo que mantiene su forma resueltos para el tamaño real del post
export function useKeepStyle(s, ref) {
  const on = hasKeep(s);
  const box = useBox(ref, on);
  return useMemo(() => (on && box ? resolveKeep(s, box).s : s), [s, box, on]);
}

export { LayerList };


// Texto de solo lectura: fragmentos { t, s, f? } -> texto y spans con su estilo (y su fuente propia, si tiene).
// marks: los rangos que se resaltan ([[inicio, fin], …], en caracteres del texto entero); `from`: dónde empiezan estos
// fragmentos en él.
export function Runs({ runs, s, marks = null, from = 0 }) {
  const m = new Map(s.textStyles.map((t) => [t.id, t]));
  let at = from;
  return runs.map((r, i) => {
    const t = marks && marks.length ? marked(r.t, at, marks, s) : r.t;
    at += r.t.length;
    const ts = r.s !== 'base' ? m.get(r.s) : null;
    const fam = fontFamilyOf(r.f);
    if (!ts && !fam) return <Fragment key={i}>{t}</Fragment>;
    return <span key={i} style={{ ...(ts ? spanCss(ts, s) : {}), ...(fam ? { fontFamily: fam } : {}) }}>{t}</span>;
  });
}
// Lo que coincide con una búsqueda: conserva su estilo de texto y su fuente, con los colores de markLook().
function marked(t, at, marks, s) {
  const out = [];
  let i = 0;
  for (const [a, b] of marks) {
    const x = Math.max(i, a - at);
    const y = Math.min(t.length, b - at);
    if (y <= x) continue;
    if (x > i) out.push(t.slice(i, x));
    out.push(<mark key={x} className="hit" style={markLook(s)}>{t.slice(x, y)}</mark>);
    i = y;
  }
  return out.length ? [...out, t.slice(i)] : t;
}

// Texto de solo lectura con la galería en su lugar: después del párrafo número `at`, como un párrafo más.
function Body({ s, runs, gallery, media, marks }) {
  if (!gallery) return <div className="pb" style={bodyCss(s)}><Runs runs={runs} s={s} marks={marks} /></div>;
  const cut = galPos(runs, gallery.at);
  const [a, b] = splitRuns(runs, cut);
  return (
    <div className="pb" style={bodyCss(s)}>
      <Runs runs={a} s={s} marks={marks} />
      <div className="galw"><Gallery items={gallery.items} s={s} srcOf={(id) => (media && media[id]) || null} /></div>
      <Runs runs={b} s={s} marks={marks} from={cut} />
    </div>
  );
}

// La tarjeta del post. `body` reemplaza el texto (tu post usa el editor); `overlay` va encima de todo;
// `footer` reemplaza el pie (en la aplicación, las acciones del post). `quote`: lo que va al final del contenido, después
// del texto y de la galería y antes del pie (la cita de otro post). `mini`: la tarjeta de la mini de una cita, sin lo de
// Alrededor y sin pie. `marks`: lo que se resalta en el texto. `meta` null: sin encabezado. `cardStyle`: se suma a lo de
// la tarjeta (la mini de una cuadrícula tiene un alto fijo).
// Lo que no pertenece al post (el @usuario, la fecha, el pie y las iniciales del avatar) va en la fuente de la
// aplicación; el nombre visible usa la tipografía del nombre (`nameFont`).
// Orden de pintado dentro de la tarjeta: elementos del post, capa del borde, contenido (texto y galería) y lo de
// Alrededor que va delante.
export function PostCard({ s, assets, meta, runs, gallery, media, body, overlay, footer, onWho, cardRef, id, quote, mini, marks, cardStyle }) {
  const initials = (meta ? meta.name : '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  // la foto del autor, si tiene; si no, sus iniciales
  useFiles();
  const photo = src(meta ? meta.avatar : null, true);
  const nameFont = fontStack(s.nameFont && s.nameFont !== 'base' ? s.nameFont : s.font);
  const inset = `-${s.border}px`;
  const own = useRef(null);
  const setRef = (el) => {
    own.current = el;
    if (typeof cardRef === 'function') cardRef(el);
    else if (cardRef) cardRef.current = el;
  };
  const rs = useKeepStyle(s, own);
  return (
    <article className="post" id={id} ref={setRef} style={cardStyle ? { ...cardCss(s), ...cardStyle } : cardCss(s)}>
      <div className="bgw" style={{ inset, borderRadius: s.radius + 'px' }}>
        <LayerList list={roots(rs, 'post')} s={rs} assets={assets} />
      </div>
      <div className="bdr" style={borderCss(s)} />
      {!mini && (
        <div className="aw af" style={{ inset }}>
          <LayerList list={aroundOf(rs, true)} s={rs} assets={assets} />
        </div>
      )}
      {meta && (() => {
        const inner = (
          <>
            <div className="av" style={photo ? { background: `center/cover url("${photo}")` } : avatarCss(s)} aria-hidden="true">{!photo && initials}</div>
            <div className="who">
              <div className="nm" style={{ color: s.accent, fontFamily: nameFont }}>{meta.name}</div>
              <div className="hd">{meta.handle}, {meta.time}</div>
            </div>
          </>
        );
        const st = { fontSize: Math.min(20, Math.max(13, s.size * 0.8)) + 'px' };
        // en la aplicación, el encabezado lleva al perfil del autor
        return onWho
          ? <button type="button" className="ph phb" style={st} onClick={onWho} aria-label={`Perfil de ${meta.name} (${meta.handle})`}>{inner}</button>
          : <div className="ph" style={st}>{inner}</div>;
      })()}
      {body || <Body s={s} runs={runs} gallery={gallery} media={media} marks={marks} />}
      {quote}
      {!mini && (footer || <StillActions replies={meta.comments || 0} quotes={meta.quotes || 0} likes={meta.likes || 0} />)}
      {overlay}
    </article>
  );
}

// Lo de Alrededor que va detrás del post: fuera de la tarjeta, pero gira con ella.
export function AroundBehind({ s, assets }) {
  const ref = useRef(null);
  const rs = useKeepStyle(s, ref);
  if (!s) return null;
  return (
    <div className="aw" ref={ref} style={{ transform: s.tilt ? `rotate(${s.tilt}deg)` : 'none' }}>
      <LayerList list={aroundOf(rs, false)} s={rs} assets={assets} />
    </div>
  );
}

// Un post de ejemplo de la feed. La opacidad de lo de Alrededor (--aw) y el enfoque (--focus) los pone la feed al deslizar.
// `indent` y `line`: una respuesta a una respuesta, con más sangría y unida a la anterior por una línea.
export const SampleSlot = memo(function SampleSlot({ post, slotRef, indent = 0, line = false }) {
  const gallery = useMemo(() => cleanGallery(post.gallery, post.runs), [post]);
  return (
    <div className={'slot' + (line ? ' tl' : '')} ref={slotRef} style={indent ? { marginLeft: indent } : undefined}>
      <AroundBehind s={post.s} assets={post.assets || null} />
      <PostCard s={post.s} meta={post} runs={post.runs} gallery={gallery} media={post.media} assets={post.assets || null} quote={post.quote ? <Quote q={post.quote} /> : null} />
    </div>
  );
});
