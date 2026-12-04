// Un estilo mostrado con un post de ejemplo (la hoja de Estilo y Mis estilos):
// arriba, la muestra del estilo, su nombre, quién lo creó, cuántos lo tienen guardado y cuántos posts lo usan; en el
// medio, un post de ejemplo con la versión elegida (con su Fondo, lo de Alrededor y sus animaciones), como una pantalla
// en miniatura; debajo, las versiones (como en Nuevo post): cada una muestra el post de ejemplo con esa versión.
// Las versiones de perfil llevan la marca "Perfil" y se ven con un perfil de ejemplo (`user`; si no, el tuyo).
// TODO(producto): pedido del usuario, todavía no está en CLAUDE.md (ver "Hoja de Estilo" y "Mis estilos").
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { feedF, paintFeedList } from '../render/feed.js';
import { PostCard, AroundBehind } from '../components/Post.jsx';
import { ProfileHead } from '../components/Profile.jsx';
import { bioOf, fmtCount, profileUser, styleOf } from './convert.js';
import { useApp } from './ctx.js';
import { ref, resolveAssets, subscribe as subscribeFiles } from './files.js';
import { loadVersion } from './SaveSheet.jsx';
import { StyleTile, authorLine } from './ui.jsx';

export const versionLabel = (v) => `Versión ${v.number}` + (v.name ? ` · “${v.name}”` : '');

// El texto del post de ejemplo: una frase y, si el estilo tiene estilos de texto, cada uno con su nombre y su aspecto.
function sampleRuns(s) {
  const r = [{ t: 'Este es un post de ejemplo, para ver cómo queda este estilo.', s: 'base' }];
  const ts = s.textStyles.slice(0, 4);
  if (ts.length) {
    r.push({ t: ts.length === 1 ? '\nY su estilo de texto: ' : '\nY sus estilos de texto: ', s: 'base' });
    ts.forEach((t, i) => {
      if (i) r.push({ t: i === ts.length - 1 ? ' y ' : ', ', s: 'base' });
      r.push({ t: t.name, s: t.id });
    });
    r.push({ t: '.', s: 'base' });
  }
  return r;
}

// un perfil de ejemplo de nadie en particular (sin cuenta)
const NOBODY = { name: 'Tu nombre', handle: '@usuario', photo: null, stats: [['0', 'seguidores'], ['0', 'siguiendo']] };

const VW = 390; // el ancho de referencia de la pantalla (principio 7)
const SIDE = 18; // el margen de los posts en la feed
const AIR = 30; // aire arriba y abajo del post, para lo de Alrededor que sobresale

// El Fondo de un estilo, quieto (como con el post al centro de la pantalla).
function Fondo({ s, assets, W, H }) {
  const ref = useRef(null);
  const [tick, setTick] = useState(0);
  useEffect(() => subscribeFiles(() => setTick((n) => n + 1)), []); // llegó o se renovó la URL de una imagen
  useLayoutEffect(() => {
    if (!ref.current || !W || !H) return;
    const ls = feedF(s, 0, false, resolveAssets(assets) || {}, { W, H });
    paintFeedList(ref.current, ls, W, H, { assets: null, t: 0, dim: () => ({ dim: false, anc: false }) });
  }, [s, assets, W, H, tick]);
  return <div className="fbg" ref={ref} aria-hidden="true" />;
}

