// Buscar (docs/busqueda.md): posts, perfiles y estilos, por texto y con filtros. Arriba, las pestañas; abajo, al alcance del
// pulgar, el campo y la fila de filtros. La búsqueda vive en la ruta: una nueva es otro lugar en el historial; cambiar de
// pestaña, de vista o de filtros reemplaza el actual.
// En escritorio (docs/interfaz.md, "Escritorio") el campo, las pestañas y los filtros están en el panel de la derecha.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BY_FOLLOWED, SEARCH_MAX, SEARCH_TABS, cleanSearch, cleanText, countFilters, isEmptySearch, searchParams } from '@soulnet/model/search';
import FeedView from '../app/FeedView.jsx';
import { api, authCode } from '../app/api.js';
import { handleOf, styleOf, toPost } from '../app/convert.js';
import { useApp, usePostList } from '../app/ctx.js';
import { useShell } from '../app/desk.js';
import { useKeyboard } from '../app/dialog.js';
import { reasonOf } from '../app/enter.js';
import { go, rewrite } from '../app/router.js';
import { PanelBody } from '../app/Shell.jsx';
import { BottomNav, EnterPill, ErrorNote, I, ReplyTo, Seg, TopBar, feedItems } from '../app/ui.jsx';
import { entryKey, useViewState } from '../app/viewstate.js';
import { vt, vtless } from '../app/vt.js';
import { Row, ShapedAvatar, SmallStyle } from './bits.jsx';
import { SEARCH } from './config.js';
import Empty from './Empty.jsx';
import FilterRow from './FilterRow.jsx';
import FilterSheet, { FilterPanel } from './FilterSheet.jsx';
import { tabName } from './labels.js';
import { useNames } from './names.js';
import Page from './Page.jsx';
import { PostGrid, Profiles, Skeleton, StyleGrid } from './Results.jsx';
import { addRecent, clearSearch, edit, inTab, keepView, keyOf, memory, pathOf, remember, setMemory, startSearch, withFilter, withoutFilters } from './state.js';
import useSuggest from './useSuggest.js';

// El campo abierto para escribir y las hojas de filtros tienen su entrada en el historial, con la misma dirección: Atrás los
// cierra. Se cierran siempre así, y después se hace lo que siga.
const OV = 'soulnetBuscar';

async function fetchPage(s, cursor, signal) {
  const p = searchParams(s);
  if (s.tab === 'posts') {
    const r = await api.searchPosts(p, cursor, signal);
    return { items: r.items.map((x) => ({ ...toPost(x), match: x.match })), next: r.next };
  }
  if (s.tab === 'perfiles') return api.searchUsers(p, cursor, signal);
  const r = await api.searchStyles(p, cursor, signal);
  return { items: r.items.map((x) => ({ ...x, id: x.style.id, sample: x.sample && toPost(x.sample) })), next: r.next };
}

// Cuánto tapan las barras, para centrar los posts en el espacio libre entre ellas.
const freeView = (st) => {
  const r = st.getBoundingClientRect();
  const a = document.querySelector('.gsearch .gtop');
  const b = document.querySelector('.gsearch .sfilters');
  return { top: a ? a.getBoundingClientRect().bottom - r.top : 0, bottom: b ? r.bottom - b.getBoundingClientRect().top : 0 };
};

