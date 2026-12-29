// La galería de un post: un bloque en el flujo del texto con sus fotos y videos, que se navega deslizando de costado.
// El arrastre se decide en los primeros 8 px: de costado desliza la galería; si no, la feed. Con teclado, las flechas.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { galCss, galPlay, soloSound, markSwiped, reduceMotion } from '../render/gallery.js';
import { useFiles, src as fileSrc, idOfRef, failed } from '../app/files.js';

const I_MUTE = <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z" /><path d="m17 9 5 6M22 9l-5 6" /></svg>;
const I_SOUND = <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /></svg>;
const I_PLAY = <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>;
const I_BROKEN = <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m3 16 5-5 4 4M14 13l2-2 5 5M3 3l18 18" /></svg>;

// `raw`: la URL del archivo, o su referencia "file:<id>" (se pasa a su URL firmada; si la carga falla, se renueva y se
// reintenta una vez)
function Slide({ it, raw }) {
  const v = useRef(null);
  useFiles();
  const src = fileSrc(raw);
  const id = idOfRef(raw);
  const onError = id ? () => failed(id, src) : undefined;
  // sin sonido desde el principio (si no, el navegador no deja reproducirlo solo)
  useLayoutEffect(() => { if (v.current) { v.current.muted = true; v.current.defaultMuted = true; } }, [src]);
  // si falta el archivo, un recuadro gris con un ícono de imagen rota
  if (!src) return <div className="gi miss">{I_BROKEN}</div>;
  if (it.type === 'video') {
    return <div className="gi"><video ref={v} src={src} loop playsInline preload="metadata" onError={onError} /></div>;
  }
  return <div className="gi"><img src={src} alt="" draggable={false} decoding="async" onError={onError} /></div>;
}

