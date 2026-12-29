// La tarjeta y la barra de pestañas de un perfil con una versión de perfil (docs/editor-de-perfil.md). La usan la
// pantalla del perfil y la vista previa del editor. Es un renderer: todo lo que se ve sale del estilo y del contenido.
// Capas, de atrás hacia adelante: lo de Alrededor que va detrás y la sombra, la barra de pestañas (su relleno y su capa
// del borde), la tarjeta (relleno, borde, contenido y lo de Alrededor que va delante, que también tapa la barra), el
// botón Seguir y los botones de las pestañas, siempre encima de todo.
import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { TABS_H } from '@soulnet/model/constants';
import { followLook, refColor, tabColors } from '@soulnet/model/color';
import { resolveKeep } from '@soulnet/model/keep';
import { POLY, clipOf } from '@soulnet/model/shapes';
import { aroundOf, roots } from '@soulnet/model/tree';
import { bodyCss, borderCss, boxShadow, cardCss, nameCss, tabFontCss, tabsBorderCss } from '../render/look.js';
import { fontsVersion, onFonts } from '../render/letters.js';
import { src, useFiles } from '../app/files.js';
import { AroundBehind, LayerList, Runs, hasKeep, useBox, useKeepStyle } from './Post.jsx';

export const PROFILE_TABS = [['posts', 'Posts'], ['resp', 'Respuestas'], ['estilos', 'Estilos'], ['megusta', 'Me gusta']];
const TAB_GAP = 2; // entre los botones de las pestañas (px)

const initialsOf = (name) => (name || '?').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const ringPath = {};
const pathOf = (sh) => (ringPath[sh] ||= 'M' + (sh === 'rect' ? [[0, 0], [1, 0], [1, 1], [0, 1]] : POLY[sh]).map(([x, y]) => `${x * 100} ${y * 100}`).join('L') + 'Z');

