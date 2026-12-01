// La aplicación: sesión (provisoria), rutas, la hoja de Estilo y la pantalla de creación abierta desde Mis estilos
// (modificar un estilo o crear uno), conectados a la API. Publicar un post o una respuesta es otra cosa: elegir un estilo,
// escribir y publicar (screens/NewPost.jsx); desde ahí, "Nuevo" lleva a crear un estilo y vuelve a escribir.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clean } from '@soulnet/model/clean';
import Editor from '../App.jsx';
import { registerFonts } from '../render/fontreg.js';
import { api, getUserId, setUserId } from './api.js';
import { styleOf } from './convert.js';
import { AppCtx } from './ctx.js';
import { useRoute, go, replace, parse, editorOnTop, pushEditor } from './router.js';
import { clearCache, feedPreview } from './store.js';
import StyleSheet, { versionLabel } from './StyleSheet.jsx';
import SaveSheet, { saveStyleDoc, loadLib, loadVersion } from './SaveSheet.jsx';
import { Loading, ErrorNote } from './ui.jsx';
import { vt } from './vt.js';
import { snapshot } from './viewstate.js';
import Login from './screens/Login.jsx';
import Home from './screens/Home.jsx';
import Thread from './screens/Thread.jsx';
import Profile from './screens/Profile.jsx';
import MyStyles from './screens/MyStyles.jsx';
import NewPost from './screens/NewPost.jsx';

let booted = false;

export default function Root() {
  const route = useRoute();
  const [me, setMe] = useState(null);
  const [boot, setBoot] = useState({ loading: !!getUserId(), error: null });
  const [toastMsg, setToastMsg] = useState(null);
  const [styleFor, setStyleFor] = useState(null);
  // la pantalla de creación abierta desde Mis estilos: { base: versión de la que parte (o null: estilo nuevo), key }
  const [flow, setFlow] = useState(null);
  // guardar: { doc }
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(false);
  const flowKey = useRef(0);
  const after = useRef(null);
  const flowRef = useRef(flow);
  flowRef.current = flow;

  const toast = useCallback((msg) => setToastMsg({ msg, k: Date.now() }), []);
  useEffect(() => {
    if (!toastMsg) return undefined;
    const t = setTimeout(() => setToastMsg(null), 3500);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const loadMe = useCallback(async () => {
    if (!getUserId()) { setBoot({ loading: false, error: null }); return; }
    setBoot({ loading: true, error: null });
    try {
      setMe(await api.me());
      setBoot({ loading: false, error: null });
    } catch (e) {
      if (e.status === 401) { setUserId(null); setBoot({ loading: false, error: null }); } else setBoot({ loading: false, error: e });
    }
  }, []);
  useEffect(() => { loadMe(); }, [loadMe]);
  // el catálogo de fuentes: las agregadas por usuarios se cargan para poder ver el texto que las usa
  useEffect(() => { api.fonts().then(registerFonts).catch(() => {}); }, []);

  // ---------- la pantalla de creación en el historial ----------
  // Mientras está abierta tiene su propia entrada (con la misma dirección): Atrás la cierra sin guardar. Al guardar se
  // saca esa entrada, así Atrás nunca vuelve a un formulario ya completado (vale igual para el Atrás del sistema).
  useEffect(() => {
    // al recargar con el editor abierto, se vuelve a la pantalla de abajo
    if (!booted && editorOnTop()) history.back();
    booted = true;
    const on = () => {
      if (editorOnTop()) return;
      const close = () => { setFlow(null); setSheet(null); };
      if (flowRef.current) vt(close, 'down'); else close();
      const f = after.current;
      after.current = null;
      if (f) f();
    };
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const leave = useCallback((then) => {
    if (editorOnTop()) {
      after.current = then || null;
      history.back();
    } else {
      setFlow(null);
      setSheet(null);
      if (then) then();
    }
  }, []);

  // desde Mis estilos: { base: versión de la que parte (o null: estilo nuevo) }
  const design = useCallback(({ base }) => {
    // la pantalla de creación reemplaza a Mis estilos: al cerrarla, Mis estilos vuelve como estaba
    snapshot();
    pushEditor();
    flowKey.current++;
    setSheet(null);
    const k = flowKey.current;
    vt(() => setFlow({ base: base || null, lib: null, preview: feedPreview(), key: k }), 'up');
    // tus estilos, para elegir en Estilos → Mis estilos qué versión se modifica
    loadLib(base).then((lib) => setFlow((f) => (f && f.key === k ? { ...f, lib } : f))).catch(() => {});
  }, []);

  const saveStyle = async (doc, name, vname) => {
    setBusy(true);
    try {
      const v = await saveStyleDoc({ base: doc.base, doc, name, vname });
      toast(`Se guardó: ${v.styleName}, ${versionLabel(v).replace(/^V/, 'v')}.`);
      // se vuelve a Mis estilos
      leave(() => { if (parse().parts[0] !== 'estilos') replace('/estilos'); });
    } catch (e) {
      toast(e.message || 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  };

  const ctx = useMemo(() => ({
    me, toast, design,
    openStyle: (p) => setStyleFor(p),
    logout: () => { setMe(null); clearCache(); },
  }), [me, toast, design]);

  if (boot.loading) return <div className="scr gpage"><Loading /></div>;
  if (boot.error) return <div className="scr gpage"><div className="gpage-in"><ErrorNote error={boot.error} onRetry={loadMe} /></div></div>;
  if (!me) return <Login onIn={(u) => { setUserId(u.id); clearCache(); loadMe(); go('/'); }} />;

  let screen;
  const [a, b] = route.parts;
  if (a === 'post' && b) screen = <Thread key={b + '|' + (route.query.first || '')} id={b} first={route.query.first || null} />;
  else if (a === 'u' && b) screen = <Profile key={b} username={b} />;
  else if (a === 'estilos') screen = <MyStyles />;
  else if (a === 'nuevo') screen = <NewPost key={route.path + JSON.stringify(route.query)} query={route.query} />;
  else screen = <Home />;

  let editor = null;
  if (flow) {
    const base = flow.base;
    const st = base ? styleOf(base) : { s: clean(null), assets: {} };
    editor = (
      <Editor
        key={flow.key} preview={flow.preview} me={{ name: me.displayName, handle: '@' + me.username, time: 'ahora' }}
        doc={{ s: st.s, assets: st.assets, runs: null, gallery: null, media: {}, base }}
        lib={{ styles: flow.lib, load: loadVersion }}
        primaryLabel="Guardar" busy={busy}
        onPrimary={(doc) => setSheet({ doc })}
        onClose={() => leave()}
      />
    );
  }

  return (
    <AppCtx.Provider value={ctx}>
      {editor || screen}
      {editor && sheet && <SaveSheet base={sheet.doc.base} busy={busy} onSave={(n, vn) => saveStyle(sheet.doc, n, vn)} onClose={() => setSheet(null)} />}
      {!editor && styleFor && <StyleSheet p={styleFor} onClose={() => setStyleFor(null)} />}
      {toastMsg && <div className="gtoast" role="status" key={toastMsg.k}>{toastMsg.msg}</div>}
    </AppCtx.Provider>
  );
}
