// Barrido ampliado de la segunda prueba (variante C): duplica los elementos por post desde 5 hasta que colapsa, y
// después acota por bisección los dos límites hasta que quedan a menos del 10 %:
//   - el último a 60 fps: menos del 5 % de cuadros perdidos al deslizar;
//   - el primero que colapsa: se cierra, no responde, menos de 30 fps al deslizar o un post tarda más de 10 s en aparecer.
//   node tools/sweep.mjs <b|g|v> [máximo]   (b: chicos, g: grandes, v: varios en pantalla)
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';

const pre = process.argv[2] || 'b';
const MAX = +(process.argv[3] || 20480);
const ADB = 'C:/Android/sdk/platform-tools/adb.exe';
const OUT = new URL('../results/', import.meta.url);
const LOG = new URL(`sweep-${pre}.log`, OUT);
const SUM = new URL(`sweep-${pre}.json`, OUT);
const now = () => new Date().toTimeString().slice(0, 8);
const log = (...a) => { const l = `${now()} ${a.join(' ')}`; console.log(l); appendFileSync(LOG, l + '\n'); };

const bat = () => { try { return +/level: (\d+)/.exec(execFileSync(ADB, ['shell', 'dumpsys', 'battery']).toString())[1]; } catch { return null; } };
function waitBattery() {
  let b = bat();
  while (b != null && b < 20) { log(`batería ${b}%: espero`); spawnSync('sleep', ['120']); b = bat(); }
}

const done = existsSync(SUM) ? JSON.parse(readFileSync(SUM, 'utf8')) : {};
function measure(n) {
  if (done[n]) return done[n];
  waitBattery();
  const id = pre + n;
  log('mido', id);
  spawnSync('node', ['--experimental-websocket', 'tools/bench.mjs', 'app', id, 'C', '60'], { cwd: new URL('..', import.meta.url), stdio: 'inherit', timeout: 1200000 });
  const f = new URL(`app-${id}-C.json`, OUT);
  let r = null;
  try { r = JSON.parse(readFileSync(f, 'utf8')).results[0]; } catch { r = null; }
  let st;
  if (!r || r.crash) st = { n, collapse: true, why: r ? r.crash : 'sin resultado' };
  else {
    const s = r.scroll;
    const a = s.atlas || {};
    const af = r.fling.atlas || {};
    const waitMax = Math.max(a.waitMax || 0, af.waitMax || 0);
    const why = s.uiFps < 30 ? 'menos de 30 fps' : waitMax > 10000 ? 'un post tardó más de 10 s' : null;
    st = { n, collapse: !!why, why, ok60: s.droppedPct < 5, fps: s.uiFps, dropped: s.droppedPct, waitMax, pss: r.sys && r.sys.scroll ? r.sys.scroll.pssMaxMB : null };
  }
  log(JSON.stringify(st));
  done[n] = st;
  writeFileSync(SUM, JSON.stringify(done, null, 1));
  return st;
}

// duplicar hasta que colapsa
let lastOk60 = null;
let firstFail60 = null;
let lastAlive = null;
let firstCollapse = null;
for (let n = 5; n <= MAX; n *= 2) {
  const s = measure(n);
  if (s.collapse) { firstCollapse = n; if (firstFail60 == null) firstFail60 = n; break; }
  lastAlive = n;
  if (s.ok60 && firstFail60 == null) lastOk60 = n;
  else if (firstFail60 == null) firstFail60 = n;
}
// si ya con 5 no llega a 60 fps, se busca hacia abajo (1 a 5)
if (lastOk60 == null) {
  for (const n of [1, 2, 3, 4]) { const s = measure(n); if (s.ok60 && !s.collapse) lastOk60 = n; else { firstFail60 = n; break; } }
  if (lastOk60 != null && firstFail60 == null) firstFail60 = 5;
}
// bisección (geométrica) hasta menos del 10 %
function bisect(lo, hi, good) {
  while (lo != null && hi != null && hi > lo * 1.1 && hi - lo > 1) {
    const mid = Math.round(Math.sqrt(lo * hi));
    if (mid <= lo || mid >= hi) break;
    if (good(measure(mid))) lo = mid; else hi = mid;
  }
  return [lo, hi];
}
const l60 = bisect(lastOk60, firstFail60, (s) => s.ok60 && !s.collapse);
const lc = bisect(lastAlive, firstCollapse, (s) => !s.collapse);
log('LÍMITES', pre, '60 fps:', JSON.stringify(l60), 'colapso:', JSON.stringify(lc));
done.limits = { at60: l60, collapse: lc };
writeFileSync(SUM, JSON.stringify(done, null, 1));
// EXTRA=1: para el gráfico, también los puntos que siguen al colapso (duplicando hasta 2560)
if (process.env.EXTRA) for (let n = 5; n <= 2560; n *= 2) measure(n);
