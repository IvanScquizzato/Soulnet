// Mis estilos: pestañas Estilos / Fuentes.
// Estilos: arriba, una fila que empieza con "+" para crear un estilo nuevo (abre la pantalla de creación) y sigue con
// tus estilos (se desliza de costado). Debajo, en un recuadro, el estilo elegido como en la hoja de Estilo
// (StyleShow.jsx): su muestra, nombre, autor, cuántos lo tienen guardado y cuántos posts lo usan, un post de ejemplo con
// la versión elegida y sus versiones. Abajo, dos botones: Usar en un post (en una versión de perfil, Usar en mi perfil) y
// Dejar de tener. Y, para el perfil (docs/editor-de-perfil.md): Crear versión de perfil en las de post; Modificar y Crear
// versión de post en las de perfil. Y Ver posts con este estilo, que los busca (docs/busqueda.md, "Otras entradas").
// TODO(producto): pedido del usuario, todavía no está en CLAUDE.md (que describe Mis estilos con la lista de versiones
// y las acciones Usar en un post, Modificar, Hacer pública y Dejar de tener).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useViewState } from '../viewstate.js';
import { api, authCode } from '../api.js';
import { styleOf } from '../convert.js';
import { useApp } from '../ctx.js';
import { useShell } from '../desk.js';
import { go } from '../router.js';
import { uploadBlob } from '../upload.js';
import { StyleShow } from '../StyleShow.jsx';
import { loadVersion } from '../SaveSheet.jsx';
import { Seg, TopBar, BottomNav, StyleTile, Loading, ErrorNote, Sheet, I } from '../ui.jsx';
import { fontStack } from '@soulnet/model/constants';
import { registerFonts } from '../../render/fontreg.js';
import { learnStyle } from '../../search/names.js';

// si la sesión venció: al volver a entrar se sigue acá (y lo que no se llegó a ver se pide de nuevo); si no, a Inicio
const STAY = { do: 'stay', why: 'tener tus estilos' };
const STAY_OR_HOME = { ...STAY, onCancel: () => go('/') };

