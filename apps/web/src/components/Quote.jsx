// La cita de un post (CLAUDE.md, "Citar un post"): el post citado en miniatura, al final del contenido del post que cita.
// - Es el post citado con su estilo: su tarjeta con sus elementos de Dentro del post, su marco, su encabezado, su texto
//   y su galería, y las animaciones de sus elementos (para el scroll, `p` es el del post que cita: los elementos toman
//   el lugar de la feed más cercano, que es el del post que cita). No tiene lo de Fondo ni lo de Alrededor, ni pie, ni su
//   propia cita: si el citado cita a otro post, al final va "Cita un post de @usuario".
// - Escala: se arma con el ancho que tendría ahí un post y se achica entera, en proporción, hasta el ancho de la cita
//   (k = ancho de la cita / ancho de un post), así todo lo que está en px se achica junto (principio 4).
// - Corte: su contenido (texto y galería, en su orden) tiene un alto máximo de 0.75 × el ancho de un post, medido antes
//   de achicarla. Si no entra, el texto llega hasta la última línea que entra completa y termina en "…" (con el estilo
//   del fragmento donde se corta; si hace falta, se quitan las últimas letras para que entren los puntos). La galería
//   entra entera o no entra; si va primero y es más alta que el máximo, su caja se acota a ese alto.
// - En la mini la galería no se desliza: muestra su primer elemento (los videos, su primer cuadro).
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { galPos, splitRuns } from '@soulnet/model/runs';
import { bodyCss } from '../render/look.js';
import { onFonts, fontsVersion } from '../render/letters.js';
import { PostCard, Runs } from './Post.jsx';
import { SoloCtx } from './Layers.jsx';
import Gallery from './Gallery.jsx';

const lenOf = (runs) => runs.reduce((n, r) => n + r.t.length, 0);

// Los fragmentos hasta el carácter n, sin los espacios ni saltos de línea del final, y "…" con el estilo del fragmento
// donde se corta.
export function dotted(runs, n) {
  let [a] = splitRuns(runs, Math.max(0, n));
  const t = a.map((r) => r.t).join('');
  const end = t.replace(/\s+$/u, '').length;
  if (end < t.length) a = splitRuns(a, end)[0];
  if (!a.length) {
    const r = splitRuns(runs, Math.max(0, n))[1][0] || runs[0] || { s: 'base' };
    return [{ t: '…', s: r.s, ...(r.f ? { f: r.f } : {}) }];
  }
  const last = a[a.length - 1];
  return [...a.slice(0, -1), { ...last, t: last.t + '…' }];
}

// Hasta qué carácter entra el texto en `maxH` px, por líneas completas, y si la galería entra entera. Se mide en una
// copia sin girar ni achicar (el post puede estar inclinado), con el mismo ancho y la misma tipografía.
let host = null;
function fitOf(pb, maxH) {
  if (!host) {
    host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;contain:layout';
    document.body.append(host);
  }
  const cs = getComputedStyle(pb);
  const c = pb.cloneNode(true);
  Object.assign(c.style, {
    position: 'absolute', left: '0', top: '0', width: pb.clientWidth + 'px', transform: 'none', margin: '0',
    fontFamily: cs.fontFamily, whiteSpace: cs.whiteSpace, overflowWrap: cs.overflowWrap, wordBreak: cs.wordBreak,
  });
  host.append(c);
  const top = c.getBoundingClientRect().top;
  const lim = top + maxH + 0.5;
  const range = document.createRange();
  const walk = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
  let n = 0;
  outer: for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (node.parentElement && node.parentElement.closest('.gal')) continue; // el número de la galería no es texto
    for (let j = 0; j < node.data.length; j++) {
      range.setStart(node, j);
      range.setEnd(node, j + 1);
      const rs = range.getClientRects();
      if (rs.length && rs[rs.length - 1].bottom > lim) break outer;
      n++;
    }
  }
  const g = c.querySelector('.gal');
  const galFits = !g || g.getBoundingClientRect().bottom - top <= maxH + 0.5;
  c.remove();
  return { n, galFits };
}

const GAL_M = 24; // el margen de arriba y de abajo de la galería (12 px cada uno)

