// Piezas de la interfaz de la aplicación (CLAUDE.md, "Interfaz de la aplicación"): las barras de vidrio oscuro que
// flotan arriba y abajo, el post con su pie (siempre las mismas acciones, en el mismo orden), hojas y muestras de estilo.
// Todo lo que no pertenece al post va en la fuente de la aplicación (Inter).
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { fontStack } from '@soulnet/model/constants';
import { bgHex } from '@soulnet/model/color';
import { PostCard, AroundBehind } from '../components/Post.jsx';
import Quote from '../components/Quote.jsx';
import { FOOT } from '../components/icons.jsx';
import { go, href, parse } from './router.js';
import { markSectionNav } from './viewstate.js';
import { fmtCount, handleOf } from './convert.js';
import { setHero } from './vt.js';
import { useApp } from './ctx.js';
import { useDesk, useShell } from './desk.js';
import { peek } from './store.js';
import { ref, src, useFiles } from './files.js';
import { clearSearch } from '../search/state.js';

const sv = (d, extra = {}) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...extra}>{d}</svg>
);
export const I = {
  ...FOOT,
  back: sv(<path d="M15 5l-7 7 7 7" />, { strokeWidth: 2 }),
  close: sv(<path d="M6 6l12 12M18 6 6 18" />, { strokeWidth: 2 }),
  more: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>,
  home: (on) => sv(<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />, on ? { fill: 'currentColor' } : {}),
  styles: (on) => sv(<><path d="m12 3 9 5-9 5-9-5z" fill={on ? 'currentColor' : 'none'} /><path d="m3 13 9 5 9-5" /></>),
  search: (on) => sv(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.9-3.9" /></>, on ? { strokeWidth: 2.8 } : {}),
  sliders: sv(<><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>),
  clock: sv(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>),
  grid: sv(<><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>),
  card: sv(<><rect x="5" y="4" width="14" height="16" rx="3" /><path d="M8.5 9h7M8.5 13h4.5" /></>),
  down: sv(<path d="m7 10 5 5 5-5" />, { strokeWidth: 2 }),
  plus: sv(<path d="M12 5v14M5 12h14" />, { strokeWidth: 2.2 }),
  check: sv(<path d="m5 12 5 5 9-10" />, { strokeWidth: 2.2 }),
};

export const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

// La foto del usuario o, si no tiene, sus iniciales. Sin usuario (sin cuenta), un círculo vacío.
export function Avatar({ user, color = '#6b47ff', size = 28 }) {
  useFiles();
  if (!user) return <span className="gav none" aria-hidden="true" style={{ width: size, height: size }} />;
  const photo = src(ref(user.avatar), true);
  return (
    <span className="gav" aria-hidden="true" style={{ width: size, height: size, background: photo ? `center/cover url("${photo}")` : color, fontSize: Math.round(size * 0.42) }}>
      {!photo && initials(user.displayName)}
    </span>
  );
}

// Barra superior: pastilla de vidrio. `left`/`right`: botones; `children`: el centro.
// En escritorio va arriba del panel de la vista (Shell.jsx).
export function TopBar({ left, right, children }) {
  const shell = useShell();
  const bar = (
    <header className={'gbar ' + (shell.on ? 'dbar' : 'gtop')}>
      <div className="gside">{left}</div>
      <div className="gmid">{children}</div>
      <div className="gside r">{right}</div>
    </header>
  );
  if (!shell.on) return bar;
  return shell.top && createPortal(bar, shell.top);
}

export const BackBtn = ({ label = 'Volver', onClick }) => (
  <button type="button" className="gib" aria-label={label} onClick={onClick || (() => (history.length > 1 ? history.back() : go('/')))}>{I.back}</button>
);

// Sin cuenta, a la derecha de la barra superior: abre la hoja para entrar, sin una acción pendiente.
// (mientras no se sabe si hay sesión, no aparece)
export function EnterPill() {
  const { me, gate } = useApp();
  return me === null ? <button type="button" className="gbtn light sm gpub genter-pill" onClick={() => gate({ do: 'enter' })}>Entrar</button> : null;
}

// Segmentos ("Para vos / Siguiendo", "Estilos / Fuentes", pestañas del perfil)
export function Seg({ items, value, onChange, label, wide }) {
  return (
    <nav className={'gseg' + (wide ? ' wide' : '')} aria-label={label}>
      {items.map(([id, name]) => (
        <button key={id} type="button" aria-pressed={value === id ? 'true' : 'false'} onClick={() => onChange(id)}>{name}</button>
      ))}
    </nav>
  );
}

// Barra inferior: Inicio, Buscar, Mis estilos y Perfil y, aparte, a la derecha, el "+" para publicar. No hay sección para
// explorar. Tocar Buscar estando en Buscar vuelve a Buscar vacío.
// Sin cuenta es la misma: Mis estilos, Perfil y "+" piden entrar, sin cambiar de sección.
export function useNav(me) {
  const { gate } = useApp();
  // cada sección arranca como se la dejó la última vez (viewstate.js)
  return (path, action) => (e) => {
    if (action && !me) { e.preventDefault(); gate(action); return; }
    if (path && parse().path !== path) markSectionNav();
    else if (path === '/buscar') clearSearch();
  };
}
// (en escritorio es la barra de la izquierda: Shell.jsx)
export function BottomNav({ me, at }) {
  const shell = useShell();
  const nav = useNav(me);
  const mine = me ? '/u/' + me.username : '/';
  if (shell.on) return null;
  return (
    <>
      <nav className="gbar gnav" aria-label="Principal">
        <a href={href('/')} onClick={nav('/')} aria-label="Inicio" aria-current={at === 'home' ? 'page' : undefined}>{I.home(at === 'home')}</a>
        <a href={href('/buscar')} onClick={nav('/buscar')} aria-label="Buscar" aria-current={at === 'search' ? 'page' : undefined}>{I.search(at === 'search')}</a>
        <a href={href('/estilos')} onClick={nav('/estilos', { do: 'styles' })} aria-label="Mis estilos" aria-current={at === 'styles' ? 'page' : undefined}>{I.styles(at === 'styles')}</a>
        <a href={href(mine)} onClick={nav(mine, { do: 'profile' })} aria-label="Perfil" aria-current={at === 'me' ? 'page' : undefined}><Avatar user={me} /></a>
      </nav>
      <a className="gfab" href={href('/nuevo')} onClick={nav(null, { do: 'new' })} aria-label="Nuevo post">{I.plus}</a>
    </>
  );
}

// Pie del post: Respuestas (con la cantidad), Citar (con la cantidad de posts que lo citan), Me gusta (con la cantidad),
// Estilo y Compartir. Teñido con el color del post.
// Citar abre Nuevo post en el paso de escribir, con la cita al final (el post se pasa por `peek`, así se ve enseguida).
export function Actions({ p, onLike, onStyle, onShare }) {
  const { gate } = useApp();
  const q = p.quoteCount || 0;
  const cite = (e) => {
    peek.set(p.id, p);
    if (!gate({ do: 'quote', id: p.id })) e.preventDefault();
  };
  return (
    <div className="pa">
      <a href={href('/post/' + p.id)} onClick={() => { setHero(p.id); peek.set(p.id, p); }} aria-label={p.replyCount === 0 ? 'Respuestas: ninguna todavía' : p.replyCount === 1 ? 'Ver la respuesta' : `Ver las ${p.replyCount} respuestas`}>{I.reply}<b>{fmtCount(p.replyCount)}</b></a>
      <a href={href('/nuevo?quote=' + encodeURIComponent(p.id))} onClick={cite} aria-label={`Citar este post (${q === 0 ? 'nadie lo citó todavía' : q === 1 ? 'lo cita 1 post' : `lo citan ${q} posts`})`}>{I.quote}<b>{fmtCount(q)}</b></a>
      <button type="button" aria-label="Me gusta" aria-pressed={p.likedByMe ? 'true' : 'false'} style={p.likedByMe ? { color: p.s.accent } : undefined} onClick={() => onLike(p)}>
        {I.heart(p.likedByMe)}<b>{fmtCount(p.likeCount)}</b>
      </button>
      <button type="button" aria-label="Ver el estilo de este post" onClick={() => onStyle(p)}>{I.drop}<b>Estilo</b></button>
      <button type="button" className="sq" aria-label="Compartir el enlace" onClick={() => onShare(p)}>{I.share}</button>
    </div>
  );
}

// Tocar la cita abre el post citado: la mini viaja y crece desde su lugar hasta arriba de sus respuestas.
export function openQuote(q, card) {
  setHero(q.id, card);
  peek.set(q.id, q);
  go('/post/' + q.id);
}

// El contenido de un lugar de la feed: un post con lo de Alrededor, o el aviso de que fue borrado.
export function PostNode({ p, act }) {
  if (p.deleted) {
    return <div className="gone" role="note">Este post fue borrado.</div>;
  }
  return (
    <>
      <AroundBehind s={p.s} assets={p.assets} />
      <PostCard
        s={p.s} assets={p.assets} meta={p.meta} runs={p.runs} gallery={p.gallery} media={p.media} marks={p.match}
        onWho={() => go('/u/' + p.author.username)}
        quote={p.quote ? <Quote q={p.quote} onOpen={act.noOpen ? null : openQuote} /> : null}
        footer={<Actions p={p} {...act} />}
      />
    </>
  );
}

// items de FeedView a partir de posts
export const feedItems = (posts, act, extra = () => ({})) => posts.map((p) => ({
  key: p.id, s: p.s, assets: p.assets, node: <PostNode p={p} act={act} />, ...extra(p),
}));

// sangría por nivel de una respuesta (unida a la anterior por una línea), en las respuestas de un post
export const REPLY_INDENT = 22;

// "Responde a @usuario", arriba de cada respuesta de un perfil. Tocarlo lleva a las respuestas del post al que responde,
// con esta respuesta como primera (y viaja hasta su lugar nuevo). `to`: ese post (viene con la respuesta).
// TODO(producto): pedido del usuario, todavía no está en CLAUDE.md (que dice que el perfil usa la sangría y la línea).
export function ReplyTo({ p, to }) {
  const who = !to ? 'un post' : to.deleted ? 'un post borrado' : handleOf(to.author);
  const open = () => {
    if (to) peek.set(to.id, to);
    peek.set(p.id, p);
    setHero(p.id);
    go(`/post/${encodeURIComponent(p.replyToId)}?first=${encodeURIComponent(p.id)}`);
  };
  return (
    <button type="button" className="grto" onClick={open} aria-label={`Responde a ${who}. Ver las respuestas de ese post, empezando por esta.`}>
      Responde a <b>{who}</b>
    </button>
  );
}

// Las respuestas de un perfil: cada una con "Responde a @usuario" arriba (sin el post al que responde).
export const replyItems = (posts, act) => posts.map((p) => ({
  key: p.id, s: p.s, assets: p.assets, node: <PostNode p={p} act={act} />, before: <ReplyTo p={p} to={p.replyTo} />,
}));

// Muestra de un estilo: "Aa" con su tipografía y sus colores.
export function StyleTile({ s, size = 56, label = 'Aa', ring }) {
  if (!s) return <span className="stile" style={{ width: size, height: size }} aria-hidden="true" />;
  return (
    <span className="stile" aria-hidden="true" style={{
      width: size, height: size, background: bgHex(s), color: s.text, fontFamily: fontStack(s.font),
      fontSize: Math.round(size * 0.4), fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? 'italic' : 'normal',
      boxShadow: ring ? '0 0 0 2px #141418, 0 0 0 4px #ffffff' : `inset 0 0 0 2px ${s.accent}`,
    }}>{label}</span>
  );
}

// Hoja inferior oscura con fondo que se toca para cerrar. Escape también la cierra.
// El foco va a la hoja una sola vez, al abrirse (si se volviera a enfocar en cada cambio, un campo de texto de la hoja
// perdería el foco con cada letra), salvo que ya lo tenga algo de adentro (un campo con autoFocus).
// En escritorio es un diálogo centrado, con un "×" (app/desk.css).
export function Sheet({ onClose, label, children, tall }) {
  const { on: desk } = useDesk();
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement;
    if (ref.current && !ref.current.contains(document.activeElement)) ref.current.focus();
    const key = (e) => { if (e.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); if (prev && prev.focus && prev.isConnected) prev.focus(); };
  }, []);
  return (
    <div className="gsheet" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className={'gsheet-in' + (tall ? ' tall' : '')} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={ref}>
        <button type="button" className="ghandle" aria-label="Cerrar" onClick={onClose}>{desk ? I.close : <i />}</button>
        {children}
      </section>
    </div>
  );
}