function Styles() {
  const app = useApp();
  const { fail } = app;
  // al volver: la lista que ya se había cargado (se actualiza por detrás), qué estilo y qué versión estaban elegidos
  const saved = useViewState(() => ({ myStyles: { list, open, sel } }));
  const back = saved && saved.myStyles;
  const [list, setList] = useState(back ? back.list : null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState(back ? back.open : null);
  const [sel, setSel] = useState(back ? back.sel : null);
  const [confirm, setConfirm] = useState(false);
  const load = useCallback(async () => {
    try { setList(await api.myStyles()); setErr(null); } catch (e) { if (authCode(e)) fail(e, STAY_OR_HOME); else setErr(e); }
  }, [fail]);
  useEffect(() => { load(); }, [load, app.epoch]);
  // la muestra de cada estilo (con los datos de su última versión)
  const tiles = useMemo(() => new Map((list || []).map(({ style: x }) => [x.id, styleOf(x.latest).s])), [list]);

  if (err) return <ErrorNote error={err} onRetry={load} />;
  if (!list) return <Loading />;
  const st = (list.find((x) => x.style.id === open) || list[0] || {}).style || null;
  // la versión elegida; si no hay (o ya no se ve), la última
  const n = st && (st.versions.some((x) => x.number === sel) ? sel : st.latest.number);
  const pick = (id) => { setOpen(id); setSel(null); };
  const ver = st && st.versions.find((x) => x.number === n);
  const isProf = !!ver && ver.type === 'profile';
  // la pantalla de creación de ese tipo, con la versión elegida (convertida, si es del otro)
  const create = async (type) => {
    try {
      const base = await loadVersion(st.id, n);
      if (type === 'profile') await app.designProfile({ base }); else app.design({ base });
    } catch (e) { fail(e, STAY); }
  };

  const drop = async () => {
    setConfirm(false);
    try {
      await api.unsaveStyle(st.id);
      app.toast(`Ya no tenés ${st.name}.`);
      setOpen(null);
      setSel(null);
      load();
    } catch (e) { fail(e, STAY); }
  };

  return (
    <>
      <div className="nprow gsrow" role="list" aria-label="Tus estilos">
        <button type="button" role="listitem" className="nptile" aria-label="Crear un estilo nuevo" onClick={() => app.design({ base: null, from: 'styles' })}>
          <span className="stile new" aria-hidden="true" style={{ width: 72, height: 72 }}>{I.plus}</span>
          <span>Nuevo</span>
        </button>
        {list.map(({ style: x }) => (
          <button key={x.id} type="button" role="listitem" className="nptile" aria-pressed={st && st.id === x.id ? 'true' : 'false'} onClick={() => pick(x.id)}>
            <StyleTile s={tiles.get(x.id)} size={72} ring={st && st.id === x.id} />
            <span>{x.name}</span>
          </button>
        ))}
      </div>
      {!list.length && <p className="gp">Todavía no tenés estilos. Tocá "+" para crear uno, o guardá el de un post desde su pie (Estilo).</p>}
      {st && (
        <section className="gcard gsview" aria-label={st.name}>
          <StyleShow key={st.id} st={st} styleId={st.id} tile={tiles.get(st.id)} sel={n} onSel={setSel} seed={null} />
          <div className="grow2">
            {isProf
              ? <button type="button" className="gbtn light" onClick={() => app.useInProfile(ver)}>Usar en mi perfil</button>
              : <button type="button" className="gbtn light" onClick={() => go(`/nuevo?style=${st.id}&v=${n}`)}>Usar en un post</button>}
            <button type="button" className="gbtn" onClick={() => setConfirm(true)}>Dejar de tener</button>
          </div>
          <div className="grow2">
            {isProf && <button type="button" className="gbtn" onClick={() => create('profile')}>Modificar</button>}
            <button type="button" className="gbtn" onClick={() => create(isProf ? 'post' : 'profile')}>{isProf ? 'Crear versión de post' : 'Crear versión de perfil'}</button>
          </div>
          <button type="button" className="gbtn" onClick={() => { learnStyle(st.id, st.name); app.search({ tab: 'posts', estilo: st.id }); }}>Ver posts con este estilo</button>
        </section>
      )}
      {confirm && st && (
        <Sheet label="Dejar de tener" onClose={() => setConfirm(false)}>
          <h2 className="gh2">¿Dejar de tener {st.name}?</h2>
          <p className="gp">Se quita de Mis estilos. El estilo y sus versiones siguen existiendo, porque hay posts que las usan; lo podés volver a guardar desde uno de ellos.</p>
          <div className="grow2">
            <button type="button" className="gbtn" onClick={() => setConfirm(false)}>Cancelar</button>
            <button type="button" className="gbtn danger" onClick={drop}>Dejar de tener</button>
          </div>
        </Sheet>
      )}
    </>
  );
}

// Fuentes: el catálogo global y las fuentes guardadas de cada usuario, que se pueden usar en los estilos y al escribir. Se
// pueden agregar fuentes nuevas.
function Fonts() {
  const app = useApp();
  const { fail } = app;
  const [all, setAll] = useState(null);
  const [mine, setMine] = useState(new Set());
  const [err, setErr] = useState(null);
  const [adding, setAdding] = useState(null);
  const load = useCallback(async () => {
    try {
      const [a, m] = await Promise.all([api.fonts(), api.myFonts()]);
      registerFonts(a);
      setAll(a);
      setMine(new Set(m.map((f) => f.id)));
      setErr(null);
    } catch (e) { if (authCode(e)) fail(e, STAY_OR_HOME); else setErr(e); }
  }, [fail]);
  useEffect(() => { load(); }, [load, app.epoch]);
  const toggle = async (f) => {
    const on = !mine.has(f.id);
    const next = new Set(mine);
    if (on) next.add(f.id); else next.delete(f.id);
    setMine(next);
    try { await (on ? api.saveFont(f.id) : api.unsaveFont(f.id)); } catch (e) { if (!fail(e, STAY)) load(); }
  };
  const pick = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const base = file.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 40) || 'Fuente';
    setAdding({ file, name: base, busy: false });
  };
  const add = async () => {
    setAdding((a) => ({ ...a, busy: true }));
    try {
      const ext = adding.file.name.split('.').pop().toLowerCase();
      const type = adding.file.type || { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' }[ext];
      const fileId = await uploadBlob('font', new Blob([adding.file], { type }));
      const family = adding.name.replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 60) || 'Fuente';
      await api.createFont({ name: adding.name.slice(0, 40), family, fileId });
      setAdding(null);
      app.toast('Se agregó la fuente.');
      load();
    } catch (e2) {
      fail(e2, STAY);
      setAdding((a) => a && { ...a, busy: false });
    }
  };
  if (err) return <ErrorNote error={err} onRetry={load} />;
  if (!all) return <Loading />;
  return (
    <>
      <p className="gp">Las que guardás aparecen al elegir una tipografía en tus estilos y al escribir un post. Las fuentes no tienen versiones.</p>
      <label className="gcard gnew">
        <span className="gnew-i" aria-hidden="true">+</span>
        <span className="gstyle-t"><b>Agregar una fuente</b><span>WOFF2, WOFF, TTF u OTF</span></span>
        <input type="file" accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf" hidden onChange={pick} />
      </label>
      <div className="gfonts" role="list">
        {all.map((f) => (
          <div key={f.id} role="listitem" className="gfont">
            <span className="gfont-t"><b style={{ fontFamily: fontStack(f.id) }}>{f.name}</b><small>{f.file ? 'Agregada por un usuario' : 'Del catálogo inicial'}</small></span>
            <button type="button" className={'gbtn sm' + (mine.has(f.id) ? ' on' : '')} aria-pressed={mine.has(f.id) ? 'true' : 'false'} onClick={() => toggle(f)}>
              {mine.has(f.id) ? 'Guardada' : 'Guardar'}
            </button>
          </div>
        ))}
      </div>
      {adding && (
        <Sheet label="Agregar una fuente" onClose={() => !adding.busy && setAdding(null)}>
          <h2 className="gh2">Agregar una fuente</h2>
          <label className="gfield"><span>Nombre</span>
            <input value={adding.name} maxLength={40} onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
          </label>
          <p className="gsmall">Se sube {adding.file.name} al catálogo y queda en tus fuentes guardadas. No se registra quién la agregó.</p>
          <div className="grow2">
            <button type="button" className="gbtn" disabled={adding.busy} onClick={() => setAdding(null)}>Cancelar</button>
            <button type="button" className="gbtn light" disabled={adding.busy || !adding.name.trim()} onClick={add}>{adding.busy ? 'Subiendo…' : 'Agregar'}</button>
          </div>
        </Sheet>
      )}
    </>
  );
}