// El contenido de la mini, cortado si no entra. Primero se dibuja entero; si es más alto que `maxH`, se mide hasta dónde
// entra y se dibuja cortado con "…", quitando letras (buscando por mitades) si los puntos no entran. Todo pasa antes de
// pintar.
export function CutBody({ s, runs, gallery, media, maxH, onLayout }) {
  const ref = useRef(null);
  const fv = useSyncExternalStore(onFonts, fontsVersion, fontsVersion);
  const [st, setSt] = useState(null);
  const inp = [runs, gallery, s, maxH, fv];
  const fresh = !!st && st.inp.every((x, i) => x === inp[i]);
  const cur = fresh ? st : { inp, phase: 'full' };

  useLayoutEffect(() => {
    const pb = ref.current;
    if (pb && maxH && cur.phase !== 'done') {
      const h = pb.offsetHeight;
      if (cur.phase === 'full') {
        if (h <= maxH + 1) setSt({ inp, phase: 'done', full: true });
        else {
          const gp = gallery ? galPos(runs, gallery.at) : 0;
          const { n, galFits } = fitOf(pb, maxH);
          let next;
          if (!gallery) next = { n, gal: 'none' };
          else if (n < gp) next = { n, gal: 'hide' }; // el texto de antes no entra entero: la galería tampoco
          else if (galFits) next = { n, gal: 'show' };
          else if (gp === 0) next = { n: 0, gal: 'clamp' }; // va primero y es más alta que el máximo
          else next = { n: gp, gal: 'hide' }; // no entra: los "…" van al final de la última línea de antes
          // con los puntos se prueba primero hasta donde entra el texto; si no entran, se busca (por mitades) hasta qué
          // letra entran: lo = entra seguro (solo "…"), hi = lo más que puede entrar
          setSt({ inp, phase: 'dots', lo: 0, hi: next.n, k: next.n, ...next });
        }
      } else if (cur.gal === 'clamp') setSt({ ...cur, phase: 'done' });
      else {
        const lo = h <= maxH + 1 ? cur.k : cur.lo;
        const hi = h <= maxH + 1 ? cur.hi : cur.k - 1;
        if (lo >= hi) setSt({ ...cur, lo, hi, k: lo, phase: 'done' });
        else setSt({ ...cur, lo, hi, k: Math.ceil((lo + hi) / 2) });
      }
    }
    if (onLayout) onLayout();
  });

  const gal = (g) => g && (
    <div className="galw">
      <Gallery items={g.items} s={s} srcOf={(id) => (media && media[id]) || null} still maxH={cur.gal === 'clamp' ? Math.max(40, maxH - GAL_M) : 0} />
    </div>
  );
  let a = runs;
  let b = [];
  let g = gallery;
  if (cur.phase === 'full' || cur.full) {
    if (gallery) [a, b] = splitRuns(runs, galPos(runs, gallery.at));
  } else if (cur.gal === 'clamp') {
    a = [];
  } else {
    const d = dotted(runs, cur.k);
    if (cur.gal === 'show') [a, b] = splitRuns(d, Math.min(galPos(runs, gallery.at), lenOf(d)));
    else { a = d; g = null; }
  }
  return (
    <div className="pb" ref={ref} style={bodyCss(s)}>
      <Runs runs={a} s={s} />
      {gal(g)}
      <Runs runs={b} s={s} />
    </div>
  );
}

const X = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>;

// `q`: el post citado (como lo arma toPost, con `quotesUser`). `onOpen(q, tarjeta)`: tocarla abre el post citado (en la
// feed); sin él, tocarla no hace nada (mientras se escribe el post, o en la pantalla de creación, donde el toque elige el
// elemento del post que está debajo). `onRemove`: el botón "×" para quitar la cita. `keepFocus`: tocarla no cierra el
// teclado (mientras se escribe).
export default function Quote({ q, onOpen, onRemove, keepFocus }) {
  const box = useRef(null);
  const inner = useRef(null);
  // W: el ancho de un post ahí (el del post que cita); w: el de la cita; h: el alto de la mini sin achicar
  const [geo, setGeo] = useState(null);
  const geoRef = useRef(null);
  const read = useCallback(() => {
    const el = box.current;
    const card = el && el.parentElement && el.parentElement.closest('.post');
    if (!el || !card) return;
    const W = card.offsetWidth;
    const w = el.clientWidth;
    const h = inner.current ? inner.current.offsetHeight : 0;
    const g = geoRef.current;
    if (g && g.W === W && g.w === w && g.h === h) return; // sin cambios: no se vuelve a dibujar
    geoRef.current = { W, w, h };
    setGeo(geoRef.current);
  }, []);
  useLayoutEffect(() => {
    read();
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, [read, q.deleted]);

  const open = onOpen ? () => onOpen(q, box.current && box.current.querySelector('.post')) : null;
  const tap = open ? {
    role: 'link', tabIndex: 0,
    onClick: (e) => { e.stopPropagation(); open(); },
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } },
  } : {};
  const hold = keepFocus ? { onMouseDown: (e) => e.preventDefault(), onPointerDown: (e) => e.preventDefault() } : {};
  const removeBtn = onRemove && (
    <button type="button" className="qx" aria-label="Quitar la cita"
      onPointerDown={(e) => { e.stopPropagation(); if (keepFocus) e.preventDefault(); }}
      onMouseDown={(e) => { if (keepFocus) e.preventDefault(); }}
      onClick={(e) => { e.stopPropagation(); onRemove(); }}>
      <u>{X}</u>
    </button>
  );

  // si el citado se borró, solo el mensaje (tocarlo abre su pantalla: sus respuestas se siguen viendo)
  if (q.deleted) {
    return (
      <div className={'qt qgone' + (open ? ' qtap' : '')} ref={box} data-qid={q.id} aria-label={open ? 'Post citado: fue borrado. Abrir su pantalla.' : undefined} {...tap} {...hold}>
        <span>Este post fue borrado.</span>
        {removeBtn}
      </div>
    );
  }

  const k = geo && geo.W ? geo.w / geo.W : 1;
  const txt = q.runs.map((r) => r.t).join('').replace(/\s+/g, ' ').trim();
  return (
    <div
      className={'qt' + (open ? ' qtap' : '')} ref={box} data-qid={q.id} style={{ height: geo ? geo.h * k : 0 }}
      aria-label={`Post citado de ${q.meta.name} (${q.meta.handle}): ${txt.length > 120 ? txt.slice(0, 120) + '…' : txt}${open ? '. Abrir.' : ''}`}
      {...tap} {...hold}
    >
      <div className="qin" ref={inner} aria-hidden="true" style={{ width: geo ? geo.W : '100%', transform: `scale(${k})`, visibility: geo ? undefined : 'hidden' }}>
        {/* "Mostrar solo" del editor no mira adentro de la cita (sus elementos tienen sus propios ids) */}
        <SoloCtx.Provider value={null}>
          <PostCard
            mini s={q.s} assets={q.assets} meta={q.meta}
            body={<CutBody s={q.s} runs={q.runs} gallery={q.gallery} media={q.media} maxH={geo ? 0.75 * geo.W : 0} onLayout={read} />}
            quote={q.quotesUser ? <div className="qline">Cita un post de @{q.quotesUser}</div> : null}
          />
        </SoloCtx.Provider>
      </div>
      {removeBtn}
    </div>
  );
}
