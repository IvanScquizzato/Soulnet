// Capas (docs/editor.md, "Disposición en escritorio"): la lista de elementos del editor en escritorio, entera y a la vista en
// todas las pestañas, agrupada por ubicación y de atrás hacia adelante. Arrastrar una fila cambia su orden entre sus hermanos;
// soltarla sobre otra la mete dentro, y sobre un rótulo, la saca y la pasa a esa ubicación.
import { useEffect, useRef, useState } from 'react';
import { MAX_DEPTH, spacesOf } from '@soulnet/model/constants';
import { byId, depthOf, heightOf, inSub, kidsOf, siblings } from '@soulnet/model/tree';
import { ElDot } from './Controls.jsx';
import { groupLabel } from './tools.js';

const EYE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const KINDS = [['fig', 'Figura'], ['tex', 'Textura'], ['text', 'Texto'], ['image', 'Imagen'], ['group', 'Grupo']];

// dónde está un elemento, en pocas palabras
export function whereOf(s, l, names) {
  if (l.in) return 'Dentro de ' + names.get(l.in);
  const pr = s.type === 'profile';
  if (l.space === 'feed') return 'En el fondo';
  if (l.space === 'around') return (l.front ? 'Delante ' : 'Detrás ') + (pr ? 'de la tarjeta' : 'del post');
  if (l.space === 'tabs') return 'En las pestañas';
  return pr ? 'En la tarjeta' : 'En el post';
}

// ¿se puede meter `l` dentro de `f`?
const fits = (s, l, f) => !inSub(s, l, f.id) && depthOf(s, f) + 1 + heightOf(s, l) <= MAX_DEPTH;

