// Los controles que solo tiene el editor de perfil (docs/editor-de-perfil.md, "Pestañas del editor"): la disposición, el
// avatar, los colores que pueden seguir a otro color del estilo y el estilo del nombre.
import { useRef, useState } from 'react';
import { HEX, LAYOUTS, SHAPES, SWATCHES } from '@soulnet/model/constants';
import { autoOn, contrastDot, contrastLabel, followLook, refColor, tabColors } from '@soulnet/model/color';
import { clipOf } from '@soulnet/model/shapes';
import { HexField, Row, TsChip, useNativeChange } from './bits.jsx';

const LAYOUT_HINT = {
  side: 'Avatar a la izquierda, nombre y @usuario a su lado y el botón a la derecha.',
  center: 'Todo centrado: avatar arriba y el botón al final.',
  big: 'Avatar arriba a la izquierda y el botón arriba a la derecha; el nombre va debajo.',
};
const LAYOUT_ICON = {
  side: <svg viewBox="0 0 64 40" aria-hidden="true"><circle cx="13" cy="13" r="7" /><rect x="25" y="8" width="18" height="4" rx="2" /><rect x="25" y="15" width="12" height="3" rx="1.5" opacity=".5" /><rect x="47" y="9" width="12" height="8" rx="4" /><rect x="6" y="26" width="46" height="3" rx="1.5" opacity=".5" /><rect x="6" y="32" width="32" height="3" rx="1.5" opacity=".5" /></svg>,
  center: <svg viewBox="0 0 64 40" aria-hidden="true"><circle cx="32" cy="8" r="6" /><rect x="22" y="17" width="20" height="4" rx="2" /><rect x="14" y="24" width="36" height="3" rx="1.5" opacity=".5" /><rect x="25" y="30" width="14" height="7" rx="3.5" /></svg>,
  big: <svg viewBox="0 0 64 40" aria-hidden="true"><circle cx="15" cy="11" r="9" /><rect x="46" y="4" width="13" height="8" rx="4" /><rect x="6" y="23" width="22" height="4" rx="2" /><rect x="6" y="30" width="46" height="3" rx="1.5" opacity=".5" /><rect x="6" y="35" width="32" height="3" rx="1.5" opacity=".5" /></svg>,
};

function Layouts({ ctx }) {
  return (
    <div className="grp">
      <div className="seg lay">
        {LAYOUTS.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={ctx.s.layout === id ? 'true' : 'false'} onClick={() => ctx.setMany({ layout: id })}>{LAYOUT_ICON[id]}<span>{name}</span></button>
        ))}
      </div>
      <p className="hint">{LAYOUT_HINT[ctx.s.layout]}</p>
    </div>
  );
}

// La foto es contenido del perfil, no del estilo: no viaja con la versión.
function AvPhoto({ ctx }) {
  if (!ctx.setPhoto) return null;
  return (
    <div className="grp">
      <div className="seg">
        <button type="button" onClick={ctx.pickPhoto}>Cambiar foto</button>
        {ctx.photo && <button type="button" onClick={() => ctx.setPhoto(null)}>Quitar foto</button>}
      </div>
    </div>
  );
}

function KeyShapes({ c, ctx }) {
  return (
    <div className="grp">
      <div className="lbl"><span>Forma</span></div>
      <Row className="row shrow">
        {SHAPES.map(([id, name]) => (
          <button key={id} type="button" className="tile" aria-label={'Forma ' + name} aria-pressed={ctx.s[c.k] === id ? 'true' : 'false'} onClick={() => ctx.setMany({ [c.k]: id })}>
            <div className="shtile"><i style={{ clipPath: clipOf(id), background: 'var(--ink)' }} /></div>
            <span className="cap">{name}</span>
          </button>
        ))}
      </Row>
    </div>
  );
}

// El color que se ve de una propiedad que puede seguir a otro color del estilo o elegirse sola ("Automático").
const shownColor = (s, k) => {
  if (k === 'followText') return followLook({ ...s, followShape: 'pill' }).text;
  if (k === 'tabOn') return tabColors(s).on;
  const v = refColor(s[k], s);
  return HEX.test(v) ? v : autoOn(s.accent);
};

