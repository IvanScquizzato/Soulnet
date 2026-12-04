// El nombre visible, editado ahí mismo, en la tarjeta del perfil: texto plano de hasta 50 caracteres, en una sola línea
// (todo el nombre usa su estilo de texto). Vacío, se usa el @usuario.
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { MAX_NAME } from '@soulnet/model/constants';

export function cleanName(t) {
  let out = '';
  for (const ch of String(t).replace(/\s+/g, ' ').trimStart()) {
    if (out.length + ch.length > MAX_NAME) break;
    out += ch;
  }
  return out;
}

const NameEdit = forwardRef(function NameEdit({ value, css, editable, fallback, onChange, onFocusChange }, ref) {
  const el = useRef(null);
  const composing = useRef(false);
  useImperativeHandle(ref, () => ({ blur: () => el.current.blur(), el: () => el.current }), []);
  // el texto lo maneja el navegador mientras se escribe; si cambia desde afuera, se pone
  useLayoutEffect(() => {
    if (document.activeElement !== el.current && el.current.textContent !== value) el.current.textContent = value;
  }, [value]);
  useLayoutEffect(() => { if (!editable && document.activeElement === el.current) el.current.blur(); }, [editable]);

  const read = () => {
    if (composing.current) return;
    const raw = el.current.textContent;
    const t = cleanName(raw);
    // pasado el límite (o con saltos de línea pegados), se corta y el cursor queda al final
    if (raw.length > MAX_NAME || /[\n\r\t]/.test(raw) || el.current.children.length) {
      el.current.textContent = t;
      const r = document.createRange();
      r.selectNodeContents(el.current);
      r.collapse(false);
      const sel = document.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    }
    onChange(t);
  };
  return (
    <h1
      ref={el} style={css} contentEditable={editable ? 'true' : 'false'} suppressContentEditableWarning spellCheck={false}
      role="textbox" aria-label="Tu nombre visible" aria-readonly={!editable} data-ph={!value ? fallback : undefined}
      onInput={read}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; read(); }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); el.current.blur(); } }}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' '));
      }}
      onDrop={(e) => e.preventDefault()}
      onFocus={() => onFocusChange(true)}
      onBlur={() => {
        const t = cleanName(el.current.textContent).trimEnd() || fallback;
        el.current.textContent = t;
        onChange(t);
        onFocusChange(false);
      }}
    />
  );
});

export default NameEdit;
