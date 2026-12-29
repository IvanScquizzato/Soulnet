// Los controles del panel: deslizador, fila de opciones, fila de colores, etc. Uno solo a la vez por subherramienta.
// En escritorio (ctx.desk) los arma el inspector (editor/Inspector.jsx), todos los de la pestaña a la vez y con las filas en grilla.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FONTS, FX, TEX, SWATCHES, HEX, SPACES, SHAPES, MAX_DEPTH, INHK, AFX, APROP, GAL_MAX, GAL_RATIOS, fontStack } from '@soulnet/model/constants';
import { HexField, Row, TsChip, useNativeChange } from './bits.jsx';
import { PROFILE_CONTROLS } from './ProfileControls.jsx';
import { parasOf, clean } from '@soulnet/model/clean';
import { ratioOn, bgHex, tsColor, contrastLabel, contrastDot } from '@soulnet/model/color';
import { PRESETS, PALS, palOn, look } from '@soulnet/model/presets';
import { postToProfile } from '@soulnet/model/profile';
import { clipOf } from '@soulnet/model/shapes';
import { byId, kidsOf, depthOf, heightOf, grpOf, inSub, siblings, roots } from '@soulnet/model/tree';
import { textShadow, texBackground, resolveTS } from '../render/look.js';
import { fontName } from '../render/fontreg.js';
import { LayerList } from '../components/Layers.jsx';
import { SPACE_LABEL, groupLabel, spaceHint, ANIM_RANGES } from './tools.js';
import { useFiles, src as fileSrc, refsOf } from '../app/files.js';

export const ICON_AZAR = <svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4" /><circle cx="9" cy="9" r="1.2" fill="currentColor" /><circle cx="15" cy="15" r="1.2" fill="currentColor" /><circle cx="15" cy="9" r="1.2" fill="currentColor" /><circle cx="9" cy="15" r="1.2" fill="currentColor" /></svg>;

function Range({ c, ctx }) {
  const ref = useRef(null);
  useNativeChange(ref, ctx.commit);
  const v = ctx.rd(c, c.k);
  return (
    <div className={c.half ? 'grp half' : 'grp'}>
      <div className="lbl"><span>{(ctx.desk && c.dl) || c.label}</span><output>{c.f(v)}</output></div>
      <input
        ref={ref} type="range" min={c.min} max={c.max} step={c.step} value={v} aria-label={c.label}
        style={{ '--p': ((v - c.min) / (c.max - c.min)) * 100 + '%' }}
        onChange={(e) => ctx.wr(c, c.k, +e.target.value, false)}
      />
    </div>
  );
}

function Seg({ c, ctx }) {
  const list = c.o || c.items;
  return (
    <div className="grp">
      <div className="seg">
        {list.map(([v, l]) => (
          <button
            key={v} type="button"
            aria-pressed={(c.t === 'seg' ? ctx.rd(c, c.k) === v : !!ctx.rd(c, v)) ? 'true' : 'false'}
            onClick={() => (c.t === 'seg' ? ctx.wr(c, c.k, v, true) : ctx.wr(c, v, !ctx.rd(c, v), true))}
          >{l}</button>
        ))}
      </div>
    </div>
  );
}

function Swatch({ c, ctx }) {
  const { s } = ctx;
  const [tgt, setTgt] = useState(c.targets[0][0]);
  const cin = useRef(null);
  useNativeChange(cin, ctx.commit);
  const raw = ctx.rd(c, c.ts ? 'color' : tgt);
  const v = c.ts ? tsColor(ctx.ts, s) : raw;
  const found = HEX.test(raw) && SWATCHES.includes(raw);
  const r = c.ts ? ratioOn(v, s) : ratioOn(s.text, s);
  const hideCt = !!(c.bl && ctx.layer && (ctx.layer.space !== 'post' || ctx.layer.kind === 'group'));
  const key = c.ts ? 'color' : tgt;
  const name = c.targets.find(([k]) => k === tgt)[1];
  return (
    <div className="grp">
      {c.named && <div className="lbl"><span>{name}</span></div>}
      {(c.targets.length > 1 || c.ts) && (
        <div className="seg">
          {c.ts
            ? [['text', 'Como el texto Base'], ['accent', 'Acento']].map(([k, l]) => (
              <button key={k} type="button" aria-pressed={raw === k ? 'true' : 'false'} onClick={() => ctx.wr(c, 'color', k, true)}>{l}</button>
            ))
            : c.targets.map(([k, l]) => (
              <button key={k} type="button" aria-pressed={tgt === k ? 'true' : 'false'} onClick={() => setTgt(k)}>{l}</button>
            ))}
        </div>
      )}
      <Row>
        <label className="sw custom" aria-label="Otro color" aria-pressed={HEX.test(raw) && !found ? 'true' : 'false'}>
          <u><b style={{ background: v }} /></u>
          <input ref={cin} type="color" value={v} onChange={(e) => ctx.wr(c, key, e.target.value, false)} />
        </label>
        {SWATCHES.map((x) => (
          <button key={x} type="button" className="sw" aria-label={'Color ' + x} aria-pressed={raw === x ? 'true' : 'false'} onClick={() => ctx.wr(c, key, x, true)}>
            <u style={{ background: x }} />
          </button>
        ))}
      </Row>
      {ctx.desk && <HexField value={v} label={name} onChange={(x) => ctx.wr(c, key, x, true)} />}
      {!hideCt && !c.noct && (
        <div className="ct">
          <i style={{ background: contrastDot(r) }} />
          <span>{`Contraste ${r.toFixed(1)} a 1. ${contrastLabel(r)}`}</span>
        </div>
      )}
      {c.hint && !(ctx.desk && c.bl) && <p className="hint">{c.hint}</p>}
    </div>
  );
}

