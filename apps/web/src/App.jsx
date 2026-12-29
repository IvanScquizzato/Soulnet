// Editor de posts de Soulnet (mobile first): barra superior, vista previa (la feed real con tu post) y panel inferior.
// Es la pantalla de creación de estilos, con todas las pestañas: toda modificación de un estilo pasa por acá y al
// guardar crea una versión nueva (o un estilo nuevo). Escribir y publicar un post es otra pantalla (app/screens/NewPost.jsx).
// Parte de una versión (`doc.base`) o de cero (null). Con `lib`, en Estilos → Mis estilos se elige otro estilo y otra
// versión de la que partir: al guardar se crea una versión nueva de ese estilo.
// Con un estilo de perfil (`doc.s.type`) es el editor de perfil (docs/editor-de-perfil.md): la vista previa es tu perfil con
// tus primeros posts debajo, sin Galería y con las pestañas Tarjeta y Pestañas.
// En una ventana de escritorio (app/desk.js) tiene otra disposición: la barra de arriba con las pestañas (editor/DeskBar.jsx),
// las capas a la izquierda (DeskLayers.jsx), la vista previa en el marco de una pantalla (DeskStage.jsx) y el inspector a la
// derecha (Inspector.jsx). La feed es la misma: al cambiar de una disposición a la otra no se pierde nada.
// Sin `onClose` es el editor suelto del prototipo (guarda en el navegador).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { clean, cleanRuns, cleanAssets, cleanGallery, parasOf, usedAssets, userFonts, TSDEF } from '@soulnet/model/clean';
import { IMGURL, INHP, MAX_ANIMS, MAX_BIO, MAX_DEPTH, ANIMDEF, AFXN, spacesOf, GAL_MAX, fontSize } from '@soulnet/model/constants';
import { postContrast, profileContrast } from '@soulnet/model/color';
import { asType, postToProfile } from '@soulnet/model/profile';
import { resolveKeep, storedH } from '@soulnet/model/keep';
import { inside } from '@soulnet/model/shapes';
import {
  byId, kidsOf, depthOf, heightOf, grpOf, inSub, absBox, roots, aroundOf, rootOf, siblings, newId, elNames,
} from '@soulnet/model/tree';
import { PRESETS, SAMPLE, DEFAULT_RUNS, withPalette, surprise, presetWith } from '@soulnet/model/presets';
import { dropStyle, paraAt } from '@soulnet/model/runs';
import { feedF, morph, hasAnim, paintFondo, profileScroll, focusOf } from './render/feed.js';
import { setStage, setProfileP, setSlotVars, slotsP, setFeedTick, clearFeedTick, setFeedAnimated } from './render/anim.js';
import { galPlay } from './render/gallery.js';
import { profileOverhang, spacePosts } from './render/gap.js';
import { nameCss } from './render/look.js';
import { useMyFonts } from './render/fontreg.js';
import { PostCard, AroundBehind, SampleSlot } from './components/Post.jsx';
import { ProfileHead, bioCss } from './components/Profile.jsx';
import Quote from './components/Quote.jsx';
import Gallery from './components/Gallery.jsx';
import { SoloCtx } from './components/Layers.jsx';
import Handles, { posRange } from './components/Handles.jsx';
import { useDesk } from './app/desk.js';
import RichText from './editor/RichText.jsx';
import NameEdit from './editor/NameEdit.jsx';
import { Control } from './editor/Controls.jsx';
import { ScopeRow, NewMenu, TsBar, DataSheet } from './editor/Panel.jsx';
import DeskBar from './editor/DeskBar.jsx';
import DeskLayers from './editor/DeskLayers.jsx';
import { FRAMES, FrameOverlay, FloatBar, dragLayer, frameIn } from './editor/DeskStage.jsx';
import Inspector from './editor/Inspector.jsx';
import { cleanProfile, TOOLS, PROFILE_TOOLS, T_ESTILOS, T_TEXTO, T_GALERIA, T_TARJETA, T_PESTANAS, T_ELEMENTOS, T_ANIM, BYS, fixedAnim } from './editor/tools.js';
import { readImage } from './editor/images.js';
import { readMedia, idbGet } from './editor/media.js';

const STORE_KEY = 'soulnet-demo-v2';
const MINE_META = { name: 'Vos', handle: '@tu.usuario', time: 'ahora', likes: 0, comments: 0 };

// el documento inicial que llega de la aplicación: { s, runs, assets, gallery, media }; en un perfil, `runs` es la bio
function fromDoc(d) {
  const s = clean(d.s);
  if (s.type === 'profile') return { s, runs: cleanRuns(d.runs, MAX_BIO) || [], assets: { ...(d.assets || {}) }, gallery: null, media: {} };
  const runs = cleanRuns(d.runs) || DEFAULT_RUNS.map((r) => ({ ...r }));
  return { s, runs, assets: { ...(d.assets || {}) }, gallery: cleanGallery(d.gallery, runs), media: { ...(d.media || {}) } };
}

function loadSaved() {
  const out = { s: clean(null), runs: DEFAULT_RUNS.map((r) => ({ ...r })), assets: {}, gallery: null };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved) {
      out.s = clean(saved.s);
      out.assets = cleanAssets(saved.assets);
      const r = cleanRuns(saved.runs);
      if (r) out.runs = r;
      // la galería guarda solo los ids; los archivos están en IndexedDB
      out.gallery = cleanGallery(saved.g, out.runs);
    }
  } catch { /* datos guardados inválidos: se arranca de cero */ }
  return out;
}

// qué elementos muestra cada capa de puntos (components/Handles.jsx)
const IN_CARD = ['post', 'around'];
const IN_TABS = ['tabs'];
const IN_FEED = ['feed'];

const firstPost = (s) => (s.layers.find((l) => l.space === 'post') || s.layers[0]).id;
// copia de la lista de elementos para modificarla sin tocar el estado
const copyLayers = (s) => s.layers.map((l) => ({ ...l, ...(l.inh ? { inh: [...l.inh] } : {}), ...(l.anims ? { anims: l.anims.map((a) => ({ ...a })) } : {}) }));

const ICON = {
  estilos: <svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="3.5" /><rect x="4" y="13" width="7" height="7" rx="3.5" /><rect x="13" y="13" width="7" height="7" rx="2" /></svg>,
  texto: <svg viewBox="0 0 24 24"><path d="M5 7V5h14v2M12 5v14M9 19h6" /></svg>,
  elementos: <svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M4 14 14 4M8 20 20 8M14 20l6-6" /></svg>,
  marco: <svg viewBox="0 0 24 24"><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" /></svg>,
  anim: <svg viewBox="0 0 24 24"><circle cx="15" cy="12" r="5" /><path d="M3 8h5M2 12h6M3 16h5" /></svg>,
  tarjeta: <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="8.5" cy="11" r="2.3" /><path d="M13.5 10H18M13.5 13.5h3M6 16h5" /></svg>,
  pestanas: <svg viewBox="0 0 24 24"><rect x="2.5" y="8" width="19" height="8" rx="4" /><rect x="5" y="10.2" width="6" height="3.6" rx="1.8" fill="currentColor" /><path d="M14 12h1M18 12h.5" /></svg>,
  galeria: <svg viewBox="0 0 24 24"><rect x="3" y="7" width="14" height="13" rx="2" /><path d="M7 3.5h11.5a2 2 0 0 1 2 2V17" /><path d="m3 16 4-4 3.5 3.5 2-2L17 18" /></svg>,
};
const EYE = <svg className="ey" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const TRASH = <svg className="tr" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>;
const vkey = (v) => (v ? v.styleId + ':' + v.number : null);
const LOCK = <svg className="lk" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;

