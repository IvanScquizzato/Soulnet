// Los menús de escritorio (docs/interfaz.md, "Escritorio"): la barra de navegación a la izquierda de la columna y el panel de
// la vista a la derecha. Quedan fijos al cambiar de vista: cada una pone en el panel lo suyo (desk.js, ShellCtx).
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { fontStack } from '@soulnet/model/constants';
import { bgHex } from '@soulnet/model/color';
import { fontName, useFontNames } from '../render/fontreg.js';
import { fmtCount } from './convert.js';
import { useApp } from './ctx.js';
import { backdrop, useDesk, useShell } from './desk.js';
import { href } from './router.js';
import { useStyleInfo } from './styleinfo.js';
import { Avatar, I, StyleTile, authorLine, useNav } from './ui.jsx';

// La barra inferior del celular, de costado. `at`: la sección que se ve.
export function SideNav({ me, at }) {
  const { narrow } = useDesk();
  const nav = useNav(me);
  const mine = me ? '/u/' + me.username : '/';
  const row = (id, path, label, icon, action) => (
    <a href={href(path)} onClick={nav(path, action)} aria-label={label} title={narrow ? label : undefined} aria-current={at === id ? 'page' : undefined}>
      {icon}{!narrow && <span>{label}</span>}
    </a>
  );
  return (
    <nav className="gbar dnav" aria-label="Principal">
      <span className="logo" aria-label="soulnet">{narrow ? 's' : 'soulnet'}</span>
      {row('home', '/', 'Inicio', I.home(at === 'home'))}
      {row('search', '/buscar', 'Buscar', I.search(at === 'search'))}
      {row('styles', '/estilos', 'Mis estilos', I.styles(at === 'styles'), { do: 'styles' })}
      {row('me', mine, 'Perfil', <Avatar user={me} />, { do: 'profile' })}
      <a className="dpub" href={href('/nuevo')} onClick={nav(null, { do: 'new' })} aria-label="Nuevo post" title={narrow ? 'Publicar' : undefined}>{I.plus}{!narrow && <span>Publicar</span>}</a>
    </nav>
  );
}

// El panel: `setTop` y `setBody` reciben los lugares donde cada vista pone lo suyo. `children`: la hoja de Estilo abierta, que
// tapa lo de abajo hasta que se cierra.
export function SidePanel({ setTop, setBody, children }) {
  return (
    <aside className="dpanel" aria-label="Panel de la vista">
      <div className="dtops" ref={setTop} />
      {children}
      <div className="dbody" ref={setBody} hidden={!!children} />
    </aside>
  );
}

// Lo que una vista pone debajo de las pastillas del panel.
export function PanelBody({ children }) {
  const shell = useShell();
  return shell.on && shell.body ? createPortal(children, shell.body) : null;
}

// Una hoja abierta en el panel, con su "×". Esc también la cierra (si no hay un diálogo encima).
export function PanelSheet({ label, onClose, children }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement;
    ref.current.focus({ preventScroll: true });
    const key = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.gsheet, .gname')) return;
      closeRef.current();
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); if (prev && prev.focus && prev.isConnected) prev.focus({ preventScroll: true }); };
  }, []);
  return (
    <section className="dcard dsheet" aria-label={label} tabIndex={-1} ref={ref}>
      <div className="dsheet-h"><span className="gcap">Estilo</span><button type="button" className="gib" aria-label="Cerrar la hoja de Estilo" onClick={onClose}>{I.close}</button></div>
      {children}
    </section>
  );
}

// "Estilo del post que estás viendo": el del post centrado, o el del perfil mientras se ve su cabecera.
// Cambia mientras se desliza: se vuelve a armar solo esta tarjeta, no la pantalla entera con todos sus posts (se notaba
// como un salto justo en el paso de un post al otro). Por eso el post al centro no es un estado de la pantalla, sino de
// `useSeen`: `seen.set` va en onSeen de la feed y `seen`, acá.
export function useSeen() {
  return useState(() => {
    let key = null;
    const subs = new Set();
    return {
      get: () => key,
      set: (k) => { if (k !== key) { key = k; subs.forEach((f) => f()); } },
      sub: (f) => { subs.add(f); return () => subs.delete(f); },
    };
  })[0];
}
// find(key): el post (o { version, s, assets, user }); sin nada (o borrado): nada.
export function StyleCard({ seen, find }) {
  const key = useSyncExternalStore(seen.sub, seen.get);
  const p = find(key);
  if (!p || p.deleted || !p.version || !p.s) return null;
  return <PanelBody><Card p={p} /></PanelBody>;
}
const colorsOf = (s) => [...new Set([s.text, s.accent, bgHex(s), ...s.textStyles.map((t) => t.color)].filter((c) => /^#[0-9a-f]{6}$/i.test(c || '')).map((c) => c.toLowerCase()))].slice(0, 5);

function Card({ p }) {
  const app = useApp();
  useFontNames();
  const v = p.version;
  const { s } = p;
  const [st, toggle] = useStyleInfo(p, 200);
  const author = st ? st.originalAuthor : v.originalAuthor;
  const on = !!(st && st.savedByMe);
  return (
    <section className="gbar dcard dstyle" aria-label={p.user ? 'Estilo del perfil' : 'Estilo del post que estás viendo'}>
      <span className="gcap">{p.user ? 'Estilo de este perfil' : 'Estilo del post que estás viendo'}</span>
      {/* cuando otro post queda al centro, cambia con un fundido */}
      <div className="dstyle-in" key={v.id || `${v.styleId}:${v.number}`}>
        <div className="ssh-top">
          <StyleTile s={s} size={64} />
          <div className="ssh-name">
            <h2>{(st ? st.name : v.styleName) || '…'}</h2>
            <span>Versión {v.number}{v.name ? ` · “${v.name}”` : ''}</span>
            {author && <span>de <b>{authorLine(author, app.me)}</b></span>}
          </div>
        </div>
        <div className="dstyle-l">
          <span className="dstyle-c" role="img" aria-label="Colores del estilo">{colorsOf(s).map((c) => <i key={c} style={{ background: c }} />)}</span>
          <span className="dstyle-f" style={{ fontFamily: fontStack(s.font) }}>{fontName(s.font)}</span>
        </div>
        <span className="dstyle-n"><b>{st ? fmtCount(st.savedCount) : '…'}</b> lo tienen guardado</span>
      </div>
      <div className="dstyle-b">
        <button type="button" className={'gbtn' + (on ? ' ghost' : ' light')} aria-pressed={on ? 'true' : 'false'} disabled={!st} onClick={toggle}>{on ? <>{I.check}Guardado</> : 'Guardar estilo'}</button>
        <button type="button" className="gbtn" onClick={() => app.openStyle(p)}>Ver todo</button>
      </div>
    </section>
  );
}

// La vista en la que se estaba, quieta y atenuada, detrás de Nuevo post (desk.js, takeBackdrop).
export function Backdrop() {
  const host = useRef(null);
  useLayoutEffect(() => {
    const b = backdrop();
    if (!b) return;
    host.current.prepend(b.node);
    for (const [el, top, left] of b.scrolls) { el.scrollTop = top; el.scrollLeft = left; }
  }, []);
  return <div className="dback" ref={host} inert="" aria-hidden="true"><i /></div>;
}
