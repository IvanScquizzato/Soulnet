// Prueba de rendimiento de React Native + Skia + Reanimated (docs/tecnologia.md, "Prueba de rendimiento").
// Código descartable: una sola pantalla con una feed (FlashList), sin navegación, cuentas, API ni editor.
import { forwardRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, Linking, NativeModules, PixelRatio, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import Animated, { runOnJS, scrollTo, useAnimatedReaction, useAnimatedRef, useFrameCallback, useScrollOffset, useSharedValue } from 'react-native-reanimated';
import { Skia, useFonts } from '@shopify/react-native-skia';
import { FONT_FILES } from './src/render/fontfiles.js';
import { prepPost, prepFondo, measurePost, EDGE, TXT } from './src/render/prep.js';
import { buildProgram, buildFondo, OPTS } from './src/render/atlas.js';
import { Builder3 } from './src/render/arm3.js';
import { plates } from './src/render/card.js';
import { check14 } from './src/render/check14.js';
import { startCpp, addPosts, dropPosts, cppEnv } from './src/render/prepcpp.js';
import { flingCurve } from './src/render/hora.js';
import { workers } from './src/render/raster.js';
import { meshDirs, coreDirs } from './src/render/mesh.js';
import { runOnUISync } from 'react-native-worklets';
import { packProg } from './src/render/feedc.js';
import { check4 } from './src/render/check4.js';
import { feed as makeFeed, FEEDS } from './src/data/gen.js';
import * as model from '@soulnet/model';

// ¿El modelo compartido corre tal cual en Hermes? Se prueba una vez al arrancar y se anota en el registro.
function modelCheck() {
  const out = {};
  const s = makeFeed('uno')[0].s;
  const tryIt = (k, f) => { try { out[k] = f(); } catch (e) { out[k] = 'ERROR ' + e.message; } };
  tryIt('clean', () => model.clean(s).layers.length);
  tryIt('cleanRuns', () => model.cleanRuns([{ t: 'hola', s: 'base' }])[0].t);
  tryIt('styleVector', () => model.styleVector(s).length);
  tryIt('styleTraits', () => model.styleTraits(s).length);
  tryIt('cleanSearch', () => model.cleanSearch({ q: 'Canción  ÁRBOL', tab: 'posts' }).q);
  tryIt('plainText', () => model.plainText('Canción ÁRBOL'));
  tryIt('normalize', () => 'é'.normalize('NFD').length);
  return out;
}

const DPR = PixelRatio.get();
const SIDE = 18; // margen de la feed a cada lado (styles.css, .feed)
const TOP = 26;
const BOTTOM = 40;
const GAP = 64; // espacio entre posts (gap.js, POST_GAP)
const SPEED = 800; // px por segundo del scroll automático
// (logcat corta cada línea en unos 4 KB: lo largo va en partes, SNPART, que tools/t3/bench3.mjs vuelve a juntar)
let PART = 0;
const log = (o) => {
  const j = JSON.stringify(o);
  if (j.length < 3000) { put('SNRUN ' + j); return; }
  const id = ++PART;
  const n = Math.ceil(j.length / 2000);
  for (let i = 0; i < n; i++) put('SNPART ' + JSON.stringify({ id, i, n, s: j.slice(i * 2000, (i + 1) * 2000) }));
};
// (las partes salen de a una cada 40 ms: todas juntas pisaban el buffer de logcat, de 256 KB, y se perdía el resultado. Lo
// que se anota mientras tanto espera su turno, así el orden no cambia; sin nada en espera, sale en el momento)
const OUTQ = [];
let outT = null;
const drain = () => {
  const l = OUTQ.shift();
  if (l != null) console.log(l);
  outT = OUTQ.length ? setTimeout(drain, 40) : null;
};
const put = (l) => {
  if (!outT && !l.startsWith('SNPART')) { console.log(l); return; }
  OUTQ.push(l);
  if (!outT) outT = setTimeout(drain, 0);
};
let DBG = ''; // diagnóstico: 'nofondo', 'noposts'
const CAP_MB = 160; // la memoria del atlas
const RES = [16, 6]; // las páginas de cada clase, reservadas al empezar: 16 de un canal (64 MB) y 6 a color (96 MB)
let HZ = 120; // frecuencia pedida a la pantalla (?hz=): los cuadros perdidos se cuentan con su período
// ---------- las opciones ----------
// (decimocuarta prueba) El renderer propio es el único: el cuadro lo dibuja siempre SpikeVk.h (Vulkan), en su hilo, con el
// atlas en mosaicos (arm3.js) y las cajas terminadas en C++. FIJAS es lo que ya no se puede apagar.
const FIJAS = ['cpp', 'inc', 'thread', 'mclip', 'vk', 'low', 'mesh', 'cull', 'occl', 'arm3', 'armnat'];
// Lo adoptado: sin ?opt= va todo. Con ?opt= va solo lo que está en la lista (para comparar sin una parte).
// vhue: el tono una vez por caja; vlow y vlowm: lo desenfocado (también lo que se transforma en el Fondo) a baja
// resolución; vcardc: la tarjeta recortada en la CPU; vsmall: programas chicos; vlaymesh y vlfit: las capas con su malla y
// en su rectángulo justo; vwarm: los programas de antes, al empezar; vscr y vin: no mandar lo que queda fuera de la
// pantalla o de su contenedor; armlote: las cajas en lotes; vplaca: la placa del color de la tarjeta mientras no hay
// borrador; vmesh250: las mallas sin los lados que ahorran menos de 250 px (vmesh3); vfondoc: el Fondo recortado debajo de
// la tarjeta; vpasos y vquieto: lo que se transforma en el Fondo, con pasos ya desenfocados y sin rehacer lo que no cambió
// (SpikeVk17.h); vlmov: vlhalf solo al deslizar rápido, y demlanz: un período más de margen, solo en los lanzamientos
// (SpikeDesliza.h); merge: lo quieto, y lo que se mueve igual, que va seguido y encimado, en una sola caja; prepguarda, prepantes y prepcpp: guardar lo preparado, adelantarlo y prepararlo en C++ (SpikePrep.h).
const ADOPTADAS = ['vhue', 'vlow', 'vcardc', 'vsmall', 'vlaymesh', 'vwarm', 'vlowm', 'vscr', 'vin', 'armlote', 'vplaca', 'vlfit', 'vmesh250', 'vfondoc', 'vpasos', 'vquieto', 'merge', 'prepguarda', 'prepantes', 'prepcpp', 'vlmov', 'demlanz'];
// Y lo que quedó de la decimoctava prueba, un bit por cambio (SpikeVk18.h; los nombres, con python tools/t18/bits.py = <número>):
// los vértices terminados en el hilo de render y el atlas en una sola textura por clase; las capas y lo desenfocado, solo donde
// tienen algo y donde se superponen; las mallas finas; lo que va con máscara, recortado a la máscara; la tarjeta en los
// vértices; lo de adentro de un elemento del Fondo, recortado en la CPU; el desenfoque de los pasos en la CPU; y el hilo de
// render en los núcleos grandes. Va con los programas mínimos (fp.vert y fp.frag). Y publicar cada caja por la misma cola que sus
// píxeles, en orden, y no calcular de nuevo los nodos quietos: las dos se habían apagado sin querer en la decimocuarta prueba,
// al sacar thread e inc de lo que se le pasa a setLayout.
const X18 = 4029904595143168;
const J18 = 'fp';
// Lo del renderer propio y del armado que no se adoptó (queda apagado; cada una está en docs/tecnologia.md): vlhalf es para
// 120 Hz; las demás se descartaron o quedaron para después.
const APAGADAS = [
  'vtile', 'vdepth', 'vsoft', 'vastc', 'vhueb', 'vcard', 'vcardg', 'vocc', 'vfast', 'vfaste', 'vlclear', 'vknock', 'vrs', 'vdyn', 'vdynfs', 'vsplit', 'vsclear', 'vlhalf', 'vf16', 'armhora', 'vrapido', 'vadpf', 'vnucleo', 'vdesv',
];
// Para medir y para las verificaciones: vcost (el modelo de costo), vdyn90 (la resolución fija en 0,9), vmem0 (las
// superficies auxiliares todas al empezar), armchk (la malla y el centro opaco también en JavaScript, comparados), churn (ida
// y vuelta antes de las capturas), vdesvref (el desvanecido de referencia: el post en una textura, copiado con su opacidad), prepya (todos los posts preparados antes de empezar), placatodo (la placa de cada post
// aunque esté armado), lugares (las capas de página corridas), nopace y pace3 (el scroll parejo) y atlas (las páginas en PNG)
const T_STILL = 100; // (s; still con reloj=1: la hora de las animaciones en el primer lugar)
// (las feeds para mirar; las demás son de las verificaciones, con figuras exageradas: mientras corre una, un cartel lo avisa)
const REALES = ['samples', 'mezclada', 'extrema', 'varios', 'exhibicion'];
// directo: publicar las cajas en el acto y no por la cola del hilo de render, como quedó sin querer en las pruebas 14 a 17 (por un
// cuadro, una caja se podía ver con los píxeles de otra); es solo para comparar con esa base
const DE_PRUEBA = ['vcost', 'vdyn90', 'vmem0', 'armchk', 'churn', 'prepya', 'placatodo', 'lugares', 'nopace', 'pace3', 'vdesvref', 'directo'];
// (los nombres de antes que ahora van siempre: se aceptan para que valgan las listas del corredor; vnada: sin nada más)
const DE_ANTES = ['base4', 'thr', 'chunk', 'draft', 'stage', 'norot', 'vnada', ...FIJAS];
// (decimocuarta prueba) prepcpp cubre las opciones de la base: arm3 con lotes, sin las cajas partidas por zona
const cppPrep = () => !!(OPTS.prepcpp && OPTS.armlote && !OPTS.vocc && !OPTS.vsplit && !OPTS.prepya);
function setOpts(s) {
  const l = s ? s.split(',').filter(Boolean) : ADOPTADAS;
  for (const k of FIJAS) OPTS[k] = true;
  OPTS.thr = 2; // hilos de armado
  for (const k of [...ADOPTADAS, ...APAGADAS, ...DE_PRUEBA]) OPTS[k] = l.includes(k);
  // (diagnóstico: ms por cuadro para subir al atlas, ubN; sin eso, 4)
  const num = (re, no) => { const x = l.find((y) => re.test(y)); return x ? +re.exec(x)[1] : no; };
  OPTS.ub = num(/^ub(\d+)$/, 4);
  OPTS.vflat = num(/^vflat(\d+)$/, -1);
  OPTS.atlasDump = l.includes('atlas');
  // (decimoquinta prueba) vritmo: cada post a su ritmo (1), o todos a 90, 80 o 60 (vritmo90, vritmo80, vritmo60)
  OPTS.vritmo = l.includes('vritmo') ? 1 : num(/^vritmo(\d+)$/, 0);
  // (decimosexta prueba) vmesh3 (el umbral, 1000 px) o vmesh250, vmesh1000 y vmesh4000
  OPTS.vmesh3 = l.includes('vmesh3') ? 1000 : num(/^vmesh(250|1000|4000)$/, 0);
  // (decimoctava prueba) los cambios de la prueba, un bit cada uno (SpikeVk18.h): x18-<bits>. Sin opciones, los que quedaron
  OPTS.x18 = num(/^x18-(\d+)$/, s ? 0 : X18);
  // (y el juego de shaders de afuera con el que va: j18-<nombre>)
  OPTS.j18 = (l.map((x) => /^j18-(\w+)$/.exec(x)).find(Boolean) || ['', s ? '' : J18])[1];
  const no = l.filter((x) => ![...ADOPTADAS, ...APAGADAS, ...DE_PRUEBA, ...DE_ANTES, 'atlas'].includes(x) && !/^(ub|vflat|cap)\d+$/.test(x) && !/^x18-\d+$/.test(x) && !/^j18-\w+$/.test(x) && !/^vritmo(90|80|60)?$/.test(x) && !/^vmesh(3|250|1000|4000)$/.test(x));
  if (no.length) log({ ev: 'error', where: 'opciones', msg: `ya no existen: ${no.join(', ')}` });
}
setOpts('');
const T = (n) => { if (Skia.traceBegin) Skia.traceBegin(n); };
const TE = () => { if (Skia.traceEnd) Skia.traceEnd(); };

// ---------- la feed ----------
// La dibuja el renderer propio (native/skia/SpikeVk.h) en una SurfaceView detrás de la FlashList, con su hilo
// (SpikeFeedSurface.kt). La FlashList se encarga del scroll: cada celda es solo el lugar de su post.
const Cell = memo(function Cell({ cell }) { return <View style={{ height: cell.h }} />; });

// (prueba rápida) la recolección de basura de Hermes, en el runtime de JS y en el del hilo de UI (worklets):
// cantidad y tiempo, de HermesInternal.getInstrumentedStats (js_numGCs, js_gcTime y js_gcCPUTime, en segundos)
function gcNow() {
  const pick = (x) => (x ? { n: x.js_numGCs || 0, ms: 1000 * (x.js_gcTime || 0), cpuMs: 1000 * (x.js_gcCPUTime || 0) } : null);
  const H = globalThis.HermesInternal;
  let ui = null;
  try {
    ui = runOnUISync(() => {
      'worklet';
      const h = globalThis.HermesInternal;
      return h && h.getInstrumentedStats ? h.getInstrumentedStats() : null;
    });
  } catch (e) { /* */ }
  return { js: pick(H && H.getInstrumentedStats ? H.getInstrumentedStats() : null), ui: pick(ui) };
}
function gcDiff(a, b, secs) {
  const d = (x, y) => (x && y ? { gcs: y.n - x.n, ms: +(y.ms - x.ms).toFixed(1), cpuMs: +(y.cpuMs - x.cpuMs).toFixed(1), perS: +((y.n - x.n) / secs).toFixed(2) } : null);
  return a && b ? { js: d(a.js, b.js), ui: d(a.ui, b.ui) } : null;
}

// El constructor del atlas (hilo de JS): el atlas en mosaicos (src/render/arm3.js). Lo que arma va directo a la cola del
// hilo de render (native/skia/SpikeFeed.h, Engine::processQueue), en orden: así una caja nunca apunta a una región que
// todavía no se subió.
function useAtlasBuilder({ posts, FF, W, vw, vh, fonts, rs, span }) {
  const S = useRef(null);
  useEffect(() => {
    const pushDirect = (items) => {
      for (const it of items) {
        if (it.t === 'w') {
          Skia.Feed.upload(it.id, it.a8, it.x, it.y, it.w, it.h, it.data);
          if (it.data.dispose) it.data.dispose();
        } else if (it.t === 'drop') Skia.Feed.dropPage(it.id);
        else if (it.t === 'ring') Skia.Feed.ring(it.id, it.a8, it.x, it.y, it.w, it.h);
        else if (it.t === 'prog') Skia.Feed.setProg(it.i, it.packed);
        else if (it.t === 'unprog') Skia.Feed.unprog(it.i, it.gen);
        else if (it.t === 'spr') Skia.Feed.spr(it.i, it.gen, it.k, it.vals, it.mesh || null);
      }
    };
    const pool = workers(OPTS.thr);
    // (duodécima prueba) el atlas en mosaicos (src/render/arm3.js)
    const [nA8, nRgba] = RES;
    const st = { arm: null, dead: false };
    const push3 = (items) => { if (!st.dead) pushDirect(items); };
    const md = meshDirs();
    const cd = coreDirs();
    Skia.Feed.meshDirs([...md.cs, ...md.sn], [...cd.cs, ...cd.sn]);
    if (OPTS.prepcpp && !cppPrep()) log({ ev: 'error', where: 'prepcpp', msg: 'con estas opciones no va: se prepara en JavaScript' });
    let ids = null;
    if (cppPrep()) {
      const c0 = Skia.Feed.cpuNow();
      startCpp(fonts);
      ids = addPosts(posts);
      log({ ev: 'info', what: 'prepcpp', posts: ids.length, cpu: +(Skia.Feed.cpuNow() - c0).toFixed(1) });
    }
    const B3 = new Builder3({
      cpp: ids ? cppEnv(ids, { W, vw, vh, dpr: DPR, low: !!OPTS.low, occl: !!OPTS.occl, merge: !!OPTS.merge }) : null,
      n: posts.length, nA8, nRgba, pool, vh, mesh: !!OPTS.mesh, occ: !!(OPTS.vocc || OPTS.vsplit || OPTS.vnucleo || OPTS.vfondoc), chk: !!OPTS.armchk, log, push: push3,
      span: (i) => span[i], card: (i) => [rs[i].t, rs[i].b], scroll: () => Skia.Feed.scrollNow(),
      skew: !!OPTS.lugares, lote: !!OPTS.armlote, hora: !!OPTS.armhora, fondo: OPTS.vplaca ? () => Skia.Feed.fondoNow() : null,
      guarda: !!OPTS.prepguarda, antes: !!OPTS.prepantes,
      prepare: (i) => {
        T('sn.preparar');
        // (decimocuarta prueba) la CPU de cada parte
        const c0 = Skia.Feed.cpuNow();
        const t0 = TXT.ms;
        const P = prepPost(posts[i], W, fonts, { atlas: true });
        const c1 = Skia.Feed.cpuNow();
        const txt = TXT.ms - t0;
        const G = buildProgram(P, DPR);
        const c2 = Skia.Feed.cpuNow();
        const fondo = buildFondo(FF[i], vw, vh, DPR, G);
        const c3 = Skia.Feed.cpuNow();
        TE();
        return { P, G, fondo, cost: { txt, el: c1 - c0 - txt, prog: c2 - c1, fondo: c3 - c2 } };
      },
      publish: (R, SPR, MS, Q, B) => {
        // (prepcpp) publicar es pasar la clave y dónde quedó cada caja
        if (ids) { if (!st.dead && !Skia.Feed.setProgKey(R.i, R.key, R.gen, SPR, Float32Array.from(Q), Float32Array.from(B))) log({ ev: 'error', where: 'publicar', i: R.i, msg: 'la clave no está' }); return; }
        const { P, G, fondo } = R;
        const prog = {
          N: Float32Array.from(G.nodes), A: Float64Array.from(G.anims), ops: Float32Array.from(G.ops), SPR, MS, objs: G.objs,
          W: P.W, H: P.H, tilt: P.tilt || 0, ovTop: P.ovTop, ovBottom: P.ovBottom, fondo, opaque: OPTS.occl ? G.opaque : null, gen: R.gen, level: 0, Q, B,
        };
        push3([{ t: 'prog', i: R.i, prog, packed: packProg(prog) }]);
      },
    }, Skia);
    st.arm = B3;
    S.current = st;
    if (OPTS.prepya) {
      const tp = Date.now();
      B3.prepAll().then(() => { if (!st.dead) { log({ ev: 'info', what: 'prepya', posts: posts.length, ms: Date.now() - tp }); B3.kick(); } }).catch((e) => log({ ev: 'error', where: 'prepya', msg: String(e && e.message) }));
    } else B3.kick();
    return () => {
      st.dead = true;
      B3.stop();
      if (ids) dropPosts(ids);
    };
  }, [posts, FF, W, vw, vh, fonts, rs, span]);
  // (duodécima prueba) el aviso del scroll, con la hora en que salió del hilo de UI
  const onScroll = useCallback((t) => { const st = S.current; if (st && st.arm) st.arm.onScroll(t); }, []);
  // (undécima prueba) los lanzamientos: al soltar el dedo, dónde va a frenar el scroll (y, al frenar, dónde frenó)
  const onFling = useCallback((target, info) => {
    const st = S.current;
    if (!st || !st.arm) return;
    const B2 = st.arm;
    if (target != null) { B2.setFling(target, info ? info.pred : null, info ? info.curve : null); if (info && B2.st.flings.length < 200) B2.st.flings.push({ ...info, target }); return; }
    B2.setFling(null);
    const f = B2.st.flings[B2.st.flings.length - 1];
    // (si el dedo lo corta antes de frenar: dónde iba y si el post del centro ya tenía lo completo)
    const fullOf = (i) => B2.complete(B2.recs.get(i));
    if (f && info && info.cut) { if (f.end == null && f.cutY == null) { f.cutY = info.y; f.cutMs = Date.now() - f.t; f.cutPost = info.post; f.fullAtCut = fullOf(info.post); } return; }
    if (f && info && f.end == null) {
      f.end = info.y;
      f.endPost = info.post;
      const R = B2.recs.get(f.target);
      f.full = !!(R && R.full && !R.full.level && R.full.done === R.full.boxes.length);
      f.fullAtStop = fullOf(info.post);
    }
  }, []);
  return { S, onFling, onScroll };
}

// (undécima prueba) cuánto recorre un lanzamiento de Android (OverScroller, la curva por defecto) a v px/s, en px
// (calibrado en el Moto g84 con las trayectorias de la prueba: la velocidad viene en dp por ms, y la que usa OverScroller es
//  unas 2,2 veces esa, en px por s / 1000; con la fricción por defecto, 0,015)
const FLING_UNIT = 2.2;
const FLING_SIGN = -1; // (la velocidad del dedo: hacia arriba, el scroll baja)
const FLING_K = 1;
function flingDist(v) {
  const DEC = Math.log(0.78) / Math.log(0.9);
  const phys = 9.80665 * 39.37 * (DPR * 160) * 0.84;
  const fr = 0.015 * phys;
  const l = Math.log((0.35 * v) / fr);
  return fr * Math.exp((DEC / (DEC - 1)) * l);
}

// (undécima prueba) lo que midió el armado revisado en una fase de la corrida: los contadores por parte, el desglose de las
// cajas, los hilos de armado y cada post que entró en la pantalla (del registro del motor: Skia.Feed.postLog), con por
// qué no entró completo, cruzado con la línea de tiempo del armado (rec0: el reloj de JS cuando empezó el registro)
function armSummary(B2, rec0) {
  const S = B2.st;
  const ms = Math.max(1, Date.now() - S.t0);
  const qq = (arr, k) => { const a = arr.filter((x) => typeof x === 'number' && x === x).sort((x, y) => x - y); return a.length ? +a[Math.min(a.length - 1, Math.floor(k * a.length))].toFixed(2) : null; };
  const mean = (arr) => (arr.length ? +(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2) : null);
  const parts = {};
  for (const [k, x] of Object.entries(S.parts)) parts[k] = { ...x, mb: +(x.bytes / 1048576).toFixed(1), cpuMs: Math.round(x.cpuMs), wallMs: Math.round(x.wallMs), bytes: undefined };
  const box = {};
  for (const [k, a] of Object.entries(S.box)) box[k] = { n: a.length, med: qq(a, 0.5), p95: qq(a, 0.95), mean: mean(a), sum: Math.round(a.reduce((x, y) => x + y, 0)) };
  const pool = B2.env.pool;
  const workers = pool ? pool.map((w) => ({ busyPct: +((100 * w.busyMs) / ms).toFixed(1), workPct: +((100 * (w.workMs || 0)) / ms).toFixed(1), boxes: w.boxes })) : null;
  let visits = [];
  try { visits = JSON.parse(Skia.Feed.postLog()); } catch (e) { visits = []; }
  const TL = [...B2.hist, ...[...B2.recs.values()].map((R) => ({ i: R.i, gen: R.gen, ...R.tl, live: true, level: R.full ? R.full.level : null }))];
  const threads = pool ? pool.length : 1;
  const rel = (x, T) => (x == null ? null : Math.round(x - T));
  const posts = visits.map((v) => {
    const T = rec0 + v.in;
    // (decimotercera prueba) con arm3, el primer armado que coincide con el rato en que se vio el post, también si empezó
    // después de que entró; y la hora del borrador es la del primero. Cuánto se vio sin su borrador lo dice el motor (nd)
    const Tout = v.out > v.in ? rec0 + v.out : Infinity;
    const tl = S.tpl ? TL.filter((x) => x.i === v.i && x.win <= Tout && (x.out == null || x.out >= T - 50)).sort((a, b) => a.win - b.win)[0] || null
      : TL.filter((x) => x.i === v.i && x.win <= T + 50 && (x.out == null || x.out >= T - 50)).pop() || null;
    let why = null;
    if (v.s) why = 'ya se veía';
    else if (v.q === 0) why = null;
    else if (v.q === 99) why = 'vacío';
    else if (v.q >= 3) why = 'reducido';
    else if (!tl) why = 'sin registro';
    else if (tl.fullStart == null || tl.fullStart > T) why = tl.fullBlocked != null && tl.fullBlocked <= T ? 'no había empezado: sin lugar' : 'no había empezado: otra cosa por delante';
    else why = T - tl.fullStart < tl.fullWork / threads ? 'empezó tarde' : 'no terminó a tiempo';
    return {
      i: v.i, s: v.s, t: v.in, y: v.y, q: v.q, why, off: v.off, coff: v.coff, cq: v.cq, cmax: v.cmax, c: v.c, out: v.out, full: v.full,
      win: tl ? rel(T, tl.win) : null, draft: tl ? rel(tl.draft0 != null ? tl.draft0 : tl.draft, T) : null, nd: v.nd, td: v.td, fullStart: tl ? rel(tl.fullStart, T) : null, fullDone: tl ? rel(tl.fullDone, T) : null,
      fullWork: tl ? Math.round(tl.fullWork) : null, prep: tl ? tl.prepMs : null,
      // (decimocuarta prueba) si entró ya preparado (ms antes de entrar), y si se preparó en un rato libre
      ready: tl && tl.ready ? rel(T, tl.ready) : null, adv: tl ? !!tl.adv : null,
    };
  });
  const ent = posts.filter((p) => !p.s);
  // (duodécima prueba) las desapariciones y las bajadas al borrador que vio el motor, y lo del atlas en mosaicos
  let gone = null;
  try { gone = JSON.parse(Skia.Feed.goneLog()); } catch (e) { gone = { error: String(e && e.message) }; }
  const t12 = S.tpl ? {
    visTry: S.visTry, noTiles: S.noTiles, noBlock: S.noBlock, noFullVis: S.noFullVis, notices: S.notices, late: S.late, lateMax: S.lateMax, freeMin: S.freeMin, free: { ...B2.A.free }, total: B2.A.total,
    skipQueued: S.skipQueued, pcs: S.pcs, pcsEmpty: S.pcsEmpty, tilesBack: S.tilesBack, tpl: { n: S.tpl.length, med: qq(S.tpl, 0.5), p95: qq(S.tpl, 0.95), max: qq(S.tpl, 1) },
  } : null;
  // (decimotercera prueba) cuánto se vio cada post sin su borrador (motor), y los lotes, los salteados, la hora de llegada
  // y la CPU del hilo de JS por caja y por viaje a los hilos de armado
  let t13 = null;
  if (S.js) {
    const nds = posts.filter((p) => p.nd > 0).sort((a, b) => b.nd - a.nd);
    const per1 = (x, n) => (n ? +(x / n).toFixed(3) : null);
    const J = S.js;
    const flMs = S.fl.ms + (S.fl.t0 != null ? Date.now() - S.fl.t0 : 0);
    const abs = (a) => a.map(Math.abs);
    t13 = {
      ndMax: nds.length ? nds[0].nd : 0, nd100: nds.filter((p) => p.nd > 100).length, ndSum: Math.round(nds.reduce((a, p) => a + p.nd, 0)), nd: nds.slice(0, 30).map((p) => ({ i: p.i, nd: p.nd, td: p.td, win: p.win, draft: p.draft, prep: p.prep, why: p.why })),
      js: { ...J, pickBox: per1(J.pick, J.boxes), sendBox: per1(J.send, J.boxes), recvBox: per1(J.recv, J.boxes), pickTrip: per1(J.pick, J.trips), sendTrip: per1(J.send, J.trips), recvTrip: per1(J.recv, J.trips) },
      lots: { ...S.lots, boxes: { n: S.lots.boxes.length, med: qq(S.lots.boxes, 0.5), mean: mean(S.lots.boxes), max: qq(S.lots.boxes, 1) } },
      skip: { ...S.skip, list: (S.skip.list || []).slice(0, 30) },
      eta: { enter: { n: S.eta.enter.length, med: qq(S.eta.enter, 0.5), abs: qq(abs(S.eta.enter), 0.5), abs95: qq(abs(S.eta.enter), 0.95) }, ready: { n: S.eta.ready.length, med: qq(S.eta.ready, 0.5), abs: qq(abs(S.eta.ready), 0.5), abs95: qq(abs(S.eta.ready), 0.95) } },
      fling: { ms: Math.round(flMs), borradores: S.fl.pubs, porSegundo: flMs > 0 ? +((1000 * S.fl.pubs) / flMs).toFixed(2) : null },
      draftMs: { n: S.durs.length, med: qq(S.durs, 0.5), p95: qq(S.durs, 0.95), max: qq(S.durs, 1) }, holds: S.holds, horaPlans: S.horaPlans,
    };
  }
  // (decimocuarta prueba) cada preparación (CPU por parte, de reloj, hilo y núcleos) y cuántos entraron ya preparados
  const t14 = S.p14 ? {
    ...S.p14, kept: B2.kept ? B2.kept.size : null, entraron: ent.length, preparados: ent.filter((p) => p.ready != null && p.ready >= 0).length, adelantados: ent.filter((p) => p.adv && p.ready >= 0).length,
    list: S.p14.list.map((x) => { const o = {}; for (const [k, v] of Object.entries(x)) o[k] = k === 't' ? v - rec0 : typeof v === 'number' ? +v.toFixed(2) : v; return o; }),
  } : null;
  const whys = {};
  for (const p of ent) if (p.why) whys[p.why] = (whys[p.why] || 0) + 1;
  const sum = (a) => Math.round(a.reduce((x, y) => x + (y || 0), 0));
  return {
    gone, t12, t13, t14, parts, box, workers, opened: S.opened, classMiss: S.classMiss, blurrier: S.blurrier, layerMiss: Skia.Feed.layerMiss ? Skia.Feed.layerMiss() : null,
    pagesMax: S.pagesMax, occ: B2.A.occupancy(), prep: { n: S.prep.length, med: qq(S.prep, 0.5), p95: qq(S.prep, 0.95), max: qq(S.prep, 1) },
    pack: { n: S.pack.length, med: qq(S.pack, 0.5), p95: qq(S.pack, 0.95), max: qq(S.pack, 1), exact: B2.A.exactN }, partMB: S.partMB, noRoom: S.noRoom, queueMaxMB: S.queueMaxMB, chk: S.chk, reduced: S.reduced, levels: S.levels, deadDrop: S.deadDrop,
    flings: S.flings, entered: ent.length, empty: ent.filter((p) => p.q === 99).length, notFull: ent.filter((p) => p.q !== 0 && p.q !== 99).length,
    reducedCenter: posts.filter((p) => p.cmax >= 3).length, offFullMs: sum(ent.map((p) => p.off)), centerOffFullMs: sum(posts.map((p) => p.coff)), whys, posts,
  };
}

// ---------- la feed ----------
// FlashList con un ScrollView de Reanimated: el scroll automático se hace desde el hilo de UI (scrollTo)
function useScroller(aref) {
  return useMemo(() => forwardRef(function Scroller(props, ref) {
    return (
      <Animated.ScrollView
        {...props}
        ref={(node) => {
          aref(node);
          if (typeof ref === 'function') ref(node);
          else if (ref) ref.current = node;
        }}
      />
    );
  }), [aref]);
}

function Feed({ id, fonts, ctl, frozen, startAt }) {
  const { width: vw, height: vh } = useWindowDimensions();
  const W = vw - 2 * SIDE;
  const posts = useMemo(() => (DBG.includes('empty') ? makeFeed(id).slice(0, 1) : makeFeed(id)), [id]);
  // medidas de todos los posts (para ubicarlos antes de dibujarlos) y el Fondo de cada uno
  const L = useMemo(() => {
    const t0 = Date.now();
    const ms = posts.map((p) => measurePost(p, W, fonts));
    const cells = [];
    const rs = [];
    let y = TOP;
    ms.forEach((m, i) => {
      const mt = i === 0 ? 0 : GAP + Math.max(ms[i - 1].bottom, m.top);
      cells.push({ m: mt, h: mt + m.H });
      rs.push({ t: y + mt, b: y + mt + m.H });
      y += mt + m.H;
    });
    // (prepcpp: el Fondo lo prepara C++ con el resto del post)
    const FF = cppPrep() ? posts.map(() => []) : posts.map((p) => prepFondo(p.s, p.assets, { W: vw, H: vh }, fonts));
    // (duodécima prueba) lo que ocupa cada post con lo de Alrededor (con el mismo margen que el lienzo, ver prepPost)
    const span = ms.map((m, i) => [rs[i].t - Math.ceil(m.top) - EDGE, rs[i].b + Math.ceil(m.bottom) + EDGE]);
    log({ ev: 'layout', feed: id, posts: posts.length, ms: Date.now() - t0, contentH: y + BOTTOM });
    return { cells, rs, FF, span, contentH: y + BOTTOM };
  }, [posts, W, vw, vh, fonts, id]);

  const aref = useAnimatedRef();
  const scrollY = useScrollOffset(aref);
  const clock = useSharedValue(0);
  const Scroller = useScroller(aref);
  useLayoutEffect(() => {
    try { NativeModules.SpikeNative.feedSurface(true, HZ, !OPTS.nopace); } catch (e) { log({ ev: 'error', where: 'feedSurface', msg: String(e && e.message) }); }
    const rsF = new Float32Array(L.rs.length * 2);
    L.rs.forEach((r, i) => { rsF[2 * i] = r.t; rsF[2 * i + 1] = r.b; });
    Skia.Feed.setLayout(rsF, vw, vh, SIDE, DPR, {
      noFondo: DBG.includes('nofondo'), noPosts: DBG.includes('noposts'), noMorph: DBG.includes('nomorph'), frozen: !!frozen || DBG.includes('frozen'),
      vtile: !!OPTS.vtile, vdepth: !!OPTS.vdepth, vlow: !!OPTS.vlow, vsoft: !!OPTS.vsoft, vastc: !!OPTS.vastc, vkDbg: +((/vkd(\d+)/.exec(DBG) || [])[1] || 0),
      vhue: OPTS.vhueb ? 2 : OPTS.vhue ? 1 : 0, vcard: !!(OPTS.vcard || OPTS.vcardg), vcardg: !!OPTS.vcardg,
      vocc: !!OPTS.vocc, vcardc: !!OPTS.vcardc, vlaymesh: !!OPTS.vlaymesh, vsmall: !!OPTS.vsmall, vfast: OPTS.vfaste ? 2 : OPTS.vfast ? 1 : 0,
      vflat: OPTS.vflat, vcost: !!OPTS.vcost, atlasDump: !!OPTS.atlasDump,
      vlclear: !!OPTS.vlclear, vknock: !!OPTS.vknock, vrs: !!OPTS.vrs, vsplit: !!OPTS.vsplit, vwarm: !!OPTS.vwarm, vmem0: !!OPTS.vmem0,
      vlowm: !!OPTS.vlowm, vsclear: !!OPTS.vsclear, vscr: !!OPTS.vscr,
      resA8: RES[0], resRgba: RES[1], vin: !!OPTS.vin,
      vdyn: OPTS.vdynfs ? 2 : OPTS.vdyn ? 1 : 0, vdynFix: OPTS.vdyn90 ? 0.9 : 0,
      nopace: !!OPTS.nopace, pace3: !!OPTS.pace3, vplaca: !!OPTS.vplaca, vlfit: !!OPTS.vlfit, vlhalf: !!OPTS.vlhalf, vlmov: !!OPTS.vlmov, demlanz: !!OPTS.demlanz, vf16: !!OPTS.vf16, vritmo: OPTS.vritmo, vrapido: !!OPTS.vrapido, vadpf: !!OPTS.vadpf, vmesh3: OPTS.vmesh3, vnucleo: !!OPTS.vnucleo, vfondoc: !!OPTS.vfondoc, vdesv: !!OPTS.vdesv, vpasos: !!OPTS.vpasos, vquieto: !!OPTS.vquieto, vdesvRef: !!OPTS.vdesvref, placaAll: !!OPTS.placatodo,
      // (thread: lo que se publica va por la misma cola que sus píxeles, en orden)
      thread: !OPTS.directo, ub: OPTS.ub, hz: HZ, x18: OPTS.x18, j18: OPTS.j18,
    }, OPTS.vplaca || OPTS.placatodo ? plates(posts) : new Float32Array(0));
    return () => {
      Skia.Feed.reset();
      try { NativeModules.SpikeNative.feedSurface(false, HZ, false); } catch (e) { /* */ }
    };
  }, [L, vw, vh, frozen, posts]);
  const builder = useAtlasBuilder({ posts, FF: L.FF, W, vw, vh, fonts, rs: L.rs, span: L.span });
  // (el hilo de render lee la última posición del scroll al empezar cada cuadro)
  // (decimoséptima prueba, vrecorre) reproduciendo un recorrido grabado, la lista se queda quieta y la posición sale de ahí:
  // la del cuadro la saca el hilo de render (smoothY) y esta es la que usa la carga de los posts
  const play = useSharedValue(false);
  const playY = useSharedValue(0);
  const [lock, setLock] = useState(false);
  useAnimatedReaction(() => (play.value ? playY.value : scrollY.value), (v) => { Skia.Feed.setScroll(v); });
  // (undécima prueba) los lanzamientos: al soltar el dedo, dónde va a frenar el scroll (la cuenta de OverScroller de
  // Android con la velocidad que da React Native, en px por ms) y el post que va a quedar en el centro
  const centerAt = useCallback((y) => { const c = y + vh / 2; let i = 0; for (let k = 0; k < L.rs.length; k++) if (L.rs[k].t - GAP / 2 <= c) i = k; return i; }, [L, vh]);
  // (al volver a tocar, dónde estaba el lanzamiento anterior y cuánto llevaba: para calibrar la cuenta)
  const onBeginDrag = useCallback((e) => {
    const y = e && e.nativeEvent && e.nativeEvent.contentOffset ? e.nativeEvent.contentOffset.y : null;
    builder.onFling(null, y == null ? null : { cut: true, y: Math.round(y), post: centerAt(y) });
  }, [builder, centerAt]);
  const onEndDrag = useCallback((e) => {
    const ne = e.nativeEvent || {};
    const v = ne.velocity ? ne.velocity.y : 0;
    const y0 = ne.contentOffset ? ne.contentOffset.y : 0;
    const vps = Math.abs(v) * 1000 * FLING_UNIT;
    if (vps < 250) return;
    const dist = (flingDist(vps) * FLING_K) / DPR;
    const sgn = FLING_SIGN * Math.sign(v);
    const pred = Math.max(0, Math.min(Math.max(0, L.contentH - vh), y0 + sgn * dist));
    builder.onFling(centerAt(pred), { v: +v.toFixed(3), y0: Math.round(y0), pred: Math.round(pred), t: Date.now(), curve: { y0, dist: sgn * dist, ms: flingCurve(vps * FLING_K, DPR * 160).ms } });
  }, [builder, centerAt, L, vh]);
  const onMomEnd = useCallback((e) => {
    const y = e.nativeEvent && e.nativeEvent.contentOffset ? e.nativeEvent.contentOffset.y : 0;
    builder.onFling(null, { y: Math.round(y), post: centerAt(y) });
  }, [builder, centerAt]);
  // (duodécima prueba, arm3) el aviso del scroll: cuando cambia qué posts se ven (la tarjeta o lo de Alrededor) o cada
  // 96 dp, con la hora
  const spC = L.span;
  useAnimatedReaction(() => {
    const y = play.value ? playY.value : scrollY.value;
    let first = -1;
    let last = -1;
    for (let i = 0; i < spC.length; i++) if (spC[i][1] > y && spC[i][0] < y + vh) { if (first < 0) first = i; last = i; }
    return `${first},${last},${Math.floor(y / 96)}`;
  }, (v, prev) => { if (v && v !== prev) runOnJS(builder.onScroll)(Date.now()); }, [spC, vh]);

  // reloj, scroll automático y medición de cuadros (todo en el hilo de UI)
  const auto = useSharedValue(0);
  const dir = useSharedValue(1);
  const pos = useSharedValue(0);
  const rec = useSharedValue(false);
  const st0 = () => ({ n: 0, ms: 0, worst: 0, dropped: 0, big: 0, gaps: [] });
  const st = useSharedValue(st0());
  const maxY = Math.max(0, L.contentH - vh);
  const per = 1000 / HZ;
  useFrameCallback((fi) => {
    clock.value = fi.timestamp / 1000;
    const dt = fi.timeSincePreviousFrame || 0;
    // (cuarta prueba: el scroll que usan las vistas en este cuadro, para medir el desfase con lo que dibuja el hilo propio)
    // (siempre: también cuenta los fps del hilo de UI para el panel; el desfase solo se anota mientras se mide)
    if (play.value) { const py = Skia.Feed.pathY(); if (py >= 0) playY.value = py; }
    Skia.Feed.markUI(fi.timestamp, play.value ? playY.value : scrollY.value);
    if (auto.value) {
      let y = pos.value + dir.value * SPEED * (dt / 1000);
      if (y >= maxY) { y = maxY; dir.value = -1; }
      if (y <= 0) { y = 0; dir.value = 1; }
      pos.value = y;
      scrollTo(aref, 0, y, false);
    }
    if (rec.value && dt > 0) {
      st.modify((v) => {
        'worklet';
        v.n += 1;
        v.ms += dt;
        if (dt > v.worst) v.worst = dt;
        // a 60 Hz un cuadro dura 16.7 ms (a 120, 8.3): lo que tarda más se cuenta como cuadros perdidos
        const lost = Math.round(dt / per) - 1;
        if (lost > 0) { v.dropped += lost; if (dt > 50) v.big += 1; if (v.gaps.length < 300) v.gaps.push([Math.round(v.ms), Math.round(dt), Math.round(scrollY.value)]); }
        return v;
      });
    }
  });

  // fps del hilo de JS
  const js = useRef({ n: 0, t0: 0, worst: 0, last: 0, on: false });
  useEffect(() => {
    let rid = 0;
    const loop = (t) => {
      const j = js.current;
      if (j.on) { j.n++; if (j.last) j.worst = Math.max(j.worst, t - j.last); j.last = t; }
      rid = requestAnimationFrame(loop);
    };
    rid = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rid);
  }, []);

  // control desde afuera (corridas automáticas)
  useEffect(() => {
    ctl.current = {
      // (las pruebas de la cuarta: llevar la feed a un lugar)
      scrollTo: (y) => listRef.current && listRef.current.scrollToOffset({ offset: y, animated: false }),
      maxY: () => maxY,
      // (decimoséptima prueba, vrecorre) la lista quieta y el recorrido de `file`; devuelve cuántas posiciones tiene
      lock: (on) => setLock(on),
      play: (file) => {
        const n = file ? Skia.Feed.pathPlay(file) : 0;
        if (!file) Skia.Feed.pathOff();
        playY.value = file && n > 10 ? Math.max(0, Skia.Feed.pathY()) : scrollY.value;
        play.value = !!file && n > 10;
        return n;
      },
      // (décima prueba) dónde está cada post en el contenido y el alto de la pantalla (para ubicar las capturas)
      lay: () => ({ rs: L.rs, vh }),
      // listo para medir: el armado ya publicó algún post
      ready: () => !!(builder.S.current && builder.S.current.arm && [...builder.S.current.arm.recs.values()].some((r) => r.published)),
      // (sexta prueba) la pantalla completa: el armado terminó (también la resolución completa de los borradores), no
      // queda nada por subir y cada post que se ve tiene su programa; con el nivel de cada uno
      settled: () => {
        const s = builder.S.current;
        if (!s || !s.arm) return { ok: false };
        const B3 = s.arm;
        return { ok: !Skia.Feed.pending().cmds && B3.settled(), first: B3.want.first, last: B3.want.last, levels: B3.levels() };
      },
      // el armado (nuevos y vistos espera a que el primer post esté completo; y la verificación de armnat)
      arm: () => (builder.S.current && builder.S.current.arm) || null,
      // (undécima prueba) el scroll automático, sin medir (la verificación de los huecos: ida y vuelta)
      autoScroll: (on) => { if (on) { pos.value = scrollY.value; dir.value = 1; } auto.value = on ? 1 : 0; },
      start: (scroll) => {
        st.value = st0();
        if (builder.S.current && builder.S.current.arm) builder.S.current.arm.resetStats();
        js.current = { n: 0, t0: performance.now(), worst: 0, last: 0, on: true };
        if (Skia.gpuStats) Skia.gpuStats(true);
        Skia.Feed.rec(true);
        // (décima prueba) el reloj de JS cuando empieza el registro por cuadro (los posts vacíos se cruzan con el armado)
        js.current.rec0 = Date.now();
        js.current.gc = gcNow();
        rec.value = true;
        if (scroll) { pos.value = scrollY.value; dir.value = 1; auto.value = 1; }
      },
      stop: (tag) => {
        rec.value = false;
        auto.value = 0;
        const v = st.value;
        const G0 = Skia.gpuStats ? Skia.gpuStats(false) : null;
        const r2 = (x) => (x && x.n ? { n: x.n, med: +x.med.toFixed(2), p95: +x.p95.toFixed(2), max: +x.max.toFixed(2), mean: +x.mean.toFixed(2) } : null);
        const gpu = G0 && G0.ok ? { ...r2(G0.slots[0]), low: r2(G0.slots[1]), up: r2(G0.slots[2]), off: r2(G0.slots[3]), cpu: r2(G0.cpu), disjoint: G0.disjoint, dropped: G0.dropped } : { ok: false };
        const j = js.current;
        j.on = false;
        const secs = v.ms / 1000;
        const gc = gcDiff(j.gc, gcNow(), Math.max(secs, 0.001));
        // lo que midió el cuadro (tiempos por paso, llamadas, capas, vértices y desfase): los cuadros (fps y perdidos) son los
        // del hilo de render; los del hilo de UI van aparte, en uiThread
        Skia.Feed.rec(false);
        const c4 = Skia.Feed.stats();
        if (c4.vkInfo) { try { c4.vkInfo = JSON.parse(c4.vkInfo); } catch (e) { /* */ } }
        // (décima prueba) el registro por cuadro, en un CSV que baja el corredor, y los posts que entraron vacíos
        let frames10 = null;
        if (tag) {
          try {
            const n = Skia.Feed.framesDump(`/sdcard/Android/data/com.soulnet.spike3/files/frames-${tag}.csv`);
            let em = [];
            try { em = JSON.parse(Skia.Feed.empties()); } catch (e) { em = []; }
            frames10 = { n, vacios: em };
          } catch (e) { frames10 = { error: String(e && e.message) }; }
        }
        const uiR = { frames: v.n, uiFps: +(v.n / secs).toFixed(1), dropped: v.dropped, droppedPct: +((100 * v.dropped) / (v.n + v.dropped)).toFixed(1), worstMs: +v.worst.toFixed(1), over50: v.big, gaps: v.gaps.slice(0, 30) };
        const thr = c4.frames ? {
          frames: c4.frames, uiFps: c4.fps, dropped: c4.dropped, droppedPct: c4.droppedPct, worstMs: c4.worstMs, over50: c4.over50, gaps: c4.gaps,
        } : null;
        // el armado y la subida (después de dejar de grabar: el registro por post ya está cerrado)
        const B = builder.S.current;
        let atlas = null;
        if (B && B.arm) {
          atlas = {
            capMB: CAP_MB, upFrames: c4.upFrames, upLost: c4.upLost, upKB: c4.upKB,
            morphFrames: c4.morphFrames, morphFps: c4.morphFps ?? null, morphDroppedPct: c4.morphDroppedPct ?? null,
            enter: c4.enter, waited: c4.waited, waitMed: c4.waits.med, waitP95: c4.waits.p95, waitMax: c4.waits.max,
            callsPerFrame: c4.callsPerFrame, vertsPerFrame: c4.vertsPerFrame, livePerFrame: c4.livePerFrame, fillFondo: c4.fillFondo, fillPosts: c4.fillPosts,
          };
          try { atlas.arm = armSummary(B.arm, js.current.rec0 || 0); } catch (e) { atlas.arm = { error: String(e && e.message), stack: String(e && e.stack).slice(0, 300) }; }
        }
        return {
          cpp: c4, uiThread: uiR, gc, frames10, atlas, gpu, hz: HZ, opt: Object.keys(OPTS).filter((k) => OPTS[k]).join(','),
          secs: +secs.toFixed(1), jsFps: +((1000 * j.n) / (performance.now() - j.t0)).toFixed(1), jsWorstMs: +j.worst.toFixed(1),
          ...(thr || uiR),
        };
      },
    };
  }, [ctl, st, rec, auto, pos, dir, scrollY, builder]);

  // capturas: el post `startAt` al centro de la pantalla
  const listRef = useRef(null);
  useEffect(() => {
    if (startAt == null) return undefined;
    const r = L.rs[startAt];
    const y = Math.max(0, Math.min(maxY, (r.t + r.b) / 2 - vh / 2));
    const tm = setTimeout(() => listRef.current && listRef.current.scrollToOffset({ offset: y, animated: false }), 600);
    return () => clearTimeout(tm);
  }, [startAt, L, maxY, vh]);

  const renderItem = useCallback(({ index }) => <Cell cell={L.cells[index]} />, [L]);

  return (
    <View style={{ flex: 1 }}>
      <FlashList
        ref={listRef}
        data={posts}
        keyExtractor={(p) => p.key}
        renderItem={renderItem}
        renderScrollComponent={Scroller}
        contentContainerStyle={{ paddingTop: TOP, paddingBottom: BOTTOM }}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!lock}
        onScrollBeginDrag={onBeginDrag}
        onScrollEndDrag={onEndDrag}
        onMomentumScrollEnd={onMomEnd}
      />
    </View>
  );
}

