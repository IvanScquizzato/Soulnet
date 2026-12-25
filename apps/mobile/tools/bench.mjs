// Corre la prueba de rendimiento en el celular conectado por USB (adb) y guarda los resultados en results/.
//   node --experimental-websocket tools/bench.mjs app mezclada,extrema A,B [segundos]
//   node --experimental-websocket tools/bench.mjs web mezclada,extrema [segundos]
//   node tools/bench.mjs shots
// Mientras corre: memoria (dumpsys meminfo) y CPU de cada hilo (top -H) cada 5 s (SAMPLE_MS), por fase.
// En la fase de lanzamientos hace 10 deslizamientos rápidos reales (90 ms): 5 hacia abajo y 5 hacia arriba.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const ADB = process.env.ADB || 'C:/Android/sdk/platform-tools/adb.exe';
const PKG = 'com.soulnet.spike';
const OUT = new URL('../results/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const sh = (...a) => execFileSync(ADB, ['shell', ...a], { encoding: 'utf8', maxBuffer: 1 << 24 });
const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8', maxBuffer: 1 << 26 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString().slice(11, 19);

const [W, H] = (sh('wm', 'size').match(/(\d+)x(\d+)/) || [0, 1080, 2400]).slice(1).map(Number);
// Scroll "a velocidad fija": arrastres reales del dedo a 800 dp/s (de 80% a 20% de la pantalla en lo que tarda a esa
// velocidad), uno detrás de otro; la primera mitad del tiempo hacia abajo y la segunda hacia arriba. Al soltar sigue un
// poco por inercia, como cuando una persona lee deslizando.
// Los arrastres los hace un solo proceso en el celular (tools/inject: app_process que inyecta MotionEvents a 120 Hz,
// como un toque real). "input swipe" arranca un proceso de Java por cada arrastre y eso solo ya hacía perder cuadros.
// Scroll "a velocidad fija": el dedo a 800 dp/s del 75% al 25% de la pantalla, suelta y vuelve a apoyar; la primera mitad
// del tiempo hacia abajo y la segunda hacia arriba.
const runInject = (...a) => new Promise((res) => {
  const p = spawn(ADB, ['shell', 'app_process', '-cp', '/data/local/tmp/inject.dex', '/', 'Inject', ...a.map(String)], { stdio: 'ignore' });
  p.on('exit', res);
});
async function drags(secs) {
  if (process.env.NOINPUT) return;
  const dpi = +(sh('wm', 'density').match(/(d+)s*$/) || [0, 400])[1] / 160;
  await runInject('scroll', secs, Math.round(800 * dpi), W, H, process.env.FR || 0.25);
}
async function flings() {
  if (process.env.NOINPUT) return;
  await runInject('fling', 10, W, H);
}

// ---------- muestras del sistema ----------
const pidsOf = (re) => sh('ps', '-A', '-o', 'PID,NAME').split('\n').map((l) => l.trim().split(/\s+/)).filter((x) => x[1] && re.test(x[1])).map((x) => x[0]);
function meminfo(pid) {
  const t = sh('dumpsys', 'meminfo', pid);
  const tot = /TOTAL PSS:\s+(\d+)/.exec(t) || /TOTAL\s+(\d+)/.exec(t);
  const gfx = /Graphics:\s+(\d+)/.exec(t);
  return { pssMB: tot ? +(tot[1] / 1024).toFixed(1) : null, gfxMB: gfx ? +(gfx[1] / 1024).toFixed(1) : null };
}
function threads(pid) {
  // los hilos que más CPU usan en el último segundo
  const t = sh('top', '-H', '-b', '-n', '1', '-d', '1', '-p', pid, '-o', 'TID,%CPU,CMD');
  return t.split('\n').map((l) => l.trim().split(/\s+/)).filter((x) => /^\d+$/.test(x[0]) && x[1] && !isNaN(+x[1])).map((x) => ({ n: x.slice(2).join(' '), cpu: +x[1] })).filter((x) => x.cpu >= 3);
}
// cuadros de HWUI (el hilo de render de Android) entre dos momentos: percentiles y causas de los cuadros tardíos
function gfx(reset) {
  const t = sh('dumpsys', 'gfxinfo', PKG, ...(reset ? ['reset'] : []));
  if (reset) return null;
  const n = (re) => { const m = re.exec(t); return m ? +m[1] : null; };
  return {
    frames: n(/Total frames rendered: (\d+)/), janky: n(/Janky frames: \d+ \(([\d.]+)%\)/),
    p50: n(/50th percentile: (\d+)ms/), p90: n(/90th percentile: (\d+)ms/), p99: n(/99th percentile: (\d+)ms/),
    gpuP50: n(/50th gpu percentile: (\d+)ms/), gpuP90: n(/90th gpu percentile: (\d+)ms/), gpuP99: n(/99th gpu percentile: (\d+)ms/),
    missedVsync: n(/Number Missed Vsync: (\d+)/), slowUi: n(/Number Slow UI thread: (\d+)/), slowDraw: n(/Number Slow issue draw commands: (\d+)/),
    highInput: n(/Number High input latency: (\d+)/),
  };
}
function gpu() {
  return null; // (sin root no se puede leer /sys/class/kgsl/kgsl-3d0/gpu_busy_percentage)
}
function sampler(getPids) {
  const samples = {};
  let phase = null;
  let on = true;
  (async () => {
    while (on) {
      if (phase && !process.env.NOSAMPLE) {
        try {
          const pids = getPids();
          const s = { mem: pids.map((p) => meminfo(p)), th: pids.flatMap((p) => threads(p)), gpu: gpu() };
          (samples[phase] = samples[phase] || []).push(s);
        } catch (e) { /* el proceso pudo haberse reiniciado */ }
      }
      await wait(+(process.env.SAMPLE_MS || 5000));
    }
  })();
  return { set: (p) => { phase = p; }, stop: () => { on = false; }, samples };
}
function summarize(list = []) {
  if (!list.length) return null;
  const mem = list.map((s) => s.mem.reduce((a, m) => a + (m.pssMB || 0), 0));
  const gfx = list.map((s) => s.mem.reduce((a, m) => a + (m.gfxMB || 0), 0));
  const th = {};
  for (const s of list) for (const x of s.th) (th[x.n] = th[x.n] || []).push(x.cpu);
  const top = Object.entries(th).map(([n, v]) => ({ n, avg: +(v.reduce((a, b) => a + b, 0) / list.length).toFixed(0), max: Math.max(...v) })).sort((a, b) => b.avg - a.avg).slice(0, 6);
  const g = list.map((s) => s.gpu).filter((x) => x != null);
  return { pssMaxMB: Math.max(...mem), gfxMaxMB: Math.max(...gfx), gpuAvg: g.length ? +(g.reduce((a, b) => a + b, 0) / g.length).toFixed(0) : null, gpuMax: g.length ? Math.max(...g) : null, threads: top };
}

// ---------- la app ----------
async function runApp(feeds, variants, secs) {
  adb('logcat', '-c');
  sh('am', 'force-stop', PKG);
  await wait(800);
  const url = `soulnetspike://run?feeds=${feeds}&variants=${variants}&secs=${secs}&fling=16${process.env.DBG ? '&dbg=' + process.env.DBG : ''}${process.env.CAP ? '&cap=' + process.env.CAP : ''}`;
  const lc = spawn(ADB, ['logcat', '-v', 'raw', 'ReactNativeJS:I', 'AndroidRuntime:E', '*:S']);
  sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${url}'`, PKG);
  const smp = sampler(() => pidsOf(/^com\.soulnet\.spike$/));
  const results = [];
  const hw = {};
  let buf = '';
  await new Promise((resolve) => {
    // si la app se cae o no termina a tiempo, se anota y se sigue con la siguiente
    let seen = false;
    const watch = setInterval(() => {
      // la app se cerró a mitad de la corrida: se anota enseguida
      const alive = pidsOf(/^com\.soulnet\.spike$/).length > 0;
      if (alive) seen = true;
      else if (seen) { clearInterval(watch); clearTimeout(limit); fail(); }
    }, 3000);
    const fail = () => {
      clearInterval(watch);
      const lines = adb('logcat', '-d', '-t', '3000').split(String.fromCharCode(10)).filter((l) => /DEBUG|AndroidRuntime|HermesGC|libc/.test(l) && /signal|FATAL|OOM|Cause/.test(l));
      const crash = /signal \d+[^,]*|FATAL EXCEPTION|OOM/.exec(lines.join(' '));
      console.log(now(), '!! no terminó', crash ? crash[0] : '');
      results.push({ ev: 'result', feed: feeds, mode: variants, crash: crash ? crash[0] : 'sin respuesta' });
      resolve();
    };
    const limit = setTimeout(() => {
      fail();
    }, (secs * 2 + 240) * 1000 * feeds.split(',').length * variants.split(',').length);
    lc.stdout.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        if (/FATAL|Error|Exception/.test(l) && !/SNRUN/.test(l)) console.log(now(), '!!', l.trim());
        const m = /SNRUN (\{.*\})/.exec(l);
        if (!m) continue;
        const ev = JSON.parse(m[1]);
        if (ev.ev === 'phase') {
          console.log(now(), ev.feed, ev.mode, ev.phase);
          smp.set(`${ev.feed}|${ev.mode}|${ev.phase}`);
          if (ev.phase === 'warm') drags(secs + 3);
          if (ev.phase === 'scroll') gfx(true);
          if (ev.phase === 'fling') { hw[`${ev.feed}|${ev.mode}|scroll`] = gfx(); gfx(true); setTimeout(flings, 300); }
        } else if (ev.ev === 'result') {
          smp.set(null);
          ev.hwui = { scroll: hw[`${ev.feed}|${ev.mode}|scroll`], fling: gfx() };
          ev.sys = { scroll: summarize(smp.samples[`${ev.feed}|${ev.mode}|scroll`]), fling: summarize(smp.samples[`${ev.feed}|${ev.mode}|fling`]) };
          console.log(now(), ev.feed, ev.mode, ev.dbg || '', `ui ${ev.scroll.uiFps} fps, ${ev.scroll.droppedPct}% perdidos, peor ${ev.scroll.worstMs} ms, graba ${ev.scroll.drawMsPerFrame} ms, js ${ev.scroll.jsFps} | fling ui ${ev.fling.uiFps}, ${ev.fling.droppedPct}% | ${ev.sys.scroll && ev.sys.scroll.pssMaxMB} MB | hwui ${JSON.stringify(ev.hwui.scroll)}`);
          results.push(ev);
        } else if (ev.ev === 'done') { clearTimeout(limit); clearInterval(watch); resolve(); }
        else console.log(now(), JSON.stringify(ev));
      }
    });
  });
  smp.stop();
  lc.kill();
  return results;
}

