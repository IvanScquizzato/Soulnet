// Post y respuestas: se recorren como una feed (al quedar centrada, cada respuesta pone su Fondo y lo de Alrededor).
// Arriba de todo queda el post respondido y un rótulo con la cantidad de respuestas. Una respuesta a una respuesta va
// con más sangría, unida a la anterior por una línea. Debajo del post respondido, un botón para responder: responder no
// lleva a otra pantalla, los pasos para publicar se abren ahí mismo, con tu respuesta justo debajo del post que respondés.
// `first` (?first=<id>): la respuesta que va primera, con las suyas debajo (se llega tocando "Responde a" en las
// respuestas de un perfil).
import { useCallback, useEffect, useRef, useState } from 'react';
import FeedView from '../FeedView.jsx';
import { api } from '../api.js';
import { toPost, handleOf } from '../convert.js';
import { useApp, usePostList } from '../ctx.js';
import { StyleCard, useSeen } from '../Shell.jsx';
import { go } from '../router.js';
import NewPost from './NewPost.jsx';
import { vt, setHero } from '../vt.js';
import { peek } from '../store.js';
import { useViewState } from '../viewstate.js';
import { TopBar, BackBtn, EnterPill, I, PostNode, Avatar, MoreMenu, Loading, ErrorNote, Sheet, REPLY_INDENT } from '../ui.jsx';

const INDENT = REPLY_INDENT; // sangría por nivel
const MAX_INDENT = 4; // más allá, no se corre más (el celular es angosto)
const MAX_DEPTH = 8; // niveles que se cargan de una vez
const MAX_POSTS = 200;

// Las respuestas de un post, en orden, con las de cada una enseguida debajo (con su nivel).
async function loadTree(id) {
  const out = [];
  const walk = async (pid, depth) => {
    let cursor = null;
    do {
      const r = await api.replies(pid, cursor);
      for (const raw of r.items) {
        if (out.length >= MAX_POSTS) return;
        const p = toPost(raw);
        out.push({ p, depth });
        if (p.replyCount > 0 && depth < MAX_DEPTH) await walk(p.id, depth + 1);
      }
      cursor = r.next;
    } while (cursor && out.length < MAX_POSTS);
  };
  await walk(id, 0);
  return out;
}

