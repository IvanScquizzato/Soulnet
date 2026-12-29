// Perfil: avatar, nombre visible, @usuario, bio, fecha de alta, seguidores y seguidos, y Seguir.
// Pestañas Posts / Respuestas / Estilos / Me gusta. Con una versión de perfil, la tarjeta y las pestañas se ven con ella
// (components/Profile.jsx) y arriba de todo se ve su Fondo; sin ninguna, son de vidrio oscuro y el fondo es el del post
// centrado. En el perfil propio, en lugar de Seguir va Editar perfil (docs/editor-de-perfil.md).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { vt } from '../vt.js';
import FeedView from '../FeedView.jsx';
import { api } from '../api.js';
import { toPost, handleOf, joinedAt, fmtCount, styleOf, bioOf, profileUser } from '../convert.js';
import { Runs } from '../../components/Post.jsx';
import { PROFILE_TABS as TABS, ProfileHead } from '../../components/Profile.jsx';
import { cache } from '../store.js';
import { loadVersion } from '../SaveSheet.jsx';
import { useApp, usePostList } from '../ctx.js';
import { StyleCard, useSeen } from '../Shell.jsx';
import { useViewState } from '../viewstate.js';
import { TopBar, BackBtn, EnterPill, Sheet, Seg, BottomNav, Avatar, I, MoreMenu, StyleTile, feedItems, replyItems, Loading, ErrorNote, authorLine } from '../ui.jsx';

const PLAIN = { textStyles: [] }; // sin versión de perfil, la bio va entera en la fuente de la aplicación
const LOAD = { posts: api.userPosts, resp: api.userReplies, megusta: api.userLikes };

