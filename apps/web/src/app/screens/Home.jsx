// Inicio: la feed, con "Para vos / Siguiendo" en la barra de arriba.
// TODO(producto): el algoritmo de la feed está pendiente en CLAUDE.md. "Para vos" lee la feed guardada (en desarrollo
// la llena npm run db:seed) y "Siguiendo" muestra los posts de quienes seguís, del más nuevo al más viejo.
import { useCallback, useEffect, useRef, useState } from 'react';
import { vt } from '../vt.js';
import FeedView from '../FeedView.jsx';
import { api } from '../api.js';
import { toPost } from '../convert.js';
import { useApp, usePostList } from '../ctx.js';
import { cache } from '../store.js';
import { useViewState } from '../viewstate.js';
import { TopBar, Seg, BottomNav, feedItems, Loading, ErrorNote } from '../ui.jsx';

const TABS = [['para', 'Para vos'], ['sig', 'Siguiendo']];

export default function Home() {
  const { me } = useApp();
  const fv = useRef(null);
  // al volver a esta entrada del historial: la pestaña y dónde estaba cada una (viewstate.js)
  const saved = useViewState(() => ({ home: { tab, at: { ...at.current, [tab]: fv.current && fv.current.snap() } } }));
  const at = useRef((saved && saved.home && saved.home.at) || {});
  const [tab, setTab] = useState(() => (saved && saved.home && saved.home.tab) || cache.homeTab || 'para');
  const [posts, setPosts, act] = usePostList(cache.feed[tab]?.posts || []);
  const [state, setState] = useState({ loading: !cache.feed[tab], error: null, next: cache.feed[tab]?.next ?? null });
  const busy = useRef(false);

  const load = useCallback(async (t, cursor) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await (t === 'para' ? api.feed(cursor) : api.following(cursor));
      const got = r.items.map(toPost);
      setPosts((cur) => {
        const list = cursor ? [...cur, ...got.filter((p) => !cur.some((x) => x.id === p.id))] : got;
        cache.feed[t] = { posts: list, next: r.next };
        return list;
      });
      setState({ loading: false, error: null, next: r.next });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e }));
    } finally {
      busy.current = false;
    }
  }, [setPosts]);

  useEffect(() => { load(tab, null); }, [tab, load]);
  // mientras tanto, la lista guardada se mantiene al día (me gusta)
  useEffect(() => { if (cache.feed[tab]) cache.feed[tab].posts = posts; }, [posts, tab]);

  const pick = (t) => {
    if (t === tab) { fv.current?.top(); return; }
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

  const empty = !state.loading && !state.error && !posts.length;
  return (
    <div className="scr">
      <FeedView
        ref={fv}
        key={tab}
        restore={at.current[tab] || null}
        centerFirst
        waiting={state.loading}
        items={feedItems(posts, act)}
        onNearEnd={() => { if (state.next) load(tab, state.next); }}
        head={(
          <>
            {state.loading && !posts.length && <Loading />}
            {state.error && <ErrorNote error={state.error} onRetry={() => { setState((s) => ({ ...s, loading: true, error: null })); load(tab, null); }} />}
            {empty && (
              <div className="gcard gempty">
                {tab === 'para' ? (
                  <>
                    <b>Tu feed todavía está vacía.</b>
                    <p>Cómo se arma la feed está pendiente de definir. En desarrollo, <code>npm run db:seed</code> llena la feed de todos los usuarios con los posts que hay.</p>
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
      <TopBar left={<span className="logo">soulnet</span>} right={<Seg items={TABS} value={tab} onChange={pick} label="Feeds" />} />
      <BottomNav me={me} at="home" />
    </div>
  );
}