export default function Search({ query }) {
  const app = useApp();
  const { me } = app;
  const shell = useShell();
  const view = useRef(null); // FeedView o Page
  const saved = useViewState(() => ({ search: { s, list, posts, rows, epoch: epoch.current, mem: memory(), at: view.current ? view.current.snap() : null } }));
  const back = saved && saved.search;
  const [s, setS] = useState(() => (back ? back.s : cleanSearch(query)));
  const sRef = useRef(s);
  sRef.current = s;
  const [place] = useState(entryKey);
  const key = keyOf(s);
  const empty = isEmptySearch(s);
  useNames([s]);

  // al llegar: los filtros que recuerda cada pestaña, y la dirección (la barra de abajo trae la búsqueda como se la dejó)
  useEffect(() => {
    if (back) setMemory(back.mem); else remember(s);
    if (back) rewrite(pathOf(s));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- los resultados ----------
  const [posts, setPosts, act] = usePostList(back ? back.posts : []);
  const [rows, setRows] = useState(back ? back.rows : []); // perfiles o estilos
  // key: de qué búsqueda son
  const [list, setList] = useState(back && !back.list.error ? back.list : { key: null, next: null, error: null, more: null, pages: 0 });
  const epoch = useRef(back ? back.epoch : app.epoch);
  const at = useRef(back ? back.at : null); // dónde estaba la lista
  const ready = list.key === key;
  const items = !ready ? [] : s.tab === 'posts' ? posts.filter((p) => !p.deleted) : rows;
  const ctl = useRef(null);
  const busy = useRef(false);

  // `count`: se vuelve a pedir lo mismo que ya se ve (se entró), sin mover la vista
  const load = useCallback(async (q, cursor, count = 0) => {
    if (cursor && busy.current) return;
    if (ctl.current) ctl.current.abort();
    const c = new AbortController();
    ctl.current = c;
    busy.current = true;
    const k = keyOf(q);
    try {
      let got = [];
      let next = cursor;
      let pages = 0;
      do {
        const r = await fetchPage(q, next, c.signal); // eslint-disable-line no-await-in-loop
        got = [...got, ...r.items];
        next = r.next;
        pages++;
      } while (next && got.length < count);
      if (c.signal.aborted) return;
      const ids = new Set();
      const join = (cur) => [...(cursor ? cur : []), ...got].filter((x) => !ids.has(x.id) && ids.add(x.id));
      if (count && view.current && view.current.hold) view.current.hold();
      if (q.tab === 'posts') setPosts((cur) => { ids.clear(); return join(cur); }); else setRows((cur) => { ids.clear(); return join(cur); });
      setList((l) => ({ key: k, next, error: null, more: null, pages: pages + (cursor ? l.pages : 0) }));
    } catch (e) {
      if (c.signal.aborted) return;
      setList((l) => (cursor ? { ...l, more: e } : { key: k, next: null, error: e, more: null, pages: 0 }));
    } finally {
      if (ctl.current === c) busy.current = false;
    }
  }, [setPosts]);

  useEffect(() => {
    if (empty || (ready && epoch.current === app.epoch)) return undefined;
    const same = ready && !list.error;
    epoch.current = app.epoch;
    load(s, null, same ? items.length : 0);
    return undefined;
  }, [key, app.epoch]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (ctl.current) ctl.current.abort(); busy.current = false; }, []);
  const more = () => { if (ready && list.next && !list.more) load(s, list.next); };

  // ---------- cambiar la búsqueda en su lugar ----------
  const apply = (n, dir = 'swap') => {
    const cur = sRef.current;
    if (pathOf(n) === pathOf(cur)) return;
    if (keyOf(n) !== keyOf(cur)) at.current = null;
    if (dir) vt(() => setS(n), dir); else vtless(() => setS(n));
    rewrite(pathOf(n));
    remember(n);
  };
  const pickTab = (t) => {
    if (t === s.tab) { if (view.current) view.current.top(); return; }
    const ix = (x) => SEARCH_TABS.findIndex((y) => y[0] === x);
    apply(inTab(s, t), ix(t) > ix(s.tab) ? 'fwd' : 'back');
  };
  // los filtros del panel se aplican al instante, sin transición: mientras dura, no se podría tocar el siguiente
  const applyNow = (n) => apply(n, null);
  const clear = (id) => apply(id === 'orden' || id === 'like' ? edit(s, { [id]: null }) : withFilter(s, id, []), shell.on ? null : 'swap');
  const grid = s.vista === 'grilla';
  const turn = () => {
    const v = grid ? 'feed' : 'grilla';
    keepView(v);
    // la otra vista se abre en el mismo post
    const was = view.current && !empty ? view.current.snap() : null;
    at.current = was && was.key ? (v === 'feed' ? { top: 0, key: was.key, off: 120 } : { key: was.key }) : null;
    apply({ ...s, vista: v });
  };

  // las recientes: cada búsqueda que se hace, solo con cuenta
  const old = useRef(back ? keyOf(back.s) : null);
  useEffect(() => {
    if (!me || key === old.current) return;
    old.current = null;
    addRecent(s, place);
  }, [key, !!me]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- escribir y las hojas de filtros ----------
  const [ov, setOv] = useState(null); // { kind: 'write' } o { kind: 'sheet', only }
  const ovRef = useRef(null);
  const [draft, setDraft] = useState(null); // la búsqueda que se arma en la hoja
  const then = useRef(null);
  const closing = useRef(false);
  const input = useRef(null);
  const [txt, setTxt] = useState(s.q);
  const writing = !!ov && ov.kind === 'write';
  const got = useSuggest(writing ? txt : '');

  const open = (o) => {
    if (ovRef.current) return;
    history.pushState({ ...history.state, [OV]: 1 }, '', location.href);
    closing.current = false;
    ovRef.current = o;
    setOv(o);
  };
  const close = (f) => {
    if (!ovRef.current || closing.current) return;
    closing.current = true;
    then.current = typeof f === 'function' ? f : null;
    history.back();
  };
  const closed = useRef(null);
  closed.current = (o) => {
    if (o.kind === 'write') { if (input.current) input.current.blur(); } else apply(draft);
    const f = then.current;
    then.current = null;
    if (f) f();
  };
  const checked = useRef(false);
  useEffect(() => {
    const on = () => {
      const st = history.state || {};
      if (st[OV]) {
        // Adelante, hacia algo que ya se cerró, o se recargó con algo abierto
        if (!ovRef.current && !st.soulnetEnter) history.back();
        return;
      }
      const o = ovRef.current;
      ovRef.current = null;
      if (!o) return;
      setOv(null);
      // se fue a otro lugar con algo abierto (se pegó un enlace): lo que se estaba eligiendo no se aplica allá
      if (st.vk === place) closed.current(o);
    };
    window.addEventListener('popstate', on);
    if (!checked.current) { checked.current = true; on(); }
    return () => window.removeEventListener('popstate', on);
  }, []);

  // se pasó a la interfaz de escritorio con una hoja abierta: los filtros están en el panel
  useEffect(() => { if (shell.on && ovRef.current && ovRef.current.kind === 'sheet') close(); }, [shell.on]); // eslint-disable-line react-hooks/exhaustive-deps

  const openSheet = (only) => { setDraft(s); open({ kind: 'sheet', only }); };

  // se entró para usar un filtro que depende de quién mira
  useEffect(() => {
    if (!app.intent || app.intent.do !== 'filter') return;
    const n = cleanSearch(app.intent.p);
    app.setIntent(null);
    if (ovRef.current && ovRef.current.kind === 'sheet') setDraft(n); else apply(n);
  }, [app]); // eslint-disable-line react-hooks/exhaustive-deps

  // Atrás en Android cierra el teclado sin avisar: es dejar de escribir
  const kb = useKeyboard();
  const hadKb = useRef(false);
  useEffect(() => {
    if (kb > 80) hadKb.current = true;
    else if (hadKb.current && !kb) { hadKb.current = false; if (writing) close(); }
  }, [kb]); // eslint-disable-line react-hooks/exhaustive-deps

  const write = () => { if (!writing) { setTxt(s.q); open({ kind: 'write' }); } };
  const submit = (e) => {
    if (e) e.preventDefault();
    const q = cleanText(txt);
    if (q === s.q) close(); else close(() => startSearch({ ...searchParams(s), q }, true));
  };
  const wipe = () => {
    if (writing) { setTxt(''); input.current.focus(); return; }
    setTxt('');
    startSearch({ tab: s.tab });
  };

  const follow = async (u) => {
    const on = !u.followedByMe;
    const pending = { do: 'follow', username: u.username };
    if (!app.gate(pending)) return;
    const put = (v) => setRows((l) => l.map((x) => (x.id === u.id ? { ...x, followedByMe: v, followerCount: x.followerCount + (v ? 1 : -1) } : x)));
    put(on);
    try { await (on ? api.follow(u.username) : api.unfollow(u.username)); } catch (e) { put(!on); app.fail(e, on ? pending : { do: 'enter' }); }
  };
  const openStyle = (look, style, user) => {
    const l = styleOf(look);
    app.openStyle({ version: { ...look, styleName: style.name, originalAuthor: style.author }, s: l.s, assets: l.assets, ...(user ? { user } : {}) });
  };

  // ---------- lo que se ve ----------
  const kind = s.tab === 'posts' ? (grid ? 'grid' : 'feed') : s.tab;
  const none = ready && !list.error && !items.length;
  const end = list.more ? <ErrorNote error={list.more} onRetry={() => load(s, list.next)} />
    : ready && items.length > 0 && !list.next ? <p className="send">{list.pages * (kind === 'grid' || kind === 'estilos' ? SEARCH.gridSize : SEARCH.pageSize) >= SEARCH.maxResults ? 'Probá con más filtros para ver otros.' : 'Esos son todos los resultados.'}</p> : null;

  let body;
  if (empty) body = <Page key="empty" ref={view} restore={at.current}><Empty tab={s.tab} me={me} /></Page>;
  else if (none || (ready && list.error)) {
    const code = list.error && authCode(list.error);
    const mine = !s.f.relacion && !(s.f.de || []).includes(BY_FOLLOWED);
    const ask = { do: 'filter', mine, p: searchParams(s) };
    body = (
      <Page key="none" ref={view}>
        <div className="snone">
          {code ? <><p>{reasonOf(ask)}</p><button type="button" className="gbtn light" onClick={() => app.gate(ask)}>Entrar</button></>
            : list.error ? <ErrorNote error={list.error} onRetry={() => { setList((l) => ({ ...l, key: null, error: null })); load(s, null); }} />
              : <><p>No encontramos nada con esto.</p>{countFilters(s) > 0 && <button type="button" className="gbtn" onClick={() => apply(withoutFilters(s))}>Quitar filtros</button>}</>}
        </div>
      </Page>
    );
  } else if (kind === 'feed') {
    const replies = !!s.f.tipo;
    body = (
      <FeedView
        key={'feed ' + key} ref={view} restore={at.current} centerFirst view={freeView} waiting={!ready}
        items={feedItems(items, act, (p) => (replies && p.replyToId ? { before: <ReplyTo p={p} to={p.replyTo} /> } : {}))}
        head={ready ? null : <Skeleton kind="feed" />} tail={end} onNearEnd={more}
      />
    );
  } else {
    body = (
      <Page key={kind + key + ready} ref={view} restore={ready ? at.current : null} onNearEnd={more}>
        {!ready && <Skeleton kind={kind} />}
        {ready && kind === 'grid' && <PostGrid posts={items} />}
        {ready && kind === 'perfiles' && <Profiles users={items} me={me} onFollow={follow} />}
        {ready && kind === 'estilos' && <StyleGrid styles={items} onOpen={(x) => x.look && openStyle(x.look, x.style, x.sampleUser)} />}
        {end}
      </Page>
    );
  }

  const q = cleanText(txt);
  const hints = writing && q && (
    <div className="ssug gbar">
      <Row strong icon={I.search(false)} title={`Buscar «${q}» en ${tabName(s.tab)}`} onClick={() => submit()} />
      {got.users.length > 0 && <span className="gcap">Perfiles</span>}
      {got.users.map((u) => <Row key={u.id} icon={<ShapedAvatar user={u} />} title={u.displayName} sub={handleOf(u)} onClick={() => close(() => go('/u/' + u.username))} />)}
      {got.styles.length > 0 && <span className="gcap">Estilos</span>}
      {got.styles.map((x) => <Row key={x.id} icon={<SmallStyle look={x.look} />} title={x.name} sub={'de ' + handleOf(x.author)} onClick={() => x.look && close(() => openStyle(x.look, x))} />)}
    </div>
  );
  const field = (
    <form className={'sfield gbar' + (shell.on ? ' dbar' : '')} role="search" onSubmit={submit}>
      {I.search(false)}
      <input
        ref={input} type="text" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={SEARCH_MAX.text}
        placeholder="Buscar en Soulnet" aria-label="Buscar en Soulnet" value={writing ? txt : s.q} onFocus={write} onChange={(e) => setTxt(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } }}
      />
      {(writing ? txt : s.q) && <button type="button" className="gib" aria-label="Borrar el texto" onMouseDown={(e) => e.preventDefault()} onClick={wipe}>{I.close}</button>}
    </form>
  );
  return (
    <div className="scr gsearch">
      {body}
      <TopBar
        right={(
          <>
            {s.tab === 'posts' && <button type="button" className="gib" aria-label={grid ? 'Ver como feed' : 'Ver en cuadrícula'} onClick={turn}>{grid ? I.card : I.grid}</button>}
            <EnterPill />
          </>
        )}
      >
        <Seg items={SEARCH_TABS} value={s.tab} onChange={pickTab} label="Qué buscar" />
      </TopBar>
      {!shell.on && <FilterRow s={s} onOpen={openSheet} onClear={clear} />}
      <BottomNav me={me} at="search" />
      {shell.on ? (
        <>
          {shell.top && createPortal(
            <div className="dfield-w">
              {writing && <div className="sdim" onClick={() => close()} />}
              {field}
              {hints}
            </div>, shell.top,
          )}
          <PanelBody><FilterPanel key={s.tab} s={s} onChange={applyNow} onClear={clear} /></PanelBody>
        </>
      ) : (
        <>
          {writing && <div className="sdim" onClick={() => close()} />}
          <div className={'sfield-w' + (writing ? ' on' : '')} style={writing && kb ? { bottom: kb + 12 } : undefined}>
            {hints}
            {field}
          </div>
        </>
      )}
      {ov && ov.kind === 'sheet' && draft && <FilterSheet s={draft} only={ov.only} onChange={setDraft} onClose={() => close()} />}
    </div>
  );
}