export default function Thread({ id, first = null }) {
  const app = useApp();
  const { me } = app;
  const fv = useRef(null);
  const center = useSeen(); // el post que está al centro
  // al volver a esta entrada del historial: lo que ya se había cargado y dónde estaba (viewstate.js); se actualiza por
  // detrás, sin que la transición tenga que esperar
  const saved = useViewState(() => ({ thread: { id, first, posts, depths, at: fv.current && fv.current.snap() } }));
  const back = saved && saved.thread && saved.thread.id === id && saved.thread.first === first ? saved.thread : null;
  // si se llegó tocando el post (o el "Responde a" de una respuesta), se ve enseguida, mientras cargan sus respuestas
  const [posts, setPosts, act] = usePostList(back ? back.posts : peek.has(id) ? [peek.get(id), ...(first && peek.has(first) ? [peek.get(first)] : [])] : []);
  const [depths, setDepths] = useState(back ? back.depths : { [id]: -1 });
  // dónde se vuelve: adonde estaba al volver a esta entrada, o al cerrar una respuesta sin publicarla
  const at = useRef(back ? back.at : null);
  const [state, setState] = useState({ loading: true, error: null });
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  // la respuesta que acabás de publicar (si venís de responder): queda en su lugar, justo debajo del post respondido
  const [fresh, setFresh] = useState(null);
  // respondiendo: la pantalla para escribir se abre acá mismo, con tu respuesta debajo del post que respondés
  const [replying, setReplying] = useState(null);

  const load = useCallback(async () => {
    setState({ loading: true, error: null });
    try {
      const top = toPost(await api.post(id));
      let tree = await loadTree(id);
      // la respuesta elegida va primera, con las suyas (las que siguen con más nivel) enseguida debajo
      if (first) {
        const i = tree.findIndex((t) => t.p.id === first);
        if (i >= 0) {
          let j = i + 1;
          while (j < tree.length && tree[j].depth > tree[i].depth) j++;
          tree = [...tree.slice(i, j), ...tree.slice(0, i), ...tree.slice(j)];
        } else {
          // no entró entre las que se cargan de una vez: se pide aparte
          const f = toPost(await api.post(first));
          if (f.replyToId === id) tree = [{ p: f, depth: 0 }, ...tree];
        }
      }
      if (fresh) tree = [{ p: toPost(fresh), depth: 0 }, ...tree.filter((t) => t.p.id !== fresh.id)];
      const d = { [top.id]: -1 };
      for (const t of tree) d[t.p.id] = t.depth;
      setDepths(d);
      setPosts([top, ...tree.map((t) => t.p)]);
      setState({ loading: false, error: null });

    } catch (e) {
      setState({ loading: false, error: e });
    }
  }, [id, first, setPosts, fresh]);
  useEffect(() => { load(); }, [load, app.epoch]);

  const top = posts[0];
  const mine = top && me && top.author.id === me.id;
  const del = async () => {
    setConfirm(false);
    try {
      await api.deletePost(top.id);
      app.toast('Se borró el post.');
      load();
    } catch (e) { app.fail(e, { do: 'stay', why: 'borrar tu post' }); }
  };

  const place = (p) => {
    const dep = depths[p.id] ?? 0;
    return { indent: Math.min(MAX_INDENT, Math.max(0, dep)) * INDENT, line: dep > 0 };
  };
  // la respuesta arranca con el último estilo que usaste (Atrás lleva a elegir otro)
  const openReply = () => {
    at.current = fv.current && fv.current.snap();
    setHero(top.id);
    vt(() => setReplying({ top, replies: posts.slice(1).map((p) => ({ p, ...place(p) })) }), 'up');
  };
  const startReply = () => { if (app.gate({ do: 'reply', id })) openReply(); };
  // se entró para responder, o se vuelve a lo que se estaba escribiendo antes de ir a Google o Apple
  const { intent, setIntent, draft, setDraft } = app;
  const taken = useRef(null);
  const resumed = useRef(null); // el borrador que ya se abrió acá
  useEffect(() => {
    if (!top || state.loading) return;
    const asked = intent && intent.do === 'reply' && intent.id === id && taken.current !== intent;
    if (asked) { taken.current = intent; setIntent(null); }
    const keep = draft && draft.replyTo === id && resumed.current !== draft;
    if (replying || !(asked || keep)) return;
    if (keep) resumed.current = draft;
    if (top.deleted) { setDraft(null); app.toast('Ese post fue borrado: no se puede responder.'); } else openReply();
  }); // (se mira en cada cambio: depende de lo que ya se cargó)
  // el botón para responder va debajo del post respondido (después de lo que sobresalga de él)
  const replyBtn = top && !top.deleted && (
    <button type="button" className="greplyin" onClick={startReply}>
      <Avatar user={me} size={32} />
      <span>Respondé a {handleOf(top.author)}</span>
    </button>
  );
  const items = posts.map((p, i) => {
    const it = { key: p.id, s: p.s, assets: p.assets, node: <PostNode p={p} act={act} /> };
    if (i === 0) return it;
    Object.assign(it, place(p));
    if (i === 1) {
      it.before = (
        <div className="gthr">
          {replyBtn}
          <div className="glabel">{top.replyCount === 1 ? '1 respuesta' : `${top.replyCount} respuestas`} a {handleOf(top.author)}</div>
        </div>
      );
    }
    return it;
  });
  if (replying) {
    return (
      <NewPost
        reply={replying}
        onExit={() => { setDraft(null); vt(() => setReplying(null), 'down'); }}
        // la respuesta queda en su lugar, ya publicada
        onDone={(p) => { setDraft(null); at.current = null; vt(() => { setReplying(null); setFresh(p); }, 'down'); }}
      />
    );
  }
  return (
    <div className="scr">
      <FeedView
        ref={fv}
        items={items}
        restore={at.current}
        waiting={state.loading && !posts.length}
        onSeen={center.set}
        focusKey={fresh && !state.loading ? fresh.id : first}
        centerFirst
        head={(
          <>
            {state.loading && !posts.length && <Loading />}
            {/* el post ya se ve, pero sus respuestas todavía cargan: la transición entre vistas las espera */}
            {state.loading && !!posts.length && !back && <span data-loading hidden />}
            {state.error && <ErrorNote error={state.error} onRetry={load} />}
          </>
        )}
        tail={top && posts.length === 1 && !state.loading ? <div className="gthr">{replyBtn}<div className="glabel">Todavía no hay respuestas.</div></div> : null}
      />
      <TopBar
        left={<BackBtn />}
        right={mine && !top.deleted ? <button type="button" className="gib" aria-label="Más opciones" aria-haspopup="menu" onClick={() => setMenu(true)}>{I.more}</button> : me === null ? <EnterPill /> : <span className="gib" />}
      >
        <span className="gtitle">Respuestas</span>
      </TopBar>
      <StyleCard seen={center} find={(k) => posts.find((p) => p.id === k)} />
      {menu && <MoreMenu items={[['Borrar post', () => setConfirm(true), true]]} onClose={() => setMenu(false)} />}
      {confirm && (
        <Sheet label="Borrar post" onClose={() => setConfirm(false)}>
          <h2 className="gh2">¿Borrar este post?</h2>
          <p className="gp">En su lugar se va a ver que fue borrado. Sus respuestas se siguen viendo.</p>
          <div className="grow2">
            <button type="button" className="gbtn" onClick={() => setConfirm(false)}>Cancelar</button>
            <button type="button" className="gbtn danger" onClick={del}>Borrar</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

export const goThread = (id) => go('/post/' + id);
