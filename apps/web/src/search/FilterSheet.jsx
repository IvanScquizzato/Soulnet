// Las hojas de filtros (docs/busqueda.md, "Hojas de filtros"): la completa, con todos los de la pestaña, y la chica, con uno
// solo. Trabajan sobre un borrador de la búsqueda (`s`): se aplica al cerrarlas, de cualquier forma.
// En escritorio no hay hojas: los filtros están siempre a la vista en el panel, y cada cambio se aplica al instante.
import { useRef, useState } from 'react';
import { BY_FOLLOWED, MY_STYLES, SEARCH_MAX, countFilters, filterOf, filtersOf, hasMode, ordersOf, searchParams, wantsAll } from '@soulnet/model/search';
import Mini from '../components/Mini.jsx';
import { handleOf } from '../app/convert.js';
import { useApp } from '../app/ctx.js';
import { useDialog, useDragDown, useKeyboard } from '../app/dialog.js';
import { I } from '../app/ui.jsx';
import { Colors, Fonts, Move, Pills, Row, ShapedAvatar, Shapes, SmallStyle } from './bits.jsx';
import { ActiveFilters } from './FilterRow.jsx';
import { PROFILE_PARTS, colorsText, tabName } from './labels.js';
import { learnStyle, nameOf, styleId, useNames } from './names.js';
import { edit, withFilter, withoutFilters } from './state.js';
import useSuggest from './useSuggest.js';

// Tocar una opción: si se pueden elegir varias, se suma o se saca; si no, reemplaza a la que estaba.
const toggled = (d, list, o) => (list.includes(o) ? list.filter((x) => x !== o) : d.many ? [...list, o] : [o]);
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

function Section({ title, right, children }) {
  return (
    <section className="ssec" aria-label={title}>
      <div className="ssec-h"><span className="gcap">{title}</span>{right}</div>
      {children}
    </section>
  );
}

// Los que se eligen escribiendo su nombre y tocando una sugerencia: @usuarios y estilos.
function Finder({ label, placeholder, rows }) {
  const [txt, setTxt] = useState('');
  const got = useSuggest(txt);
  const list = rows(got, () => setTxt(''));
  return (
    <div className="sfind">
      <input type="text" value={txt} aria-label={label} placeholder={placeholder} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={SEARCH_MAX.text} onChange={(e) => setTxt(e.target.value)} />
      {txt.trim() && list.length > 0 && <div className="sfind-l">{list}</div>}
    </div>
  );
}

function Users({ d, list, pick, set }) {
  const users = list.filter((o) => o !== BY_FOLLOWED);
  return (
    <>
      <div className="spills">
        {d.options.map(([id, name]) => <button key={id} type="button" aria-pressed={list.includes(id) ? 'true' : 'false'} onClick={() => pick(id)}>{name}</button>)}
        {users.map((u) => <button key={u} type="button" aria-pressed="true" aria-label={`Quitar @${u}`} onClick={() => set(list.filter((x) => x !== u))}>@{u}{I.close}</button>)}
      </div>
      {users.length < SEARCH_MAX.users ? (
        <Finder
          label="Buscar un @usuario" placeholder="@usuario o nombre"
          rows={(got, clear) => got.users.filter((u) => !users.includes(u.username)).map((u) => (
            <Row key={u.id} icon={<ShapedAvatar user={u} />} title={u.displayName} sub={handleOf(u)} onClick={() => { set([...users, u.username]); clear(); }} />
          ))}
        />
      ) : <p className="gsmall">Hasta {SEARCH_MAX.users} usuarios.</p>}
    </>
  );
}

function Styles({ d, list, pick, set }) {
  const o = list[0];
  const id = o && o !== MY_STYLES ? styleId(o) : null;
  const st = id && nameOf('estilo:' + id);
  const pill = (v, name) => <button key={v} type="button" aria-pressed={o === v ? 'true' : 'false'} onClick={() => set([v])}>{name}</button>;
  return (
    <>
      <div className="spills">
        {d.options.map(([v, name]) => <button key={v} type="button" aria-pressed={o === v ? 'true' : 'false'} onClick={() => pick(v)}>{name}</button>)}
        {id && <button type="button" aria-pressed="true" aria-label="Quitar el estilo" onClick={() => set([])}>{st ? st.name : 'Un estilo'}{I.close}</button>}
      </div>
      {id && st && st.versions && (
        <div className="spills" role="group" aria-label={`Versiones de ${st.name}`}>
          {pill(id, 'Todas sus versiones')}
          {st.versions.filter((v) => v.type === 'post').map((v) => pill(`${id}.${v.number}`, `v${v.number}${v.name ? ' · ' + v.name : ''}`))}
        </div>
      )}
      <Finder
        label="Buscar un estilo" placeholder="Nombre de un estilo"
        rows={(got, clear) => got.styles.filter((x) => x.id !== id).map((x) => (
          <Row key={x.id} icon={<SmallStyle look={x.look} />} title={x.name} sub={'de ' + handleOf(x.author)} onClick={() => { learnStyle(x.id, x.name); set([x.id]); clear(); }} />
        ))}
      />
    </>
  );
}

