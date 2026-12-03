// Piezas del panel inferior: fila de estilos de texto / elementos, menú "+", barra sobre el teclado y hoja de datos.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fontStack } from '@soulnet/model/constants';
import { tsColor } from '@soulnet/model/color';
import { kidsOf, depthOf, elNames } from '@soulnet/model/tree';
import { TsChip } from './bits.jsx';
import { ElDot } from './Controls.jsx';
import { groupLabel } from './tools.js';

// Fila de arriba del panel (sin rótulo): en Texto elige el estilo que se edita; en Elementos y Animaciones, el elemento.
// El botón "+" queda fijo a la derecha (en Animaciones no se agregan elementos).
// Fila plegada: lo que está dentro de un contenedor solo aparece (a su derecha) si está elegido ese contenedor o algo de adentro.
export function ScopeRow({ mode, s, assets, editTS, selId, expanded, visible, showAdd, popOpen, onPickTS, onPickLayer, onAdd }) {
  const sc = useRef(null);
  const selKey = mode === 'ts' ? editTS : selId || '-';
  useLayoutEffect(() => {
    const el = sc.current;
    if (!el) return;
    const on = el.querySelector('[aria-pressed=true]');
    if (!on) return;
    // si el elegido abre lo que tiene dentro, queda a la izquierda para que se vea lo que aparece a su derecha
    if (on.querySelector('.cnt.open')) {
      if (on.offsetLeft < el.scrollLeft || on.offsetLeft > el.scrollLeft + el.clientWidth * 0.35) el.scrollLeft = on.offsetLeft - 8;
    } else if (on.offsetLeft < el.scrollLeft || on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
    }
  }, [mode, selKey]);

  let items;
  if (mode === 'ts') {
    items = [null, ...s.textStyles].map((t) => (
      <TsChip key={t ? t.id : 'base'} t={t} s={s} pressed={(t ? t.id : 'base') === editTS} onClick={() => onPickTS(t ? t.id : 'base')} />
    ));
  } else {
    // agrupados por ubicación, de atrás hacia adelante: Fondo, Alrededor, Post (en un perfil, Tarjeta y Pestañas); lo de adentro va después de su contenedor
    const names = elNames(s);
    let last = null;
    items = [];
    for (const l of s.layers) {
      if (!visible(l)) continue;
      if (l.space !== last) {
        last = l.space;
        items.push(<span key={'g' + l.space} className="grpl">{groupLabel(s, l.space)}</span>);
      }
      const dep = depthOf(s, l);
      const nk = kidsOf(s, l).length;
      const name = names.get(l.id);
      items.push(
        <button key={l.id} type="button" className="tsc" aria-pressed={l.id === selId ? 'true' : 'false'}
          aria-label={`${name}, ${l.in ? 'dentro de ' + names.get(l.in) : groupLabel(s, l.space)}${nk ? `, tiene ${nk} dentro` : ''}`}
          onClick={() => onPickLayer(l.id)}>
          {dep > 0 && <b className="dep" style={{ marginLeft: (dep - 1) * 6 }}>↳</b>}
          <ElDot l={l} s={s} assets={assets} />
          <span>{name}</span>
          {nk > 0 && <b className={'cnt' + (expanded.has(l.id) ? ' open' : '')}>{nk}</b>}
        </button>,
      );
    }
  }
  return (
    <div className="tsrow" aria-label={mode === 'ts' ? 'Estilo de texto que estás editando' : s.type === 'profile' ? 'Elementos de tu perfil' : 'Elementos de tu post'}>
      <div className="tsscroll" ref={sc}>{items}</div>
      {showAdd && (
        <button type="button" className="tsc add" aria-haspopup="menu" aria-expanded={popOpen ? 'true' : 'false'}
          aria-label={mode === 'ts' ? 'Nuevo estilo de texto' : 'Nuevo elemento'} onClick={(e) => onAdd(e.currentTarget, mode)}>+</button>
      )}
    </div>
  );
}

