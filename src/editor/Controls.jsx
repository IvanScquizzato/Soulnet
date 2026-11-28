// Los controles del panel: deslizador, fila de opciones, fila de colores, etc. Uno solo a la vez por subherramienta.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FONTS, FX, TEX, SWATCHES, HEX, SPACES, fontStack } from '../model/constants.js';
import { ratioOn, bgHex, tsColor, contrastLabel, contrastDot } from '../model/color.js';
import { PRESETS, PALS, palOn, look } from '../model/presets.js';
import { textShadow, texBackground } from '../render/look.js';
import { LayerList } from '../components/Post.jsx';
import { SPACE_LABEL, SPACE_HINT } from './tools.js';

// Fila que se desliza de costado; al aparecer, centra la opción elegida.
function Row({ children, className = 'row' }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const r = ref.current;
    const on = r.querySelector('[aria-pressed=true]');
    r.scrollLeft = on ? on.offsetLeft - (r.clientWidth - on.offsetWidth) / 2 : 0;
  }, []);
  return <div className={className} ref={ref}>{children}</div>;
}

// Un evento nativo 'change' (al soltar el deslizador o cerrar el selector de color) guarda en el historial.
function useNativeChange(ref, fn) {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => {
    const el = ref.current;
    const h = () => f.current();
    el.addEventListener('change', h);
    return () => el.removeEventListener('change', h);
  }, [ref]);
}

export function TsChip({ t, s, pressed, onClick, ...rest }) {
  const font = fontStack(t && t.font !== 'base' ? t.font : s.font);
  const bold = t ? t.bold : s.bold;
  const italic = t ? t.italic : s.italic;
  return (
    <button type="button" className="tsc" aria-pressed={pressed ? 'true' : 'false'} onClick={onClick} {...rest}>
      <i style={{ background: t ? tsColor(t, s) : s.text }} />
      <span style={{ fontFamily: font, fontWeight: bold ? 700 : 400, fontStyle: italic ? 'italic' : 'normal' }}>{t ? t.name : 'Base'}</span>
    </button>
  );
}