// La foto (o las iniciales) llena la forma; el anillo va por fuera de ella.
export function ProfileAvatar({ s, name, photo }) {
  useFiles();
  const url = src(photo, true);
  const z = s.avSize;
  return (
    <span className="prf-av" style={{ width: z, height: z, margin: s.avRing }}>
      {s.avRing > 0 && (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <path d={pathOf(s.avShape)} fill="none" stroke={refColor(s.avRingColor, s)} strokeWidth={(s.avRing * 200) / z} strokeLinejoin={s.avShape === 'rect' ? 'miter' : 'round'} />
        </svg>
      )}
      <span
        style={{
          clipPath: clipOf(s.avShape), background: s.accent, color: s.text, fontSize: Math.round(z * 0.34),
          ...(url ? { backgroundImage: `url("${url}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}),
        }}
      >
        {photo ? '' : initialsOf(name)}
      </span>
    </span>
  );
}

// dónde va cada parte según la disposición (sin la bio, si está vacía)
function gridOf(layout, bio) {
  if (layout === 'center') return { cols: 'minmax(0,1fr)', areas: ['av', 'who', ...(bio ? ['bio'] : []), 'st', 'fol'] };
  if (layout === 'big') return { cols: 'minmax(0,1fr) auto', areas: ['av fol', 'who who', ...(bio ? ['bio bio'] : []), 'st st'] };
  return { cols: 'auto minmax(0,1fr) auto', areas: ['av who fol', ...(bio ? ['bio bio bio'] : []), 'st st st'] };
}

// El nombre se parte entre palabras; si una sola no entra en su lugar, se achica hasta que entra (hasta la mitad).
// Devuelve la referencia de su caja y cómo se ve.
function useNameFit(s, name) {
  const who = useRef(null);
  const fv = useSyncExternalStore(onFonts, fontsVersion, fontsVersion);
  const nm = nameCss(s);
  const nmKey = JSON.stringify(nm);
  useLayoutEffect(() => {
    const box = who.current;
    const fit = () => {
      const h = box.querySelector('h1');
      if (!h) return;
      h.style.setProperty('--nk', 1);
      h.style.overflowWrap = 'normal';
      // (las medidas vienen redondeadas y el texto no se achica justo en proporción: se ajusta hasta que entra)
      for (let k = 1, i = 0; i < 4 && k > 0.5 && h.scrollWidth > h.clientWidth; i++) {
        k = Math.max(0.5, Math.floor(((k * (h.clientWidth - 1)) / h.scrollWidth) * 100) / 100);
        h.style.setProperty('--nk', k);
      }
      h.style.overflowWrap = '';
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [nmKey, name, s.layout, s.avSize, s.avRing, fv]);
  return [who, nm];
}

// user: { name, handle, photo (referencia o URL, o null), stats: [[número o null, texto]] }
// follow: { label, on ("Siguiendo"), onClick }. Los botones sin acción no se tocan (lo de atrás recibe el toque).
// name, bio: lo que reemplaza al nombre y a la bio (en el editor se escriben ahí mismo).
// from: la pestaña que estaba elegida antes de aparecer (el indicador se desliza desde ella).
export function ProfileHead({ s, assets, user, runs, follow, tab, from, onTab, onAvatar, name, bio, pid, slotRef, cardRef, tabsRef, overlay, tabsOverlay, mark }) {
  const own = useRef(null);
  const setCard = (el) => {
    own.current = el;
    if (typeof cardRef === 'function') cardRef(el);
    else if (cardRef) cardRef.current = el;
  };
  const keep = hasKeep(s);
  const box = useBox(own, keep);
  const rs = useMemo(() => (keep && box ? resolveKeep(s, box, null, { W: box.W, H: TABS_H }).s : s), [s, box, keep]);
  const inset = `-${s.border}px`;
  const f = followLook(s, !!follow.on);
  const c = tabColors(s);
  const hasBio = !!bio || !!(runs && runs.length);
  const g = gridOf(s.layout, hasBio);
  const at = Math.max(0, PROFILE_TABS.findIndex(([id]) => id === tab));
  const tilt = s.tabTilt ? `rotate(${s.tabTilt}deg)` : 'none';

  // el indicador se desliza también cuando la pestaña elegida llega con una vista nueva
  const ind = useRef(null);
  useLayoutEffect(() => {
    const was = PROFILE_TABS.findIndex(([id]) => id === from);
    if (!ind.current || was < 0 || was === at || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    ind.current.animate([{ transform: markAt(was) }, { transform: markAt(at) }], { duration: 300, easing: 'cubic-bezier(.33,1,.68,1)' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // los rótulos miden 13 px; si con una tipografía muy ancha alguno no entra en su botón, se achican todos igual
  const bar = useRef(null);
  const fv = useSyncExternalStore(onFonts, fontsVersion, fontsVersion);
  const fam = tabFontCss(s);
  useLayoutEffect(() => {
    const el = bar.current;
    const fit = () => {
      el.style.fontSize = '13px';
      let k = 1;
      for (const b of el.querySelectorAll('button')) k = Math.min(k, (b.clientWidth - 6) / Math.max(1, b.firstChild.offsetWidth));
      if (k < 1) el.style.fontSize = (13 * k).toFixed(2) + 'px';
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fam.fontFamily, fam.fontWeight, fam.textTransform, fv]);

  const [who, nm] = useNameFit(s, user.name);

  return (
    <div className="slot prf" data-pid={pid} ref={slotRef}>
      <div className="prf-box">
        <AroundBehind s={s} assets={assets} />
        <div className="prf-sh" style={{ borderRadius: s.radius, boxShadow: boxShadow(s), transform: s.tilt ? `rotate(${s.tilt}deg)` : 'none' }} />
        <section className="post" aria-label="Perfil" ref={setCard} style={{ ...cardCss(s), boxShadow: 'none' }}>
          <div className="bgw" style={{ inset, borderRadius: s.radius + 'px' }}><LayerList list={roots(rs, 'post')} s={rs} assets={assets} /></div>
          <div className="bdr" style={borderCss(s)} />
          <div className="aw af" style={{ inset }}><LayerList list={aroundOf(rs, true)} s={rs} assets={assets} /></div>
          <div className={'prf-in l-' + s.layout} style={{ gridTemplateColumns: g.cols, gridTemplateAreas: g.areas.map((a) => `"${a}"`).join(' ') }}>
            {onAvatar
              ? <button type="button" className={'prf-avb' + (mark === 'avatar' ? ' prf-on' : '')} onClick={onAvatar} aria-label="Avatar"><ProfileAvatar s={s} name={user.name} photo={user.photo} /></button>
              : <div className="prf-avb" aria-hidden="true"><ProfileAvatar s={s} name={user.name} photo={user.photo} /></div>}
            <div className="prf-who" ref={who}>
              {name || <h1 style={nm}>{user.name}</h1>}
              <span className="prf-hd">{user.handle}</span>
            </div>
            <button
              type="button" className={'prf-fol' + (mark === 'follow' ? ' prf-on' : '')} onClick={follow.onClick}
              aria-pressed={follow.on === undefined ? undefined : follow.on ? 'true' : 'false'}
              {...(follow.onClick ? {} : { tabIndex: -1, 'aria-hidden': 'true' })}
              style={{ borderRadius: f.radius, color: f.text, background: f.outline ? 'transparent' : f.color, boxShadow: f.outline ? `inset 0 0 0 1.5px ${f.color}` : 'none' }}
            >
              {follow.label}
            </button>
            {hasBio && (
              <div className="prf-bio">{bio || <div className="pb" style={bioCss(s)}><Runs runs={runs} s={s} /></div>}</div>
            )}
            <div className="prf-st">
              {user.stats.map(([n, t]) => <span key={t}>{n !== null && <b>{n} </b>}<i>{t}</i></span>)}
            </div>
          </div>
          {overlay}
        </section>
      </div>
      <div className="prf-tabs" ref={tabsRef} style={{ marginTop: s.tabGap, borderRadius: s.tabRadius, boxShadow: boxShadow({ shadow: s.tabShadow, accent: s.accent }), transform: tilt }}>
        <div className="bgw" style={{ borderRadius: s.tabRadius + 'px' }}><LayerList list={roots(rs, 'tabs')} s={rs} assets={assets} /></div>
        {s.tabBorderLayer !== 'top' && <div className="bdr" style={tabsBorderCss(s)} />}
      </div>
      <nav className="prf-btns" aria-label="Contenido del perfil" style={{ marginTop: s.tabGap, transform: tilt }}>
        {s.tabBorderLayer === 'top' && <div className="bdr" style={tabsBorderCss(s)} />}
        <div className="prf-bar" ref={bar} style={fam}>
          {s.tabMark !== 'none' && (
            <i
              ref={ind} className={s.tabMark} aria-hidden="true"
              style={{
                transform: markAt(at),
                ...(s.tabMark === 'outline' ? { boxShadow: `inset 0 0 0 1.5px ${c.mark}` } : { backgroundColor: c.mark }),
                borderRadius: s.tabMark === 'underline' ? 0 : s.tabMarkRadius,
              }}
            />
          )}
          {PROFILE_TABS.map(([id, label]) => (
            <button
              key={id} type="button" aria-pressed={id === tab ? 'true' : 'false'} onClick={onTab ? () => onTab(id) : undefined}
              {...(onTab ? {} : { tabIndex: -1 })}
              style={{ color: id === tab ? c.on : `color-mix(in srgb,${c.off} 72%,transparent)`, pointerEvents: onTab ? undefined : 'none' }}
            >
              <span>{label}</span>
            </button>
          ))}
        </div>
        {tabsOverlay}
      </nav>
    </div>
  );
}

// La tarjeta de un perfil sola (los resultados de una búsqueda): sin Alrededor ni pestañas, con "@usuario · N seguidores" y
// la bio cortada a 2 líneas. Su alto mínimo lo puede poner quien la usa (cardStyle).
// follow: como en ProfileHead, o null si no lleva el botón.
export function ProfileCard({ s, assets, user, sub, runs, follow, cardStyle }) {
  const own = useRef(null);
  const rs = useKeepStyle(s, own);
  const [who, nm] = useNameFit(s, user.name);
  const f = followLook(s, !!(follow && follow.on));
  const fol = { borderRadius: f.radius, color: f.text, background: f.outline ? 'transparent' : f.color, boxShadow: f.outline ? `inset 0 0 0 1.5px ${f.color}` : 'none' };
  const hasBio = !!(runs && runs.length);
  const g = gridOf(s.layout, hasBio);
  const areas = g.areas.filter((a) => !a.startsWith('st') && (follow || a !== 'fol'));
  const inset = `-${s.border}px`;
  return (
    <div className="slot prfc">
      <div className="post" ref={own} style={{ ...cardCss(s), ...cardStyle }}>
        <div className="bgw" style={{ inset, borderRadius: s.radius + 'px' }}><LayerList list={roots(rs, 'post')} s={rs} assets={assets} /></div>
        <div className="bdr" style={borderCss(s)} />
        <div className={'prf-in l-' + s.layout} style={{ gridTemplateColumns: g.cols, gridTemplateAreas: areas.map((a) => `"${a}"`).join(' ') }}>
          <div className="prf-avb"><ProfileAvatar s={s} name={user.name} photo={user.photo} /></div>
          <div className="prf-who" ref={who}>
            <h1 style={nm}>{user.name}</h1>
            <span className="prf-hd">{sub}</span>
          </div>
          {follow && (follow.onClick
            ? <button type="button" className="prf-fol" onClick={follow.onClick} aria-label={follow.label2} aria-pressed={follow.on ? 'true' : 'false'} style={fol}>{follow.label}</button>
            // en una muestra es un dibujo: la muestra entera ya es un botón
            : <span className="prf-fol" aria-hidden="true" style={{ ...fol, display: 'grid', placeItems: 'center' }}>{follow.label}</span>)}
          {hasBio && <div className="prf-bio"><div className="pb cut2" style={bioCss(s)}><Runs runs={runs} s={s} /></div></div>}
        </div>
      </div>
    </div>
  );
}

const markAt = (i) => `translateX(calc(${i * 100}% + ${i * TAB_GAP}px))`;

// en Centrada la bio va siempre al centro; en las otras, con la alineación de Base
export const bioCss = (s) => ({ ...bodyCss(s), ...(s.layout === 'center' ? { textAlign: 'center' } : {}) });