// ---------- la web, en Chrome del mismo celular (perfilado remoto de Chrome DevTools) ----------
async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  return { send, close: () => ws.close() };
}
async function runWeb(feeds, secs) {
  adb('reverse', 'tcp:4173', 'tcp:4173');
  adb('forward', 'tcp:9222', 'localabstract:chrome_devtools_remote');
  const results = [];
  for (const f of feeds.split(',')) {
    // (las pestañas de corridas anteriores se cierran: si no, se puede tomar una vieja)
    try {
      for (const t of await (await fetch('http://localhost:9222/json')).json()) if (t.url.includes('bench.html')) await fetch(`http://localhost:9222/json/close/${t.id}`);
    } catch (e) { /* Chrome todavía no abrió */ }
    const url = `http://localhost:4173/bench.html?feed=${f}&run=${secs}&fling=16`;
    sh('am', 'start', '-n', 'com.android.chrome/com.google.android.apps.chrome.Main', '-a', 'android.intent.action.VIEW', '-d', `'${url}'`);
    await wait(3000);
    const tabs = await (await fetch('http://localhost:9222/json')).json();
    const tab = tabs.find((t) => t.url.startsWith(url.split('&')[0]));
    if (!tab) throw new Error('no encuentro la pestaña de Chrome');
    const c = await cdp(tab.webSocketDebuggerUrl);
    const smp = sampler(() => [...pidsOf(/^com\.android\.chrome:sandboxed_process/), ...pidsOf(/^com\.android\.chrome:privileged_process/), ...pidsOf(/^com\.android\.chrome$/)]);
    let state = '';
    let out = null;
    const ua = (await c.send('Runtime.evaluate', { expression: 'navigator.userAgent', returnByValue: true })).result.result.value;
    for (;;) {
      await wait(500);
      const r = await c.send('Runtime.evaluate', { expression: 'JSON.stringify(window.__bench || null)', returnByValue: true });
      out = JSON.parse(r.result.result.value || 'null');
      const s = out ? out.state : '';
      if (s !== state) {
        console.log(now(), 'web', f, s);
        state = s;
        smp.set(s === 'scroll' || s === 'fling' ? `${f}|${s}` : null);
        if (s === 'warm') drags(secs + 3.5);
        if (s === 'fling') setTimeout(flings, 300);
      }
      if (s === 'done') break;
    }
    smp.stop();
    c.close();
    const res = { feed: f, ua, scroll: out.scroll, fling: out.fling, mem: out.mem, sys: { scroll: summarize(smp.samples[`${f}|scroll`]), fling: summarize(smp.samples[`${f}|fling`]) } };
    console.log(now(), 'web', f, `${res.scroll.fps} fps, ${res.scroll.droppedPct}% perdidos, peor ${res.scroll.worstMs} ms | fling ${res.fling.fps}, ${res.fling.droppedPct}%`);
    results.push(res);
  }
  return results;
}