// addIn: la ubicación cuyo "+" está abierto (o null); canAdd: si se muestran (en Animaciones no)
export default function DeskLayers({ s, assets, names, selId, soloId, canAdd, addIn, setAddIn, onPick, onSolo, onMove, onSort, onAdd }) {
  const list = useRef(null);
  const [drag, setDrag] = useState(null); // { id, x, y, drop: { k: 'in' | 'before' | 'after' | 'space', id } | null }
  const press = useRef(null);
  const live = useRef({});
  live.current = { s, onMove, onSort };

  useEffect(() => {
    const el = selId && list.current.querySelector(`[data-l="${selId}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [selId]);

  useEffect(() => {
    const dropAt = (id, x, y) => {
      const S = live.current.s;
      const l = byId(S, id);
      const el = document.elementFromPoint(x, y)?.closest('[data-l],[data-g]');
      if (!l || !el || !list.current.contains(el)) return null;
      if (el.dataset.g) return !l.in && l.space === el.dataset.g ? null : { k: 'space', id: el.dataset.g };
      const f = byId(S, el.dataset.l);
      if (!f || f === l) return null;
      const r = el.getBoundingClientRect();
      const q = (y - r.top) / r.height;
      const sib = siblings(S, l);
      const i = sib.indexOf(l);
      const j = sib.indexOf(f);
      const can = fits(S, l, f) && l.in !== f.id;
      if (j >= 0) {
        // cerca de los bordes, antes o después de su hermano; al medio, dentro
        const m = can ? 0.3 : 0.5;
        if (q < m) return j === i + 1 ? null : { k: 'before', id: f.id };
        if (q > 1 - m) return j === i - 1 ? null : { k: 'after', id: f.id };
      }
      return can ? { k: 'in', id: f.id } : null;
    };
    const move = (e) => {
      const p = press.current;
      if (!p || e.pointerId !== p.pid) return;
      if (!p.on && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return;
      p.on = true;
      const r = list.current.getBoundingClientRect();
      if (e.clientY < r.top + 28) list.current.scrollTop -= 10;
      else if (e.clientY > r.bottom - 28) list.current.scrollTop += 10;
      p.drop = dropAt(p.id, e.clientX, e.clientY);
      setDrag({ id: p.id, x: e.clientX, y: e.clientY, drop: p.drop });
    };
    const up = (e) => {
      const p = press.current;
      if (!p || e.pointerId !== p.pid) return;
      press.current = null;
      if (!p.on) return;
      setDrag(null);
      // (el clic que sigue a un arrastre no cuenta)
      const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', stop, true), 0);
      const d = e.type === 'pointerup' ? p.drop : null;
      if (!d) return;
      if (d.k === 'in' || d.k === 'space') live.current.onMove(p.id, d.id);
      else live.current.onSort(p.id, d.id, d.k === 'after');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);

  useEffect(() => {
    if (!addIn) return undefined;
    const out = (e) => { if (!e.target.closest('.dadd-w')) setAddIn(null); };
    document.addEventListener('pointerdown', out);
    list.current.querySelector('.dadd-m')?.scrollIntoView({ block: 'nearest' });
    return () => document.removeEventListener('pointerdown', out);
  }, [addIn, setAddIn]);

  const dl = drag && byId(s, drag.id);
  const D = drag && drag.drop;
  // la marca de "después" va debajo de lo último que tiene dentro
  const lastIn = (l) => { const k = kidsOf(s, l); return k.length ? lastIn(k[k.length - 1]) : l.id; };
  const after = D && D.k === 'after' ? lastIn(byId(s, D.id)) : null;

  const row = (l) => {
    const dep = depthOf(s, l);
    const nk = kidsOf(s, l).length;
    const name = names.get(l.id);
    const off = dl && (dl === l || inSub(s, dl, l.id) || (!fits(s, dl, l) && !siblings(s, dl).includes(l)));
    const cls = ['dlay', l.id === selId && 'on', off && 'off', D && D.id === l.id && (D.k === 'in' ? 'into' : D.k === 'before' && 'bef'), after === l.id && 'aft'].filter(Boolean).join(' ');
    return (
      <div key={l.id} className={cls} data-l={l.id} style={{ paddingLeft: 6 + dep * 16 }}>
        <button
          type="button" className="dlay-b" aria-pressed={l.id === selId ? 'true' : 'false'} onClick={() => onPick(l.id)}
          aria-label={`${name}, ${whereOf(s, l, names).toLowerCase()}${nk ? `, tiene ${nk} dentro` : ''}`}
          onPointerDown={(e) => { if (e.button === 0) press.current = { pid: e.pointerId, id: l.id, x: e.clientX, y: e.clientY }; }}
        >
          {dep > 0 && <b className="dep" aria-hidden="true">↳</b>}
          <span className="dlay-s"><ElDot l={l} s={s} assets={assets} /></span>
          <span className="dlay-n"><b>{name}</b><small>{whereOf(s, l, names)}</small></span>
        </button>
        {nk > 0 && <b className="cnt">{nk}</b>}
        {nk > 0 && (
          <button type="button" className="dlay-e" aria-pressed={soloId === l.id ? 'true' : 'false'} title="Mostrar solo"
            aria-label={soloId === l.id ? 'Volver a mostrar todo' : `Mostrar solo ${name} y lo que tiene dentro`} onClick={() => onSolo(l.id)}>{EYE}</button>
        )}
      </div>
    );
  };

  return (
    <aside className="dlayers" aria-label="Capas">
      <h2>Capas</h2>
      <div className={'dlist' + (drag ? ' dragging' : '')} ref={list}>
        {spacesOf(s).map((sp) => {
          const g = groupLabel(s, sp);
          const over = D && D.k === 'space' && D.id === sp ? ' into' : '';
          return (
            <div key={sp} role="group" aria-label={g}>
              <p className={'dgrp' + over} data-g={sp}>{g}</p>
              {s.layers.filter((l) => l.space === sp).map(row)}
              {canAdd && (
                <div className="dadd-w">
                  <button type="button" className="dadd" aria-haspopup="menu" aria-expanded={addIn === sp} onClick={() => setAddIn(addIn === sp ? null : sp)}>
                    <i aria-hidden="true">+</i>Agregar en {g}
                  </button>
                  {addIn === sp && (
                    <div className="dadd-m" role="menu" aria-label={`Agregar en ${g}`}>
                      {KINDS.map(([k, n]) => (
                        <button key={k} type="button" role="menuitem" onClick={() => { setAddIn(null); onAdd(k, sp); }}>
                          <i className={'k-' + k} style={k === 'fig' ? { background: s.accent } : undefined}>{k === 'text' ? 'T' : ''}</i>{n}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="dtip">Arrastrá una capa para cambiar su orden, o soltala sobre otra para meterla dentro. Con el "+" de cada grupo agregás algo ahí.</p>
      {dl && <div className="dghost" style={{ left: drag.x + 12, top: drag.y - 16 }}><ElDot l={dl} s={s} assets={assets} />{names.get(dl.id)}</div>}
    </aside>
  );
}
