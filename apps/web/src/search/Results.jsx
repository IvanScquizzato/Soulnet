// Los resultados de una búsqueda (docs/busqueda.md, "Resultados"), menos los de Posts como feed, que son la feed de siempre:
// la cuadrícula de posts, las tarjetas de perfil y la cuadrícula de estilos.
import { useLayoutEffect, useRef, useState } from 'react';
import Mini, { Scaled } from '../components/Mini.jsx';
import { ProfileCard } from '../components/Profile.jsx';
import { Runs } from '../components/Post.jsx';
import { bioOf, fmtCount, handleOf, styleOf } from '../app/convert.js';
import { ref } from '../app/files.js';
import { go } from '../app/router.js';
import { peek } from '../app/store.js';
import { Avatar } from '../app/ui.jsx';
import { setHero } from '../app/vt.js';
import { SEARCH } from './config.js';

const GAP = 10; // entre columnas
const EDGE = 16; // el margen de la página; los posts de la feed tienen 18
const PLAIN = { textStyles: [] };

// El ancho de lo que hay adentro de la página.
function useWidth() {
  const box = useRef(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    const read = () => setW(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [box, w];
}
const postW = (w) => w + 2 * EDGE - 36; // el ancho de un post en la feed de esta pantalla
const people = (n, one, many) => `${fmtCount(n)} ${n === 1 ? one : many}`;
const short = (runs) => { const t = runs.map((r) => r.t).join('').replace(/\s+/g, ' ').trim(); return t.length > 120 ? t.slice(0, 120) + '…' : t; };

// ---------- posts en cuadrícula ----------

export function PostGrid({ posts }) {
  const [box, w] = useWidth();
  const c = (w - GAP) / 2;
  const open = (p) => (e) => {
    setHero(p.id, e.currentTarget.querySelector('.post'));
    peek.set(p.id, p);
    go('/post/' + p.id);
  };
  return (
    <div className="sgrid" ref={box}>
      {w > 0 && posts.map((p) => (
        <button key={p.id} type="button" className="scell" onClick={open(p)} aria-label={`Post de ${p.meta.name} (${p.meta.handle}): ${short(p.runs)}. Abrir.`}>
          <Mini s={p.s} assets={p.assets} meta={p.meta} runs={p.runs} gallery={p.gallery} media={p.media} quotesUser={p.quote ? p.quote.author.username : null} W={postW(w)} w={c} h={c} id={p.id} />
        </button>
      ))}
    </div>
  );
}

// ---------- perfiles ----------

// Un perfil sin versión de perfil: la tarjeta de vidrio de la aplicación.
function Glass({ u, sub, runs, follow }) {
  return (
    <div className="gcard gprof">
      <div className="gprof-top">
        <Avatar user={u} size={64} />
        <div className="gprof-name"><h1>{u.displayName}</h1><span>{sub}</span></div>
        {follow && <button type="button" className={'gfollow' + (follow.on ? ' on' : '')} aria-pressed={follow.on ? 'true' : 'false'} aria-label={follow.label2} onClick={follow.onClick}>{follow.label}</button>}
      </div>
      {runs.length > 0 && <p className="gbio cut2"><Runs runs={runs} s={PLAIN} /></p>}
    </div>
  );
}

const cardOf = (u) => ({ name: u.displayName, photo: ref(u.avatar) });

export function Profiles({ users, me, onFollow }) {
  const [box, w] = useWidth();
  return (
    <div className="sprofs" ref={box}>
      {w > 0 && users.map((u) => {
        const sub = `${handleOf(u)} · ${people(u.followerCount, 'seguidor', 'seguidores')}`;
        const runs = bioOf(u);
        const follow = me && me.id === u.id ? null : {
          label: u.followedByMe ? 'Siguiendo' : 'Seguir', label2: u.followedByMe ? `Dejar de seguir a ${handleOf(u)}` : `Seguir a ${handleOf(u)}`,
          on: !!u.followedByMe, onClick: (e) => { e.stopPropagation(); onFollow(u); },
        };
        const open = () => go('/u/' + u.username);
        return (
          <div
            key={u.id} className="sprof" role="link" tabIndex={0} data-pid={u.id} aria-label={`${u.displayName}, ${sub}. Abrir su perfil.`} onClick={open}
            onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } }}
          >
            <Scaled w={w} k={SEARCH.profileScale}>
              {u.look ? <ProfileCard {...styleOf(u.look)} user={cardOf(u)} sub={sub} runs={runs} follow={follow} /> : <Glass u={u} sub={sub} runs={runs} follow={follow} />}
            </Scaled>
          </div>
        );
      })}
    </div>
  );
}