// Menú chico junto al botón "+". Hacia abajo, sobre las herramientas; si abajo no hay lugar, hacia arriba.
export function NewMenu({ pop, s, onChoose, onClose }) {
  const ref = useRef(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    el.querySelector('button')?.focus();
    const fade = () => setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    fade();
    el.addEventListener('scroll', fade);
    const outside = (e) => { if (!el.contains(e.target) && !e.target.closest('.tsc.add')) onClose(false); };
    document.addEventListener('pointerdown', outside);
    return () => { el.removeEventListener('scroll', fade); document.removeEventListener('pointerdown', outside); };
  }, [onClose]);
  const keys = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...ref.current.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
  };
  // función (no componente) para no remontar los botones en cada render y no perder el foco
  const Item = ({ cls, dot, dotCls, dotText, label, font, from }) => (
    <button key={from} type="button" role="menuitem" className={cls} onClick={() => onChoose(from)}>
      <i className={dotCls} style={dot ? { background: dot } : undefined}>{dotText}</i>
      <span style={font ? { fontFamily: font } : undefined}>{label}</span>
    </button>
  );
  return (
    <div className={'pop' + (more ? ' more' : '')} ref={ref} role="menu" style={pop.style} onKeyDown={keys}
      aria-label={pop.mode === 'bg' ? 'Nuevo elemento' : 'Nuevo estilo de texto'}>
      {pop.mode === 'bg' ? (
        <>
          {Item({ dot: s.accent, label: 'Figura', from: 'fig' })}
          {Item({ dot: s.text, dotCls: 'tx', label: 'Textura', from: 'tex' })}
          {Item({ dot: s.text, dotCls: 'tt', dotText: 'T', label: 'Texto', from: 'text' })}
          {Item({ dotCls: 'im', label: 'Imagen', from: 'image' })}
          {Item({ dotCls: 'gp', label: 'Grupo', from: 'group' })}
        </>
      ) : (
        <>
          {Item({ cls: "def", label: "Estilo predeterminado", from: "default" })}
          <p>Copiar de</p>
          {Item({ dot: s.text, label: "Base", font: fontStack(s.font), from: "base" })}
          {s.textStyles.map((t) => (
            Item({ dot: tsColor(t, s), label: t.name, font: fontStack(t.font === 'base' ? s.font : t.font), from: t.id })
          ))}
        </>
      )}
    </div>
  );
}

// Barra de estilos sobre el teclado, mientras se escribe en el post.
export function TsBar({ s, cur, onApply, onEdit, onGalHere, chipsRef }) {
  // no robar el foco del texto al tocar la barra (se cerraría el teclado y se perdería la selección)
  const keep = (e) => { if (e.target.closest('.tsc')) e.preventDefault(); };
  return (
    <div className="tsbar" aria-label="Estilos de texto" onPointerDown={keep} onMouseDown={keep}>
      <p>Seleccioná texto y tocá un estilo, o elegí uno y seguí escribiendo.</p>
      <div className="tschips" ref={chipsRef}>
        {[null, ...s.textStyles].map((t) => {
          const id = t ? t.id : 'base';
          return <TsChip key={id} t={t} s={s} pressed={id === cur} onClick={() => onApply(id)} />;
        })}
        {onEdit && <button type="button" className="tsc add" onClick={onEdit}>Editar estilos</button>}
        {onGalHere && <button type="button" className="tsc add" aria-label="Poner la galería después de este párrafo" onClick={onGalHere}>Galería acá</button>}
      </div>
    </div>
  );
}

// "Ver el estilo como datos".
export function DataSheet({ data, profile, onClose }) {
  const closeRef = useRef(null);
  const [copied, setCopied] = useState('Copiar');
  const json = JSON.stringify(data, null, 2);
  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current.focus();
    return () => { if (prev && prev.focus) prev.focus(); };
  }, []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(json); setCopied('Copiado'); } catch { setCopied('No se pudo copiar'); }
    setTimeout(() => setCopied('Copiar'), 1600);
  };
  return (
    <div className="sheet" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet-in" role="dialog" aria-modal="true" aria-labelledby="sh-t">
        <div className="sh-h">
          <b id="sh-t">{profile ? 'Tu perfil como datos' : 'Tu post como datos'}</b>
          <button ref={closeRef} className="ib" type="button" aria-label="Cerrar" onClick={onClose}>
            <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <p>Así se guarda {profile ? 'tu perfil' : 'tu post'}: el estilo son valores acotados de una lista conocida, nunca CSS libre. {profile ? 'La bio solo guarda' : 'El texto solo guarda'} qué estilo usa cada fragmento, y las imágenes se guardan aparte: el estilo solo las nombra.{profile ? ' Tu foto, tu nombre y tu bio son de tu perfil, no del estilo.' : ' La galería también va aparte: el post guarda solo los ids de sus fotos y videos.'}</p>
        <pre>{json}</pre>
        <button className="copy" type="button" onClick={copy}>{copied}</button>
      </div>
    </div>
  );
}