// Menú chico de "Más opciones". En escritorio, un diálogo centrado.
export function MoreMenu({ items, onClose }) {
  const { on } = useDesk();
  if (!on) return <Menu items={items} onClose={onClose} />;
  return (
    <Sheet label="Más opciones" onClose={onClose}>
      <h2 className="gh2">Más opciones</h2>
      <div className="gmenu-d">
        {items.map(([label, fn, danger]) => (
          <button key={label} type="button" className={'gbtn' + (danger ? ' no' : '')} onClick={() => { onClose(); fn(); }}>{label}</button>
        ))}
      </div>
    </Sheet>
  );
}
function Menu({ items, onClose }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
    const out = (e) => { if (ref.current && !ref.current.contains(e.target)) closeRef.current(); };
    const key = (e) => { if (e.key === 'Escape') closeRef.current(); };
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key); };
  }, []);
  return (
    <div className="gmenu" role="menu" ref={ref}>
      {items.map(([label, fn, danger]) => (
        <button key={label} type="button" role="menuitem" className={danger ? 'danger' : ''} onClick={() => { onClose(); fn(); }}>{label}</button>
      ))}
    </div>
  );
}

export const authorLine = (u, me) => (me && u.id === me.id ? 'vos' : handleOf(u));

export function Loading({ text = 'Cargando…' }) {
  return <p className="gload" role="status">{text}</p>;
}

export function ErrorNote({ error, onRetry }) {
  return (
    <div className="gerr" role="alert">
      <p>{error.status === 0 ? 'No se pudo conectar con el servidor. ¿Está corriendo la API (npm run dev:api)?' : error.message}</p>
      {onRetry && <button type="button" className="gbtn" onClick={onRetry}>Reintentar</button>}
    </div>
  );
}