// "Parecido a": solo se pone desde "Buscar parecidos"; acá se ve y se quita.
function Like({ s, onClear }) {
  const l = nameOf('like:' + s.like);
  const p = l && l.post;
  return (
    <div className="slike">
      {l && l.s && !(p && p.deleted) ? (
        <Mini
          s={l.s} assets={l.assets} W={354} w={120} h={120} meta={p ? p.meta : null} gallery={p && p.gallery} media={p && p.media}
          runs={p ? p.runs : [{ t: l.of, s: 'base' }]}
        />
      ) : <span className="sbox" style={{ width: 120, height: 120 }} />}
      <span>{l ? l.of : '…'}</span>
      <button type="button" className="gib" aria-label="Quitar Parecido a" onClick={onClear}>{I.close}</button>
    </div>
  );
}

// Las secciones: el orden, "Parecido a" y la de cada filtro.
function useSections(s, onChange) {
  const app = useApp();
  useNames([s], true);
  const body = (d) => {
    const list = s.f[d.id] || [];
    const set = (l, more) => onChange(withFilter(s, d.id, l, more));
    const pick = (o) => {
      const next = toggled(d, list, o);
      // elegir "Entre dos fechas" arranca con la última semana
      const more = d.id === 'fecha' && o === 'rango' ? { desde: isoDay(Date.now() - 7 * 864e5), hasta: isoDay(Date.now()) } : undefined;
      // los que dependen de quién mira: si no hay cuenta, al entrar se aplica el filtro
      if (d.me && d.me(o) && !list.includes(o) && !app.gate({ do: 'filter', mine: d.id === 'mios' || o === MY_STYLES, p: searchParams(withFilter(s, d.id, next)) })) return;
      set(next, more);
    };
    if (d.id === 'colores') return <><Colors on={list} onPick={pick} /><p className="gsmall" aria-live="polite">{colorsText(s, d)}</p></>;
    if (d.id === 'fuente') return <Fonts on={list} onPick={pick} />;
    if (d.id === 'forma') return <Shapes on={list} onPick={pick} />;
    if (d.free === 'user') return <Users d={d} list={list} pick={pick} set={set} />;
    if (d.free === 'style') return <Styles d={d} list={list} pick={pick} set={set} />;
    if (d.id === 'perfil') {
      return PROFILE_PARTS.map(([k, name]) => (
        <div className="spart" key={k}><span className="gsmall">{name}</span><Pills options={d.options.filter(([o]) => o.startsWith(k + '-'))} on={list} onPick={pick} label={name} /></div>
      ));
    }
    // la opción de no elegir ninguna, si tiene nombre ("Cualquiera", "Los dos")
    const options = d.none ? [['', d.none], ...d.options] : d.options;
    return (
      <>
        <Pills options={options} on={d.none && !list.length ? [''] : list} onPick={(o) => (o ? pick(o) : set([]))} label={d.name} icon={d.id === 'movimiento' ? (o) => <Move fx={o} /> : null} />
        {d.id === 'fecha' && list[0] === 'rango' && (
          <div className="sdates">
            {[['desde', 'Desde'], ['hasta', 'Hasta']].map(([k, name]) => (
              <label key={k}><span className="gsmall">{name}</span><input type="date" value={s[k] || ''} onChange={(e) => onChange(edit(s, { [k]: e.target.value || null }))} /></label>
            ))}
          </div>
        )}
      </>
    );
  };
  const section = (d) => {
    const list = s.f[d.id] || [];
    const all = wantsAll(s, d);
    return (
      <Section
        key={d.id} title={d.name}
        right={hasMode(d) && list.length > 1 && (
          <div className="smode" role="group" aria-label={`${d.name}: cómo se combinan`}>
            {[['cualquiera', 'Cualquiera', !all], ['todas', 'Todas', all]].map(([m, name, on]) => (
              <button key={m} type="button" aria-pressed={on ? 'true' : 'false'} onClick={() => onChange(edit(s, { [d.id + 'Modo']: m }))}>{name}</button>
            ))}
          </div>
        )}
      >
        {body(d)}
      </Section>
    );
  };
  const order = (
    <Section key="orden" title="Orden">
      <div className="sorder" role="group" aria-label="Orden">
        {ordersOf(s).map(([o, name]) => <button key={o} type="button" aria-pressed={s.orden === o ? 'true' : 'false'} onClick={() => onChange(edit(s, { orden: o }))}>{name}</button>)}
      </div>
    </Section>
  );
  const like = s.like && <Section key="like" title="Parecido a"><Like s={s} onClear={() => onChange(edit(s, { like: null }))} /></Section>;
  return { order, like, section };
}
const shownIn = (s) => filtersOf(s.tab).filter((d) => !d.hidden || s.f[d.id]);

