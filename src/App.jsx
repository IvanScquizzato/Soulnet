// Editor de posts de Soulnet (mobile first): barra superior, vista previa (la feed real con tu post) y panel inferior.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { clean, cleanRuns, cleanAssets, usedAssets, TSDEF } from './model/clean.js';
import { FMAP, IMGURL } from './model/constants.js';
import { postContrast } from './model/color.js';
import { SAMPLE, MINE_INDEX, DEFAULT_RUNS, withPalette, surprise } from './model/presets.js';
import { dropStyle } from './model/runs.js';
import { feedShapes, morph } from './render/look.js';
import { PostCard, AroundBehind, SampleSlot } from './components/Post.jsx';
import FeedBg from './components/FeedBg.jsx';
import Handles from './components/Handles.jsx';
import RichText from './editor/RichText.jsx';
import { Control } from './editor/Controls.jsx';
import { ScopeRow, NewMenu, TsBar, DataSheet } from './editor/Panel.jsx';
import { TOOLS, T_TEXTO, T_ELEMENTOS } from './editor/tools.js';
import { readImage } from './editor/images.js';

const STORE_KEY = 'soulnet-demo-v2';
const MINE_META = { name: 'Vos', handle: '@tu.usuario', time: 'ahora', likes: 0, comments: 0 };

function loadSaved() {
  const out = { s: clean(null), runs: DEFAULT_RUNS.map((r) => ({ ...r })), assets: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved) {
      out.s = clean(saved.s);
      out.assets = cleanAssets(saved.assets);
      const r = cleanRuns(saved.runs);
      if (r) out.runs = r;
    }
  } catch { /* datos guardados inválidos: se arranca de cero */ }
  return out;
}

// pequeño almacén para lo que cambia en cada cuadro al deslizar (el fondo), sin volver a dibujar todo el editor
function createStore(v) {
  const subs = new Set();
  return { get: () => v, set(n) { v = n; subs.forEach((f) => f()); }, subscribe(f) { subs.add(f); return () => subs.delete(f); } };
}

const ICON = {
  estilos: <svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="3.5" /><rect x="4" y="13" width="7" height="7" rx="3.5" /><rect x="13" y="13" width="7" height="7" rx="2" /></svg>,
  texto: <svg viewBox="0 0 24 24"><path d="M5 7V5h14v2M12 5v14M9 19h6" /></svg>,
  elementos: <svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M4 14 14 4M8 20 20 8M14 20l6-6" /></svg>,
  marco: <svg viewBox="0 0 24 24"><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" /></svg>,
  azar: <svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4" /><circle cx="9" cy="9" r="1.2" fill="currentColor" /><circle cx="15" cy="15" r="1.2" fill="currentColor" /><circle cx="15" cy="9" r="1.2" fill="currentColor" /><circle cx="9" cy="15" r="1.2" fill="currentColor" /></svg>,
};

const inside = (l, x, y) => {
  const dx = x - l.x;
  const dy = y - l.y;
  return l.shape === 'circle' ? (dx / (l.w / 2)) ** 2 + (dy / (l.h / 2)) ** 2 <= 1 : Math.abs(dx) <= l.w / 2 && Math.abs(dy) <= l.h / 2;
};

