// Hoja de Estilo (desde el pie del post): nombre del estilo, versión (número y nombre), autor original, qué trae,
// cuántos lo tienen guardado y cuántos posts usan esa versión. Botones: Guardar estilo, Usar en un post y Ver versiones.
import { useEffect, useState } from 'react';
import { FMAP } from '@soulnet/model/constants';
import { bgHex } from '@soulnet/model/color';
import { api } from './api.js';
import { fmtCount, handleOf } from './convert.js';
import { useApp } from './ctx.js';
import { go } from './router.js';
import { Sheet, StyleTile, I, authorLine } from './ui.jsx';

const fontName = (id) => (FMAP[id] || FMAP.inter)[1];
const plural = (n, a, b) => (n === 1 ? `1 ${a}` : `${n} ${b}`);

// Lo que trae un estilo, contado de sus datos (sin inventar descripciones).
export function contents(s) {
  const cols = [];
  const add = (c) => { if (c && !cols.includes(c) && cols.length < 6) cols.push(c); };
  add(s.text);
  add(s.accent);
  add(bgHex(s));
  for (const l of s.layers) if (l.kind === 'fig') add(l.color);
  const anims = s.layers.reduce((n, l) => n + ((l.anims && l.anims.length) || 0), 0);
  const parts = [
    s.textStyles.length ? `${plural(s.textStyles.length, 'estilo de texto', 'estilos de texto')} (${s.textStyles.map((t) => t.name).join(', ')})` : 'sin estilos de texto extra',
    plural(s.layers.length, 'elemento', 'elementos'),
  ];
  if (anims) parts.push(plural(anims, 'animación', 'animaciones'));
  return {
    fonts: `${fontName(s.font)} · ${s.nameFont === 'base' ? fontName(s.font) : fontName(s.nameFont)}`,
    cols,
    line: parts.join(' · '),
  };
}

export const versionLabel = (v) => `Versión ${v.number}` + (v.name ? ` · “${v.name}”` : '');

export default function StyleSheet({ p, onClose }) {
  const app = useApp();
  const { me } = app;
  const v = p.version;
  const [st, setSt] = useState(null);
  const [showVers, setShowVers] = useState(false);
  useEffect(() => {
    let off = false;
    api.style(v.styleId).then((x) => { if (!off) setSt(x); }).catch((e) => app.toast(e.message));
    return () => { off = true; };
  }, [v.styleId, app]);

  const c = contents(p.s);
  const toggle = async () => {
    if (!st) return;
    const on = !st.savedByMe;
    setSt({ ...st, savedByMe: on, savedCount: st.savedCount + (on ? 1 : -1) });
    try {
      await (on ? api.saveStyle(st.id) : api.unsaveStyle(st.id));
      app.toast(on ? 'Se guardó en Mis estilos.' : 'Ya no tenés este estilo.');
    } catch (e) { app.toast(e.message); setSt(st); }
  };
  const use = (n) => { onClose(); go(`/nuevo?style=${v.styleId}&v=${n}`); };

  return (
    <Sheet label="Estilo del post" onClose={onClose} tall>
      <div className="ssh-top">
        <span className="ssh-prev"><StyleTile s={p.s} size={84} /></span>
        <div className="ssh-name">
          <h2>{v.styleName}</h2>
          <span>{versionLabel(v)}</span>
          <span>Creado por <b>{authorLine(v.originalAuthor, me)}</b>{v.author.id !== v.originalAuthor.id ? <> · esta versión, de <b>{authorLine(v.author, me)}</b></> : null}</span>
        </div>
      </div>

      <div className="ssh-grid">
        <div className="gtile"><span>Texto y nombre</span><b>{c.fonts}</b></div>
        <div className="gtile"><span>Colores</span><i className="gdots">{c.cols.map((x) => <u key={x} style={{ background: x }} />)}</i></div>
        <div className="gtile wide">{c.line}</div>
      </div>

      <div className="ssh-stats">
        <span><b>{st ? fmtCount(st.savedCount) : '…'}</b> lo tienen guardado</span>
        <span><b>{fmtCount(v.postCount)}</b> {v.postCount === 1 ? 'post usa' : 'posts usan'} esta versión</span>
      </div>

      {showVers && st && (
        <div className="ssh-vers" role="list" aria-label="Versiones">
          {st.versions.slice().reverse().map((x) => (
            <div key={x.id} role="listitem" className="gver">
              <b>v{x.number}</b>
              <span className="gver-t"><span>{x.name || 'Sin nombre'}</span><small>{authorLine(x.author, me)} · {plural(x.postCount, 'post', 'posts')}</small></span>
              <span className={'gtag' + (x.isPublic ? '' : ' priv')}>{x.isPublic ? 'Pública' : 'Privada'}</span>
              <button type="button" className="gbtn sm" onClick={() => use(x.number)}>Usar</button>
            </div>
          ))}
        </div>
      )}

      <div className="ssh-acts">
        <button type="button" className={'gbtn lg' + (st && st.savedByMe ? ' ghost' : ' light')} aria-pressed={st && st.savedByMe ? 'true' : 'false'} disabled={!st} onClick={toggle}>
          {st && st.savedByMe ? <>{I.check}Guardado en Mis estilos</> : 'Guardar estilo'}
        </button>
        <div className="grow2">
          <button type="button" className="gbtn" onClick={() => use(v.number)}>Usar en un post</button>
          <button type="button" className="gbtn" aria-expanded={showVers ? 'true' : 'false'} onClick={() => setShowVers(!showVers)}>{showVers ? 'Ocultar versiones' : 'Ver versiones'}</button>
        </div>
      </div>
      <p className="gsmall">De {handleOf(v.originalAuthor)}: copiar este estilo es guardarlo; no se crea otro, así que su autor queda registrado.</p>
    </Sheet>
  );
}