// ---------- capturas para comparar (Skia y web, el mismo post al centro, quieto en t = 0) ----------
async function shots() {
  adb('reverse', 'tcp:4173', 'tcp:4173');
  const dir = new URL('shots/', OUT);
  mkdirSync(dir, { recursive: true });
  // MODE=C: captura la variante C (y WEB=0 para no repetir la de la web)
  const mode = process.env.MODE || 'A';
  const sfx = mode === 'A' ? '' : '-' + mode;
  const list = [['samples', 6], ['uno', 1]];
  for (const [feed, n] of list) {
    for (let i = 0; i < n; i++) {
      sh('am', 'force-stop', PKG);
      sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'soulnetspike://shot?feed=${feed}&i=${i}&mode=${mode}${process.env.CAP ? '&cap=' + process.env.CAP : ''}'`, PKG);
      await wait(mode === 'C' ? 9000 : 4500);
      writeFileSync(new URL(`${feed}-${i}-skia${sfx}.png`, dir), execFileSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 }));
      if (process.env.WEB === '0') { console.log(now(), 'captura', feed, i); continue; }
      sh('am', 'start', '-n', 'com.android.chrome/com.google.android.apps.chrome.Main', '-a', 'android.intent.action.VIEW', '-d', `'http://localhost:4173/bench.html?feed=${feed}&shot=${i}'`);
      await wait(5000);
      writeFileSync(new URL(`${feed}-${i}-web.png`, dir), execFileSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 }));
      console.log(now(), 'captura', feed, i);
    }
  }
}

const [what, a, b, c] = process.argv.slice(2);
const model = sh('getprop', 'ro.product.model').trim();
const info = { model, android: sh('getprop', 'ro.build.version.release').trim(), soc: sh('getprop', 'ro.soc.model').trim(), screen: `${W}x${H}`, date: new Date().toISOString() };
console.log(info);
if (what === 'app') {
  // cada feed y variante en un proceso nuevo (la app se cierra y se vuelve a abrir), y se guarda después de cada una
  const r = [];
  const name = `app-${a.replace(/,/g, '_')}-${(b || 'A,B').replace(/,/g, '')}${process.env.DBG ? '-' + process.env.DBG : ''}${process.env.CAP ? '-cap' + process.env.CAP : ''}${process.env.TAG ? '-' + process.env.TAG : ''}.json`;
  for (const f of a.split(',')) {
    for (const v of (b || 'A,B').split(',')) {
      r.push(...(await runApp(f, v, +(c || 60))));
      writeFileSync(new URL(name, OUT), JSON.stringify({ info, results: r }, null, 1));
    }
  }
} else if (what === 'web') {
  const r = await runWeb(a, +(b || 60));
  writeFileSync(new URL(`web-${a.replace(/,/g, '_')}.json`, OUT), JSON.stringify({ info, results: r }, null, 1));
} else if (what === 'shots') await shots();
process.exit(0);
