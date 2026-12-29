// La aplicación: sesión (useSession.js, Enter.jsx), rutas, la hoja de Estilo y la pantalla de creación abierta desde Mis estilos
// (modificar un estilo o crear uno), conectados a la API. Publicar un post o una respuesta es otra cosa: elegir un estilo,
// escribir y publicar (screens/NewPost.jsx); desde ahí, "Nuevo" lleva a crear un estilo y vuelve a escribir.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { clean } from '@soulnet/model/clean';
import { asType } from '@soulnet/model/profile';
import Editor from '../App.jsx';
import { cleanProfile } from '../editor/tools.js';
import { loadFonts } from '../render/fontreg.js';
import { api } from './api.js';
import { asSample, bioOf, profileUser, styleOf, toPost } from './convert.js';
import { AppCtx } from './ctx.js';
import { NO_SHELL, ShellCtx, useDesk } from './desk.js';
import { ref } from './files.js';
import { forgetUser, returned, takeDraft } from './enter.js';
import { LoginSheet, NameScreen } from './Enter.jsx';
import useSession from './useSession.js';
import { useRoute, go, replace, parse, editorOnTop, pushEditor } from './router.js';
import { cache, clearCache, feedPreview } from './store.js';
import { Backdrop, SideNav, SidePanel } from './Shell.jsx';
import StyleSheet, { versionLabel } from './StyleSheet.jsx';
import SaveSheet, { ProfileSheet, saveStyleDoc, loadLib, loadVersion, nextName, forgetVersions } from './SaveSheet.jsx';
import { ensureFile } from './upload.js';
import { Loading, ErrorNote, Sheet } from './ui.jsx';
import { vt } from './vt.js';
import { markSectionNav, snapshot } from './viewstate.js';
import Home from './screens/Home.jsx';
import Thread from './screens/Thread.jsx';
import Profile from './screens/Profile.jsx';
import MyStyles from './screens/MyStyles.jsx';
import NewPost from './screens/NewPost.jsx';
import Search from '../search/Search.jsx';
import { startSearch } from '../search/state.js';

let booted = false;

