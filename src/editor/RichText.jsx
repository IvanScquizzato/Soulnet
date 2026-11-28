// Edición del texto de tu post, directamente sobre el post, con estilos de texto por fragmento.
// El DOM del texto lo maneja este componente (contenteditable); el modelo es siempre la lista de fragmentos { t, s }.
// Los teclados con autocompletado y corrección (composición) son el caso delicado: durante la composición no se toca
// el DOM y al terminar se vuelve a leer y normalizar.
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { cleanRuns } from '../model/clean.js';
import { MAX_LEN } from '../model/constants.js';
import { runsLen, flat, styleAt, applyRange, insertAt } from '../model/runs.js';
import { bodyCss, spanCss } from '../render/look.js';

const ZWSP = /​/g;

function createController(pb, io) {
  let runs = [];
  let pending = null; // estilo elegido sin selección: lo próximo que se escriba sale con él
  let pre = null; // posición del cursor antes de una entrada
  let composing = false;
  let lastSel = null;

  // DOM -> fragmentos
  function ser(root) {
    const out = [];
    const push = (t, s) => {
      if (!t) return;
      const l = out[out.length - 1];
      if (l && l.s === s) l.t += t;
      else out.push({ t, s });
    };
    const walk = (n, s) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) push(c.data.replace(ZWSP, ''), s);
        else if (c.nodeName === 'BR') { if (!c.dataset.end) push('\n', s); }
        else if (c.nodeType === 1) {
          if (/^(DIV|P)$/.test(c.nodeName) && out.length) push('\n', s);
          walk(c, c.dataset && c.dataset.s ? c.dataset.s : s);
        }
      }
    };
    walk(root, 'base');
    return out;
  }

  function getSel() {
    const sel = document.getSelection();
    if (!sel || !sel.rangeCount || !pb.contains(sel.anchorNode)) return null;
    const r = sel.getRangeAt(0);
    const pos = (node, off) => {
      const rr = document.createRange();
      rr.setStart(pb, 0);
      rr.setEnd(node, off);
      return runsLen(ser(rr.cloneContents()));
    };
    const a = pos(r.startContainer, r.startOffset);
    return { a, b: r.collapsed ? a : pos(r.endContainer, r.endOffset) };
  }

  // El cursor pertenece al fragmento del carácter anterior: así seguir escribiendo continúa ese estilo.
  function locate(p) {
    let cum = 0;
    let first = null;
    const w = document.createTreeWalker(pb, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (!first) first = n;
      const L = n.data.length;
      if (p > cum && p <= cum + L) return [n, p - cum];
      cum += L;
    }
    if (first && p === 0) return [first, 0];
    const end = pb.querySelector('br[data-end]');
    return end ? [pb, [...pb.childNodes].indexOf(end)] : [pb, pb.childNodes.length];
  }

  function setSel(a, b) {
    const sel = document.getSelection();
    const r = document.createRange();
    const [n1, o1] = locate(a);
    const [n2, o2] = locate(b);
    r.setStart(n1, o1);
    r.setEnd(n2, o2);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  // ¿El DOM ya está en la forma canónica (texto suelto para Base, un span por fragmento con estilo)?
  function canonical() {
    let prev = null;
    const kids = [...pb.childNodes];
    for (let i = 0; i < kids.length; i++) {
      const c = kids[i];
      let s;
      if (c.nodeType === 3) s = 'base';
      else if (c.nodeName === 'SPAN' && c.dataset.s && c.childNodes.length === 1 && c.firstChild.nodeType === 3) s = c.dataset.s;
      else if (c.nodeName === 'BR' && c.dataset.end && i === kids.length - 1) continue;
      else return false;
      if (s === prev || !c.textContent.length) return false;
      prev = s;
    }
    const t = pb.textContent;
    const hasEnd = !!pb.querySelector('br[data-end]');
    return hasEnd === (!t.length || t.endsWith('\n')) && !t.includes('​');
  }

  function paint() {
    const s = io.getStyle();
    const m = new Map(s.textStyles.map((t) => [t.id, t]));
    pb.querySelectorAll('span[data-s]').forEach((sp) => {
      const t = m.get(sp.dataset.s);
      if (!t) { sp.style.cssText = ''; return; }
      Object.assign(sp.style, spanCss(t, s));
    });
  }

  function fill() {
    pb.textContent = '';
    for (const r of runs) {
      if (r.s === 'base') pb.append(document.createTextNode(r.t));
      else {
        const sp = document.createElement('span');
        sp.dataset.s = r.s;
        sp.textContent = r.t;
        pb.append(sp);
      }
    }
    // un <br> final para que el cursor pueda quedar en una línea vacía al final
    if (!runs.length || runs[runs.length - 1].t.endsWith('\n')) {
      const br = document.createElement('br');
      br.dataset.end = '1';
      pb.append(br);
    }
  }

  function redraw(caretA, caretB) {
    fill();
    paint();
    if (caretA != null) setSel(caretA, caretB ?? caretA);
  }

  function current() {
    const s = getSel() || lastSel;
    let cur = pending;
    if (!cur && s) {
      const [, st] = flat(runs);
      cur = s.b > s.a ? (st.slice(s.a, s.b).every((x) => x === st[s.a]) ? st[s.a] : null) : styleAt(runs, s.a);
    }
    return cur;
  }
  const refresh = () => io.onCurStyle(current());
  function afterText() {
    io.onRuns(runs);
    refresh();
  }

  function typeText(str) {
    const s = getSel() || lastSel || { a: runsLen(runs), b: runsLen(runs) };
    const [, st] = flat(runs);
    const style = pending || (s.b > s.a ? st[s.a] : styleAt(runs, s.a)) || 'base';
    const res = insertAt(runs, s.a, s.b, str, style);
    runs = res.runs;
    // tras un salto de línea, lo próximo que se escriba sigue con el mismo estilo
    pending = str.endsWith('\n') && style !== 'base' ? style : null;
    redraw(s.a + res.n);
    afterText();
  }

  function normalize() {
    const sel = getSel();
    runs = cleanRuns(ser(pb)) || [];
    const caret = sel ? Math.min(sel.a, runsLen(runs)) : runsLen(runs);
    let dirty = !canonical();
    if (pending && pre != null && caret > pre) {
      runs = applyRange(runs, pre, caret, pending);
      dirty = true;
    }
    pending = null;
    pre = null;
    if (runsLen(runs) >= MAX_LEN) dirty = true;
    if (dirty) redraw(caret);
    afterText();
  }

  const on = {
    beforeinput(e) {
      const it = e.inputType;
      if (it.startsWith('format') || it === 'insertFromDrop') { e.preventDefault(); return; }
      if (it === 'insertParagraph' || it === 'insertLineBreak') { e.preventDefault(); typeText('\n'); return; }
      if (it.startsWith('insert') && runsLen(runs) >= MAX_LEN) {
        const s = getSel();
        if (s && s.a === s.b) { e.preventDefault(); return; }
      }
      if (!composing) {
        const s = getSel();
        pre = s ? s.a : null;
      }
    },
    compositionstart() {
      composing = true;
      const s = getSel();
      pre = s ? s.a : pre;
    },
    compositionend() {
      composing = false;
      normalize();
    },
    input(e) {
      if (composing || e.isComposing) return;
      normalize();
    },
    paste(e) {
      e.preventDefault();
      typeText((e.clipboardData || window.clipboardData).getData('text/plain'));
    },
    pointerdown() { pending = null; },
    keydown(e) { if (/^(Arrow|Home|End|Page)/.test(e.key)) pending = null; },
    focus() { io.onFocus(true); refresh(); },
    blur() { pending = null; io.onFocus(false); },
  };
  const onSelChange = () => {
    if (document.activeElement !== pb) return;
    const s = getSel();
    if (s) lastSel = s;
    refresh();
  };

  return {
    attach() {
      for (const k in on) pb.addEventListener(k, on[k]);
      document.addEventListener('selectionchange', onSelChange);
    },
    detach() {
      for (const k in on) pb.removeEventListener(k, on[k]);
      document.removeEventListener('selectionchange', onSelChange);
    },
    getRuns: () => runs,
    setRuns(r) { runs = r; redraw(); },
    paint,
    // tocar un estilo en la barra sobre el teclado
    applyStyle(id) {
      const s = getSel() || lastSel;
      if (s && s.b > s.a) {
        runs = applyRange(runs, s.a, s.b, id);
        pending = null;
        redraw(s.a, s.b);
        lastSel = s;
        afterText();
      } else {
        pending = id === styleAt(runs, s ? s.a : 0) ? null : id;
        refresh();
        if (document.activeElement !== pb) pb.focus();
      }
    },
  };
}