// preview: los posts de la vista previa, con null en el lugar de tu post (cada uno puede traer `indent` y `line`, como en
// las respuestas). reply: es una respuesta. lib: { styles, load(styleId, n) } (tus estilos, para Mis estilos).
// onClose(doc) recibe el documento tal como está (el texto y la galería que se pusieron para probar pasan al post).
// quote: el post que tu post cita (se ve al final, con un "×" que llama a onRemoveQuote); un toque sobre la cita elige
// el elemento del post que está debajo.
// En el editor de perfil: preview es [null, ...tus primeros posts]; doc.user: { name, handle, username, photo, stats };
// doc.edit: si se editan el nombre, la bio y la foto (desde Mis estilos, no). guard: un ref en el que queda una función que
// dice si hay cambios sin guardar.
export default function App({ doc, preview, me, title, primaryLabel, busy, onPrimary, onClose, reply, lib, quote, onRemoveQuote, guard }) {
  const appMode = !!onClose;
  const init = useMemo(() => (doc ? fromDoc(doc) : loadSaved()), []); // eslint-disable-line react-hooks/exhaustive-deps
  const type = init.s.type;
  const profile = type === 'profile';
  const canEdit = profile && !!doc.edit;
  const TL = profile ? PROFILE_TOOLS : TOOLS;
  // la feed de la vista previa: los posts de tu feed (o los de ejemplo) con tu post en el medio
  const FEED = useMemo(() => (preview && preview.includes(null) ? preview : profile ? [null] : SAMPLE), [preview, profile]);
  const MINE = FEED.indexOf(null);
  const mineMeta = useMemo(() => ({ ...MINE_META, ...(me || {}) }), [me]);

  // ---------- documento: { text, style, images, gallery } ----------
  const [s, setS] = useState(init.s);
  const [runs, setRuns] = useState(init.runs);
  const [assets, setAssets] = useState(init.assets);
  const [gallery, setGallery] = useState(init.gallery);
  // archivos de la galería ya cargados: id -> url (no son parte del post)
  const [media, setMedia] = useState(init.media || {});
  const sRef = useRef(s);
  const assetsRef = useRef(assets);
  const runsRef = useRef(runs);
  const galRef = useRef(gallery);
  const mediaRef = useRef(media);

  // el contenido del perfil que no es la bio: el nombre visible y la foto (una referencia o un data URL, o null)
  const [name, setName] = useState((doc && doc.user && doc.user.name) || '');
  const [photo, setPhotoState] = useState((doc && doc.user && doc.user.photo) || null);
  const photoRef = useRef(photo);
  const photos = useRef([photo]); // el historial guarda cuál, no la imagen

  // ---------- interfaz ----------
  const [tool, setTool] = useState(T_ESTILOS);
  const [tryTab, setTryTab] = useState('posts'); // en la pestaña Pestañas, el rótulo que se probó
  // la versión de la que se parte: cambia en Estilos → Mis estilos y vuelve con deshacer
  const [base, setBase] = useState(() => (doc && doc.base) || null);
  const baseRef = useRef(base);
  const vcache = useRef(new Map(base ? [[vkey(base), base]] : []));
  // cómo es cada versión que se cargó tal cual (del mismo tipo), para saber si cambió
  const looks = useRef(new Map(base && base.type === type ? [[vkey(base), JSON.stringify(init.s)]] : []));
  const [lastSub, setLastSub] = useState({});
  const [editTS, setEditTS] = useState('base');
  // el elemento elegido se recuerda por su id (la lista se reordena al meter o sacar elementos de otros)
  const [selId, setSelId] = useState(() => firstPost(init.s));
  const [soloReq, setSoloId] = useState(null);
  const [animState, setAnimState] = useState({ for: null, sel: null });
  const dk = useDesk().on;
  const [folded, setCollapsed] = useState(false);
  const collapsed = folded && !dk; // (en escritorio el inspector no se pliega)
  const [editing, setEditing] = useState(false);
  const [curRun, setCurRun] = useState(null);
  const [pop, setPop] = useState(null);
  const [sheet, setSheet] = useState(false);
  const [galSel, setGalSel] = useState(0);
  const [toast, setToast] = useState(null);
  const [, setHistTick] = useState(0);
  // en escritorio: el marco de la vista previa ('cel' | 'esc') y el espacio que tiene, el elemento bajo el mouse, el "+" abierto,
  // los atajos a la vista, la sección del inspector que hay que mostrar y si se están arrastrando archivos encima
  const [frame, setFrame] = useState('cel');
  const [room, setRoom] = useState(null);
  const [hover, setHover] = useState(null);
  const [addIn, setAddIn] = useState(null);
  const [keysOn, setKeysOn] = useState(false);
  const [secOpen, setSecOpen] = useState(null);
  const [dropOn, setDropOn] = useState(false);
  const fr = dk && room ? frameIn(frame, room.W, room.H) : null;

  const appRef = useRef(null);
  const stageRef = useRef(null);
  const feedRef = useRef(null);
  const fbgRef = useRef(null);
  const wrapRef = useRef(null);
  const cardOv = useRef(null);
  const tabsOv = useRef(null);
  const tagRef = useRef(null);
  const mineCardRef = useRef(null);
  const tabsRef = useRef(null);
  const nameRef = useRef(null);
  const photoInRef = useRef(null);
  const ctlRef = useRef(null);
  const barRef = useRef(null);
  const tschipsRef = useRef(null);
  const imgRef = useRef(null);
  const galInRef = useRef(null);
  const textRef = useRef(null);
  const slotEls = useRef([]);
  const slotRefFns = useMemo(() => FEED.map((_, i) => (el) => { slotEls.current[i] = el; }), [FEED]);
  const weights = useRef(FEED.map(() => 0));

  // ---------- selección ----------
  const layer = selId ? byId(s, selId) || null : null;
  // si el elegido ya no existe (deshacer, eliminar), queda elegido el primero del post
  useEffect(() => { if (selId && !byId(s, selId)) setSelId(firstPost(s)); }, [s, selId]);
  const noSel = !layer;
  const names = useMemo(() => elNames(s), [s]);
  const elTab = tool === T_ELEMENTOS || tool === T_ANIM;

  // "Mostrar solo": vista temporal; se apaga si el contenedor se queda sin nada dentro, al cambiar a otra pestaña
  // o al elegir algo de afuera
  const inSoloOf = (id) => (l) => {
    for (let p = l; p; p = p.in && byId(s, p.in)) if (p.id === id) return true;
    return false;
  };
  let soloId = soloReq;
  if (soloId) {
    const o = byId(s, soloId);
    if (!o || !kidsOf(s, o).length || !elTab || (layer && !inSoloOf(soloId)(layer))) soloId = null;
  }
  useEffect(() => { if (soloReq && !soloId) setSoloId(null); }, [soloReq, soloId]);
  const inSolo = soloId ? inSoloOf(soloId) : () => true;
  const soloAnc = (l) => !!soloId && l.id !== soloId && inSub(s, l, soloId);
  const soloDim = useMemo(() => (soloId
    ? (l) => {
      const anc = soloAnc(l);
      return { dim: !anc && !inSolo(l), anc };
    }
    : null), [soloId, s]); // eslint-disable-line react-hooks/exhaustive-deps

  // fila plegada: se abren los contenedores del elegido (y del aislado)
  const expanded = useMemo(() => {
    const e = new Set();
    const add = (id) => { for (let p = id && byId(s, id); p; p = p.in && byId(s, p.in)) e.add(p.id); };
    if (layer) add(layer.id);
    if (soloId) add(soloId);
    return e;
  }, [s, layer, soloId]);
  const rowVisible = (l) => {
    for (let p = l.in; p; p = (byId(s, p) || {}).in) if (!expanded.has(p)) return false;
    return true;
  };

  // ---------- animaciones del elegido ----------
  const parName = layer && layer.in ? names.get(rootOf(s, layer).id) : null;
  const fixed = layer ? fixedAnim(layer, parName, profile) : null;
  const animList = (layer && layer.anims) || [];
  let animSel = layer && animState.for === layer.id ? animState.sel : (animList.length ? 0 : fixed ? 'fixed' : null);
  if (animSel === 'fixed' && !fixed) animSel = animList.length ? 0 : null;
  if (typeof animSel === 'number' && animSel >= animList.length) animSel = animList.length ? animList.length - 1 : fixed ? 'fixed' : null;
  if (animSel === null && animList.length) animSel = 0;
  const anim = typeof animSel === 'number' ? animList[animSel] : null;
  const setAnimSel = (v) => setAnimState({ for: layer && layer.id, sel: v });

  const ts = s.textStyles.find((t) => t.id === editTS) || TSDEF;
  const tsMode = tool === T_TEXTO && editTS !== 'base' && s.textStyles.some((t) => t.id === editTS) ? 'extra' : 'base';
  const variant = tool === T_ESTILOS ? (lib ? 'mine' : 'main') : tool === T_TEXTO ? tsMode : tool === T_ELEMENTOS && layer ? layer.kind : tool === T_GALERIA ? (gallery ? 'main' : 'empty') : 'main';
  const T = TL.find((t) => t.id === tool);
  const subList = T.lists[variant] || T.lists.main || T.lists.fig;
  const subKey = T.id + ':' + variant;
  const sub = subList.some(([id]) => id === lastSub[subKey]) ? lastSub[subKey] : subList[0][0];
  const scopeMode = collapsed ? (elTab ? 'bg' : null) : tool === T_TEXTO ? 'ts' : elTab ? 'bg' : null;
  const bgEdit = tool === T_ELEMENTOS && !noSel && !editing;
  const feedEdit = bgEdit && layer.space === 'feed';
  const aroundEdit = bgEdit && layer.space === 'around';

  // ---------- lo que mantiene su forma: su alto se resuelve para el tamaño real del post y de la pantalla ----------
  const [boxes, setBoxes] = useState({ post: null, screen: null, tabs: null });
  useEffect(() => {
    const read = () => {
      const c = mineCardRef.current;
      const f = fbgRef.current;
      const t = tabsRef.current;
      setBoxes((b) => {
        const post = c ? { W: c.offsetWidth, H: c.offsetHeight } : null;
        const screen = f ? { W: f.clientWidth, H: f.clientHeight } : null;
        const tabs = t ? { W: t.offsetWidth, H: t.offsetHeight } : null;
        const same = (x, y) => (x && y ? x.W === y.W && x.H === y.H : x === y);
        return same(b.post, post) && same(b.screen, screen) && same(b.tabs, tabs) ? b : { post, screen, tabs };
      });
    };
    const ro = new ResizeObserver(read);
    if (mineCardRef.current) ro.observe(mineCardRef.current);
    if (fbgRef.current) ro.observe(fbgRef.current);
    if (tabsRef.current) ro.observe(tabsRef.current);
    read();
    return () => ro.disconnect();
  }, []);
  const rk = useMemo(() => resolveKeep(s, boxes.post, boxes.screen, boxes.tabs), [s, boxes]);
  const keepRef = useRef(rk);
  keepRef.current = rk;
  // "Mantener la forma": al prenderla o apagarla el elemento se ve igual (su alto se pasa a la otra medida)
  const setKeep = (on) => {
    const l = byId(sRef.current, selId);
    if (!l || !!l.keep === on) return;
    const R = (rk.ref && rk.ref.get(l.id)) || (() => {
      const c = l.space === 'feed' ? boxes.screen : l.space === 'tabs' ? boxes.tabs : boxes.post;
      return c || { W: 1, H: 1 };
    })();
    const h = on ? (l.h * R.H) / R.W : (l.h * R.W) / R.H;
    const patch = { keep: on, h: +Math.min(3, Math.max(0.02, h)).toFixed(3) };
    if (!on) patch.keep = undefined;
    patchLayer(l.id, patch, true);
  };

  // ---------- historial (el estilo y la galería; en un perfil, también la foto) ----------
  const hist = useRef({ list: [], i: -1 });
  const commit = useCallback((c = sRef.current) => {
    const h = hist.current;
    const j = JSON.stringify({ s: c, g: galRef.current, b: vkey(baseRef.current), ...(profile ? { p: photos.current.indexOf(photoRef.current) } : {}) });
    if (h.list[h.i] === j) return;
    h.list = h.list.slice(0, h.i + 1);
    h.list.push(j);
    if (h.list.length > 150) h.list.shift();
    h.i = h.list.length - 1;
    setHistTick((x) => x + 1);
  }, [profile]);
  useEffect(() => { commit(); }, [commit]);
  const go = (d) => {
    const h = hist.current;
    const n = h.i + d;
    if (n < 0 || n >= h.list.length) return;
    h.i = n;
    const o = JSON.parse(h.list[n]);
    const c = clean(o.s);
    sRef.current = c;
    setS(c);
    const g = cleanGallery(o.g, runsRef.current);
    galRef.current = g;
    setGallery(g);
    const b = o.b ? vcache.current.get(o.b) || null : null;
    baseRef.current = b;
    setBase(b);
    if (profile) { photoRef.current = photos.current[o.p] || null; setPhotoState(photoRef.current); }
    setHistTick((x) => x + 1);
  };
  const canUndo = hist.current.i > 0;
  const canRedo = hist.current.i < hist.current.list.length - 1;

  // ---------- cambios de estilo (todo pasa por clean) ----------
  const apply = (next, now) => {
    const c = clean(next);
    sRef.current = c;
    setS(c);
    if (now) commit(c);
    return c;
  };
  const set = (k, v, now) => apply({ ...sRef.current, [k]: v }, now);
  const setMany = (o) => apply({ ...sRef.current, ...o }, true);
  const setTS = (k, v, now) => apply({ ...sRef.current, textStyles: sRef.current.textStyles.map((t) => (t.id === editTS ? { ...t, [k]: v } : t)) }, now);
  const patchLayer = (id, patch, now) => {
    const cur = sRef.current;
    if (!byId(cur, id)) return;
    apply({ ...cur, layers: cur.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }, now);
  };
  // elegir un valor propio en un control vuelve propia la propiedad que se tomaba "Del grupo"
  const setLayer = (k, v, now) => {
    const l = byId(sRef.current, selId);
    if (!l) return;
    const patch = { [k]: v };
    if (l.inh && INHP.includes(k) && k !== 'inh') patch.inh = l.inh.filter((x) => x !== k);
    patchLayer(l.id, patch, now);
  };
  const setAnimK = (k, v, now) => {
    const l = byId(sRef.current, selId);
    if (!l || typeof animSel !== 'number' || !l.anims || !l.anims[animSel]) return;
    patchLayer(l.id, { anims: l.anims.map((a, i) => (i === animSel ? { ...a, [k]: v } : a)) }, now);
  };
  const rd = (c, k) => (c.an ? (anim || ANIMDEF)[k] : c.ts ? ts[k] : c.bl ? layer[k] : s[k]);
  const wr = (c, k, v, now) => (c.an ? setAnimK(k, v, now) : c.ts ? setTS(k, v, now) : c.bl ? setLayer(k, v, now) : set(k, v, now));

  // las tipografías que se pueden elegir además de las 13: tus fuentes guardadas y las que ya usa el estilo (o usaba al
  // abrirlo: si se cambian, se puede volver)
  const saved = useMyFonts();
  const usedFonts = useRef(new Set());
  for (const f of userFonts(s)) usedFonts.current.add(f);
  const ownFonts = [...saved.map((id) => [id, 'Tus fuentes']), ...[...usedFonts.current].filter((id) => !saved.includes(id)).map((id) => [id, 'De este estilo'])];

  const selectLayer = (id) => setSelId(id);
  const setFont = (id) => {
    const cur = fontSize(sRef.current.font);
    const nx = fontSize(id);
    setMany({ font: id, size: Math.round(Math.min(40, Math.max(12, (sRef.current.size * nx) / cur))) });
  };
  // aplicar un estilo completo: reemplaza todo menos los estilos de texto (agrega los que usan sus campos de texto)
  // (en un perfil, convertido)
  const applyPreset = (p) => {
    const c = apply(presetWith(profile ? postToProfile(clean(p)) : p, sRef.current.textStyles, runsRef.current), true);
    setSelId(firstPost(c));
  };
  const applyPal = (p) => apply(withPalette(sRef.current, p), true);
  const doSurprise = () => {
    const c = apply(surprise(sRef.current), true);
    setSelId(firstPost(c));
  };


  // Estilos → Mis estilos: partir de otra versión de uno de tus estilos. Reemplaza el estilo que se está armando (se
  // puede deshacer); al guardar se crea una versión nueva de ese estilo. Sus imágenes se renombran para no pisar las que
  // ya están.
  const pickVersion = async (styleId, n) => {
    try {
      const v = await lib.load(styleId, n);
      vcache.current.set(vkey(v), v);
      const cur = assetsRef.current;
      let nx = Math.max(0, ...Object.keys(cur).map((k) => +k.slice(1) || 0)) + 1;
      const map = {};
      const add = {};
      for (const [id, url] of Object.entries(v.images || {})) {
        const same = Object.keys(cur).find((k) => cur[k] === url);
        if (same) map[id] = same;
        else { map[id] = 'a' + nx++; add[map[id]] = url; }
      }
      if (Object.keys(add).length) {
        const na = { ...cur, ...add };
        assetsRef.current = na;
        setAssets(na);
      }
      // si es del otro tipo, se convierte
      const d = asType(clean(v.data), type);
      baseRef.current = v;
      setBase(v);
      const c = apply({ ...d, layers: d.layers.map((l) => (l.kind === 'image' && map[l.src] ? { ...l, src: map[l.src] } : l)) }, true);
      if (v.type === type) looks.current.set(vkey(v), JSON.stringify(c));
      setSelId(firstPost(c));
    } catch (e) { showToast((e && e.message) || 'No se pudo cargar esa versión.'); }
  };

  // Mis estilos → Nuevo estilo (en un perfil): se parte de Limpio y al guardar se crea un estilo nuevo
  const newStyle = () => {
    baseRef.current = null;
    setBase(null);
    const c = apply(cleanProfile(), true);
    setSelId(firstPost(c));
  };

  // ---------- estilos de texto ----------
  const addTS = (from) => {
    const cur = sRef.current;
    const used = [...cur.textStyles.map((t) => t.id), ...runsRef.current.map((r) => r.s)].map((x) => +String(x).slice(1) || 0);
    const id = 't' + (Math.max(0, ...used) + 1);
    const src = from === 'default' || from === 'base' ? null : cur.textStyles.find((t) => t.id === from);
    const baseName = (src ? src.name : 'Estilo').replace(/\s+\d+$/, '').slice(0, 14);
    const tsNames = cur.textStyles.map((t) => t.name);
    let n = src ? 2 : 1;
    while (tsNames.includes(baseName + ' ' + n)) n++;
    // predeterminado: hereda de Base, 1.25×, negrita y color de acento. Copiar Base = heredar todo de Base.
    const copy = src ? { ...src }
      : from === 'base' ? { font: 'base', scale: 1, color: 'text', bold: cur.bold, italic: cur.italic, upper: cur.upper, tracking: cur.tracking, fx: 'base' }
        : { font: 'base', scale: 1.25, color: 'accent', bold: true, italic: false, upper: false, tracking: 0, fx: 'base' };
    apply({ ...cur, textStyles: [...cur.textStyles, { ...copy, id, name: baseName + ' ' + n }] }, true);
    setEditTS(id);
    setTool(T_TEXTO);
  };
  const deleteTS = () => {
    const id = editTS;
    apply({ ...sRef.current, textStyles: sRef.current.textStyles.filter((t) => t.id !== id) }, true);
    const r = dropStyle(runsRef.current, id);
    runsRef.current = r;
    setRuns(r);
    setEditTS('base');
  };

  // ---------- elementos ----------
  // Lo nuevo va al frente de la misma ubicación que el elegido; si el elegido está dentro de otro elemento, dentro de
  // ese contenedor; si es un grupo, dentro del grupo. En un grupo, toma su color (figuras y texturas) o su estilo de texto.
  // Con `to` (el "+" de un grupo de las capas, en escritorio), al frente de esa ubicación y de primer nivel.
  const addLayer = (kind, extra, to) => {
    const cur = sRef.current;
    const sel = noSel || to ? null : byId(cur, selId);
    const sp = to || (sel ? sel.space : 'post');
    const par = sel ? (sel.kind === 'group' ? sel : sel.in ? byId(cur, sel.in) : null) : null;
    const G = par ? (par.kind === 'group' ? par : grpOf(cur, { in: par.id })) : null;
    const inh = G ? { fig: ['color'], tex: ['color'], text: ['ts'] }[kind] : null;
    const geo = { id: newId(cur), ...(par ? { in: par.id } : {}), ...(inh ? { inh } : {}), space: sp, shape: 'circle', x: 0.5, y: 0.5, w: 0.6, h: 0.6, soft: 0.3 };
    let el;
    if (kind === 'tex') el = { kind: 'tex', ...geo, shape: 'rect', w: 1, h: 1, soft: 0, tex: 'dots', color: cur.text, alpha: 0.15, scale: 18 };
    else if (kind === 'text') el = { kind: 'text', ...geo, shape: 'rect', soft: 0, w: 0.7, h: 0.22, text: 'Texto nuevo', ts: 'base', align: 'center' };
    else if (kind === 'image') {
      // la imagen arranca con su proporción original, al 60% de ancho de su referencia (post, pantalla o contenedor)
      const box = (sp === 'feed' ? fbgRef : sp === 'tabs' ? tabsRef : mineCardRef).current.getBoundingClientRect();
      const P = par ? absBox(cur, par) : { w: 1, h: 1 };
      const w = 0.6;
      const h = Math.min(2, (w * box.width * P.w) / (extra.ar || 1) / (box.height * P.h));
      el = { kind: 'image', ...geo, shape: 'rect', soft: 0, w, h: +h.toFixed(3), src: extra.src, fit: 'cover' };
    } else if (kind === 'group') el = { kind: 'group', ...geo, shape: 'rect', soft: 0, w: 1, h: 1, color: cur.accent, ts: 'base' };
    else el = { kind: 'fig', ...geo, color: cur.accent };
    // detrás del post quedaría escondida: asoma como un halo, igual que al pasarla a Alrededor
    if (to === 'around' && (kind === 'fig' || kind === 'tex')) { el.w = 1.12; el.h = 1.12; }
    apply({ ...cur, layers: [...cur.layers, el] }, true);
    setSelId(el.id);
    if (tool !== T_ELEMENTOS) setTool(T_ELEMENTOS);
  };

  // Mover el elegido: a 'feed' / 'around' / 'post' (en un perfil, también 'tabs'; de primer nivel) o dentro de otro elemento (su id).
  const moveTo = (t, id = selId) => {
    const cur = sRef.current;
    const a = copyLayers(cur);
    const tmp = { ...cur, layers: a };
    const l = byId(tmp, id);
    if (!l) return;
    if (spacesOf(cur).includes(t)) {
      if (!l.in && l.space === t) return;
      // al sacarlo de un contenedor conserva su lugar: su caja pasa a medirse sobre el post (o la pantalla)
      if (l.in) { Object.assign(l, absBox(tmp, l)); delete l.in; }
      if (l.space !== t) {
        // si pasa a Alrededor y quedaría escondido detrás del post, se agranda un poco para que asome como un halo
        if (t === 'around' && (l.kind === 'fig' || l.kind === 'tex') && Math.abs(l.x - 0.5) + l.w / 2 <= 0.5 && Math.abs(l.y - 0.5) + l.h / 2 <= 0.5) {
          l.w = Math.max(l.w, 1) + 0.12;
          l.h = Math.max(l.h, 1) + 0.12;
          l.x = 0.5;
          l.y = 0.5;
        }
        // lo que tiene dentro se va con él
        for (const k of a) if (k !== l && inSub(tmp, l, k.id)) k.space = t;
        l.space = t;
        delete l.front;
      }
    } else {
      const f = byId(tmp, t);
      if (!f || l.in === t || inSub(tmp, l, t) || depthOf(tmp, f) + 1 + heightOf(tmp, l) > MAX_DEPTH) return;
      const B = absBox(tmp, l);
      const P = absBox(tmp, f);
      const rw = B.w / P.w;
      const rh = B.h / P.h;
      l.in = t;
      delete l.front;
      if (f.kind === 'group') {
        // en un grupo conserva su lugar y su tamaño en pantalla
        l.x = +((B.x - (P.x - P.w / 2)) / P.w).toFixed(3);
        l.y = +((B.y - (P.y - P.h / 2)) / P.h).toFixed(3);
        l.w = +rw.toFixed(3);
        l.h = +rh.toFixed(3);
      } else {
        // en otro contenedor entra centrado: una textura lo llena; lo demás, con su proporción, ocupa el 60% del lado más largo
        const k = 0.6 / Math.max(rw, rh);
        l.x = 0.5;
        l.y = 0.5;
        if (l.kind === 'tex') { l.w = 1; l.h = 1; } else { l.w = +(rw * k).toFixed(3); l.h = +(rh * k).toFixed(3); }
      }
    }
    // pasa al frente de su nueva ubicación (o de lo que el contenedor ya tenía)
    a.splice(a.indexOf(l), 1);
    a.push(l);
    const c = apply({ ...cur, layers: a }, true);
    if (byId(c, id).space === 'feed') requestAnimationFrame(center);
  };

  // Arrastrar una capa (en escritorio): antes o después de uno de sus hermanos
  const sortLayer = (id, refId, after) => {
    const cur = sRef.current;
    const a = copyLayers(cur);
    const l = a.find((x) => x.id === id);
    const o = a.find((x) => x.id === refId);
    if (!l || !o || l === o || !siblings({ ...cur, layers: a }, l).includes(o)) return;
    a.splice(a.indexOf(l), 1);
    a.splice(a.indexOf(o) + (after ? 1 : 0), 0, l);
    apply({ ...cur, layers: a }, true);
  };

  const layerOp = (op) => {
    const cur = sRef.current;
    const a = copyLayers(cur);
    const tmp = { ...cur, layers: a };
    const l = byId(tmp, selId);
    if (!l) return;
    const sib = siblings(tmp, l);
    const i = sib.indexOf(l);
    // un contenedor se mueve con todo lo que tiene dentro (clean() vuelve a poner lo de adentro después de él)
    const swap = (o) => {
      const p = a.indexOf(l);
      const q = a.indexOf(o);
      a[p] = o;
      a[q] = l;
    };
    let next = selId;
    if (op === 'back' && i > 0) swap(sib[i - 1]);
    else if (op === 'front' && i < sib.length - 1) swap(sib[i + 1]);
    else if (op === 'del' && a.length > 1) {
      // lo que tenía dentro no se borra: pasa a donde estaba él y conserva su lugar en pantalla
      const ks = kidsOf(tmp, l);
      for (const k of ks) {
        k.x = l.x - l.w / 2 + k.x * l.w;
        k.y = l.y - l.h / 2 + k.y * l.h;
        k.w *= l.w;
        k.h *= l.h;
        if (l.in) k.in = l.in;
        else {
          delete k.in;
          if (l.front) k.front = true;
        }
      }
      const p = a.indexOf(l);
      a.splice(p, 1);
      next = (ks[0] || sib[i - 1] || sib[i + 1] || (l.in && byId(tmp, l.in)) || a[Math.max(0, p - 1)]).id;
    } else return;
    apply({ ...cur, layers: a }, true);
    setSelId(next);
  };

  // Eliminar: enseguida, sin preguntar, con un aviso para deshacer. Un post siempre tiene al menos un elemento.
  const delSel = () => {
    const cur = sRef.current;
    const l = selId && byId(cur, selId);
    if (!l) return;
    if (cur.layers.length <= 1) { showToast(`Un ${profile ? 'perfil' : 'post'} siempre tiene al menos un elemento.`); return; }
    const name = elNames(cur).get(l.id);
    layerOp('del');
    showToast(`Se eliminó ${name}.`, true);
  };
  const delRef = useRef(delSel);
  delRef.current = delSel;

  // animaciones agregadas por el usuario (hasta 4); las fijas de Fondo y Alrededor no se guardan
  const addAnim = () => {
    const l = byId(sRef.current, selId);
    if (!l) return;
    const list = l.anims || [];
    if (list.length >= MAX_ANIMS) return;
    patchLayer(l.id, { anims: [...list, { ...ANIMDEF }] }, true);
    setAnimSel(list.length);
  };
  const delAnim = () => {
    const l = byId(sRef.current, selId);
    if (!l || typeof animSel !== 'number' || !l.anims) return;
    const list = l.anims.filter((_, i) => i !== animSel);
    patchLayer(l.id, { anims: list }, true);
    setAnimSel(list.length ? Math.min(animSel, list.length - 1) : fixed ? 'fixed' : null);
  };

  // ---------- imágenes ----------
  const imgMode = useRef('add');
  const imgTo = useRef(null);
  const pickImage = (mode, to = null) => {
    imgMode.current = mode;
    imgTo.current = to;
    imgRef.current.value = '';
    imgRef.current.click();
  };
  const onImage = async () => {
    const f = imgRef.current.files && imgRef.current.files[0];
    if (!f) return;
    try {
      const { src, ar } = await readImage(f);
      if (!IMGURL.test(src)) return;
      const ids = Object.keys(assetsRef.current).map((k) => +k.slice(1));
      const id = 'a' + (Math.max(0, ...ids) + 1);
      const next = { ...assetsRef.current, [id]: src };
      assetsRef.current = next;
      setAssets(next);
      if (imgMode.current === 'replace' && layer && layer.kind === 'image') setLayer('src', id, true);
      else addLayer('image', { src: id, ar }, imgTo.current);
    } catch { /* imagen ilegible */ }
  };

  // la foto del perfil: se achica a 512 px de lado
  const setPhoto = (p) => {
    if (!photos.current.includes(p)) photos.current.push(p);
    photoRef.current = p;
    setPhotoState(p);
    commit();
  };
  const pickPhoto = () => { photoInRef.current.value = ''; photoInRef.current.click(); };
  const onPhoto = async () => {
    const f = photoInRef.current.files && photoInRef.current.files[0];
    if (!f) return;
    try { setPhoto((await readImage(f, 512)).src); } catch { showToast('No se pudo leer esa foto.'); }
  };

  // ---------- galería: fotos y videos adjuntos ----------
  const setGal = (g, now) => {
    galRef.current = g;
    setGallery(g);
    if (now) commit();
  };
  const showToast = (msg, undo) => setToast({ msg, undo: !!undo, k: Date.now() });
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), toast.undo ? 7000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);
  // abrir el selector del dispositivo; `at`: después de qué párrafo va una galería nueva (null = abajo del texto)
  const galAtReq = useRef(null);
  const pickGal = (at) => {
    galAtReq.current = at;
    galInRef.current.value = '';
    galInRef.current.click();
  };
  const onGalFiles = () => addGal([...(galInRef.current.files || [])]);
  const addGal = async (files) => {
    if (!files.length) return;
    const g0 = galRef.current;
    const ids = [...Object.keys(mediaRef.current), ...(g0 ? g0.items.map((x) => x.id) : [])].map((k) => +k.slice(1) || 0);
    const { add, notes } = await readMedia(files, GAL_MAX - (g0 ? g0.items.length : 0), Math.max(0, ...ids) + 1);
    if (notes.length) showToast(notes.join(' '));
    const at = galAtReq.current;
    galAtReq.current = null;
    if (!add.length) return;
    const nm = { ...mediaRef.current };
    for (const a of add) nm[a.item.id] = a.url;
    mediaRef.current = nm;
    setMedia(nm);
    const g = galRef.current;
    const base = g || { at: at ?? parasOf(runsRef.current), items: [] };
    setGal(cleanGallery({ ...base, items: [...base.items, ...add.map((a) => a.item)] }, runsRef.current), true);
    // queda elegido lo primero que se agregó, y la vista se centra en tu post
    setGalSel(base.items.length);
    requestAnimationFrame(center);
  };
  const galOp = (op) => {
    const g = galRef.current;
    if (!g) return;
    const a = g.items.slice();
    const i = Math.max(0, Math.min(galSel, a.length - 1));
    if (op === 'del') {
      a.splice(i, 1);
      setGalSel(Math.max(0, Math.min(i, a.length - 1)));
      // quitar el último quita la galería (se puede deshacer)
      setGal(a.length ? { ...g, items: a } : null, true);
      return;
    }
    const j = i + (op === 'prev' ? -1 : 1);
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    setGalSel(j);
    setGal({ ...g, items: a }, true);
  };
  // arrastrar una miniatura (en escritorio): al soltarla se guarda en el historial
  const galMove = (i, j) => {
    const g = galRef.current;
    if (!g || !g.items[i] || !g.items[j]) return;
    const a = g.items.slice();
    a.splice(j, 0, a.splice(i, 1)[0]);
    setGalSel(j);
    setGal({ ...g, items: a }, false);
  };
  const setGalAt = (at) => {
    const g = galRef.current;
    if (g) setGal(cleanGallery({ ...g, at }, runsRef.current), true);
  };
  // "Galería acá": pone la galería después del párrafo donde está el cursor (o la crea ahí)
  const galHere = () => {
    const at = paraAt(runsRef.current, textRef.current.caret());
    if (galRef.current) setGalAt(at);
    else pickGal(at);
  };
  // los archivos que faltan (al cargar la página o al deshacer) se leen de IndexedDB
  useEffect(() => {
    if (!gallery) return undefined;
    let off = false;
    (async () => {
      const add = {};
      for (const it of gallery.items) {
        if (mediaRef.current[it.id]) continue;
        const b = await idbGet(it.id);
        if (b && !off) add[it.id] = URL.createObjectURL(b);
      }
      if (off || !Object.keys(add).length) return;
      const nm = { ...mediaRef.current, ...add };
      mediaRef.current = nm;
      setMedia(nm);
    })();
    return () => { off = true; };
  }, [gallery]);

  // ---------- persistencia (en el navegador, por ahora) ----------
  useEffect(() => {
    runsRef.current = runs;
    if (appMode) return;
    const data = { s, runs, assets: usedAssets(s, assets), g: gallery };
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch {
      try { localStorage.setItem(STORE_KEY, JSON.stringify({ s, runs, g: gallery })); } catch { /* sin espacio */ }
    }
  }, [s, runs, assets, gallery]);

  // ---------- escritorio: la feed va en el marco de una pantalla, escalado ----------
  // Todo lo de la feed se mide en px del marco (en el celular, los de la pantalla). z: la escala del marco; k: la de la columna.
  const zOf = () => { const f = fbgRef.current; return f.getBoundingClientRect().width / f.offsetWidth || 1; };
  // dónde está un lugar de la feed y su alto
  const geo = (el, z) => {
    const a = stageRef.current.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    return { t: (b.top - a.top) / z + stageRef.current.scrollTop, h: b.height / z };
  };
  // un punto de la pantalla, en fracciones de la referencia de una ubicación (la pantalla, la tarjeta o las pestañas, que
  // pueden estar inclinadas)
  const frac = (space, cx, cy) => {
    const cur = sRef.current;
    const el = (space === 'feed' ? fbgRef : space === 'tabs' ? tabsRef : mineCardRef).current;
    const b = el.getBoundingClientRect();
    const k = zOf() * (space === 'feed' ? 1 : live.current.k);
    const a = (-(space === 'feed' ? 0 : space === 'tabs' ? cur.tabTilt || 0 : cur.tilt) * Math.PI) / 180;
    const dx = cx - (b.left + b.right) / 2;
    const dy = cy - (b.top + b.bottom) / 2;
    return [0.5 + (dx * Math.cos(a) - dy * Math.sin(a)) / (el.offsetWidth * k), 0.5 + (dx * Math.sin(a) + dy * Math.cos(a)) / (el.offsetHeight * k)];
  };
  // el contorno y las asas van encima del marco, fuera de la feed: siguen a la tarjeta y a las pestañas
  const placeOv = useCallback(() => {
    if (!live.current.dk || !cardOv.current) return;
    const z = zOf();
    const f = fbgRef.current.getBoundingClientRect();
    const { k } = live.current;
    for (const [ov, el, tilt] of [[cardOv.current, mineCardRef.current, sRef.current.tilt], [tabsOv.current, tabsRef.current, sRef.current.tabTilt]]) {
      if (!el) continue;
      const b = el.getBoundingClientRect();
      const w = el.offsetWidth * k;
      const h = el.offsetHeight * k;
      ov.style.width = w + 'px';
      ov.style.height = h + 'px';
      ov.style.transform = `translate(${((b.left + b.right) / 2 - f.left) / z - w / 2}px,${((b.top + b.bottom) / 2 - f.top) / z - h / 2}px) rotate(${tilt || 0}deg)`;
    }
    // la etiqueta del elegido, arriba de su contorno y sin salirse de la vista previa
    const tag = tagRef.current;
    const o = tag && wrapRef.current.querySelector('.dol.sel');
    if (o) {
      const a = wrapRef.current.getBoundingClientRect();
      const b = o.getBoundingClientRect();
      tag.style.left = Math.min(a.width - tag.offsetWidth - 8, Math.max(8, b.left - a.left)) + 'px';
      tag.style.top = Math.min(a.height - 70, Math.max(58, b.top - a.top - 32)) + 'px';
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- feed: centro, fondo que se transforma, enfoque y opacidad de lo de alrededor ----------
  const center = useCallback(() => {
    const st = stageRef.current;
    const el = slotEls.current[live.current.MINE];
    // el perfil se ve desde arriba de todo
    if (live.current.profile) { if (st) st.scrollTop = 0; return; }
    if (!st || !el) return;
    const g = geo(el, zOf());
    st.scrollTop = Math.max(0, g.t - (st.clientHeight - g.h) / 2);
  }, []);

  const live = useRef({});
  live.current = { feedEdit, aroundEdit, soloId, soloDim, assets, FEED, MINE, profile, dk, k: fr ? fr.k : 1 };
  const paintFeed = useCallback(() => {
    const st = stageRef.current;
    const fb = fbgRef.current;
    const slots = slotEls.current;
    const L = live.current;
    const { FEED: FP, MINE: MI } = L;
    if (!st || !fb || slots.length < FP.length || slots.slice(0, FP.length).some((x) => !x)) return;
    const styleOf = (i) => (FP[i] ? FP[i].s : sRef.current);
    const w = slots.map(() => 0);
    let ls = null;
    // un perfil: su avance va de 0 (arriba de todo) a 1 (el primer post al centro)
    let pw = 0;
    const z = zOf();
    if (L.profile) {
      const a = FP.length > 1 && geo(slots[1], z);
      const r = profileScroll(st.scrollTop, a ? a.t + a.h / 2 - st.clientHeight / 2 : null);
      pw = r.w;
      setProfileP(slots[0], r.p);
    }
    // primero se mide todo y después se escribe (ver slotsP)
    const ps = slotsP(slots.slice(0, FP.length));
    const scr = { W: fb.clientWidth, H: fb.clientHeight };
    if (L.feedEdit || L.soloId) {
      // mientras se edita un elemento de Fondo (o con "Mostrar solo"), se muestra fijo el de tu post
      w[MI] = 1;
      ls = feedF(sRef.current, ps[MI], true, null, scr);
    } else {
      // el fondo queda quieto mientras el centro de la pantalla está sobre un post; solo cambia entre uno y otro
      const vh = st.clientHeight;
      const c = st.scrollTop + vh / 2;
      const rs = slots.slice(0, FP.length).map((el) => {
        const { t, h } = geo(el, z);
        return { t, b: t + h, m: Math.min(0.12 * vh, h * 0.25) };
      });
      const F = (i) => feedF(styleOf(i), ps[i], i === MI, i === MI ? null : FP[i].assets || {}, scr);
      if (pw > 0) {
        w[0] = pw;
        if (FP.length > 1) w[1] = 1 - pw;
        ls = pw < 1 ? morph(F(0), F(1), 1 - pw) : F(0);
      }
      for (let i = L.profile ? 1 : 0; i < rs.length - 1 && !ls; i++) {
        const a = rs[i].b - rs[i].m;
        const b = rs[i + 1].t + rs[i + 1].m;
        if (c <= a) { w[i] = 1; ls = F(i); } else if (c < b) {
          let t = (c - a) / (b - a);
          t = t * t * (3 - 2 * t);
          w[i] = 1 - t;
          w[i + 1] = t;
          ls = morph(F(i), F(i + 1), t);
        }
      }
      if (!ls) { w[rs.length - 1] = 1; ls = F(rs.length - 1); }
    }
    // mientras se edita un elemento alrededor de tu post, se ve siempre
    if (L.aroundEdit) w[MI] = 1;
    weights.current = w;
    // los videos de la galería se reproducen solo con su post al centro
    galPlay(feedRef.current);
    // enfoque: el post al centro se ve entero; a medida que se aleja del centro se desvanece (hasta 25%)
    slots.slice(0, FP.length).forEach((el, k) => setSlotVars(el, w[k], focusOf(Math.abs(ps[k]))));
    setFeedAnimated(ls.some(hasAnim));
    const dim = (f) => {
      const ml = f.mine && L.soloDim && byId(sRef.current, f.id);
      return ml ? L.soloDim(ml) : { dim: !!L.soloId, anc: false };
    };
    paintFondo(fb, ls, scr.W, scr.H, { assets: L.assets, t: performance.now() / 1000, dim });
    placeOv();
  }, [placeOv]);
  const queued = useRef(false);
  const sched = useCallback(() => {
    if (queued.current) return;
    queued.current = true;
    requestAnimationFrame(() => { queued.current = false; paintFeed(); });
  }, [paintFeed]);
  useEffect(() => { setFeedTick(paintFeed); return () => clearFeedTick(paintFeed); }, [paintFeed]);
  useLayoutEffect(() => { setStage(stageRef.current); }, []);
  // se pinta enseguida: durante una transición entre vistas el navegador no da cuadros hasta capturar la vista nueva
  useLayoutEffect(() => { paintFeed(); }, [s, runs, assets, feedEdit, aroundEdit, soloId, paintFeed]);
  useEffect(() => { if (feedEdit || soloId) center(); }, [feedEdit, soloId, center]);
  // en un perfil, la parte que se edita (el avatar, el botón, las pestañas) tiene que quedar a la vista arriba del panel
  const part = !profile || collapsed ? null : tool === T_PESTANAS || (elTab && layer && !noSel && layer.space === 'tabs') ? '.prf-btns' : tool === T_TARJETA ? { avatar: '.prf-avb', boton: '.prf-fol' }[sub] || null : null;
  useEffect(() => {
    if (!part) return undefined;
    const t = setTimeout(() => {
      const st = stageRef.current;
      const el = st && st.querySelector('.prf ' + part);
      if (!el) return;
      const a = st.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      const d = b.bottom + 16 > a.bottom ? b.bottom + 16 - a.bottom : b.top - 16 < a.top ? b.top - 16 - a.top : 0;
      if (d) st.scrollBy({ top: d / zOf(), behavior: 'smooth' });
    }, 260); // (el panel termina de cambiar de alto)
    return () => clearTimeout(t);
  }, [part, s.layout]);

  // espacio al final para que el último post pueda quedar al centro, y un 40% de pantalla más para apreciarlo; y entre
  // posts, 64 px más lo que sobresalga lo de Alrededor (se recalcula cuando cambia un estilo o el ancho de la pantalla)
  const fitRef = useRef(() => {});
  const dragging = useRef(false); // se arrastra un elemento: los espacios se recalculan al soltarlo (si no, el post se correría bajo el dedo)
  useEffect(() => {
    const st = stageRef.current;
    const fit = () => {
      const FP = live.current.FEED;
      const items = FP.map((p, i) => {
        const el = slotEls.current[i];
        return { el, card: el && el.querySelector('.post'), s: p ? p.s : sRef.current };
      });
      if (profile) {
        // 12 px arriba de la tarjeta, más lo que sobresalga lo de Alrededor; debajo de las pestañas, también
        const o = profileOverhang(sRef.current, slotEls.current[0]);
        if (!dragging.current) feedRef.current.style.paddingTop = 12 + Math.round(o.top) + 'px';
        spacePosts(items.slice(1), { head: true, headOver: o.bottom });
      } else if (!dragging.current) spacePosts(items, { head: true });
      const last = slotEls.current[FP.length - 1];
      // (en px de la columna, que en el marco de escritorio va agrandada)
      const vh = st.clientHeight / live.current.k;
      if (last) feedRef.current.style.paddingBottom = Math.max(40, vh / 2 - last.offsetHeight / 2) + vh * 0.4 + 'px';
      paintFeed();
    };
    fitRef.current = fit;
    const ro = new ResizeObserver(fit);
    ro.observe(st);
    ro.observe(feedRef.current);
    fit();
    center();
    requestAnimationFrame(() => { fit(); center(); });
    // las tipografías cambian el alto de los posts al cargar
    document.fonts?.ready.then(() => { fit(); center(); });
    return () => ro.disconnect();
  }, [sched, center, profile]);

  useLayoutEffect(() => { fitRef.current(); }, [s]);

  // el espacio de la vista previa en escritorio; al cambiar el marco (o la disposición), tu post sigue al centro
  useLayoutEffect(() => {
    if (!dk) return undefined;
    const el = wrapRef.current;
    const read = () => setRoom((o) => (o && o.W === el.clientWidth && o.H === el.clientHeight ? o : { W: el.clientWidth, H: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [dk]);
  const frKey = fr ? [frame, fr.z.toFixed(4), fr.left, fr.top].join() : '';
  useLayoutEffect(() => { fitRef.current(); center(); }, [frKey, dk, center]);
  useLayoutEffect(() => { placeOv(); });

  // el teclado del celular achica la pantalla visible: el editor se ajusta para que la barra de estilos quede arriba
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const fit = () => {
      appRef.current.style.height = vv.height + 'px';
      appRef.current.style.transform = `translateY(${vv.offsetTop}px)`;
    };
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    fit();
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, []);

  // ---------- elegir tocando (pestañas Elementos y Animaciones) ----------
  // De adelante hacia atrás: alrededor-delante, post (en un perfil, tarjeta y pestañas), alrededor-detrás, fondo. Cuenta el núcleo de la forma.
  // Dentro de un contenedor, primero lo de adentro (solo dentro de su núcleo; en un texto, toda su caja) y después él.
  // El grupo no se toca: solo lo que tiene dentro, que no está recortado. Con "Mostrar solo", solo lo aislado.
  const hitLayer = (cx, cy, withFeed) => {
    // con los altos de lo que mantiene su forma ya resueltos (lo que se ve)
    const cur = keepRef.current.s;
    const [px, py] = frac('post', cx, cy);
    const inCard = px >= 0 && px <= 1 && py >= 0 && py <= 1;
    const aroundOn = weights.current[MINE] > 0.5;
    const inS = soloId ? inSoloOf(soloId) : () => true;
    const anc = (l) => !!soloId && l.id !== soloId && inSub(cur, l, soloId);
    const hit = (list, x, y) => {
      for (let k = list.length - 1; k >= 0; k--) {
        const l = list[k];
        if (soloId && !inS(l) && !anc(l)) continue;
        const lx = (x - l.x + l.w / 2) / l.w;
        const ly = (y - l.y + l.h / 2) / l.h;
        if (l.kind === 'group') {
          const r = hit(kidsOf(cur, l), lx, ly);
          if (r) return r;
          continue;
        }
        if (!inside(l, x, y)) continue;
        const r = hit(kidsOf(cur, l), lx, ly);
        if (r) return r;
        if (soloId && !inS(l)) continue;
        return l.id;
      }
      return null;
    };
    let r;
    if (aroundOn && (r = hit(aroundOf(cur, true), px, py))) return r;
    if (inCard && (r = hit(roots(cur, 'post'), px, py))) return r;
    if (profile) {
      const [tx, ty] = frac('tabs', cx, cy);
      if (tx >= 0 && tx <= 1 && ty >= 0 && ty <= 1 && (r = hit(roots(cur, 'tabs'), tx, ty))) return r;
    }
    if (aroundOn && (r = hit(aroundOf(cur, false), px, py))) return r;
    if (withFeed) {
      const [fx, fy] = frac('feed', cx, cy);
      if (fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1 && (r = hit(roots(cur, 'feed'), fx, fy))) return r;
    }
    return null;
  };
  const dragged = useRef(false); // el clic que sigue a un arrastre no elige
  const onStageClick = (e) => {
    if (dragged.current) { dragged.current = false; return; }
    if (!elTab || editing) return;
    if (e.target.closest('.dot,.rh')) return;
    let id = hitLayer(e.clientX, e.clientY, false);
    // un toque donde no hay nada de tu post deja todo sin elegir; con nada elegido, elige lo de Fondo
    if (!id && !noSel) { setSelId(null); return; }
    if (!id) id = hitLayer(e.clientX, e.clientY, true);
    if (!id) return;
    selectLayer(id);
  };

  // ---------- escritorio: manejo directo con el mouse ----------
  // ¿el punto está sobre la caja del elegido?
  const onSel = (cx, cy) => {
    const cur = keepRef.current.s;
    const l = selId && byId(cur, selId);
    if (!l) return false;
    const [x, y] = frac(l.space, cx, cy);
    const b = absBox(cur, l);
    return Math.abs(x - b.x) <= b.w / 2 && Math.abs(y - b.y) <= b.h / 2;
  };
  // lo que se arrastra está en el alto resuelto: lo que mantiene su forma guarda su alto en fracciones del ancho
  const onMoveLayer = (id, patch) => {
    dragging.current = true;
    const l = byId(sRef.current, id);
    const R = keepRef.current.ref && keepRef.current.ref.get(id);
    patchLayer(id, l && l.keep && 'h' in patch ? { ...patch, h: storedH(l, patch.h, R) } : patch, false);
  };
  const onMoveEnd = () => {
    dragging.current = false;
    commit();
    if (profile) { fitRef.current(); return; }
    // el espacio nuevo entre posts no mueve el tuyo
    const el = slotEls.current[MINE];
    const t = geo(el, zOf()).t;
    fitRef.current();
    stageRef.current.scrollTop += geo(el, zOf()).t - t;
  };
  const startDrag = (e, id, edge) => {
    dragLayer(e, {
      id, edge, frac, getS: () => keepRef.current.s,
      onStart: () => { dragged.current = true; setHover(null); setSelId(id); },
      onMove: onMoveLayer,
      onEnd: () => { onMoveEnd(); setTimeout(() => { dragged.current = false; }, 0); },
    });
  };
  // desde un asa o desde la etiqueta del elegido
  const grab = (e, id, edge) => {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    document.activeElement?.blur?.();
    dragged.current = false;
    startDrag(e, id, edge);
  };
  // se arrastra lo que elegiría un clic. Lo que un clic no elige ahí (un grupo, o lo de Fondo con algo elegido) se arrastra si
  // ya es el elegido.
  const onStageDown = (e) => {
    dragged.current = false;
    if (!dk || tool !== T_ELEMENTOS || editing || e.button || e.target.closest('.gal')) return;
    const [x, y] = [e.clientX, e.clientY];
    let id = hitLayer(x, y, noSel);
    if (layer && layer.kind === 'group' ? (!id || inSub(s, layer, id)) && onSel(x, y) : !id && layer && layer.space === 'feed' && onSel(x, y)) id = layer.id;
    if (id) startDrag(e.nativeEvent, id, null);
  };
  // al pasar el mouse se resalta lo que elegiría un clic
  const onStageHover = (e) => {
    if (!dk) return;
    const id = !elTab || editing || e.buttons ? null : hitLayer(e.clientX, e.clientY, noSel);
    if (id !== hover) setHover(id);
  };
  // doble clic en el texto: pasa a la pestaña Texto y se escribe ahí
  const writeAt = useRef(null);
  const onStageDbl = (e) => {
    if (!dk || tool === T_TEXTO || (profile && !canEdit)) return;
    const el = e.target.closest('#mine .pb, .prf .pb, .prf h1');
    if (!el || e.target.closest('.gal')) return;
    writeAt.current = { el, x: e.clientX, y: e.clientY };
    setTool(T_TEXTO);
    setHover(null);
  };
  useEffect(() => {
    const w = writeAt.current;
    writeAt.current = null;
    if (!w || tool !== T_TEXTO) return;
    w.el.focus();
    const p = document.caretPositionFromPoint ? document.caretPositionFromPoint(w.x, w.y) : null;
    const rg = p || !document.caretRangeFromPoint ? null : document.caretRangeFromPoint(w.x, w.y);
    const node = p ? p.offsetNode : rg && rg.startContainer;
    if (node && w.el.contains(node)) document.getSelection().collapse(node, p ? p.offset : rg.startOffset);
  }, [tool]);
  // elegir una capa en las demás pestañas pasa a Elementos (en Animaciones se queda)
  const pickLayer = (id) => {
    setSelId(id);
    if (!elTab) setTool(T_ELEMENTOS);
    if (byId(sRef.current, id).space === 'feed') requestAnimationFrame(center);
  };
  const soloLayer = (id) => {
    if (soloId === id) { setSoloId(null); return; }
    pickLayer(id);
    setSoloId(id);
  };
  // archivos soltados: en la pestaña Galería se agregan a ella (en cualquier otro lado no hacen nada, y el navegador no los abre)
  const hasFiles = (e) => [...e.dataTransfer.types].includes('Files');
  const drops = dk ? {
    onDragOver: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const ok = tool === T_GALERIA;
      e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
      if (ok !== dropOn) setDropOn(ok);
    },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropOn(false); },
    onDrop: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDropOn(false);
      if (tool === T_GALERIA) addGal([...e.dataTransfer.files]);
    },
  } : {};

  // ---------- panel: pestañas, plegar arrastrando ----------
  const onTab = (i) => {
    if (dk) {
      // lo elegido sigue elegido: las capas están siempre a la vista
      setTool(i);
      if (noSel && (i === T_ELEMENTOS || i === T_ANIM) && !elTab) setSelId(firstPost(sRef.current));
      setPop(null);
      setAddIn(null);
      setHover(null);
      return;
    }
    if (tool === i && !collapsed) setCollapsed(true);
    else { setTool(i); setCollapsed(false); }
    // al entrar a Elementos queda elegido el primer elemento del post
    if (i === T_ELEMENTOS && tool !== T_ELEMENTOS && tool !== T_ANIM) setSelId(firstPost(sRef.current));
    if (i === T_ANIM && noSel) setSelId(firstPost(sRef.current));
    setPop(null);
  };
  const openSub = (id) => setLastSub((m) => ({ ...m, [subKey]: id }));
  // en la pestaña Tarjeta, tocar el avatar o el botón abre su subherramienta
  const openCard = (id) => { setLastSub((m) => ({ ...m, [T_TARJETA + ':main']: id })); setCollapsed(false); if (dk) setSecOpen({ id }); };

  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  useEffect(() => {
    const ctl = ctlRef.current;
    let pd = null;
    let suppress = false;
    const down = (e) => {
      if (e.button > 0 || !e.target.closest('.grab,.tsrow,.subs,.bar')) return;
      pd = { id: e.pointerId, x: e.clientX, y: e.clientY, drag: false };
    };
    // el seguimiento va en window: al plegar o desplegar, el dedo sale enseguida del panel
    const move = (e) => {
      if (!pd || e.pointerId !== pd.id) return;
      const dx = e.clientX - pd.x;
      const dy = e.clientY - pd.y;
      if (!pd.drag) {
        if (Math.abs(dy) < 8 || Math.abs(dy) < Math.abs(dx)) return;
        pd.drag = true;
        ctl.classList.add('dragging');
      }
      const t = collapsedRef.current ? Math.max(-40, Math.min(0, dy)) * 0.5 : Math.max(0, dy);
      ctl.style.transform = `translateY(${t}px)`;
    };
    const up = (e) => {
      if (!pd || e.pointerId !== pd.id) return;
      const dy = e.clientY - pd.y;
      const was = pd.drag;
      pd = null;
      ctl.classList.remove('dragging');
      ctl.style.transform = '';
      if (!was) return;
      suppress = true;
      setTimeout(() => { suppress = false; }, 0);
      if (!collapsedRef.current && dy > 50) setCollapsed(true);
      else if (collapsedRef.current && dy < -24) setCollapsed(false);
    };
    // un arrastre nunca cuenta como toque sobre el botón donde empezó
    const click = (e) => { if (suppress) { e.preventDefault(); e.stopPropagation(); suppress = false; } };
    // con mouse, la rueda vertical desplaza las filas horizontales
    const wheel = (e) => {
      const r = e.target.closest('.row,.subs,.tsscroll,.tschips');
      if (r && Math.abs(e.deltaY) > Math.abs(e.deltaX) && r.scrollWidth > r.clientWidth) { r.scrollLeft += e.deltaY; e.preventDefault(); }
    };
    ctl.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    ctl.addEventListener('click', click, true);
    appRef.current.addEventListener('wheel', wheel, { passive: false });
    const app = appRef.current;
    return () => {
      ctl.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      ctl.removeEventListener('click', click, true);
      app.removeEventListener('wheel', wheel);
    };
  }, []);

  // ---------- menú "+" ----------
  const openNew = (btn, mode) => {
    if (pop) { setPop(null); return; }
    const c = ctlRef.current.getBoundingClientRect();
    const r = btn.getBoundingClientRect();
    if (dk) { setPop({ mode, style: { right: c.right - r.right, top: r.bottom - c.top + ctlRef.current.scrollTop + 6, maxHeight: 360 }, btn }); return; }
    const top = r.bottom - c.top + 6;
    const barTop = barRef.current.getBoundingClientRect().top - c.top;
    const style = { right: Math.max(8, c.right - r.right) };
    if (barTop - top >= 140) Object.assign(style, { top, bottom: 'auto', maxHeight: barTop - top - 6 });
    else Object.assign(style, { top: 'auto', bottom: c.bottom - r.top + 6, maxHeight: Math.min(320, r.top - 70) });
    setPop({ mode, style, btn });
  };
  const closeNew = useCallback((refocus = true) => {
    setPop((p) => {
      if (p && refocus && p.btn.isConnected) p.btn.focus();
      return null;
    });
  }, []);
  const chooseNew = (from) => {
    const mode = pop.mode;
    setPop(null);
    if (mode === 'ts') addTS(from);
    else if (from === 'image') pickImage('add');
    else addLayer(from);
  };

  // ---------- teclado ----------
  const goRef = useRef(go);
  goRef.current = go;
  const delKeyOn = useRef(false);
  delKeyOn.current = tool === T_ELEMENTOS && !!layer && !editing && !pop && !sheet;
  // los atajos de escritorio; devuelve si la tecla era suya. Ninguno actúa mientras se escribe en el post o en un campo.
  const nudged = useRef(false);
  const deskKey = (e, typing) => {
    if (e.key === 'Escape') {
      if (keysOn) setKeysOn(false);
      else if (addIn) setAddIn(null);
      else if (editing === 'name') nameRef.current.blur();
      else if (editing) textRef.current.blur();
      else if (typing) e.target.blur();
      else if (elTab && layer) setSelId(null);
      else return false;
      return true;
    }
    if (typing || sheet || pop || e.ctrlKey !== e.altKey || e.metaKey) return false; // (AltGr, con el que se escriben [ y ], llega como Ctrl+Alt)
    if (/^[1-9]$/.test(e.key) && TL[e.key - 1]) { onTab(TL[e.key - 1].id); return true; }
    if (tool === T_ELEMENTOS && layer) {
      if (e.key === '[') { layerOp('back'); return true; }
      if (e.key === ']') { layerOp('front'); return true; }
      const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (mv && e.target.type !== 'range') {
        const st = e.shiftKey ? 0.05 : 0.01;
        const l = byId(sRef.current, selId);
        const [lo, hi] = posRange(sRef.current, l);
        const lim = (v) => +Math.min(hi, Math.max(lo, v)).toFixed(3);
        patchLayer(l.id, { x: lim(l.x + mv[0] * st), y: lim(l.y + mv[1] * st) }, false);
        nudged.current = true; // queda en el historial al soltar la tecla
        return true;
      }
    }
    // Tab recorre las capas, salvo que el foco ya se esté moviendo con el teclado por los controles
    const at = document.activeElement;
    if (e.key === 'Tab' && elTab && (!at || at === document.body || at.closest('.dlayers,.dprev') || !at.matches(':focus-visible'))) {
      const L = sRef.current.layers;
      const i = L.findIndex((l) => l.id === selId);
      at?.blur?.();
      pickLayer(L[i < 0 ? (e.shiftKey ? L.length - 1 : 0) : (i + (e.shiftKey ? L.length - 1 : 1)) % L.length].id);
      return true;
    }
    return false;
  };
  const deskKeyRef = useRef(null);
  deskKeyRef.current = dk ? deskKey : null;
  useEffect(() => {
    const up = (e) => { if (nudged.current && e.key.startsWith('Arrow')) { nudged.current = false; commit(); } };
    document.addEventListener('keyup', up);
    return () => document.removeEventListener('keyup', up);
  }, [commit]);
  useEffect(() => {
    const key = (e) => {
      // (con un diálogo de la aplicación encima, las teclas son de él)
      if (deskKeyRef.current && document.querySelector('.gsheet,.gname')) return;
      if (e.key === 'Escape') {
        if (document.querySelector('.pop')) { closeNew(); return; }
        if (document.querySelector('.sheet')) { setSheet(false); return; }
      }
      const typing = e.target.isContentEditable || /^(text|textarea|search|number)$/.test(e.target.type);
      if (deskKeyRef.current && deskKeyRef.current(e, typing)) { e.preventDefault(); return; }
      // Supr o Retroceso eliminan el elemento elegido (si no se está escribiendo)
      if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && !e.ctrlKey && !e.metaKey && delKeyOn.current) {
        e.preventDefault();
        delRef.current();
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || typing) return;
      e.preventDefault();
      goRef.current(e.shiftKey ? 1 : -1);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [closeNew]);

  // ---------- texto ----------
  const onRuns = useCallback((r) => {
    runsRef.current = r;
    setRuns(r);
    // si desaparecen párrafos, la galería queda después del último que exista
    const g = galRef.current;
    const P = parasOf(r);
    if (g && g.at > P) {
      galRef.current = { ...g, at: P };
      setGallery(galRef.current);
    }
  }, []);
  // editing: se escribe en el texto (true) o en el nombre del perfil ('name')
  const onFocusChange = useCallback((f, what = true) => {
    setEditing((e) => (f ? what : e === what ? false : e));
    if (!f || live.current.dk) return;
    // en un perfil, que se vea dónde se escribe (puede no entrar entero con el teclado abierto)
    setTimeout(profile ? () => document.activeElement?.closest('.prf')?.contains(document.activeElement) && document.activeElement.scrollIntoView({ block: 'nearest' }) : center, 300);
  }, [center, profile]);
  const onNameFocus = useCallback((f) => onFocusChange(f, 'name'), [onFocusChange]);
  const editStyles = () => {
    textRef.current.blur();
    setCollapsed(false);
    setEditTS('base');
    setTool(T_TEXTO);
  };

  // el documento tal como está: lo que se guarda (estilo) o se publica (post)
  // (en un perfil: el nombre, la foto y si el estilo es una versión de perfil que ya existe, sin cambios)
  const docNow = () => ({
    ...(profile ? { name, photo: photoRef.current, same: !!baseRef.current && looks.current.get(vkey(baseRef.current)) === JSON.stringify(sRef.current) } : {}),
    s: sRef.current, assets: usedAssets(sRef.current, assetsRef.current), runs: runsRef.current, gallery: galRef.current, media: mediaRef.current, base: baseRef.current,
  });
  const start = useRef(null);
  const state = () => JSON.stringify([sRef.current, vkey(baseRef.current), runsRef.current, name, photos.current.indexOf(photoRef.current)]);
  if (start.current === null) start.current = state();
  if (guard) guard.current = () => state() !== start.current;

  // ---------- render ----------
  const contrast = profile ? profileContrast(rk.s, runs) : postContrast(rk.s, runs);
  const ctx = {
    s, layer, ts, assets, names, anim, animSel, fixed, rd, wr, commit: () => commit(), setLayer, setMany, setFont, applyPreset, applyPal,
    moveTo, layerOp, pickImage, deleteTS, doSurprise, setAnim: setAnimK, delAnim,
    runs, gallery, media, galSel, setGalSel, galOp, setGalAt, pickGal, lib, base, pickVersion, setKeep,
    ownFonts, profile, newStyle, photo, setPhoto: canEdit ? setPhoto : null, pickPhoto,
    // solo en el inspector de escritorio
    ...(dk && {
      desk: true, shown: layer && byId(rk.s, layer.id), setGeo: (patch) => { onMoveLayer(selId, patch); dragging.current = false; },
      delSel, goTool: onTab, openSub, setAnimSel, addAnim, editTS, setEditTS, openNew, popOpen: !!pop, galMove, dropOn,
    }),
  };
  const mineGal = gallery && (
    <Gallery items={gallery.items} s={s} srcOf={(id) => media[id] || null} index={galSel} onIndex={setGalSel} noFocusTap={tool === T_TEXTO} />
  );
  const cls = ['app', dk && 'ded', profile && 'prof', editing && 'editing', collapsed && 'collapsed', bgEdit && 'bgedit', feedEdit && 'feededit', elTab && noSel && 'nosel', soloId && 'solo'].filter(Boolean).join(' ');
  const handleProps = {
    s: rk.s, selId: noSel ? null : selId, getS: () => keepRef.current.s,
    visible: (l) => rowVisible(l) && (!soloId || inSolo(l)),
    onSelect: selectLayer,
    onMove: onMoveLayer,
    onEnd: onMoveEnd,
    onNudge: (id, dx, dy) => { selectLayer(id); const l = byId(sRef.current, id); patchLayer(id, { x: l.x + dx, y: l.y + dy }, true); },
  };
  // "Mostrar solo" va primero en la fila de subherramientas, si el elegido tiene algo dentro (o si ya está activo)
  const soloBtnId = elTab && layer ? soloId || (kidsOf(s, layer).length ? layer.id : null) : null;
  const soloBtn = soloBtnId && (
    <button key="solo" type="button" className="sub solo" aria-pressed={soloId ? 'true' : 'false'}
      aria-label={soloId ? 'Volver a mostrar todo' : `Mostrar solo ${names.get(soloBtnId)} y lo que tiene dentro`}
      onClick={() => setSoloId(soloId ? null : soloBtnId)}>
      {EYE}<span>Mostrar solo</span>
    </button>
  );
  let subs;
  if (tool === T_ANIM) {
    subs = [
      soloBtn,
      fixed && (
        <button key="fixed" type="button" className="sub" aria-pressed={animSel === 'fixed' ? 'true' : 'false'}
          aria-label={`${fixed.name}: animación fija, no se puede quitar`} onClick={() => setAnimSel('fixed')}>{LOCK}{fixed.name}</button>
      ),
      ...animList.map((a, i) => (
        <button key={'a' + i} type="button" className="sub" aria-pressed={animSel === i ? 'true' : 'false'} onClick={() => setAnimSel(i)}>{AFXN[a.fx]} · {BYS[a.by]}</button>
      )),
      <button key="add" type="button" className="sub addan" disabled={animList.length >= MAX_ANIMS} onClick={addAnim}>+ Animación</button>,
    ];
  } else {
    // Eliminar: la última de la fila de cualquier elemento elegido, en rojo
    const only = s.layers.length <= 1;
    const delBtn = tool === T_ELEMENTOS && layer && (
      <button key="del" type="button" className="sub del" aria-disabled={only ? 'true' : 'false'}
        aria-label={only ? `Eliminar: un ${profile ? 'perfil' : 'post'} siempre tiene al menos un elemento` : `Eliminar ${names.get(layer.id)}`} onClick={delSel}>
        {TRASH}<span>Eliminar</span>
      </button>
    );
    subs = [soloBtn, ...subList.map(([id, label]) => (
      <button key={id} type="button" className="sub" aria-pressed={id === sub ? 'true' : 'false'} onClick={() => openSub(id)}>{label}</button>
    )), delBtn];
  }
  const paneKey = subKey + '/' + sub + '/' + (elTab ? (layer ? layer.id : '-') + '/' + animSel : tool === T_TEXTO ? editTS : '');

  const from = base && `${base.styleName} · v${base.number}`;
  const what = !base ? 'Nuevo estilo' : !profile ? from : base.type !== type ? `Nuevo · a partir de ${from}` : from + ' · Perfil';

  // en escritorio, el marco y la columna (en px del marco)
  const FR = FRAMES[frame];
  const frameCss = fr ? { inset: 'auto', left: fr.left, top: fr.top, width: FR.W, height: FR.H, transform: `scale(${fr.z})` } : undefined;
  const side = fr && frame === 'cel' ? -fr.left / fr.z : 0;
  const col = { gap: 0, ...(fr && { width: 390 }), ...(fr && (frame === 'cel' ? { margin: '0 auto' } : { marginLeft: fr.cx - 195 * fr.k, transform: `scale(${fr.k})`, transformOrigin: '0 0' })) };
  const shownSel = dk && elTab && layer && !editing ? byId(rk.s, layer.id) : null;
  const shownHover = dk && elTab && hover && !editing ? byId(rk.s, hover) : null;
  const dtitle = !base ? 'Nuevo estilo' : profile && base.type !== type ? what : `${base.styleName} · basado en v${base.number}`;

  return (
    <div className={cls} ref={appRef} style={fr ? { '--z': fr.z, '--side': fr.left + 'px' } : undefined} {...drops}>
      {dk ? (
        <DeskBar
          tabs={TL} tool={tool} onTab={onTab} title={lib ? dtitle : title || (profile ? 'Editar perfil' : 'Editar post')} sub={base ? 'Al guardar se crea una versión nueva' : null}
          onClose={appMode ? () => onClose(docNow()) : null} canUndo={canUndo} canRedo={canRedo} go={go}
          onData={() => setSheet(true)} dataLabel={profile ? 'Ver tu perfil como datos' : 'Ver tu post como datos'} keys={keysOn} setKeys={setKeysOn}
          primary={appMode && <button className="dsave" type="button" disabled={busy} onClick={() => onPrimary(docNow())}>{busy ? '…' : primaryLabel}</button>}
        />
      ) : (
      <header className="hdr">
        {profile ? (
          <button className="ib prx" type="button" aria-label="Cerrar" hidden={!!editing} onClick={() => onClose(docNow())}><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        ) : appMode ? (
          <>
            {!editing && <button className="cancel" type="button" onClick={() => onClose(docNow())}>Cancelar</button>}
            <div className="brand ttl">{lib ? what : title}</div>
          </>
        ) : (
          <div className="brand">
            <svg viewBox="0 0 26 26" aria-hidden="true"><rect width="26" height="26" rx="7" fill="#16181a" /><path d="M7 15.5c0 2.6 2.6 4 6 4s6-1.3 6-3.8c0-5-11.4-2.3-11.4-7.2 0-2.3 2.4-3.5 5.4-3.5 2.8 0 5 1.2 5.4 3.4" fill="none" stroke="#ffd23f" strokeWidth="2.4" strokeLinecap="round" /></svg>
            Editar post
          </div>
        )}
        {editing ? (
          <button className="done" type="button" onClick={() => (editing === 'name' ? nameRef : textRef).current.blur()}>Listo</button>
        ) : (
          <div className="acts">
            <button className="ib" type="button" aria-label="Deshacer" disabled={!canUndo} onClick={() => go(-1)}><svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg></button>
            <button className="ib" type="button" aria-label="Rehacer" disabled={!canRedo} onClick={() => go(1)}><svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></svg></button>
            <button className="ib" type="button" aria-label={profile ? 'Ver tu perfil como datos' : 'Ver tu post como datos'} onClick={() => setSheet(true)}><svg viewBox="0 0 24 24"><path d="M8 4H7a2 2 0 0 0-2 2v4l-2 2 2 2v4a2 2 0 0 0 2 2h1" /><path d="M16 4h1a2 2 0 0 1 2 2v4l2 2-2 2v4a2 2 0 0 1-2 2h-1" /></svg></button>
            {appMode && <button className="done" type="button" disabled={busy} onClick={() => onPrimary(docNow())}>{busy ? '…' : primaryLabel}</button>}
          </div>
        )}
      </header>
      )}
      {profile && !dk && <p className="edwhat">{what}</p>}
      {dk && (
        <DeskLayers
          s={s} assets={assets} names={names} selId={noSel ? null : selId} soloId={soloId} canAdd={tool !== T_ANIM} addIn={addIn} setAddIn={setAddIn}
          onPick={pickLayer} onSolo={soloLayer} onSort={(id, ref, after) => { sortLayer(id, ref, after); setSelId(id); }} onMove={(id, t) => { moveTo(t, id); setSelId(id); }}
          onAdd={(k, sp) => (k === 'image' ? pickImage('add', sp) : addLayer(k, null, sp))}
        />
      )}

      <div
        className={'wrap' + (dk ? ' dprev f-' + frame + (dropOn ? ' dropon' : '') : '')} ref={wrapRef}
        onWheel={dk ? (e) => { if (!stageRef.current.contains(e.target)) stageRef.current.scrollTop += e.deltaY / zOf(); } : undefined}
      >
        <div className="dfr" style={frameCss}>
        <div className="fbg" ref={fbgRef} aria-hidden="true" />
        <main
          className="stage" ref={stageRef} aria-label={profile ? 'Vista previa de tu perfil' : 'Vista previa en el feed'} onScroll={sched} onClick={onStageClick}
          style={fr ? { left: side, right: side, cursor: shownHover && tool === T_ELEMENTOS ? 'move' : undefined } : undefined}
          onPointerDown={onStageDown} onPointerMove={onStageHover} onPointerLeave={() => hover && setHover(null)} onDoubleClick={onStageDbl}
        >
          <div className="feed" ref={feedRef} style={col}>
            {!profile && <p className="note">{reply ? 'Así se ve tu respuesta, debajo del post que respondés.' : FEED === SAMPLE ? 'Así se ve tu post entre otros. Los demás son posts de ejemplo.' : 'Así se ve tu post entre otros de tu feed.'}</p>}
            {FEED.map((p, i) => (p ? (
              <SampleSlot key={i} post={p} slotRef={slotRefFns[i]} indent={p.indent} line={p.line} />
            ) : profile ? (
              <SoloCtx.Provider key={i} value={soloDim}>
                <ProfileHead
                  s={s} assets={assets} slotRef={slotRefFns[i]} cardRef={mineCardRef} tabsRef={tabsRef}
                  user={{ ...doc.user, name, photo }} runs={runs}
                  follow={{ label: 'Editar perfil', onClick: tool === T_TARJETA ? () => openCard('boton') : undefined }}
                  onAvatar={tool === T_TARJETA ? () => openCard('avatar') : undefined}
                  mark={tool === T_TARJETA && !collapsed ? { avatar: 'avatar', boton: 'follow' }[sub] : undefined}
                  tab={tool === T_PESTANAS ? tryTab : 'posts'} onTab={tool === T_PESTANAS ? setTryTab : undefined}
                  name={<NameEdit ref={nameRef} value={name} css={nameCss(s)} editable={canEdit && tool === T_TEXTO} fallback={doc.user.username} onChange={setName} onFocusChange={onNameFocus} />}
                  bio={canEdit || runs.length ? (
                    <RichText
                      ref={textRef} runs={runs} s={s} css={bioCss(s)} max={MAX_BIO} label="Tu bio" placeholder={canEdit ? 'Tocá para escribir tu bio' : undefined}
                      editable={canEdit && tool === T_TEXTO} onRuns={onRuns} onFocusChange={onFocusChange} onCurStyle={setCurRun} onRedraw={sched}
                    />
                  ) : null}
                  overlay={!dk && <Handles className="hov" style={{ inset: `-${s.border}px` }} label="Elementos de la tarjeta y de alrededor" spaces={IN_CARD} {...handleProps} />}
                  tabsOverlay={!dk && <Handles className="hov" label="Elementos de las pestañas" spaces={IN_TABS} {...handleProps} />}
                />
              </SoloCtx.Provider>
            ) : (
              <SoloCtx.Provider key={i} value={soloDim}>
                <div className="slot mine" ref={slotRefFns[i]}>
                  <AroundBehind s={s} assets={assets} />
                  <div className="mine-lbl">{reply ? 'Tu respuesta' : 'Tu post'}. En la pestaña Texto, tocá el texto para escribir.</div>
                  <PostCard
                    id="mine" s={s} assets={assets} meta={mineMeta} cardRef={mineCardRef}
                    body={(
                      <RichText
                        ref={textRef} runs={runs} s={s} editable={tool === T_TEXTO} onRuns={onRuns} onFocusChange={onFocusChange} onCurStyle={setCurRun}
                        gal={mineGal} galAt={gallery ? gallery.at : null} onRedraw={sched}
                      />
                    )}
                    quote={quote ? <Quote q={quote} onRemove={onRemoveQuote} /> : null}
                    overlay={!dk && <Handles className="hov" style={{ inset: `-${s.border}px` }} label="Elementos del post y de alrededor" spaces={IN_CARD} {...handleProps} />}
                  />
                </div>
              </SoloCtx.Provider>
            )))}
            {profile && FEED.length === 1 && <p className="note prnote">Todavía no tenés posts. Cuando publiques, van a aparecer acá abajo.</p>}
          </div>
        </main>
        {dk ? <FrameOverlay frame={frame} s={rk.s} sel={shownSel} hover={shownHover} cardOv={cardOv} tabsOv={tabsOv} onGrab={tool === T_ELEMENTOS ? grab : null} />
          : <Handles className="fhov" label="Elementos del fondo" spaces={IN_FEED} {...handleProps} />}
        </div>
        {dk && (
          <>
            {shownSel && tool === T_ELEMENTOS && (
              <div className="dtag" ref={tagRef} title="Arrastrá para moverlo" onPointerDown={(e) => grab(e, shownSel.id, null)}>
                {names.get(shownSel.id)} · {Math.round(shownSel.w * 100)} × {Math.round(shownSel.h * 100)}%
              </div>
            )}
            <div className={'dct' + (contrast < 3 ? ' bad' : '')} role="status">
              <i aria-hidden="true">{contrast < 3 ? '!' : <svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10" /></svg>}</i>
              <span>Contraste {contrast.toFixed(1).replace('.', ',')}:1{contrast < 3 && `: cuesta leer tu ${profile ? 'perfil' : 'post'}.`}</span>
            </div>
            <div className="dview" role="group" aria-label="Ver como">
              {[['cel', 'Celular'], ['esc', 'Escritorio']].map(([id, n]) => <button key={id} type="button" aria-pressed={frame === id} onClick={() => setFrame(id)}>{n}</button>)}
            </div>
            <p className="dcap">{frame === 'cel' ? 'Una pantalla de 390 × 844. Lo que queda afuera se ve atenuado.' : 'Una ventana de 1440 × 900, con los menús de muestra. El fondo usa los mismos números.'}</p>
            {editing === true && (
              <FloatBar area={wrapRef} text={textRef} s={s} cur={curRun} onApply={(id) => textRef.current.applyStyle(id)} onGalHere={profile ? undefined : galHere} />
            )}
          </>
        )}
        {!dk && contrast < 3 && !soloId && (
          <div className="warn" role="status"><i /><span>{`Contraste ${contrast.toFixed(1)} a 1: cuesta leer tu ${profile ? 'perfil' : 'post'}.`}</span></div>
        )}
        {toast && (
          <div className={'toast' + (toast.undo ? ' act' : '')} role="status" key={toast.k}>
            <span>{toast.msg}</span>
            {toast.undo && <button type="button" onClick={() => { go(-1); setToast(null); }}>Deshacer</button>}
          </div>
        )}
      </div>

      <section className="ctl" ref={ctlRef} aria-label="Herramientas de estilo">
        {dk ? (
          <>
            <Inspector T={T} list={subList} ctx={ctx} open={secOpen} />
            {pop && <NewMenu pop={pop} s={s} onChoose={chooseNew} onClose={closeNew} />}
          </>
        ) : (
        <>
        <button className="grab" type="button" aria-label={collapsed ? 'Mostrar herramientas' : 'Minimizar herramientas'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><i /></button>
        {scopeMode && (
          <ScopeRow
            mode={scopeMode} s={s} assets={assets} editTS={editTS} selId={noSel ? null : selId} popOpen={!!pop}
            expanded={expanded} visible={rowVisible} showAdd={scopeMode === 'ts' || tool !== T_ANIM}
            onPickTS={(id) => setEditTS(id)}
            onPickLayer={(id) => { selectLayer(id); if (tool === T_ELEMENTOS && byId(s, id).space === 'feed') requestAnimationFrame(center); }}
            onAdd={openNew}
          />
        )}
        {pop && <NewMenu pop={pop} s={s} onChoose={chooseNew} onClose={closeNew} />}
        {!collapsed && elTab && noSel ? (
          <p className="selhint">{tool === T_ANIM ? `Tocá un elemento de la fila (o de tu ${profile ? 'perfil' : 'post'}) para animarlo.` : 'Tocá un elemento de la fila para editarlo, o "+" para agregar uno.'}</p>
        ) : !collapsed && (
          <>
            <div className="subs">{subs}</div>
            <div className={'pane p-' + T.id} key={paneKey}>
              {subList.find(([id]) => id === sub)[2].map((c, k) => <Control key={k} c={c} ctx={ctx} />)}
            </div>
          </>
        )}
        <nav className="bar" ref={barRef} role="tablist">
          {TL.map((t) => (
            <button key={t.id} type="button" className="tab" role="tab" aria-selected={tool === t.id} onClick={() => onTab(t.id)}>
              {ICON[t.id]}<span>{t.name}</span>
            </button>
          ))}
        </nav>
        </>
        )}
      </section>

      {!dk && editing === true && <TsBar s={s} cur={curRun} chipsRef={tschipsRef} onApply={(id) => textRef.current.applyStyle(id)} onEdit={editStyles} onGalHere={profile ? undefined : galHere} />}

      <input type="file" ref={imgRef} accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={onImage} />
      {canEdit && <input type="file" ref={photoInRef} accept="image/*" hidden onChange={onPhoto} />}
      <input type="file" ref={galInRef} accept="image/*,video/*" multiple hidden onChange={onGalFiles} />

      {sheet && (
        <DataSheet
          profile={profile}
          data={profile ? { style: s, bio: runs, images: Object.keys(usedAssets(s, assets)) } : { style: s, text: runs, images: Object.keys(usedAssets(s, assets)), gallery }}
          onClose={() => setSheet(false)}
        />
      )}
    </div>
  );
}
