// Publicar un post (o una respuesta), en dos pasos:
// 1. Elegir el estilo y la versión, entre las que el usuario puede ver. "Nuevo" lleva a la pantalla de creación de
//    estilos, donde también se puede escribir el post y agregarle fotos y videos para ver cómo queda; al guardar, se
//    vuelve al paso 2 con el estilo nuevo y con todo lo que se haya puesto.
// 2. Escribir: el texto del post, con una tipografía a elegir entre las del estilo (primero) y tus fuentes guardadas,
//    y debajo, agregar fotos o videos. Nada más: no hay pestañas ni botón "Listo". Se publica directamente, y se puede
//    volver al paso 1 sin perder lo escrito.
// Citar (`?quote=<id>`, desde el pie de un post): arranca en el paso 2 con el último estilo y la última versión que usaste
// (si no tenés ningún estilo, eligiendo), y tu post muestra la cita al final, con un "×" para quitarla. Atrás lleva a
// elegir el estilo, con lo escrito y con la cita.
// Cada paso tiene su entrada en el historial (Atrás del sistema vuelve al paso anterior). Al publicar, los pasos se
// sacan del historial: Atrás nunca vuelve a un formulario ya completado.
import { useEffect, useMemo, useRef, useState } from 'react';
import { clean, cleanGallery, parasOf } from '@soulnet/model/clean';
import { GAL_MAX, FMAP } from '@soulnet/model/constants';
import { paraAt, fromKey } from '@soulnet/model/runs';
import { bodyCss } from '../../render/look.js';
import { fontFamilyOf, registerFonts } from '../../render/fontreg.js';
import { PostCard, AroundBehind, Runs } from '../../components/Post.jsx';
import { StillActions } from '../../components/icons.jsx';
import Gallery from '../../components/Gallery.jsx';
import RichText from '../../editor/RichText.jsx';
import { readMedia } from '../../editor/media.js';
import Editor from '../../App.jsx';
import FeedView from '../FeedView.jsx';
import { api, authCode } from '../api.js';
import { keepDraft } from '../enter.js';
import { styleOf, handleOf, asSample, toPost } from '../convert.js';
import { ref } from '../files.js';
import { useApp, lastStyle, setLastStyle } from '../ctx.js';
import { replace } from '../router.js';
import { clearCache, feedPreview, peek } from '../store.js';
import Quote from '../../components/Quote.jsx';
import { ensureFile } from '../upload.js';
import SaveSheet, { nextName, saveStyleDoc, loadVersion } from '../SaveSheet.jsx';
import { TopBar, BackBtn, StyleTile, I, Loading, ErrorNote, PostNode } from '../ui.jsx';
import { vt } from '../vt.js';
import { bgHex } from '@soulnet/model/color';

const EMPTY = { runs: [], gallery: null, media: {} };
const NOACT = { onLike: () => {}, onStyle: () => {}, onShare: () => {}, noOpen: true };
const keepFocus = (e) => e.preventDefault(); // tocar la barra no cierra el teclado ni pierde la selección
let staleSeen = null;

// Con un post se publican solo versiones de post: las de perfil se usan en el perfil (o se convierten desde Mis estilos).
// Un estilo que solo tiene versiones de perfil no aparece.
const postStyles = (list) => list
  .map((st) => ({ ...st, versions: st.versions.filter((v) => v.type === 'post') }))
  .filter((st) => st.versions.length && st.latest.type === 'post');

