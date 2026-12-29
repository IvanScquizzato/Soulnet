// Una feed recorrible (Inicio, respuestas, perfil): el Fondo fijo en la pantalla que se transforma de un post al
// siguiente, el enfoque (los posts lejos del centro se apagan) y lo de Alrededor que se desvanece al pasar de uno a otro.
// Es la misma lógica que la vista previa del editor (CLAUDE.md, "Transición del fondo al deslizar").
// Un post borrado no tiene Fondo: mientras está al centro, la pantalla tiene el fondo neutro de la aplicación.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { feedF, morph, hasAnim, paintFondo, profileScroll, focusOf } from '../render/feed.js';
import { setStage, setProfileP, setSlotVars, slotsP, stageArea, setFeedTick, clearFeedTick, setFeedAnimated } from '../render/anim.js';
import { galPlay } from '../render/gallery.js';
import { profileOverhang, spacePosts } from '../render/gap.js';
import { desk, useDesk, useShell } from './desk.js';
import { vtPreparing } from './vt.js';
import { resolveAssets, subscribe as subscribeFiles } from './files.js';

const smooth = (t) => t * t * (3 - 2 * t);
const PROFILE_TOP = 12 + 52 + 12; // la barra de arriba, con su margen, y 12 px hasta la tarjeta del perfil
const BOTTOM_BAR = 100; // lo que ocupa abajo la barra de navegación, con su margen (px)
const DESK_PAD = 16; // en escritorio no hay barras arriba ni abajo: solo el margen
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// En escritorio la columna se arma con el ancho de referencia y se dibuja escalada (desk.css): lo que se mide con
// getBoundingClientRect está en px de la pantalla; offsetHeight, los márgenes y los rellenos, en px de la referencia.
const scaleOf = (feed) => (feed.offsetWidth ? feed.getBoundingClientRect().width / feed.offsetWidth : 1) || 1;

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
// onSeen(key): cambió el post que está al centro ('profile': la cabecera de un perfil con versión de perfil; null: ninguno).
const FeedView = forwardRef(function FeedView({ items, head, profile = null, tail, padTop: barPad = 84, centerFirst = false, focusKey = null, view = null, waiting = false, restore = null, onNearEnd, onSeen, className = '' }, ref) {
  const { on: wide } = useShell();
  const { k: deskK } = useDesk();
  const padTop = wide ? DESK_PAD : barPad;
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
  const seenRef = useRef(onSeen);
  seenRef.current = onSeen;
  const seen = useRef(undefined);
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
  // el scroll que deja ese post en el centro del espacio libre (si no entra, arriba de todo, no debajo de la barra)
  const topFor = useCallback((el) => {
    const st = stageRef.current;
    const r = el.getBoundingClientRect();
    const y = st.getBoundingClientRect().top;
    const a = stageArea(st, stageView);
    const want = r.height > a.height - 24 ? a.top - y + 12 : centerOf(st) - r.height / 2;
    return Math.max(0, r.top - y + st.scrollTop - want);
  }, [stageView, centerOf]);
  const centerOn = useCallback((key) => {
    const st = stageRef.current;
    const k = itemsRef.current.findIndex((it) => it.key === key);
    const el = k >= 0 ? slotEls.current[k] : null;
    if (!st || !el) return;
    st.scrollTop = topFor(el);
  }, [topFor]);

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
  // si cambia el tamaño de la ventana (o se pasa de la interfaz del celular a la de escritorio), lo que estaba al centro
  // sigue al centro: el mismo punto del mismo post
  const anchor = useRef(null); // { key, f }
  const hold = useRef(null); // { key, f, until }
  const size = useRef('');
  const sizeOf = (st) => `${st.clientWidth}|${desk().on ? st.clientHeight : ''}|${desk().k}`;
  // si se toca o se desliza, ya no se la lleva a ningún lado
  const letGo = () => { back.current = null; hold.current = null; step.current = null; if (focus.current) focus.current.until = 1; };

  useImperativeHandle(ref, () => ({
    snap,
    stage: () => stageRef.current,
    // lo que sigue cambia la lista: el post que está al centro sigue al centro
    hold: () => { const s = snap(); back.current = s && s.key ? { ...s, until: 0 } : null; },
    top: () => { if (stageRef.current) stageRef.current.scrollTop = 0; },
    // volver a centrar ese post (por ejemplo, porque se abrió el teclado): se acomoda la feed al tamaño nuevo y se
    // centra, también si en el momento siguiente la feed se vuelve a acomodar
    // el post anterior (-1) o el siguiente (1) pasa al centro, deslizándose
    step: (d) => stepRef.current(d),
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
    const tell = (key) => { if (seen.current !== key) { seen.current = key; if (seenRef.current) seenRef.current(key); } };
    const ready = list.length > 0 && !slots.some((x) => !x);
    // el perfil: su avance va de 0 (arriba de todo) a 1 (el primer post al centro)
    let pw = 0;
    let PF = null;
    let headVars = null;
    if (head) {
      let s1 = null;
      if (ready) {
        const q = slots[0].getBoundingClientRect();
        s1 = st.scrollTop + q.top + q.height / 2 - st.getBoundingClientRect().top - centerOf(st);
      }
      const { p, w } = profileScroll(st.scrollTop, s1);
      pw = w;
      setProfileP(head, p);
      headVars = [w, focusOf(p)];
      if (w > 0) PF = feedF(prof.s, p, false, resolveAssets(prof.assets) || {}, scr);
    }
    const ctx = { assets: null, t: performance.now() / 1000, dim: () => ({ dim: false, anc: false }) };
    if (!ready && headVars) setSlotVars(head, ...headVars);
    if (PF && !ready) {
      tell('profile');
      setFeedAnimated(PF.some(hasAnim));
      paintFondo(fb, PF, scr.W, scr.H, ctx);
      return;
    }
    if (!ready) {
      tell(null);
      paintFondo(fb, [], scr.W, scr.H, { ...ctx, wait: waitRef.current || slots.some((x) => !x) });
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
    // primero se mide todo y después se escribe (ver slotsP)
    const ps = slotsP(slots);
    const F = (i) => feedF(list[i].s, ps[i], false, resolveAssets(list[i].assets) || {}, scr);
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
    const best = w.indexOf(Math.max(...w));
    if (size.current === sizeOf(st)) {
      const q = slots[best].getBoundingClientRect();
      anchor.current = pw > 0.5 ? null : { key: list[best].key, f: (sr.top + c - q.top) / Math.max(1, q.height) };
    }
    // los videos de la galería se reproducen solo con su post al centro
    galPlay(feedRef.current);
    if (headVars) setSlotVars(head, ...headVars);
    // enfoque: el post al centro se ve entero; a medida que se aleja del centro se desvanece (hasta 25%)
    slots.forEach((el, k) => setSlotVars(el, w[k], focusOf(Math.abs(ps[k]))));
    setFeedAnimated(ls.some(hasAnim));
    paintFondo(fb, ls, scr.W, scr.H, ctx);
    tell(pw > 0.5 ? 'profile' : list[best].key);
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
      if (!feedRef.current) return; // (las fuentes terminaron de cargar con la vista ya cerrada)
      const n = itemsRef.current.length;
      const k = scaleOf(feedRef.current);
      const now = sizeOf(st);
      if (size.current && size.current !== now && anchor.current) hold.current = { ...anchor.current, until: performance.now() + 400 };
      size.current = now;
      // espacio entre posts: lo de Alrededor del post centrado nunca tapa a los de al lado
      // un perfil con versión de perfil: 12 px desde la barra de arriba, más lo que sobresalga lo de Alrededor; debajo de
      // las pestañas, también cuenta lo que sobresale
      const prof = profRef.current;
      const po = prof && headEl.current ? profileOverhang(prof.s, headEl.current.querySelector('.prf')) : null;
      if (po) {
        feedRef.current.style.paddingTop = `calc(${(wide ? DESK_PAD : PROFILE_TOP) + Math.round(po.top)}px + var(--st))`;
        headEl.current.style.setProperty('--prf-below', Math.round(26 + po.bottom) + 'px');
      }
      const ov = spacePosts(itemsRef.current.map((it, i) => {
        const el = slotEls.current[i];
        return { el: el && el.parentElement, card: el && el.querySelector('.post'), s: it.s };
      }), { head: !!(headEl.current && headEl.current.offsetHeight), headOver: po ? po.bottom : 0 });
      if (tailRef.current) tailRef.current.style.marginTop = Math.round(26 + (n ? ov[n - 1].bottom : 0)) + 'px';
      const c = centerOf(st);
      const last = slotEls.current[n - 1];
      const h = last ? last.offsetHeight * k : 0;
      feedRef.current.style.paddingBottom = Math.max(120, (st.clientHeight - c - h / 2) / k) + (st.clientHeight / k) * 0.4 + 'px';
      const first = slotEls.current[0];
      if (centerFirst && first && n) {
        const safe = parseFloat(getComputedStyle(feedRef.current).getPropertyValue('--st')) || 0;
        // lo que hay entre el borde de arriba del contenido y el primer post (la cabecera, su margen, un rótulo)
        const feed = feedRef.current;
        const off = (first.getBoundingClientRect().top - feed.getBoundingClientRect().top) / k - (parseFloat(getComputedStyle(feed).paddingTop) || 0);
        // si no hay nada arriba, también lo que sobresale lo de Alrededor del primer post por arriba, así no queda
        // debajo de la barra (con algo arriba, ya lo cuenta su margen: ver spacePosts). Como mucho, hasta donde el post
        // todavía entra entero arriba de la barra de abajo (lo que sobresale suele ser una transición que se desvanece).
        const room = Math.max(0, st.clientHeight / k - padTop - safe - first.offsetHeight - (wide ? DESK_PAD : BOTTOM_BAR));
        const over = headEl.current && headEl.current.offsetHeight ? 0 : Math.min(ov[0].top, room);
        feed.style.paddingTop = Math.max(padTop + safe + over, c / k - first.offsetHeight / 2 - off) + 'px';
      }
      const hd = hold.current;
      if (hd && performance.now() < hd.until) {
        const i = itemsRef.current.findIndex((it) => it.key === hd.key);
        if (i >= 0 && slotEls.current[i]) {
          const q = slotEls.current[i].getBoundingClientRect();
          st.scrollTop += q.top + q.height * hd.f - st.getBoundingClientRect().top - c;
        }
      }
      const f = focus.current;
      const at = f ? itemsRef.current.findIndex((it) => it.key === f.key) : -1;
      if (at >= 0 && (!f.until || performance.now() < f.until)) {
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
  }, [paint, centerOf, centerOn, backTo, centerFirst, padTop, wide, deskK, items.length]);
  // se recalcula cuando cambia un estilo
  useLayoutEffect(() => { fitRef.current(); }, [items, waiting, profile]);

  // ---------- teclado (escritorio): ↑ y ↓ centran el post anterior y el siguiente ----------
  const step = useRef(null); // el post al que se está yendo: { key, until }
  const stepRef = useRef(() => {});
  stepRef.current = (d) => {
    const st = stageRef.current;
    const list = itemsRef.current;
    const s = step.current && performance.now() < step.current.until ? step.current.key : seen.current;
    const i = (s === 'profile' || s === null ? -1 : list.findIndex((it) => it.key === s)) + d;
    if (i >= list.length) return;
    const el = i >= 0 ? slotEls.current[i] : null;
    letGo();
    step.current = { key: el ? list[i].key : 'profile', until: performance.now() + 700 };
    st.scrollTo({ top: el ? topFor(el) : 0, behavior: reduce() ? 'auto' : 'smooth' });
  };
  useEffect(() => {
    if (!wide) return undefined;
    const key = (e) => {
      if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable=true]')) return;
      if (document.querySelector('.gsheet, .gname')) return;
      e.preventDefault();
      stepRef.current(e.key === 'ArrowUp' ? -1 : 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [wide]);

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
