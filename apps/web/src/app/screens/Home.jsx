// Inicio: la feed, con "Para vos / Siguiendo" en la barra de arriba.
// "Para vos" la arma el servidor por lotes (docs/feed.md): pedirla de nuevo sin cursor, pasados 2 minutos, da otro lote con
// otros posts. Por eso, al volver a Inicio (Atrás o la barra de abajo) sigue el que se estaba viendo; se pide uno nuevo al
// cargar la página, al entrar o salir de la cuenta y al llegar a Inicio desde otro lado (por ejemplo, al publicar).
// TODO(producto): falta definir cómo se pide un lote nuevo sin recargar la página (¿tocar "Para vos" estando arriba?).
import { useCallback, useEffect, useRef, useState } from 'react';
import { vt } from '../vt.js';
import FeedView from '../FeedView.jsx';
import { api, authCode } from '../api.js';
import { toPost } from '../convert.js';
import { useApp, usePostList } from '../ctx.js';
import { useShell } from '../desk.js';
import { StyleCard, useSeen } from '../Shell.jsx';
import { cache, patchFeeds } from '../store.js';
import { useViewState } from '../viewstate.js';
import { TopBar, Seg, BottomNav, EnterPill, feedItems, Loading, ErrorNote } from '../ui.jsx';

const TABS = [['para', 'Para vos'], ['sig', 'Siguiendo']];

// Al entrar, la feed se vuelve a pedir (ahora es la del usuario) sin mover lo que se está viendo: si el post que está al
// centro no viene en la nueva, se queda, con los de al lado, y la nueva sigue debajo.
async function keepAround(old, got, key) {
  const i = old.findIndex((p) => p.id === key);
  if (i < 0 || got.some((p) => p.id === key)) return got;
  // (se piden de nuevo: lo que dice si te gusta era de cuando no había cuenta)
  const kept = await Promise.all(old.slice(Math.max(0, i - 3), i + 2).map((p) => api.post(p.id).then(toPost, () => p)));
  return [...kept, ...got.filter((p) => !kept.some((x) => x.id === p.id))];
}

