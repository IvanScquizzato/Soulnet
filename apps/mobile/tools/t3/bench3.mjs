// Tercera prueba: una corrida (una feed, una variante) en el celular, a prueba de cuelgues.
//   node --experimental-websocket tools/t3/bench3.mjs <feed> <variante> <segundos> <salida.json> [k=v ...]
//   k=v: dbg, cap, hz, opt (se pasan a la app en la URL), pkg, scheme, fling (segundos de lanzamientos)
//   cmd=check (cuarta prueba): en lugar de una corrida, las pruebas de la cuenta en C++ y del reordenamiento
//   (App.js, runCheck); sus resultados quedan en `checks`. Con img=1, también la verificación de la imagen de la sexta
//   prueba; limit=<s> cambia el tiempo máximo de la corrida
// Lo de la segunda prueba (bench.mjs) más:
// - cada llamada a adb tiene un tiempo máximo: si se corta la depuración inalámbrica, no se queda esperando;
// - si la app no manda nada en WATCH_S segundos, o se cierra, la corrida termina y se anota por qué;
// - lo que muestra de verdad la pantalla: `dumpsys SurfaceFlinger --latency` de la capa de la app, cada 0,7 s, durante
//   el scroll y los lanzamientos (cuadros presentados, fps y cuadros perdidos según la frecuencia de la pantalla);
// - las condiciones: batería, temperatura, estado térmico y frecuencia de la pantalla, antes y después.
import { frameTimeline } from './ftl.mjs';
import { ventanas } from '../t17/ventanas.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const ADB = process.env.ADB || 'C:/Android/sdk/platform-tools/adb.exe';
const [feed, variant, secsS, outFile, ...kv] = process.argv.slice(2);
const secs = +secsS || 60;
const opt = Object.fromEntries(kv.map((s) => s.split('=')));
const PKG = opt.pkg || 'com.soulnet.spike';
const SCHEME = opt.scheme || 'soulnetspike';
const FL = +(opt.fling || 16);
const THREAD = /(^|,)thread(,|$)/.test(opt.opt || '');
const WATCH_S = +(opt.watch || 240);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toTimeString().slice(0, 8);
const say = (...a) => console.log(now(), ...a);