// `index` / `onIndex`: qué elemento se ve (opcional; si no, lo maneja la galería). `noFocusTap`: en la pestaña Texto,
// tocar la galería no abre el teclado ni mueve el cursor.
// `still`: en la mini de una cita la galería no se desliza: muestra su primer elemento con su indicador, y los videos
// muestran su primer cuadro (no se reproducen ni tienen botón de sonido). `maxH`: su caja se acota a ese alto (px).
export default function Gallery({ items, s, srcOf, index, onIndex, noFocusTap, still, maxH }) {
  const [own, setOwn] = useState(0);
  const n = items.length;
  const i = Math.max(0, Math.min(n - 1, index ?? own));
  const go = (j) => {
    const k = Math.max(0, Math.min(n - 1, j));
    if (onIndex) onIndex(k);
    else setOwn(k);
    // aunque no cambie, vuelve a su lugar (después de un arrastre)
    place(k, false);
  };
  const root = useRef(null);
  const gv = useRef(null);
  const gt = useRef(null);
  const drag = useRef(null);
  const first = useRef(true);
  const [, tick] = useState(0);

  const place = (k, instant) => {
    const t = gt.current;
    if (!t) return;
    if (instant) {
      t.style.transition = 'none';
      t.style.transform = `translateX(${-k * 100}%)`;
      void t.offsetWidth;
      t.style.transition = '';
    } else t.style.transform = `translateX(${-k * 100}%)`;
  };
  // al recargar o volver a ver el post, arranca en el primero; después, se desliza hasta el elegido
  useLayoutEffect(() => {
    place(i, first.current);
    first.current = false;
    requestAnimationFrame(() => galPlay());
  }, [i, n]); // eslint-disable-line react-hooks/exhaustive-deps

  // el ícono del sonido y el botón de reproducir siguen al video que se ve
  useEffect(() => {
    const el = root.current;
    if (!el) return undefined; // la galería quieta de una cita
    const up = () => tick((x) => x + 1);
    el.addEventListener('play', up, true);
    el.addEventListener('pause', up, true);
    el.addEventListener('volumechange', up, true);
    return () => {
      el.removeEventListener('play', up, true);
      el.removeEventListener('pause', up, true);
      el.removeEventListener('volumechange', up, true);
    };
  }, []);

  const onDown = (e) => {
    if (still || n < 2 || e.button > 0) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), on: false, dx: 0, z: gv.current.getBoundingClientRect().width / gv.current.clientWidth || 1 };
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.on) {
      if (Math.hypot(dx, dy) < 8) return;
      if (Math.abs(dx) <= Math.abs(dy)) { drag.current = null; return; }
      d.on = true;
      try { gv.current.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
      gt.current.style.transition = 'none';
    }
    // resistencia en el primero y el último
    const edge = (i === 0 && dx > 0) || (i === n - 1 && dx < 0);
    d.dx = (edge ? dx * 0.35 : dx) / d.z; // (en escritorio la columna va escalada)
    gt.current.style.transform = `translateX(calc(${-i * 100}% + ${d.dx.toFixed(1)}px))`;
  };
  const onEnd = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.on) return;
    markSwiped();
    gt.current.style.transition = '';
    const W = gv.current.clientWidth;
    const v = d.dx / Math.max(1, performance.now() - d.t);
    let k = i;
    // se acomoda en el más cercano; un gesto rápido pasa al siguiente
    if (e.type !== 'pointercancel') {
      if (d.dx < -W * 0.22 || v < -0.35) k++;
      else if (d.dx > W * 0.22 || v > 0.35) k--;
    }
    go(k);
  };
  const onKey = (e) => {
    if (e.target !== root.current) return;
    const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!k) return;
    e.preventDefault();
    e.stopPropagation();
    go(i + k);
  };
  const keep = (e) => { if (!e.target.closest('button')) e.preventDefault(); };

  const cur = items[i];
  const vid = cur && cur.type === 'video' && root.current ? root.current.querySelectorAll('.gi')[i]?.querySelector('video') : null;
  const isVid = !!(cur && cur.type === 'video' && srcOf(cur.id));
  const muted = !vid || vid.muted;
  const toggleSound = (e) => {
    e.stopPropagation();
    if (!vid) return;
    const on = vid.muted;
    if (on) soloSound(vid);
    vid.muted = !on;
  };
  const play = (e) => {
    e.stopPropagation();
    if (!vid) return;
    vid.dataset.user = '1';
    vid.play().catch(() => {});
  };

  // puntos: se ven hasta 7; si hay más, los de los extremos se achican y la fila se corre
  const w0 = Math.max(0, Math.min(i - 3, n - 7));
  const dots = items.map((it, j) => {
    let c = j === i ? 'on' : '';
    if (n > 7) {
      if (j < w0 || j >= w0 + 7) c += ' out';
      else if ((j === w0 && w0 > 0) || (j === w0 + 6 && w0 + 7 < n)) c += ' sm';
    }
    return <i key={it.id} className={c} />;
  });
  const css = galCss(s, items);
  if (still) {
    return (
      <div className="gal" data-still="1" data-i="0" data-dots={s.galDots} data-many={n > 1 ? '1' : undefined} aria-hidden="true"
        style={maxH ? { ...css.box, aspectRatio: 'auto', height: maxH + 'px' } : css.box}>
        <div className="gv" style={css.clip}>
          <div className="gt">{items.slice(0, 1).map((it) => <Slide key={it.id} it={it} raw={srcOf(it.id)} />)}</div>
        </div>
        <div className="gd">{dots}</div>
        <div className="gc">{`1/${n}`}</div>
      </div>
    );
  }
  return (
    <div
      ref={root} className="gal" contentEditable={false} suppressContentEditableWarning tabIndex={0} role="group" aria-roledescription="galería"
      aria-label={`Galería: ${n} ${n === 1 ? 'foto o video' : 'fotos y videos'}. ${n > 1 ? 'Deslizá de costado o usá las flechas.' : ''}`}
      data-i={i} data-dots={s.galDots} data-many={n > 1 ? '1' : undefined} style={css.box}
      onKeyDown={onKey} onMouseDown={keep} onTouchEnd={noFocusTap ? keep : undefined}
    >
      <div className="gv" ref={gv} style={css.clip} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onEnd} onPointerCancel={onEnd}>
        <div className="gt" ref={gt}>
          {items.map((it) => <Slide key={it.id} it={it} raw={srcOf(it.id)} />)}
        </div>
      </div>
      <div className="gd" aria-hidden="true">{dots}</div>
      <div className="gc" aria-hidden="true">{`${i + 1}/${n}`}</div>
      {isVid && (
        <button type="button" className="gs" aria-label={muted ? 'Activar sonido' : 'Silenciar'} onClick={toggleSound}><u>{muted ? I_MUTE : I_SOUND}</u></button>
      )}
      {isVid && reduceMotion.matches && (!vid || vid.paused) && (
        <button type="button" className="gpl" aria-label="Reproducir video" onClick={play}><u>{I_PLAY}</u></button>
      )}
    </div>
  );
}