export default function MyStyles() {
  const { me } = useApp();
  const page = useRef(null);
  const { on: wide } = useShell();
  // al volver a esta entrada del historial (o al cerrar la pantalla de creación): la pestaña y dónde estaba
  const saved = useViewState(() => ({ myStylesPage: { tab, top: page.current ? page.current.scrollTop : 0 } }));
  const back = saved && saved.myStylesPage;
  const [tab, setTab] = useState(back ? back.tab : 'estilos');
  // lo de adentro ya volvió con lo que tenía, así que se puede volver al mismo lugar enseguida
  useLayoutEffect(() => { if (back && page.current) page.current.scrollTop = back.top; }, []);
  const tabs = <Seg items={[['estilos', 'Estilos'], ['fuentes', 'Fuentes']]} value={tab} onChange={setTab} label="Biblioteca" />;
  return (
    <div className="scr gpage">
      <div className="gpage-in" ref={page}>
        <div className="gpage-c">
          <div className="gpage-h">
            <h1>Mis estilos</h1>
            {!wide && tabs}
          </div>
          {tab === 'estilos' ? <Styles /> : <Fonts />}
        </div>
      </div>
      {wide && <TopBar>{tabs}</TopBar>}
      <BottomNav me={me} at="styles" />
    </div>
  );
}