export default function Root() {
  const route = useRoute();
  const [toastMsg, setToastMsg] = useState(null);
  const [styleFor, setStyleFor] = useState(null);
  // la pantalla de creación abierta desde Mis estilos: { base: versión de la que parte (o null: estilo nuevo), type, key }
  // Con type 'profile' es el editor de perfil: lleva además user (tu perfil) y put (si se abrió con "Editar perfil": al
  // guardar, la versión queda puesta en el perfil).
  const [flow, setFlow] = useState(null);
  // guardar: { doc }
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(false);
  const flowKey = useRef(0);
  const after = useRef(null);
  const flowRef = useRef(flow);
  flowRef.current = flow;
  // el editor de perfil dice si hay cambios sin guardar: al cerrarlo (o con Atrás) se pregunta antes de descartarlos
  const guard = useRef(null);
  const leaving = useRef(false);
  const [ask, setAsk] = useState(false);
  // poner una versión de perfil privada, que pasa a ser pública: se avisa antes
  const [putAsk, setPutAsk] = useState(null);
  const [profTick, setProfTick] = useState(0); // sube cuando cambió tu perfil (cache.profile)

  const toast = useCallback((msg) => setToastMsg({ msg, k: Date.now() }), []);
  useEffect(() => {
    if (!toastMsg) return undefined;
    const t = setTimeout(() => setToastMsg(null), 3500);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // ---------- la sesión ----------
  // lo que se quería hacer y hace la pantalla que se ve (useSession.js): 'reply', 'following', 'filter' o 'publish'
  const [intent, setIntent] = useState(null);
  // el post que se estaba escribiendo al salir a la página de Google o Apple (undefined: se está leyendo; null: ninguno)
  const [draft, setDraft] = useState(returned && returned.action.do === 'publish' ? undefined : null);
  useEffect(() => { if (draft === undefined) takeDraft().then(setDraft, () => setDraft(null)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // hace la acción que abrió la hoja para entrar
  const runAction = async (a, user) => {
    const at = parse();
    switch (a.do) {
      case 'like': await api.like(a.id); break;
      case 'follow': if (a.username !== user.username) await api.follow(a.username); break;
      case 'saveStyle': await api.saveStyle(a.id, a.post); break;
      case 'retry': await a.run(); break;
      case 'quote': go('/nuevo?quote=' + encodeURIComponent(a.id)); break;
      case 'new': go('/nuevo'); break;
      case 'styles': if (at.parts[0] !== 'estilos') { markSectionNav(); go('/estilos'); } break;
      case 'profile': if (at.path !== '/u/' + user.username) { markSectionNav(); go('/u/' + user.username); } break;
      case 'reply':
        setIntent({ ...a });
        if (!(at.parts[0] === 'post' && at.parts[1] === a.id)) go('/post/' + encodeURIComponent(a.id));
        break;
      case 'following': cache.homeTab = 'sig'; setIntent(a); break;
      case 'filter':
        if (at.parts[0] === 'buscar') setIntent({ ...a }); else startSearch(a.p);
        break;
      case 'publish': setIntent({ ...a }); break;
      default: // 'enter' y 'stay': quedarse donde se estaba
    }
  };
  const session = useSession({ toast, onEnter: runAction });
  const { me, last, epoch, bootError, loadMe, gate, fail, signOut, resumed, enter } = session;
  // si la sesión vence, la pantalla de ese usuario que se está viendo sigue en su lugar
  const who = me || last.current;

  // al irse de donde se estaba escribiendo (o si no había nada guardado), ya no hay nada que retomar
  useEffect(() => {
    const [a, b] = route.parts;
    if (draft && (draft.replyTo ? !(a === 'post' && b === draft.replyTo) : a !== 'nuevo')) setDraft(null);
    if (draft === null) resumed();
  }, [route, draft, resumed]);

  const logout = useCallback(async (all) => {
    try { await signOut(all); } catch (e) { toast(e.message); return; }
    // se olvida todo al llegar a Inicio: al irse de la vista, el historial guarda cómo estaba (viewstate.js)
    if (parse().path === '/') forgetUser();
    else {
      window.addEventListener('hashchange', () => { forgetUser(); }, { once: true });
      go('/');
    }
  }, [signOut, toast]);

  // Mis estilos y Nuevo post sin cuenta (por ejemplo, abriendo la dirección): se va a Inicio y se pide entrar ahí
  const section = route.parts[0] || '';
  const blocked = me === null && !who && !draft && draft !== undefined && (section === 'estilos' || section === 'nuevo');
  const want = useRef(null);
  const asked = useRef(false); // la hoja ya se mostró acá (se volvió de Google o Apple sin entrar)
  useEffect(() => {
    if (blocked) {
      if (enter.ui) { asked.current = true; return; }
      if (!asked.current) want.current = section === 'estilos' ? { do: 'styles' } : route.query.quote ? { do: 'quote', id: route.query.quote } : { do: 'new' };
      replace('/');
      return;
    }
    asked.current = false;
    const w = want.current;
    want.current = null;
    if (w) gate(w);
  }, [blocked, section, route, gate, enter.ui]);
  // el catálogo de fuentes: las agregadas por usuarios se cargan para poder ver el texto que las usa
  useEffect(() => { loadFonts().catch(() => {}); }, []);

  // ---------- la pantalla de creación en el historial ----------
  // Mientras está abierta tiene su propia entrada (con la misma dirección): Atrás la cierra sin guardar. Al guardar se
  // saca esa entrada, así Atrás nunca vuelve a un formulario ya completado (vale igual para el Atrás del sistema).
  useEffect(() => {
    // al recargar con el editor abierto, se vuelve a la pantalla de abajo
    if (!booted && editorOnTop()) history.back();
    booted = true;
    const on = () => {
      if (editorOnTop()) return;
      const f0 = flowRef.current;
      if (f0 && f0.type === 'profile' && !leaving.current && guard.current && guard.current()) {
        pushEditor();
        setSheet(null);
        setAsk(true);
        return;
      }
      leaving.current = false;
      guard.current = null;
      const close = () => { setFlow(null); setSheet(null); setAsk(false); };
      if (flowRef.current) vt(close, 'down', { flat: true }); else close();
      const f = after.current;
      after.current = null;
      if (f) f();
    };
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const leave = useCallback((then) => {
    if (editorOnTop()) {
      leaving.current = true;
      after.current = then || null;
      history.back();
    } else {
      setFlow(null);
      setSheet(null);
      if (then) then();
    }
  }, []);

  // desde Mis estilos: { base: versión de la que parte (o null: estilo nuevo), type: 'post' o 'profile' (convertida, si hace
  // falta) }. En un perfil, además user, posts y put.
  const design = useCallback(({ base, type = 'post', user = null, posts = null, put = false }) => {
    // la pantalla de creación reemplaza a Mis estilos (o al perfil): al cerrarla, vuelve como estaba
    snapshot();
    pushEditor();
    flowKey.current++;
    setSheet(null);
    const k = flowKey.current;
    const preview = type === 'profile' ? [null, ...posts.filter((p) => !p.deleted).slice(0, 4).map(asSample)] : feedPreview();
    vt(() => setFlow({ base: base || null, type, user, put, lib: null, preview, key: k }), 'up', { flat: true });
  }, []);
  // tus estilos, para elegir en Estilos → Mis estilos qué versión se modifica. Se piden con la pantalla ya abierta: si
  // llegaran antes (la transición la abre un cuadro después), no tendrían dónde ir
  const flowId = flow ? flow.key : 0;
  useEffect(() => {
    if (!flowId) return;
    loadLib(flow.base).then((lib) => setFlow((f) => (f && f.key === flowId ? { ...f, lib } : f))).catch(() => {});
  }, [flowId]); // eslint-disable-line react-hooks/exhaustive-deps

  // el editor de perfil: tu perfil y tus primeros posts (los que ya se vieron, o se piden)
  const opening = useRef(false);
  const openProfile = useCallback(async (f) => {
    if (opening.current) return;
    opening.current = true;
    const username = last.current.username;
    try {
      const [user, posts] = await Promise.all([f.user || api.user(username), f.posts || api.userPosts(username).then((r) => r.items.map(toPost))]);
      let { base } = f;
      if (f.put) {
        // con la versión puesta o, si no hay ninguna, con la última de post con la que se publicó (convertida)
        const v = user.look || (posts.find((p) => !p.deleted && p.version) || {}).version;
        base = v ? await loadVersion(v.styleId, v.number) : null;
      }
      design({ base, type: 'profile', user, posts, put: !!f.put });
    } catch (e) { fail(e, { do: 'profile' }); } finally { opening.current = false; }
  }, [design, fail, last]);
  // "Editar perfil": { user, posts } si ya se cargaron
  const editProfile = useCallback((x = {}) => openProfile({ ...x, put: true }), [openProfile]);
  // Mis estilos → Modificar (una de perfil) y Crear versión de perfil: otra versión, sin ponerla en el perfil
  const designProfile = useCallback(({ base }) => openProfile({ base }), [openProfile]);

  // ---------- tu perfil ----------
  const myProfile = useCallback(async (u) => {
    cache.profile = u;
    clearCache(true); // la feed guardada tiene tu nombre y tu foto de antes
    setProfTick((n) => n + 1);
    await loadMe(true).catch(() => {});
  }, [loadMe]);

  // Guardar en "Editar perfil": el contenido que cambió y, si cambió el estilo, una versión nueva (que queda puesta). Si se
  // eligió una versión de perfil que ya existe y no se tocó, se pone esa.
  const saveProfile = async (doc, name, vname) => {
    const { user } = flowRef.current;
    setBusy(true);
    try {
      const b = {};
      if (!doc.same) {
        // (si algo falla después, al reintentar no se crea otra)
        doc.made = doc.made || await saveStyleDoc({ base: doc.base, doc, name, vname });
        b.profileVersionId = doc.made.id;
      } else if (!user.look || user.look.id !== doc.base.id) b.profileVersionId = doc.base.id;
      if (doc.name !== user.displayName) b.displayName = doc.name;
      if (JSON.stringify(doc.runs) !== JSON.stringify(bioOf(user))) b.bio = doc.runs;
      if (doc.photo !== ref(user.avatar)) b.avatarId = doc.photo ? await ensureFile('image', doc.photo) : null;
      if (Object.keys(b).length) await myProfile(await api.updateMe(b));
      forgetVersions(); // la que se puso pasa a ser pública
      toast('Se guardó tu perfil.');
      const to = '/u/' + user.username;
      leave(() => { if (parse().path !== to) go(to); });
    } catch (e) {
      fail(e, { do: 'retry', why: 'guardar tu perfil', run: () => saveProfile(doc, name, vname) });
    } finally {
      setBusy(false);
    }
  };
  const onProfileSave = (doc) => {
    // una versión nueva pide su nombre; una que existe y es privada avisa que pasa a ser pública
    if (!doc.same || !doc.base.isPublic) setSheet({ doc });
    else saveProfile(doc);
  };

  // "Usar en mi perfil" (Mis estilos y la hoja de Estilo): pone una versión de perfil que ya existe
  const putVersion = useCallback(async (v) => {
    setPutAsk(null);
    try {
      const u = await api.updateMe({ profileVersionId: v.id });
      forgetVersions();
      await myProfile(u);
      setStyleFor(null);
      toast(`Tu perfil ahora usa ${v.styleName} · v${v.number}.`);
      const to = '/u/' + u.username;
      if (parse().path !== to) { markSectionNav(); go(to); }
    } catch (e) { fail(e, { do: 'retry', why: 'cambiar tu perfil', run: () => putVersion(v) }); }
  }, [fail, myProfile, toast]);
  const useInProfile = useCallback((v) => {
    if (!gate({ do: 'retry', why: 'cambiar tu perfil', run: () => putVersion(v) })) return;
    if (v.isPublic) putVersion(v); else setPutAsk(v);
  }, [gate, putVersion]);

  const saveStyle = async (doc, name, vname) => {
    setBusy(true);
    try {
      const v = await saveStyleDoc({ base: doc.base, doc, name, vname });
      toast(`Se guardó: ${v.styleName}, ${versionLabel(v).replace(/^V/, 'v')}.`);
      // se vuelve a Mis estilos
      leave(() => { if (parse().parts[0] !== 'estilos') replace('/estilos'); });
    } catch (e) {
      // si la sesión venció, se guarda al volver a entrar
      fail(e, { do: 'retry', why: 'guardar este estilo', run: () => saveStyle(doc, name, vname) });
    } finally {
      setBusy(false);
    }
  };

  const ctx = useMemo(() => ({
    me, epoch, loadMe, gate, fail, resumed, logout, intent, setIntent, draft, setDraft, toast, design, editProfile, designProfile, useInProfile, profTick,
    openStyle: (p) => setStyleFor(p),
    // abre Buscar ya armado, como una búsqueda nueva (docs/busqueda.md, "Otras entradas")
    search: (p) => { setStyleFor(null); startSearch(p); },
  }), [me, epoch, loadMe, gate, fail, resumed, logout, intent, draft, toast, design, editProfile, designProfile, useInProfile, profTick]);

  // ---------- escritorio: los menús a los costados (Shell.jsx) ----------
  // Nuevo post y la pantalla de creación se abren sin ellos.
  const { on: desk } = useDesk();
  const [topEl, setTop] = useState(null);
  const [bodyEl, setBody] = useState(null);
  const shellOn = desk && !flow && section !== 'nuevo';
  const shell = useMemo(() => (shellOn ? { on: true, top: topEl, body: bodyEl } : NO_SHELL), [shellOn, topEl, bodyEl]);
  // la hoja de Estilo del panel no tapa lo demás: al cambiar de vista, se cierra
  useLayoutEffect(() => { if (desk) setStyleFor(null); }, [route.vk]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = section === '' ? 'home' : section === 'buscar' ? 'search' : section === 'estilos' ? 'styles' : section === 'u' && me && route.parts[1] === me.username ? 'me' : null;

  let screen;
  const [a, b] = route.parts;
  // Mis estilos y Nuevo post necesitan saber quién sos; lo demás se abre sin esperar
  const waitMe = bootError
    ? <div className="scr gpage"><div className="gpage-in"><div className="gpage-c"><ErrorNote error={bootError} onRetry={() => loadMe().catch(() => {})} /></div></div></div>
    : <div className="scr gpage"><Loading /></div>;
  if (a === 'post' && b) screen = <Thread key={b + '|' + (route.query.first || '')} id={b} first={route.query.first || null} />;
  else if (a === 'u' && b) screen = <Profile key={b} username={b} />;
  else if (a === 'buscar') screen = <Search key={route.vk} query={route.query} />;
  else if (a === 'estilos') screen = who ? <MyStyles /> : waitMe;
  else if (a === 'nuevo') {
    screen = !who && !draft ? waitMe : (
      <>
        {desk ? <Backdrop /> : null}
        <NewPost key={route.path + JSON.stringify(route.query)} query={route.query} />
      </>
    );
  } else screen = <Home />;

  let editor = null;
  if (flow) {
    const base = flow.base;
    const prof = flow.type === 'profile';
    const st0 = base ? styleOf(base) : { s: prof ? cleanProfile() : clean(null), assets: {} };
    const st = { ...st0, s: asType(st0.s, flow.type) };
    editor = prof ? (
      <Editor
        key={flow.key} preview={flow.preview} guard={guard}
        doc={{ s: st.s, assets: st.assets, runs: bioOf(flow.user), base, edit: flow.put, user: { ...profileUser(flow.user), username: flow.user.username } }}
        lib={{ styles: flow.lib, load: loadVersion }}
        primaryLabel="Guardar" busy={busy}
        onPrimary={flow.put ? onProfileSave : (doc) => setSheet({ doc })}
        onClose={() => { if (guard.current && guard.current()) setAsk(true); else leave(); }}
      />
    ) : (
      <Editor
        key={flow.key} preview={flow.preview} me={{ name: who.displayName, handle: '@' + who.username, time: 'ahora', avatar: ref(who.avatar) }}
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
      <ShellCtx.Provider value={shell}>
        {shellOn && <SideNav me={me} at={at} />}
        {editor || screen}
        {shellOn && (
          <SidePanel setTop={setTop} setBody={setBody}>
            {styleFor && <StyleSheet key={(styleFor.id || '') + (styleFor.version && styleFor.version.id)} p={styleFor} onClose={() => setStyleFor(null)} inPanel />}
          </SidePanel>
        )}
      </ShellCtx.Provider>
      {editor && sheet && (flow.put
        ? <ProfileSheet doc={sheet.doc} initial={nextName(flow.lib)} busy={busy} onSave={(n, vn) => saveProfile(sheet.doc, n, vn)} onClose={() => setSheet(null)} />
        : <SaveSheet base={sheet.doc.base} type={flow.type} initial={flow.type === 'profile' ? nextName(flow.lib) : ''} busy={busy} onSave={(n, vn) => saveStyle(sheet.doc, n, vn)} onClose={() => setSheet(null)} />
      )}
      {editor && ask && (
        <Sheet label="Descartar los cambios" onClose={() => setAsk(false)}>
          <h2 className="gh2">¿Descartar los cambios?</h2>
          <p className="gp">{flow.put ? 'Tu perfil queda como estaba.' : 'La versión nueva no se guarda.'}</p>
          <div className="grow2">
            <button type="button" className="gbtn danger" onClick={() => { setAsk(false); leave(); }}>Descartar</button>
            <button type="button" className="gbtn light" autoFocus onClick={() => setAsk(false)}>Seguir editando</button>
          </div>
        </Sheet>
      )}
      {!editor && !shellOn && styleFor && <StyleSheet p={styleFor} onClose={() => setStyleFor(null)} />}
      {putAsk && (
        <Sheet label="Usar en mi perfil" onClose={() => setPutAsk(null)}>
          <h2 className="gh2">¿Usar {putAsk.styleName} · v{putAsk.number} en tu perfil?</h2>
          <p className="gp">Esta versión es privada: al ponerla en tu perfil pasa a ser pública y ya no vuelve atrás.</p>
          <div className="grow2">
            <button type="button" className="gbtn" onClick={() => setPutAsk(null)}>Cancelar</button>
            <button type="button" className="gbtn light" onClick={() => putVersion(putAsk)}>Usar en mi perfil</button>
          </div>
        </Sheet>
      )}
      {enter.ui && (enter.ui.kind === 'name' ? <NameScreen key={enter.ui.n} enter={enter} /> : <LoginSheet key={enter.ui.n} enter={enter} />)}
      {toastMsg && <div className="gtoast" role="status" key={toastMsg.k}>{toastMsg.msg}</div>}
    </AppCtx.Provider>
  );
}
