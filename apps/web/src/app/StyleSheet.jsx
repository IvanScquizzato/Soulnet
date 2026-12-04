// Hoja de Estilo (desde el pie del post, o "Estilo de este perfil" en un perfil con versión de perfil): el estilo con un
// post (o un perfil) de ejemplo y sus versiones (StyleShow.jsx), y abajo Guardar / Guardado. Con una versión de perfil
// elegida, también Usar en mi perfil. Desde acá se busca (docs/busqueda.md, "Otras entradas"): los posts (o los perfiles)
// con este estilo y los parecidos.
// TODO(producto): pedido del usuario, todavía no está en CLAUDE.md (que describe la hoja con lo que trae el estilo, la
// cantidad de posts de la versión y los botones Guardar estilo, Usar en un post y Ver versiones).
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { useApp } from './ctx.js';
import { StyleShow } from './StyleShow.jsx';
import { learnStyle } from '../search/names.js';
import { Sheet, I } from './ui.jsx';

export { versionLabel } from './StyleShow.jsx';

export default function StyleSheet({ p, onClose }) {
  const app = useApp();
  // la versión del post trae solo lo que no cambia (número, nombre, estilo); lo que sí cambia (el nombre del estilo,
  // los autores, cuántos posts la usan, cuántos lo tienen guardado) se pide al abrir la hoja
  const v = p.version || {};
  const [st, setSt] = useState(null);
  const [sel, setSel] = useState(v.number);
  useEffect(() => {
    if (!v.styleId) return undefined;
    let off = false;
    api.style(v.styleId).then((x) => { if (!off) setSt(x); }).catch((e) => app.toast(e.message));
    return () => { off = true; };
  }, [v.styleId, app.toast, app.epoch]);

  const toggle = async () => {
    if (!st) return;
    const on = !st.savedByMe;
    const pending = { do: 'saveStyle', id: st.id, post: p.id };
    if (!app.gate(pending)) return;
    setSt({ ...st, savedByMe: on, savedCount: st.savedCount + (on ? 1 : -1) });
    try {
      await (on ? api.saveStyle(st.id, p.id) : api.unsaveStyle(st.id)); // (desde un perfil no hay post)
      app.toast(on ? 'Se guardó en Mis estilos.' : 'Ya no tenés este estilo.');
    } catch (e) { setSt(st); app.fail(e, on ? pending : { do: 'enter' }); }
  };

  // de una versión de perfil, también se puede usar en el perfil propio
  const ver = st && st.versions.find((x) => x.number === sel);
  const mine = p.user && app.me && p.user.id === app.me.id && sel === v.number; // ya la tiene puesta
  // buscar: todas las versiones del estilo; los parecidos, a la versión elegida
  const isProfile = ver ? ver.type === 'profile' : !!p.s && p.s.type === 'profile';
  const likeKey = ver ? ver.key : sel === v.number ? v.key : null;
  const withStyle = (prof) => {
    if (st) learnStyle(st.id, st.name);
    app.search({ tab: prof ? 'perfiles' : 'posts', estilo: v.styleId });
  };
  return (
    <Sheet label={p.user ? 'Estilo del perfil' : 'Estilo del post'} onClose={onClose} tall>
      <StyleShow
        st={st} styleId={v.styleId} name={v.styleName} original={v.originalAuthor} tile={p.s}
        sel={sel} onSel={setSel} seed={v.number != null ? { n: v.number, s: p.s, assets: p.assets } : null} user={p.user}
      />
      {v.styleId && (
        <div className="ssh-acts ssh-find">
          <button type="button" className="gbtn" onClick={() => withStyle(isProfile)}>{isProfile ? 'Ver perfiles con este estilo' : 'Ver posts con este estilo'}</button>
          {!isProfile && likeKey && <button type="button" className="gbtn" onClick={() => app.search({ tab: 'posts', like: likeKey })}>Buscar parecidos</button>}
        </div>
      )}
      <div className="ssh-acts">
        {ver && ver.type === 'profile' && !mine && <button type="button" className="gbtn lg" onClick={() => app.useInProfile(ver)}>Usar en mi perfil</button>}
        <button type="button" className={'gbtn lg' + (st && st.savedByMe ? ' ghost' : ' light')} aria-pressed={st && st.savedByMe ? 'true' : 'false'} disabled={!st} onClick={toggle}>
          {st && st.savedByMe ? <>{I.check}Guardado</> : 'Guardar'}
        </button>
      </div>
    </Sheet>
  );
}