function run(args, ms = 20000, big = false) {
  try {
    return execFileSync(ADB, args, { encoding: 'utf8', maxBuffer: big ? 1 << 26 : 1 << 24, timeout: ms, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  } catch (e) {
    return (e && e.stdout) || '';
  }
}
const sh = (...a) => run(['shell', ...a]);
let adbLost = 0;
const alive = () => {
  const o = sh('pidof', PKG);
  if (o === '' && !/device/.test(run(['get-state'], 8000))) adbLost++;
  return /\d/.test(o);
};

// ---------- condiciones ----------
function conditions() {
  const b = sh('dumpsys', 'battery');
  const num = (re, t) => { const m = re.exec(t); return m ? +m[1] : null; };
  const th = sh('dumpsys', 'thermalservice');
  const skin = /Temperature\{mValue=([\d.]+), mType=3, mName=skin/g;
  let sk = null;
  for (let m; (m = skin.exec(th));) sk = +m[1];
  const disp = sh('dumpsys', 'display');
  return {
    battery: num(/level: (\d+)/, b), batteryTemp: num(/temperature: (\d+)/, b) != null ? num(/temperature: (\d+)/, b) / 10 : null,
    ac: /AC powered: true/.test(b), usb: /USB powered: true/.test(b), skinTemp: sk, thermalStatus: num(/Thermal Status: (\d+)/, th),
    displayHz: num(/mActiveRenderFrameRate=([\d.]+)/, disp),
  };
}

// ---------- arrastres (tools/inject: app_process que inyecta MotionEvents a 120 Hz) ----------
const [W, H] = (sh('wm', 'size').match(/(\d+)x(\d+)/) || [0, 1080, 2400]).slice(1).map(Number);
const DPI = +(sh('wm', 'density').match(/(\d+)\s*$/) || [0, 400])[1] / 160;
const kids = new Set();
const runInject = (...a) => new Promise((res) => {
  const p = spawn(ADB, ['shell', 'app_process', '-cp', '/data/local/tmp/inject.dex', '/', 'Inject', ...a.map(String)], { stdio: 'ignore', windowsHide: true });
  kids.add(p);
  const t = setTimeout(() => p.kill(), (+a[1] + 30) * 1000);
  p.on('exit', () => { clearTimeout(t); kids.delete(p); res(); });
  p.on('error', () => res());
});
const drags = (s) => runInject('scroll', s, Math.round(800 * DPI), W, H, opt.fr || 0.25);
// (décima prueba, paso 1) range=a,b: ida y vuelta entre a y b dp de scroll (la app empieza en a)
const rangeDrags = (s) => { const [a, b] = String(opt.range).split(',').map(Number); return runInject('range', s, Math.round(800 * DPI), W, H, opt.fr || 0.25, Math.round((b - a) * DPI)); };
// (duodécima prueba, ges=12) siempre los mismos gestos: subir y bajar en 5 lugares (12 veces cada uno, de 100 a 350 dp, a
// 300-1800 dp/s, levantando el dedo) y, después de los 10 lanzamientos de siempre, 10 que cambian de dirección antes de frenar
const G12 = opt.ges === '12';
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// (decimotercera prueba, ud=0: con los 20 lanzamientos pero sin subir y bajar)
const UD = Array.from({ length: G12 && opt.ud !== '0' ? 5 : 0 }, (_, k) => {
  const r = rnd(1200 + k);
  const out = [];
  for (let j = 0; j < 12; j++) {
    const d = (100 + 250 * r()) * DPI;
    for (const dir of [-1, 1]) {
      const v = (300 + 1500 * r()) * DPI;
      const y0 = H / 2 - (dir * d) / 2;
      out.push([y0, y0 + dir * d, (1000 * d) / v, 120 + 280 * r()]);
    }
  }
  return out;
});
const msOf = (L) => L.reduce((a, x) => a + x[2] + x[3], 0);
const listInj = (L) => runInject('list', Math.ceil(msOf(L) / 1000), W, L.map((x) => x.map((v) => Math.round(v)).join(':')).join(','));
const REV = Array.from({ length: 10 }, (_, j) => { const dir = j % 2 ? 1 : -1; return [H * (0.5 - 0.3 * dir), H * (0.5 + 0.3 * dir), 90, 250 + 60 * (j % 6)]; });
const UDMS = UD.map((L) => Math.ceil(msOf(L)) + 700);
const flings = async () => { await runInject('fling', 10, W, H); if (G12) await listInj(REV); };

// ---------- memoria y CPU por hilo, antes y después de cada gesto ----------
// (hasta la decimoctava prueba se tomaban cada 5 s mientras medía, y cada vez se perdían 2 o más cuadros: las corridas de antes
// no se comparan con estas sin aclararlo. La app avisa cuándo, con la fase `muestra`; con smp=0, no se toman)
function meminfo(pid) {
  const t = sh('dumpsys', 'meminfo', pid);
  const tot = /TOTAL PSS:\s+(\d+)/.exec(t) || /TOTAL\s+(\d+)/.exec(t);
  const gfx = /Graphics:\s+(\d+)/.exec(t);
  return { pssMB: tot ? +(tot[1] / 1024).toFixed(1) : null, gfxMB: gfx ? +(gfx[1] / 1024).toFixed(1) : null };
}
// lo que lleva usado cada hilo (en centésimas de segundo) y la hora del celular (s)
function threads(pid) {
  const t = sh(`cat /proc/uptime; cat /proc/${pid}/task/*/stat`);
  const out = { up: +t.split(/\s/)[0], th: {} };
  for (const m of t.matchAll(/^(\d+) \((.*)\) \S (.*)$/gm)) { const c = m[3].split(' '); out.th[m[1]] = { n: m[2], j: +c[10] + +c[11] }; }
  return out;
}
// (decimotercera prueba) la frecuencia de la GPU, si el celular deja leerla (en MHz)
const GPUF = ['/sys/class/kgsl/kgsl-3d0/devfreq/cur_freq', '/sys/class/kgsl/kgsl-3d0/gpuclk', '/sys/kernel/gpu/gpu_clock'];
let gpuF = null;
function gpuMHz() {
  if (gpuF === false) return null;
  for (const f of gpuF ? [gpuF] : GPUF) { const v = +sh('cat', f, '2>/dev/null').trim(); if (v > 0) { gpuF = f; return Math.round(v > 1e6 ? v / 1e6 : v); } }
  if (!gpuF) gpuF = false;
  return null;
}
function sampler() {
  const samples = {};
  const times = [];
  return {
    times, samples,
    set: (p) => { times.push([`fase ${p}`, Date.now()]); },
    // (la del comienzo toma los hilos al final y la del final, al principio: lo del medio es sobre todo el gesto)
    toma: (k) => {
      const t0 = Date.now(), L = (samples[k] = samples[k] || []), pid = sh('pidof', PKG).trim().split(/\s+/)[0];
      if (!pid) return;
      const a = L.length ? threads(pid) : null, mem = meminfo(pid), gpu = gpuMHz();
      L.push({ mem, gpu, th: a || threads(pid) });
      times.push([`muestra ${k}`, t0, Date.now()]);
    },
  };
}
// los hilos: % de un núcleo, de media entre la muestra de antes y la de después
function summarize(list = []) {
  if (!list.length) return null;
  const a = list[0].th, b = list[list.length - 1].th, s = b.up - a.up, C = {};
  if (list.length > 1 && s > 0) for (const [id, x] of Object.entries(b.th)) C[x.n] = (C[x.n] || 0) + (x.j - (a.th[id] ? a.th[id].j : 0)) / s;
  const top = Object.entries(C).map(([n, v]) => ({ n, avg: Math.round(v) })).filter((x) => x.avg >= 3).sort((x, y) => y.avg - x.avg).slice(0, 6);
  const gf = list.map((x) => x.gpu).filter((x) => x > 0);
  return { gpuMHz: gf.length ? { med: gf.sort((x, y) => x - y)[Math.floor(gf.length / 2)], min: gf[0], max: gf[gf.length - 1], n: gf.length } : null, pssMaxMB: Math.max(...list.map((x) => x.mem.pssMB || 0)), gfxMaxMB: Math.max(...list.map((x) => x.mem.gfxMB || 0)), threads: top };
}

// ---------- lo que muestra la pantalla: SurfaceFlinger ----------
function layers() {
  const l = sh('dumpsys', 'SurfaceFlinger', '--list');
  const out = new Set();
  for (const m of l.matchAll(/(?:^|[{\s])((?:[0-9a-f]+ )?com\.soulnet\.spike[\w.]*\/[\w.]+#\d+)/gm)) out.add(m[1]);
  for (const m of l.matchAll(/(SurfaceView\[com\.soulnet[^\]]*\][^\s}]*#\d+)/g)) out.add(m[1]);
  return [...out];
}
function sfPoller() {
  const frames = new Map(); // capa -> Set de tiempos presentados (ns)
  let period = null;
  let on = true;
  let names = [];
  (async () => {
    while (on) {
      // con el hilo propio la feed se dibuja en la SurfaceView: se mide solo esa capa (la de la ventana la actualizan
      // las vistas a la frecuencia de la pantalla aunque la feed vaya más lenta)
      if (!names.length) names = layers().filter((n) => !THREAD || /^SurfaceView\[/.test(n));
      for (const n of names) {
        const t = run(['shell', 'dumpsys', 'SurfaceFlinger', '--latency', `'${n}'`], 5000);
        const lines = t.split('\n');
        const p = +lines[0];
        if (p > 1e6) period = p;
        let s = frames.get(n);
        if (!s) { s = new Set(); frames.set(n, s); }
        for (let i = 1; i < lines.length; i++) {
          const c = lines[i].trim().split(/\s+/);
          if (c.length < 3) continue;
          const ap = c[1];
          if (ap === '0' || ap.length > 18) continue;
          s.add(+ap);
        }
      }
      // (--latency guarda unos 127 cuadros: a 120 Hz, poco más de 1 s; consultando cada 0,3 s no se pierde ninguno)
      await wait(THREAD ? 300 : 700);
    }
  })();
  return {
    stop: (hz) => {
      on = false;
      // la capa con más cuadros es la que dibuja la app
      let best = null;
      for (const [n, s] of frames) if (!best || s.size > best[1].size) best = [n, s];
      if (!best || best[1].size < 3) return null;
      const ts = [...best[1]].sort((a, b) => a - b);
      const ref = 1e9 / (hz || 60);
      let dropped = 0;
      let worst = 0;
      let longF = 0;
      for (let i = 1; i < ts.length; i++) {
        const d = ts[i] - ts[i - 1];
        if (d > 0.3e9) continue; // (un hueco del sondeo o la pantalla quieta)
        const k = Math.round(d / ref) - 1;
        if (k > 0) dropped += k;
        if (d > worst) worst = d;
        if (d > 1.5 * ref) longF++;
      }
      const span = (ts[ts.length - 1] - ts[0]) / 1e9;
      return { layer: best[0], frames: ts.length, secs: +span.toFixed(1), fps: +((ts.length - 1) / span).toFixed(1), droppedPct: +((100 * dropped) / (ts.length + dropped)).toFixed(1), worstMs: +(worst / 1e6).toFixed(1), long: longF, layerPeriodMs: period ? +(period / 1e6).toFixed(2) : null };
    },
  };
}

// ---------- la corrida ----------
// (prueba rápida) trace=<ruta sin extensión>: durante el scroll, dos trazas de 10 s seguidas: atrace en texto (para el
// resumen de tools/t3/atrace.py) y Perfetto (para ui.perfetto.dev, con FrameTimeline). Con sched, freq, gfx, view y las
// marcas de la app. Se guardan también los hilos de la app (ps -T) y la frecuencia máxima de cada núcleo.
const TRACE_S = 10;
function adbAsync(args, { input = null, ms = 60000, out = null } = {}) {
  return new Promise((res) => {
    const p = spawn(ADB, args, { stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'ignore'], windowsHide: true });
    kids.add(p);
    const chunks = [];
    p.stdout.on('data', (d) => chunks.push(d));
    const t = setTimeout(() => p.kill(), ms);
    if (input != null) { p.stdin.write(input); p.stdin.end(); }
    p.on('exit', () => { clearTimeout(t); kids.delete(p); const b = Buffer.concat(chunks); if (out) writeFileSync(out, b); res(b); });
    p.on('error', () => res(Buffer.alloc(0)));
  });
}
async function traces(base) {
  const pid = sh('pidof', PKG).trim().split(/\s+/)[0];
  if (!pid) return { error: 'sin pid' };
  writeFileSync(`${base}.threads.txt`, sh('ps', '-T', '-p', pid));
  const cpus = sh('cat', '/sys/devices/system/cpu/cpu*/cpufreq/cpuinfo_max_freq').trim().split(/\s+/).map(Number).filter((x) => x > 0);
  writeFileSync(`${base}.cpus.json`, JSON.stringify(cpus));
  say('traza atrace', TRACE_S, 's');
  const t0 = Date.now();
  await adbAsync(['exec-out', 'atrace', '-t', String(TRACE_S), '-b', '32768', '-a', PKG, 'sched', 'freq', 'gfx', 'view'], { ms: (TRACE_S + 40) * 1000, out: `${base}.atrace.txt` });
  const atraceS = (Date.now() - t0) / 1000;
  say('traza perfetto', TRACE_S, 's');
  const cfg = `buffers { size_kb: 65536 fill_policy: RING_BUFFER }
data_sources { config { name: "linux.ftrace" ftrace_config {
  ftrace_events: "sched/sched_switch" ftrace_events: "sched/sched_waking" ftrace_events: "power/cpu_frequency" ftrace_events: "power/cpu_idle"
  atrace_categories: "gfx" atrace_categories: "view" atrace_apps: "${PKG}" } } }
data_sources { config { name: "linux.process_stats" } }
data_sources { config { name: "android.surfaceflinger.frametimeline" } }
data_sources { config { name: "android.gpu.memory" } }
duration_ms: ${TRACE_S * 1000}
`;
  const remote = '/data/misc/perfetto-traces/sn-quick.pftrace';
  await adbAsync(['shell', 'perfetto', '--txt', '-c', '-', '-o', remote], { input: cfg, ms: (TRACE_S + 40) * 1000 });
  run(['pull', remote, `${base}.pftrace`], 60000);
  sh('rm', '-f', remote);
  return { pid: +pid, atraceS: +atraceS.toFixed(1), cpus };
}
let traceP = null;
// (sexta prueba) ft=1: durante el scroll, una traza de Perfetto solo con FrameTimeline (FT_S segundos, desde los 3 s) y
// los fps de la pantalla que cuenta SurfaceFlinger con ella (tools/t3/ftl.mjs)
const FT_S = 24;
async function ftTrace(base) {
  const pid = sh('pidof', PKG).trim().split(/\s+/)[0];
  if (!pid) return { error: 'sin pid' };
  say('traza FrameTimeline', FT_S, 's');
  const cfg = `buffers { size_kb: 32768 }\ndata_sources { config { name: "android.surfaceflinger.frametimeline" } }\nduration_ms: ${FT_S * 1000}\n`;
  const remote = '/data/misc/perfetto-traces/sn-ft.pftrace';
  await adbAsync(['shell', 'perfetto', '--txt', '-c', '-', '-o', remote], { input: cfg, ms: (FT_S + 40) * 1000 });
  run(['pull', remote, `${base}.ft.pftrace`], 60000);
  sh('rm', '-f', remote);
  try { return { pid: +pid, ...frameTimeline(`${base}.ft.pftrace`, +pid, { surfaceView: THREAD, hz: +(opt.hz || 60) }).main }; } catch (e) { return { error: String(e && e.message) }; }
}
let ftP = null;
// (decimoséptima prueba) traza=1: durante el scroll, 5 s de Perfetto (ventanas, sched y las marcas) para ver qué ventanas
// dibujan (tools/t17/ventanas.mjs) y, si el celular lo da, el trabajo de la GPU de cada proceso
const VT_S = 5;
async function ventanasTrace(base) {
  const pid = sh('pidof', PKG).trim().split(/\s+/)[0];
  if (!pid) return { error: 'sin pid' };
  say('traza de las ventanas', VT_S, 's');
  const cfg = `buffers { size_kb: 65536 fill_policy: RING_BUFFER }
data_sources { config { name: "linux.ftrace" ftrace_config {
  ftrace_events: "sched/sched_switch" ftrace_events: "power/cpu_frequency" ftrace_events: "power/gpu_frequency" ftrace_events: "power/gpu_work_period"
  atrace_categories: "gfx" atrace_categories: "view" atrace_apps: "${PKG}" } } }
data_sources { config { name: "linux.process_stats" } }
duration_ms: ${VT_S * 1000}
`;
  // (FrameTimeline en su propia traza, a la vez: junto con ftrace, en las de la séptima prueba no quedó nada)
  const cfgF = `buffers { size_kb: 32768 }\ndata_sources { config { name: "android.surfaceflinger.frametimeline" } }\nduration_ms: ${VT_S * 1000}\n`;
  const remote = '/data/misc/perfetto-traces/sn-t17.pftrace', remoteF = '/data/misc/perfetto-traces/sn-t17-ft.pftrace';
  const work = () => sh('dumpsys', 'gpu', '--gpuwork');
  const g0 = work(), t0 = Date.now();
  await Promise.all([[remote, cfg], [remoteF, cfgF]].map(([o, c]) => adbAsync(['shell', 'perfetto', '--txt', '-c', '-', '-o', o], { input: c, ms: (VT_S + 40) * 1000 })));
  const g1 = work(), t1 = Date.now();
  run(['pull', remote, `${base}.pftrace`], 60000);
  run(['pull', remoteF, `${base}.ft.pftrace`], 60000);
  sh('rm', '-f', remote, remoteF);
  writeFileSync(`${base}.gpuwork.txt`, `${g0}\n===== ${t1 - t0} ms =====\n${g1}`);
  try { return { pid: +pid, ...ventanas(`${base}.ft.pftrace`, g0, g1, t1 - t0) }; } catch (e) { return { pid: +pid, error: String(e && e.message) }; }
}
let vtP = null;
// (decimotercera prueba, paso 5) video=fling o video=scroll: un video de la pantalla en esa fase (<salida>.mp4), para mirar
let videoP = null;
const REMOTE_V = '/sdcard/sn-video.mp4';
const video = (s) => adbAsync(['shell', 'screenrecord', '--bit-rate', '24000000', '--time-limit', String(Math.min(170, Math.round(s))), REMOTE_V], { ms: (s + 30) * 1000 });

const result = { feed, mode: variant, secs, opt, startedAt: new Date().toISOString(), before: conditions() };
run(['logcat', '-c'], 8000);
sh('am', 'force-stop', PKG);
// (décima prueba) el registro por cuadro de cada fase lo escribe la app ahí; se borra el de la corrida anterior
const FRAMES = `/sdcard/Android/data/${PKG}/files`;
sh('rm', '-f', `${FRAMES}/frames-scroll.csv`, `${FRAMES}/frames-fling.csv`, `${FRAMES}/frames-still-*.csv`, `${FRAMES}/frames-ud-*.csv`, `${FRAMES}/resultado.json`);
const CORRIDA = `c${Date.now()}`;
// (decimocuarta prueba, nv=1) "nuevos y vistos": el proceso que pone los dedos arranca antes que la app y espera lo que
// ella escribe en nv.txt (App.js); entre lanzamiento y lanzamiento, la pausa de los de siempre (1,4 s)
const NV = opt.nv === '1';
if (NV) { sh('rm', '-f', `${FRAMES}/nv.txt`, `${FRAMES}/frames-nvb.csv`, `${FRAMES}/frames-nvs.csv`); runInject('nv', 330, W, H, `${FRAMES}/nv.txt`, opt.pausa || 1400); }
await wait(800);
const CMD = opt.cmd || 'run';
// (decimoséptima prueba) graba=1: la app escribe el recorrido del scroll de esta corrida; recorre=1 (vrecorre): lo reproduce,
// con la lista quieta (los arrastres se inyectan igual, para que el celular suba las frecuencias como en la otra)
const RECORRIDO = `${FRAMES}/recorrido-${feed}.csv`;
// (con cmd=check, `feed` es solo el nombre: las feeds de la verificación son las de la app, salvo que se pidan otras.
// Antes iba feeds=check, una feed que no existe, y la app se cerraba al empezar el reordenamiento.)
// img=1: también la verificación de la imagen de la sexta prueba (App.js, imageCheck)
const q = Object.entries({ feeds: CMD === 'check' ? opt.feeds : feed, variants: variant, secs, fling: FL, dbg: opt.dbg, cap: opt.cap, hz: opt.hz, opt: opt.opt, img: opt.img, iopts: opt.iopts, opts: opt.opts, imodes: opt.imodes, only: opt.only, base: opt.base, dir: opt.dir, ks: opt.ks, mismo: opt.mismo, corrida: CORRIDA, range: opt.range, still: opt.still, upfake: opt.upfake, ud: G12 ? UDMS.join(',') : null, churn: opt.churn, nv: NV ? 1 : null, azar: opt.azar, px: opt.px, bajar: opt.bajar, graba: opt.graba ? RECORRIDO : null, recorre: opt.recorre ? RECORRIDO : null, stillsecs: opt.stillsecs, reloj: opt.reloj, smp: opt.smp })
  .filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${v}`).join('&');
const url = `${SCHEME}://${CMD}?${q}`;
const lc = spawn(ADB, ['logcat', '-v', 'raw', 'ReactNativeJS:I', 'AndroidRuntime:E', 'libc:F', 'DEBUG:F', 'lowmemorykiller:I', '*:S'], { windowsHide: true });
sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${url}'`, PKG);
say('inicio', url, JSON.stringify(result.before));
const smp = sampler();
let sf = null;
const sfRes = {};
const errs = [];
let buf = '';
await new Promise((resolve) => {
  let seen = false;
  let last = Date.now();
  let finished = false;
  const end = (why) => {
    if (finished) return;
    finished = true;
    clearInterval(watch);
    clearTimeout(limit);
    if (why) {
      const lines = run(['logcat', '-d', '-t', '4000'], 15000, true).split('\n').filter((l) => /DEBUG|AndroidRuntime|HermesGC|libc|lowmemory|ActivityManager/.test(l) && /signal|FATAL|OOM|Cause|Abort|kill|died|lowmemory/i.test(l));
      // (lowmemorykiller solo si cerró esta app: cuando cierra otra, el motivo es el de why)
      const crash = /signal \d+[^,]*|FATAL EXCEPTION|OOM|Out of memory/.exec(lines.join(' ')) || /lowmemorykiller[^\n]*soulnet[^\n]*/.exec(lines.join('\n'));
      result.crash = adbLost > 1 ? 'se cortó adb' : crash ? crash[0] : why;
      result.crashLog = lines.slice(-12);
      say('!! no terminó:', result.crash);
    }
    resolve();
  };
  const watch = setInterval(() => {
    const a = alive();
    if (a) seen = true;
    else if (seen && adbLost === 0) end('se cerró');
    if (adbLost > 3) end('se cortó adb');
    if (Date.now() - last > WATCH_S * 1000) end('sin respuesta');
  }, 3000);
  const limit = setTimeout(() => end('tardó demasiado'), (+opt.limit || secs + FL + (G12 ? 400 : 0) + 420) * 1000);
  const parts = {};
  // (decimotercera prueba) el resultado va partido en líneas de logcat, y por wifi a veces se pierde alguna: al terminar, si
  // falta el resultado, las partes se vuelven a pedir al buffer del celular
  const recover = () => {
    // (primero el archivo que dejó la app; se reintenta por si el wifi se corta)
    for (let k = 0; k < 4; k++) {
      const t = run(['exec-out', 'cat', `${FRAMES}/resultado.json`], 60000, true);
      try { const ev = JSON.parse(t); if (ev.ev === 'result' && ev.corrida === CORRIDA) { Object.assign(result, { scroll: ev.scroll, fling: ev.fling, ud: ev.ud || null, dbg: ev.dbg, app: ev.app || null, via: 'archivo', ...(ev.nv ? { nv: ev.nv, full: ev.full } : null) }); return; } } catch { /* */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
    }
    say('!! sin el archivo del resultado: pruebo con el logcat');
    const had = Object.entries(parts).map(([id, P]) => `${id}: ${P.filter((x) => x != null).length}`);
    const T = {};
    for (const l of run(['logcat', '-d', '-v', 'raw', 'ReactNativeJS:I', '*:S'], 30000, true).split('\n')) {
      const m = /SNPART (\{.*\})/.exec(l);
      if (!m) continue;
      try { const pt = JSON.parse(m[1]); const t = (T[pt.id] = T[pt.id] || { n: pt.n, P: [...(parts[pt.id] || [])] }); if (t.P[pt.i] == null) t.P[pt.i] = pt.s; } catch { /* */ }
    }
    for (const id in T) {
      const { n, P } = T[id];
      const k = P.filter((x) => x != null).length;
      say('partes del resultado', id, `${k} de ${n} (en vivo: ${had.join(', ') || 'ninguna'})`);
      if (k < n) continue;
      try { const ev = JSON.parse(P.join('')); if (ev.ev === 'result') Object.assign(result, { scroll: ev.scroll, fling: ev.fling, ud: ev.ud || null, dbg: ev.dbg, app: ev.app || null }); } catch (e) { say('!! partes mal formadas', String(e && e.message)); }
    }
    if (!Object.keys(T).length) say('partes del resultado: ninguna en el buffer (en vivo:', had.join(', ') || 'ninguna', ')');
  };
  lc.stdout.on('data', (d) => {
    buf += d.toString();
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const l of lines) {
      if (/FATAL|Error|Exception|signal/.test(l) && !/SNRUN/.test(l)) { errs.push(l.trim().slice(0, 300)); if (errs.length < 6) say('!!', l.trim().slice(0, 200)); }
      let txt = null;
      const mp = /SNPART (\{.*\})/.exec(l);
      if (mp) {
        // (una línea larga de la app, en partes)
        last = Date.now();
        let pt;
        try { pt = JSON.parse(mp[1]); } catch { continue; }
        const P = (parts[pt.id] = parts[pt.id] || []);
        P[pt.i] = pt.s;
        if (P.filter((x) => x != null).length < pt.n) continue;
        txt = P.join('');
        delete parts[pt.id];
      }
      const m = txt ? [null, txt] : /SNRUN (\{.*\})/.exec(l);
      if (!m) continue;
      last = Date.now();
      let ev;
      try { ev = JSON.parse(m[1]); } catch { continue; }
      if (ev.ev === 'phase') {
        say(feed, variant, ev.phase);
        smp.set(ev.phase);
        if (ev.phase === 'muestra') smp.toma(ev.k);
        if (ev.phase === 'warm' && (!opt.still || (opt.bajar === '1' && ev.bajar))) (opt.range ? rangeDrags : drags)(secs + 3);
        if (opt.video && ev.phase === opt.video) videoP = video(ev.phase === 'scroll' ? secs - 1 : FL - 1);
        if (ev.phase === 'scroll') {
          sf = sfPoller();
          // (con 30 s de scroll: empieza a los 3 s y las dos trazas terminan antes del fling)
          if (opt.trace) traceP = wait(3000).then(() => traces(opt.trace)).catch((e) => ({ error: String(e && e.message) }));
          if (opt.traza) vtP = wait(3000).then(() => ventanasTrace(outFile.replace(/\.json$/, ''))).catch((e) => ({ error: String(e && e.message) }));
          if (opt.ft) ftP = wait(3000).then(() => ftTrace(outFile.replace(/\.json$/, ''))).catch((e) => ({ error: String(e && e.message) }));
        }
        if (ev.phase === 'nv') {
          if (opt.video && ev.k === 'nuevos') videoP = video(110);
        }
        if (ev.phase === 'ud') { if (sf) { sfRes.fling = sf.stop(+(opt.hz || 60)); sf = null; } listInj(UD[ev.k]); }
        if (ev.phase === 'fling') { if (sf) sfRes.scroll = sf.stop(+(opt.hz || 60)); sf = sfPoller(); setTimeout(flings, 300); }
      } else if (ev.ev === 'result') {
        if (sf) { sfRes.fling = sf.stop(+(opt.hz || 60)); sf = null; }
        Object.assign(result, { scroll: ev.scroll, fling: ev.fling, ud: ev.ud || null, dbg: ev.dbg, app: ev.app || null });
      } else if (ev.ev === 'check') {
        say('check', ev.what, ev.ok ? 'ok' : 'FALLA');
        (result.checks = result.checks || []).push(ev);
      } else if (ev.ev === 'done') { if (CMD === 'run' && !result.checks) { try { recover(); } catch (e) { say('!! recover', String(e && e.message)); } } end(null); }
      else if (ev.ev === 'ready' || ev.ev === 'layout' || ev.ev === 'model' || ev.ev === 'plan' || ev.ev === 'info' || ev.ev === 'cost' || ev.ev === 'costDone') { (result.events = result.events || []).push(ev); }
    }
  });
});
if (sf) sf.stop();
if (traceP) result.trace = await traceP;
if (ftP) result.ft = await ftP;
if (vtP) result.ventanas = await vtP;
if (videoP) {
  await videoP;
  await wait(1500);
  result.video = outFile.replace(/\.json$/, '.mp4');
  run(['pull', REMOTE_V, result.video], 120000);
  sh('rm', '-f', REMOTE_V);
}
lc.kill();
for (const k of kids) k.kill();
result.sf = sfRes;
// (décima prueba) los registros por cuadro, junto al JSON (<id>.scroll.csv y <id>.fling.csv)
for (const ph of ['scroll', 'fling']) {
  if (result[ph] && result[ph].frames10 && result[ph].frames10.n > 0) run(['pull', `${FRAMES}/frames-${ph}.csv`, outFile.replace(/\.json$/, `.${ph}.csv`)], 60000);
}
if (opt.graba && result.scroll) run(['pull', RECORRIDO, outFile.replace(/\.json$/, '.recorrido.csv')], 60000);
if (result.nv) for (const k of ['nvb', 'nvs']) run(['pull', `${FRAMES}/frames-${k}.csv`, outFile.replace(/\.json$/, `.${k}.csv`)], 60000);
// (duodécima prueba, subir y bajar: un registro por lugar)
if (result.ud) for (const x of result.ud) run(['pull', `${FRAMES}/frames-ud-${x.k}.csv`, outFile.replace(/\.json$/, `.ud-${x.k}.csv`)], 60000);
// (paso 1, parado: un registro por lugar)
if (result.scroll && result.scroll.still) for (const x of result.scroll.still) run(['pull', `${FRAMES}/frames-still-${x.k}.csv`, outFile.replace(/\.json$/, `.still-${x.k}.csv`)], 60000);
result.sys = { scroll: summarize(smp.samples.scroll), fling: summarize(smp.samples.fling), times: smp.times };
result.after = conditions();
result.errors = errs.slice(0, 20);
if (!result.crash && !result.scroll && !result.checks) result.crash = 'sin resultado';
if (result.scroll) {
  const s = result.scroll;
  say(feed, variant, opt.opt || '', opt.dbg || '', `ui ${s.uiFps} fps, ${s.droppedPct}% perdidos, peor ${s.worstMs} ms, graba ${s.drawMsPerFrame} ms${s.gpu ? `, gpu ${s.gpu.med}/${s.gpu.p95} ms` : ''} | pantalla ${sfRes.scroll ? `${sfRes.scroll.fps} fps, ${sfRes.scroll.droppedPct}%` : '—'} | ${result.sys.scroll ? result.sys.scroll.pssMaxMB : '?'} MB | ${result.before.batteryTemp}→${result.after.batteryTemp} °C`);
}
writeFileSync(outFile, JSON.stringify(result, null, 1));
if (result.crash) {
  // si quedó un diálogo de error del sistema encima, se cierra
  sh('input', 'keyevent', 'KEYCODE_BACK');
  sh('am', 'force-stop', PKG);
}
process.exit(0);
