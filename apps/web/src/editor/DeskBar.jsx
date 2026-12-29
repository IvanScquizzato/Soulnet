// La barra de arriba del editor en escritorio (docs/editor.md, "Disposición en escritorio") y los atajos de teclado.
import { useEffect, useRef } from 'react';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? '⌘' : 'Ctrl';

function Keys({ n, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const out = (e) => { if (!ref.current.contains(e.target) && !e.target.closest('.dkeys-b')) onClose(); };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, [onClose]);
  const list = [
    [`${MOD} Z · ${MOD} Mayús Z`, 'Deshacer · rehacer'], [`1 … ${n}`, 'Cambiar de pestaña'], ['← ↑ → ↓', 'Mover 1% (con Mayús, 5%)'],
    ['[ · ]', 'Más atrás · más adelante'], ['Tab · Mayús Tab', 'Elegir el siguiente · el anterior'], ['Supr', 'Eliminar el elegido'],
    ['Esc', 'Dejar de elegir · cerrar'], ['Mayús + esquina', 'Agrandar sin deformar'],
  ];
  return (
    <section className="dkeys" ref={ref} aria-label="Atajos de teclado">
      <b>Atajos</b>
      <dl>{list.map(([k, t]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{t}</dd></div>)}</dl>
    </section>
  );
}

const I = ({ children }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;

export default function DeskBar({ tabs, tool, onTab, title, sub, onClose, canUndo, canRedo, go, onData, dataLabel, keys, setKeys, primary }) {
  return (
    <header className="dtop">
      <div className="dtop-l">
        {onClose && <button type="button" className="dib" aria-label="Cerrar" onClick={onClose}><I><path d="M6 6l12 12M18 6 6 18" /></I></button>}
        <div className="dwhat"><b>{title}</b>{sub && <span>{sub}</span>}</div>
      </div>
      <nav className="dtabs" role="tablist" aria-label="Pestañas del editor">
        {tabs.map((t, i) => <button key={t.id} type="button" role="tab" aria-selected={tool === t.id} aria-keyshortcuts={String(i + 1)} onClick={() => onTab(t.id)}>{t.name}<small aria-hidden="true">{i + 1}</small></button>)}
      </nav>
      <div className="dtop-r">
        <button type="button" className="dib pl" aria-label="Deshacer" title={`Deshacer  ${MOD} Z`} disabled={!canUndo} onClick={() => go(-1)}><I><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></I></button>
        <button type="button" className="dib pl" aria-label="Rehacer" title={`Rehacer  ${MOD} Mayús Z`} disabled={!canRedo} onClick={() => go(1)}><I><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></I></button>
        <button type="button" className="dib pl" aria-label={dataLabel} title="Ver el estilo como datos" onClick={onData}><I><path d="M8 4H7a2 2 0 0 0-2 2v4l-2 2 2 2v4a2 2 0 0 0 2 2h1" /><path d="M16 4h1a2 2 0 0 1 2 2v4l2 2-2 2v4a2 2 0 0 1-2 2h-1" /></I></button>
        <button type="button" className="dib pl dkeys-b" aria-label="Atajos de teclado" title="Atajos de teclado" aria-expanded={keys} onClick={() => setKeys(!keys)}><I><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></I></button>
        {primary}
      </div>
      {keys && <Keys n={tabs.length} onClose={() => setKeys(false)} />}
    </header>
  );
}
