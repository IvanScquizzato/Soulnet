// Piezas que comparten los controles del editor de posts y los del editor de perfil.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HEX, fontStack } from '@soulnet/model/constants';
import { tsColor } from '@soulnet/model/color';

// Fila que se desliza de costado; al aparecer, centra la opción elegida.
export function Row({ children, className = 'row' }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const r = ref.current;
    const on = r.querySelector('[aria-pressed=true]');
    r.scrollLeft = on ? on.offsetLeft - (r.clientWidth - on.offsetWidth) / 2 : 0;
  }, []);
  return <div className={className} ref={ref}>{children}</div>;
}

// Un evento nativo 'change' (al soltar el deslizador o cerrar el selector de color) guarda en el historial.
export function useNativeChange(ref, fn) {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => {
    const el = ref.current;
    const h = () => f.current();
    el.addEventListener('change', h);
    return () => el.removeEventListener('change', h);
  }, [ref]);
}

// Un campo para escribir el color (escritorio). Mientras no es un color válido, el estilo no cambia.
export function HexField({ value, onChange, label }) {
  const [draft, setDraft] = useState(null);
  const put = (raw) => {
    setDraft(raw);
    const t = raw.trim().toLowerCase().replace(/^#?/, '#');
    const v = /^#[0-9a-f]{3}$/.test(t) ? '#' + [...t.slice(1)].map((c) => c + c).join('') : t;
    if (HEX.test(v) && v !== value && t.length !== 4) onChange(v);
    return v;
  };
  // la forma corta (#fa0) se toma al salir del campo: puede ser el principio de una larga
  const end = () => {
    const t = (draft || '').trim().toLowerCase().replace(/^#?/, '#');
    if (/^#[0-9a-f]{3}$/.test(t)) onChange('#' + [...t.slice(1)].map((c) => c + c).join(''));
    setDraft(null);
  };
  return (
    <label className="hexf">
      <span>Hex</span>
      <input type="text" className="fld" spellCheck={false} autoComplete="off" maxLength={7} aria-label={`${label}, en hex`} value={draft ?? value}
        onChange={(e) => put(e.target.value)} onBlur={end} onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </label>
  );
}

export function TsChip({ t, s, pressed, onClick, ...rest }) {
  const font = fontStack(t && t.font !== 'base' ? t.font : s.font);
  const bold = t ? t.bold : s.bold;
  const italic = t ? t.italic : s.italic;
  return (
    <button type="button" className="tsc" aria-pressed={pressed ? 'true' : 'false'} onClick={onClick} {...rest}>
      <i style={{ background: t ? tsColor(t, s) : s.text }} />
      <span style={{ fontFamily: font, fontWeight: bold ? 700 : 400, fontStyle: italic ? 'italic' : 'normal' }}>{t ? t.name : 'Base'}</span>
    </button>
  );
}