// ---------- pantalla y corridas automáticas ----------
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function parseUrl(url) {
  if (!url) return null;
  const m = /^soulnetspike3?:\/\/(\w+)\??(.*)$/.exec(url);
  if (!m) return null;
  const q = Object.fromEntries(m[2].split('&').filter(Boolean).map((kv) => kv.split('=').map(decodeURIComponent)));
  return { cmd: m[1], q };
}

// (décima prueba) dónde queda el scroll para un lugar: una fracción del scroll, o mNN (la transformación del Fondo al NN %,
// en el paso de un post al siguiente más cerca del 45 % del scroll; con mNN@Y, del paso más cerca de Y dp de scroll),
// eb (el post de ese paso entrando por abajo: su borde de arriba 30 px antes del de la pantalla) y lt (saliendo por
// arriba: su borde de abajo 30 px después del de arriba)
function posAt(k, C) {
  const M = C.maxY();
  if (typeof k === 'number') return Math.round(k * M);
  const [tok, at] = String(k).split('@');
  const { rs, vh: H } = C.lay();
  const target = (at != null ? +at : 0.45 * M) + H / 2;
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i + 1 < rs.length; i++) { const d = Math.abs((rs[i].b + rs[i + 1].t) / 2 - target); if (d < bd) { bd = d; best = i; } }
  const i = best;
  if (tok === 'eb') return Math.round(Math.max(0, Math.min(M, rs[i + 1].t - H + 30)));
  if (tok === 'lt') return Math.round(Math.max(0, Math.min(M, rs[i].b - 30)));
  // (decimosexta prueba) qN: el medio entre el post N y el que sigue, en el medio de la pantalla
  if (tok[0] === 'q') { const j = Math.min(rs.length - 2, +tok.slice(1)); return Math.round(Math.max(0, Math.min(M, (rs[j].b + rs[j + 1].t) / 2 - H / 2))); }
  // (decimotercera prueba) pN: el post N en el medio de la pantalla
  if (tok[0] === 'p') { const r = rs[Math.min(rs.length - 1, +tok.slice(1))]; return Math.round(Math.max(0, Math.min(M, (r.t + r.b) / 2 - H / 2))); }
  const want = +tok.slice(1) / 100;
  const mi = Math.min(0.12 * H, (rs[i].b - rs[i].t) * 0.25);
  const mj = Math.min(0.12 * H, (rs[i + 1].b - rs[i + 1].t) * 0.25);
  const a = rs[i].b - mi;
  const b = rs[i + 1].t + mj;
  let lo = 0;
  let hi = 1;
  for (let n = 0; n < 40; n++) { const u = (lo + hi) / 2; if (u * u * (3 - 2 * u) < want) lo = u; else hi = u; }
  return Math.round(Math.max(0, Math.min(M, a + ((lo + hi) / 2) * (b - a) - H / 2)));
}