const RichText = forwardRef(function RichText({ runs, s, editable, onRuns, onFocusChange, onCurStyle }, ref) {
  const pbRef = useRef(null);
  const ctl = useRef(null);
  const io = useRef({});
  io.current = {
    getStyle: () => s,
    onRuns,
    onFocus: onFocusChange,
    onCurStyle,
  };

  useLayoutEffect(() => {
    const c = createController(pbRef.current, {
      getStyle: () => io.current.getStyle(),
      onRuns: (r) => io.current.onRuns(r),
      onFocus: (f) => io.current.onFocus(f),
      onCurStyle: (x) => io.current.onCurStyle(x),
    });
    ctl.current = c;
    c.attach();
    return () => c.detach();
  }, []);

  // los fragmentos cambiaron desde afuera (carga, eliminar un estilo): se redibuja
  useLayoutEffect(() => {
    if (ctl.current.getRuns() !== runs) ctl.current.setRuns(runs);
  }, [runs]);

  useLayoutEffect(() => { ctl.current.paint(); }, [s]);

  // en las demás pestañas el texto no se puede editar
  useEffect(() => {
    if (!editable && document.activeElement === pbRef.current) pbRef.current.blur();
  }, [editable]);

  useImperativeHandle(ref, () => ({
    applyStyle: (id) => ctl.current.applyStyle(id),
    blur: () => pbRef.current.blur(),
    el: () => pbRef.current,
  }), []);

  return (
    <div
      ref={pbRef}
      className="pb"
      style={bodyCss(s)}
      contentEditable={editable ? 'true' : 'false'}
      suppressContentEditableWarning
      spellCheck
      role="textbox"
      aria-multiline="true"
      aria-label="Texto de tu post"
      aria-readonly={!editable}
    />
  );
});

export default RichText;
