// Mis estilos: pestañas Estilos / Fuentes. Cada estilo muestra sus versiones visibles (las públicas y las privadas
// propias), con autor y cantidad de posts. Acciones: Usar en un post, Modificar (abre la pantalla de creación; al
// guardar se crea una versión nueva), Hacer pública (en las privadas propias) y Dejar de tener.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useViewState } from '../viewstate.js';
import { api } from '../api.js';
import { styleOf, handleOf } from '../convert.js';
import { useApp } from '../ctx.js';
import { go } from '../router.js';
import { uploadBlob } from '../upload.js';
import { Seg, BottomNav, StyleTile, Loading, ErrorNote, Sheet, authorLine } from '../ui.jsx';
import { fontFace } from '../fonts.js';

const plural = (n, a, b) => (n === 1 ? `1 ${a}` : `${n} ${b}`);

function StyleCard({ st, me, open, onOpen, onChanged }) {
  const app = useApp();
  const [sel, setSel] = useState(st.versions[st.versions.length - 1].number);
  const [confirm, setConfirm] = useState(false);
  const v = st.versions.find((x) => x.number === sel) || st.versions[st.versions.length - 1];
  const priv = !v.isPublic;
  const mineV = v.author.id === me.id;
  const s = styleOf(st.latest).s;
  const meta = st.originalAuthor.id === me.id ? 'creado por vos' : 'de ' + handleOf(st.originalAuthor);

  const publish = async () => {
    try {
      await api.publishVersion(st.id, v.number);
      app.toast(`La versión ${v.number} ahora es pública.`);
      onChanged();
    } catch (e) { app.toast(e.message); }
  };
  const drop = async () => {
    setConfirm(false);
    try {
      await api.unsaveStyle(st.id);
      app.toast(`Ya no tenés ${st.name}.`);
      onChanged();
    } catch (e) { app.toast(e.message); }
  };
  const modify = async () => {
    try {
      const full = await api.version(st.id, v.number);
      app.design({ base: full, from: 'styles' });
    } catch (e) { app.toast(e.message); }
  };

  if (!open) {
    return (
      <button type="button" className="gcard gstyle" aria-expanded="false" onClick={onOpen}>
        <StyleTile s={s} size={44} />
        <span className="gstyle-t"><b>{st.name}</b><span>{meta} · {plural(st.versions.length, 'versión', 'versiones')}</span></span>
      </button>
    );
  }
  return (
    <section className="gcard gstyle-open" aria-label={st.name}>
      <button type="button" className="gstyle-h" aria-expanded="true" onClick={onOpen}>
        <StyleTile s={s} size={56} />
        <span className="gstyle-t"><b>{st.name}</b><span>{meta} · lo {st.savedCount === 1 ? 'tiene guardado 1 persona' : `tienen guardado ${st.savedCount}`}</span></span>
      </button>
      <div className="gcap">Versiones</div>
      <div className="gvers" role="list">
        {st.versions.slice().reverse().map((x) => {
          const xmeta = !x.isPublic && x.author.id === me.id
            ? 'tuya' + (x.basedOnId ? ' · basada en v' + (st.versions.find((y) => y.id === x.basedOnId)?.number ?? '?') : '')
            : `${authorLine(x.author, me)} · ${plural(x.postCount, 'post', 'posts')}`;
          return (
            <button key={x.id} type="button" role="listitem" className="gver" aria-pressed={x.number === sel ? 'true' : 'false'} onClick={() => setSel(x.number)}>
              <b>v{x.number}</b>
              <span className="gver-t"><span>{x.name || 'Sin nombre'}</span><small>{xmeta}</small></span>
              <span className={'gtag' + (x.isPublic ? '' : ' priv')}>{x.isPublic ? 'Pública' : 'Privada'}</span>
            </button>
          );
        })}
      </div>
      <p className="gp">
        {priv
          ? 'Solo vos ves esta versión. Pasa a ser pública cuando publiques un post con ella o la hagas pública desde acá. Después no vuelve a ser privada.'
          : 'Versión pública: la ve todo el mundo. Modificar abre la pantalla de creación; al guardar se crea una versión nueva, con vos como autor. Esta versión no cambia.'}
      </p>
      <div className="grow2">
        <button type="button" className="gbtn light" onClick={() => go(`/nuevo?style=${st.id}&v=${v.number}`)}>Usar en un post</button>
        <button type="button" className="gbtn" onClick={modify}>Modificar</button>
      </div>
      {priv && mineV && <button type="button" className="gbtn wide" onClick={publish}>Hacer pública</button>}
      <button type="button" className="glink danger" onClick={() => setConfirm(true)}>Dejar de tener este estilo</button>
      {confirm && (
        <Sheet label="Dejar de tener" onClose={() => setConfirm(false)}>
          <h2 className="gh2">¿Dejar de tener {st.name}?</h2>
          <p className="gp">Se quita de Mis estilos. El estilo y sus versiones siguen existiendo, porque hay posts que las usan; lo podés volver a guardar desde uno de ellos.</p>
          <div className="grow2">
            <button type="button" className="gbtn" onClick={() => setConfirm(false)}>Cancelar</button>
            <button type="button" className="gbtn danger" onClick={drop}>Dejar de tener</button>
          </div>
        </Sheet>
      )}
    </section>
  );
}