export default function Profile({ username }) {
  const app = useApp();
  const { me } = app;
  const fv = useRef(null);
  const center = useSeen(); // el post que está al centro, o 'profile'
  // al volver a esta entrada del historial: el perfil, la pestaña, lo que ya se había cargado y dónde estaba
  // (viewstate.js); se actualiza por detrás
  const saved = useViewState(() => ({ prof: { username, user, tab, posts, styles, list, at: fv.current && fv.current.snap() } }));
  const back = saved && saved.prof && saved.prof.username === username ? saved.prof : null;
  // la pestaña que volvió con sus datos (mientras no se cambie de pestaña, no se vacía)
  const restoredTab = useRef(back ? back.tab : null);
  const at = useRef(back && !cache.profile ? back.at : null); // (recién guardado, desde arriba de todo)
  const [user, setUser] = useState(() => {
    // recién guardado en el editor de perfil: ya se ve como quedó
    const u = cache.profile;
    return u && u.username === username ? u : back ? back.user : null;
  });
  const [err, setErr] = useState(null);
  const [tab, setTab] = useState(back ? back.tab : 'posts');
  const tabFrom = useRef(null); // desde qué pestaña se desliza el indicador
  const pickTab = (t) => {
    const ix = (x) => TABS.findIndex(([id]) => id === x);
    // solo se desliza lo de abajo: la tarjeta del perfil y las pestañas quedan quietas
    if (t === tab) return;
    // la otra pestaña tiene otra lista, pero la vista se queda en el mismo lugar: la tarjeta y las pestañas no se mueven
    const st = fv.current && fv.current.stage();
    at.current = st ? { top: st.scrollTop, key: null, off: 0 } : null;
    tabFrom.current = tab;
    vt(() => setTab(t), ix(t) > ix(tab) ? 'fwd' : 'back', { cls: 'vt-tabs' });
  };
  const [posts, setPosts, act] = usePostList(back ? back.posts : []);
  const [styles, setStyles] = useState(back ? back.styles : null);
  const [list, setList] = useState(back && !back.list.error ? back.list : { loading: true, error: null, next: null });
  const [menu, setMenu] = useState(false);
  const busy = useRef(false);
  const isMe = !!(user && me && user.id === me.id);
  // "Cerrar sesión en todos los dispositivos" se confirma
  const [confirm, setConfirm] = useState(false);

  const loadUser = useCallback(async () => {
    try { setUser(await api.user(username)); setErr(null); } catch (e) { setErr(e); }
  }, [username]);
  useEffect(() => { cache.profile = null; loadUser(); }, [loadUser]);

  // tu perfil cambió sin salir de acá ("Usar en mi perfil" en la hoja de Estilo)
  const tick = useRef(app.profTick);
  useEffect(() => {
    if (tick.current === app.profTick) return;
    tick.current = app.profTick;
    const u = cache.profile;
    if (u && u.username === username) setUser(u);
  }, [app.profTick, username]);
  // la versión con la que arranca "Editar perfil", a mano
  useEffect(() => { if (isMe && user.look) loadVersion(user.look.styleId, user.look.number).catch(() => {}); }, [isMe, user && user.look && user.look.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async (t, cursor) => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (t === 'estilos') {
        setStyles(await api.userStyles(username));
        setList({ loading: false, error: null, next: null });
      } else {
        const r = await LOAD[t](username, cursor);
        const got = r.items.map(toPost);
        setPosts((cur) => (cursor ? [...cur, ...got] : got));
        setList({ loading: false, error: null, next: r.next });
      }
    } catch (e) {
      setList({ loading: false, error: e, next: null });
    } finally {
      busy.current = false;
    }
  }, [username, setPosts]);
  useEffect(() => {
    // al volver, se ve lo que había y se actualiza por detrás
    if (tab === restoredTab.current) { load(tab, null); return; }
    restoredTab.current = null;
    setPosts([]);
    setStyles(null);
    setList({ loading: true, error: null, next: null });
    load(tab, null);
  }, [tab, load, setPosts]);

  // se entró estando acá: se vuelve a pedir lo mismo que se está viendo (ahora con lo que es tuyo), sin mover la vista
  const seen = useRef(app.epoch);
  useEffect(() => {
    if (seen.current === app.epoch) return undefined;
    seen.current = app.epoch;
    let off = false;
    loadUser();
    (async () => {
      if (tab === 'estilos') {
        const l = await api.userStyles(username);
        if (!off) setStyles(l);
        return;
      }
      let items = [];
      let cursor = null;
      do {
        const r = await LOAD[tab](username, cursor);
        items = [...items, ...r.items.map(toPost)];
        cursor = r.next;
      } while (cursor && items.length < posts.length);
      if (off) return;
      if (fv.current) fv.current.hold();
      setPosts(items);
      setList({ loading: false, error: null, next: cursor });
    })().catch(() => { /* queda lo que ya se veía */ });
    return () => { off = true; };
  }, [app.epoch]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleFollow = async () => {
    const on = !user.followedByMe;
    const pending = { do: 'follow', username: user.username };
    if (!app.gate(pending)) return;
    setUser((u) => ({ ...u, followedByMe: on, followerCount: u.followerCount + (on ? 1 : -1) }));
    try { await (on ? api.follow(username) : api.unfollow(username)); } catch (e) { app.fail(e, on ? pending : { do: 'enter' }); loadUser(); }
  };

  // el color del avatar: el acento del primer post que se ve
  const accent = (posts.find((p) => !p.deleted && p.author.id === (user && user.id)) || {}).s?.accent || '#6b47ff';

  const look = useMemo(() => (user && user.look ? styleOf(user.look) : null), [user && user.look]); // eslint-disable-line react-hooks/exhaustive-deps
  const bio = useMemo(() => (user ? bioOf(user) : []), [user]);
  const follow = isMe
    ? { label: 'Editar perfil', onClick: () => app.editProfile({ user, posts: tab === 'posts' && !list.loading ? posts : null }) }
    : { label: user && user.followedByMe ? 'Siguiendo' : 'Seguir', on: !!(user && user.followedByMe), onClick: () => toggleFollow() };
  // "Estilo de este perfil": la hoja de Estilo, con este perfil de ejemplo
  const ownLook = look && { version: user.look, s: look.s, assets: look.assets, user };
  const openStyle = () => app.openStyle(ownLook);
  const items = [
    ...(look ? [['Estilo de este perfil', openStyle]] : []),
    ...(user ? [['Buscar en sus posts', () => app.search({ tab: 'posts', de: user.username })]] : []),
    ...(isMe ? [['Cerrar sesión', () => app.logout(false)], ['Cerrar sesión en todos los dispositivos', () => setConfirm(true)]] : []),
  ];

  const head = (
    <>
      {err && <ErrorNote error={err} onRetry={loadUser} />}
      {user && look && (
        <div className="gprof-head">
          <ProfileHead
            s={look.s} assets={look.assets} user={profileUser(user)} runs={bio} follow={follow} pid={'profile:' + user.username}
            tab={tab} from={tabFrom.current} onTab={pickTab}
          />
        </div>
      )}
      {user && !look && (
        <div className="gprof-head">
          <section className="gcard gprof" aria-label="Perfil">
            <div className="gprof-top">
              <Avatar user={user} size={64} color={accent} />
              <div className="gprof-name">
                <h1>{user.displayName}</h1>
                <span>{handleOf(user)}</span>
              </div>
              <button type="button" className={'gfollow' + (follow.on ? ' on' : '')} aria-pressed={isMe ? undefined : follow.on ? 'true' : 'false'} onClick={follow.onClick}>{follow.label}</button>
            </div>
            {bio.length > 0 && <p className="gbio"><Runs runs={bio} s={PLAIN} /></p>}
            <div className="gstats">
              <span><b>{fmtCount(user.followerCount)}</b> {user.followerCount === 1 ? 'seguidor' : 'seguidores'}</span>
              <span><b>{fmtCount(user.followingCount)}</b> siguiendo</span>
              <span>{joinedAt(user.createdAt)}</span>
            </div>
          </section>
          <Seg items={TABS} value={tab} onChange={pickTab} label="Contenido del perfil" wide />
        </div>
      )}
      {(list.loading || (!user && !err)) && <Loading />}
      {list.error && <ErrorNote error={list.error} onRetry={() => load(tab, null)} />}
      {!list.loading && !list.error && tab !== 'estilos' && !posts.length && (
        <p className="glabel">{{ posts: 'Todavía no hay posts.', resp: 'Todavía no hay respuestas.', megusta: 'Todavía no le dio me gusta a ningún post.' }[tab]}</p>
      )}
      {tab === 'estilos' && styles && (
        styles.length ? styles.map((st) => {
          const last = st.latest;
          return (
            <button key={st.id} type="button" className="gcard gstyle" onClick={() => app.openStyle({ version: last, s: styleOf(last).s })}>
              <StyleTile s={styleOf(last).s} size={48} />
              <span className="gstyle-t">
                <b>{st.name}</b>
                <span>{st.originalAuthor.id === user.id ? 'creado por ' + (isMe ? 'vos' : handleOf(user)) : 'de ' + authorLine(st.originalAuthor, me)} · {st.versions.length === 1 ? '1 versión' : st.versions.length + ' versiones'}</span>
              </span>
            </button>
          );
        }) : <p className="glabel">Todavía no tiene estilos guardados.</p>
      )}
    </>
  );

  return (
    <div className="scr">
      <FeedView
        ref={fv}
        key={tab}
        restore={at.current}
        profile={look}
        items={tab === 'estilos' || (!user && !err) ? [] : tab === 'resp' ? replyItems(posts, act) : feedItems(posts, act)}
        waiting={list.loading || (!user && !err)}
        onSeen={center.set}
        head={head}
        onNearEnd={() => { if (list.next) load(tab, list.next); }}
      />
      <TopBar
        left={isMe ? <span className="gib" /> : <BackBtn />}
        right={(
          <>
            {me === null && <EnterPill />}
            {items.length
              ? <button type="button" className="gib" aria-label="Más opciones" aria-haspopup="menu" onClick={() => setMenu(true)}>{I.more}</button>
              : me === null ? null : <span className="gib" />}
          </>
        )}
      >
        <span className="gtitle">{handleOf({ username })}</span>
      </TopBar>
      <StyleCard seen={center} find={(k) => (k === 'profile' ? ownLook : posts.find((p) => p.id === k))} />
      {menu && (
        <MoreMenu
          onClose={() => setMenu(false)}
          items={items}
        />
      )}
      {confirm && (
        <Sheet label="Cerrar sesión en todos los dispositivos" onClose={() => setConfirm(false)}>
          <h2 className="gh2">¿Cerrar sesión en todos los dispositivos?</h2>
          <p className="gp">Se va a cerrar tu sesión en todos los dispositivos, también en este.</p>
          <div className="grow2">
            <button type="button" className="gbtn" onClick={() => setConfirm(false)}>Cancelar</button>
            <button type="button" className="gbtn danger" onClick={() => { setConfirm(false); app.logout(true); }}>Cerrar sesión</button>
          </div>
        </Sheet>
      )}
      <BottomNav me={me} at={isMe ? 'me' : null} />
    </div>
  );
}