// ---------- estilos ----------

// La muestra armada de una versión que nadie usa: el nombre del estilo en Base y cada estilo de texto con su nombre.
const sampleRuns = (s, name) => [{ t: name, s: 'base' }, ...s.textStyles.slice(0, 4).map((t) => ({ t: '\n' + t.name, s: t.id }))];

function Sample({ x, w, W }) {
  const { s, assets } = styleOf(x.look);
  const h = SEARCH.sampleH;
  if (s.type !== 'profile') {
    const p = x.sample;
    return p && !p.deleted
      ? <Mini s={p.s} assets={p.assets} meta={p.meta} runs={p.runs} gallery={p.gallery} media={p.media} quotesUser={p.quote ? p.quote.author.username : null} W={W} w={w} h={h} />
      : <Mini s={s} assets={assets} meta={null} runs={sampleRuns(s, x.style.name)} W={W} w={w} h={h} />;
  }
  const u = x.sampleUser;
  const k = w / (W + 4);
  return (
    <Scaled w={w} k={k} className="ssample">
      <ProfileCard
        s={s} assets={assets} cardStyle={{ minHeight: h / k }} user={u ? cardOf(u) : { name: x.style.name, photo: null }}
        sub={u ? `${handleOf(u)} · ${people(u.followerCount, 'seguidor', 'seguidores')}` : '@usuario'} runs={u ? bioOf(u) : []} follow={{ label: 'Seguir' }}
      />
    </Scaled>
  );
}

const lineOf = (x, prof) => (!x.isPublic ? `tuyo · v${x.number} sin publicar`
  : `de ${handleOf(x.style.author)} · ${prof ? people(x.profiles, 'perfil', 'perfiles') : x.style.saves === 1 ? '1 lo tiene' : `${fmtCount(x.style.saves)} lo tienen`}`);

// onOpen(resultado): la hoja de Estilo de esa versión
export function StyleGrid({ styles, onOpen }) {
  const [box, w] = useWidth();
  const c = (w - GAP) / 2;
  return (
    <div className="sgrid st" ref={box}>
      {w > 0 && styles.map((x) => {
        const prof = !!x.look && x.look.type === 'profile';
        return (
          <button key={x.id} type="button" className="scell" data-pid={x.id} onClick={() => onOpen(x)} aria-label={`${x.style.name}, ${lineOf(x, prof)}${prof ? ', de perfil' : ''}. Abrir.`}>
            <span className="scut" style={{ height: SEARCH.sampleH }} aria-hidden="true">
              {x.look ? <Sample x={x} w={c} W={postW(w)} /> : <span className="sbox" style={{ height: SEARCH.sampleH }} />}
              {prof && <span className="stag l">Perfil</span>}
              {!x.isPublic && <span className="stag r">Privada</span>}
            </span>
            <b>{x.style.name}</b>
            <small>{lineOf(x, prof)}</small>
          </button>
        );
      })}
    </div>
  );
}

// ---------- mientras carga ----------

// Cajas grises del tamaño de lo que viene.
export function Skeleton({ kind }) {
  const n = { feed: 3, grid: 6, perfiles: 5, estilos: 6 }[kind];
  const one = (i) => (kind === 'estilos' ? <div key={i}><span className="sbox" style={{ height: SEARCH.sampleH }} /><span className="sbox ln" /><span className="sbox ln s" /></div>
    : <span key={i} className="sbox" style={kind === 'grid' ? { aspectRatio: 1 } : { height: kind === 'perfiles' ? 112 : [300, 220, 260][i] }} />);
  return (
    <div className={{ feed: 'sload-f', grid: 'sgrid', perfiles: 'sprofs', estilos: 'sgrid st' }[kind]} data-loading="" role="status" aria-label="Buscando…">
      {Array.from({ length: n }, (_, i) => one(i))}
    </div>
  );
}
