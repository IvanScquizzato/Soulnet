// Piezas que comparten los controles del editor de posts y los del editor de perfil.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { fontStack } from '@soulnet/model/constants';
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