// El post de ejemplo en una pantalla en miniatura: se arma con el ancho de referencia y se achica entero, en proporción,
// hasta que entra en la ventana (así todo lo que está en px se achica junto: principio 4).
function Demo({ s, assets, meta, user, loading }) {
  const winRef = useRef(null);
  const slotRef = useRef(null);
  const [win, setWin] = useState(null);
  const [ph, setPh] = useState(0);
  useLayoutEffect(() => {
    const w = winRef.current;
    const sl = slotRef.current;
    const read = () => {
      setWin((o) => (o && o.w === w.clientWidth && o.h === w.clientHeight ? o : { w: w.clientWidth, h: w.clientHeight }));
      setPh(sl.offsetHeight);
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(w);
    ro.observe(sl);
    return () => ro.disconnect();
  }, []);
  const prof = s.type === 'profile';
  const runs = useMemo(() => (prof ? (user ? bioOf(user) : []) : sampleRuns(s)), [s, prof, user]);
  const side = prof ? 12 : SIDE;
  const k = win ? Math.min(win.w / VW, win.h / (ph + 2 * AIR)) : 1;
  const W = win ? win.w / k : VW;
  const H = win ? win.h / k : 0;
  return (
    <div className={'ssh-demo' + (loading ? ' wait' : '')} ref={winRef} role="img" aria-label={prof ? 'Un perfil con este estilo y esta versión' : 'Un post de ejemplo con este estilo y esta versión'}>
      <div className="ssh-stage" style={{ width: W, height: H, transform: `scale(${k})`, visibility: win ? 'visible' : 'hidden' }}>
        <Fondo s={s} assets={assets} W={W} H={H} />
        <div className={prof ? 'ssh-slot' : 'slot ssh-slot'} ref={slotRef} style={{ width: VW - 2 * side }}>
          {prof ? (
            <ProfileHead s={s} assets={assets} user={user ? profileUser(user) : NOBODY} runs={runs} follow={{ label: 'Seguir' }} tab="posts" />
          ) : (
            <>
              <AroundBehind s={s} assets={assets} />
              <PostCard s={s} assets={assets} meta={meta} runs={runs} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// st: el estilo como lo da la API (con sus versiones visibles y los datos de la última), o null mientras llega.
// name, original: su nombre y su autor original (mientras st no llega). tile: el estilo de la muestra de arriba.
// sel / onSel: la versión elegida. seed: { n, s, assets }, los datos de una versión que ya se tienen (o null).
// Usar con key={id del estilo}: los datos de las versiones son de un solo estilo.
export function StyleShow({ st, styleId, name, original, tile, sel, onSel, seed, user }) {
  const app = useApp();
  const { me } = app;
  // número de versión -> { s, assets }
  const [looks, setLooks] = useState(() => {
    const o = {};
    if (seed) o[seed.n] = { s: seed.s, assets: seed.assets };
    if (st && st.latest && !o[st.latest.number]) o[st.latest.number] = styleOf(st.latest);
    return o;
  });
  useEffect(() => {
    if (st && st.latest) setLooks((o) => (o[st.latest.number] ? o : { ...o, [st.latest.number]: styleOf(st.latest) }));
  }, [st]);
  // los datos de la versión elegida, si todavía no están
  useEffect(() => {
    if (sel == null || looks[sel] || !styleId) return undefined;
    let off = false;
    loadVersion(styleId, sel).then((x) => { if (!off) setLooks((o) => ({ ...o, [sel]: styleOf(x) })); }).catch((e) => app.toast(e.message));
    return () => { off = true; };
  }, [sel, looks, styleId, app.toast]); // eslint-disable-line react-hooks/exhaustive-deps
  // mientras llega la versión elegida, se sigue viendo la anterior
  const shown = useRef(null);
  const look = looks[sel] || shown.current || Object.values(looks)[0] || null;
  shown.current = look;

  const uses = st ? st.versions.reduce((n, x) => n + x.postCount, 0) : null;
  const profs = st ? st.versions.reduce((n, x) => n + x.profileCount, 0) : 0;
  // el post de ejemplo es tuyo (sin cuenta, de nadie en particular)
  const meta = { name: me ? me.displayName : 'Tu nombre', handle: '@' + (me ? me.username : 'usuario'), time: 'ahora', avatar: me ? ref(me.avatar) : null };
  const author = st ? st.originalAuthor : original;
  return (
    <>
      <div className="ssh-top">
        <span className="ssh-prev"><StyleTile s={tile} size={64} /></span>
        <div className="ssh-name">
          <h2>{(st ? st.name : name) || '…'}</h2>
          {author ? <span>Creado por <b>{authorLine(author, me)}</b></span> : null}
          <span className="ssh-stats">
            <span><b>{st ? fmtCount(st.savedCount) : '…'}</b> lo tienen guardado</span>
            <span><b>{uses != null ? fmtCount(uses) : '…'}</b> {uses === 1 ? 'post lo usa' : 'posts lo usan'}</span>
            {profs > 0 && <span><b>{fmtCount(profs)}</b> {profs === 1 ? 'perfil lo usa' : 'perfiles lo usan'}</span>}
          </span>
        </div>
      </div>

      {look ? <Demo s={look.s} assets={look.assets} meta={meta} user={user || me || null} loading={!looks[sel]} /> : <div className="ssh-demo wait" />}

      {st && (
        <div className="npchips ssh-chips" role="toolbar" aria-label="Versiones">
          {st.versions.slice().reverse().map((x) => (
            <button key={x.id} type="button" aria-pressed={x.number === sel ? 'true' : 'false'}
              aria-label={`${versionLabel(x)}${x.type === 'profile' ? ', de perfil' : ''}, de ${authorLine(x.author, me)}${x.isPublic ? '' : ' (privada)'}`}
              onClick={() => onSel(x.number)}>
              v{x.number}{x.name ? ' · ' + x.name : ''}{x.type === 'profile' ? ' · Perfil' : ''}{x.isPublic ? '' : ' · privada'}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