// cada estilo completo, convertido a perfil (para saber cuál está aplicado)
let asProfile = null;
const presetKey = (p, i, profile) => look(profile ? (asProfile ||= PRESETS.map(([, x]) => postToProfile(clean(x))))[i] : p);

function Presets({ ctx }) {
  const key = look(ctx.s);
  return (
    <Row>
      {PRESETS.map(([n, p], i) => (
        <button key={n} type="button" className="tile" aria-label={n} aria-pressed={presetKey(p, i, ctx.profile) === key ? 'true' : 'false'} onClick={() => ctx.applyPreset(p)}>
          <div className="pv" style={{
            fontFamily: fontStack(p.font), color: p.text, borderRadius: Math.min(p.radius, 16) + 'px',
            border: p.border ? `${Math.min(p.border, 3)}px ${p.borderStyle} ${p.borderColor}` : '1px solid rgba(127,127,127,.25)',
          }}>
            <div className="bgw"><LayerList list={roots(p, 'post')} s={p} assets={null} /></div>
            <b style={{ textShadow: textShadow(p.textFx, p.accent, 22), textTransform: p.upper ? 'uppercase' : 'none' }}>Aa</b>
            <span>{n}</span>
          </div>
        </button>
      ))}
    </Row>
  );
}

function Palettes({ ctx }) {
  return (
    <Row>
      {PALS.map(([n, p]) => (
        <button key={n} type="button" className="tile" aria-label={'Paleta ' + n} title={ctx.desk ? n : undefined} aria-pressed={palOn(ctx.s, p) ? 'true' : 'false'} onClick={() => ctx.applyPal(p)}>
          <div className="pal"><i>{[p.bg1, p.text, p.accent, p.bg2].map((x, k) => <u key={k} style={{ background: x }} />)}</i>{n}</div>
        </button>
      ))}
    </Row>
  );
}