function Range({ c, ctx }) {
  const ref = useRef(null);
  useNativeChange(ref, ctx.commit);
  const v = ctx.rd(c, c.k);
  return (
    <div className="grp">
      <div className="lbl"><span>{c.label}</span><output>{c.f(v)}</output></div>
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
  const hideCt = !!(c.bl && ctx.layer && ctx.layer.space !== 'post');
  const key = c.ts ? 'color' : tgt;
  return (
    <div className="grp">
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
      {!hideCt && (
        <div className="ct">
          <i style={{ background: contrastDot(r) }} />
          <span>{`Contraste ${r.toFixed(1)} a 1. ${contrastLabel(r)}`}</span>
        </div>
      )}
      {c.hint && <p className="hint">{c.hint}</p>}
    </div>
  );
}

function Presets({ ctx }) {
  const key = look(ctx.s);
  return (
    <Row>
      {PRESETS.map(([n, p]) => (
        <button key={n} type="button" className="tile" aria-label={n} aria-pressed={look(p) === key ? 'true' : 'false'} onClick={() => ctx.applyPreset(p)}>
          <div className="pv" style={{
            fontFamily: fontStack(p.font), color: p.text, borderRadius: Math.min(p.radius, 16) + 'px',
            border: p.border ? `${Math.min(p.border, 3)}px ${p.borderStyle} ${p.borderColor}` : '1px solid rgba(127,127,127,.25)',
          }}>
            <div className="bgw"><LayerList list={p.layers.filter((l) => l.space === 'post')} s={p} assets={null} /></div>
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
        <button key={n} type="button" className="tile" aria-label={'Paleta ' + n} aria-pressed={palOn(ctx.s, p) ? 'true' : 'false'} onClick={() => ctx.applyPal(p)}>
          <div className="pal"><i>{[p.bg1, p.text, p.accent, p.bg2].map((x, k) => <u key={k} style={{ background: x }} />)}</i>{n}</div>
        </button>
      ))}
    </Row>
  );
}

function Fonts({ c, ctx }) {
  const list = c.ts ? [['base', 'Como Base', 'Hereda', null], ...FONTS] : FONTS;
  const cur = ctx.rd(c, 'font');
  return (
    <Row>
      {list.map(([id, name, role, stack]) => (
        <button key={id} type="button" className="tile" aria-label={name} aria-pressed={cur === id ? 'true' : 'false'}
          onClick={() => (c.ts ? ctx.wr(c, 'font', id, true) : ctx.setFont(id))}>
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

function Space({ ctx }) {
  const l = ctx.layer;
  return (
    <div className="grp">
      <div className="lbl"><span>Dónde va</span></div>
      <div className="seg">
        {SPACES.map((v) => (
          <button key={v} type="button" aria-pressed={l.space === v ? 'true' : 'false'} onClick={() => ctx.setSpace(v)}>{SPACE_LABEL[v]}</button>
        ))}
      </div>
      {l.space === 'around' && (
        <div className="seg" style={{ marginTop: 10 }}>
          <button type="button" aria-pressed={!l.front ? 'true' : 'false'} onClick={() => ctx.setLayer('front', false, true)}>Detrás del post</button>
          <button type="button" aria-pressed={l.front ? 'true' : 'false'} onClick={() => ctx.setLayer('front', true, true)}>Delante del post</button>
        </div>
      )}
      <p className="hint" style={{ marginTop: 8 }}>{l.space === 'around' && l.front ? SPACE_HINT.front : SPACE_HINT[l.space]}</p>
    </div>
  );
}

function LayerOps({ ctx }) {
  const a = ctx.s.layers;
  const i = ctx.editBg;
  const n = a.length;
  return (
    <div className="grp">
      <div className="seg">
        <button type="button" disabled={i === 0 || a[i - 1].space !== a[i].space} onClick={() => ctx.layerOp('back')}>Más atrás</button>
        <button type="button" disabled={i === n - 1 || a[i + 1].space !== a[i].space} onClick={() => ctx.layerOp('front')}>Más adelante</button>
      </div>
      <button type="button" className="danger" disabled={n <= 1} onClick={() => ctx.layerOp('del')}>Eliminar esta capa</button>
      <p className="hint">Dentro de su ubicación, los elementos de más adelante tapan a los de atrás. El fondo va detrás de todo; después, lo de alrededor que va detrás del post; después, el post; y arriba, lo de alrededor que va delante.</p>
    </div>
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
      <div className="lbl"><span>Estilo de texto</span></div>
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
      <p className="hint">Lo aplicás desde la barra que aparece al tocar el texto de tu post. Si lo eliminás, ese texto vuelve a Base.</p>
    </div>
  );
}

export function Control({ c, ctx }) {
  if (c.when && !c.when(ctx.s, ctx)) return null;
  switch (c.t) {
    case 'hint': return <div className="grp"><p className="hint">{c.text}</p></div>;
    case 'empty': return <div className="grp"><p className="empty">{c.text}</p></div>;
    case 'range': return <Range c={c} ctx={ctx} />;
    case 'seg': case 'toggles': return <Seg c={c} ctx={ctx} />;
    case 'swatch': return <Swatch c={c} ctx={ctx} />;
    case 'presets': return <div className="grp"><Presets ctx={ctx} /></div>;
    case 'palettes': return <div className="grp"><Palettes ctx={ctx} /></div>;
    case 'fonts': return <div className="grp"><Fonts c={c} ctx={ctx} /></div>;
    case 'tex': return <div className="grp"><TexPicker ctx={ctx} /></div>;
    case 'fx': return <div className="grp"><Fx c={c} ctx={ctx} /></div>;
    case 'space': return <Space ctx={ctx} />;
    case 'layerops': return <LayerOps ctx={ctx} />;
    case 'eltext': return <ElText ctx={ctx} />;
    case 'elts': return <ElTs ctx={ctx} />;
    case 'elimg': return <div className="grp"><button type="button" className="pick" onClick={() => ctx.pickImage('replace')}>Cambiar imagen</button></div>;
    case 'tsname': return <TsName ctx={ctx} />;
    default: return null;
  }
}
