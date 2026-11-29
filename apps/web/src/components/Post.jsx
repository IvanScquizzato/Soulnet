import { Fragment, memo, useMemo } from 'react';
import { cardCss, borderCss, avatarCss, spanCss, bodyCss } from '../render/look.js';
import { roots, aroundOf } from '@soulnet/model/tree';
import { cleanGallery } from '@soulnet/model/clean';
import { galPos, splitRuns } from '@soulnet/model/runs';
import { LayerList } from './Layers.jsx';
import Gallery from './Gallery.jsx';

export { LayerList };

const IconHeart = () => (
  <svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>
);
const IconComment = () => <svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" /></svg>;

// Texto de solo lectura: fragmentos { t, s } -> texto y spans con su estilo.
export function Runs({ runs, s }) {
  const m = new Map(s.textStyles.map((t) => [t.id, t]));
  return runs.map((r, i) => (r.s === 'base'
    ? <Fragment key={i}>{r.t}</Fragment>
    : <span key={i} style={spanCss(m.get(r.s), s)}>{r.t}</span>));
}

// Texto de solo lectura con la galería en su lugar: después del párrafo número `at`, como un párrafo más.
function Body({ s, runs, gallery, media }) {
  if (!gallery) return <div className="pb" style={bodyCss(s)}><Runs runs={runs} s={s} /></div>;
  const [a, b] = splitRuns(runs, galPos(runs, gallery.at));
  return (
    <div className="pb" style={bodyCss(s)}>
      <Runs runs={a} s={s} />
      <div className="galw"><Gallery items={gallery.items} s={s} srcOf={(id) => (media && media[id]) || null} /></div>
      <Runs runs={b} s={s} />
    </div>
  );
}

// La tarjeta del post. `body` reemplaza el texto (tu post usa el editor); `overlay` va encima de todo.
// Orden de pintado dentro de la tarjeta: elementos del post, capa del borde, contenido (texto y galería) y lo de
// Alrededor que va delante.
export function PostCard({ s, assets, meta, runs, gallery, media, body, overlay, cardRef, id }) {
  const initials = meta.name.split(' ').map((w) => w[0]).join('').slice(0, 2);
  const inset = `-${s.border}px`;
  return (
    <article className="post" id={id} ref={cardRef} style={cardCss(s)}>
      <div className="bgw" style={{ inset, borderRadius: s.radius + 'px' }}>
        <LayerList list={roots(s, 'post')} s={s} assets={assets} />
      </div>
      <div className="bdr" style={borderCss(s)} />
      <div className="aw af" style={{ inset }}>
        <LayerList list={aroundOf(s, true)} s={s} assets={assets} />
      </div>
      <div className="ph" style={{ fontSize: Math.min(20, Math.max(13, s.size * 0.8)) + 'px' }}>
        <div className="av" style={avatarCss(s)}>{initials}</div>
        <div className="who">
          <div className="nm" style={{ color: s.accent }}>{meta.name}</div>
          <div className="hd">{meta.handle}, {meta.time}</div>
        </div>
      </div>
      {body || <Body s={s} runs={runs} gallery={gallery} media={media} />}
      <div className="pf">
        <span><IconHeart /><b>{meta.likes}</b></span>
        <span><IconComment /><b>{meta.comments}</b></span>
      </div>
      {overlay}
    </article>
  );
}

// Lo de Alrededor que va detrás del post: fuera de la tarjeta, pero gira con ella.
export function AroundBehind({ s, assets }) {
  return (
    <div className="aw" style={{ transform: s.tilt ? `rotate(${s.tilt}deg)` : 'none' }}>
      <LayerList list={aroundOf(s, false)} s={s} assets={assets} />
    </div>
  );
}

// Un post de ejemplo de la feed. La opacidad de lo de Alrededor (--aw) y el enfoque (--focus) los pone la feed al deslizar.
export const SampleSlot = memo(function SampleSlot({ post, slotRef }) {
  const gallery = useMemo(() => cleanGallery(post.gallery, post.runs), [post]);
  return (
    <div className="slot" ref={slotRef}>
      <AroundBehind s={post.s} assets={null} />
      <PostCard s={post.s} meta={post} runs={post.runs} gallery={gallery} media={post.media} assets={null} />
    </div>
  );
});
