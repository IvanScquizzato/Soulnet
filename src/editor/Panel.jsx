// Piezas del panel inferior: fila de estilos de texto / elementos, menú "+", barra sobre el teclado y hoja de datos.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fontStack } from '../model/constants.js';
import { tsColor } from '../model/color.js';
import { resolveTS } from '../render/look.js';
import { TsChip } from './Controls.jsx';
import { KNAME, SPACE_LABEL } from './tools.js';

// Fila de arriba del panel (sin rótulo): en Texto elige el estilo que se edita; en Elementos, el elemento.
// El botón "+" queda fijo a la derecha.
export function ScopeRow({ mode, s, assets, editTS, bgi, noSel, popOpen, onPickTS, onPickLayer, onAdd }) {
  const sc = useRef(null);
  const selKey = mode === 'ts' ? editTS : noSel ? -1 : bgi;
  useLayoutEffect(() => {
    const el = sc.current;
    if (!el) return;
    const on = el.querySelector('[aria-pressed=true]');
    if (on && (on.offsetLeft < el.scrollLeft || on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth)) {
      el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
    }
  }, [mode, selKey]);

  let items;
  if (mode === 'ts') {
    items = [null, ...s.textStyles].map((t) => (
      <TsChip key={t ? t.id : 'base'} t={t} s={s} pressed={(t ? t.id : 'base') === editTS} onClick={() => onPickTS(t ? t.id : 'base')} />
    ));
  } else {
    // agrupados por ubicación, de atrás hacia adelante: Fondo, Alrededor, Post
    const cnt = {};
    let last = null;
    items = [];
    s.layers.forEach((l, i) => {
      if (l.space !== last) {
        last = l.space;
        items.push(<span key={'g' + l.space} className="grpl">{SPACE_LABEL[l.space]}</span>);
      }
      const name = KNAME[l.kind] + ' ' + (cnt[l.kind] = (cnt[l.kind] || 0) + 1);
      let dot;
      if (l.kind === 'image') {
        const src = assets[l.src];
        dot = <i className="im" style={{ background: src ? `url("${src}") center / cover` : '#999' }} />;
      } else if (l.kind === 'text') dot = <i className="tt" style={{ background: resolveTS(s, l.ts).color }}>T</i>;
      else dot = <i className={l.kind === 'tex' ? 'tx' : undefined} style={{ background: l.color }} />;
      items.push(
        <button key={i} type="button" className="tsc" aria-pressed={!noSel && i === bgi ? 'true' : 'false'}
          aria-label={`${name}, ${SPACE_LABEL[l.space]}`} onClick={() => onPickLayer(i)}>
          {dot}<span>{name}</span>
        </button>,
      );
    });
  }
  return (
    <div className="tsrow" aria-label={mode === 'ts' ? 'Estilo de texto que estás editando' : 'Elementos de tu post'}>
      <div className="tsscroll" ref={sc}>{items}</div>
      <button type="button" className="tsc add" aria-haspopup="menu" aria-expanded={popOpen ? 'true' : 'false'}
        aria-label={mode === 'ts' ? 'Nuevo estilo de texto' : 'Nuevo elemento'} onClick={(e) => onAdd(e.currentTarget, mode)}>+</button>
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
          {Item({ dot: s.accent, label: "Color", from: "color" })}
          {Item({ dot: s.text, dotCls: "tx", label: "Textura", from: "tex" })}
          {Item({ dot: s.text, dotCls: "tt", dotText: "T", label: "Texto", from: "text" })}
          {Item({ dotCls: "im", label: "Imagen", from: "image" })}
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
export function TsBar({ s, cur, onApply, onEdit, chipsRef }) {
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
        <button type="button" className="tsc add" onClick={onEdit}>Editar estilos</button>
      </div>
    </div>
  );
}

// "Ver el estilo como datos".
export function DataSheet({ data, onClose }) {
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
          <b id="sh-t">Tu post como datos</b>
          <button ref={closeRef} className="ib" type="button" aria-label="Cerrar" onClick={onClose}>
            <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <p>Así se guarda tu post: el estilo son valores acotados de una lista conocida, nunca CSS libre. El texto solo guarda qué estilo usa cada fragmento, y las imágenes se guardan aparte: el estilo solo las nombra.</p>
        <pre>{json}</pre>
        <button className="copy" type="button" onClick={copy}>{copied}</button>
      </div>
    </div>
  );
}
