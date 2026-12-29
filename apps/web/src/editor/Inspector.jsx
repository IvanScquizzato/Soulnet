// El inspector del editor en escritorio (docs/editor.md, "Disposición en escritorio"): todas las subherramientas de la pestaña a
// la vez, una debajo de la otra. Los controles son los del celular (Controls.jsx, con ctx.desk): acá se ordenan en secciones.
import { useEffect, useRef, useState } from 'react';
import { AFXN, MAX_ANIMS, fontStack } from '@soulnet/model/constants';
import { clean } from '@soulnet/model/clean';
import { tsColor } from '@soulnet/model/color';
import { byId, roots, siblings } from '@soulnet/model/tree';
import { LayerList } from '../components/Layers.jsx';
import { posRange } from '../components/Handles.jsx';
import { textShadow } from '../render/look.js';
import { fontName } from '../render/fontreg.js';
import { Control } from './Controls.jsx';
import { whereOf } from './DeskLayers.jsx';
import { BYS, T_ANIM, T_ELEMENTOS, T_ESTILOS, T_GALERIA, T_MARCO, T_TARJETA, T_TEXTO } from './tools.js';

const Icon = ({ d }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const LOCK = <svg className="lk" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;

function Sec({ t, right, id, onUse, children }) {
  return (
    <section className="dsec" data-sec={id} onPointerDownCapture={onUse}>
      {(t || right) && <div className="dsec-h"><h3>{t}</h3>{right}</div>}
      {children}
    </section>
  );
}

// Los controles de una sección. Lo que en el celular elige entre varios colores con una fila de botones va uno debajo del otro.
function List({ list, ctx }) {
  return list.flatMap((c, i) => {
    if ((c.t !== 'swatch' && c.t !== 'refswatch') || c.targets.length < 2) return <Control key={i} c={c} ctx={ctx} />;
    const last = c.targets.length - 1;
    return c.targets.map((t, j) => (
      <Control key={i + '.' + t[0]} ctx={ctx} c={{ ...c, targets: [t], named: 1, noct: j > 0, ct: j === last ? c.ct : undefined, hint: j === last ? c.hint : undefined }} />
    ));
  });
}
// una sección con un solo deslizador no lleva rótulo aparte: es el del deslizador
const Part = ({ t, list, ctx, id, onUse }) => {
  const one = list.length === 1 && list[0].t === 'range';
  return <Sec t={one ? null : t} id={id} onUse={onUse}><List list={one ? [{ ...list[0], dl: t }] : list} ctx={ctx} /></Sec>;
};

const Head = ({ t, sub, children }) => (
  <div className="dhead"><div><h2>{t}</h2>{sub && <p>{sub}</p>}</div>{children}</div>
);

// ---------- Elementos ----------
// Un número en %. Se aplica mientras se escribe y queda en el historial al salir del campo.
function Field({ label, value, min, max, onSet, onEnd }) {
  const [draft, setDraft] = useState(null);
  const shown = String(+(value * 100).toFixed(1));
  return (
    <label className="dfld">
      <span>{label}</span>
      <input className="fld" type="number" step="1" min={Math.round(min * 100)} max={Math.round(max * 100)} value={draft ?? shown}
        onChange={(e) => {
          setDraft(e.target.value);
          const v = parseFloat(e.target.value) / 100;
          if (v >= min && v <= max) onSet(+v.toFixed(3));
        }}
        onBlur={() => { setDraft(null); onEnd(); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </label>
  );
}

function Geo({ ctx, extra }) {
  const l = ctx.shown; // (con el alto de lo que mantiene su forma ya resuelto)
  const par = l.in && byId(ctx.s, l.in);
  const [lo, hi] = posRange(ctx.s, l);
  const ref = par ? ctx.names.get(par.id) : l.space === 'feed' ? 'la pantalla' : l.space === 'tabs' ? 'las pestañas' : ctx.profile ? 'la tarjeta' : 'el post';
  const f = (label, k, min, max) => <Field label={label} value={l[k]} min={min} max={max} onSet={(v) => ctx.setGeo({ [k]: v })} onEnd={ctx.commit} />;
  return (
    <Sec t={`Posición y tamaño · en % de ${ref}`}>
      <div className="dgeo">{f('X', 'x', lo, hi)}{f('Y', 'y', lo, hi)}{f('Ancho', 'w', 0.05, 3)}{f('Alto', 'h', 0.05, 3)}</div>
      <Control c={{ t: 'keep' }} ctx={ctx} />
      {extra}
    </Sec>
  );
}

const NAMES = { color: 'Color', tcolor: 'Color', gcolor: 'Color', patron: 'Patrón', intens: 'Intensidad', cont: 'Texto', testilo: 'Estilo de texto', gtexto: 'Estilo de texto', img: 'Imagen', forma: 'Forma', gforma: 'Forma', trans: 'Transición', gtrans: 'Transición' };
const ORDER = ['color', 'tcolor', 'gcolor', 'patron', 'intens', 'cont', 'testilo', 'img', 'gtexto', 'forma', 'gforma', 'trans', 'gtrans'];
const isBox = (c) => c.t === 'keep' || (c.t === 'range' && (c.k === 'w' || c.k === 'h'));

function animText(l, fixed) {
  const a = [...(fixed ? [fixed.name + ' (fija)'] : []), ...(l.anims || []).map((x) => `${AFXN[x.fx]} (${BYS[x.by]})`)];
  return a.length ? a.join(', ') + '.' : 'Sin animaciones.';
}

function Elements({ T, ctx }) {
  const { s, layer: l, names } = ctx;
  if (!l) return <p className="dnone">Hacé clic en un elemento de tu {ctx.profile ? 'perfil' : 'post'} o en una capa para editarlo, o en el "+" de un grupo para agregar uno.</p>;
  const m = Object.fromEntries(T.lists[l.kind].map(([id, , list]) => [id, list]));
  const sib = siblings(s, l);
  const i = sib.indexOf(l);
  const only = s.layers.length <= 1;
  const boxHints = (m.caja || []).filter((c) => c.t === 'hint');
  return (
    <>
      <Head t={names.get(l.id)} sub={whereOf(s, l, names)}>
        <button type="button" className="dib" aria-label="Más atrás" title="Más atrás  [" disabled={i <= 0} onClick={() => ctx.layerOp('back')}><Icon d="M12 5v14M6 13l6 6 6-6" /></button>
        <button type="button" className="dib" aria-label="Más adelante" title="Más adelante  ]" disabled={i >= sib.length - 1} onClick={() => ctx.layerOp('front')}><Icon d="M12 19V5M6 11l6-6 6 6" /></button>
        <button type="button" className="dib del" aria-label={only ? `Eliminar: un ${ctx.profile ? 'perfil' : 'post'} siempre tiene al menos un elemento` : `Eliminar ${names.get(l.id)}`} title="Eliminar  Supr" aria-disabled={only ? 'true' : 'false'} onClick={ctx.delSel}><Icon d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></button>
      </Head>
      <Sec t="Ubicación"><List list={m.ubic} ctx={ctx} /></Sec>
      <Geo ctx={ctx} extra={<List list={boxHints} ctx={ctx} />} />
      {ORDER.filter((id) => m[id]).map((id) => (
        <Sec key={id} t={NAMES[id]}>
          <List list={m[id].filter((c) => !isBox(c)).map((c) => (c.k === 'soft' ? { ...c, dl: 'Distancia' } : c))} ctx={ctx} />
        </Sec>
      ))}
      <Sec t="Animaciones" right={<button type="button" className="dsm" onClick={() => ctx.goTool(T_ANIM)}>Editar</button>}>
        <p className="hint">{animText(l, ctx.fixed)}</p>
      </Sec>
    </>
  );
}

// ---------- Animaciones ----------
function Anims({ T, ctx }) {
  const { layer: l, fixed, animSel } = ctx;
  if (!l) return <p className="dnone">Hacé clic en una capa (o en un elemento de tu {ctx.profile ? 'perfil' : 'post'}) para animarla.</p>;
  const list = l.anims || [];
  const ctl = T.lists.main[0][2].filter((c) => c.t !== 'animfixed' && c.t !== 'empty');
  return (
    <>
      <Head t={ctx.names.get(l.id)} sub={`${whereOf(ctx.s, l, ctx.names)} · ${list.length} de ${MAX_ANIMS} animaciones`} />
      <div className="danims">
        {fixed && (
          <div className="danim fix">{LOCK}<div><b>{fixed.name} · fija</b><p className="hint">{fixed.text}</p></div></div>
        )}
        {list.map((a, i) => {
          const on = animSel === i;
          return (
            <div key={i} className={'danim' + (on ? ' on' : '')}>
              <button type="button" className="danim-h" aria-expanded={on} onClick={() => ctx.setAnimSel(i)}><b>{AFXN[a.fx]} · {BYS[a.by]}</b></button>
              {on && <div className="danim-b" key={l.id + i}><List list={ctl} ctx={ctx} /></div>}
            </div>
          );
        })}
        {!list.length && !fixed && <p className="hint">Este elemento no tiene animaciones.</p>}
        <button type="button" className="dadd" disabled={list.length >= MAX_ANIMS} onClick={ctx.addAnim}><i aria-hidden="true">+</i>Animación</button>
      </div>
    </>
  );
}

// ---------- Texto ----------
const COLOR_NAME = { text: 'como Base', accent: 'acento' };
function Text({ T, ctx }) {
  const { s, editTS } = ctx;
  const ts = editTS !== 'base' && s.textStyles.find((t) => t.id === editTS);
  const m = Object.fromEntries(T.lists[ts ? 'extra' : 'base'].map(([id, , list]) => [id, list]));
  const toggles = m.estilo.find((c) => c.t === 'toggles');
  const align = m.estilo.find((c) => c.t === 'seg');
  const short = { leading: 'Interlineado', tracking: 'Espaciado' };
  return (
    <>
      <Head t="Texto" sub={ctx.profile ? 'Escribí tu nombre y tu bio directo sobre tu perfil. Elegí un estilo de texto para editarlo.' : 'Escribí directo sobre tu post. Elegí un estilo de texto para editarlo.'} />
      <Sec t="Estilos de texto" right={<button type="button" className="dsm tsc add" aria-haspopup="menu" aria-expanded={ctx.popOpen} aria-label="Nuevo estilo de texto" onClick={(e) => ctx.openNew(e.currentTarget, 'ts')}>+</button>}>
        <div className="dtss">
          {[null, ...s.textStyles].map((t) => {
            const id = t ? t.id : 'base';
            const f = t && t.font !== 'base' ? t.font : s.font;
            return (
              <button key={id} type="button" aria-pressed={(ts ? ts.id : 'base') === id ? 'true' : 'false'} onClick={() => ctx.setEditTS(id)}>
                <i style={{ background: t ? tsColor(t, s) : s.text }} />
                <b style={{ fontFamily: fontStack(f), fontWeight: (t || s).bold ? 700 : 400, fontStyle: (t || s).italic ? 'italic' : 'normal' }}>{t ? t.name : 'Base'}</b>
                <small>{t ? `× ${t.scale.toFixed(2)} · ${COLOR_NAME[t.color] || 'propio'}` : `${fontName(s.font)} · ${s.size}`}</small>
              </button>
            );
          })}
        </div>
      </Sec>
      <div key={ts ? ts.id : 'base'}>
        <Sec t="Tipografía"><List list={m.tipo} ctx={ctx} /></Sec>
        <Sec>
          <List list={[{ ...m.tam[0], dl: ts ? 'Tamaño respecto de Base' : 'Tamaño' }, toggles]} ctx={ctx} />
          <div className="dduo"><List list={m.ajuste.map((c) => ({ ...c, dl: short[c.k] }))} ctx={ctx} /></div>
          {align && <List list={[align]} ctx={ctx} />}
        </Sec>
        <Sec t={ts ? 'Color' : 'Color del texto y acento'}><List list={m.color} ctx={ctx} /></Sec>
        <Sec t="Efecto"><List list={m.efecto} ctx={ctx} /></Sec>
        {m.tnombre && <Sec t={ctx.profile ? 'Estilo del nombre' : 'Tipografía del nombre'}><List list={m.tnombre.filter((c) => !(ctx.profile && c.t === 'hint')).map((c) => ({ ...c, few: 4 }))} ctx={ctx} /></Sec>}
        {m.nombre && <Sec t="Nombre"><List list={m.nombre} ctx={ctx} /></Sec>}
      </div>
    </>
  );
}

// ---------- Estilos ----------
// El que se modifica, con "Cambiar": abre tus estilos y sus versiones.
function Mine({ ctx, list }) {
  const { s, base } = ctx;
  const [open, setOpen] = useState(false);
  const p = clean(s);
  return (
    <Sec t="Mis estilos" right={<button type="button" className="dsm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Listo' : 'Cambiar'}</button>}>
      <div className="dmine">
        <div className="pv" style={{ fontFamily: fontStack(p.font), color: p.text, borderRadius: Math.min(p.radius, 16) + 'px', border: p.border ? `${Math.min(p.border, 3)}px ${p.borderStyle} ${p.borderColor}` : '1px solid rgba(127,127,127,.25)' }}>
          <div className="bgw"><LayerList list={roots(p, 'post')} s={p} assets={ctx.assets} /></div>
          <b style={{ textShadow: textShadow(p.textFx, p.accent, 22), textTransform: p.upper ? 'uppercase' : 'none' }}>Aa</b>
        </div>
        <div><b>{base ? base.styleName : 'Nuevo estilo'}</b><p className="hint">{base ? `Basado en v${base.number}. Al guardar se crea una versión nueva.` : 'Al guardar se crea un estilo.'}</p></div>
      </div>
      {open && <List list={list} ctx={ctx} />}
    </Sec>
  );
}

// ---------- Marco ----------
function Frame({ T, ctx }) {
  const m = Object.fromEntries(T.lists.main.map(([id, , list]) => [id, list]));
  return (
    <>
      <Head t="Marco" />
      <Sec t="Capa del borde">
        <List list={[...m.borde.filter((c) => c.t !== 'hint'), ...m.bcolor.filter((c) => c.t !== 'empty').map((c) => ({ ...c, noct: 1 })), ...m.borde.filter((c) => c.t === 'hint')].map((c) => (c.k === 'border' ? { ...c, dl: 'Grosor' } : c))} ctx={ctx} />
      </Sec>
      <Part t="Esquinas" list={m.esq} ctx={ctx} />
      <Part t="Margen interno" list={m.aire} ctx={ctx} />
      <Part t="Inclinación" list={m.incl} ctx={ctx} />
      <Part t="Sombra" list={m.sombra} ctx={ctx} />
    </>
  );
}

// `T`: la pestaña; `list`: sus subherramientas. `open`: la sección que hay que mostrar ({ id, n }), al tocar una parte del perfil.
export default function Inspector({ T, list, ctx, open }) {
  const box = useRef(null);
  useEffect(() => {
    const el = open && box.current.querySelector(`[data-sec="${open.id}"]`);
    if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [open]);
  let body;
  if (T.id === T_ELEMENTOS) body = <Elements key={ctx.layer ? ctx.layer.id : '-'} T={T} ctx={ctx} />;
  else if (T.id === T_ANIM) body = <Anims T={T} ctx={ctx} />;
  else if (T.id === T_TEXTO) body = <Text T={T} ctx={ctx} />;
  else if (T.id === T_MARCO) body = <Frame T={T} ctx={ctx} />;
  else {
    body = (
      <>
        <Head t={T.name} sub={T.id === T_GALERIA && ctx.gallery ? 'Arrastrá las miniaturas para cambiar su orden.' : null} />
        {list.map(([id, name, l]) => (T.id === T_ESTILOS && id === 'mis'
          ? (ctx.lib ? <Mine key={id} ctx={ctx} list={l} /> : null)
          : <Part key={id} id={id} t={id === 'nueva' ? null : name} list={l} ctx={ctx} onUse={T.id === T_TARJETA ? () => ctx.openSub(id) : undefined} />))}
      </>
    );
  }
  return <div className={'dins p-' + T.id} ref={box}>{body}</div>;
}
