// Una feed recorrible (Inicio, respuestas, perfil): el Fondo fijo en la pantalla que se transforma de un post al
// siguiente, el enfoque (los posts lejos del centro se apagan) y lo de Alrededor que se desvanece al pasar de uno a otro.
// Es la misma lógica que la vista previa del editor (CLAUDE.md, "Transición del fondo al deslizar").
// Un post borrado no tiene Fondo: mientras está al centro, la pantalla tiene el fondo neutro de la aplicación.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { feedF, morph, hasAnim, paintFondo, profileScroll, focusOf } from '../render/feed.js';
import { setStage, setProfileP, slotP, stageArea, setFeedTick, clearFeedTick, setFeedAnimated } from '../render/anim.js';
import { galPlay } from '../render/gallery.js';
import { profileOverhang, spacePosts } from '../render/gap.js';
import { vtPreparing } from './vt.js';
import { resolveAssets, subscribe as subscribeFiles } from './files.js';

const smooth = (t) => t * t * (3 - 2 * t);
const PROFILE_TOP = 12 + 52 + 12; // la barra de arriba, con su margen, y 12 px hasta la tarjeta del perfil
const BOTTOM_BAR = 100; // lo que ocupa abajo la barra de navegación, con su margen (px)

// items: [{ key, pid (id del post, si no es key), s (estilo limpio o null), assets, indent (px), line (unida a la anterior), before (nodo antes del post),
//           node (el contenido del post) }]
// head: lo que va arriba, antes de los posts (no cuenta como post). El espacio entre posts lo calcula spacePosts:
// 64 px más lo que sobresalga lo de Alrededor.
// centerFirst: arriba hay lugar para que el primer post arranque al centro de la pantalla (si no, el enfoque lo apaga).
// focusKey: el post en el que se centra la vista al aparecer.
// view: (stage) => { top, bottom }, lo que tapan arriba y abajo las barras o las hojas (px): los posts se centran en el
// espacio libre entre ellas, y el Fondo, el enfoque y las animaciones con el scroll se miden desde ese centro. Sin view,
// el centro es el de la pantalla.
// waiting: todavía se están cargando los posts (mientras tanto, si se viene de otra vista, su Fondo se queda quieto).
// restore: dónde estaba la vista la última vez (lo que devolvió ref.snap()): al aparecer, vuelve ahí. Se ancla al post
// que estaba al centro (si mientras tanto llegó otro arriba, se vuelve igual a ese post), y si ese post todavía no está
// (se está cargando), espera a que llegue. Sin post (key: null), vuelve al mismo scroll enseguida. Reemplaza a focusKey.
// profile: { s, assets }, la versión de perfil de la cabecera (que en `head` es un .prf). Arriba de todo se ven su Fondo y
// lo de Alrededor, que al deslizar pasan a los del primer post.
const FeedView = forwardRef(function FeedView({ items, head, profile = null, tail, padTop = 84, centerFirst = false, focusKey = null, view = null, waiting = false, restore = null, onNearEnd, className = '' }, ref) {
  const stageRef = useRef(null);
  const fbgRef = useRef(null);
  const feedRef = useRef(null);
  const headEl = useRef(null);
  const slotEls = useRef([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const profRef = useRef(profile);
  profRef.current = profile;
  const nearRef = useRef(onNearEnd);
  nearRef.current = onNearEnd;
  const waitRef = useRef(waiting);
  waitRef.current = waiting;
  const viewRef = useRef(view);
  viewRef.current = view;
  const stageView = useCallback((st) => (viewRef.current ? viewRef.current(st) : null), []);
  // el centro del espacio libre, medido desde el borde de arriba de la feed (px)
  const centerOf = useCallback((st) => {
    const a = stageArea(st, stageView);
    return a.top - st.getBoundingClientRect().top + a.height / 2;
  }, [stageView]);
  // deja ese post en el centro del espacio libre (si no entra, arriba de todo, no debajo de la barra)
  const centerOn = useCallback((key) => {
    const st = stageRef.current;
    const k = itemsRef.current.findIndex((it) => it.key === key);
    const el = k >= 0 ? slotEls.current[k] : null;
    if (!st || !el) return;
    const top = el.getBoundingClientRect().top - st.getBoundingClientRect().top + st.scrollTop;
    const a = stageArea(st, stageView);
    const want = el.offsetHeight > a.height - 24 ? a.top - st.getBoundingClientRect().top + 12 : centerOf(st) - el.offsetHeight / 2;
    st.scrollTop = Math.max(0, top - want);
  }, [stageView, centerOf]);

  // dónde está la vista: el post al centro y cuánto lo separa del borde de arriba (y el scroll, por si no está)
  const snap = useCallback(() => {
    const st = stageRef.current;
    if (!st) return null;
    const c = st.getBoundingClientRect().top + centerOf(st);
    let best = -1;
    let bd = Infinity;
    slotEls.current.slice(0, itemsRef.current.length).forEach((el, i) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      const d = Math.abs(r.top + r.height / 2 - c);
      if (d < bd) { bd = d; best = i; }
    });
    const el = best >= 0 ? slotEls.current[best] : null;
    return {
      top: st.scrollTop,
      key: el ? itemsRef.current[best].key : null,
      off: el ? el.getBoundingClientRect().top - st.getBoundingClientRect().top : 0,
    };
  }, [centerOf]);
  // volver a donde estaba (restore): devuelve si ya se pudo
  const back = useRef(restore && { ...restore, until: 0 });
  const backTo = useCallback(() => {
    const r = back.current;
    const st = stageRef.current;
    if (!r || !st) return;
    if (r.until && performance.now() > r.until) { back.current = null; return; }
    const k = r.key ? itemsRef.current.findIndex((it) => it.key === r.key) : -1;
    const el = k >= 0 ? slotEls.current[k] : null;
    if (el) st.scrollTop = Math.max(0, el.getBoundingClientRect().top - st.getBoundingClientRect().top + st.scrollTop - r.off);
    else if (r.key && waitRef.current) return; // ese post todavía no llegó
    else st.scrollTop = r.top; // ya no está: al mismo lugar
    // mientras la vista se termina de acomodar (tipografías, lo que se actualiza por detrás), se mantiene ahí
    if (!r.until) r.until = performance.now() + 1500;
  }, []);
  // si se toca o se desliza, ya no se la lleva a ningún lado
  const letGo = () => { back.current = null; if (focus.current) focus.current.until = 1; };

  useImperativeHandle(ref, () => ({
    snap,
    stage: () => stageRef.current,
    // lo que sigue cambia la lista: el post que está al centro sigue al centro
    hold: () => { const s = snap(); back.current = s && s.key ? { ...s, until: 0 } : null; },
    top: () => { if (stageRef.current) stageRef.current.scrollTop = 0; },
    // volver a centrar ese post (por ejemplo, porque se abrió el teclado): se acomoda la feed al tamaño nuevo y se
    // centra, también si en el momento siguiente la feed se vuelve a acomodar
    center: (key) => { focus.current = { key, until: performance.now() + 600 }; fitRef.current(); },
  }));

  const paint = useCallback(() => {
    const st = stageRef.current;
    const fb = fbgRef.current;
    if (!st || !fb) return;
    const list = itemsRef.current;
    const slots = slotEls.current.slice(0, list.length);
    const prof = profRef.current;
    const head = prof && headEl.current ? headEl.current.querySelector('.prf') : null;
    const scr = { W: fb.clientWidth, H: fb.clientHeight };
    const ready = list.length > 0 && !slots.some((x) => !x);
    // el perfil: su avance va de 0 (arriba de todo) a 1 (el primer post al centro)
    let pw = 0;
    let PF = null;
    if (head) {
      let s1 = null;
      if (ready) {
        const q = slots[0].getBoundingClientRect();
        s1 = st.scrollTop + q.top + q.height / 2 - st.getBoundingClientRect().top - centerOf(st);
      }
      const { p, w } = profileScroll(st.scrollTop, s1);
      pw = w;
      setProfileP(head, p);
      head.style.setProperty('--aw', w.toFixed(3));
      head.style.setProperty('--focus', focusOf(p).toFixed(3));
      if (w > 0) PF = feedF(prof.s, p, false, resolveAssets(prof.assets) || {}, scr);
    }
    if (PF && !ready) {
      setFeedAnimated(PF.some(hasAnim));
      paintFondo(fb, PF, scr.W, scr.H, { assets: null, t: performance.now() / 1000, dim: () => ({ dim: false, anc: false }) });
      return;
    }
    if (!ready) {
      paintFondo(fb, [], fb.clientWidth, fb.clientHeight, { assets: null, t: 0, wait: waitRef.current || slots.some((x) => !x), dim: () => ({ dim: false, anc: false }) });
      setFeedAnimated(false);
      return;
    }
    const vh = st.clientHeight;
    const sr = st.getBoundingClientRect();
    // el fondo queda quieto mientras el centro de la pantalla está sobre un post; solo cambia entre uno y otro
    const c = centerOf(st);
    const rs = slots.map((el) => {
      const q = el.getBoundingClientRect();
      const t = q.top - sr.top;
      return { t, b: t + q.height, m: Math.min(0.12 * vh, q.height * 0.25) };
    });
    const F = (i) => feedF(list[i].s, slotP(slots[i]), false, resolveAssets(list[i].assets) || {}, scr);
    const w = slots.map(() => 0);
    let ls = null;
    if (PF) { w[0] = 1 - pw; ls = morph(PF, F(0), 1 - pw); }
    for (let i = 0; i < rs.length - 1 && !ls; i++) {
      const a = rs[i].b - rs[i].m;
      const b = rs[i + 1].t + rs[i + 1].m;
      if (c <= a) { w[i] = 1; ls = F(i); } else if (c < b) {
        const t = smooth((c - a) / (b - a));
        w[i] = 1 - t;
        w[i + 1] = t;
        ls = morph(F(i), F(i + 1), t);
      }
    }
    if (!ls) { w[rs.length - 1] = 1; ls = F(rs.length - 1); }
    slots.forEach((el, k) => {
      el.style.setProperty('--aw', w[k].toFixed(3));
      // enfoque: el post al centro se ve entero; a medida que se aleja del centro se desvanece (hasta 25%)
      el.style.setProperty('--focus', focusOf(Math.abs(slotP(el))).toFixed(3));
    });
    setFeedAnimated(ls.some(hasAnim));
    paintFondo(fb, ls, fb.clientWidth, fb.clientHeight, { assets: null, t: performance.now() / 1000, dim: () => ({ dim: false, anc: false }) });
    // los videos de la galería se reproducen solo con su post al centro
    galPlay(feedRef.current);
  }, [centerOf]);

  const queued = useRef(false);
  const sched = useCallback(() => {
    if (queued.current) return;
    queued.current = true;
    requestAnimationFrame(() => { queued.current = false; paint(); });
  }, [paint]);

  useLayoutEffect(() => {
    setStage(stageRef.current, stageView);
    setFeedTick(paint);
    return () => clearFeedTick(paint);
  }, [paint]);
  useLayoutEffect(() => { paint(); }, [items, waiting, profile, paint]);
  // si llega o se renueva la URL de una imagen del Fondo, se vuelve a pintar
  useEffect(() => subscribeFiles(sched), [sched]);

  // al final, espacio para que el último post pueda quedar al centro y un 40% de pantalla más para apreciarlo
  const fitRef = useRef(() => {});
  // focusKey: al aparecer, la vista se centra en ese post (mientras la feed se acomoda: tipografías, márgenes)
  const focus = useRef(null);
  if (focusKey && !restore && (!focus.current || focus.current.key !== focusKey)) focus.current = { key: focusKey, until: 0 };
  const tailRef = useRef(null);
  useEffect(() => {
    const st = stageRef.current;
    const fit = () => {
      const n = itemsRef.current.length;
      // espacio entre posts: lo de Alrededor del post centrado nunca tapa a los de al lado
      // un perfil con versión de perfil: 12 px desde la barra de arriba, más lo que sobresalga lo de Alrededor; debajo de
      // las pestañas, también cuenta lo que sobresale
      const prof = profRef.current;
      const po = prof && headEl.current ? profileOverhang(prof.s, headEl.current.querySelector('.prf')) : null;
      if (po) {
        feedRef.current.style.paddingTop = `calc(${PROFILE_TOP + Math.round(po.top)}px + var(--st))`;
        headEl.current.style.setProperty('--prf-below', Math.round(26 + po.bottom) + 'px');
      }
      const ov = spacePosts(itemsRef.current.map((it, i) => {
        const el = slotEls.current[i];
        return { el: el && el.parentElement, card: el && el.querySelector('.post'), s: it.s };
      }), { head: !!(headEl.current && headEl.current.offsetHeight), headOver: po ? po.bottom : 0 });
      if (tailRef.current) tailRef.current.style.marginTop = Math.round(26 + (n ? ov[n - 1].bottom : 0)) + 'px';
      const c = centerOf(st);
      const last = slotEls.current[n - 1];
      const h = last ? last.offsetHeight : 0;
      feedRef.current.style.paddingBottom = Math.max(120, st.clientHeight - c - h / 2) + st.clientHeight * 0.4 + 'px';
      const first = slotEls.current[0];
      if (centerFirst && first && n) {
        const safe = parseFloat(getComputedStyle(feedRef.current).getPropertyValue('--st')) || 0;
        // lo que hay entre el borde de arriba del contenido y el primer post (la cabecera, su margen, un rótulo)
        const feed = feedRef.current;
        const off = first.getBoundingClientRect().top - feed.getBoundingClientRect().top - (parseFloat(getComputedStyle(feed).paddingTop) || 0);
        // si no hay nada arriba, también lo que sobresale lo de Alrededor del primer post por arriba, así no queda
        // debajo de la barra (con algo arriba, ya lo cuenta su margen: ver spacePosts). Como mucho, hasta donde el post
        // todavía entra entero arriba de la barra de abajo (lo que sobresale suele ser una transición que se desvanece).
        const room = Math.max(0, st.clientHeight - padTop - safe - first.offsetHeight - BOTTOM_BAR);
        const over = headEl.current && headEl.current.offsetHeight ? 0 : Math.min(ov[0].top, room);
        feed.style.paddingTop = Math.max(padTop + safe + over, c - first.offsetHeight / 2 - off) + 'px';
      }
      const f = focus.current;
      const k = f ? itemsRef.current.findIndex((it) => it.key === f.key) : -1;
      if (k >= 0 && (!f.until || performance.now() < f.until)) {
        if (!f.until) f.until = performance.now() + 1500;
        centerOn(f.key);
      }
      backTo();
      // se pinta enseguida (no en el cuadro siguiente): durante una transición entre vistas, el navegador captura la
      // vista nueva sin dar cuadros, y el Fondo tiene que estar pintado para entonces
      paint();
    };
    fitRef.current = fit;
    const ro = new ResizeObserver(fit);
    ro.observe(st);
    ro.observe(feedRef.current);
    fit();
    document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, [paint, centerOf, centerOn, backTo, centerFirst, padTop, items.length]);
  // se recalcula cuando cambia un estilo
  useLayoutEffect(() => { fitRef.current(); }, [items, waiting, profile]);

  const onScroll = () => {
    sched();
    const st = stageRef.current;
    if (nearRef.current && st.scrollTop + st.clientHeight > st.scrollHeight - st.clientHeight * 1.5) nearRef.current();
  };

  // Lo que aparece después de que la vista ya se ve (llegó tarde de la API, o más posts al deslizar) entra con un
  // fundido; lo que estaba al principio, o llegó mientras una transición armaba la vista nueva, no (ya entra con ella).
  const entry = useRef(null);
  if (!entry.current) entry.current = { first: true, cls: new Map() };
  const entryOf = (key) => {
    const e = entry.current;
    if (!e.cls.has(key)) e.cls.set(key, e.first || vtPreparing() ? '' : ' late');
    return e.cls.get(key);
  };
  useEffect(() => { entry.current.first = false; }, []);

  return (
    <div className={'fv ' + className}>
      <div className="fbg" ref={fbgRef} aria-hidden="true" />
      <main className="stage" ref={stageRef} onScroll={onScroll} onPointerDown={letGo} onWheel={letGo} onTouchStart={letGo}>
        <div className="feed fvl" ref={feedRef} style={{ paddingTop: `calc(${padTop}px + var(--st))`, gap: 0 }}>
          {head && <div className="fvhead" ref={headEl}>{head}</div>}
          {items.map((it, i) => (
            <div key={it.key} className={'fi' + (it.line ? ' tl' : '') + entryOf(it.key)} style={{ paddingLeft: it.indent || 0, '--ind': (it.indent || 0) + 'px' }}>
              {it.before}
              <div className={'slot' + (it.s ? '' : ' gone-slot')} data-pid={it.pid || it.key} ref={(el) => { slotEls.current[i] = el; }}>{it.node}</div>
            </div>
          ))}
          {tail && <div ref={tailRef}>{tail}</div>}
        </div>
      </main>
    </div>
  );
});

export default FeedView;