export default function Home() {
  const app = useApp();
  const { me } = app;
  const fv = useRef(null);
  const { on: wide } = useShell();
  const center = useSeen(); // el post que está al centro
  // al volver a esta entrada del historial: la pestaña y dónde estaba cada una (viewstate.js)
  const saved = useViewState(() => ({ home: { tab, at: { ...at.current, [tab]: fv.current && fv.current.snap() } } }));
  const at = useRef((saved && saved.home && saved.home.at) || {});
  const [tab, setTab] = useState(() => {
    const t = (saved && saved.home && saved.home.tab) || cache.homeTab || 'para';
    return me === null ? 'para' : t; // "Siguiendo" pide cuenta
  });
  const [posts, setPosts, act] = usePostList(cache.feed[tab]?.posts || []);
  const [state, setState] = useState({ loading: !cache.feed[tab], error: null, next: cache.feed[tab]?.next ?? null });
  const busy = useRef(false);
  const turn = useRef(0); // el último pedido: si mientras tanto se hizo otro, la respuesta de antes no cuenta
  const appRef = useRef(app);
  appRef.current = app;
  const postsRef = useRef(posts);
  postsRef.current = posts;

  const show = (t) => {
    cache.homeTab = t;
    // cada pestaña vuelve a donde estaba
    if (fv.current) at.current[tab] = fv.current.snap();
    vt(() => {
      setTab(t);
      setPosts(cache.feed[t]?.posts || []);
      setState({ loading: !cache.feed[t], error: null, next: cache.feed[t]?.next ?? null });
      // solo cambia la lista: como al deslizar de un post al siguiente, sin que nada se mueva de costado
    }, 'swap');
  };
  const showRef = useRef(show);
  showRef.current = show;

  const load = useCallback(async (t, cursor) => {
    if (cursor && busy.current) return;
    busy.current = true;
    const n = ++turn.current;
    const { epoch } = appRef.current;
    try {
      const r = await (t === 'para' ? api.feed(cursor) : api.following(cursor));
      if (n !== turn.current) return;
      let got = r.items.map(toPost);
      const was = cache.feed[t];
      if (!cursor && was && was.epoch !== epoch && postsRef.current.length && fv.current) {
        const c = fv.current.snap();
        got = await keepAround(postsRef.current, got, c && c.key);
        if (n !== turn.current) return;
        if (fv.current) fv.current.hold();
      }
      setPosts((cur) => {
        const list = cursor ? [...cur, ...got.filter((p) => !cur.some((x) => x.id === p.id))] : got;
        cache.feed[t] = { posts: list, next: r.next, epoch };
        return list;
      });
      setState({ loading: false, error: null, next: r.next });
    } catch (e) {
      if (n !== turn.current) return;
      // la sesión venció: "Siguiendo" pide entrar, salvo que ya se estuviera viendo
      if (t === 'sig' && authCode(e)) {
        setState((s) => ({ ...s, loading: false, error: null }));
        if (!cache.feed.sig) { showRef.current('para'); appRef.current.fail(e, { do: 'following' }); }
        return;
      }
      setState((s) => ({ ...s, loading: false, error: e }));
    } finally {
      if (n === turn.current) busy.current = false;
    }
  }, [setPosts]);

  const arrived = useRef(!saved); // se llegó de nuevo, no se volvió
  useEffect(() => {
    const c = cache.feed[tab];
    const keep = tab === 'para' && !arrived.current && c && c.epoch === app.epoch && c.posts.length;
    if (tab === 'para') arrived.current = false;
    if (!keep) { load(tab, null); return; }
    // lo que pudo cambiar mientras tanto (respuestas, me gusta) en los posts que se ven
    const key = at.current.para && at.current.para.key;
    const i = Math.max(0, c.posts.findIndex((p) => p.id === key));
    for (const p of c.posts.slice(Math.max(0, i - 1), i + 2)) {
      api.post(p.id).then(toPost).then((n) => {
        const counts = { likedByMe: n.likedByMe, likeCount: n.likeCount, replyCount: n.replyCount, quoteCount: n.quoteCount };
        patchFeeds(n.id, () => counts);
        setPosts((cur) => cur.map((x) => (x.id === n.id ? { ...x, ...counts } : x)));
      }).catch(() => {}); // sin conexión: queda como estaba
    }
  }, [tab, load, app.epoch, setPosts]);
  // mientras tanto, la lista guardada se mantiene al día (me gusta)
  useEffect(() => { if (cache.feed[tab]) cache.feed[tab].posts = posts; }, [posts, tab]);

  const pick = (t) => {
    if (t === tab) { fv.current?.top(); return; }
    if (t === 'sig' && !app.gate({ do: 'following' })) return;
    show(t);
  };
  // se entró para ver "Siguiendo"
  useEffect(() => {
    if (!app.intent || app.intent.do !== 'following') return;
    app.setIntent(null);
    if (tab !== 'sig') showRef.current('sig');
  }, [app, tab]);

  const empty = !state.loading && !state.error && !posts.length;
  return (
    <div className="scr">
      <FeedView
        ref={fv}
        key={tab}
        restore={at.current[tab] || null}
        centerFirst
        waiting={state.loading}
        onSeen={center.set}
        items={feedItems(posts, act)}
        onNearEnd={() => { if (state.next) load(tab, state.next); }}
        head={(
          <>
            {state.loading && !posts.length && <Loading />}
            {state.error && <ErrorNote error={state.error} onRetry={() => { setState((s) => ({ ...s, loading: true, error: null })); load(tab, null); if (me === undefined) app.loadMe().catch(() => {}); }} />}
            {empty && (
              <div className="gcard gempty">
                {tab === 'para' ? (
                  <>
                    <b>Todavía no hay posts para vos.</b>
                    <p>Cuando alguien publique algo, aparece acá.</p>
                  </>
                ) : (
                  <>
                    <b>Todavía no seguís a nadie.</b>
                    <p>Entrá al perfil de alguien desde uno de sus posts y tocá Seguir.</p>
                  </>
                )}
              </div>
            )}
          </>
        )}
      />
      <TopBar left={wide ? null : <span className="logo">soulnet</span>} right={<><Seg items={TABS} value={tab} onChange={pick} label="Feeds" /><EnterPill /></>} />
      <StyleCard seen={center} find={(k) => posts.find((p) => p.id === k)} />
      <BottomNav me={me} at="home" />
    </div>
  );
}