// targets: [[clave, rótulo, [[palabra, rótulo]]]]. Las palabras ("Acento", "Automático") van primero en la fila.
function RefSwatch({ c, ctx }) {
  const { s } = ctx;
  const [tgt, setTgt] = useState(c.targets[0][0]);
  const cin = useRef(null);
  useNativeChange(cin, ctx.commit);
  const [, , words] = c.targets.find(([k]) => k === tgt) || c.targets[0];
  const raw = s[tgt];
  const v = shownColor(s, tgt);
  const r = c.ct ? c.ct(s) : null;
  return (
    <div className="grp">
      {c.targets.length > 1 ? (
        <div className="seg">
          {c.targets.map(([k, l]) => <button key={k} type="button" aria-pressed={tgt === k ? 'true' : 'false'} onClick={() => setTgt(k)}>{l}</button>)}
        </div>
      ) : <div className="lbl"><span>{c.targets[0][1]}</span></div>}
      <Row className="row swrow">
        {words.map(([w, l]) => (
          <button key={w} type="button" className="tsc" aria-pressed={raw === w ? 'true' : 'false'} onClick={() => ctx.setMany({ [tgt]: w })}>
            <i style={{ background: shownColor({ ...s, [tgt]: w }, tgt) }} /><span>{l}</span>
          </button>
        ))}
        <label className="sw custom" aria-label="Otro color" aria-pressed={HEX.test(raw) && !SWATCHES.includes(raw) ? 'true' : 'false'}>
          <u><b style={{ background: v }} /></u>
          <input ref={cin} type="color" value={v} onChange={(e) => ctx.wr(c, tgt, e.target.value, false)} />
        </label>
        {SWATCHES.map((x) => (
          <button key={x} type="button" className="sw" aria-label={'Color ' + x} aria-pressed={raw === x ? 'true' : 'false'} onClick={() => ctx.setMany({ [tgt]: x })}>
            <u style={{ background: x }} />
          </button>
        ))}
      </Row>
      {ctx.desk && <HexField value={v} label={(c.targets.find(([k]) => k === tgt) || c.targets[0])[1]} onChange={(x) => ctx.setMany({ [tgt]: x })} />}
      {r !== null && (
        <div className="ct">
          <i style={{ background: contrastDot(r) }} />
          <span>{`Contraste ${r.toFixed(1)} a 1. ${contrastLabel(r)}`}</span>
        </div>
      )}
    </div>
  );
}

// "Estilo del nombre": el nombre visible usa Base o uno de los estilos de texto.
function NameTs({ ctx }) {
  return (
    <div className="grp">
      <div className="lbl"><span>Tu nombre usa</span></div>
      <Row>
        {[null, ...ctx.s.textStyles].map((t) => {
          const id = t ? t.id : 'base';
          return <TsChip key={id} t={t} s={ctx.s} pressed={id === ctx.s.nameTs} onClick={() => ctx.setMany({ nameTs: id })} />;
        })}
      </Row>
    </div>
  );
}

// Varios grupos de controles en una misma subherramienta, de a uno.
function Parts({ c, ctx, Control }) {
  const [at, setAt] = useState(c.items[0][0]);
  const cur = c.items.find(([id]) => id === at) || c.items[0];
  // en escritorio, todos a la vista
  if (ctx.desk) {
    return c.items.map(([id, name, list]) => (
      <div key={id} className="dsub">
        {(list.length > 1 || list[0].t !== 'range') && <p className="dsub-t">{name}</p>}
        {list.map((x, i) => <Control key={i} c={x} ctx={ctx} />)}
      </div>
    ));
  }
  return (
    <>
      <div className="grp">
        <Row className="row parts">
          {c.items.map(([id, name]) => <button key={id} type="button" className="tsc" aria-pressed={id === cur[0] ? 'true' : 'false'} onClick={() => setAt(id)}><span>{name}</span></button>)}
        </Row>
      </div>
      {cur[2].map((x, i) => <Control key={cur[0] + i} c={x} ctx={ctx} />)}
    </>
  );
}

export const PROFILE_CONTROLS = { layouts: Layouts, avphoto: AvPhoto, keyshapes: KeyShapes, refswatch: RefSwatch, namets: NameTs, parts: Parts };