function Styles({ me }) {
  const app = useApp();
  // al volver: la lista que ya se había cargado (se actualiza por detrás) y qué estilo estaba abierto
  const saved = useViewState(() => ({ myStyles: { list, open } }));
  const back = saved && saved.myStyles;
  const [list, setList] = useState(back ? back.list : null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState(back ? back.open : null);
  const load = useCallback(async () => {
    try { setList(await api.myStyles()); setErr(null); } catch (e) { setErr(e); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (list && list.length && !open) setOpen(list[0].style.id); }, [list, open]);
  if (err) return <ErrorNote error={err} onRetry={load} />;
  if (!list) return <Loading />;
  return (
    <>
      <button type="button" className="gcard gnew" onClick={() => app.design({ base: null, from: 'styles' })}>
        <span className="gnew-i" aria-hidden="true">+</span>
        <span className="gstyle-t"><b>Nuevo estilo</b><span>Abre la pantalla de creación</span></span>
      </button>
      {!list.length && <p className="glabel">Todavía no tenés estilos. Creá uno o guardá el de un post desde su pie (Estilo).</p>}
      {list.map(({ style }) => (
        <StyleCard key={style.id} st={style} me={me} open={open === style.id} onOpen={() => setOpen(open === style.id ? '' : style.id)} onChanged={load} />
      ))}
    </>
  );
}

// Fuentes: el catálogo global y las fuentes guardadas de cada usuario. Se pueden agregar fuentes nuevas.
// TODO(producto): falta definir en CLAUDE.md cómo un estilo usa una fuente agregada (hoy `font` es una lista cerrada).
function Fonts() {
  const app = useApp();
  const [all, setAll] = useState(null);
  const [mine, setMine] = useState(new Set());
  const [err, setErr] = useState(null);
  const [adding, setAdding] = useState(null);
  const load = useCallback(async () => {
    try {
      const [a, m] = await Promise.all([api.fonts(), api.myFonts()]);
      a.forEach(fontFace);
      setAll(a);
      setMine(new Set(m.map((f) => f.id)));
      setErr(null);
    } catch (e) { setErr(e); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const toggle = async (f) => {
    const on = !mine.has(f.id);
    const next = new Set(mine);
    if (on) next.add(f.id); else next.delete(f.id);
    setMine(next);
    try { await (on ? api.saveFont(f.id) : api.unsaveFont(f.id)); } catch (e) { app.toast(e.message); load(); }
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
      app.toast(e2.message);
      setAdding((a) => a && { ...a, busy: false });
    }
  };
  if (err) return <ErrorNote error={err} onRetry={load} />;
  if (!all) return <Loading />;
  return (
    <>
      <p className="gp">Tus fuentes guardadas, aparte de las que usan tus estilos. Las fuentes no tienen versiones.</p>
      <label className="gcard gnew">
        <span className="gnew-i" aria-hidden="true">+</span>
        <span className="gstyle-t"><b>Agregar una fuente</b><span>WOFF2, WOFF, TTF u OTF</span></span>
        <input type="file" accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf" hidden onChange={pick} />
      </label>
      <div className="gfonts" role="list">
        {all.map((f) => (
          <div key={f.id} role="listitem" className="gfont">
            <span className="gfont-t"><b style={{ fontFamily: `'${f.family}', system-ui` }}>{f.name}</b><small>{f.url ? 'Agregada por un usuario' : 'Del catálogo inicial'}</small></span>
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
  // al volver a esta entrada del historial (o al cerrar la pantalla de creación): la pestaña y dónde estaba
  const saved = useViewState(() => ({ myStylesPage: { tab, top: page.current ? page.current.scrollTop : 0 } }));
  const back = saved && saved.myStylesPage;
  const [tab, setTab] = useState(back ? back.tab : 'estilos');
  // lo de adentro ya volvió con lo que tenía, así que se puede volver al mismo lugar enseguida
  useLayoutEffect(() => { if (back && page.current) page.current.scrollTop = back.top; }, []);
  return (
    <div className="scr gpage">
      <div className="gpage-in" ref={page}>
        <div className="gpage-h">
          <h1>Mis estilos</h1>
          <Seg items={[['estilos', 'Estilos'], ['fuentes', 'Fuentes']]} value={tab} onChange={setTab} label="Biblioteca" />
        </div>
        {tab === 'estilos' ? <Styles me={me} /> : <Fonts />}
      </div>
      <BottomNav me={me} at="styles" />
    </div>
  );
}