// El panel de escritorio (docs/interfaz.md, "Escritorio"): los activos arriba, las mismas secciones que la hoja completa y, las
// que van después de Fecha, plegadas en "Más filtros".
export function FilterPanel({ s, onChange, onClear }) {
  const { order, like, section } = useSections(s, onChange);
  const list = shownIn(s);
  // Luz es la primera después de Fecha (Perfiles no tiene Fecha)
  const luz = list.findIndex((d) => d.id === 'luz');
  const cut = luz < 0 ? list.length : luz;
  const rest = list.slice(cut);
  const used = rest.filter((d) => s.f[d.id]).length;
  const [more, setMore] = useState(false);
  const box = useRef(null);
  const see = (id) => {
    if (rest.some((d) => d.id === id)) setMore(true);
    requestAnimationFrame(() => { const el = box.current && box.current.querySelector(`[data-f="${id}"]`); if (el) el.scrollIntoView({ block: 'nearest' }); });
  };
  const wrap = (id, node) => node && <div key={id} data-f={id}>{node}</div>;
  return (
    <section className="gbar dcard dfilters" aria-label="Filtros" ref={box}>
      <div className="dfilters-h">
        <h2>Filtros · {tabName(s.tab)}</h2>
        {countFilters(s) > 0 && <button type="button" className="glink" onClick={() => onChange(withoutFilters(s))}>Limpiar</button>}
      </div>
      <ActiveFilters s={s} onOpen={see} onClear={onClear} />
      {wrap('orden', order)}
      {wrap('like', like)}
      {list.slice(0, cut).map((d) => wrap(d.id, section(d)))}
      {rest.length > 0 && (
        <button type="button" className="dmore" aria-expanded={more ? 'true' : 'false'} onClick={() => setMore(!more)}>Más filtros{used > 0 && <b>{used}</b>}{I.down}</button>
      )}
      {more && rest.map((d) => wrap(d.id, section(d)))}
    </section>
  );
}

// s: el borrador; onChange(búsqueda); onClose: cerrarla (y aplicar). only: el id del único filtro, o null para todos.
export default function FilterSheet({ s, only, onChange, onClose }) {
  const box = useRef(null);
  const kb = useKeyboard();
  useDialog(box, onClose);
  const drag = useDragDown(box, onClose, '.sfs-top');
  const n = countFilters(s);
  const { order, like, section } = useSections(s, onChange);

  const title = !only ? `Filtros · ${tabName(s.tab)}` : only === 'orden' ? 'Orden' : only === 'like' ? 'Parecido a' : filterOf(s.tab, only).name;
  return (
    <div className="gsheet sfs" style={{ paddingBottom: kb }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className={'gsheet-in' + (only ? ' one' : '')} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box} {...drag}>
        <div className="sfs-top">
          <span className="ghandle" aria-hidden="true"><i /></span>
          <h2>{title}</h2>
          <button type="button" className="gib" aria-label="Cerrar" onClick={onClose}>{I.close}</button>
        </div>
        <div className="sfs-in">
          {!only && <>{order}{like}{shownIn(s).map(section)}</>}
          {only === 'orden' ? order : only === 'like' ? like : only && section(filterOf(s.tab, only))}
        </div>
        <div className="sfs-b">
          {!only && <button type="button" className="gbtn" disabled={!n} onClick={() => onChange(withoutFilters(s))}>Limpiar</button>}
          <button type="button" className="gbtn light" onClick={onClose}>Listo{n ? ` · ${n} ${n === 1 ? 'filtro' : 'filtros'}` : ''}</button>
        </div>
      </section>
    </div>
  );
}