export default function App() {
  const fonts = useFonts(FONT_FILES);
  const [id, setId] = useState('mezclada');
  const [shot, setShot] = useState(null); // { i } en modo captura
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const ctl = useRef(null);

  const run = useCallback(async (q) => {
    setBusy(true);
    setShot(null);
    const feeds = (q.feeds || 'mezclada').split(',');
    const secs = +(q.secs || 60);
    const fl = +(q.fling || 16);
    DBG = q.dbg || '';
    HZ = +(q.hz || 60);
    setOpts(q.opt);
    globalThis.__snNoTextFx = DBG.includes('notextfx');
    log({ ev: 'plan', feeds, modes: ['C'], secs, dpr: DPR, hz: HZ, opt: q.opt || '' });
    for (const f of feeds) {
      {
        const v = 'C'; // (el nombre de la variante en los registros: la única que queda)
        setNote(`${FEEDS[f] || f} · ${HZ} Hz · ${q.opt || 'lo adoptado'}`);
        // (la app abre con una feed ya montada: si es la misma, sin desmontarla se quedaba con los Hz y las opciones de antes)
        setId('vacia');
        await wait(50); // eslint-disable-line no-await-in-loop
        setId(f);
        // (nuevos y vistos: se empieza apenas se abre la feed)
        await wait(q.nv ? 50 : 5000);
        const tr = Date.now();
        while (!(ctl.current && ctl.current.ready()) && Date.now() - tr < 120000) await wait(q.nv ? 16 : 250); // eslint-disable-line no-await-in-loop
        log({ ev: 'ready', feed: f, mode: v, ms: Date.now() - tr });
        const settle = async (lim) => { const t = Date.now(); while (!ctl.current.settled().ok && Date.now() - t < lim) await wait(200); }; // eslint-disable-line no-await-in-loop
        // (décima prueba, paso 1) range=a,b: se empieza en a, con los posts del tramo ya armados y subidos (se recorre
        // el tramo esperando en cada lugar a que todo lo que se ve esté completo)
        const range = q.range ? q.range.split(',').map(Number) : null;
        if (range) {
          const t0 = Date.now();
          for (let y = range[0]; y <= range[1] + 1; y += 200) { ctl.current.scrollTo(y); await wait(300); await settle(20000); } // eslint-disable-line no-await-in-loop
          ctl.current.scrollTo(range[0]);
          await wait(300);
          await settle(20000);
          await wait(1000);
          log({ ev: 'info', what: 'prebuilt', ms: Date.now() - t0, settled: ctl.current.settled() });
        }
        // 3 s de arrastres antes de medir: el celular sale de reposo (sube la frecuencia de CPU y GPU) en unos 2 s
        // (un error al resumir se anota y la corrida sigue: quien mide no se queda esperando)
        const safeStop = (tag) => { try { return ctl.current.stop(tag); } catch (e) { log({ ev: 'error', where: 'stop', msg: String(e && e.message), stack: String(e && e.stack).slice(0, 400) }); return { error: String(e && e.message) }; } };
        // (la memoria y los hilos los toma la PC antes y después de cada gesto, nunca durante: la app le hace lugar. Con smp=0 no
        // se toman, y la corrida no tiene estas esperas. En nuevos y vistos, solo después: esperar antes cambiaría lo que mide)
        const muestra = async (k) => { if (q.smp === '0') return; log({ ev: 'phase', phase: 'muestra', k, feed: f, mode: v }); await wait(3000); };
        // (decimocuarta prueba, nv=1) "nuevos y vistos": 1 s desde que el primer post está completo, lanzamientos seguidos
        // hasta el final y vuelta igual. Los dedos los pone un proceso que ya está corriendo en el celular (Inject nv) y
        // que mira nv.txt: 1, bajar; 2, subir; 0, quieto; 9, terminar. Cada mitad se mide aparte
        if (q.nv) {
          const say = (x) => Skia.Feed.saveText('/sdcard/Android/data/com.soulnet.spike3/files/nv.txt', String(x));
          say(0);
          const t0 = Date.now();
          // (hasta que se monta, ctl es el de la feed de antes)
          while (!(ctl.current && ctl.current.arm && ctl.current.arm()) && Date.now() - t0 < 60000) await wait(16); // eslint-disable-line no-await-in-loop
          const B3 = ctl.current.arm();
          while (!B3.complete(B3.recs.get(0)) && Date.now() - t0 < 30000) await wait(16); // eslint-disable-line no-await-in-loop
          const full = Date.now() - t0;
          await wait(1000);
          const nv = { antes: B3.st.p14 ? B3.st.p14.list.map(({ i, adv, w, c }) => ({ i, adv, w, c: +c.toFixed(1) })) : null };
          for (const [k, dir, tag] of [['nuevos', 1, 'nvb'], ['vistos', 2, 'nvs']]) {
            const M = ctl.current.maxY();
            const yNow = () => Skia.Feed.scrollNow();
            ctl.current.start(false);
            log({ ev: 'phase', phase: 'nv', k, feed: f, mode: v });
            say(dir);
            const t1 = Date.now();
            while ((dir === 1 ? yNow() < M - 1 : yNow() > 1) && Date.now() - t1 < 120000) await wait(30); // eslint-disable-line no-await-in-loop
            say(0);
            const gms = Date.now() - t1;
            await wait(700); // eslint-disable-line no-await-in-loop
            nv[k] = { ...safeStop(tag), gms, llego: dir === 1 ? yNow() >= M - 1 : yNow() <= 1 };
            await muestra(k === 'nuevos' ? 'scroll' : 'fling'); // eslint-disable-line no-await-in-loop
            await wait(1500); // eslint-disable-line no-await-in-loop
          }
          say(9);
          const out = { ev: 'result', feed: f, mode: v, dbg: DBG, nv, full, scroll: nv.nuevos, fling: nv.vistos, corrida: q.corrida || null };
          let saved = false;
          try { saved = !!Skia.Feed.saveText('/sdcard/Android/data/com.soulnet.spike3/files/resultado.json', JSON.stringify(out)); } catch (e) { /* */ }
          log({ ev: 'info', what: 'guardado', ok: saved });
          if (!saved) log(out);
          else log({ ev: 'result', feed: f, mode: v, nv: true });
          setId('vacia');
          await wait(2500);
          continue; // eslint-disable-line no-continue
        }
        // (décima prueba, paso 1) parado: still=lugar,lugar,... (ver posAt), secs segundos en cada uno, sin deslizar (quien
        // mide no arrastra) y sin cargar nada (se espera a que todo lo que se ve esté completo); un registro por lugar
        // (decimosexta prueba) con bajar=1, después se vuelve arriba y sigue la corrida de siempre
        let quietos = null;
        if (q.still) {
          log({ ev: 'phase', phase: 'warm', feed: f, mode: v });
          const toks = q.still.split(',');
          const out = [];
          for (let k = 0; k < toks.length; k++) {
            const y = posAt(toks[k], ctl.current);
            ctl.current.scrollTo(y);
            await wait(500); // eslint-disable-line no-await-in-loop
            await settle(30000); // eslint-disable-line no-await-in-loop
            await wait(1500); // eslint-disable-line no-await-in-loop
            // (decimosexta prueba) todas las corridas con las animaciones desde la misma hora en cada lugar
            if (q.reloj === '1') { Skia.Feed.clockAt(T_STILL + 20 * k); await wait(300); } // eslint-disable-line no-await-in-loop
            ctl.current.start(false);
            await wait((+q.stillsecs || secs) * 1000); // eslint-disable-line no-await-in-loop
            const r = safeStop(`still-${k}`);
            out.push({ k, at: toks[k], y, n: r && r.frames10 ? r.frames10.n : 0, settled: ctl.current.settled().ok });
            log({ ev: 'info', what: 'still', k, at: toks[k], y });
          }
          if (q.reloj === '1') Skia.Feed.clockAt(-2);
          if (q.bajar === '1') {
            quietos = out;
            ctl.current.scrollTo(0);
            await wait(500);
            await settle(30000);
          } else {
          log({ ev: 'result', feed: f, mode: v, dbg: DBG, scroll: { still: out }, fling: null });
          setId('vacia');
          await wait(2500);
          continue; // eslint-disable-line no-continue
          }
        }
        // (decimoséptima prueba) graba=ruta: el recorrido de esta corrida, desde los arrastres de antes de medir; recorre=ruta
        // (vrecorre): la lista quieta y el renderer reproduce ese recorrido solo
        if (q.recorre) { ctl.current.lock(true); await wait(400); }
        await muestra('scroll');
        log({ ev: 'phase', phase: 'warm', feed: f, mode: v, bajar: 1 });
        if (q.graba) Skia.Feed.pathRec();
        if (q.recorre) log({ ev: 'info', what: 'recorre', n: ctl.current.play(q.recorre) });
        await wait(3000);
        log({ ev: 'phase', phase: 'scroll', feed: f, mode: v });
        ctl.current.start(false); // (el scroll lo hacen arrastres reales desde la PC: tools/bench.mjs)
        await wait(secs * 1000);
        const scroll = safeStop('scroll');
        if (q.graba) log({ ev: 'info', what: 'graba', n: Skia.Feed.pathSave(q.graba) });
        if (q.recorre) { ctl.current.play(null); ctl.current.lock(false); }
        if (quietos && scroll) scroll.still = quietos;
        await muestra('scroll');
        await muestra('fling');
        log({ ev: 'phase', phase: 'fling', feed: f, mode: v });
        ctl.current.start(false);
        await wait(fl * 1000);
        const fling = safeStop('fling');
        await muestra('fling');
        // (duodécima prueba) subir y bajar en el mismo lugar: ud=ms,ms,... (lo que dura lo de cada lugar). En cada uno se
        // espera a que esté todo armado, se mide aparte y los deslizamientos los hace la PC (tools/t3/bench3.mjs)
        const ud = [];
        if (q.ud) {
          const L2 = q.ud.split(',').map(Number);
          for (let k = 0; k < L2.length; k++) {
            const at = (k + 0.5) / L2.length;
            ctl.current.scrollTo(Math.round(at * ctl.current.maxY()));
            await wait(700); // eslint-disable-line no-await-in-loop
            await settle(30000); // eslint-disable-line no-await-in-loop
            await wait(1000); // eslint-disable-line no-await-in-loop
            const ok = ctl.current.settled().ok;
            ctl.current.start(false);
            log({ ev: 'phase', phase: 'ud', k, feed: f, mode: v });
            await wait(L2[k]); // eslint-disable-line no-await-in-loop
            const r = safeStop(`ud-${k}`);
            ud.push({ k, at, settled: ok, n: r && r.frames10 ? r.frames10.n : 0, frames: r.frames, dropped: r.dropped, arm: r.atlas ? r.atlas.arm : null, error: r.error });
          }
        }
        const out = { ev: 'result', feed: f, mode: v, dbg: DBG, scroll, fling, ud, corrida: q.corrida || null };
        // (primero en un archivo, que quien mide trae entero; el logcat queda de respaldo)
        let saved = false;
        try { saved = !!(Skia.Feed && Skia.Feed.saveText && Skia.Feed.saveText('/sdcard/Android/data/com.soulnet.spike3/files/resultado.json', JSON.stringify(out))); } catch (e) { /* */ }
        log({ ev: 'info', what: 'guardado', ok: saved });
        log(out);
        setId('vacia');
        await wait(2500);
      }
    }
    log({ ev: 'done' });
    setNote('listo');
    setBusy(false);
  }, []);

  // La verificación de la imagen: la misma pantalla (mismo tiempo y mismo scroll) con las opciones de `base` y con cada una de
  // `iopts` encima, en varios lugares de cada feed. Las imágenes y su diferencia quedan en el teléfono (q.dir) y las baja el
  // corredor, que las juzga. (Entre los nombres, 'inc' es la captura de la base.)
  const imageCheck = useCallback(async (q) => {
    const dir = q.dir || '/sdcard/Android/data/com.soulnet.spike3/files/t6';
    const base = q.base || ADOPTADAS.join(',');
    // (a+b: b sobre a, comparada contra a; a tiene que ir antes en la lista y se guarda en los slots 3-5)
    const opts = (q.iopts || 'vnada').split(',');
    const feeds = (q.feeds || 'mezclada,extrema,varios').split(',');
    // (décima prueba) los lugares: una fracción del scroll, como siempre, o mNN (la transformación del Fondo al NN %, en el
    // paso de un post al siguiente más cerca del 45 % del scroll), eb (ese post entrando por abajo: su borde de arriba
    // 30 px antes del de la pantalla) y lt (saliendo por arriba: su borde de abajo 30 px después del de arriba)
    const KS = q.ks ? q.ks.split(',').map((x) => (/^[\d.]+$/.test(x) ? +x : x)) : [0.1, 0.45, 0.8];
    const kName = (k) => (typeof k === 'number' ? String(Math.round(k * 100)) : k);
    const T0 = 7.3; // (el tiempo de cada lugar: T0 + 1,7 s por lugar, en medio de las animaciones)
    const results = [];
    const posY = (k) => posAt(k, ctl.current);
    // (quieto: ya está en su lugar y con todo armado, no se vuelve a esperar)
    const shot = async (slot, k, quieto) => {
      const tr = Date.now();
      ctl.current.scrollTo(posY(k));
      await wait(quieto ? 50 : 1500);
      let st = ctl.current.settled();
      while (!st.ok && Date.now() - tr < 45000) { await wait(250); st = ctl.current.settled(); } // eslint-disable-line no-await-in-loop
      await wait(quieto ? 50 : 1200);
      st = ctl.current.settled();
      const y = posY(k);
      Skia.Feed.snap(slot, T0 + 1.7 * KS.indexOf(k), y);
      let r = '';
      const t1 = Date.now();
      while (!r && Date.now() - t1 < 5000) { await wait(100); r = Skia.Feed.snapResult(); } // eslint-disable-line no-await-in-loop
      try { r = JSON.parse(r); } catch (e) { r = { ok: false, msg: 'sin captura' }; }
      return { ...r, settled: st };
    };
    // (cada opción puede llevar un diagnóstico, opción:dbg)
    {
      const mode = 'ui'; // (los nombres de las capturas lo llevan, como siempre)
      for (const f of feeds) {
        // (decimoséptima prueba, mismo=1) la feed se arma una sola vez y en cada lugar cambian solo vpasos y vquieto: al
        // armarla de nuevo las cajas caen en otros lugares del atlas, y eso solo ya cambia píxeles de a 1 nivel
        if (q.mismo) {
          HZ = 60;
          setOpts(base);
          setNote(`imagen ${f} · mismo atlas`);
          setId(f);
          await wait(4000); // eslint-disable-line no-await-in-loop
          for (let p = 0; p < KS.length; p++) {
            const k = KS[p], file = `${dir}/${f}-${mode}-${kName(k)}`;
            Skia.Feed.opt17(false, false);
            const s0 = await shot(0, k); // eslint-disable-line no-await-in-loop
            results.push({ feed: f, mode, opt: 'inc', at: k, snap: s0 });
            for (const name of opts) {
              const on = name.split('.');
              Skia.Feed.opt17(on.includes('vpasos'), on.includes('vquieto'));
              const s1 = await shot(9, k, true); // eslint-disable-line no-await-in-loop
              let c = Skia.Feed.cmpSnaps(0, 9, `${file}-${name}`, name === opts[0] ? `${file}-inc` : '');
              try { c = JSON.parse(c); } catch (e) { c = { ok: false, msg: 'sin comparación' }; }
              results.push({ feed: f, mode, opt: name, at: k, snap: s1, ...c, cmpOk: !!c.ok, ok: !!c.ok });
              log({ ev: 'info', what: 'imagen', feed: f, opt: name, at: k, diff: c.diff, maxDelta: c.maxDelta });
            }
          }
          Skia.Feed.opt17(false, false);
          setId('vacia');
          await wait(1500); // eslint-disable-line no-await-in-loop
          Skia.Feed.dropSnaps();
          continue;
        }
        // primero con inc (una captura por lugar, slots 0-2); después cada opción, comparada lugar por lugar
        // (a.b: a y b juntas sobre la base, comparadas contra la base; a+b: b sobre a, comparada contra a)
        const sets = [['inc', base, ''], ...opts.map((x) => { const [o, d] = x.split(':'); return [d ? `${o}-${d}` : o, `${base},${o.split(/[+.]/).join(',')}`, d || '']; })];
        const refOf = (name) => (name.includes('+') ? name.split('+')[0] : '');
        const kept = opts.map((x) => refOf(x.split(':')[0])).filter(Boolean);
        for (const [name, o, dbg] of sets) {
          DBG = dbg;
          HZ = 60;
          setOpts(o);
          setNote(`imagen ${f} · ${name}`);
          setId(f);
          await wait(4000); // eslint-disable-line no-await-in-loop
          if (OPTS.churn) {
            // (undécima prueba, los huecos) 3 minutos de ida y vuelta para que se suelte y se vuelva a ocupar mucho
            const ms = +(q.churn || 180) * 1000;
            log({ ev: 'info', what: 'churn', feed: f, ms });
            ctl.current.autoScroll(true);
            await wait(ms); // eslint-disable-line no-await-in-loop
            ctl.current.autoScroll(false);
            await wait(1000); // eslint-disable-line no-await-in-loop
          }
          for (let p = 0; p < KS.length; p++) {
            const k = KS[p];
            if (name === 'inc') {
              const s0 = await shot(p, k); // eslint-disable-line no-await-in-loop
              results.push({ feed: f, mode, opt: 'inc', at: k, snap: s0 });
              continue;
            }
            // (la que es referencia de otra, a+b, se guarda en los slots 3-5)
            // (décima prueba: con más de 3 lugares, las de referencia desde el slot 10, para no pisar las de Skia)
            const slot = kept.includes(name) ? 10 + p : 9;
            const s1 = await shot(slot, k); // eslint-disable-line no-await-in-loop
            const path = `${dir}/${f}-${mode}-${kName(k)}-${name}`;
            const ref = refOf(name);
            if (ref && !kept.includes(ref)) throw new Error(`falta ${ref} antes de ${name}`);
            // (la de inc se guarda una vez por lugar, con la primera opción)
            let c = Skia.Feed.cmpSnaps(ref ? 10 + p : p, slot, path, name === sets[1][0] ? `${dir}/${f}-${mode}-${kName(k)}-inc` : '');
            try { c = JSON.parse(c); } catch (e) { c = { ok: false, msg: 'sin comparación' }; }
            // criterio (docs/tecnologia.md, "Sexta prueba de rendimiento", paso 0): prelayer sobre mclip, 1 nivel como mucho
            // salvo en las capas anidadas, donde se aceptan 2; las demás (prelayer solo, mclip y cardsh), como mucho el 0,5 %
            // de los píxeles con más de 8 niveles
            // séptima prueba (paso 0): el renderer propio contra el cuadro de Skia, con el criterio de los bordes fuera de
            // lo desenfocado a baja resolución y del desenfoque en el shader, y en esas zonas, la diferencia media de 2
            // niveles como mucho; además, la cuenta del shader de vértices (b.vs) igual a la de la CPU
            const vkName = /vk|vall/.test(name);
            const vsOk = !vkName || !!(c.b && c.b.vs && c.b.vs.ok);
            const pass = !!c.ok && (vkName ? vsOk && (c.blurPct > 0 ? c.over8NoBlurPct <= 0.5 && c.blurMean <= 2 : c.over8Pct <= 0.5)
              : name === 'mclip+prelayer' ? c.maxOut <= 1 && c.maxDelta <= 2 : c.over8Pct <= 0.5);
            const base0 = results.find((x) => x.feed === f && x.mode === mode && x.opt === 'inc' && x.at === k);
            const sameLv = base0 && base0.snap.settled && s1.settled && JSON.stringify(base0.snap.settled.levels) === JSON.stringify(s1.settled.levels);
            results.push({ feed: f, mode, opt: name, at: k, sameLevels: !!sameLv, snap: s1, ...c, cmpOk: !!c.ok, ok: pass });
            log({ ev: 'info', what: 'imagen', feed: f, mode, opt: name, at: k, ok: pass, diff: c.diff, maxDelta: c.maxDelta, maxOut: c.maxOut, over8Pct: c.over8Pct, sameLevels: !!sameLv, blurPct: c.blurPct, blurMean: c.blurMean, over8NoBlurPct: c.over8NoBlurPct, vs: c.b && c.b.vs });
          }
          setId('vacia');
          await wait(1500); // eslint-disable-line no-await-in-loop
        }
        Skia.Feed.dropSnaps();
      }
    }
    DBG = '';
    // (las texturas comprimidas se anotan pero no paran la prueba: si se ven distintas, no se usan; ver "Cómo leerlo")
    const cmp = results.filter((x) => x.opt !== 'inc');
    const req = cmp.filter((x) => !/vastc/.test(x.opt));
    log({ ev: 'check', what: 'imagen', ok: req.length > 0 && req.every((x) => x.ok), bad: req.filter((x) => !x.ok).length, badAstc: cmp.filter((x) => /vastc/.test(x.opt) && !x.ok).length, checks: cmp.length, results });
  }, []);

  // Cuarta prueba (soulnetspike3://check): la cuenta en C++ contra la de JS y el reordenamiento contra el orden original
  const runCheck = useCallback(async (q) => {
    setBusy(true);
    setShot(null);
    setId('vacia');
    await wait(1500);
    const { width: vw, height: vh } = Dimensions.get('window');
    // (only=img: solo la verificación de la imagen; el corredor la pide por feed y por modo, cada vez con la app recién
    // abierta, para que la memoria no se acumule)
    if (q.only === 'img') {
      await imageCheck(q);
      log({ ev: 'done' });
      setNote('listo');
      setBusy(false);
      return;
    }
    // (decimocuarta prueba, only=num14) la preparación en C++ contra la de JavaScript: los números, cada caja y de a dos
    if (q.only === 'num14') {
      setOpts(q.opts);
      const r = await check14({
        feeds: (q.feeds || 'mezclada60,extrema60,varios60,samples').split(',').filter((x) => x !== '-'), azar: +(q.azar || 80), px: q.px !== '0', fonts,
        view: { W: vw - 2 * SIDE, vw, vh, dpr: DPR }, note: setNote, log,
      });
      log({ ev: 'check', what: 'num14', ...r });
      log({ ev: 'done' });
      setNote('listo');
      setBusy(false);
      return;
    }
    // (undécima prueba, only=armchk) armnat contra mesh.js: se recorre cada feed de punta a punta, de a media pantalla,
    // esperando que lo que se ve quede armado; cada caja que se arma en C++ se vuelve a calcular en JS y se compara
    if (q.only === 'armchk') {
      const out = [];
      for (const f of (q.feeds || 'mezclada,extrema,varios').split(',')) {
        DBG = '';
        HZ = 60;
        setOpts(q.opts || [...ADOPTADAS.filter((x) => x !== 'prepcpp'), 'armchk'].join(','));
        setNote(`armnat ${f}`);
        setId(f);
        await wait(4000); // eslint-disable-line no-await-in-loop
        const maxY = ctl.current.maxY();
        for (let y = 0; y <= maxY + 1; y += vh / 2) {
          ctl.current.scrollTo(Math.min(y, maxY));
          const tr = Date.now();
          await wait(400); // eslint-disable-line no-await-in-loop
          while (!ctl.current.settled().ok && Date.now() - tr < 20000) await wait(200); // eslint-disable-line no-await-in-loop
        }
        const B2 = ctl.current.arm();
        const C = B2 ? B2.st.chk : null;
        out.push(C ? { feed: f, boxes: C.boxes, bad: C.bad + (C.coverBad || 0), occ: C.occ, cover: C.cover, coverBad: C.coverBad, posts: B2.st.parts.full.parts, badList: C.badList } : { feed: f, boxes: 0, bad: 1, occ: 0, posts: 0, msg: 'sin el armado' });
        log({ ev: 'info', what: 'armnat', ...out[out.length - 1] });
        setId('vacia');
        await wait(1500); // eslint-disable-line no-await-in-loop
      }
      log({ ev: 'check', what: 'armnat', ok: out.length > 0 && out.every((x) => x.boxes > 0 && x.bad === 0), results: out });
      log({ ev: 'done' });
      setNote('listo');
      setBusy(false);
      return;
    }
    let math;
    try {
      math = check4({ vw, vh, W: vw - 2 * SIDE, fonts, dpr: DPR, side: SIDE });
    } catch (e) {
      math = { ok: false, msg: String(e && e.message), stack: String(e && e.stack).slice(0, 400) };
    }
    log({ ev: 'check', what: 'cuenta', ...math });
    // (only=cuenta: solo la cuenta)
    if (q.only !== 'cuenta' && q.img) await imageCheck(q);
    log({ ev: 'done' });
    setNote('listo');
    setBusy(false);
  }, [fonts, imageCheck]);

  // (decimoctava prueba) el banco (soulnetspike3://banco): en cada lugar de una feed, con todo armado y quieto, los pedidos de
  // q.pide (separados por |) a Skia.Feed.bench18, con la hora y el scroll del lugar; queda en q.out. Con la misma feed y las
  // mismas opciones que la vez anterior no se arma de nuevo (el atlas queda igual).
  const bancoKey = useRef('');
  const banco = useCallback(async (q) => {
    const f = q.feed || 'extrema';
    const base = q.base || ADOPTADAS.join(',');
    const key = `${f} ${base} ${q.hz || 120} ${q.dbg || ''}`;
    setBusy(true);
    setShot(null);
    if (bancoKey.current !== key) {
      setId('vacia');
      await wait(1500);
      DBG = q.dbg || '';
      HZ = +(q.hz || 120);
      setOpts(base);
      setId(f);
      await wait(4000);
      bancoKey.current = key;
    }
    setNote(`banco ${f}`);
    const KS = (q.ks || 'p3').split(',');
    const out = { id: q.id, feed: f, base, lugares: [] };
    for (let p = 0; p < KS.length; p++) {
      const y = posAt(/^[\d.]+$/.test(KS[p]) ? +KS[p] : KS[p], ctl.current);
      ctl.current.scrollTo(y);
      const tr = Date.now();
      await wait(1000); // eslint-disable-line no-await-in-loop
      let st = ctl.current.settled();
      while (!st.ok && Date.now() - tr < 45000) { await wait(200); st = ctl.current.settled(); } // eslint-disable-line no-await-in-loop
      await wait(500); // eslint-disable-line no-await-in-loop
      const r = [];
      for (const x of (q.pide || 'que=banco;v=base').split('|')) {
        Skia.Feed.bench18(`${x.replaceAll('@', KS[p].replace(/\W/g, '_'))};t=${7.3 + 1.7 * p};y=${y}`);
        let a = '';
        const t1 = Date.now();
        while (!a && Date.now() - t1 < 120000) { await wait(60); a = Skia.Feed.bench18Result(); } // eslint-disable-line no-await-in-loop
        try { a = JSON.parse(a); } catch (e) { a = { ok: false, err: 'sin respuesta: ' + String(a).slice(0, 200) }; }
        r.push(a);
      }
      out.lugares.push({ at: KS[p], y, settled: st, r });
    }
    out.fin = true;
    Skia.Feed.saveText(q.out, JSON.stringify(out));
    log({ ev: 'banco', id: q.id, lugares: out.lugares.length, ok: out.lugares.every((l) => l.r.every((x) => x.ok)) });
    setNote('listo');
    setBusy(false);
  }, []);

  useEffect(() => { log({ ev: 'model', ...modelCheck() }); }, []);
  useEffect(() => {
    if (!fonts) return undefined;
    const go = (url) => {
      const c = parseUrl(url);
      if (!c) return;
      if (c.cmd === 'banco') { banco(c.q).catch((e) => log({ ev: 'error', where: 'banco', msg: String((e && e.stack) || e).slice(0, 500) })); return; }
      bancoKey.current = '';
      if (c.cmd === 'run') run(c.q);
      // (un error en la verificación se anota y la termina: antes quedaba callada hasta que el corredor la cortaba)
      if (c.cmd === 'check') runCheck(c.q).catch((e) => log({ ev: 'check', what: 'error', ok: false, msg: String((e && e.stack) || e).slice(0, 500) }) || log({ ev: 'done' }));
      // ver: abre una feed con sus opciones, sin medir, para deslizarla a mano (soulnetspike3://ver?feed=…&opt=…)
      if (c.cmd === 'ver') { DBG = c.q.dbg || ''; setOpts(c.q.opt); HZ = +(c.q.hz || 120); setNote(c.q.nom || `${c.q.opt || '-'} · ${HZ} Hz`); setShot(null); setId('vacia'); setTimeout(() => setId(c.q.feed || 'mezclada'), 300); }
      if (c.cmd === 'shot') { DBG = c.q.dbg || ''; setOpts(c.q.opt); HZ = +(c.q.hz || 60); setId(c.q.feed || 'samples'); setShot({ i: +(c.q.i || 0) }); }
    };
    Linking.getInitialURL().then(go);
    const sub = Linking.addEventListener('url', (e) => go(e.url));
    return () => sub.remove();
  }, [fonts, run, runCheck, banco]);

  if (!fonts) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  // (con el hilo propio la feed se dibuja en una SurfaceView detrás de esta vista: tiene que ser transparente)
  const bg = 'transparent';
  return (
    <View style={{ flex: 1, backgroundColor: bg }}>
      {id !== 'vacia' && <Feed key={id + (shot ? 's' + shot.i : '')} id={id} fonts={fonts} ctl={ctl} frozen={!!shot} startAt={shot ? shot.i : null} />}
      {busy && !shot && !REALES.includes(id) && (
        <View style={st.aviso} pointerEvents="none"><Text style={[st.t, { textAlign: 'center' }]}>Prueba automática: esta feed es rara a propósito</Text></View>
      )}
      {!shot && (
        <View style={st.bar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 8 }}>
            {Object.entries(FEEDS).map(([k, n]) => (
              <Pressable key={k} disabled={busy} onPress={() => setId(k)} style={[st.chip, id === k && st.on]}><Text style={st.t}>{n}</Text></Pressable>
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 8, marginTop: 6 }}>
            <Text style={[st.t, { alignSelf: 'center' }]}>{note}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  aviso: { position: 'absolute', left: 16, right: 16, top: 48, padding: 10, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.85)' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 24, paddingVertical: 6, backgroundColor: 'rgba(0,0,0,0.55)' },
  chip: { minHeight: 44, paddingHorizontal: 12, borderRadius: 22, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)' },
  on: { backgroundColor: '#3a55e8' },
  t: { color: '#fff', fontSize: 13 },
});