// `ts`: la de un estilo de texto extra; `nm`: la del nombre visible (nameFont). Las dos empiezan con "Como Base".
// `tab`: la de los rótulos de las pestañas de un perfil, con la de la aplicación primero.
function Fonts({ c, ctx }) {
  // las 13 y, después, las agregadas: tus fuentes guardadas y las que usa el estilo
  const fonts = [...FONTS, ...ctx.ownFonts.map(([id, role]) => [id, fontName(id), role, fontStack(id)])];
  const list = c.tab ? [['app', 'Aplicación', 'La de siempre', 'var(--ui)'], ['base', 'Como Base', 'Hereda', fontStack(ctx.s.font)], ...fonts]
    : c.ts || c.nm ? [['base', 'Como Base', 'Hereda', null], ...fonts] : fonts;
  const cur = c.tab ? ctx.s.tabFont : c.nm ? ctx.s.nameFont : ctx.rd(c, 'font');
  // en escritorio, una grilla con las primeras (y la elegida); el resto, con "Ver las 13 y tus fuentes"
  const [all, setAll] = useState(false);
  const FEW = c.few || 8;
  const few = list.slice(0, FEW);
  const on = list.find(([id]) => id === cur);
  const shown = all || list.length <= FEW ? list : !on || few.includes(on) ? few : [...few.slice(0, -1), on];
  const pick = (id) => (c.tab ? ctx.setMany({ tabFont: id }) : c.nm ? ctx.setMany({ nameFont: id }) : c.ts ? ctx.wr(c, 'font', id, true) : ctx.setFont(id));
  if (ctx.desk) {
    return (
      <>
        <div className="fgrid">
          {shown.map(([id, name, , stack]) => (
            <button key={id} type="button" aria-label={name} title={name} aria-pressed={cur === id ? 'true' : 'false'} onClick={() => pick(id)}>
              <b style={{ fontFamily: stack || fontStack(ctx.s.font) }}>Aa</b><span>{name}</span>
            </button>
          ))}
        </div>
        {list.length > FEW && <button type="button" className="dmorebtn" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Ver menos' : `Ver las ${FONTS.length}${ctx.ownFonts.length ? ' y tus fuentes' : ''}`}</button>}
      </>
    );
  }
  return (
    <Row>
      {list.map(([id, name, role, stack]) => (
        <button key={id} type="button" className="tile" aria-label={name} aria-pressed={cur === id ? 'true' : 'false'}
          onClick={() => pick(id)}>
          <div className="fc"><b style={stack ? { fontFamily: stack } : undefined}>{name}</b><span>{role}</span></div>
        </button>
      ))}
    </Row>
  );
}

function TexPicker({ ctx }) {
  const l = ctx.layer;
  const base = bgHex(ctx.s);
  return (
    <Row>
      {TEX.map(([id, name]) => (
        <button key={id} type="button" className="tile" aria-label={'Patrón ' + name} aria-pressed={l.tex === id ? 'true' : 'false'} onClick={() => ctx.setLayer('tex', id, true)}>
          <div className="sq" style={{ backgroundColor: base, ...texBackground(id, l.color, Math.max(l.alpha, 0.35), Math.min(l.scale, 16)) }} />
          <span className="cap">{name}</span>
        </button>
      ))}
    </Row>
  );
}

function Fx({ c, ctx }) {
  const { s } = ctx;
  const t = c.ts ? ctx.ts : null;
  const list = c.ts ? [['base', 'Como Base'], ...FX] : FX;
  const cur = ctx.rd(c, c.ts ? 'fx' : 'textFx');
  const bg = bgHex(s);
  return (
    <Row>
      {list.map(([id, name]) => (
        <button key={id} type="button" className="tile" aria-label={'Efecto ' + name} aria-pressed={cur === id ? 'true' : 'false'}
          onClick={() => (c.ts ? ctx.wr(c, 'fx', id, true) : ctx.setMany({ textFx: id }))}>
          <div className="fx" style={{
            fontFamily: fontStack(t && t.font !== 'base' ? t.font : s.font), color: t ? tsColor(t, s) : s.text, background: bg,
            textShadow: textShadow(id === 'base' ? s.textFx : id, s.accent, 24),
          }}>Aa</div>
          <span className="cap">{name}</span>
        </button>
      ))}
    </Row>
  );
}

function ElText({ ctx }) {
  const ref = useRef(null);
  useNativeChange(ref, ctx.commit);
  return (
    <div className="grp">
      <textarea ref={ref} className="nm-in ta" maxLength={200} rows={3} aria-label="Texto del elemento"
        value={ctx.layer.text} onChange={(e) => ctx.setLayer('text', e.target.value, false)} />
    </div>
  );
}

function ElTs({ ctx }) {
  const cur = ctx.layer.ts;
  return (
    <div className="grp">
      {!ctx.desk && <div className="lbl"><span>Estilo de texto</span></div>}
      <Row>
        {[null, ...ctx.s.textStyles].map((t) => (
          <TsChip key={t ? t.id : 'base'} t={t} s={ctx.s} pressed={(t ? t.id : 'base') === cur} onClick={() => ctx.setLayer('ts', t ? t.id : 'base', true)} />
        ))}
      </Row>
    </div>
  );
}

function TsName({ ctx }) {
  const ref = useRef(null);
  useNativeChange(ref, ctx.commit);
  // mientras se escribe se muestra lo tecleado (clean() recorta espacios, y si no no se podrían escribir)
  const [draft, setDraft] = useState(null);
  return (
    <div className="grp">
      <div className="nmrow">
        <input ref={ref} className="nm-in" type="text" maxLength={18} aria-label="Nombre del estilo" autoComplete="off"
          value={draft ?? ctx.ts.name} onBlur={() => setDraft(null)}
          onChange={(e) => { setDraft(e.target.value); ctx.wr({ ts: 1 }, 'name', e.target.value, false); }} />
        <button type="button" className="danger" onClick={() => ctx.deleteTS()}>Eliminar</button>
      </div>
      <p className="hint">Lo aplicás desde la barra que aparece al tocar {ctx.profile ? 'la bio de tu perfil' : 'el texto de tu post'}. Si lo eliminás, ese texto vuelve a Base.</p>
    </div>
  );
}

// "Del grupo": el elemento toma esta propiedad del grupo que lo contiene; elegir otro valor en el control la vuelve propia.
function InhRow({ c, ctx }) {
  const l = ctx.layer;
  const G = l && grpOf(ctx.s, l);
  if (!c.ih || !G || !INHK[l.kind].includes(c.ih)) return null;
  const on = (l.inh || []).includes(c.ih);
  const gName = ctx.names.get(G.id);
  return (
    <div className="inhrow">
      <button type="button" className="tsc inh" aria-pressed={on ? 'true' : 'false'}
        onClick={() => ctx.setLayer('inh', on ? (l.inh || []).filter((k) => k !== c.ih) : [...(l.inh || []), c.ih], true)}>
        <i className="gp" style={{ borderColor: G.color }} /><span>Del grupo</span>
      </button>
      <span className="hint">{on ? `Lo toma de ${gName}.` : `Propio. Tocá "Del grupo" para tomarlo de ${gName}.`}</span>
    </div>
  );
}

// muestra chica de un elemento para las filas: figura y textura con su forma, texto con una T, imagen en miniatura, grupo punteado
export function ElDot({ l, s, assets }) {
  useFiles();
  if (l.kind === 'image') {
    const src = fileSrc(assets && assets[l.src], true);
    return <i className="im" style={{ background: src ? `url("${src}") center / cover` : '#999' }} />;
  }
  if (l.kind === 'text') return <i className="tt" style={{ background: resolveTS(s, l.ts).color }}>T</i>;
  if (l.kind === 'group') return <i className="gp" style={{ borderColor: l.color }} />;
  return <i className={l.kind === 'tex' ? 'tx shp' : 'shp'} style={{ background: l.color, clipPath: clipOf(l.shape) }} />;
}

function Shapes({ ctx }) {
  const l = ctx.layer;
  const fill = l.kind === 'fig' || l.kind === 'tex' || l.kind === 'group' ? l.color : 'var(--ink)';
  return (
    <div className="grp">
      {!ctx.desk && <div className="lbl"><span>Forma</span></div>}
      <Row className="row shrow">
        {SHAPES.map(([id, name]) => (
          <button key={id} type="button" className="tile" title={ctx.desk ? name : undefined} aria-label={'Forma ' + name} aria-pressed={l.shape === id ? 'true' : 'false'} onClick={() => ctx.setLayer('shape', id, true)}>
            <div className="shtile"><i style={{ clipPath: clipOf(id), background: fill }} /></div>
            <span className="cap">{name}</span>
          </button>
        ))}
      </Row>
    </div>
  );
}

// Fondo / Alrededor / Dentro. "Dentro" puede ser del post (en un perfil, de la tarjeta o de las pestañas) o de otro
// elemento (de cualquier ubicación).
function Space({ ctx }) {
  const { s, layer: l, names } = ctx;
  const sp = l.in || l.space === 'tabs' ? 'post' : l.space;
  const pr = ctx.profile;
  const tips = spaceHint(s);
  const par = l.in && byId(s, l.in);
  const hint = par
    ? `Dentro de ${names.get(par.id)}: ${par.kind === 'text' ? 'solo se ve dentro de sus letras' : par.kind === 'group' ? 'lo acompaña al moverse y puede tomar sus propiedades (no lo recorta)' : 'sus bordes lo recortan'}. Hereda su ubicación (${groupLabel(s, par.space).toLowerCase()}) y su capa; acá adentro tiene su propio orden.`
    : sp === 'around' && l.front ? tips.front : tips[l.space];
  return (
    <div className="grp">
      {!ctx.desk && <div className="lbl"><span>Dónde va</span></div>}
      <div className="seg">
        {SPACES.map((v) => (
          <button key={v} type="button" aria-pressed={sp === v ? 'true' : 'false'} onClick={() => ctx.moveTo(v === 'post' && l.in ? l.in : v === 'post' && l.space === 'tabs' ? 'tabs' : v)}>{SPACE_LABEL[v]}</button>
        ))}
      </div>
      {sp === 'around' && (
        <div className="seg" style={{ marginTop: 10 }}>
          <button type="button" aria-pressed={!l.front ? 'true' : 'false'} onClick={() => ctx.setLayer('front', false, true)}>{pr ? 'Detrás de la tarjeta' : 'Detrás del post'}</button>
          <button type="button" aria-pressed={l.front ? 'true' : 'false'} onClick={() => ctx.setLayer('front', true, true)}>{pr ? 'Delante de la tarjeta' : 'Delante del post'}</button>
        </div>
      )}
      {sp === 'post' && (
        <div className="inrow">
          <div className="lbl"><span>Dentro de</span></div>
          <Row keep>
            <button type="button" className="tsc" aria-pressed={!l.in && l.space === 'post' ? 'true' : 'false'} onClick={() => ctx.moveTo('post')}>
              <i className="pst" /><span>{pr ? 'La tarjeta' : 'El post'}</span>
            </button>
            {pr && (
              <button type="button" className="tsc" aria-pressed={!l.in && l.space === 'tabs' ? 'true' : 'false'} onClick={() => ctx.moveTo('tabs')}>
                <i className="pst" /><span>Las pestañas</span>
              </button>
            )}
            {s.layers.filter((f) => f !== l).map((f) => {
              const ok = !inSub(s, l, f.id) && depthOf(s, f) + 1 + heightOf(s, l) <= MAX_DEPTH;
              const name = names.get(f.id) + (f.space === 'post' ? '' : ' · ' + groupLabel(s, f.space));
              return (
                <button key={f.id} type="button" className="tsc" disabled={!ok} aria-pressed={l.in === f.id ? 'true' : 'false'}
                  aria-label={`Dentro de ${name}` + (ok ? '' : ' (no se puede: quedaría dentro de sí mismo o con más de 3 niveles)')}
                  onClick={() => ctx.moveTo(f.id)}>
                  <ElDot l={f} s={s} assets={ctx.assets} /><span>{name}</span>
                </button>
              );
            })}
          </Row>
        </div>
      )}
      <p className="hint" style={{ marginTop: 8 }}>{hint}</p>
    </div>
  );
}

function LayerOps({ ctx }) {
  const { s, layer: l, names } = ctx;
  const sib = siblings(s, l);
  const i = sib.indexOf(l);
  return (
    <div className="grp">
      <div className="seg">
        <button type="button" disabled={i <= 0} onClick={() => ctx.layerOp('back')}>Más atrás</button>
        <button type="button" disabled={i >= sib.length - 1} onClick={() => ctx.layerOp('front')}>Más adelante</button>
      </div>
      <p className="hint">
        {l.in
          ? `Se mueve solo entre lo que está dentro de ${names.get(l.in)}: los de más adelante tapan a los de atrás. Afuera, va en la capa de su contenedor.`
          : (ctx.profile
            ? 'Dentro de su ubicación, los elementos de más adelante tapan a los de atrás. El fondo va detrás de todo; después, lo de alrededor que va detrás; después, las pestañas y la tarjeta; y arriba, lo de alrededor que va delante. Los botones van siempre encima de todo.'
            : 'Dentro de su ubicación, los elementos de más adelante tapan a los de atrás. El fondo va detrás de todo; después, lo de alrededor que va detrás del post; después, el post; y arriba, lo de alrededor que va delante.') + (kidsOf(s, l).length ? ' Lo que tiene dentro se mueve con él.' : '')}
      </p>
    </div>
  );
}

function Azar({ ctx }) {
  return (
    <div className="grp">
      <button type="button" className="big" onClick={ctx.doSurprise}>{ICON_AZAR}<span>Sorpréndeme</span></button>
      <p className="hint">{ctx.profile
        ? 'Elige al azar tipografía, colores, marco, disposición, las formas del avatar y del botón, el indicador, y las figuras y texturas de la tarjeta y de las pestañas. Tu foto, tu nombre y tu bio no cambian, ni los textos, las imágenes, los estilos de texto, el fondo y lo de alrededor.'
        : 'Elige al azar tipografía, colores, marco y las figuras y texturas del post. Se conservan los textos, las imágenes, los estilos de texto, lo de fondo y alrededor, y las animaciones de lo que se conserva.'}</p>
    </div>
  );
}

// qué cambia: los efectos, agrupados por la propiedad que modifican
function AnimFx({ ctx }) {
  const a = ctx.anim;
  return (
    <div className="grp">
      <div className="lbl"><span>Qué cambia</span></div>
      {ctx.desk ? APROP.map(([pk, pn]) => (
        <div key={pk} className="fxl">
          <span className="grpl">{pn}</span>
          <div>{AFX.filter((x) => x[2] === pk).map(([id, n]) => (
            <button key={id} type="button" className="tsc" aria-pressed={a.fx === id ? 'true' : 'false'} onClick={() => ctx.setAnim('fx', id, true)}>{n}</button>
          ))}</div>
        </div>
      )) : (
      <Row className="row fxrow">
        {APROP.map(([pk, pn]) => [
          <span key={'g' + pk} className="grpl">{pn}</span>,
          ...AFX.filter((x) => x[2] === pk).map(([id, n]) => (
            <button key={id} type="button" className="tsc" aria-pressed={a.fx === id ? 'true' : 'false'} onClick={() => ctx.setAnim('fx', id, true)}>{n}</button>
          )),
        ])}
      </Row>
      )}
    </div>
  );
}

function AnimRanges({ ctx }) {
  return (
    <div className="arow">
      {ANIM_RANGES.filter((c) => c.when(ctx.anim)).map((c) => <Range key={c.k} c={c} ctx={ctx} />)}
    </div>
  );
}

function AnimDel({ ctx }) {
  const a = ctx.anim;
  const txt = a.by === 'time' ? 'Se repite sola, una y otra vez.'
    : a.by === 'scroll' && ctx.profile ? 'Avanza al deslizar: arriba de todo está en su lugar. "Con el scroll" es cuántos ciclos hace hasta que el primer post llega al centro.'
    : a.by === 'scroll' ? 'Avanza al deslizar: con el post al centro está en su lugar. "Con el scroll" es cuántos ciclos hace mientras el post cruza la pantalla.'
      : 'Se repite sola y el scroll la adelanta o la atrasa.';
  return (
    <div className="grp">
      <div className="adel"><p className="hint">{txt}</p><button type="button" className="danger" onClick={ctx.delAnim}>Quitar</button></div>
    </div>
  );
}

function AnimFixed({ ctx }) {
  const f = ctx.fixed;
  return f ? <div className="grp"><p className="hint">{f.text}</p></div> : null;
}

// ---------- galería ----------
export const ICON_GAL = <svg viewBox="0 0 24 24"><rect x="3" y="7" width="14" height="13" rx="2" /><path d="M7 3.5h11.5a2 2 0 0 1 2 2V17" /><path d="m3 16 4-4 3.5 3.5 2-2L17 18" /></svg>;

// Sin galería: un botón grande para crearla.
function GalEmpty({ ctx }) {
  return (
    <div className="grp">
      {ctx.desk
        ? <button type="button" className={'gdrop' + (ctx.dropOn ? ' on' : '')} onClick={() => ctx.pickGal(null)}>{ICON_GAL}<b>Agregar fotos o videos</b><span>O arrastralos acá o sobre tu post.</span></button>
        : <button type="button" className="big" onClick={() => ctx.pickGal(null)}>{ICON_GAL}<span>Agregar fotos o videos</span></button>}
      <p className="hint">{`Hasta ${GAL_MAX}. Se ven en un bloque del post que se desliza de costado.`}</p>
    </div>
  );
}

const fmtDur = (d) => {
  const t = Math.round(d || 0);
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
};

// En escritorio, las miniaturas se reordenan arrastrando: la que se arrastra va tomando el lugar de aquella sobre la que está.
function useGalSort(ref, ctx) {
  const d = useRef(null);
  const live = useRef(ctx);
  live.current = ctx;
  useEffect(() => {
    if (!ctx.desk) return undefined;
    const move = (e) => {
      if (!d.current) return;
      if (!d.current.on) {
        if (Math.hypot(e.clientX - d.current.x, e.clientY - d.current.y) < 5) return;
        d.current.on = true;
        ref.current?.classList.add('sorting');
      }
      const o = document.elementFromPoint(e.clientX, e.clientY)?.closest('.gth:not(.add)');
      if (!o || !ref.current?.contains(o)) return;
      const j = [...ref.current.querySelectorAll('.gth:not(.add)')].indexOf(o);
      if (j >= 0 && j !== d.current.i) { live.current.galMove(d.current.i, j); d.current.i = j; d.current.moved = true; }
    };
    const up = () => {
      if (!d.current) return;
      if (d.current.moved) live.current.commit();
      d.current = null;
      ref.current?.classList.remove('sorting');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, [ctx.desk, ref]);
  if (!ctx.desk) return {};
  return {
    onPointerDown: (e) => {
      const b = e.target.closest('.gth:not(.add)');
      if (!b || e.button) return;
      const i = [...ref.current.querySelectorAll('.gth:not(.add)')].indexOf(b);
      d.current = { i, x: e.clientX, y: e.clientY };
      ctx.setGalSel(i);
    },
    onClickCapture: (e) => { if (e.detail && !e.target.closest('.add')) e.stopPropagation(); }, // (ya quedó elegida al apretar)
  };
}

// Contenido: miniaturas en orden (los videos con su duración) y "+"; para la elegida, Antes, Después y Quitar.
function GalItems({ ctx }) {
  const g = ctx.gallery;
  const ref = useRef(null);
  const sel = Math.max(0, Math.min(ctx.galSel, g.items.length - 1));
  useLayoutEffect(() => {
    const w = ref.current;
    const on = w && w.querySelector('[aria-pressed=true]');
    if (on && (on.offsetLeft < w.scrollLeft || on.offsetLeft + on.offsetWidth > w.scrollLeft + w.clientWidth)) {
      w.scrollLeft = on.offsetLeft - (w.clientWidth - on.offsetWidth) / 2;
    }
  }, [sel, g.items.length]);
  const sort = useGalSort(ref, ctx);
  return (
    <div className="grp">
      <div className="lbl"><span>Fotos y videos</span><output>{`${g.items.length} de ${GAL_MAX}`}</output></div>
      <div className="row gths" ref={ref} {...sort}>
        {g.items.map((it, j) => {
          const src = fileSrc(ctx.media[it.id], it.type === 'image');
          return (
            <button key={it.id} type="button" className="gth" aria-pressed={j === sel ? 'true' : 'false'}
              aria-label={`${it.type === 'video' ? 'Video' : 'Foto'} ${j + 1} de ${g.items.length}`} onClick={() => ctx.setGalSel(j)}>
              {src && it.type === 'video' && <video src={src + '#t=0.1'} muted preload="metadata" />}
              {src && it.type === 'image' && <img src={src} alt="" />}
              {it.type === 'video' && <b>{fmtDur(it.dur)}</b>}
            </button>
          );
        })}
        <button type="button" className="gth add" aria-label="Agregar fotos o videos" disabled={g.items.length >= GAL_MAX} onClick={() => ctx.pickGal(null)}>+</button>
      </div>
      <div className="seg">
        <button type="button" disabled={sel <= 0} onClick={() => ctx.galOp('prev')}>Antes</button>
        <button type="button" disabled={sel >= g.items.length - 1} onClick={() => ctx.galOp('next')}>Después</button>
        <button type="button" className="qd" onClick={() => ctx.galOp('del')}>Quitar</button>
      </div>
    </div>
  );
}

// Lugar: arriba del texto, abajo o entre párrafos (con Subir y Bajar), y el ancho.
function GalPlace({ ctx }) {
  const P = parasOf(ctx.runs);
  const at = Math.min(ctx.gallery.at, P);
  const m = at <= 0 ? 'top' : at >= P ? 'bot' : 'mid';
  const pos = (v) => ctx.setGalAt(v === 'top' ? 0 : v === 'bot' ? P : Math.min(P - 1, Math.max(1, at)));
  const opts = [['top', 'Arriba del texto'], ...(P > 1 ? [['mid', 'Entre párrafos']] : []), ['bot', 'Abajo del texto']];
  return (
    <div className="grp">
      {!ctx.desk && <div className="lbl"><span>Dónde va</span></div>}
      <div className="seg">
        {opts.map(([v, l]) => <button key={v} type="button" aria-pressed={m === v ? 'true' : 'false'} onClick={() => pos(v)}>{l}</button>)}
      </div>
      {m === 'mid' && (
        <>
          <div className="seg" style={{ marginTop: 8 }}>
            <button type="button" disabled={at <= 1} onClick={() => ctx.setGalAt(at - 1)}>Subir</button>
            <button type="button" disabled={at >= P - 1} onClick={() => ctx.setGalAt(at + 1)}>Bajar</button>
          </div>
          <p className="hint" style={{ marginTop: 6 }}>{`Después del párrafo ${at} de ${P}.`}</p>
        </>
      )}
      {m !== 'mid' && <p className="hint" style={{ marginTop: 6 }}>{m === 'top' ? 'Arriba del texto. El post se alarga para que entre.' : 'Abajo del texto. El post se alarga para que entre.'}</p>}
      {(
        <>
          <div className="lbl" style={{ marginTop: 10 }}><span>Ancho</span></div>
          <div className="seg">
            <button type="button" aria-pressed={!ctx.s.galWide ? 'true' : 'false'} onClick={() => ctx.setMany({ galWide: false })}>Con margen</button>
            <button type="button" aria-pressed={ctx.s.galWide ? 'true' : 'false'} onClick={() => ctx.setMany({ galWide: true })}>Al ras</button>
          </div>
        </>
      )}
    </div>
  );
}

function GalShapes({ ctx }) {
  return (
    <div className="grp">
      {!ctx.desk && <div className="lbl"><span>Forma</span></div>}
      <Row className="row shrow">
        {SHAPES.map(([id, name]) => (
          <button key={id} type="button" className="tile" title={ctx.desk ? name : undefined} aria-label={'Forma ' + name} aria-pressed={ctx.s.galShape === id ? 'true' : 'false'} onClick={() => ctx.setMany({ galShape: id })}>
            <div className="shtile"><i style={{ clipPath: clipOf(id), background: 'var(--ink)' }} /></div>
            <span className="cap">{name}</span>
          </button>
        ))}
      </Row>
    </div>
  );
}

function GalRatio({ ctx }) {
  return (
    <Row>
      {GAL_RATIOS.map(([id, name]) => (
        <button key={id} type="button" className="tsc" aria-label={'Proporción ' + name} aria-pressed={ctx.s.galRatio === id ? 'true' : 'false'} onClick={() => ctx.setMany({ galRatio: id })}>
          <span>{name}</span>
        </button>
      ))}
    </Row>
  );
}

function withInh(c, ctx, node) {
  if (!c.ih) return node;
  return <div className="grp">{<InhRow c={c} ctx={ctx} />}{node}</div>;
}


// Estilos → Mis estilos: tus estilos y, debajo, las versiones que podés ver del elegido (las privadas, marcadas). Elegir
// una la carga para modificarla: al guardar se crea una versión nueva de ese estilo (se puede deshacer).
// En el editor de perfil, las de post llevan la marca "Post" y se cargan convertidas (y al revés en el de posts).
function MyStyles({ ctx }) {
  const { lib, base, profile } = ctx;
  const type = profile ? 'profile' : 'post';
  // al tocar un estilo, su última versión del tipo que se edita (si tiene)
  const lastOf = (x) => (x.versions.filter((v) => v.type === type).pop() || x.versions[x.versions.length - 1]).number;
  if (!lib.styles) return <div className="grp"><p className="hint">Cargando tus estilos…</p></div>;
  if (!lib.styles.length && !profile) return <div className="grp"><p className="empty">Todavía no tenés estilos guardados.</p></div>;
  const cur = base ? base.styleId : null;
  const st = lib.styles.find((x) => x.id === cur);
  return (
    <div className="grp">
      <Row>
        {profile && (
          <button type="button" className="tile" aria-label="Nuevo estilo" aria-pressed={!base ? 'true' : 'false'} onClick={() => ctx.newStyle()}>
            <div className="pv new"><b>+</b><span>Nuevo estilo</span></div>
          </button>
        )}
        {lib.styles.map((x) => {
          const p = clean(x.latest.data);
          return (
            <button key={x.id} type="button" className="tile" aria-label={x.name} aria-pressed={x.id === cur ? 'true' : 'false'} onClick={() => ctx.pickVersion(x.id, lastOf(x))}>
              <div className="pv" style={{
                fontFamily: fontStack(p.font), color: p.text, borderRadius: Math.min(p.radius, 16) + 'px',
                border: p.border ? `${Math.min(p.border, 3)}px ${p.borderStyle} ${p.borderColor}` : '1px solid rgba(127,127,127,.25)',
              }}>
                <div className="bgw"><LayerList list={roots(p, 'post')} s={p} assets={refsOf(x.latest.images)} /></div>
                <b style={{ textShadow: textShadow(p.textFx, p.accent, 22), textTransform: p.upper ? 'uppercase' : 'none' }}>Aa</b>
                <span>{x.name}</span>
              </div>
            </button>
          );
        })}
      </Row>
      {st && (
        <Row className="row vrow">
          {st.versions.slice().reverse().map((v) => (
            <button key={v.id} type="button" className="vchip" aria-pressed={v.number === base.number ? 'true' : 'false'} onClick={() => ctx.pickVersion(st.id, v.number)}>
              v{v.number}{v.name ? ' · ' + v.name : ''}{v.type !== type ? (v.type === 'profile' ? ' · Perfil' : ' · Post') : ''}{v.isPublic ? '' : ' · privada'}
            </button>
          ))}
        </Row>
      )}
      <p className="hint">
        {base
          ? `Modificás ${base.styleName}, v${base.number}: al guardar se crea una versión nueva de este estilo (la v${base.number} no cambia). `
          : 'Estás armando un estilo nuevo. '}
        {st && st.versions.some((v) => v.type !== (profile ? 'profile' : 'post')) ? (profile ? 'Las versiones de post se convierten a perfil. ' : 'Las versiones de perfil se convierten a post. ') : ''}
        Elegí un estilo y una versión para modificarla; se descartan los cambios que hayas hecho (se puede deshacer).
      </p>
    </div>
  );
}

// Tamaño: proporcional a su referencia (se estira con ella) o manteniendo su forma (el alto sigue al ancho).
function Keep({ ctx }) {
  const l = ctx.layer;
  const ref = l.in ? 'el elemento que lo contiene' : l.space === 'feed' ? 'la pantalla' : l.space === 'tabs' ? 'la barra de pestañas' : ctx.profile ? 'la tarjeta' : 'el post';
  return (
    <div className="grp">
      <div className="lbl"><span>Si cambia el alto de {ref}</span></div>
      <div className="seg">
        <button type="button" aria-pressed={!l.keep ? 'true' : 'false'} onClick={() => ctx.setKeep(false)}>Se estira</button>
        <button type="button" aria-pressed={l.keep ? 'true' : 'false'} onClick={() => ctx.setKeep(true)}>Mantiene su forma</button>
      </div>
      <p className="hint">{l.keep
        ? `Su ancho sigue al de ${ref} y su alto sale de su propia proporción: no se estira si ${ref} se alarga o se achica.`
        : `Su ancho y su alto son fracciones de ${ref}: si ${ref} se alarga, se estira con él.`}</p>
    </div>
  );
}

export function Control({ c, ctx }) {
  if (c.when && !c.when(ctx.s, ctx)) return null;
  const P = PROFILE_CONTROLS[c.t];
  if (P) return <P c={c} ctx={ctx} Control={Control} />;
  switch (c.t) {
    case 'hint': return <div className="grp"><p className="hint">{c.text}</p></div>;
    case 'empty': return <div className="grp"><p className="empty">{c.text}</p></div>;
    case 'label': return ctx.desk && c.ph ? null : <div className="grp"><div className="lbl"><span>{c.text}</span></div></div>;
    case 'range': return withInh(c, ctx, <Range c={c} ctx={ctx} />);
    case 'seg': case 'toggles': return <Seg c={c} ctx={ctx} />;
    case 'swatch': return withInh(c, ctx, <Swatch c={c} ctx={ctx} />);
    case 'presets': return <div className="grp"><Presets ctx={ctx} /></div>;
    case 'palettes': return <div className="grp"><Palettes ctx={ctx} /></div>;
    case 'azar': return <Azar ctx={ctx} />;
    case 'fonts': return <div className="grp"><Fonts c={c} ctx={ctx} /></div>;
    case 'tex': return <div className="grp"><TexPicker ctx={ctx} /></div>;
    case 'fx': return <div className="grp"><Fx c={c} ctx={ctx} /></div>;
    case 'shapes': return withInh(c, ctx, <Shapes ctx={ctx} />);
    case 'space': return <Space ctx={ctx} />;
    case 'layerops': return <LayerOps ctx={ctx} />;
    case 'eltext': return <ElText ctx={ctx} />;
    case 'elts': return withInh(c, ctx, <ElTs ctx={ctx} />);
    case 'elimg': return <div className="grp"><button type="button" className="pick" onClick={() => ctx.pickImage('replace')}>Cambiar imagen</button></div>;
    case 'tsname': return <TsName ctx={ctx} />;
    case 'animfx': return <AnimFx ctx={ctx} />;
    case 'animranges': return <AnimRanges ctx={ctx} />;
    case 'animdel': return <AnimDel ctx={ctx} />;
    case 'animfixed': return <AnimFixed ctx={ctx} />;
    case 'galempty': return <GalEmpty ctx={ctx} />;
    case 'keep': return ctx.layer ? <Keep ctx={ctx} /> : null;
    case 'mystyles': return ctx.lib ? <MyStyles ctx={ctx} /> : null;
    case 'galitems': return ctx.gallery ? <GalItems ctx={ctx} /> : null;
    case 'galplace': return ctx.gallery ? <GalPlace ctx={ctx} /> : null;
    case 'galshapes': return <GalShapes ctx={ctx} />;
    case 'galratio': return <div className="grp"><GalRatio ctx={ctx} /></div>;
    default: return null;
  }
}
