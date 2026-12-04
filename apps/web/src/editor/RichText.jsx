// Edición del texto de tu post, directamente sobre el post, con estilos de texto por fragmento.
// El DOM del texto lo maneja este componente (contenteditable); el modelo es siempre la lista de fragmentos { t, s }.
// Los teclados con autocompletado y corrección (composición) son el caso delicado: durante la composición no se toca
// el DOM y al terminar se vuelve a leer y normalizar.
// La galería va dentro del texto, como un párrafo más: un bloque no editable (data-gal) que se ubica después del
// párrafo número `at`. No es parte del texto: al leer el DOM se saltea.
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cleanRuns } from '@soulnet/model/clean';
import { MAX_LEN } from '@soulnet/model/constants';
import { runsLen, flat, styleAt, applyRange, applyFont, insertAt, galPos, runKey, fromKey, withFont } from '@soulnet/model/runs';
import { bodyCss, spanCss } from '../render/look.js';
import { fontFamilyOf } from '../render/fontreg.js';

const ZWSP = /​/g;

// io.max: cuántos caracteres entran (el texto de un post, 600; la bio de un perfil, 300)
function createController(pb, io) {
  const MAX = io.max || MAX_LEN;
  let runs = [];
  let pending = null; // estilo elegido sin selección: lo próximo que se escriba sale con él
  let pre = null; // posición del cursor antes de una entrada
  let composing = false;
  let lastSel = null;
  let forced = null; // estilo que sigue al escribir justo después de la galería (el del carácter anterior)
  const gal = () => io.getGal(); // { el, at } o null
  const galAt = () => { const g = gal(); return g ? galPos(runs, g.at) : null; };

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
          if (c.dataset && c.dataset.gal) continue;
          if (/^(DIV|P)$/.test(c.nodeName) && out.length) push('\n', s);
          walk(c, c.dataset && c.dataset.s ? c.dataset.s : s);
        }
      }
    };
    walk(root, 'base');
    return out.map((r) => ({ t: r.t, ...fromKey(r.s) }));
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
    const g = gal();
    // justo en el lugar de la galería (salvo al final del texto), el cursor va después de ella
    if (g && g.el.parentNode === pb && p === galAt() && p < runsLen(runs)) return [pb, [...pb.childNodes].indexOf(g.el) + 1];
    let cum = 0;
    let first = null;
    const w = document.createTreeWalker(pb, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (g && g.el.contains(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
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
    let cum = 0;
    let gp = null;
    const kids = [...pb.childNodes];
    for (let i = 0; i < kids.length; i++) {
      const c = kids[i];
      let s;
      if (c.nodeType === 1 && c.dataset.gal) {
        if (gp !== null) return false;
        gp = cum;
        prev = null;
        continue;
      }
      if (c.nodeType === 3) s = 'base';
      else if (c.nodeName === 'SPAN' && c.dataset.s && c.childNodes.length === 1 && c.firstChild.nodeType === 3) s = c.dataset.s;
      else if (c.nodeName === 'BR' && c.dataset.end && i === kids.length - 1) continue;
      else return false;
      if (s === prev || !c.textContent.length) return false;
      prev = s;
      cum += c.textContent.length;
    }
    // la galería tiene que estar en su lugar (después del párrafo `at`)
    if (galAt() !== gp) return false;
    const t = kids.filter((c) => !(c.dataset && c.dataset.gal)).map((c) => c.textContent).join('');
    const hasEnd = !!pb.querySelector('br[data-end]');
    return hasEnd === (!t.length || t.endsWith('\n')) && !t.includes('​');
  }

  function paint() {
    const s = io.getStyle();
    const m = new Map(s.textStyles.map((t) => [t.id, t]));
    pb.querySelectorAll('span[data-s]').forEach((sp) => {
      const k = fromKey(sp.dataset.s);
      const t = m.get(k.s);
      sp.style.cssText = '';
      if (t) Object.assign(sp.style, spanCss(t, s));
      const fam = fontFamilyOf(k.f);
      if (fam) sp.style.fontFamily = fam;
    });
  }

  function fill() {
    pb.textContent = '';
    const g = gal();
    const at = g ? galPos(runs, g.at) : -1;
    let cum = 0;
    let placed = !g;
    const put = (t, s) => {
      if (!t) return;
      if (s === 'base') pb.append(document.createTextNode(t));
      else {
        const sp = document.createElement('span');
        sp.dataset.s = s;
        sp.textContent = t;
        pb.append(sp);
      }
    };
    for (const r of runs) {
      if (!placed && at >= cum && at < cum + r.t.length) {
        put(r.t.slice(0, at - cum), runKey(r));
        pb.append(g.el);
        placed = true;
        put(r.t.slice(at - cum), runKey(r));
      } else put(r.t, runKey(r));
      cum += r.t.length;
    }
    if (!placed) pb.append(g.el);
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
    io.onRedraw();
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
    const res = insertAt(runs, s.a, s.b, str, style, MAX);
    runs = res.runs;
    // tras un salto de línea, lo próximo que se escriba sigue con el mismo estilo
    pending = str.endsWith('\n') && style !== 'base' ? style : null;
    redraw(s.a + res.n);
    afterText();
  }

  function normalize() {
    const sel = getSel();
    runs = cleanRuns(ser(pb), MAX) || [];
    const caret = sel ? Math.min(sel.a, runsLen(runs)) : runsLen(runs);
    let dirty = !canonical();
    const st = pending || forced;
    if (st && pre != null && caret > pre) {
      runs = applyRange(runs, pre, caret, st);
      dirty = true;
    }
    pending = null;
    forced = null;
    pre = null;
    if (runsLen(runs) >= MAX) dirty = true;
    if (dirty) redraw(caret);
    afterText();
  }

  const on = {
    beforeinput(e) {
      const it = e.inputType;
      if (it.startsWith('format') || it === 'insertFromDrop') { e.preventDefault(); return; }
      if (it === 'insertParagraph' || it === 'insertLineBreak') { e.preventDefault(); typeText('\n'); return; }
      // borrar justo al lado de la galería borra el carácter de al lado, no la galería
      const gp = galAt();
      if ((it === 'deleteContentBackward' || it === 'deleteContentForward') && gp !== null) {
        const s = getSel();
        if (s && s.a === s.b && s.a === gp) {
          e.preventDefault();
          const back = it === 'deleteContentBackward';
          if (back ? s.a > 0 : s.a < runsLen(runs)) {
            const a = back ? s.a - 1 : s.a;
            runs = insertAt(runs, a, a + 1, '', 'base').runs;
            redraw(a);
            afterText();
          }
          return;
        }
      }
      if (it.startsWith('insert') && runsLen(runs) >= MAX) {
        const s = getSel();
        if (s && s.a === s.b) { e.preventDefault(); return; }
      }
      if (!composing) {
        const s = getSel();
        pre = s ? s.a : null;
        // al escribir justo después de la galería se sigue el estilo del carácter anterior
        forced = s && s.a === s.b && s.a > 0 && s.a === gp && it.startsWith('insert') ? styleAt(runs, s.a) : null;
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
    // la galería cambió de lugar (o apareció o se fue): se redibuja sin perder el cursor
    regal() {
      const sel = document.activeElement === pb ? getSel() : null;
      redraw(sel ? sel.a : null, sel ? sel.b : null);
    },
    // dónde está el cursor (para "Galería acá")
    caret() {
      const s = getSel() || lastSel;
      return s ? s.a : runsLen(runs);
    },
    paint,
    // tocar una fuente: cambia la tipografía (de la selección o de lo próximo que se escriba) sin cambiar el estilo de texto
    applyFont(f) {
      const s = getSel() || lastSel;
      if (s && s.b > s.a) {
        runs = applyFont(runs, s.a, s.b, f);
        pending = null;
        redraw(s.a, s.b);
        lastSel = s;
        afterText();
      } else {
        const cur = pending || styleAt(runs, s ? s.a : 0);
        const next = withFont(cur, f);
        pending = next === styleAt(runs, s ? s.a : 0) ? null : next;
        refresh();
        if (document.activeElement !== pb) pb.focus();
      }
    },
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

// `gal`: la galería (nodo de React) o null; `galAt`: después de cuántos párrafos va.
// `max`: caracteres; `placeholder`: lo que se ve vacío; `css`: el aspecto de la caja (si no, el del texto de un post).
const RichText = forwardRef(function RichText({ runs, s, editable, max, label = 'Texto de tu post', placeholder, css, onRuns, onFocusChange, onCurStyle, gal, galAt, onRedraw }, ref) {
  const pbRef = useRef(null);
  const ctl = useRef(null);
  const io = useRef({});
  // el lugar de la galería dentro del texto: un bloque fijo que el controlador ubica y React llena
  const host = useRef(null);
  if (!host.current) {
    const h = document.createElement('div');
    h.className = 'galw';
    h.contentEditable = 'false';
    h.dataset.gal = '1';
    host.current = h;
  }
  const hasGal = !!gal && galAt != null;
  io.current = {
    getStyle: () => s,
    getGal: () => (hasGal ? { el: host.current, at: galAt } : null),
    onRuns,
    onFocus: onFocusChange,
    onCurStyle,
    onRedraw: onRedraw || (() => {}),
  };

  useLayoutEffect(() => {
    const c = createController(pbRef.current, {
      max,
      getStyle: () => io.current.getStyle(),
      onRuns: (r) => io.current.onRuns(r),
      onFocus: (f) => io.current.onFocus(f),
      onCurStyle: (x) => io.current.onCurStyle(x),
      getGal: () => io.current.getGal(),
      onRedraw: () => io.current.onRedraw(),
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

  // la galería aparece, se va o cambia de párrafo
  const galKey = hasGal ? galAt : -1;
  const lastGal = useRef(galKey);
  useLayoutEffect(() => {
    if (lastGal.current === galKey) return;
    lastGal.current = galKey;
    ctl.current.regal();
  }, [galKey]);

  // en las demás pestañas el texto no se puede editar
  useEffect(() => {
    if (!editable && document.activeElement === pbRef.current) pbRef.current.blur();
  }, [editable]);

  useImperativeHandle(ref, () => ({
    applyStyle: (id) => ctl.current.applyStyle(id),
    applyFont: (f) => ctl.current.applyFont(f),
    focus: () => pbRef.current.focus(),
    blur: () => pbRef.current.blur(),
    caret: () => ctl.current.caret(),
    el: () => pbRef.current,
  }), []);

  return (
    <>
      <div
      ref={pbRef}
      className="pb"
      style={css || bodyCss(s)}
      data-ph={placeholder && !runs.length ? placeholder : undefined}
      contentEditable={editable ? 'true' : 'false'}
      suppressContentEditableWarning
      spellCheck
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      aria-readonly={!editable}
      />
      {gal && createPortal(gal, host.current)}
    </>
  );
});

export default RichText;