// reply: { top (el post que se responde), replies: [{ p, indent, line }] } o null. onExit: se cerró (respuestas).
// onDone(post): se publicó la respuesta.
export default function NewPost({ query = {}, reply = null, onExit, onDone }) {
  const app = useApp();
  // lo que se estaba escribiendo antes de salir a entrar con Google o Apple (enter.js), si era acá
  const [kept] = useState(() => (app.draft && (reply ? app.draft.replyTo === reply.top.id : !app.draft.replyTo) ? app.draft : null));
  // si la sesión vence mientras se escribe, se sigue escribiendo; al publicar se pide entrar
  const meLast = useRef(app.me || (kept && kept.me));
  if (app.me) meLast.current = app.me;
  const me = meLast.current || { displayName: '', username: '' };
  const k = useMemo(() => Math.random().toString(36).slice(2), []);
  const [step, setStep] = useState('choose'); // 'choose' | 'write' | 'create'
  const [styles, setStyles] = useState(kept ? [kept.style] : null);
  const [lib, setLib] = useState(null); // todos tus estilos, para la pantalla de creación
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(kept ? kept.sel : null); // { id, n }
  const [full, setFull] = useState(kept ? { [`${kept.sel.id}:${kept.sel.n}`]: kept.version } : {}); // `${id}:${n}` -> versión con sus datos
  const [draft, setDraft] = useState(kept ? kept.draft : EMPTY);
  const [fonts, setFonts] = useState([]);
  const [cur, setCur] = useState('base');
  const [galIdx, setGalIdx] = useState(0);
  const [sheet, setSheet] = useState(null);
  // la versión de la que parte la pantalla de creación ("+" en las versiones) o null ("Nuevo": un estilo nuevo)
  const [createBase, setCreateBase] = useState(null);
  const [busy, setBusy] = useState(false);
  // el post que se cita (o null): llega desde el pie del post (ya cargado) o se pide a la API
  const quoteId = !reply && query.quote ? query.quote : null;
  const [quote, setQuote] = useState(() => {
    if (kept) return kept.quote;
    const q = quoteId && peek.get(quoteId);
    return q && !q.deleted ? q : null;
  });
  const textRef = useRef(null);
  const fileRef = useRef(null);
  const galAtReq = useRef(null);
  const scrRef = useRef(null);
  const writeFeed = useRef(null);
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const stepRef = useRef(step);
  stepRef.current = step;
  // la pantalla de creación sube y baja; entre elegir y escribir se avanza o se vuelve
  const toStep = (st, back) => {
    const from = stepRef.current;
    if (from === st) return;
    vt(() => setStep(st), st === 'create' ? 'up' : from === 'create' ? 'down' : back ? 'back' : 'fwd', { flat: st === 'create' || from === 'create' });
  };

  // ---------- historial: cada paso, una entrada ----------
  const depth = () => (history.state && history.state.pf && history.state.k === k ? history.state.d : 0);
  const goStep = (st) => {
    history.pushState({ pf: st, k, d: depth() + 1 }, '', location.href);
    toStep(st, false);
  };
  const after = useRef(null);
  // salir de los pasos (publicar): se sacan sus entradas y después se va al destino
  const exit = (fn) => {
    const d = depth();
    if (d > 0) { after.current = fn; history.go(-d); } else fn();
  };
  useEffect(() => {
    const st = history.state;
    // al recargar la página en medio de un paso, se vuelve al principio
    if (st && st.pf && st.k !== k && staleSeen !== st.k) { staleSeen = st.k; history.go(-st.d); }
    // una respuesta arranca con su propia entrada (Atrás desde el paso 1 la cierra)
    if (reply && !depth()) history.pushState({ pf: 'choose', k, d: 1 }, '', location.href);
    const on = () => {
      const f = after.current;
      if (f) { after.current = null; f(); return; }
      const s = history.state;
      if (s && s.pf && s.k === k) toStep(s.pf, true);
      else if (reply) { if (exitRef.current) exitRef.current(); } else toStep('choose', true);
    };
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- tus estilos y tus fuentes ----------
  const loadStyles = async (extra) => {
    const mine = (await api.myStyles()).map((x) => x.style);
    let list = mine;
    // un estilo que llega desde la hoja de Estilo de otro post (o el último que usaste), aunque no esté guardado
    for (const id of extra) {
      if (id && !list.some((x) => x.id === id)) {
        try { list = [await api.style(id), ...list]; } catch { /* no existe o no se puede ver */ }
      }
    }
    setFull((f) => {
      const o = { ...f };
      for (const st of list) o[`${st.id}:${st.latest.number}`] = st.latest;
      return o;
    });
    setLib(list);
    const posts = postStyles(list);
    setStyles(posts);
    return posts;
  };
  // se piden al abrir y, si faltaban porque la sesión había vencido, al volver a entrar
  const loaded = useRef(!!kept);
  useEffect(() => {
    if (kept && app.me) loadStyles([kept.sel.id]).catch(() => { /* queda el que se estaba usando */ });
    if (kept) {
      if (!(history.state && history.state.k === k && history.state.pf === 'write')) goStep('write');
      app.resumed(pendingPublish()); // si no se llegó a entrar, se vuelve a pedir
      return undefined;
    }
    if (loaded.current) return undefined;
    let off = false;
    (async () => {
      try {
        const ls = lastStyle();
        const list = await loadStyles([query.style, (reply || quoteId) && ls ? ls.styleId : null]);
        if (off) return;
        loaded.current = true;
        setErr(null);
        const want = query.style ? { id: query.style, n: +query.v || 0 } : ls ? { id: ls.styleId, n: ls.n } : null;
        const st = (want && list.find((x) => x.id === want.id)) || list[0];
        if (st) {
          const n = want && want.id === st.id && st.versions.some((v) => v.number === want.n) ? want.n : st.latest.number;
          setSel({ id: st.id, n });
          // una respuesta o una cita arranca escribiendo, con el último estilo que usaste
          if (reply || quoteId) goStep('write');
        }
      } catch (e) {
        if (off) return;
        // la sesión venció: se pide entrar y se sigue acá; si no, se cierra
        if (authCode(e)) app.fail(e, { do: reply ? 'reply' : 'stay', id: reply && reply.top.id, why: quoteId ? 'citar este post' : reply ? 'responder' : 'publicar', onCancel: () => history.back() });
        else setErr(e);
      }
    })();
    api.myFonts().then((l) => { if (!off) { registerFonts(l); setFonts(l); } }).catch(() => {});
    // el post que se cita, si no llegó ya cargado (por ejemplo, al recargar la página)
    if (quoteId && !quote && !kept) {
      api.post(quoteId).then((raw) => {
        if (off) return;
        const q = toPost(raw);
        if (q.deleted) app.toast('Ese post fue borrado: no se puede citar.');
        else setQuote(q);
      }).catch((e) => { if (!off) app.toast(e.message); });
    }
    return () => { off = true; };
  }, [app.epoch]); // eslint-disable-line react-hooks/exhaustive-deps

  // los datos de la versión elegida
  const key = sel && `${sel.id}:${sel.n}`;
  useEffect(() => {
    if (!key || full[key]) return;
    api.version(sel.id, sel.n).then((v) => setFull((f) => ({ ...f, [key]: v }))).catch((e) => app.toast(e.message));
  }, [sel, key, full, app]);
  const st = styles && sel && styles.find((x) => x.id === sel.id);
  const v = key ? full[key] : null;
  const ver = st && st.versions.find((x) => x.number === sel.n);
  const { s, assets } = useMemo(() => (v ? styleOf(v) : { s: null, assets: {} }), [v]);

  // ---------- escribir ----------
  useEffect(() => {
    if (step !== 'write') return undefined;
    // al entrar a escribir, el teclado
    const raf = requestAnimationFrame(() => { if (textRef.current) textRef.current.focus(); });
    // el teclado del celular achica la pantalla visible: la barra de abajo queda arriba del teclado
    const vv = window.visualViewport;
    const el = scrRef.current;
    let lastH = 0;
    const fit = () => {
      if (!el || !vv) return;
      el.style.bottom = 'auto';
      el.style.height = vv.height + 'px';
      el.style.transform = `translateY(${vv.offsetTop}px)`;
      // si el teclado se abre o se cierra, el espacio libre cambia: tu post vuelve a quedar en su centro
      if (lastH && Math.abs(vv.height - lastH) > 40) requestAnimationFrame(() => { if (writeFeed.current) writeFeed.current.center('mine'); });
      lastH = vv.height;
    };
    if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit(); }
    return () => {
      cancelAnimationFrame(raf);
      if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); }
    };
  }, [step]);

  const onRuns = (r) => setDraft((d) => {
    // si desaparecen párrafos, la galería queda después del último que exista
    const P = parasOf(r);
    return { ...d, runs: r, gallery: d.gallery && d.gallery.at > P ? { ...d.gallery, at: P } : d.gallery };
  });
  const pickMedia = () => {
    // una galería nueva va después del párrafo donde está el cursor
    galAtReq.current = textRef.current ? paraAt(draft.runs, textRef.current.caret()) : parasOf(draft.runs);
    fileRef.current.value = '';
    fileRef.current.click();
  };
  const onFiles = async () => {
    const files = [...(fileRef.current.files || [])];
    if (!files.length) return;
    const g0 = draft.gallery;
    const ids = [...Object.keys(draft.media), ...(g0 ? g0.items.map((x) => x.id) : [])].map((x) => +x.slice(1) || 0);
    const { add, notes } = await readMedia(files, GAL_MAX - (g0 ? g0.items.length : 0), Math.max(0, ...ids) + 1);
    if (notes.length) app.toast(notes.join(' '));
    if (!add.length) return;
    setDraft((d) => {
      const media = { ...d.media };
      for (const a of add) media[a.item.id] = a.url;
      const base = d.gallery || { at: galAtReq.current ?? parasOf(d.runs), items: [] };
      return { ...d, media, gallery: cleanGallery({ ...base, items: [...base.items, ...add.map((a) => a.item)] }, d.runs) };
    });
  };

  // si la sesión venció, se pide entrar y se publica después; lo escrito no se pierde, tampoco si hay que salir a la
  // página de Google o Apple
  const pendingPublish = () => ({
    do: 'publish', why: reply ? 'responder' : 'publicar',
    keep: () => keepDraft({ draft, sel, style: st, version: v, quote, replyTo: reply ? reply.top.id : null, me: { displayName: me.displayName, username: me.username } }),
  });
  const sending = useRef(false); // un post se publica una sola vez (`busy` recién cambia al volver a dibujar)
  const publish = async () => {
    if (!v || sending.current) return;
    if (!draft.runs.some((r) => r.t.trim())) { app.toast('Escribí algo antes de publicar.'); return; }
    const pending = pendingPublish();
    if (!app.gate(pending)) return;
    sending.current = true;
    setBusy(true);
    try {
      // las fotos y videos se suben directo al almacenamiento; el post guarda solo sus ids
      const media = {};
      if (draft.gallery) {
        for (const it of draft.gallery.items) {
          if (!draft.media[it.id]) throw new Error('Falta un archivo de la galería.');
          media[it.id] = await ensureFile(it.type, draft.media[it.id]);
        }
      }
      const p = await api.createPost({
        styleVersionId: v.id, text: draft.runs, gallery: draft.gallery, media,
        ...(reply ? { replyToId: reply.top.id } : {}), ...(quote ? { quoteId: quote.id } : {}),
      });
      setLastStyle({ styleId: v.styleId, n: v.number, name: v.styleName, bg: bgHex(s), accent: s.accent });
      clearCache();
      app.toast(reply ? 'Se publicó tu respuesta.' : 'Se publicó tu post.');
      // después de publicar se ve ese post (Atrás lleva a donde estabas antes de tocar "+"); después de responder,
      // se sigue en la misma pantalla de respuestas
      if (reply) exit(() => onDone(p));
      else exit(() => replace('/post/' + p.id));
    } catch (e) {
      sending.current = false;
      app.fail(e, pending);
    } finally {
      setBusy(false);
    }
  };
  // se entró para publicar
  const taken = useRef(null);
  useEffect(() => {
    const a = app.intent;
    if (!a || a.do !== 'publish' || taken.current === a || !app.me || step !== 'write' || !v) return;
    taken.current = a;
    app.setIntent(null);
    publish();
  }); // (se mira en cada cambio: depende de lo que ya se cargó)

  // ---------- crear un estilo o una versión nueva ----------
  const openCreate = (b) => { setCreateBase(b); goStep('create'); };
  const draftOf = (doc) => ({ runs: doc.runs, gallery: doc.gallery, media: doc.media });
  const saveNew = async (doc, name, vname) => {
    setBusy(true);
    try {
      // si se partió de una versión (elegida con "+" o en Estilos → Mis estilos), se crea una versión nueva de ese estilo
      const nv = await saveStyleDoc({ base: doc.base, doc, name, vname });
      await loadStyles([]);
      setFull((f) => ({ ...f, [`${nv.styleId}:${nv.number}`]: nv }));
      setSel({ id: nv.styleId, n: nv.number });
      setDraft(draftOf(doc));
      setSheet(null);
      app.toast(doc.base ? `Se creó la versión ${nv.number} de ${nv.styleName}. Ya podés publicar con ella.` : `Se creó el estilo ${nv.styleName}. Ya podés publicar con él.`);
      // la pantalla de creación se reemplaza por el paso de escribir (Atrás no vuelve a ella)
      history.replaceState({ pf: 'write', k, d: depth() }, '', location.href);
      toStep('write', false);
    } catch (e) {
      app.fail(e, { do: 'retry', why: 'guardar este estilo', run: () => saveNew(doc, name, vname) });
    } finally {
      setBusy(false);
    }
  };

  // ---------- la vista previa ----------
  const meta = { name: me.displayName, handle: '@' + me.username, time: 'ahora', avatar: ref(me.avatar) };
  // la cita, al final de tu post: el "×" la quita y el post pasa a ser un post común. Tocarla no hace nada.
  const quoteNode = quote && <Quote q={quote} onRemove={() => setQuote(null)} keepFocus={step === 'write'} />;
  const mineNode = (body, tap) => (
    <div className={tap ? 'np-tap' : 'np-mine'} {...(tap ? {
      role: 'button', tabIndex: 0, 'aria-label': 'Escribir el post con este estilo', onClick: tap,
      onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } },
    } : {})}>
      <AroundBehind s={s} assets={assets} />
      <PostCard s={s} assets={assets} meta={meta} body={body} footer={<StillActions />} quote={quoteNode} />
    </div>
  );
  const galEl = draft.gallery && s && (
    <Gallery items={draft.gallery.items} s={s} srcOf={(id) => draft.media[id] || null} index={galIdx} onIndex={setGalIdx} noFocusTap />
  );
  const items = (mine) => {
    const it = mine ? [{ key: 'mine', s, assets, node: mine }] : [];
    if (!reply) return it;
    return [
      { key: reply.top.id, s: reply.top.s, assets: reply.top.assets, node: <PostNode p={reply.top} act={NOACT} /> },
      ...it,
      ...reply.replies.map((r) => ({ key: r.p.id, s: r.p.s, assets: r.p.assets, indent: r.indent, line: r.line, node: <PostNode p={r.p} act={NOACT} /> })),
    ];
  };
  const title = reply ? `Responder a ${handleOf(reply.top.author)}` : 'Nuevo post';
  // tu post se centra en el espacio libre: entre la barra de arriba y la hoja para elegir el estilo (paso 1) o la barra
  // para escribir (paso 2, que queda arriba del teclado)
  const freeArea = (st) => {
    const scr = st.closest('.scr');
    const r = st.getBoundingClientRect();
    const bar = scr && scr.querySelector('.gtop');
    const sh = scr && scr.querySelector('.npsheet, .wbar');
    return {
      top: bar ? bar.getBoundingClientRect().bottom - r.top : 0,
      bottom: sh ? r.bottom - sh.getBoundingClientRect().top : 0,
    };
  };

  // ---------- pantalla de creación ----------
  if (step === 'create') {
    const preview = reply
      ? [asSample(reply.top), null, ...reply.replies.filter((r) => !r.p.deleted).map((r) => ({ ...asSample(r.p), indent: r.indent, line: r.line }))]
      : feedPreview();
    return (
      <>
        <Editor
          preview={preview} reply={!!reply} me={meta} quote={quote} onRemoveQuote={() => setQuote(null)}
          doc={{
            ...(createBase ? styleOf(createBase) : { s: clean(null), assets: {} }),
            runs: draft.runs.length ? draft.runs : [{ t: '', s: 'base' }], gallery: draft.gallery, media: draft.media, base: createBase,
          }}
          lib={{ styles: lib, load: loadVersion }}
          primaryLabel="Guardar" busy={busy}
          onPrimary={(doc) => setSheet({ doc })}
          // al cancelar se vuelve a elegir el estilo, con lo que se haya escrito
          onClose={(doc) => { setDraft(draftOf(doc)); history.back(); }}
        />
        {sheet && <SaveSheet base={sheet.doc.base} initial={sheet.doc.base ? '' : nextName(lib)} busy={busy} onSave={(n, vn) => saveNew(sheet.doc, n, vn)} onClose={() => setSheet(null)} />}
      </>
    );
  }

  // ---------- 2. escribir ----------
  if (step === 'write' && s) {
    const ck = fromKey(cur || 'base');
    const styleFonts = [null, ...s.textStyles];
    const famOf = (t) => fontFamilyOf(t && t.font !== 'base' ? t.font : s.font);
    const nItems = draft.gallery ? draft.gallery.items.length : 0;
    const body = (
      <RichText
        ref={textRef} runs={draft.runs} s={s} editable onRuns={onRuns} onFocusChange={() => {}} onCurStyle={(x) => setCur(x || 'base')}
        gal={galEl} galAt={draft.gallery ? draft.gallery.at : null}
      />
    );
    return (
      <div className={'scr npw' + (reply ? '' : ' npd')} ref={scrRef}>
        <FeedView ref={writeFeed} items={items(mineNode(body))} padTop={70} centerFirst={!reply} focusKey="mine" view={freeArea} className="npw-feed" />
        <TopBar
          left={<BackBtn label="Volver a elegir el estilo" onClick={() => history.back()} />}
          right={<button type="button" className="gbtn light sm gpub" disabled={busy} onClick={publish}>{busy ? 'Publicando…' : 'Publicar'}</button>}
        >
          <span className="gtitle">{title}</span>
        </TopBar>
        <section className="gbar wbar" aria-label="Escribir" onPointerDown={keepFocus} onMouseDown={keepFocus}>
          <div className="wfonts" role="toolbar" aria-label="Tipografía">
            {styleFonts.map((t) => {
              const id = t ? t.id : 'base';
              return (
                <button key={id} type="button" className="wchip" aria-pressed={ck.s === id && !ck.f ? 'true' : 'false'}
                  style={{ fontFamily: famOf(t) }} onClick={() => textRef.current.applyStyle(id)}>
                  {t ? t.name : 'Base'}
                </button>
              );
            })}
            {fonts.filter((f) => FMAP[f.id] || fontFamilyOf(f.id)).map((f) => (
              <button key={'f:' + f.id} type="button" className="wchip saved" aria-pressed={ck.f === f.id ? 'true' : 'false'}
                aria-label={`${f.name} (de tus fuentes guardadas)`} style={{ fontFamily: fontFamilyOf(f.id) }} onClick={() => textRef.current.applyFont(f.id)}>
                {f.name}
              </button>
            ))}
          </div>
          <button type="button" className="wgal" disabled={nItems >= GAL_MAX} onClick={pickMedia}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="14" height="13" rx="2" /><path d="M7 3.5h11.5a2 2 0 0 1 2 2V17" /><path d="m3 16 4-4 3.5 3.5 2-2L17 18" /></svg>
            <span>{nItems ? `Agregar fotos o videos (${nItems} de ${GAL_MAX})` : 'Agregar fotos o videos'}</span>
          </button>
        </section>
        <input type="file" ref={fileRef} accept="image/*,video/*" multiple hidden onChange={onFiles} />
      </div>
    );
  }

  // ---------- 1. elegir el estilo ----------
  const hasText = draft.runs.some((r) => r.t.trim());
  const preview = s ? mineNode(
    hasText
      ? <div className="pb" style={bodyCss(s)}><Runs runs={draft.runs} s={s} /></div>
      : <div className="pb" style={{ ...bodyCss(s), opacity: 0.55 }}>Tocá acá para escribir…</div>,
    () => { if (v) goStep('write'); },
  ) : null;
  return (
    <div className={'scr' + (reply ? '' : ' npd')}>
      <FeedView items={items(preview)} padTop={70} centerFirst={!reply} focusKey={preview ? 'mine' : null} view={freeArea} className="np-prev" />
      <TopBar left={<BackBtn label="Cerrar" onClick={() => history.back()} />} right={<span className="gib" />}>
        <span className="gtitle">{title}</span>
      </TopBar>
      <section className="npsheet" aria-label="Elegir estilo">
        <h2 className="gh2">¿Con qué estilo?</h2>
        {err && <ErrorNote error={err} />}
        {!styles && !err && <Loading />}
        {styles && (
          <div className="nprow" role="list">
            {styles.map((x) => (
              <button key={x.id} type="button" role="listitem" className="nptile" aria-pressed={sel && sel.id === x.id ? 'true' : 'false'}
                onClick={() => setSel({ id: x.id, n: x.latest.number })}>
                <StyleTile s={styleOf(x.latest).s} size={72} ring={sel && sel.id === x.id} />
                <span>{x.name}</span>
              </button>
            ))}
            <button type="button" role="listitem" className="nptile" onClick={() => openCreate(null)}>
              <span className="stile new" aria-hidden="true" style={{ width: 72, height: 72 }}>{I.plus}</span>
              <span>Nuevo</span>
            </button>
          </div>
        )}
        {styles && !styles.length && <p className="gp">Todavía no tenés estilos. Tocá Nuevo para crear uno, o guardá el de un post desde su pie.</p>}
        {st && (
          <div className="npvers">
            <span className="gcap">Versión</span>
            <div className="npchips">
              {st.versions.slice().reverse().map((x) => (
                <button key={x.id} type="button" aria-pressed={x.number === sel.n ? 'true' : 'false'} onClick={() => setSel({ id: st.id, n: x.number })}>
                  v{x.number}{x.name ? ' · ' + x.name : ''}{x.isPublic ? '' : ' · privada'}
                </button>
              ))}
              {/* modificar la versión elegida: la pantalla de creación con este estilo y esta versión */}
              <button type="button" className="npplus" disabled={!v} aria-label={v ? `Modificar ${st.name}, v${sel.n}: crea una versión nueva` : 'Modificar esta versión'} onClick={() => openCreate(v)}>
                {I.plus}
              </button>
            </div>
            {ver && !ver.isPublic && <p className="gp">Esta versión todavía es privada. Al publicar el post pasa a ser pública y ya no vuelve atrás.</p>}
          </div>
        )}
        {v && <p className="gp">{hasText ? 'Tocá tu post para seguir escribiendo.' : 'Tocá tu post para escribir.'}</p>}
      </section>
    </div>
  );
}