export default function App() {
  const init = useMemo(loadSaved, []);

  // ---------- documento: { text, style, images } ----------
  const [s, setS] = useState(init.s);
  const [runs, setRuns] = useState(init.runs);
  const [assets, setAssets] = useState(init.assets);
  const sRef = useRef(s);
  const assetsRef = useRef(assets);
  const runsRef = useRef(runs);

  // ---------- interfaz ----------
  const [tool, setTool] = useState(0);
  const [lastSub, setLastSub] = useState({});
  const [editTS, setEditTS] = useState('base');
  const [editBg, setEditBg] = useState(() => Math.max(0, init.s.layers.findIndex((l) => l.space === 'post')));
  const [noSel, setNoSel] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [curRun, setCurRun] = useState(null);
  const [pop, setPop] = useState(null);
  const [sheet, setSheet] = useState(false);
  const [, setHistTick] = useState(0);

  const appRef = useRef(null);
  const stageRef = useRef(null);
  const feedRef = useRef(null);
  const fbgRef = useRef(null);
  const mineCardRef = useRef(null);
  const ctlRef = useRef(null);
  const barRef = useRef(null);
  const tschipsRef = useRef(null);
  const imgRef = useRef(null);
  const textRef = useRef(null);
  const slotEls = useRef([]);
  const slotRefFns = useMemo(() => SAMPLE.map((_, i) => (el) => { slotEls.current[i] = el; }), []);
  const weights = useRef(SAMPLE.map(() => 0));
  const motion = useMemo(() => createStore({ shapes: feedShapes(init.s), w: 390, h: 700 }), [init]);
  const shown = useSyncExternalStore(motion.subscribe, motion.get);

  const bgi = Math.min(editBg, s.layers.length - 1);
  const layer = s.layers[bgi];
  const ts = s.textStyles.find((t) => t.id === editTS) || TSDEF;
  const tsMode = tool === T_TEXTO && editTS !== 'base' && s.textStyles.some((t) => t.id === editTS) ? 'extra' : 'base';
  const variant = tool === T_TEXTO ? tsMode : tool === T_ELEMENTOS ? layer.kind : 'main';
  const subList = TOOLS[tool].lists[variant];
  const subKey = TOOLS[tool].id + ':' + variant;
  const sub = subList.some(([id]) => id === lastSub[subKey]) ? lastSub[subKey] : subList[0][0];
  const scopeMode = collapsed ? (tool === T_ELEMENTOS ? 'bg' : null) : tool === T_TEXTO ? 'ts' : tool === T_ELEMENTOS ? 'bg' : null;
  const bgEdit = tool === T_ELEMENTOS && !noSel && !editing;
  const feedEdit = bgEdit && layer.space === 'feed';
  const aroundEdit = bgEdit && layer.space === 'around';

  // ---------- historial ----------
  const hist = useRef({ list: [], i: -1 });
  const commit = useCallback((c = sRef.current) => {
    const h = hist.current;
    const j = JSON.stringify(c);
    if (h.list[h.i] === j) return;
    h.list = h.list.slice(0, h.i + 1);
    h.list.push(j);
    if (h.list.length > 150) h.list.shift();
    h.i = h.list.length - 1;
    setHistTick((x) => x + 1);
  }, []);
  useEffect(() => { commit(); }, [commit]);
  const go = (d) => {
    const h = hist.current;
    const n = h.i + d;
    if (n < 0 || n >= h.list.length) return;
    h.i = n;
    const c = clean(JSON.parse(h.list[n]));
    sRef.current = c;
    setS(c);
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
  const patchLayer = (i, patch, now) => {
    const a = sRef.current.layers.slice();
    if (!a[i]) return;
    a[i] = { ...a[i], ...patch };
    apply({ ...sRef.current, layers: a }, now);
  };
  const setLayer = (k, v, now) => patchLayer(bgi, { [k]: v }, now);
  const rd = (c, k) => (c.ts ? ts[k] : c.bl ? layer[k] : s[k]);
  const wr = (c, k, v, now) => (c.ts ? setTS(k, v, now) : c.bl ? setLayer(k, v, now) : set(k, v, now));

  const setFont = (id) => {
    const cur = FMAP[sRef.current.font][4];
    const nx = FMAP[id][4];
    setMany({ font: id, size: Math.round(Math.min(40, Math.max(12, (sRef.current.size * nx) / cur))) });
  };
  const applyPreset = (p) => apply({ ...p, textStyles: sRef.current.textStyles }, true);
  const applyPal = (p) => apply(withPalette(sRef.current, p), true);
  const doSurprise = () => {
    const c = apply(surprise(sRef.current), true);
    setEditBg(Math.max(0, c.layers.findIndex((l) => l.space === 'post')));
  };

  // ---------- estilos de texto ----------
  const addTS = (from) => {
    const cur = sRef.current;
    const used = [...cur.textStyles.map((t) => t.id), ...runsRef.current.map((r) => r.s)].map((x) => +String(x).slice(1) || 0);
    const id = 't' + (Math.max(0, ...used) + 1);
    const src = from === 'default' || from === 'base' ? null : cur.textStyles.find((t) => t.id === from);
    const baseName = (src ? src.name : 'Estilo').replace(/\s+\d+$/, '').slice(0, 14);
    const names = cur.textStyles.map((t) => t.name);
    let n = src ? 2 : 1;
    while (names.includes(baseName + ' ' + n)) n++;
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
  const lastIn = (c, sp) => c.layers.map((l) => l.space).lastIndexOf(sp);
  const selectLayer = (i) => { setNoSel(false); setEditBg(i); };
  // lo nuevo va al frente de la misma ubicación que el elemento elegido (o en Post, si no hay ninguno)
  const addLayer = (kind, extra) => {
    const cur = sRef.current;
    const sp = noSel ? 'post' : cur.layers[bgi].space;
    const geo = { space: sp, shape: 'circle', x: 0.5, y: 0.5, w: 0.6, h: 0.6, soft: 0.3 };
    let el;
    if (kind === 'tex') el = { kind: 'tex', ...geo, shape: 'rect', w: 1, h: 1, soft: 0, tex: 'dots', color: cur.text, alpha: 0.15, scale: 18 };
    else if (kind === 'text') el = { kind: 'text', ...geo, shape: 'rect', soft: 0, w: 0.7, h: 0.22, text: 'Texto nuevo', ts: 'base', align: 'center' };
    else if (kind === 'image') {
      // la imagen arranca con su proporción original, al 60% de ancho de su referencia
      const box = (sp === 'feed' ? fbgRef.current : mineCardRef.current).getBoundingClientRect();
      const w = 0.6;
      const h = Math.min(2, (w * box.width) / (extra.ar || 1) / box.height);
      el = { kind: 'image', ...geo, shape: 'rect', soft: 0, w, h: +h.toFixed(3), src: extra.src, fit: 'cover' };
    } else el = { kind: 'color', ...geo, color: cur.accent };
    const c = apply({ ...cur, layers: [...cur.layers, el] }, true);
    selectLayer(lastIn(c, sp));
  };
  const setSpace = (sp) => {
    const cur = sRef.current;
    const a = cur.layers.slice();
    let l = { ...a[bgi] };
    if (l.space === sp) return;
    // si un color o una textura pasa a Alrededor y quedaría escondido detrás del post, se agranda para que asome
    if (sp === 'around' && (l.kind === 'color' || l.kind === 'tex') && Math.abs(l.x - 0.5) + l.w / 2 <= 0.5 && Math.abs(l.y - 0.5) + l.h / 2 <= 0.5) {
      l = { ...l, w: Math.max(l.w, 1) + 0.12, h: Math.max(l.h, 1) + 0.12, x: 0.5, y: 0.5 };
    }
    a.splice(bgi, 1);
    l.space = sp;
    if (sp !== 'around') delete l.front;
    a.push(l);
    const c = apply({ ...cur, layers: a }, true);
    selectLayer(lastIn(c, sp));
    if (sp === 'feed') requestAnimationFrame(center);
  };
  const layerOp = (op) => {
    const a = sRef.current.layers.slice();
    const i = bgi;
    let ni = i;
    if (op === 'back' && i > 0 && a[i - 1].space === a[i].space) { [a[i - 1], a[i]] = [a[i], a[i - 1]]; ni = i - 1; }
    else if (op === 'front' && i < a.length - 1 && a[i + 1].space === a[i].space) { [a[i + 1], a[i]] = [a[i], a[i + 1]]; ni = i + 1; }
    else if (op === 'del' && a.length > 1) { a.splice(i, 1); ni = Math.max(0, i - 1); }
    else return;
    apply({ ...sRef.current, layers: a }, true);
    setEditBg(ni);
  };

  // ---------- imágenes ----------
  const imgMode = useRef('add');
  const pickImage = (mode) => {
    imgMode.current = mode;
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
      if (imgMode.current === 'replace' && !noSel && layer.kind === 'image') setLayer('src', id, true);
      else addLayer('image', { src: id, ar });
    } catch { /* imagen ilegible */ }
  };

  // ---------- persistencia (en el navegador, por ahora) ----------
  useEffect(() => {
    runsRef.current = runs;
    const data = { s, runs, assets: usedAssets(s, assets) };
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch {
      try { localStorage.setItem(STORE_KEY, JSON.stringify({ s, runs })); } catch { /* sin espacio */ }
    }
  }, [s, runs, assets]);

  // ---------- feed: centro, fondo que se transforma, opacidad de lo de alrededor ----------
  const center = useCallback(() => {
    const st = stageRef.current;
    const el = slotEls.current[MINE_INDEX];
    if (st && el) st.scrollTop = Math.max(0, el.offsetTop - (st.clientHeight - el.offsetHeight) / 2);
  }, []);

  const flags = useRef({});
  flags.current = { feedEdit, aroundEdit };
  const computeMotion = useCallback(() => {
    const st = stageRef.current;
    const fb = fbgRef.current;
    const slots = slotEls.current;
    if (!st || !fb || slots.some((x) => !x)) return;
    const styleOf = (i) => (SAMPLE[i] ? SAMPLE[i].s : sRef.current);
    const w = slots.map(() => 0);
    let shapes = null;
    if (flags.current.feedEdit) {
      // mientras se edita un elemento de Fondo, se muestra fijo el de tu post
      w[MINE_INDEX] = 1;
      shapes = feedShapes(sRef.current);
    } else {
      // el fondo queda quieto mientras el centro de la pantalla está sobre un post; solo cambia entre uno y otro
      const vh = st.clientHeight;
      const c = st.scrollTop + vh / 2;
      const rs = slots.map((el) => {
        const t = el.offsetTop;
        const h = el.offsetHeight;
        return { t, b: t + h, m: Math.min(0.12 * vh, h * 0.25) };
      });
      for (let i = 0; i < rs.length - 1 && !shapes; i++) {
        const a = rs[i].b - rs[i].m;
        const b = rs[i + 1].t + rs[i + 1].m;
        if (c <= a) { w[i] = 1; shapes = feedShapes(styleOf(i)); }
        else if (c < b) {
          let t = (c - a) / (b - a);
          t = t * t * (3 - 2 * t);
          w[i] = 1 - t;
          w[i + 1] = t;
          shapes = morph(feedShapes(styleOf(i)), feedShapes(styleOf(i + 1)), t);
        }
      }
      if (!shapes) { w[rs.length - 1] = 1; shapes = feedShapes(styleOf(rs.length - 1)); }
    }
    // mientras se edita un elemento alrededor de tu post, se ve siempre
    if (flags.current.aroundEdit) w[MINE_INDEX] = 1;
    weights.current = w;
    slots.forEach((el, k) => el.style.setProperty('--aw', w[k].toFixed(3)));
    motion.set({ shapes, w: fb.clientWidth, h: fb.clientHeight });
  }, [motion]);
  const queued = useRef(false);
  const sched = useCallback(() => {
    if (queued.current) return;
    queued.current = true;
    requestAnimationFrame(() => { queued.current = false; computeMotion(); });
  }, [computeMotion]);
  useLayoutEffect(() => { sched(); }, [s, runs, feedEdit, aroundEdit, sched]);
  useEffect(() => { if (feedEdit) center(); }, [feedEdit, center]);

  // espacio al final para que el último post también pueda quedar al centro
  useEffect(() => {
    const st = stageRef.current;
    const fit = () => {
      const last = slotEls.current[slotEls.current.length - 1];
      if (last) feedRef.current.style.paddingBottom = Math.max(40, st.clientHeight / 2 - last.offsetHeight / 2) + 'px';
      sched();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(st);
    ro.observe(feedRef.current);
    requestAnimationFrame(() => { fit(); center(); });
    // las tipografías cambian el alto de los posts al cargar
    document.fonts?.ready.then(() => { fit(); center(); });
    return () => ro.disconnect();
  }, [sched, center]);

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

  // ---------- elegir tocando (pestaña Elementos) ----------
  // De adelante hacia atrás: alrededor-delante, post, alrededor-detrás, fondo. Cuenta el núcleo de la forma.
  const hitLayer = (cx, cy, withFeed) => {
    const a = sRef.current.layers;
    const pr = mineCardRef.current.getBoundingClientRect();
    const fr = fbgRef.current.getBoundingClientRect();
    const px = (cx - pr.left) / pr.width;
    const py = (cy - pr.top) / pr.height;
    const inCard = px >= 0 && px <= 1 && py >= 0 && py <= 1;
    const aroundOn = weights.current[MINE_INDEX] > 0.5;
    const z = (l) => (l.space === 'feed' ? 0 : l.space === 'around' ? (l.front ? 3 : 1) : 2);
    const order = a.map((l, i) => i).sort((p, q) => z(a[q]) - z(a[p]) || q - p);
    for (const i of order) {
      const l = a[i];
      if (l.space === 'post') { if (inCard && inside(l, px, py)) return i; }
      else if (l.space === 'around') { if (aroundOn && inside(l, px, py)) return i; }
      else if (withFeed && inside(l, (cx - fr.left) / fr.width, (cy - fr.top) / fr.height)) return i;
    }
    return -1;
  };
  const onStageClick = (e) => {
    if (tool !== T_ELEMENTOS || editing) return;
    if (e.target.closest('.dot,.rh')) return;
    let i = hitLayer(e.clientX, e.clientY, false);
    // un toque donde no hay nada de tu post deja todo sin elegir; con nada elegido, elige lo de Fondo
    if (i < 0 && !noSel) { setNoSel(true); return; }
    if (i < 0) i = hitLayer(e.clientX, e.clientY, true);
    if (i < 0) return;
    selectLayer(i);
  };

  // ---------- panel: pestañas, plegar arrastrando ----------
  const onTab = (i) => {
    if (tool === i && !collapsed) setCollapsed(true);
    else { setTool(i); setCollapsed(false); }
    // al entrar a Elementos queda elegido el primer elemento del post
    if (i === T_ELEMENTOS && tool !== T_ELEMENTOS) selectLayer(Math.max(0, sRef.current.layers.findIndex((l) => l.space === 'post')));
    setPop(null);
  };
  const openSub = (id) => setLastSub((m) => ({ ...m, [subKey]: id }));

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
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') {
        if (document.querySelector('.pop')) { closeNew(); return; }
        if (document.querySelector('.sheet')) { setSheet(false); return; }
      }
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.target.isContentEditable || /^(text|textarea)$/.test(e.target.type)) return;
      e.preventDefault();
      goRef.current(e.shiftKey ? 1 : -1);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [closeNew]);
  const goRef = useRef(go);
  goRef.current = go;

  // ---------- texto ----------
  const onRuns = useCallback((r) => { runsRef.current = r; setRuns(r); }, []);
  const onFocusChange = useCallback((f) => {
    setEditing(f);
    if (f) setTimeout(center, 300);
  }, [center]);
  const editStyles = () => {
    textRef.current.blur();
    setCollapsed(false);
    setEditTS('base');
    setTool(T_TEXTO);
  };

  // ---------- render ----------
  const contrast = postContrast(s, runs);
  const ctx = {
    s, layer, ts, editBg: bgi, assets, rd, wr, commit: () => commit(), setLayer, setMany, setFont, applyPreset, applyPal,
    setSpace, layerOp, pickImage, deleteTS,
  };
  const cls = ['app', editing && 'editing', collapsed && 'collapsed', bgEdit && 'bgedit', feedEdit && 'feededit', tool === T_ELEMENTOS && noSel && 'nosel'].filter(Boolean).join(' ');
  const handleProps = {
    s, sel: noSel ? -1 : bgi, getLayers: () => sRef.current.layers,
    onSelect: selectLayer,
    onMove: (i, patch) => patchLayer(i, patch, false),
    onEnd: () => commit(),
    onNudge: (i, dx, dy) => { selectLayer(i); const l = sRef.current.layers[i]; patchLayer(i, { x: l.x + dx, y: l.y + dy }, true); },
  };

  return (
    <div className={cls} ref={appRef}>
      <header className="hdr">
        <div className="brand">
          <svg viewBox="0 0 26 26" aria-hidden="true"><rect width="26" height="26" rx="7" fill="#16181a" /><path d="M7 15.5c0 2.6 2.6 4 6 4s6-1.3 6-3.8c0-5-11.4-2.3-11.4-7.2 0-2.3 2.4-3.5 5.4-3.5 2.8 0 5 1.2 5.4 3.4" fill="none" stroke="#ffd23f" strokeWidth="2.4" strokeLinecap="round" /></svg>
          Editar post
        </div>
        {editing ? (
          <button className="done" type="button" onClick={() => textRef.current.blur()}>Listo</button>
        ) : (
          <div className="acts">
            <button className="ib" type="button" aria-label="Deshacer" disabled={!canUndo} onClick={() => go(-1)}><svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg></button>
            <button className="ib" type="button" aria-label="Rehacer" disabled={!canRedo} onClick={() => go(1)}><svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></svg></button>
            <button className="ib" type="button" aria-label="Ver tu post como datos" onClick={() => setSheet(true)}><svg viewBox="0 0 24 24"><path d="M8 4H7a2 2 0 0 0-2 2v4l-2 2 2 2v4a2 2 0 0 0 2 2h1" /><path d="M16 4h1a2 2 0 0 1 2 2v4l2 2-2 2v4a2 2 0 0 1-2 2h-1" /></svg></button>
          </div>
        )}
      </header>

      <div className="wrap">
        <FeedBg ref={fbgRef} shapes={shown.shapes} w={shown.w} h={shown.h} assets={assets} />
        <main className="stage" ref={stageRef} aria-label="Vista previa en el feed" onScroll={sched} onClick={onStageClick}>
          <div className="feed" ref={feedRef}>
            <p className="note">Así se ve tu post entre otros. Los demás son posts de ejemplo.</p>
            {SAMPLE.map((p, i) => (p ? (
              <SampleSlot key={i} post={p} slotRef={slotRefFns[i]} />
            ) : (
              <div key={i} className="slot mine" ref={slotRefFns[i]}>
                <AroundBehind s={s} assets={assets} />
                <div className="mine-lbl">Tu post. En la pestaña Texto, tocá el texto para escribir.</div>
                <PostCard
                  s={s} assets={assets} meta={MINE_META} cardRef={mineCardRef}
                  body={<RichText ref={textRef} runs={runs} s={s} editable={tool === T_TEXTO} onRuns={onRuns} onFocusChange={onFocusChange} onCurStyle={setCurRun} />}
                  overlay={<Handles className="hov" style={{ inset: `-${s.border}px` }} label="Elementos del post y de alrededor" isFeed={false} {...handleProps} />}
                />
              </div>
            )))}
          </div>
        </main>
        <Handles className="fhov" label="Elementos del fondo" isFeed {...handleProps} />
        {contrast < 3 && (
          <div className="warn" role="status"><i /><span>{`Contraste ${contrast.toFixed(1)} a 1: cuesta leer tu post.`}</span></div>
        )}
      </div>

      <section className="ctl" ref={ctlRef} aria-label="Herramientas de estilo">
        <button className="grab" type="button" aria-label={collapsed ? 'Mostrar herramientas' : 'Minimizar herramientas'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><i /></button>
        {scopeMode && (
          <ScopeRow
            mode={scopeMode} s={s} assets={assets} editTS={editTS} bgi={bgi} noSel={noSel} popOpen={!!pop}
            onPickTS={(id) => setEditTS(id)}
            onPickLayer={(i) => { selectLayer(i); if (s.layers[i].space === 'feed') requestAnimationFrame(center); }}
            onAdd={openNew}
          />
        )}
        {pop && <NewMenu pop={pop} s={s} onChoose={chooseNew} onClose={closeNew} />}
        {!collapsed && tool === T_ELEMENTOS && noSel ? (
          <p className="selhint">Tocá un elemento de la fila para editarlo, o &quot;+&quot; para agregar uno.</p>
        ) : !collapsed && (
          <>
            <div className="subs">
              {subList.map(([id, label]) => (
                <button key={id} type="button" className="sub" aria-pressed={id === sub ? 'true' : 'false'} onClick={() => openSub(id)}>{label}</button>
              ))}
            </div>
            <div className="pane" key={subKey + '/' + sub + '/' + (tool === T_ELEMENTOS ? bgi : tool === T_TEXTO ? editTS : '')}>
              {subList.find(([id]) => id === sub)[2].map((c, k) => <Control key={k} c={c} ctx={ctx} />)}
            </div>
          </>
        )}
        <nav className="bar" ref={barRef} role="tablist">
          {TOOLS.map((t, i) => (
            <button key={t.id} type="button" className="tab" role="tab" aria-selected={tool === i} onClick={() => onTab(i)}>
              {ICON[t.id]}<span>{t.name}</span>
            </button>
          ))}
          <button type="button" className="tab" aria-label="Sorpréndeme: estilo al azar" onClick={doSurprise}>{ICON.azar}<span>Azar</span></button>
        </nav>
      </section>

      {editing && <TsBar s={s} cur={curRun} chipsRef={tschipsRef} onApply={(id) => textRef.current.applyStyle(id)} onEdit={editStyles} />}

      <input type="file" ref={imgRef} accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={onImage} />

      {sheet && (
        <DataSheet
          data={{ style: s, text: runs, images: Object.keys(usedAssets(s, assets)) }}
          onClose={() => setSheet(false)}
        />
      )}
    </div>
  );
}

