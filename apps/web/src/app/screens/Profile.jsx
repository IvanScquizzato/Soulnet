// Perfil: avatar, nombre visible, @usuario, bio, fecha de alta, seguidores y seguidos, y Seguir.
// Pestañas Posts / Respuestas / Estilos / Me gusta. El fondo es el del post centrado.
import { useCallback, useEffect, useRef, useState } from 'react';
import { vt } from '../vt.js';
import FeedView from '../FeedView.jsx';
import { api, setUserId } from '../api.js';
import { toPost, handleOf, joinedAt, fmtCount, styleOf } from '../convert.js';
import { useApp, usePostList } from '../ctx.js';
import { go } from '../router.js';
import { useViewState } from '../viewstate.js';
import { TopBar, BackBtn, Seg, BottomNav, Avatar, I, MoreMenu, StyleTile, feedItems, replyItems, Loading, ErrorNote, authorLine } from '../ui.jsx';

const TABS = [['posts', 'Posts'], ['resp', 'Respuestas'], ['estilos', 'Estilos'], ['megusta', 'Me gusta']];
const LOAD = { posts: api.userPosts, resp: api.userReplies, megusta: api.userLikes };

export default function Profile({ username }) {
  const app = useApp();
  const { me } = app;
  const fv = useRef(null);
  // al volver a esta entrada del historial: el perfil, la pestaña, lo que ya se había cargado y dónde estaba
  // (viewstate.js); se actualiza por detrás
  const saved = useViewState(() => ({ prof: { username, user, tab, posts, styles, list, at: fv.current && fv.current.snap() } }));
  const back = saved && saved.prof && saved.prof.username === username ? saved.prof : null;
  // la pestaña que volvió con sus datos (mientras no se cambie de pestaña, no se vacía)
  const restoredTab = useRef(back ? back.tab : null);
  const at = useRef(back ? back.at : null);
  const [user, setUser] = useState(back ? back.user : null);
  const [err, setErr] = useState(null);
  const [tab, setTab] = useState(back ? back.tab : 'posts');
  const pickTab = (t) => {
    const ix = (x) => TABS.findIndex(([id]) => id === x);
    // solo se desliza lo de abajo: la tarjeta del perfil y las pestañas quedan quietas
    if (t === tab) return;
    // la otra pestaña arranca de cero (lo guardado era de esta)
    at.current = null;
    vt(() => setTab(t), ix(t) > ix(tab) ? 'fwd' : 'back', { cls: 'vt-tabs' });
  };
  const [posts, setPosts, act] = usePostList(back ? back.posts : []);
  const [styles, setStyles] = useState(back ? back.styles : null);
  const [list, setList] = useState(back && !back.list.error ? back.list : { loading: true, error: null, next: null });
  const [menu, setMenu] = useState(false);
  const busy = useRef(false);
  const isMe = user && user.id === me.id;

  const loadUser = useCallback(async () => {
    try { setUser(await api.user(username)); setErr(null); } catch (e) { setErr(e); }
  }, [username]);
  useEffect(() => { if (!back) setUser(null); loadUser(); }, [loadUser]);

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

  const toggleFollow = async () => {
    const on = !user.followedByMe;
    setUser((u) => ({ ...u, followedByMe: on, followerCount: u.followerCount + (on ? 1 : -1) }));
    try { await (on ? api.follow(username) : api.unfollow(username)); } catch (e) { app.toast(e.message); loadUser(); }
  };

  // el color del avatar: el acento del primer post que se ve
  const accent = (posts.find((p) => !p.deleted && p.author.id === (user && user.id)) || {}).s?.accent || '#6b47ff';

  const head = (
    <>
      {err && <ErrorNote error={err} onRetry={loadUser} />}
      {user && (
        <div className="gprof-head">
          <section className="gcard gprof" aria-label="Perfil">
            <div className="gprof-top">
              <Avatar user={user} size={64} color={accent} />
              <div className="gprof-name">
                <h1>{user.displayName}</h1>
                <span>{handleOf(user)}</span>
              </div>
              {!isMe && (
                <button type="button" className={'gfollow' + (user.followedByMe ? ' on' : '')} aria-pressed={user.followedByMe ? 'true' : 'false'} onClick={toggleFollow}>
                  {user.followedByMe ? 'Siguiendo' : 'Seguir'}
                </button>
              )}
            </div>
            {user.bio && <p className="gbio">{user.bio}</p>}
            <div className="gstats">
              <span><b>{fmtCount(user.followerCount)}</b> {user.followerCount === 1 ? 'seguidor' : 'seguidores'}</span>
              <span><b>{fmtCount(user.followingCount)}</b> siguiendo</span>
              <span>{joinedAt(user.createdAt)}</span>
            </div>
          </section>
          <Seg items={TABS} value={tab} onChange={pickTab} label="Contenido del perfil" wide />
        </div>
      )}
      {list.loading && <Loading />}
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
        items={tab === 'estilos' ? [] : tab === 'resp' ? replyItems(posts, act) : feedItems(posts, act)}
        waiting={list.loading}
        head={head}
        onNearEnd={() => { if (list.next) load(tab, list.next); }}
      />
      <TopBar
        left={isMe ? <span className="gib" /> : <BackBtn />}
        right={isMe ? <button type="button" className="gib" aria-label="Más opciones" aria-haspopup="menu" onClick={() => setMenu(true)}>{I.more}</button> : <span className="gib" />}
      >
        <span className="gtitle">{handleOf({ username })}</span>
      </TopBar>
      {menu && (
        <MoreMenu
          onClose={() => setMenu(false)}
          // TODO(producto): no hay inicio de sesión todavía; esto es solo para desarrollo
          items={[['Cambiar de usuario (desarrollo)', () => { setUserId(null); app.logout(); go('/'); }]]}
        />
      )}
      <BottomNav me={me} at={isMe ? 'me' : null} />
    </div>
  );
}
