// Tercera prueba: corredor sin intervención. Una cola de corridas guardada en disco (se puede cortar y retomar), que:
// - antes de cada corrida se asegura de que el celular esté conectado (si se cortó la depuración inalámbrica, reconecta:
//   la dirección conocida, mDNS y, si cambió el puerto, lo busca), con la pantalla encendida y sin diálogos de error;
// - espera a que la temperatura vuelva a la de reposo (con un máximo) y anota batería y temperatura;
// - corre cada medición en un proceso aparte con tiempo máximo (tools/t3/bench3.mjs); si la app se cierra, se anota y se
//   sigue con la siguiente; si se cortó adb a mitad, se repite (hasta 3 veces);
// - los barridos buscan los límites dividiendo el intervalo, guardando cada punto.
//   node tools/t3/run3.mjs <fase>      (las fases están en PHASES, abajo)
//   Pausa: crear results/t3/PAUSE (espera entre corridas hasta que se borre).
// Cuarta prueba: las fases p4… (abajo) guardan en results/t4 (o en SN_DIR) y piden la batería por encima del 80 % y
// sin cable (docs/tecnologia.md, "Cuarta prueba de rendimiento").
// Quinta prueba (p5, "Quinta prueba: lo que no son tandas" en docs/tecnologia.md): guarda en results/t5 y corre con
// cualquier batería y con el cargador conectado; solo espera si la batería baja de MIN_BAT % (12) sin cargar. La batería
// y el cable de cada corrida quedan anotados.
// Al adoptar el renderer propio (después de la decimocuarta) la app dejó de tener el cuadro de Skia, las variantes A y B y
// los armados viejos: las fases p1 a p13 piden cosas que ya no existen y no se pueden volver a correr con la app de ahora
// (sí con la de antes, que quedó en C:/sn-antes-adopcion). Sus informes (…report) siguen saliendo de lo guardado.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync, copyFileSync, renameSync } from 'node:fs';
import net from 'node:net';

const ADB = process.env.ADB || 'C:/Android/sdk/platform-tools/adb.exe';
const ROOT = new URL('../../', import.meta.url);
const PHASE = process.argv[2] || 'p1';
const T4 = PHASE.startsWith('p4');
// (sexta prueba: las mismas condiciones que la quinta)
const T5 = PHASE.startsWith('p5') || PHASE.startsWith('p6') || PHASE.startsWith('p7') || PHASE.startsWith('p8') || PHASE.startsWith('p9') || PHASE.startsWith('p10') || PHASE.startsWith('p11') || PHASE.startsWith('p12') || PHASE.startsWith('p13') || PHASE.startsWith('p14') || PHASE.startsWith('p15') || PHASE.startsWith('p16') || PHASE.startsWith('p17') || PHASE.startsWith('p18') || PHASE.startsWith('p19');
const DIR = new URL((process.env.SN_DIR || (PHASE.startsWith('p19') ? 'results/t19' : PHASE.startsWith('p18') ? 'results/t18/corridas' : PHASE.startsWith('p17') ? 'results/t17' : PHASE.startsWith('p16') ? 'results/t16' : PHASE.startsWith('p15') ? 'results/t15' : PHASE.startsWith('p14') ? 'results/t14' : PHASE.startsWith('p13') ? 'results/t13' : PHASE.startsWith('p12') ? 'results/t12' : PHASE.startsWith('p11') ? 'results/t11' : PHASE.startsWith('p10') ? 'results/t10' : PHASE.startsWith('p9') ? 'results/t9' : PHASE.startsWith('p8') ? 'results/t8' : PHASE.startsWith('p7q') ? 'results/t7q' : PHASE.startsWith('p7') ? 'results/t7' : PHASE.startsWith('p6') ? 'results/t6' : PHASE.startsWith('p5') ? 'results/t5' : PHASE.startsWith('p4q') ? 'results/t4q' : PHASE.startsWith('p4b') ? 'results/t4b' : T4 ? 'results/t4' : 'results/t3')) + '/', ROOT);
mkdirSync(DIR, { recursive: true });
const STATE = new URL('state.json', DIR);
const LOG = new URL('run.log', DIR);
const DEV = new URL('device.json', DIR);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().slice(5, 19).replace('T', ' ');
const log = (...a) => { const l = `${stamp()} ${a.join(' ')}`; console.log(l); appendFileSync(LOG, l + '\n'); };

function adb(args, ms = 15000) {
  try { return execFileSync(ADB, args, { encoding: 'utf8', timeout: ms, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); } catch (e) { return (e && e.stdout) || ''; }
}
const sh = (...a) => adb(['shell', ...a]);

// ---------- el celular ----------
const dev = existsSync(DEV) ? JSON.parse(readFileSync(DEV, 'utf8')) : { ip: '192.168.0.30', port: 42639 };
const saveDev = () => writeFileSync(DEV, JSON.stringify(dev));
const online = () => /\tdevice\b/.test(adb(['devices'], 8000));
function scanPorts(host, lo, hi) {
  return new Promise((done) => {
    const open = [];
    let p = lo;
    let active = 0;
    const next = () => {
      while (active < 600 && p <= hi) {
        const port = p++;
        active++;
        const s = net.connect({ host, port });
        s.setTimeout(500);
        const fin = () => { s.destroy(); active--; if (p > hi && !active) done(open); else next(); };
        s.on('connect', () => { open.push(port); fin(); });
        s.on('error', fin);
        s.on('timeout', fin);
      }
    };
    next();
  });
}
// (el mismo celular puede aparecer dos veces, por la IP y por mDNS: entonces adb sin -s no sabe a cuál mandarle. Se
// elige uno, el de la IP si está, y va en ANDROID_SERIAL, que heredan también bench3.mjs y rebuild.sh)
function pickSerial() {
  const l = adb(['devices'], 8000).split('\n').filter((x) => /\tdevice\b/.test(x)).map((x) => x.split('\t')[0].trim());
  if (!l.length) return false;
  if (l.includes(process.env.ANDROID_SERIAL)) return true;
  process.env.ANDROID_SERIAL = l.find((x) => x.startsWith(`${dev.ip}:`)) || l[0];
  return true;
}
async function ensureDevice() {
  for (let k = 0; ; k++) {
    if (online() && pickSerial()) return;
    log(`celular desconectado (intento ${k + 1}): reconecto`);
    delete process.env.ANDROID_SERIAL; // (al volver puede ser otro puerto)
    adb(['disconnect', `${dev.ip}:${dev.port}`], 8000); // (si quedó offline, connect no la rehace)
    adb(['connect', `${dev.ip}:${dev.port}`], 15000);
    await wait(2000);
    if (online() && pickSerial()) { log('reconectado'); return; }
    // mDNS (la depuración inalámbrica se anuncia como _adb-tls-connect)
    // solo el Moto g84 (su nombre de servicio, `mdns` en device.json, que no se sube): en la misma red puede anunciarse otro celular
    const own = adb(['mdns', 'services'], 10000).split('\n').find((l) => dev.mdns && l.includes(dev.mdns) && l.includes('_adb-tls-connect'));
    const m = own && /(\d+\.\d+\.\d+\.\d+):(\d+)/.exec(own);
    if (m) {
      dev.ip = m[1]; dev.port = +m[2]; saveDev();
      adb(['connect', `${dev.ip}:${dev.port}`], 15000);
      await wait(2000);
      if (online() && pickSerial()) { log('reconectado por mDNS', dev.ip, dev.port); return; }
    }
    // el puerto cambia si se reinicia la depuración inalámbrica: se busca
    const open = (await scanPorts(dev.ip, 30000, 50000)).filter((p) => p !== dev.port);
    for (const p of open) {
      adb(['connect', `${dev.ip}:${p}`], 15000);
      await wait(1500);
      if (online() && pickSerial()) { dev.port = p; saveDev(); log('reconectado en otro puerto', p); return; }
    }
    await wait(Math.min(300000, 30000 * (k + 1)));
  }
}
function prepare() {
  sh('input', 'keyevent', 'KEYCODE_WAKEUP');
  sh('wm', 'dismiss-keyguard');
  // un diálogo de error (la app se cerró) tapa la pantalla y se llevaría los toques
  const f = sh('dumpsys', 'window', 'windows');
  if (/mCurrentFocus=.*(Application Error|Application Not Responding|AppErrorDialog|aerr|anr)/i.test(f)) {
    log('cierro un diálogo de error');
    sh('input', 'keyevent', 'KEYCODE_BACK');
    sh('input', 'keyevent', 'KEYCODE_HOME');
  }
}
const temp = () => { const m = /temperature: (\d+)/.exec(sh('dumpsys', 'battery')); return m ? +m[1] / 10 : null; };
let restTemp = process.env.REST_TEMP ? +process.env.REST_TEMP : null;
async function cool(maxMs = 4 * 60000) {
  const t0 = Date.now();
  let t = temp();
  if (restTemp == null) restTemp = t;
  // el reposo es la menor temperatura vista con la app cerrada (enchufado, el celular no baja de cierto valor)
  sh('am', 'force-stop', 'com.soulnet.spike');
  sh('am', 'force-stop', 'com.soulnet.spike3');
  while (t != null && t > restTemp + 1.0 && Date.now() - t0 < maxMs) {
    await wait(20000);
    t = temp();
  }
  if (t != null && t < restTemp && !process.env.REST_TEMP) restTemp = t;
  return { temp: t, waitedS: Math.round((Date.now() - t0) / 1000), rest: restTemp };
}

// La batería: sin cargar y con menos de MIN_BAT %, la cola espera (sin cerrar nada) hasta que se enchufe o suba.
const MIN_BAT = +(process.env.MIN_BAT || (T4 ? 80 : 12));
function battery() {
  const b = sh('dumpsys', 'battery');
  const lv = /level: (\d+)/.exec(b);
  return { level: lv ? +lv[1] : null, powered: /(AC|USB|Wireless) powered: true/.test(b) };
}
let gateOn = false;
let sinCable = 0;
async function batteryGate() {
  let warned = false;
  for (;;) {
    const b = battery();
    if (T4) {
      // (cuarta prueba: sin cable y con más de MIN_BAT %)
      if (true) { /* a pedido: corre con cualquier batería y cargando */ if (warned) log(`batería ${b.level}%: sigo`); return b; }
      if (!warned) { log(b.level >= MIN_BAT ? `batería ${b.level}%: desenchufá el cable (la cola sigue sola)` : `batería ${b.level}%: espero a que cargue hasta ${MIN_BAT}% y se desenchufe`); warned = true; }
      sh('am', 'force-stop', 'com.soulnet.spike3');
      await wait(60000);
      await ensureDevice();
      continue;
    }
    // (decimocuarta prueba, repetición: al revés, desenchufado y con más del 50 %; si se enchufa, espera)
    if (['p14c', 'p14d', 'p14e', 'p14g', 'p15', 'p15m', 'p15v', 'p16', 'p16fin', 'p17', 'p18', 'p18b', 'p18c', 'p18d', 'p19'].includes(PHASE)) {
      // (decimosexta prueba: para empezar, 90 % o más; después, más del 50 %)
      const min = PHASE === 'p16' && !gateOn && !S.order.some((x) => /^t16-.*-1a-/.test(x)) ? 89 : 50;
      // (p19: desenchufado por un momento no cuenta; para empezar, y cada vez que se volvió a enchufar, 2 minutos seguidos)
      if (PHASE === 'p19' && !b.powered && b.level > min && (!gateOn || warned)) {
        if (!sinCable) { sinCable = Date.now(); log('desenchufado: si sigue así 2 minutos, empiezo'); }
        if (Date.now() - sinCable < 120000) { warned = true; await wait(5000); await ensureDevice(); continue; }
      }
      if (b.powered) { if (sinCable && Date.now() - sinCable < 120000) log('se volvió a enchufar: sigo esperando'); sinCable = 0; }
      if (!b.powered && b.level > min) { gateOn = true; if (warned) log(`batería ${b.level}%, desenchufado: sigo`); return b; }
      if (!warned) { log(b.powered ? 'enchufado: espero a que se desenchufe' : `batería ${b.level}%: espero más de ${min} %`); warned = true; }
      await wait(15000);
      await ensureDevice();
      continue;
    }
    // (prueba rápida de la GPU: las condiciones piden el cargador puesto en cada corrida)
    const needAc = PHASE.startsWith('p7q') || PHASE.startsWith('p8') || PHASE.startsWith('p9') || PHASE.startsWith('p10') || PHASE.startsWith('p11') || PHASE.startsWith('p12') || PHASE.startsWith('p13') || PHASE.startsWith('p14');
    // (novena prueba: además, con la batería por encima de P9_BAT % (90): con poca batería y cargando, el celular anda
    //  más lento (el borrador de un post tardaba 4 veces más que en la octava, con la misma app), y la octava corrió al 100 %)
    const minAc = PHASE.startsWith('p9') || PHASE.startsWith('p10') || PHASE.startsWith('p11') || PHASE.startsWith('p12') || PHASE.startsWith('p13') || PHASE.startsWith('p14') ? +(process.env.P9_BAT || 90) : 0;
    if (b.level != null && b.powered && b.level < minAc) {
      if (!warned) { log(`batería ${b.level}%: espero a que cargue hasta ${minAc}% (la cola sigue sola después)`); warned = true; }
      sh('am', 'force-stop', 'com.soulnet.spike3');
      await wait(120000);
      await ensureDevice();
      continue;
    }
    if (b.level == null || b.powered || (!needAc && b.level >= MIN_BAT)) { if (warned) log(`batería ${b.level}%: sigo`); return b; }
    if (!warned) { log(needAc ? `batería ${b.level}% sin el cargador: espero a que se enchufe (la cola sigue sola después)` : `batería ${b.level}% sin cargar: espero a que se enchufe (la cola sigue sola después)`); warned = true; }
    sh('am', 'force-stop', 'com.soulnet.spike3');
    sh('am', 'force-stop', 'com.soulnet.spike');
    await wait(120000);
    await ensureDevice();
  }
}

// ---------- estado ----------
const S = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { jobs: {}, order: [] };
// (entero en otro archivo y recién después en su lugar, con el anterior de respaldo: un corte no lo deja por la mitad)
function saveSafe(f, t) {
  const p = f instanceof URL ? f.pathname.replace(/^\/([A-Z]:)/, '$1') : String(f);
  writeFileSync(`${p}.tmp`, t);
  if (existsSync(p)) copyFileSync(p, `${p}.bak`);
  renameSync(`${p}.tmp`, p);
}
const save = () => saveSafe(STATE, JSON.stringify(S, null, 1));

// una medición (con reintentos si se cortó adb); devuelve el resultado guardado
async function measure(id, feed, variant, secs, o = {}) {
  const j = S.jobs[id];
  if (j && j.status === 'done') return j.res;
  const file = new URL(`${id}.json`, DIR);
  let res = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    while (existsSync(new URL('PAUSE', DIR))) await wait(15000);
    await ensureDevice();
    const bat = await batteryGate();
    prepare();
    // (quinta prueba: con el cargador conectado la temperatura baja menos; se espera como mucho 2 minutos)
    const c = await cool((T5 && bat.powered) || PHASE === 'p14e' ? 2 * 60000 : undefined);
    c.battery = bat.level;
    c.powered = bat.powered;
    log(`▶ ${id} (${feed} ${variant} ${secs}s ${JSON.stringify(o)}) temp ${c.temp}°C (reposo ${c.rest}, esperé ${c.waitedS}s)`);
    const args = ['--experimental-websocket', new URL('tools/t3/bench3.mjs', ROOT).pathname.replace(/^\/([A-Z]:)/, '$1'), feed, variant, String(secs), file.pathname.replace(/^\/([A-Z]:)/, '$1'), ...Object.entries(o).map(([k, v]) => `${k}=${v}`)];
    await new Promise((r) => {
      const p = spawn('node', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      const t = setTimeout(() => { log('  (corte por tiempo)'); p.kill(); }, (secs + 16 + 900 + (o.ges ? 400 : 0)) * 1000);
      p.stdout.on('data', (d) => appendFileSync(LOG, d.toString().split('\n').filter(Boolean).map((l) => '    ' + l).join('\n') + '\n'));
      p.stderr.on('data', (d) => appendFileSync(LOG, '    ERR ' + d.toString()));
      p.on('exit', () => { clearTimeout(t); r(); });
    });
    try { res = JSON.parse(readFileSync(file, 'utf8')); } catch { res = { crash: 'sin archivo' }; }
    res.cool = c;
    if (res.crash === 'sin resultado') { log(`  sin resultado: repito (${attempt + 1})`); continue; }
    if (res.crash === 'se cortó adb' || (res.crash === 'sin archivo' && !online())) { log(`  se cortó adb: repito (${attempt + 1})`); continue; }
    break;
  }
  const sa = res.scroll && res.scroll.atlas;
  const g = res.scroll && res.scroll.gpu;
  const short = res.scroll ? {
    ui: res.scroll.uiFps, drop: res.scroll.droppedPct, sf: res.sf && res.sf.scroll ? res.sf.scroll.fps : null, sfDrop: res.sf && res.sf.scroll ? res.sf.scroll.droppedPct : null,
    gpu: g && g.med != null ? [g.med, g.p95] : null, gpuLow: g && g.low ? g.low.med : null, gpuUp: g && g.up ? g.up.med : null, cpuRender: g && g.cpu ? g.cpu.med : null,
    // (quinta prueba) las medias de la GPU y de reproducir el cuadro (con la mediana sola no se ve si el promedio se pasa)
    gpuMean: g && g.mean != null ? g.mean : null, cpuRenderMean: g && g.cpu ? g.cpu.mean : null,
    bat: res.cool ? [res.cool.battery, res.cool.powered] : null,
    rec: res.scroll.drawMsPerFrame, fill: sa ? [sa.fillFondoRec, sa.fillPostsRec] : null, nodraft: sa ? sa.waited : null, upLost: sa ? sa.upLost : null,
    draft: sa ? sa.draftMed : null, full: sa ? sa.fullMed : null, dyn: res.scroll.dyn ? res.scroll.dyn.pct : null, hz: res.after ? res.after.displayHz : null,
    pss: res.sys && res.sys.scroll ? res.sys.scroll.pssMaxMB : null, temp: res.after ? res.after.batteryTemp : null,
    // cuarta prueba: el cuadro en C++ (ms por paso, llamadas, capas, vértices, recalculados, desfase y la prueba del
    // reordenamiento) y, con el hilo propio, los fps del hilo de UI
    c4: res.scroll.cpp ? {
      vert: res.scroll.cpp.tVert.med, draw: res.scroll.cpp.tDraw.med, swap: res.scroll.cpp.tSwap.n ? res.scroll.cpp.tSwap.med : null, up: res.scroll.cpp.tUp.med,
      calls: res.scroll.cpp.callsPerFrame, live: res.scroll.cpp.livePerFrame, verts: res.scroll.cpp.vertsPerFrame, recalc: res.scroll.cpp.recalcVPerFrame,
      desfase: res.scroll.cpp.desfase && res.scroll.cpp.desfase.matched ? [res.scroll.cpp.desfase.meanPx, res.scroll.cpp.desfase.maxFrames] : null,
      reord: res.scroll.cpp.reorderTest ? [res.scroll.cpp.reorderTest.diff, res.scroll.cpp.reorderTest.callsOrig, res.scroll.cpp.reorderTest.callsReord] : null,
      // (quinta prueba) medias por cuadro de cada paso y, por tipo de llamada que no es una tanda, veces y ms
      vertMean: res.scroll.cpp.tVert.mean, drawMean: res.scroll.cpp.tDraw.mean, swapMean: res.scroll.cpp.tSwap.n ? res.scroll.cpp.tSwap.mean : null,
      types: res.scroll.cpp.types || null, otherSurf: res.scroll.cpp.otherSurfPerFrame ?? null,
      // (sexta prueba) recortes por tipo, ms de las tandas por recorte y capas según cómo terminaron (por cuadro)
      recortes: res.scroll.cpp.recortes || null, tandasMs: res.scroll.cpp.tandasMsPorRecorte || null, capas: res.scroll.cpp.capas || null,
    } : null,
    // (sexta prueba) los fps de la pantalla según FrameTimeline (ft=1)
    ft: res.ft || null,
    uiThreadFps: res.scroll.uiThread ? res.scroll.uiThread.uiFps : null,
    // (prueba rápida) la recolección de basura de Hermes y las trazas
    gc: res.scroll.gc || null, trace: res.trace || null,
    sfWorst: res.sf && res.sf.scroll ? res.sf.scroll.worstMs : null,
    // (séptima prueba) el renderer propio: la GPU por cuadro y por pasada (consultas de tiempo de Vulkan), la CPU del
    // hilo de render por paso, lo que hay en cada cuadro y la memoria del atlas; y el cuadro entero en el hilo de render
    frameMs: res.scroll.cpp && res.scroll.cpp.tFrame && res.scroll.cpp.tFrame.n ? [res.scroll.cpp.tFrame.med, res.scroll.cpp.tFrame.mean, res.scroll.cpp.tFrame.p95] : null,
    upMs: res.scroll.cpp && res.scroll.cpp.tUp && res.scroll.cpp.tUp.n ? [res.scroll.cpp.tUp.med, res.scroll.cpp.tUp.mean] : null,
    vk: res.scroll.cpp && res.scroll.cpp.vk ? (() => {
      const v = res.scroll.cpp.vk;
      const m = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, [x.med, x.mean, x.p95]]));
      return {
        gpu: [v.gpu.med, v.gpu.mean, v.gpu.p95], pasadas: m(v.pasadas), cpu: m(v.cpu), calls: v.callsPerFrame, ind: v.indirectPerFrame, passes: v.passesPerFrame,
        nodes: v.nodesUpPerFrame, capas: [v.layersVertex, v.layersPre, v.layersTile], low: v.lowRuns, fondo: [v.fondoLive, v.fondoSteps, v.fondoAnalytic, v.fondoRecalcPerFrame], occl: v.occlFramesPct,
      };
    })() : null,
    vkInfo: res.scroll.cpp && res.scroll.cpp.vkInfo ? res.scroll.cpp.vkInfo : null,
    // (octava prueba) por cuadro: los recortes de la tarjeta, los centros opacos, los tramos, los programas y las celdas
    // de las capas; y el modelo de costo, si se corrió (vcost)
    x8: res.scroll.cpp && res.scroll.cpp.vk && res.scroll.cpp.vk.itemsPerFrame != null ? (() => {
      const v = res.scroll.cpp.vk;
      return { clipBoxes: v.clipBoxesPerFrame, clipPieces: v.clipPiecesPerFrame, clipOut: v.clipOutPerFrame, clipIn: v.clipInPerFrame, occ: v.occPerFrame, items: v.itemsPerFrame, programs: v.programsPerFrame, layCells: v.layCellsPerFrame, layCellsAll: v.layCellsAllPerFrame };
    })() : null,
    // (novena prueba) por cuadro: los programas creados, las capas y sus piezas, el Fondo por tipo, la resolución dinámica,
    // los pedazos de vsplit, las vueltas de la pasada de capas sin cargar y la memoria auxiliar (vk.x9)
    x9: res.scroll.cpp && res.scroll.cpp.vk && res.scroll.cpp.vk.x9 ? res.scroll.cpp.vk.x9 : null,
    x9f: res.fling && res.fling.cpp && res.fling.cpp.vk && res.fling.cpp.vk.x9 ? res.fling.cpp.vk.x9 : null,
    upLostF: res.fling && res.fling.atlas ? res.fling.atlas.upLost : null,
    // (décima prueba) los posts vacíos (detalle) del scroll y cuántos entraron vacíos en los lanzamientos
    vac10: res.scroll.frames10 ? res.scroll.frames10.vacios || null : null, framesN: res.scroll.frames10 ? res.scroll.frames10.n : null,
    nodraftF: res.fling && res.fling.atlas ? res.fling.atlas.waited : null, vacF10: res.fling && res.fling.frames10 ? res.fling.frames10.vacios || null : null,
    gfx: res.sys && res.sys.scroll ? res.sys.scroll.gfxMaxMB : null,
    cost: (res.events || []).filter((e) => e.ev === 'cost').length ? res.events.filter((e) => e.ev === 'cost') : null,
    // (prueba rápida de la GPU) el área que pinta el cuadro de Skia, en pantallas por cuadro: entera, como siempre
    // (Fondo, posts) y cortada con la pantalla y con los recortes geométricos (capas armadas antes, Fondo, posts)
    fill7: res.scroll.cpp && res.scroll.cpp.fillPostsC != null ? { raw: [res.scroll.cpp.fillFondo, res.scroll.cpp.fillPosts], clip: [res.scroll.cpp.fillCapasC, res.scroll.cpp.fillFondoC, res.scroll.cpp.fillPostsC] } : null,
    before: res.before ? { bat: res.before.battery, temp: res.before.batteryTemp, ac: res.before.ac, usb: res.before.usb } : null,
  } : { crash: res.crash };
  S.jobs[id] = { status: 'done', res: { ...short, wait: res.scroll && res.scroll.atlas ? Math.max(res.scroll.atlas.waitMax || 0, (res.fling.atlas || {}).waitMax || 0) : null, crash: res.crash || null }, at: stamp() };
  if (!S.order.includes(id)) S.order.push(id);
  save();
  log(`■ ${id}: ${JSON.stringify(S.jobs[id].res)}`);
  return S.jobs[id].res;
}

// ---------- barrido con bisección (como tools/sweep.mjs) ----------
// pre: b (chicos), g (grandes), v (varios en pantalla). target: fps objetivo (60 o 120) para el primer límite.
async function sweep(tag, pre, variant, o, { target = 60, extra = false, max = 20480, collapse = true, secs = 60 } = {}) {
  const st = (r) => {
    if (!r || r.crash) return { collapse: true, ok: false };
    const why = r.ui < 30 ? 'menos de 30 fps' : r.wait > 10000 ? 'un post tardó más de 10 s' : null;
    // a 120 Hz el criterio es el mismo, contado en cuadros de 120 Hz (la app los cuenta según la frecuencia pedida)
    return { collapse: !!why, ok: r.drop < 5 && !why };
  };
  const m = async (n) => st(await measure(`${tag}-${pre}${n}`, `${pre}${n}`, variant, secs, o));
  let lastOk = null;
  let firstFail = null;
  let lastAlive = null;
  let firstCollapse = null;
  for (let n = 5; n <= max; n *= 2) {
    const s = await m(n);
    if (s.collapse) { firstCollapse = n; if (firstFail == null) firstFail = n; break; }
    lastAlive = n;
    if (s.ok && firstFail == null) lastOk = n;
    else if (firstFail == null) firstFail = n;
    if (!collapse && firstFail != null) break;
  }
  if (lastOk == null) {
    for (const n of [1, 2, 3, 4]) { const s = await m(n); if (s.ok) lastOk = n; else { firstFail = n; break; } }
    if (lastOk != null && firstFail == null) firstFail = 5;
  }
  const bis = async (lo, hi, good) => {
    while (lo != null && hi != null && hi > lo * 1.1 && hi - lo > 1) {
      const mid = Math.round(Math.sqrt(lo * hi));
      if (mid <= lo || mid >= hi) break;
      if (good(await m(mid))) lo = mid; else hi = mid;
    }
    return [lo, hi];
  };
  const l60 = await bis(lastOk, firstFail, (s) => s.ok);
  const lc = collapse ? await bis(lastAlive, firstCollapse, (s) => !s.collapse) : null;
  S.limits = S.limits || {};
  S.limits[`${tag}-${pre}`] = { target, ok: l60, collapse: lc };
  save();
  log(`LÍMITES ${tag}-${pre}: ${target} fps ${JSON.stringify(l60)}, colapso ${JSON.stringify(lc)}`);
  if (extra) for (let n = 5; n <= 2560; n *= 2) await m(n);
  return { ok: l60, collapse: lc };
}

// ---------- fases ----------
const OLD = {}; // la app de la segunda prueba (com.soulnet.spike)
const NEW = { pkg: 'com.soulnet.spike3', scheme: 'soulnetspike3' };
// las mejoras de la tercera prueba, en el orden del documento (opt de la app)
const IMPROV = [['base', ''], ['low', 'low'], ['mesh', 'mesh,cull,occl'], ['merge', 'merge'], ['shader', 'shader'], ['build', 'thr,chunk,draft'], ['all', 'all'], ['dyn', 'all,dyn'],
  // (no es del documento: la subida a la GPU sin esperar a que termine el cuadro anterior; ver App.js, stage)
  ['buildst', 'thr,chunk,draft,stage'], ['stage', 'all,stage'], ['dynst', 'all,dyn,stage'],
  // cada mejora de la GPU sobre el armado en hilos con stage: sin eso, en Toda extrema y Varios los posts tardan ~3 s
  // cada uno en armarse en el hilo de JS, el scroll los pasa y el cuadro es solo el Fondo en vivo (no mide la mejora)
  ['bs-low', 'thr,chunk,draft,stage,low'], ['bs-mesh', 'thr,chunk,draft,stage,mesh,cull,occl'], ['bs-merge', 'thr,chunk,draft,stage,merge'],
  ['bs-shader', 'thr,chunk,draft,stage,shader'],
  // (diagnóstico: más ms por cuadro para subir; a 120 Hz el armado no llega a la pantalla con 1 ms por cuadro)
  ['bs-ub4', 'thr,chunk,draft,stage,ub4'], ['bs-ub8', 'thr,chunk,draft,stage,ub8'], ['allst-ub4', 'all,stage,ub4']];
// Cuarta prueba: cada parte de "Menos trabajo en el hilo de UI" sobre la mejor combinación de la tercera (base4: thr,
// chunk, draft, stage, mesh, cull, occl, ub4; ver App.js, setOpts), en el orden del documento. 2, 3 y 4 sobre 1 (que
// las necesita), con solo lo que cambia.
const IMPROV4 = [['base4', 'base4'], ['cpp', 'base4,cpp'], ['inc', 'base4,cpp,inc'], ['pages4', 'base4,cpp,inc,pages4'], ['reord', 'base4,cpp,inc,reord'],
  ['thread', 'base4,cpp,inc,thread'], ['all4', 'base4,cpp,inc,pages4,reord,thread']];
const ALL4 = IMPROV4.find((x) => x[0] === 'all4')[1];
const m4 = (f, hz, name, extra = '') => {
  const o = IMPROV4.find((x) => x[0] === name)[1] + extra;
  return measure(`p4-${f}-${hz}-${name}${extra.replace(/,/g, '-')}`, f, 'C', SECS, { ...NEW, hz, opt: o, fling: 10 });
};
// las pruebas de la cuenta en C++ y del reordenamiento (App.js, runCheck): una "corrida" con cmd=check
async function check4(id) {
  const j = S.jobs[id];
  if (j && j.status === 'done') return j.res;
  await ensureDevice();
  prepare();
  const file = new URL(`${id}.json`, DIR);
  log(`▶ ${id} (pruebas de la cuenta en C++ y del reordenamiento)`);
  const args = ['--experimental-websocket', new URL('tools/t3/bench3.mjs', ROOT).pathname.replace(/^\/([A-Z]:)/, '$1'), 'check', 'C', '0', file.pathname.replace(/^\/([A-Z]:)/, '$1'), `pkg=${NEW.pkg}`, `scheme=${NEW.scheme}`, 'cmd=check', 'fling=0'];
  await new Promise((r) => {
    const p = spawn('node', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const t = setTimeout(() => { log('  (corte por tiempo)'); p.kill(); }, 900 * 1000);
    p.stdout.on('data', (d) => appendFileSync(LOG, d.toString().split('\n').filter(Boolean).map((l) => '    ' + l).join('\n') + '\n'));
    p.stderr.on('data', (d) => appendFileSync(LOG, '    ERR ' + d.toString()));
    p.on('exit', () => { clearTimeout(t); r(); });
  });
  let res;
  try { res = JSON.parse(readFileSync(file, 'utf8')); } catch { res = { crash: 'sin archivo' }; }
  const short = res.checks ? Object.fromEntries(res.checks.map((c) => [c.what, { ok: c.ok, bad: c.bad, maxDiff: c.maxDiff, n: c.checks || (c.results || []).length }])) : { crash: res.crash };
  S.jobs[id] = { status: 'done', res: short, at: stamp() };
  if (!S.order.includes(id)) S.order.push(id);
  save();
  log(`■ ${id}: ${JSON.stringify(short)}`);
  return short;
}
const SECS = 30;
const m2 = (f, hz, name) => {
  const o = IMPROV.find((x) => x[0] === name)[1];
  return measure(`p2-${f}-${hz}-${name}`, f, 'C', SECS, { ...NEW, hz, opt: o, fling: 10 });
};
// ---------- prueba rápida: qué consume (docs/tecnologia.md, "Prueba rápida: qué consume") ----------
const mq = (f, hz, name, dbg = '', trace = false) => {
  const id = `q-${f}-${hz}-${name}${dbg ? '-' + dbg : ''}${trace ? '-traza' : ''}`;
  const o = { ...NEW, hz, opt: IMPROV4.find((x) => x[0] === name)[1], fling: 10 };
  if (dbg) o.dbg = dbg;
  if (trace) o.trace = new URL(id, DIR).pathname.replace(/^\/([A-Z]:)/, '$1');
  return measure(id, f, 'C', SECS, o);
};
// el resumen de cada traza (tools/t3/atrace.py, todos los hilos), guardado junto a la corrida
function traceSummary(id) {
  const j = S.jobs[id];
  if (!j || !j.res || !j.res.trace || !j.res.trace.pid) return null;
  const base = new URL(id, DIR).pathname.replace(/^\/([A-Z]:)/, '$1');
  try {
    const txt = execFileSync('python', ['-I', new URL('tools/t3/atrace.py', ROOT).pathname.replace(/^\/([A-Z]:)/, '$1'), `${base}.atrace.txt`, String(j.res.trace.pid), `${base}.threads.txt`, `${base}.cpus.json`, '--json', `${base}.summary.json`],
      { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, timeout: 120000, windowsHide: true });
    writeFileSync(`${base}.summary.txt`, txt);
    return JSON.parse(readFileSync(`${base}.summary.json`, 'utf8'));
  } catch (e) { log('  resumen de la traza falló:', String(e && e.message).slice(0, 200)); return null; }
}
// las tablas de Markdown de la prueba rápida (results/t4q/resumen.md)
function quickReport() {
  const f = (x, d = 1) => (x == null ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const row = (id) => {
    const r = (S.jobs[id] || {}).res;
    if (!r) return `| ${id} | (sin correr) |||||||||||`;
    if (r.crash) return `| ${id} | se cerró: ${r.crash} |||||||||||`;
    const c = r.c4 || {};
    const gc = r.gc && r.gc.ui ? `${r.gc.ui.gcs} / ${f(r.gc.ui.ms, 0)} ms` : '—';
    const gcj = r.gc && r.gc.js ? `${r.gc.js.gcs} / ${f(r.gc.js.ms, 0)} ms` : '—';
    return `| ${id.replace(/^q-/, '')} | ${f(r.sf)} (${f(r.sfDrop)}%) | ${f(r.ui)} (${f(r.drop)}%) | ${r.gpu ? `${f(r.gpu[0], 2)} / ${f(r.gpu[1], 2)}` : '—'} | ${f(c.vert, 2)} | ${f(c.draw, 2)} | ${f(c.up, 2)} | ${f(c.swap, 2)} | ${f(c.calls)} / ${f(c.live)} / ${f(c.verts, 0)} | ${f(r.pss, 0)} MB, ${f(r.temp)} °C | ${gc} · ${gcj} |`;
  };
  const head = '| Corrida | Pantalla fps (perdidos) | App fps (perdidos) | GPU med / p95 ms | vértices+tandas | dibujar | subir | swap | llamadas / capas / vértices | memoria, temp. | GC UI · JS (cant. / ms) |\n|---|---|---|---|---|---|---|---|---|---|---|';
  const out = ['# Prueba rápida: qué consume (resultados)', '', 'Tiempos de los pasos: mediana en ms por cuadro, en el hilo donde corre (UI sin el hilo propio, `sn.render` con él).', ''];
  out.push('## 0. Verificación', '', '```', JSON.stringify((S.jobs['q-check'] || {}).res || null), '```', '');
  out.push('## 1. ¿Cuánto bajó cada cosa?', '', head);
  for (const [fd, hz] of [['extrema', 60], ['mezclada', 120]]) for (const n of ['base4', 'inc', 'all4']) out.push(row(`q-${fd}-${hz}-${n}`));
  out.push('', '## 2. ¿Qué parte del cuadro? (Toda extrema a 60 Hz, all4)', '', head, row('q-extrema-60-all4'));
  for (const d of QDBG) out.push(row(`q-extrema-60-all4-${d}`));
  out.push('', '## 3. Trazas (all4)', '');
  for (const id of QTRACES) {
    out.push(`### ${id.replace(/^q-/, '')}`, '', head, row(id), '');
    const t = (S.jobs[id] || {}).traceSum;
    if (!t) { out.push('(sin resumen)', ''); continue; }
    out.push('| Hilo | CPU ms en ' + t.span + ' s | % | en núcleos grandes | MHz medios |', '|---|---|---|---|---|');
    for (const h of t.threads.slice(0, 10)) out.push(`| ${h.name} | ${h.ms} | ${h.pct}% | ${h.bigPct}% | ${h.mhz ?? '—'} |`);
    out.push('', '| Sección | Hilo | cantidad | mediana ms | p95 ms |', '|---|---|---|---|---|');
    for (const x of t.sn) out.push(`| ${x.name} | ${x.thread} | ${x.n} | ${x.med} | ${x.p95} |`);
    if (t.gc.length) { out.push('', '| GC | ms | cantidad | máx |', '|---|---|---|---|'); for (const g of t.gc) out.push(`| ${g.name} | ${g.ms} | ${g.n ?? '—'} | ${g.max ?? '—'} |`); }
    out.push('', `Archivos: \`${id}.atrace.txt\` (resumen en \`${id}.summary.txt\`) y \`${id}.pftrace\` (para ui.perfetto.dev, con FrameTimeline).`, '');
  }
  writeFileSync(new URL('resumen.md', DIR), out.join('\n'));
  log('resumen en', new URL('resumen.md', DIR).pathname);
}
const QDBG = ['tiny', 'nofondo', 'noposts', 'frozen', 'nomorph'];
const QTRACES = ['q-extrema-60-all4-traza', 'q-mezclada-120-all4-traza'];

// ---------- cuarta prueba, después de la prueba rápida (docs/spike-mobile-skia.md, "Prueba rápida") ----------
// Sobre inc (los vértices en C++, solo lo que cambia) con low (lo desenfocado de los posts a baja resolución, ahora
// también en C++), cada otra parte por separado y todas juntas; el hilo propio es una variante más.
const IMPROV4B = [['base4', 'base4'], ['inc', 'base4,cpp,inc'], ['low', 'base4,cpp,inc,low'], ['pages4', 'base4,cpp,inc,low,pages4'],
  ['reord', 'base4,cpp,inc,low,reord'], ['thread', 'base4,cpp,inc,low,thread'], ['all', 'base4,cpp,inc,low,pages4,reord,thread']];
const m4b = (f, hz, name, extra = '') => measure(`b-${f}-${hz}-${name}${extra.replace(/,/g, '-')}`, f, 'C', SECS,
  { ...NEW, hz, opt: IMPROV4B.find((x) => x[0] === name)[1] + extra, fling: 10 });
// fps de verdad: con el hilo propio, los de la pantalla (ahora, solo la SurfaceView); si no, los de la app
const fpsOf = (r) => (!r || r.crash ? 0 : r.uiThreadFps != null && r.sf != null ? r.sf : r.ui);
function bestB() {
  let best = null;
  for (const [n] of IMPROV4B) {
    const rs = ['mezclada', 'extrema'].map((f) => (S.jobs[`b-${f}-60-${n}`] || {}).res);
    if (rs.some((r) => !r)) continue;
    const v = rs.reduce((a, r) => a + fpsOf(r), 0);
    if (!best || v > best[1]) best = [n, v];
  }
  return best ? best[0] : 'low';
}
function reportB() {
  const f = (x, d = 1) => (x == null ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const out = ['# Cuarta prueba (sobre inc con low): resultados', '', 'fps: con el hilo propio, los de la pantalla (la SurfaceView) y entre paréntesis los del hilo de render; si no, los de la app (y la pantalla entre paréntesis). GPU: el cuadro (slot 0), lo de baja resolución y la página en vivo (slot 1) y la subida (slot 2), medianas en ms.', ''];
  out.push('## Verificación', '', '```', JSON.stringify((S.jobs['b-check'] || {}).res || null), '```', '');
  for (const hz of [60, 120]) for (const fd of ['mezclada', 'extrema', 'varios', 'samples']) {
    const ids = IMPROV4B.map(([n]) => `b-${fd}-${hz}-${n}`).filter((id) => S.jobs[id]);
    if (!ids.length) continue;
    out.push(`## ${fd} a ${hz} Hz`, '', '| Variante | fps | perdidos | GPU cuadro (p95) | GPU baja / subida | vértices+tandas | dibujar | swap | llamadas / capas | memoria |', '|---|---|---|---|---|---|---|---|---|---|');
    for (const id of ids) {
      const r = S.jobs[id].res;
      if (r.crash) { out.push(`| ${id.split('-').pop()} | se cerró: ${r.crash} |||||||||`); continue; }
      const thr = r.uiThreadFps != null;
      const c = r.c4 || {};
      out.push(`| ${id.split('-').pop()} | ${thr ? `${f(r.sf)} (${f(r.ui)})` : `${f(r.ui)} (${f(r.sf)})`} | ${thr ? f(r.sfDrop) : f(r.drop)}% | ${r.gpu ? `${f(r.gpu[0], 2)} (${f(r.gpu[1], 2)})` : '—'} | ${f(r.gpuLow, 2)} / ${f(r.gpuUp, 2)} | ${f(c.vert, 2)} | ${f(c.draw, 2)} | ${f(c.swap, 2)} | ${f(c.calls)} / ${f(c.live)} | ${f(r.pss, 0)} MB |`);
    }
    out.push('');
  }
  out.push('## Desfase (mark)', '');
  for (const id of S.order.filter((x) => /^b-.*-mark$/.test(x))) out.push(`- ${id}: ${JSON.stringify((S.jobs[id].res.c4 || {}).desfase)}`);
  out.push('', '## Límites (barrido con la mejor variante: ' + (S.bestB || '—') + ')', '', '```', JSON.stringify(S.limits || {}, null, 1), '```');
  writeFileSync(new URL('resumen-b.md', DIR), out.join('\n'));
  log('resumen en', new URL('resumen-b.md', DIR).pathname);
}

// ---------- quinta prueba: lo que no son tandas (docs/tecnologia.md, "Quinta prueba: lo que no son tandas") ----------
// Sobre inc (la mejor variante de la cuarta), sin y con el hilo propio: cuántas capas, recortes, máscaras, cajas con
// tono, desenfoques en vivo y cambios de superficie hay en cada cuadro y cuánto tarda cada tipo (SpikeFeed.h, TT); y
// después, apagando uno por vez (dbg: nolayers, noclip, nomask, nohue, nosoft) y todos juntos, cuánto cambian los fps,
// la GPU y la CPU. La imagen queda mal en esas corridas: son solo para medir.
const T5OPT = { ui: 'base4,cpp,inc', hilo: 'base4,cpp,inc,thread' };
const T5OFF = ['nolayers', 'noclip', 'nomask', 'nohue', 'nosoft'];
const T5ALL = T5OFF.join(',');
const T5TYPES = [['capa', 'capas'], ['recorte', 'recortes'], ['mascara', 'máscaras'], ['tono', 'tono'], ['desenfoque', 'desenfoque en vivo'],
  ['baja', 'baja resolución'], ['recorteFondo', 'recortes del Fondo'], ['flushPaginas', 'mandar las otras páginas']];
const id5 = (f, mode, dbg = '', trace = false) => `t5-${f}-${mode}${dbg ? '-' + (dbg === T5ALL ? 'nada' : dbg) : ''}${trace ? '-traza' : ''}`;
const m5 = (f, mode, dbg = '', trace = false) => {
  const id = id5(f, mode, dbg, trace);
  const o = { ...NEW, hz: 60, opt: T5OPT[mode], fling: 10 };
  if (dbg) o.dbg = dbg;
  if (trace) o.trace = new URL(id, DIR).pathname.replace(/^\/([A-Z]:)/, '$1');
  return measure(id, f, 'C', SECS, o);
};
// cuánto tiempo pasa cada hilo de la app trabajando o esperando, por sección (tools/t3/estados.py), junto a la traza
function estados(id) {
  const j = S.jobs[id];
  if (!j || !j.res || !j.res.trace || !j.res.trace.pid) return null;
  const base = new URL(id, DIR).pathname.replace(/^\/([A-Z]:)/, '$1');
  try {
    const txt = execFileSync('python', ['-I', new URL('tools/t3/estados.py', ROOT).pathname.replace(/^\/([A-Z]:)/, '$1'), `${base}.atrace.txt`, String(j.res.trace.pid)],
      { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, timeout: 300000, windowsHide: true });
    writeFileSync(`${base}.estados.txt`, txt);
    return true;
  } catch (e) { log('  estados de la traza falló:', String(e && e.message).slice(0, 200)); return null; }
}
// fps de verdad: con el hilo propio, los de la pantalla; si no, los de la app
const fps5 = (r, mode) => (!r || r.crash ? null : mode === 'hilo' && r.sf != null ? r.sf : r.ui);
const drop5 = (r, mode) => (!r || r.crash ? null : mode === 'hilo' && r.sfDrop != null ? r.sfDrop : r.drop);
// la CPU del cuadro (medias): sin el hilo propio, grabar (hilo de UI) + reproducir (renderToCanvas); con él, vértices y
// tandas + dibujar + swap en sn.render
function cpu5(r, mode) {
  const c = (r && r.c4) || {};
  if (mode === 'hilo') return c.vertMean == null ? null : c.vertMean + (c.drawMean || 0) + (c.swapMean || 0);
  return c.vertMean == null || r.cpuRenderMean == null ? null : c.vertMean + r.cpuRenderMean;
}
function report5() {
  const f = (x, d = 1) => (x == null ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const dl = (x, b, d = 1) => (x == null || b == null ? '' : ` (${x - b >= 0 ? '+' : ''}${(x - b).toFixed(d)})`);
  const res = (id) => (S.jobs[id] || {}).res;
  const out = ['# Quinta prueba: lo que no son tandas (resultados)', '',
    'Toda extrema, Varios y Mezclada a 60 Hz, con `inc` (vértices en C++, solo lo que cambia), sin el hilo propio (**ui**) y con él (**hilo**). fps: con el hilo propio, los de la pantalla; sin él, los de la app. GPU: el cuadro (slot 0), en ms. CPU del cuadro (medias, ms): sin el hilo propio, grabar en el hilo de UI + reproducir en `renderToCanvas`; con él, vértices y tandas + dibujar + swap en `sn.render`.', '',
    '**Ojo:** sin el hilo propio, el cuadro se graba en un SkPicture, así que los ms por tipo miden grabar la llamada, no ejecutarla (salvo el desenfoque en vivo, que dibuja en su página en el momento). Los ms por tipo que valen son los de **hilo**.', ''];
  out.push('## Verificación', '', '```', JSON.stringify((S.jobs['t5-check'] || {}).res || null), '```', '');
  const ran = S.order.filter((id) => id.startsWith('t5-') && id !== 't5-check').map(res).filter((r) => r && r.bat);
  if (ran.length) {
    const lv = ran.map((r) => r.bat[0]).filter((x) => x != null);
    const temps = ran.map((r) => r.temp).filter((x) => x != null);
    out.push('## Condiciones', '', `${ran.length} corridas; batería entre ${Math.min(...lv)} y ${Math.max(...lv)} %, ${ran.filter((r) => r.bat[1]).length} con el cargador conectado; temperatura de la batería al terminar entre ${f(Math.min(...temps))} y ${f(Math.max(...temps))} °C.`, '');
  }
  // 1. qué hay en cada cuadro
  out.push('## 1. Qué hay en cada cuadro', '', 'Por tipo: veces por cuadro · ms por cuadro (sin las tandas que se dibujan adentro). "Resto": vértices y tandas menos todos los tipos (nuestro cálculo y lo demás). "Otras sup.": veces que se dibuja en otra superficie en medio del cuadro (capas, página en vivo y de baja resolución).', '');
  out.push('| Corrida | fps (perdidos) | GPU med / media | CPU del cuadro | ' + T5TYPES.map((t) => t[1]).join(' | ') + ' | resto | otras sup. | llamadas |');
  out.push('|---|---|---|---|' + T5TYPES.map(() => '---').join('|') + '|---|---|---|');
  for (const fd of ['extrema', 'varios', 'mezclada']) for (const mode of ['ui', 'hilo']) {
    const id = id5(fd, mode);
    const r = res(id);
    if (!r) continue;
    if (r.crash) { out.push(`| ${fd} ${mode} | se cerró: ${r.crash} |`); continue; }
    const c = r.c4 || {};
    const ty = c.types || {};
    const tsum = T5TYPES.reduce((a, [k]) => a + ((ty[k] || {}).ms || 0), 0);
    out.push(`| ${fd} ${mode} | ${f(fps5(r, mode))} (${f(drop5(r, mode))}%) | ${r.gpu ? f(r.gpu[0], 2) : '—'} / ${f(r.gpuMean, 2)} | ${f(cpu5(r, mode), 2)} | ` +
      T5TYPES.map(([k]) => (ty[k] ? `${f(ty[k].n)} · ${f(ty[k].ms, 2)}` : '—')).join(' | ') +
      ` | ${c.vertMean != null ? f(c.vertMean - tsum, 2) : '—'} | ${f(c.otherSurf)} | ${f(c.calls)} |`);
  }
  out.push('');
  // 2. apagando uno por vez
  out.push('## 2. Apagando uno por vez', '', 'Entre paréntesis, la diferencia con la corrida sin apagar nada (la primera fila de cada tabla). "nada": todos apagados a la vez.', '');
  for (const fd of ['extrema', 'varios']) for (const mode of ['ui', 'hilo']) {
    const b = res(id5(fd, mode));
    if (!b) continue;
    out.push(`### ${fd}, ${mode}`, '', '| Apagado | fps | perdidos | GPU media | GPU p95 | CPU del cuadro | llamadas | otras sup. |', '|---|---|---|---|---|---|---|---|');
    for (const d of ['', ...T5OFF, T5ALL]) {
      const id = id5(fd, mode, d);
      const r = res(id);
      const name = d === '' ? '(nada apagado)' : d === T5ALL ? 'nada (todos)' : d;
      if (!r) { out.push(`| ${name} | (sin correr) |||||||`); continue; }
      if (r.crash) { out.push(`| ${name} | se cerró: ${r.crash} |||||||`); continue; }
      const c = r.c4 || {};
      out.push(`| ${name} | ${f(fps5(r, mode))}${d ? dl(fps5(r, mode), fps5(b, mode)) : ''} | ${f(drop5(r, mode))}% | ${f(r.gpuMean, 2)}${d ? dl(r.gpuMean, b.gpuMean, 2) : ''} | ${r.gpu ? f(r.gpu[1], 2) : '—'} | ${f(cpu5(r, mode), 2)}${d ? dl(cpu5(r, mode), cpu5(b, mode), 2) : ''} | ${f(c.calls)} | ${f(c.otherSurf)} |`);
    }
    out.push('');
  }
  // 3. trazas
  out.push('## 3. Trazas (Toda extrema a 60 Hz)', '');
  for (const mode of ['hilo', 'ui']) {
    const id = id5('extrema', mode, '', true);
    if (!S.jobs[id]) continue;
    out.push(`- \`${id}\`: \`${id}.atrace.txt\` (resumen por hilo en \`${id}.summary.txt\`; trabajando y esperando por sección en \`${id}.estados.txt\`) y \`${id}.pftrace\` (para ui.perfetto.dev).`);
  }
  writeFileSync(new URL('resumen-5.md', DIR), out.join('\n'));
  log('resumen en', new URL('resumen-5.md', DIR).pathname);
}

// ---------- sexta prueba: recortes con máscara y capas antes del cuadro (docs/tecnologia.md, "Sexta prueba de rendimiento") ----------
// Sobre inc, sin y con el hilo propio: cada opción (mclip, cardsh, prelayer) y las tres juntas (six) en Toda extrema y
// Varios; los Ejemplos y Mezclada para ver que no empeoren; dos trazas; y los barridos si Toda extrema llega a 60 fps.
const T6OPT = { ui: 'base4,cpp,inc', hilo: 'base4,cpp,inc,thread' };
const T6VAR = ['', 'mclip', 'cardsh', 'prelayer', 'six'];
const id6 = (f, mode, v = '', trace = false) => `t6-${f}-${mode}${v ? '-' + v : ''}${trace ? '-traza' : ''}`;
const o6 = (mode, v) => (v ? T6OPT[mode].replace('inc', `inc,${v}`) : T6OPT[mode]);
const m6 = (f, mode, v = '', { trace = false, ft = false } = {}) => {
  const id = id6(f, mode, v, trace);
  const o = { ...NEW, hz: 60, opt: o6(mode, v), fling: 10 };
  if (ft) o.ft = 1;
  if (trace) o.trace = new URL(id, DIR).pathname.replace(/^\/([A-Z]:)/, '$1');
  return measure(id, f, 'C', SECS, o);
};
// Una corrida de verificación (bench3.mjs con cmd=check); devuelve el JSON entero.
async function checkRun(file, extra, limitS) {
  await ensureDevice();
  prepare();
  const args = ['--experimental-websocket', new URL('tools/t3/bench3.mjs', ROOT).pathname.replace(/^\/([A-Z]:)/, '$1'), 'check', 'C', '0', file.pathname.replace(/^\/([A-Z]:)/, '$1'),
    `pkg=${NEW.pkg}`, `scheme=${NEW.scheme}`, 'cmd=check', 'fling=0', `limit=${limitS}`, ...(extra.some((x) => x.startsWith('watch=')) ? [] : ['watch=300']), ...extra];
  await new Promise((r) => {
    const p = spawn('node', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const t = setTimeout(() => { log('  (corte por tiempo)'); p.kill(); }, (limitS + 120) * 1000);
    p.stdout.on('data', (d) => appendFileSync(LOG, d.toString().split('\n').filter(Boolean).map((l) => '    ' + l).join('\n') + '\n'));
    p.stderr.on('data', (d) => appendFileSync(LOG, '    ERR ' + d.toString()));
    p.on('exit', () => { clearTimeout(t); r(); });
  });
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return { crash: 'sin archivo' }; }
}
// 0. la verificación: la cuenta en C++ y el reordenamiento (como siempre), y después la imagen con y sin cada opción,
//    una corrida por feed y por modo, cada una con la app recién abierta (todas juntas se quedaban sin memoria). Las
//    imágenes quedan en el teléfono y se bajan a results/t6/imagenes.
const PHONE_IMG = '/sdcard/Android/data/com.soulnet.spike3/files/t6';
async function check6(id) {
  const j = S.jobs[id];
  if (j && j.status === 'done') return j.res;
  log(`▶ ${id} (la cuenta en C++, el reordenamiento y la imagen con y sin cada opción)`);
  await ensureDevice();
  sh('rm', '-rf', PHONE_IMG);
  const short = {};
  const r0 = await checkRun(new URL(`${id}.json`, DIR), [], 900);
  for (const c of r0.checks || []) short[c.what] = { ok: c.ok, bad: c.bad, maxDiff: c.maxDiff, n: c.checks || (c.results || []).length };
  for (const w of ['cuenta', 'reordenar']) if (!short[w]) short[w] = { ok: false, msg: r0.crash ? `no llegó: ${String(r0.crash).slice(0, 120)}` : 'no llegó' };
  const img = [];
  const miss = [];
  for (const mode of ['ui', 'thread']) for (const f of ['mezclada', 'extrema', 'varios']) {
    const r = await checkRun(new URL(`${id}-imagen-${f}-${mode}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, `imodes=${mode}`], 1200);
    const c = (r.checks || []).find((x) => x.what === 'imagen');
    if (!c) { miss.push(`${f} ${mode}: ${r.crash ? String(r.crash).slice(0, 80) : 'no llegó'}`); continue; }
    for (const x of c.results.filter((y) => y.opt !== 'inc')) img.push({ feed: x.feed, mode: x.mode, opt: x.opt, at: x.at, ok: x.ok, diff: x.diff, over1: x.over1, over8: x.over8, over8Pct: x.over8Pct, maxDelta: x.maxDelta, maxOut: x.maxOut, nestPct: x.nestPct, sameLevels: x.sameLevels, levels: x.snap && x.snap.settled ? x.snap.settled.levels : null, callsA: x.callsA, callsB: x.callsB });
    log(`  imagen ${f} ${mode}: ${c.ok ? 'ok' : `FALLA (${c.bad})`}`);
  }
  short.imagen = { ok: !miss.length && img.length > 0 && img.every((x) => x.ok), bad: img.filter((x) => !x.ok).length, n: img.length, ...(miss.length ? { faltan: miss } : {}) };
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  adb(['pull', `${PHONE_IMG}/.`, imgDir.pathname.replace(/^\/([A-Z]:)/, '$1')], 600000);
  S.jobs[id] = { status: 'done', res: short, img, at: stamp() };
  if (!S.order.includes(id)) S.order.push(id);
  save();
  log(`■ ${id}: ${JSON.stringify(short)}`);
  return short;
}
const ok6 = (c) => c && ['cuenta', 'reordenar', 'imagen'].every((w) => c[w] && c[w].ok);
// Toda extrema con los tres, sin el hilo propio, a 60 fps con menos del 5 % de cuadros perdidos
const pass6 = (r) => !!r && !r.crash && r.ui >= 59.5 && r.drop < 5;
function report6() {
  const f = (x, d = 1) => (x == null ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const dl = (x, b, d = 1) => (x == null || b == null ? '' : ` (${x - b >= 0 ? '+' : ''}${(x - b).toFixed(d)})`);
  const res = (id) => (S.jobs[id] || {}).res;
  const out = ['# Sexta prueba: recortes con máscara y capas antes del cuadro (resultados)', '',
    'A 60 Hz, sobre `inc`, sin el hilo propio (**ui**) y con él (**hilo**). fps: con el hilo propio, los de la pantalla; sin él, los de la app. GPU: el cuadro (slot 0), en ms. CPU del cuadro (medias, ms): sin el hilo propio, grabar en el hilo de UI + reproducir en `renderToCanvas`; con él, vértices y tandas + dibujar + swap en `sn.render`. `six`: las tres opciones juntas.', ''];
  // 0. verificación
  const cj = S.jobs['t6-check'];
  out.push('## 0. Verificación', '', '```', JSON.stringify(cj ? cj.res : null), '```', '');
  if (cj && cj.img) {
    out.push('Imagen, con `inc` contra `inc` + cada opción, y `mclip+prelayer` contra `inc` + `mclip` (mismo tiempo y scroll). `mclip+prelayer` aprueba si fuera de las capas anidadas ningún píxel difiere en más de 1 nivel y adentro en más de 2; las demás (`mclip`, `cardsh` y `prelayer` sin `mclip`), si como mucho el 0,5 % de los píxeles difiere en más de 8. "Capas anidadas": los rectángulos en pantalla de las capas que tienen otra capa adentro. "Niveles": la resolución de cada post que se ve (0 es la completa) en las dos capturas. Las imágenes están en `imagenes/` (`<feed>-<modo>-<lugar>-inc.png`, `-<opción>.png` y `-<opción>-dif.png`: en rojo lo que difiere en más de 8 niveles, en amarillo de 2 a 8, en azul 1 y en verde oscuro las capas anidadas).', '');
    out.push('| Feed | Modo | Lugar | Opción | Aprueba | Píxeles distintos | > 1 nivel | > 8 niveles | Mayor diferencia | Mayor fuera de las anidadas | Área de las anidadas | Mismos niveles | Llamadas (inc → opción) |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const x of cj.img) out.push(`| ${x.feed} | ${x.mode} | ${Math.round(x.at * 100)} % | ${x.opt} | ${x.ok ? 'sí' : '**no**'} | ${f(x.diff, 0)} | ${f(x.over1, 0)} | ${f(x.over8, 0)} (${f(x.over8Pct, 3)} %) | ${f(x.maxDelta, 0)} | ${f(x.maxOut, 0)} | ${f(x.nestPct, 1)} % | ${x.sameLevels ? 'sí' : `no ${JSON.stringify(x.levels)}`} | ${f(x.callsA, 0)} → ${f(x.callsB, 0)} |`);
    out.push('');
  }
  const ran = S.order.filter((id) => id.startsWith('t6-') && id !== 't6-check').map(res).filter((r) => r && r.bat);
  if (ran.length) {
    const lv = ran.map((r) => r.bat[0]).filter((x) => x != null);
    const temps = ran.map((r) => r.temp).filter((x) => x != null);
    out.push('## Condiciones', '', `${ran.length} corridas; batería entre ${Math.min(...lv)} y ${Math.max(...lv)} %, ${ran.filter((r) => r.bat[1]).length} con el cargador conectado; temperatura de la batería al terminar entre ${f(Math.min(...temps))} y ${f(Math.max(...temps))} °C.`, '');
  }
  // 1. cada cambio
  out.push('## 1. Cada cambio', '', 'Entre paréntesis, la diferencia con `inc` solo (la primera fila de cada tabla).', '');
  for (const fd of ['extrema', 'varios']) for (const mode of ['ui', 'hilo']) {
    const b = res(id6(fd, mode));
    out.push(`### ${fd}, ${mode}`, '', '| Opción | fps | perdidos | GPU media | GPU p95 | CPU del cuadro | llamadas | otras sup. |', '|---|---|---|---|---|---|---|---|');
    for (const v of T6VAR) {
      const r = res(id6(fd, mode, v));
      const name = v || 'inc';
      if (!r) { out.push(`| ${name} | (sin correr) |||||||`); continue; }
      if (r.crash) { out.push(`| ${name} | se cerró: ${r.crash} |||||||`); continue; }
      const c = r.c4 || {};
      out.push(`| ${name} | ${f(fps5(r, mode))}${v && b ? dl(fps5(r, mode), fps5(b, mode)) : ''} | ${f(drop5(r, mode))}% | ${f(r.gpuMean, 2)}${v && b ? dl(r.gpuMean, b.gpuMean, 2) : ''} | ${r.gpu ? f(r.gpu[1], 2) : '—'} | ${f(cpu5(r, mode), 2)}${v && b ? dl(cpu5(r, mode), cpu5(b, mode), 2) : ''} | ${f(c.calls)} | ${f(c.otherSurf)} |`);
    }
    out.push('');
  }
  // lo que se cuenta
  const RC = ['tarjetaGeo', 'tarjetaShader', 'formaGeo', 'formaMascara', 'letrasCapa', 'letrasMascara', 'fondo'];
  const DC = ['sinRecorte', 'tarjetaGeo', 'tarjetaShader', 'formaGeo', 'mascara', 'letrasCapa', 'fondo'];
  const WHY = ['sinPrelayer', 'noEntro', 'anidadaEnLasDosPaginas', 'mismaPagina', 'sinPagina'];
  const rows = [];
  for (const fd of ['extrema', 'varios']) for (const mode of ['ui', 'hilo']) for (const v of T6VAR) rows.push([`${fd} ${mode} ${v || 'inc'}`, res(id6(fd, mode, v))]);
  for (const fd of ['samples', 'mezclada']) for (const v of ['', 'six']) rows.push([`${fd} ui ${v || 'inc'}`, res(id6(fd, 'ui', v))]);
  const okRows = rows.filter(([, r]) => r && !r.crash && r.c4);
  out.push('## Recortes por tipo (por cuadro)', '', `| Corrida | ${RC.join(' | ')} |`, `|---|${RC.map(() => '---').join('|')}|`);
  for (const [n, r] of okRows) { const x = r.c4.recortes || {}; out.push(`| ${n} | ${RC.map((k) => f(x[k], 2)).join(' | ')} |`); }
  out.push('', '## Tandas según el recorte puesto (ms de `sn.dibujar` por cuadro)', '', 'Valen con el hilo propio; sin él, miden lo que tarda grabarlas.', '', `| Corrida | ${DC.join(' | ')} |`, `|---|${DC.map(() => '---').join('|')}|`);
  for (const [n, r] of okRows) { const x = r.c4.tandasMs || {}; out.push(`| ${n} | ${DC.map((k) => f(x[k], 3)).join(' | ')} |`); }
  out.push('', '## Capas según cómo terminaron (por cuadro)', '', '"Mandadas antes": veces que se mandó una página de capas a la GPU en medio de la pasada, antes de armar una capa que la lee (capas anidadas).', '', `| Corrida | por vértice | antes del cuadro | saveLayer | ${WHY.map((w) => `saveLayer: ${w}`).join(' | ')} | área de la página | ms de la pasada de antes | mandadas antes |`, `|---|---|---|---|${WHY.map(() => '---').join('|')}|---|---|---|`);
  for (const [n, r] of okRows) { const x = r.c4.capas || {}; const w = x.porQue || {}; out.push(`| ${n} | ${f(x.porVertice, 2)} | ${f(x.antes, 2)} | ${f(x.saveLayer, 2)} | ${WHY.map((k) => f(w[k], 2)).join(' | ')} | ${f(x.areaPagina, 3)} | ${f(x.msAntes, 3)} | ${f(x.mandadasAntes, 2)} |`); }
  out.push('');
  // 2. que no empeore
  out.push('## 2. Que no empeore lo que ya anda (sin el hilo propio)', '', '| Feed | Opción | fps | perdidos | GPU media | GPU p95 | CPU del cuadro |', '|---|---|---|---|---|---|---|');
  for (const fd of ['samples', 'mezclada']) for (const v of ['', 'six']) {
    const r = res(id6(fd, 'ui', v));
    const b = res(id6(fd, 'ui'));
    if (!r) { out.push(`| ${fd} | ${v || 'inc'} | (sin correr) |||||`); continue; }
    if (r.crash) { out.push(`| ${fd} | ${v || 'inc'} | se cerró: ${r.crash} |||||`); continue; }
    out.push(`| ${fd} | ${v || 'inc'} | ${f(r.ui)}${v && b ? dl(r.ui, b.ui) : ''} | ${f(r.drop)}% | ${f(r.gpuMean, 2)} | ${r.gpu ? f(r.gpu[1], 2) : '—'} | ${f(cpu5(r, 'ui'), 2)} |`);
  }
  out.push('');
  const vft = res(id6('varios', 'ui', 'six'));
  if (vft) out.push('### FrameTimeline (Varios, los tres, sin el hilo propio)', '', `App: ${f(vft.ui)} fps (${f(vft.drop)} % perdidos); pantalla consultando cada 0,3 s: ${f(vft.sf)} fps (${f(vft.sfDrop)} %); FrameTimeline (${vft.ft && vft.ft.secs ? `${vft.ft.secs} s desde los 3 s` : '—'}): ${vft.ft ? `${f(vft.ft.fps)} fps (${f(vft.ft.lostPct)} % perdidos), ${vft.ft.frames} cuadros presentados, ${vft.ft.dropped} descartados, ${vft.ft.appMissed} con la app tarde` : '—'}.`, '');
  // 3. trazas
  out.push('## 3. Trazas (Toda extrema, los tres)', '');
  for (const mode of ['hilo', 'ui']) {
    const id = id6('extrema', mode, 'six', true);
    if (!S.jobs[id]) continue;
    out.push(`- \`${id}\`: \`${id}.atrace.txt\` (resumen por hilo en \`${id}.summary.txt\`; trabajando y esperando por sección en \`${id}.estados.txt\`) y \`${id}.pftrace\` (para ui.perfetto.dev).`);
  }
  out.push('');
  // aprueba / barridos
  const ex = res(id6('extrema', 'ui', 'six'));
  const mz = res(id6('mezclada', 'ui', 'six'));
  out.push('## Criterio', '', `Toda extrema (los tres, sin el hilo propio): ${ex && !ex.crash ? `${f(ex.ui)} fps, ${f(ex.drop)} % perdidos` : '—'}; Mezclada: ${mz && !mz.crash ? `${f(mz.ui)} fps, ${f(mz.drop)} % perdidos` : '—'}. Verificación: ${ok6(cj && cj.res) ? 'aprobada' : 'no aprobada'}.`, '');
  out.push('## 4. Barridos (los tres, sin el hilo propio)', '', S.limits6 ? '```\n' + JSON.stringify(S.limits6, null, 1) + '\n```' : pass6(ex) ? '(pendientes)' : 'Salteados: Toda extrema no llegó a 60 fps con menos del 5 % de cuadros perdidos.');
  writeFileSync(new URL('resumen-6.md', DIR), out.join('\n'));
  log('resumen en', new URL('resumen-6.md', DIR).pathname);
}

// ---------- séptima prueba ("Renderer propio para el cuadro") ----------
// La línea de base: el cuadro de Skia con inc, mclip y prelayer, sin cardsh y sin el hilo propio. La base del renderer
// propio (vk: siempre con el hilo propio y mclip) y cada parte de la GPU sobre ella; vall: todas juntas.
const SK7 = 'base4,cpp,inc,mclip,prelayer';
const VK7 = 'base4,cpp,inc,mclip,thread,vk';
const PARTS7 = [['vtile', 'las capas en el mosaico'], ['vdepth', 'no pintar lo tapado'], ['vlow', 'lo desenfocado a baja resolución'], ['vsoft', 'el desenfoque de la transformación en el shader'], ['vastc', 'texturas comprimidas (ASTC)']];
// (todas juntas, sin las texturas comprimidas: no aprobaron la verificación de la imagen; se miden solas en el paso 3)
const ALL7 = `${VK7},${PARTS7.map((x) => x[0]).filter((x) => x !== 'vastc').join(',')}`;
const opt7 = (name) => (name === 'skia' ? SK7 : name === 'vk' ? VK7 : name === 'vall' ? ALL7 : `${VK7},${name}`);
const id7 = (f, hz, name, trace = false) => `t7-${f}-${hz}-${name}${trace ? '-traza' : ''}`;
const m7 = (f, hz, name, { trace = false, ft = false } = {}) => {
  const id = id7(f, hz, name, trace);
  const o = { ...NEW, hz, opt: opt7(name), fling: 10 };
  if (ft) o.ft = 1;
  if (trace) o.trace = new URL(id, DIR).pathname.replace(/^\/([A-Z]:)/, '$1');
  return measure(id, f, 'C', SECS, o);
};
const PHONE_IMG7 = '/sdcard/Android/data/com.soulnet.spike3/files/t7';
// 0. la verificación: la cuenta en C++ (como siempre); el error de la página de capas (la feed `capas`, Skia con inc y
//    mclip contra prelayer, corregido y con el error); y la imagen del renderer propio (la base, cada parte y todas
//    juntas) contra la del cuadro de Skia, en Mezclada, Toda extrema y Varios, una corrida por feed con la app recién abierta
async function check7(id) {
  const j = S.jobs[id];
  if (j && j.status === 'done') return j.res;
  log(`▶ ${id} (la cuenta, el error de la página de capas y la imagen del renderer propio contra la de Skia)`);
  await ensureDevice();
  sh('rm', '-rf', PHONE_IMG7);
  const short = {};
  const r0 = await checkRun(new URL(`${id}.json`, DIR), ['only=cuenta'], 900);
  for (const c of r0.checks || []) short[c.what] = { ok: c.ok, bad: c.bad, maxDiff: c.maxDiff, n: c.checks || (c.results || []).length };
  if (!short.cuenta) short.cuenta = { ok: false, msg: r0.crash ? `no llegó: ${String(r0.crash).slice(0, 120)}` : 'no llegó' };
  const img = [];
  const miss = [];
  const runs = [['capas', 'base4,cpp,inc,mclip', 'prelayer,prelayer:lbug'], ...['mezclada', 'extrema', 'varios'].map((f) => [f, SK7, 'vk,vk.vtile,vk.vdepth,vk.vlow,vk.vsoft,vk.vastc,vall'])];
  for (const [f, base, iopts] of runs) {
    const r = await checkRun(new URL(`${id}-imagen-${f}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${base}`, `iopts=${iopts}`, `dir=${PHONE_IMG7}`], 1800);
    const c = (r.checks || []).find((x) => x.what === 'imagen');
    if (!c) { miss.push(`${f}: ${r.crash ? String(r.crash).slice(0, 80) : 'no llegó'}`); continue; }
    for (const x of c.results.filter((y) => y.opt !== 'inc')) {
      const b = x.b || {};
      img.push({ feed: x.feed, opt: x.opt, at: x.at, ok: x.ok, diff: x.diff, over8Pct: x.over8Pct, maxDelta: x.maxDelta, blurPct: x.blurPct, blurMean: x.blurMean, blurOver8Pct: x.blurOver8Pct, over8NoBlurPct: x.over8NoBlurPct,
        vs: b.vs || null, calls: [x.callsA, x.callsB], vkCnt: b.vk ? { calls: b.calls, ind: b.ind, passes: b.passes, capas: [b.lVert, b.lPre, b.lTile], noEntran: b.lNoFit, paginas: b.pages, low: b.low, fondo: [b.live, b.steps, b.ana], occl: b.occl } : null, sameLevels: x.sameLevels });
    }
    log(`  imagen ${f}: ${c.ok ? 'ok' : `FALLA (${c.bad})`}${c.badAstc ? ` (ASTC: ${c.badAstc} distintas)` : ''}`);
  }
  // (el error de la página de capas no cuenta para aprobar: se anota si aparece; lo que tiene que aprobar es la corrección.
  //  Las texturas comprimidas tampoco: si se ven distintas no se usan ("Cómo leerlo"); se anotan aparte)
  const gate = img.filter((x) => !x.opt.includes('lbug') && !x.opt.includes('vastc'));
  short.astc = { ok: img.filter((x) => x.opt.includes('vastc')).every((x) => x.ok), bad: img.filter((x) => x.opt.includes('vastc') && !x.ok).length };
  short.imagen = { ok: !miss.length && gate.length > 0 && gate.every((x) => x.ok), bad: gate.filter((x) => !x.ok).length, n: gate.length, ...(miss.length ? { faltan: miss } : {}) };
  const lb = img.filter((x) => x.opt.includes('lbug'));
  short.paginaDeCapas = { conError: lb.map((x) => [x.at, x.over8Pct, x.maxDelta]), corregido: img.filter((x) => x.feed === 'capas' && !x.opt.includes('lbug')).map((x) => [x.at, x.over8Pct, x.maxDelta, x.ok]) };
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  adb(['pull', `${PHONE_IMG7}/.`, imgDir.pathname.replace(/^\/([A-Z]:)/, '$1')], 900000);
  S.jobs[id] = { status: 'done', res: short, img, at: stamp() };
  if (!S.order.includes(id)) S.order.push(id);
  save();
  log(`■ ${id}: ${JSON.stringify(short)}`);
  return short;
}
const ok7 = (c) => c && ['cuenta', 'imagen'].every((w) => c[w] && c[w].ok);
// fps de la pantalla (con el hilo propio) o de la app (Skia sin el hilo propio)
const fps7 = (r, name) => (!r || r.crash ? null : name !== 'skia' && r.sf != null ? r.sf : r.ui);
const drop7 = (r, name) => (!r || r.crash ? null : name !== 'skia' && r.sfDrop != null ? r.sfDrop : r.drop);
// la CPU del cuadro (medias): Skia sin el hilo propio, grabar + reproducir; el renderer propio, el cuadro entero en sn.render
const cpu7 = (r, name) => (!r || r.crash ? null : name === 'skia' ? cpu5(r, 'ui') : r.frameMs ? r.frameMs[1] : null);
// la GPU por cuadro (media y p95): Skia, el slot 0; el renderer propio, sus consultas de tiempo
const gpu7 = (r, name) => (!r || r.crash ? [null, null] : name === 'skia' ? [r.gpuMean, r.gpu ? r.gpu[1] : null] : r.vk ? [r.vk.gpu[1], r.vk.gpu[2]] : [null, null]);
const pass7 = (r, name) => { const f = fps7(r, name); const d = drop7(r, name); return f != null && f >= 119 && d < 5; };
function report7() {
  const f = (x, d = 1) => (x == null ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const dl = (x, b, d = 1) => (x == null || b == null ? '' : ` (${x - b >= 0 ? '+' : ''}${(x - b).toFixed(d)})`);
  const res = (id) => (S.jobs[id] || {}).res;
  const out = ['# Séptima prueba: renderer propio para el cuadro (resultados)', '',
    'fps: con el hilo propio (el renderer propio), los de la pantalla; Skia, sin el hilo propio, los de la app. GPU (ms por cuadro): Skia, el slot 0 de las consultas de OpenGL; el renderer propio, las consultas de tiempo de Vulkan (de la primera a la última pasada). CPU (media, ms): Skia, grabar en el hilo de UI + reproducir; el renderer propio, el cuadro entero en `sn.render`.', ''];
  const cj = S.jobs['t7-check'];
  out.push('## 0. Verificación', '', '```', JSON.stringify(cj ? cj.res : null), '```', '');
  if (cj && cj.img) {
    out.push('| Feed | Lugar | Opción | Aprueba | > 8 niveles | fuera de lo desenfocado | zonas desenfocadas | media ahí | mayor diferencia | shader de vértices (máx. rel.) | llamadas (Skia → propio) |', '|---|---|---|---|---|---|---|---|---|---|---|');
    for (const x of cj.img) out.push(`| ${x.feed} | ${Math.round(x.at * 100)} % | ${x.opt} | ${x.ok ? 'sí' : '**no**'} | ${f(x.over8Pct, 3)} % | ${f(x.over8NoBlurPct, 3)} % | ${f(x.blurPct, 1)} % | ${f(x.blurMean, 2)} | ${f(x.maxDelta, 0)} | ${x.vs ? `${x.vs.ok ? 'ok' : '**no**'} ${x.vs.maxRel != null ? x.vs.maxRel.toExponential(1) : ''} (${x.vs.verts} vért.)` : '—'} | ${f(x.calls[0], 0)} → ${f(x.calls[1], 0)} |`);
    out.push('');
  }
  const ran = S.order.filter((id) => id.startsWith('t7-') && id !== 't7-check').map(res).filter((r) => r && r.bat);
  if (ran.length) {
    const lv = ran.map((r) => r.bat[0]).filter((x) => x != null);
    const temps = ran.map((r) => r.temp).filter((x) => x != null);
    out.push('## Condiciones', '', `${ran.length} corridas; batería entre ${Math.min(...lv)} y ${Math.max(...lv)} %, ${ran.filter((r) => r.bat[1]).length} con el cargador conectado; temperatura de la batería al terminar entre ${f(Math.min(...temps))} y ${f(Math.max(...temps))} °C.`, '');
  }
  const row = (name, r, b) => {
    if (!r) return `| ${name} | (sin correr) |||||||||`;
    if (r.crash) return `| ${name} | se cerró: ${r.crash} |||||||||`;
    const g = gpu7(r, name.split(' ')[0]);
    const gb = b ? gpu7(b, b.vk ? 'vk' : 'skia') : [null, null];
    const v = r.vk || {};
    const nm = name.split(' ')[0];
    return `| ${name} | ${f(fps7(r, nm))}${b ? dl(fps7(r, nm), fps7(b, b.vk ? 'vk' : 'skia')) : ''} | ${f(drop7(r, nm))} % | ${f(g[0], 2)}${b ? dl(g[0], gb[0], 2) : ''} | ${f(g[1], 2)} | ${f(cpu7(r, nm), 2)} | ${f(v.calls ?? (r.c4 || {}).calls)} | ${f(v.passes)} | ${r.vkInfo ? f(r.vkInfo.a8MB + r.vkInfo.rgbaMB + r.vkInfo.astcMB, 0) : '—'} |`;
  };
  const head = '| Corrida | fps | perdidos | GPU media | GPU p95 | CPU | llamadas | pasadas | atlas (MB) |\n|---|---|---|---|---|---|---|---|---|';
  out.push('## 1 y 2. Línea de base (Skia) y base del renderer propio', '', 'Entre paréntesis, la diferencia con Skia.', '');
  for (const hz of [60, 120]) {
    out.push(`### ${hz} Hz`, '', head);
    for (const fd of ['mezclada', 'extrema', 'varios']) {
      const b = res(id7(fd, hz, 'skia'));
      out.push(row(`skia ${fd}`, b), row(`vk ${fd}`, res(id7(fd, hz, 'vk')), b));
    }
    out.push('');
  }
  out.push('## 3. Cada parte de la GPU (120 Hz)', '', 'Entre paréntesis, la diferencia con la base del renderer propio.', '');
  for (const fd of ['extrema', 'varios']) {
    const b = res(id7(fd, 120, 'vk'));
    out.push(`### ${fd}`, '', head, row('vk', b));
    for (const [p] of PARTS7) out.push(row(`${p}`, res(id7(fd, 120, p)), b));
    out.push(row('vall', res(id7(fd, 120, 'vall')), b), '');
  }
  out.push('## 4. Todas juntas', '', head);
  for (const hz of [60, 120]) for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) out.push(row(`vall ${fd} ${hz} Hz`, res(id7(fd, hz, 'vall'))));
  out.push('');
  // la GPU por pasada y la CPU por paso
  const PN = ['subida', 'suave', 'baja', 'capas', 'principal'];
  const CN = ['nodos', 'grabar', 'enviar', 'presentar'];
  const vkRows = S.order.filter((id) => id.startsWith('t7-') && id !== 't7-check').map((id) => [id.slice(3), res(id)]).filter(([, r]) => r && r.vk);
  out.push('## GPU por pasada (media, ms) y CPU del hilo de render por paso (media, ms)', '', `| Corrida | GPU | ${PN.join(' | ')} | ${CN.join(' | ')} | subir (cola) | llamadas | indirectos | nodos subidos | capas (vért./antes/mosaico) | tramos baja | Fondo (vivo/pasos/fórmula/rehechos) | oclusión % |`, `|---|---|${PN.map(() => '---').join('|')}|${CN.map(() => '---').join('|')}|---|---|---|---|---|---|---|---|`);
  for (const [n, r] of vkRows) {
    const v = r.vk;
    out.push(`| ${n} | ${f(v.gpu[1], 2)} | ${PN.map((k) => f(v.pasadas[k] ? v.pasadas[k][1] : null, 2)).join(' | ')} | ${CN.map((k) => f(v.cpu[k] ? v.cpu[k][1] : null, 2)).join(' | ')} | ${r.upMs ? f(r.upMs[1], 2) : '—'} | ${f(v.calls)} | ${f(v.ind)} | ${f(v.nodes, 0)} | ${v.capas.map((x) => f(x, 2)).join(' / ')} | ${f(v.low, 2)} | ${v.fondo.map((x) => f(x, 2)).join(' / ')} | ${f(v.occl, 0)} |`);
  }
  out.push('', '## Memoria del atlas y compresión', '', '| Corrida | a8 (MB) | color (MB) | ASTC (MB) | capas a8 / color / ASTC (usadas) | compresión (ms por MB) | bloques comprimidos |', '|---|---|---|---|---|---|---|');
  for (const [n, r] of vkRows) { const i = r.vkInfo; if (!i) continue; out.push(`| ${n} | ${f(i.a8MB, 0)} | ${f(i.rgbaMB, 0)} | ${f(i.astcMB, 0)} | ${i.a8Used}/${i.a8Layers} · ${i.rgbaUsed}/${i.rgbaLayers} · ${i.astcUsed}/${i.astcLayers} | ${f(i.astcMsPerMB, 2)} | ${i.astcJobs} |`); }
  out.push('');
  out.push('## 5. Trazas (todas juntas, Toda extrema a 120 Hz)', '');
  const tid = id7('extrema', 120, 'vall', true);
  if (S.jobs[tid]) out.push(`- \`${tid}\`: \`${tid}.atrace.txt\` (resumen por hilo en \`${tid}.summary.txt\`; trabajando y esperando por sección en \`${tid}.estados.txt\`) y \`${tid}.pftrace\`.`, '');
  const ex = res(id7('extrema', 120, 'vall'));
  const mz = res(id7('mezclada', 120, 'vall'));
  out.push('## Criterio', '', `A 120 Hz con todas juntas: Mezclada ${mz && !mz.crash ? `${f(fps7(mz, 'vall'))} fps, ${f(drop7(mz, 'vall'))} % perdidos` : '—'}; Toda extrema ${ex && !ex.crash ? `${f(fps7(ex, 'vall'))} fps, ${f(drop7(ex, 'vall'))} % perdidos` : '—'}. Verificación: ${ok7(cj && cj.res) ? 'aprobada' : 'no aprobada'}. ${pass7(mz, 'vall') && pass7(ex, 'vall') && ok7(cj && cj.res) ? '**Aprueba.**' : '**No aprueba.**'}`, '');
  out.push('## 6. Barridos (todas juntas)', '', S.limits7 ? '```\n' + JSON.stringify(S.limits7, null, 1) + '\n```' : '(pendientes)');
  writeFileSync(new URL('resumen-7.md', DIR), out.join('\n'));
  log('resumen en', new URL('resumen-7.md', DIR).pathname);
}

// ---------- prueba rápida: por qué cuesta la GPU del renderer propio (docs/tecnologia.md) ----------
// Toda extrema y Varios a 60 Hz, 10 s por corrida (sin lanzamientos, como los interruptores de la séptima prueba), Skia y
// el renderer propio intercalados. vhue: el tono armado en el shader de vértices; vhueb: armado en el hilo de render y
// leído del buffer de nodos; vcard: la tarjeta solo donde hace falta; juntos: la forma más rápida de vhue con vcard;
// todo: juntos con vlow. Las corridas de conteo (vkd8192) cuentan los píxeles por variante y no se cronometran.
const Q7SECS = 10;
const FEEDS7Q = ['extrema', 'varios'];
const opt7q = (name) => (name === 'skia' ? SK7 : name === 'vk' ? VK7 : `${VK7},${name.split('.').join(',')}`);
const id7q = (f, name, k = '') => `q7-${f}-${name}${k ? `-${k}` : ''}`;
const m7q = (f, name, { cnt = false, k = '' } = {}) => measure(id7q(f, name, cnt ? 'conteo' : k), f, 'C', Q7SECS, { ...NEW, hz: 60, opt: opt7q(name), fling: 0, ...(cnt ? { dbg: 'vkd8192' } : {}) });
const PHONE_IMG7Q = '/sdcard/Android/data/com.soulnet.spike3/files/t7q';
// (todo lo que se puede llegar a medir: vcardg solo se mide si el paso 1 lo pide, pero se verifica igual)
const Q7OPTS = ['vk', 'vk.vhue', 'vk.vhueb', 'vk.vcard', 'vk.vcardg', ...['vhue', 'vhueb'].flatMap((h) => ['vcard', 'vcardg'].flatMap((c) => [`vk.${h}.${c}`, `vk.${h}.${c}.vlow`]))];
// la verificación: la imagen del renderer propio con cada opción contra la del cuadro de Skia (inc, mclip y prelayer), en
// Mezclada, Toda extrema y Varios a 10 %, 45 % y 80 % del scroll, con la cuenta del shader de vértices en cada captura
async function check7q(id) {
  const j = S.jobs[id];
  if (j && j.status === 'done') return j.res;
  log(`▶ ${id} (la imagen del renderer propio con vhue, vhueb y vcard contra la de Skia)`);
  await ensureDevice();
  sh('rm', '-rf', PHONE_IMG7Q);
  const img = [];
  const miss = [];
  for (const f of ['mezclada', 'extrema', 'varios']) {
    const r = await checkRun(new URL(`${id}-imagen-${f}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${SK7}`, `iopts=${Q7OPTS.join(',')}`, `dir=${PHONE_IMG7Q}`], 3600);
    const c = (r.checks || []).find((x) => x.what === 'imagen');
    if (!c) { miss.push(`${f}: ${r.crash ? String(r.crash).slice(0, 80) : 'no llegó'}`); continue; }
    for (const x of c.results.filter((y) => y.opt !== 'inc')) {
      const b = x.b || {};
      img.push({ feed: x.feed, opt: x.opt, at: x.at, ok: x.ok, diff: x.diff, over8Pct: x.over8Pct, maxDelta: x.maxDelta, blurPct: x.blurPct, blurMean: x.blurMean, over8NoBlurPct: x.over8NoBlurPct, vs: b.vs || null, calls: [x.callsA, x.callsB] });
    }
    log(`  imagen ${f}: ${c.ok ? 'ok' : `FALLA (${c.bad})`}`);
  }
  const vsBad = img.filter((x) => x.vs && !x.vs.ok).length;
  const short = { imagen: { ok: !miss.length && img.length > 0 && img.every((x) => x.ok), bad: img.filter((x) => !x.ok).length, n: img.length, ...(miss.length ? { faltan: miss } : {}) }, vs: { ok: vsBad === 0, bad: vsBad } };
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  adb(['pull', `${PHONE_IMG7Q}/.`, imgDir.pathname.replace(/^\/([A-Z]:)/, '$1')], 900000);
  S.jobs[id] = { status: 'done', res: short, img, at: stamp() };
  if (!S.order.includes(id)) S.order.push(id);
  save();
  log(`■ ${id}: ${JSON.stringify(short)}`);
  return short;
}
const ok7q = (c) => c && c.imagen && c.imagen.ok && c.vs && c.vs.ok;
// la clave de una variante del conteo (Pipes::slotOf en SpikeVkCore.h): pasada | tipo << 4 | FEAT << 8
const RCN = ['principal', 'mosaico', 'capas/baja', 'R8', 'principal'];
const PKN = ['posts', 'Fondo', 'Fondo (stencil)', 'stencil', 'oclusión', 'desenfoque', 'mezcla'];
const SRCN = ['sólido', 'a8', 'color', 'capa', 'baja', 'vivo', 'astc', 'aux', 'pasos', 'rect', 'óvalo'];
function slotName(key) {
  const c = key & 15, k = (key >> 4) & 15, f = key >>> 8;
  const src = SRCN.filter((_, i) => f & (1 << i));
  const ex = [f & 2048 ? 'tono' : '', f & 4096 ? 'tarjeta' : '', f & 32768 ? '3 máscaras' : f & 16384 ? '2 máscaras' : f & 8192 ? '1 máscara' : ''].filter(Boolean);
  return { pass: RCN[c] || String(c), kind: PKN[k] || String(k), feat: f, what: [...src, ...ex].join(' + ') || '—', hue: !!(f & 2048), card: !!(f & 4096), masks: f & 32768 ? 3 : f & 16384 ? 2 : f & 8192 ? 1 : 0 };
}
// el conteo de una corrida: por variante, los píxeles por cuadro (en pantallas) de cada clase
function cnt7q(r) {
  const c = r && r.vkInfo && r.vkInfo.cnt;
  if (!c) return null;
  const [W, H] = (r.vkInfo.swap || '1080x2400').split('x').map(Number);
  const scr = W * H;
  const rows = c.slots.filter((s) => s.key !== 4294967295 || true).map((s) => {
    const n = s.key === 4294967295 ? { pass: '?', kind: 'otras', feat: 0, what: '(las que no entraron)', hue: false, card: false, masks: 0 } : slotName(s.key);
    const sum = (pred) => s.cls.reduce((a, v, i) => a + (pred(i) ? v : 0), 0) / scr;
    return { ...n, key: s.key, all: sum(() => true), card0: sum((i) => i & 1), mask0: sum((i) => i & 2), out0: sum((i) => i & 4), cardCalc: sum((i) => i & 8), hueCalc: sum((i) => i & 16), cardOnly0: sum((i) => (i & 1) && !(i & 2)) };
  });
  return { frames: c.frames, fragInv: c.fragInv / scr, rows };
}
function report7q() {
  const f = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const dl = (x, b, d = 2) => (x == null || b == null ? '' : ` (${x - b >= 0 ? '+' : ''}${(x - b).toFixed(d)})`);
  const res = (id) => (S.jobs[id] || {}).res;
  const out = ['# Prueba rápida: por qué cuesta la GPU del renderer propio (resultados)', '',
    'Toda extrema y Varios a 60 Hz, corridas de 10 s sin lanzamientos. fps: Skia, los de la app (sin el hilo propio); el renderer propio, los de la pantalla. GPU (ms por cuadro): Skia, el slot 0 de las consultas de OpenGL; el renderer propio, las consultas de tiempo de Vulkan.', ''];
  const cj = S.jobs['q7-check'];
  out.push('## Verificación', '', '```', JSON.stringify(cj ? cj.res : null), '```', '');
  if (cj && cj.img) {
    out.push('| Feed | Lugar | Opción | Aprueba | > 8 niveles | fuera de lo desenfocado | media en lo desenfocado | mayor diferencia | shader de vértices | llamadas (Skia → propio) |', '|---|---|---|---|---|---|---|---|---|---|');
    for (const x of cj.img) out.push(`| ${x.feed} | ${Math.round(x.at * 100)} % | ${x.opt} | ${x.ok ? 'sí' : '**no**'} | ${f(x.over8Pct, 3)} % | ${f(x.over8NoBlurPct, 3)} % | ${f(x.blurMean, 2)} | ${f(x.maxDelta, 0)} | ${x.vs ? `${x.vs.ok ? 'ok' : '**no**'} ${x.vs.maxRel != null ? x.vs.maxRel.toExponential(1) : ''} (${x.vs.verts} vért.)` : '—'} | ${f(x.calls[0], 0)} → ${f(x.calls[1], 0)} |`);
    out.push('');
  }
  const ran = S.order.filter((id) => id.startsWith('q7-') && id !== 'q7-check').map((id) => [id, res(id)]).filter(([, r]) => r && r.bat);
  if (ran.length) {
    out.push('## Condiciones (cada corrida)', '', '| Corrida | batería antes | cargador | temperatura antes → después |', '|---|---|---|---|');
    for (const [id, r] of ran) out.push(`| ${id.slice(3)} | ${r.bat[0]} % | ${r.bat[1] ? 'sí' : 'no'} | ${r.before ? f(r.before.temp) : '—'} → ${f(r.temp)} °C |`);
    out.push('');
  }
  // 1. el área pintada
  out.push('## 1. El área pintada (pantallas por cuadro)', '', 'Skia: el área de cada caja cortada con la pantalla y con el recorte geométrico puesto (la tarjeta como `clipRRect`, por su rectángulo), en las corridas cronometradas; entre paréntesis, sin cortar (`fillFondo` y `fillPosts`, como hasta ahora). Renderer propio: los píxeles que corre el shader de píxeles, contados en el shader (corridas de conteo), por pasada; no tiene recortes geométricos.', '');
  out.push('| Feed | Skia: capas | Skia: Fondo | Skia: posts | propio: capas | propio: Fondo | propio: posts | posts propio / Skia | ejecuciones del shader de píxeles (pasada principal, estadísticas) | contadas en la principal |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const fd of FEEDS7Q) {
    const sk = ['skia', 'skia-2', 'skia-3'].map((n) => res(id7q(fd, ...n.split('-')))).filter((r) => r && r.fill7);
    const avg = (g) => (sk.length ? sk.reduce((a, r) => a + g(r), 0) / sk.length : null);
    const c = cnt7q(res(id7q(fd, 'vk', 'conteo')));
    const sumW = (pred) => (c ? c.rows.filter(pred).reduce((a, x) => a + x.all, 0) : null);
    const main = (x) => x.pass === 'principal';
    const vF = sumW((x) => main(x) && x.kind.startsWith('Fondo')), vP = sumW((x) => main(x) && x.kind === 'posts'), vL = sumW((x) => x.pass === 'capas/baja');
    const sP = avg((r) => r.fill7.clip[2]);
    out.push(`| ${fd} | ${f(avg((r) => r.fill7.clip[0]), 2)} | ${f(avg((r) => r.fill7.clip[1]), 2)} (${f(avg((r) => r.fill7.raw[0]), 1)}) | ${f(sP, 2)} (${f(avg((r) => r.fill7.raw[1]), 1)}) | ${f(vL, 2)} | ${f(vF, 2)} | ${f(vP, 2)} | ${vP != null && sP ? `${f((100 * vP) / sP, 0)} %` : '—'} | ${c ? f(c.fragInv, 2) : '—'} | ${c ? f(sumW(main), 2) : '—'} |`);
  }
  out.push('', '### Lo que el shader pinta con cobertura 0 o casi 0 (posts, pasada principal y capas)', '', '| Feed | Corrida | posts | con la distancia a la tarjeta | fuera de la tarjeta (cobertura 0) | en una máscara con cobertura 0 | sale transparente (por lo que sea) | con tono |', '|---|---|---|---|---|---|---|---|');
  for (const fd of FEEDS7Q) for (const n of ['vk', 'vcard', 'vcardg']) {
    const c = cnt7q(res(id7q(fd, n, 'conteo')));
    if (!c) { out.push(`| ${fd} | ${n} | (sin correr) |||||| `); continue; }
    const P = c.rows.filter((x) => x.kind === 'posts' && x.pass !== 'R8');
    const s = (k) => P.reduce((a, x) => a + x[k], 0);
    const all = s('all');
    const pc = (v) => `${f(v, 2)} (${f((100 * v) / all, 0)} %)`;
    out.push(`| ${fd} | ${n} | ${f(all, 2)} | ${pc(s('cardCalc'))} | ${pc(s('card0'))} | ${pc(s('mask0'))} | ${pc(s('out0'))} | ${pc(s('hueCalc'))} |`);
  }
  // 2. las variantes
  out.push('', '## 2. Las variantes del shader de píxeles (conteo de la base, pantallas por cuadro)', '', 'Registros: el driver del Adreno 619 no tiene `VK_KHR_pipeline_executable_properties`, y Snapdragon Profiler no está instalado (pide una cuenta de Qualcomm): no hay registros por variante.', '');
  for (const fd of FEEDS7Q) {
    const c = cnt7q(res(id7q(fd, 'vk', 'conteo')));
    if (!c) continue;
    out.push(`### ${fd} (${c.frames} cuadros contados)`, '', '| Pasada | Tipo | Lo que tiene (FEAT) | píxeles | fuera de la tarjeta | máscara en 0 | transparente |', '|---|---|---|---|---|---|---|');
    for (const x of [...c.rows].sort((a, b) => b.all - a.all)) out.push(`| ${x.pass} | ${x.kind} | ${x.what} (${x.feat}) | ${f(x.all, 3)} | ${f(x.card0, 3)} | ${f(x.mask0, 3)} | ${f(x.out0, 3)} |`);
    out.push('');
  }
  // 3 y 4. los cambios
  const CO = S.card7q ? S.card7q.opt : 'vcard';
  const NAMES = ['skia', 'vk', 'vhue', 'vhueb', 'vcard', CO === 'vcardg' ? 'vcardg' : null, S.best7q ? `${S.best7q}.${CO}` : null, S.best7q ? `${S.best7q}.${CO}.vlow` : null].filter(Boolean);
  out.push('## 3 y 4. Cada cambio y todo junto (60 Hz)', '', `fps (perdidos) · GPU media / p95 · pasada principal, de capas y de baja resolución (medias, ms). Entre corchetes, la diferencia de la GPU media con la base. Forma de vhue elegida: ${S.best7q || '(todavía no)'}. La tarjeta: ${S.card7q ? `${S.card7q.opt} (fuera de la tarjeta: ${S.card7q.pct.map((x) => `${x.toFixed(1)} %`).join(' y ')} del área de los posts)` : '(todavía no)'}.`, '');
  for (const fd of FEEDS7Q) {
    out.push(`### ${fd}`, '', '| Corrida | fps | perdidos | GPU media | GPU p95 | principal | capas | baja |', '|---|---|---|---|---|---|---|---|');
    const b = res(id7q(fd, 'vk'));
    for (const n of NAMES) {
      const ids = n === 'skia' ? ['', '2', '3'].map((k) => id7q(fd, 'skia', k)) : [id7q(fd, n)];
      for (const id of ids) {
        const r = res(id);
        if (!r) continue;
        if (r.crash) { out.push(`| ${id.slice(3)} | se cerró: ${r.crash} |||||||`); continue; }
        const g = gpu7(r, n === 'skia' ? 'skia' : 'vk');
        const p = r.vk ? r.vk.pasadas : null;
        out.push(`| ${id.slice(3)} | ${f(fps7(r, n === 'skia' ? 'skia' : 'vk'))} | ${f(drop7(r, n === 'skia' ? 'skia' : 'vk'))} % | ${f(g[0], 2)}${n !== 'vk' && b ? ` [${dl(g[0], gpu7(b, 'vk')[0]).trim()}]` : ''} | ${f(g[1], 2)} | ${p ? f(p.principal[1], 2) : '—'} | ${p ? f(p.capas[1], 2) : '—'} | ${p ? f(p.baja[1], 2) : '—'} |`);
      }
    }
    out.push('');
  }
  writeFileSync(new URL('resumen-7q.md', DIR), out.join('\n'));
  log('resumen en', new URL('resumen-7q.md', DIR).pathname);
}

// ---------- octava prueba ("GPU del renderer propio: menos fragmentos y fragmentos más baratos") ----------
// La base: el renderer propio con vhue y vlow (sin vtile, vdepth, vsoft, vastc, vcard ni vcardg). Cada parte sumada a la
// base; all: las seis juntas (v8all: vocc, vcardc, vlaymesh, vmesh2, vsmall y vfast). Skia con inc, mclip y prelayer.
const VK8 = `${VK7},vhue,vlow`;
const PARTS8 = [['vocc', 'oclusión entre elementos'], ['vcardc', 'la tarjeta recortada en la CPU'], ['vlaymesh', 'mallas justas para las capas'], ['vmesh2', 'mallas más ajustadas al armar'], ['vsmall', 'programas chicos'], ['vfast', 'el shader de píxeles revisado'], ['vfaste', 'vfast, con las distancias de las máscaras en el shader de píxeles']];
const FEEDS8 = ['extrema', 'varios'];
const TRES8 = 'vcardc.vsmall.vlaymesh';
const opt8 = (name) => (name === 'skia' ? SK7 : name === 'vk' ? VK8 : name === 'all' ? `${VK8},v8all` : `${VK8},${name.split('.').join(',')}`);
const id8 = (f, hz, name, k = '') => `t8-${f}-${hz}-${name}${k ? `-${k}` : ''}`;
// (10 s sin lanzamientos, como las partes de la prueba rápida; las de todas juntas, 30 s con lanzamientos)
// (el conteo de píxeles por variante solo existe sin vhue, Pipes::get; las variantes y los fragmentos no cambian con él:
//  las claves no dependen de dónde se arma el tono)
// (después de la prueba) nohue: sin vhue; dbg: diagnóstico (vkd1, el shader plano en la pasada principal)
const m8 = (f, hz, name, { secs = 10, fling = 0, cnt = false, k = '', nohue = false, dbg = '' } = {}) =>
  measure(id8(f, hz, name, cnt ? 'conteo' : k), f, 'C', secs, { ...NEW, hz, opt: cnt || nohue ? opt8(name).replace(',vhue', '') : opt8(name), fling, ...(cnt ? { dbg: 'vkd8192' } : dbg ? { dbg } : {}) });
const PHONE_IMG8 = '/sdcard/Android/data/com.soulnet.spike3/files/t8';
const I8 = ['vk.vhue.vlow', ...PARTS8.map(([p]) => `vk.vhue.vlow.${p}`), 'vk.vhue.vlow.v8all'];
// dos capturas de la misma escena (PNG): cuántos píxeles cambian y cuánto
async function pngDiff(a, b) {
  const { PNG } = await import('pngjs');
  const A = PNG.sync.read(readFileSync(a));
  const B = PNG.sync.read(readFileSync(b));
  if (A.width !== B.width || A.height !== B.height) return { error: 'tamaños distintos' };
  let over1 = 0, over2 = 0, max = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    let d = 0;
    for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(A.data[i + c] - B.data[i + c]));
    if (d > 1) over1++;
    if (d > 2) over2++;
    if (d > max) max = d;
  }
  const n = A.width * A.height;
  return { over1Pct: (100 * over1) / n, over2Pct: (100 * over2) / n, maxDelta: max };
}
// 0. la verificación: la cuenta en C++ y la imagen del renderer propio (la base, cada parte y todas juntas) contra la del
//    cuadro de Skia, en Mezclada, Toda extrema y Varios; y que vocc no cambie la imagen (contra la base, píxel a píxel)
async function check8(id) {
  const j = S.jobs[id];
  if (j && j.status === 'done') return j.res;
  log(`▶ ${id} (la cuenta y la imagen del renderer propio con cada parte contra la de Skia)`);
  await ensureDevice();
  sh('rm', '-rf', PHONE_IMG8);
  const short = {};
  const r0 = await checkRun(new URL(`${id}.json`, DIR), ['only=cuenta'], 900);
  for (const c of r0.checks || []) short[c.what] = { ok: c.ok, bad: c.bad, maxDiff: c.maxDiff, n: c.checks || (c.results || []).length };
  if (!short.cuenta) short.cuenta = { ok: false, msg: r0.crash ? `no llegó: ${String(r0.crash).slice(0, 120)}` : 'no llegó' };
  const img = [];
  const miss = [];
  for (const f of ['mezclada', 'extrema', 'varios']) {
    const r = await checkRun(new URL(`${id}-imagen-${f}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${SK7}`, `iopts=${I8.join(',')}`, `dir=${PHONE_IMG8}`], 3600);
    const c = (r.checks || []).find((x) => x.what === 'imagen');
    if (!c) { miss.push(`${f}: ${r.crash ? String(r.crash).slice(0, 80) : 'no llegó'}`); continue; }
    for (const x of c.results.filter((y) => y.opt !== 'inc')) {
      const b = x.b || {};
      img.push({ feed: x.feed, opt: x.opt, at: x.at, ok: x.ok, diff: x.diff, over8Pct: x.over8Pct, maxDelta: x.maxDelta, blurPct: x.blurPct, blurMean: x.blurMean, over8NoBlurPct: x.over8NoBlurPct, vs: b.vs || null, calls: [x.callsA, x.callsB] });
    }
    log(`  imagen ${f}: ${c.ok ? 'ok' : `FALLA (${c.bad})`}`);
  }
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  adb(['pull', `${PHONE_IMG8}/.`, imgDir.pathname.replace(/^\/([A-Z]:)/, '$1')], 900000);
  // vocc contra la base (las mismas capturas): no cambia si como mucho el 0,01 % de los píxeles se mueve más de 2 niveles
  const occ = [];
  for (const f of ['mezclada', 'extrema', 'varios']) for (const at of [10, 45, 80]) {
    const a = new URL(`${f}-ui-${at}-vk.vhue.vlow.png`, imgDir);
    const b = new URL(`${f}-ui-${at}-vk.vhue.vlow.vocc.png`, imgDir);
    if (!existsSync(a) || !existsSync(b)) { occ.push({ feed: f, at, error: 'sin captura' }); continue; }
    const d = await pngDiff(a, b);
    occ.push({ feed: f, at, ...d, ok: !d.error && d.over2Pct <= 0.01 });
  }
  const vsBad = img.filter((x) => x.vs && !x.vs.ok).length;
  short.imagen = { ok: !miss.length && img.length > 0 && img.every((x) => x.ok), bad: img.filter((x) => !x.ok).length, n: img.length, ...(miss.length ? { faltan: miss } : {}) };
  short.vs = { ok: vsBad === 0, bad: vsBad };
  short.vocc = { ok: occ.length > 0 && occ.every((x) => x.ok), bad: occ.filter((x) => !x.ok).length, n: occ.length };
  S.jobs[id] = { status: 'done', res: short, img, occ, at: stamp() };
  if (!S.order.includes(id)) S.order.push(id);
  save();
  log(`■ ${id}: ${JSON.stringify(short)}`);
  return short;
}
const ok8 = (c) => c && ['cuenta', 'imagen', 'vs', 'vocc'].every((w) => c[w] && c[w].ok);
const pass8 = (r, hz = 60) => { const f = fps7(r, 'vk'); const d = drop7(r, 'vk'); return f != null && f >= hz - 1 && d < 5; };
// 1. el modelo de costo: ms por millón de fragmentos de cada configuración (vcost, en el celular)
// (la segunda corrida, de 60 s, completa las configuraciones que no llegaron en la primera: tex1S, tex3S y tex3LS
//  tardan medio minuto y la corrida de 20 s terminaba antes)
const cost8 = () => {
  const rs = [id8('extrema', 60, 'vcost'), id8('extrema', 60, 'vcost', '2')].map((id) => (S.jobs[id] || {}).res).filter((r) => r && r.cost);
  if (!rs.length) return null;
  const o = {};
  for (const r of rs) for (const x of r.cost) if (!o[x.name]) o[x.name] = x;
  return o;
};
// la predicción de una variante (ms por millón de fragmentos), con lo que tiene: la fuente (una lectura), las máscaras
// (una lectura y unas cuentas cada una), la tarjeta y el tono (cuentas), y los números interpolados del shader principal
function costOf(C, v) {
  const m = (n) => (C[n] ? C[n].msPerMFrag : null);
  if (m('base') == null) return null;
  const base = m('base');
  const tex = (m('tex1') ?? base) - base;
  const alu = (m('alu32') ?? base) - base;
  const nv = (m('nv8') ?? base) - base;
  const nTex = (v.what.includes('sólido') ? 0 : 1) + v.masks;
  const nAlu = 1 + (v.card ? 1 : 0) + (v.hue ? 1 : 0) + 0.5 * v.masks;
  return { ms: base + nv + nTex * tex + nAlu * alu, parts: { base, nv, tex: nTex * tex, alu: nAlu * alu } };
}
function predict8(fd) {
  const C = cost8();
  const c = cnt7q((S.jobs[id8(fd, 60, 'vk', 'conteo')] || {}).res);
  const b = (S.jobs[id8(fd, 60, 'vk')] || {}).res;
  if (!C || !c) return null;
  const [W, H] = ((b && b.vkInfo && b.vkInfo.swap) || '1080x2400').split('x').map(Number);
  let ms = 0;
  const rows = [];
  for (const x of c.rows.filter((y) => y.pass === 'principal')) {
    const k = costOf(C, x);
    if (!k) continue;
    const frags = (x.all * W * H) / 1e6;
    rows.push({ what: `${x.kind}: ${x.what}`, frags, ms: frags * k.ms });
    ms += frags * k.ms;
  }
  const real = b && b.vk ? b.vk.pasadas.principal[1] : null;
  return { ms, real, err: real ? (100 * (ms - real)) / real : null, rows };
}
// 2. las 5 variantes que más pintan (del conteo de la base), para reemplazarlas por el shader plano de a una
const top8 = (fd) => {
  const c = cnt7q((S.jobs[id8(fd, 60, 'vk', 'conteo')] || {}).res);
  return c ? [...c.rows].filter((x) => x.key !== 4294967295).sort((a, b) => b.all - a.all).slice(0, 5) : [];
};
function report8() {
  const f = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const dl = (x, b, d = 2) => (x == null || b == null ? '' : ` (${x - b >= 0 ? '+' : ''}${(x - b).toFixed(d)})`);
  const res = (id) => (S.jobs[id] || {}).res;
  const out = ['# Octava prueba de rendimiento (resultados)', '',
    `Base: \`${VK8}\`. Skia: \`${SK7}\`. fps: Skia, los de la app; el renderer propio, los de la pantalla. GPU (ms por cuadro): Skia, el slot 0 de las consultas de OpenGL; el renderer propio, las consultas de tiempo de Vulkan (media y p95).`, ''];
  const cj = S.jobs['t8-check'];
  out.push('## 0. Verificación', '', '```', JSON.stringify(cj ? cj.res : null), '```', '');
  if (cj && cj.img) {
    out.push('| Feed | Lugar | Opción | Aprueba | > 8 niveles | fuera de lo desenfocado | media en lo desenfocado | mayor diferencia | shader de vértices | llamadas (Skia → propio) |', '|---|---|---|---|---|---|---|---|---|---|');
    for (const x of cj.img) out.push(`| ${x.feed} | ${Math.round(x.at * 100)} % | ${x.opt} | ${x.ok ? 'sí' : '**no**'} | ${f(x.over8Pct, 3)} % | ${f(x.over8NoBlurPct, 3)} % | ${f(x.blurMean, 2)} | ${f(x.maxDelta, 0)} | ${x.vs ? `${x.vs.ok ? 'ok' : '**no**'} ${x.vs.maxRel != null ? x.vs.maxRel.toExponential(1) : ''}` : '—'} | ${f(x.calls[0], 0)} → ${f(x.calls[1], 0)} |`);
    out.push('', '`vocc` contra la base, píxel a píxel:', '', '| Feed | Lugar | > 1 nivel | > 2 niveles | mayor diferencia | Aprueba |', '|---|---|---|---|---|---|');
    for (const x of cj.occ || []) out.push(`| ${x.feed} | ${x.at} % | ${f(x.over1Pct, 4)} % | ${f(x.over2Pct, 4)} % | ${f(x.maxDelta, 0)} | ${x.ok ? 'sí' : `**no**${x.error ? ` (${x.error})` : ''}`} |`);
    out.push('');
  }
  const ran = S.order.filter((id) => id.startsWith('t8-') && id !== 't8-check').map((id) => [id, res(id)]).filter(([, r]) => r && r.bat);
  if (ran.length) {
    out.push('## Condiciones (cada corrida)', '', '| Corrida | batería antes | cargador | temperatura antes → después |', '|---|---|---|---|');
    for (const [id, r] of ran) out.push(`| ${id.slice(3)} | ${r.bat[0]} % | ${r.bat[1] ? 'sí' : 'no'} | ${r.before ? f(r.before.temp) : '—'} → ${f(r.temp)} °C |`);
    out.push('');
  }
  // 1. el modelo de costo
  const C = cost8();
  out.push('## 1. El modelo de costo', '', 'Rectángulos de pantalla completa en una textura del tamaño de la pantalla (RGBA8), con mezcla salvo `noblend`; cada configuración con 2 y con 8 pantallas, 5 veces (la mediana). ms por millón de fragmentos = (t8 − t2) / (6 × píxeles de la pantalla). `base`: 4 números interpolados que se leen; `aluN`: N multiplicaciones y sumas encadenadas; `texN`: N lecturas (`L`: de capas distintas, `S`: coordenadas dispersas, `lod`: `textureLod`, `fetch`: `texelFetch`); `nvN`: N vec4 interpolados (`f`: fijos, `u`: sin leer); `liveN`: N vec4 vivos a la vez; `m`: en `mediump`; `br1`: una rama que toman todos igual, `br2`: una que no.', '');
  if (C) {
    out.push('| Configuración | ms por millón de fragmentos | ms por pantalla | diferencia con base |', '|---|---|---|---|');
    for (const x of Object.values(C)) out.push(`| ${x.name} | ${f(x.msPerMFrag, 3)} | ${f(x.msPerScreen, 3)} | ${f(x.msPerMFrag - C.base.msPerMFrag, 3)} |`);
  } else out.push('(todavía no)');
  out.push('');
  // 2. qué variante se lleva el tiempo
  out.push('## 2. Qué variante se lleva el tiempo (Toda extrema y Varios, 60 Hz)', '', 'Cada una de las 5 variantes que más pintan, reemplazada por el shader plano (con sus números interpolados, leídos y multiplicados por 0). Lo que baja la GPU media es lo que cuesta lo que hace esa variante con sus píxeles.', '');
  for (const fd of FEEDS8) {
    const b = res(id8(fd, 60, 'vk'));
    out.push(`### ${fd}`, '', '| Variante | píxeles (pantallas por cuadro) | GPU media | baja | principal |', '|---|---|---|---|---|');
    if (b) out.push(`| (la base) | | ${f(gpu7(b, 'vk')[0], 2)} | | ${b.vk ? f(b.vk.pasadas.principal[1], 2) : '—'} |`);
    for (const x of top8(fd)) {
      const r = res(id8(fd, 60, `vflat${x.key}`));
      const g = r ? gpu7(r, 'vk')[0] : null;
      out.push(`| ${x.pass} · ${x.kind}: ${x.what} (${x.key}) | ${f(x.all, 2)} | ${f(g, 2)} | ${g != null && b ? f(gpu7(b, 'vk')[0] - g, 2) : '—'} | ${r && r.vk ? f(r.vk.pasadas.principal[1], 2) : '—'} |`);
    }
    out.push('');
  }
  // 3. el techo de la oclusión
  out.push('## 3. El techo de la oclusión', '', 'Fragmentos que corre el shader de píxeles (pantallas por cuadro), contados en el shader con la prueba de profundidad antes del shader: sin `vocc` y con `vocc`. La diferencia es lo que queda debajo de un centro opaco.', '');
  out.push('| Feed | todo sin vocc | todo con vocc | menos | posts sin vocc | posts con vocc | menos (posts) | Fondo sin → con |', '|---|---|---|---|---|---|---|---|');
  for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) {
    const a = cnt7q(res(id8(fd, 60, 'vk', 'conteo')));
    const o = cnt7q(res(id8(fd, 60, 'vocc', 'conteo')));
    const sum = (c, pred) => (c ? c.rows.filter(pred).reduce((s, x) => s + x.all, 0) : null);
    const main = (x) => x.pass === 'principal';
    const A = sum(a, main), O = sum(o, main), AP = sum(a, (x) => main(x) && x.kind === 'posts'), OP = sum(o, (x) => main(x) && x.kind === 'posts');
    const AF = sum(a, (x) => main(x) && x.kind.startsWith('Fondo')), OF = sum(o, (x) => main(x) && x.kind.startsWith('Fondo'));
    out.push(`| ${fd} | ${f(A, 2)} | ${f(O, 2)} | ${A && O != null ? `${f((100 * (A - O)) / A, 1)} %` : '—'} | ${f(AP, 2)} | ${f(OP, 2)} | ${AP && OP != null ? `${f((100 * (AP - OP)) / AP, 1)} %` : '—'} | ${f(AF, 2)} → ${f(OF, 2)} |`);
  }
  out.push('');
  // 4. la predicción
  out.push('## 4. La predicción de la pasada principal', '', 'Por variante: fragmentos (del conteo de la base) × su costo en el modelo: `base` + los números interpolados del shader principal (`nv8` − `base`) + una lectura por la fuente y por cada máscara (`tex1` − `base`) + cuentas (`alu32` − `base`): 1 por la cobertura y el color, 1 por la tarjeta, 1 por el tono y ½ por máscara.', '');
  for (const fd of FEEDS8) {
    const p = predict8(fd);
    if (!p) { out.push(`- ${fd}: (todavía no)`); continue; }
    out.push(`- **${fd}:** predicción ${f(p.ms, 2)} ms, medido ${f(p.real, 2)} ms (${p.err != null ? `${p.err >= 0 ? '+' : ''}${f(p.err, 0)} %` : '—'}).`);
  }
  out.push('');
  // 5. cada parte
  out.push('## 5. Cada parte, sumada a la base (60 Hz, 10 s)', '', 'fps (perdidos) · GPU media / p95 [diferencia con la base] · pasadas (medias, ms) · CPU del hilo de render (media del cuadro y de los recortes) · llamadas, tramos y programas por cuadro · el armado de un post (mediana, ms) · memoria (PSS máxima, MB).', '');
  const row = (id, n, b) => {
    const r = res(id);
    if (!r) return null;
    if (r.crash) return `| ${id.slice(3)} | se cerró: ${r.crash} ||||||||||||`;
    const sk = n === 'skia';
    const g = gpu7(r, sk ? 'skia' : 'vk');
    const p = r.vk ? r.vk.pasadas : null;
    const x8 = r.x8 || {};
    return `| ${id.slice(3)} | ${f(fps7(r, sk ? 'skia' : 'vk'))} | ${f(drop7(r, sk ? 'skia' : 'vk'))} % | ${f(g[0], 2)}${!sk && b && n !== 'vk' ? ` [${dl(g[0], gpu7(b, 'vk')[0]).trim()}]` : ''} | ${f(g[1], 2)} | ${p ? f(p.principal[1], 2) : '—'} | ${p ? f(p.capas[1], 2) : '—'} | ${p ? f(p.baja[1], 2) : '—'} | ${f(cpu7(r, sk ? 'skia' : 'vk'), 2)}${r.vk && r.vk.cpu.recortes ? ` / ${f(r.vk.cpu.recortes[1], 2)}` : ''} | ${r.vk ? f(r.vk.calls) : f((r.c4 || {}).calls)} | ${f(x8.items)} | ${f(x8.programs)} | ${f(r.full, 1)} | ${f(r.pss, 0)} |`;
  };
  const head = '| Corrida | fps | perdidos | GPU media | GPU p95 | principal | capas | baja | CPU (cuadro / recortes) | llamadas | tramos | programas | armado de un post | memoria |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|';
  for (const fd of FEEDS8) {
    const b = res(id8(fd, 60, 'vk'));
    out.push(`### ${fd}`, '', head);
    for (const [n, k] of [['skia', ''], ['vk', ''], ...PARTS8.map(([p]) => [p, '']), ['skia', '2'], ['skia', '3']]) { const l = row(id8(fd, 60, n, k), n, b); if (l) out.push(l); }
    out.push('');
    // (lo que hace cada parte en la CPU)
    const extra = [];
    for (const [n] of PARTS8) {
      const r = res(id8(fd, 60, n));
      const x = r && r.x8;
      if (!x) continue;
      if (n === 'vocc') extra.push(`vocc: ${f(x.occ, 1)} centros por cuadro`);
      if (n === 'vcardc') extra.push(`vcardc: ${f(x.clipBoxes, 1)} cajas cortadas en ${f(x.clipPieces, 1)} pedazos, ${f(x.clipIn, 1)} enteras adentro y ${f(x.clipOut, 1)} afuera por cuadro`);
      if (n === 'vlaymesh') extra.push(`vlaymesh: ${f(x.layCells, 0)} de ${f(x.layCellsAll, 0)} celdas de 32 px por cuadro`);
    }
    if (extra.length) out.push(...extra.map((e) => `- ${e}`), '');
  }
  // 6. todas juntas
  out.push('## 6. Todas juntas (30 s, con lanzamientos)', '', head);
  for (const hz of [60, 120]) for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) { const l = row(id8(fd, hz, 'all'), 'all', res(id8(fd, 60, 'vk'))); if (l) out.push(l.replace(`| ${fd}-${hz}-all`, `| ${fd} a ${hz} Hz`)); }
  out.push('');
  // (fuera del documento) las tres partes que bajan la GPU por separado, juntas
  out.push('## 6b. Las tres que bajan, juntas: `vcardc`, `vsmall` y `vlaymesh` (30 s, con lanzamientos)', '', 'No está en los pasos del documento: con todas juntas, `vmesh2` triplica los pedazos que corta `vcardc` en la CPU, y `vocc`, `vmesh2` y `vfast` no bajaron la GPU por separado.', '', head);
  for (const hz of [60, 120]) for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) { const l = row(id8(fd, hz, TRES8), TRES8, res(id8(fd, 60, 'vk'))); if (l) out.push(l.replace(`| ${fd}-${hz}-${TRES8}`, `| ${fd} a ${hz} Hz`)); }
  out.push('');
  // 7. barridos
  if (S.limits8) {
    out.push('## 7. Barridos (todas juntas)', '', '```', JSON.stringify(S.limits8, null, 1), '```', '');
  }
  const mz = res(id8('mezclada', 60, 'all'));
  const ex = res(id8('extrema', 60, 'all'));
  const ex120 = res(id8('extrema', 120, 'all'));
  out.push('## Criterio', '', `A 60 Hz con todas juntas: Mezclada ${mz && !mz.crash ? `${f(fps7(mz, 'vk'))} fps, ${f(drop7(mz, 'vk'))} % perdidos` : '—'}; Toda extrema ${ex && !ex.crash ? `${f(fps7(ex, 'vk'))} fps, ${f(drop7(ex, 'vk'))} % perdidos` : '—'}. A 120 Hz, Toda extrema: ${ex120 && !ex120.crash ? `${f(fps7(ex120, 'vk'))} fps, ${f(drop7(ex120, 'vk'))} % perdidos` : '—'}. Verificación: ${ok8(cj && cj.res) ? 'aprobada' : 'no aprobada'}. ${pass8(mz) && pass8(ex) && ok8(cj && cj.res) ? '**Aprueba.**' : '**No aprueba.**'}`, '');
  writeFileSync(new URL('resumen-8.md', DIR), out.join('\n'));
  log('resumen en', new URL('resumen-8.md', DIR).pathname);
}

// ---------- novena prueba ("Después de la octava prueba: arreglos y menos fragmentos") ----------
// La base: el renderer propio con vhue y vlow y las tres partes de la octava que bajan la GPU (vcardc, vsmall y
// vlaymesh), con los arreglos 1 (las imágenes suavizadas al armar) y 3 (las superficies auxiliares según hagan falta),
// que no son opciones. Cada parte nueva sumada a la base; all: las que corresponden, juntas. Skia como en la octava.
const VK9 = `${VK8},vcardc,vsmall,vlaymesh`;
const PARTS9 = [['vlclear', 'la pasada de capas sin cargar'], ['vknock', 'capas chicas con la cobertura de lo de arriba'], ['vrs', 'sombreado variable'], ['vdyn', 'resolución dinámica (pasada propia)'], ['vdynfs', 'resolución dinámica (setFixedSize)'], ['vsplit', 'cada pedazo con el programa más barato']];
const FEEDS9 = ['extrema', 'varios'];
// (P9_SKIP: partes que el paso 3 saltea, separadas por comas; para volver a medirlas después de un arreglo)
const SKIP9 = (process.env.P9_SKIP || '').split(',').filter(Boolean);
// (las partes de all: vrs solo si el celular lo tiene; la resolución dinámica, la forma de agrandar que dio más fps en
//  el paso 3; vsplit solo si el techo del diagnóstico llega a 0,5 ms; vwarm si en Mezclada se perdían cuadros al crear
//  programas)
//  Todas juntas son las que bajan la GPU (la media del cuadro) en las dos feeds del paso 3 (S.parts9, que se elige al
//  terminarlo); sin esa elección todavía, las de antes
const gpu9 = (f, n) => { const r = (S.jobs[id9(f, 60, n)] || {}).res; return r && r.vk && r.vk.gpu ? r.vk.gpu[1] : null; };
const pick9 = () => {
  const l = [];
  for (const n of ['vlclear', 'vknock', 'vrs', S.dyn9 || 'vdyn', 'vsplit']) {
    const ok = FEEDS9.every((f) => { const a = gpu9(f, 'vk'), b = gpu9(f, n); return a != null && b != null && b < a; });
    if (ok) l.push(n);
  }
  return l;
};
const all9 = () => {
  if (S.parts9) return [...S.parts9, ...(S.warm9 ? ['vwarm'] : [])];
  const l = ['vlclear', 'vknock'];
  if (S.vrs9 && S.vrs9.pipeline) l.push('vrs');
  l.push(S.dyn9 || 'vdyn');
  if (S.ceil9 && S.ceil9.run) l.push('vsplit');
  if (S.warm9) l.push('vwarm');
  return l;
};
//  (paso 2: lo que evita los cuadros perdidos de Mezclada pasa a la base de los pasos siguientes; S.warmBase9 se pone al
//  terminar el paso 2, así las corridas de antes conservan sus opciones)
const VKB9 = () => (S.warmBase9 ? `${VK9},vwarm` : VK9);
const opt9 = (name) => (name === 'skia' ? SK7 : name === 'vk' ? VKB9() : name === 'all' ? [VKB9(), ...all9().filter((x) => !(S.warmBase9 && x === 'vwarm'))].join(',') : `${VKB9()},${name.split('.').join(',')}`);
const id9 = (f, hz, name, k = '') => `t9-${f}-${hz}-${name}${k ? `-${k}` : ''}`;
// (posts vacíos) una corrida en la que más de 2 posts entran en pantalla sin nada armado no vale: el cuadro sale más
// barato porque falta lo que pinta (pasaba con el celular caliente y cargando con poca batería: el borrador tardaba
// 3 o 4 veces más que en la octava). Se aparta, se espera 5 minutos con la app cerrada y se repite, hasta 3 veces; si
// ninguna vale, queda la última marcada (vacios) y el resumen la anota
const VACIOS9 = 2;
async function m9(f, hz, name, { secs = 10, fling = 0, cnt = false, k = '' } = {}) {
  const id = id9(f, hz, name, cnt ? 'conteo' : k);
  const o = { ...NEW, hz, opt: cnt ? opt9(name).replace(',vhue', '') : opt9(name), fling, ...(cnt ? { dbg: 'vkd8192' } : {}) };
  let r = null;
  for (let t = 0; t < 3; t++) {
    r = await measure(id, f, 'C', secs, o);
    if (!r || r.crash || r.nodraft == null || r.nodraft <= VACIOS9 || (S.jobs[id] && S.jobs[id].vaciosOk)) break;
    if (t === 2) { S.jobs[id].vacios = true; S.jobs[id].vaciosOk = true; save(); log(`  ${id}: ${r.nodraft} posts vacíos en 3 intentos; queda marcada`); break; }
    const n = Object.keys(S.jobs).filter((x) => x.startsWith(`${id}~vacia`)).length + 1;
    S.jobs[`${id}~vacia${n}`] = { ...S.jobs[id], vacios: true };
    delete S.jobs[id];
    save();
    log(`  ${id}: ${r.nodraft} posts entraron vacíos (más de ${VACIOS9}): no vale, espero 5 minutos y repito`);
    sh('am', 'force-stop', 'com.soulnet.spike3');
    await wait(300000);
  }
  return r;
}
const PHONE_IMG9 = '/sdcard/Android/data/com.soulnet.spike3/files/t9';
const B9N = 'vk.vhue.vlow.vcardc.vsmall.vlaymesh';
const I9 = [B9N, `${B9N}.vlclear`, `${B9N}.vknock`, `${B9N}.vdyn90`, `${B9N}.vrs`, `${B9N}.vsplit`];
// (arreglo 1) las imágenes contra la web: la feed imgs (la imagen de 128 px agrandada y la de 512 px achicada, quietas),
// capturada en la app (shot, el post 0 al centro) y en Chrome del mismo celular (bench.html, el mismo post al centro).
// Necesita la página de referencia en la computadora (npm run build y npm run preview en apps/web, puerto 4173). Las capturas y una imagen
// con las dos lado a lado quedan en imagenes-web/, para mirarlas: no hay un número que diga si se suaviza igual.
async function webShots9() {
  const dir = new URL('imagenes-web/', DIR);
  mkdirSync(dir, { recursive: true });
  const reach = await new Promise((r) => { const c = net.connect({ host: '127.0.0.1', port: 4173 }); c.on('connect', () => { c.destroy(); r(true); }); c.on('error', () => r(false)); });
  adb(['reverse', 'tcp:4173', 'tcp:4173']);
  const cap = (name) => { const b = execFileSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 }); writeFileSync(new URL(name, dir), b); return new URL(name, dir); };
  sh('am', 'force-stop', NEW.pkg);
  sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${NEW.scheme}://shot?feed=imgs&i=0&mode=C&hz=60&opt=${opt9('vk')}'`, NEW.pkg);
  await wait(12000);
  const a = cap('imgs-app.png');
  let w = null;
  if (reach) {
    sh('am', 'start', '-n', 'com.android.chrome/com.google.android.apps.chrome.Main', '-a', 'android.intent.action.VIEW', '-d', "'http://localhost:4173/bench.html?feed=imgs&shot=0'");
    await wait(8000);
    w = cap('imgs-web.png');
    sh('am', 'force-stop', 'com.android.chrome');
  }
  sh('am', 'force-stop', NEW.pkg);
  if (w) {
    const { PNG } = await import('pngjs');
    const A = PNG.sync.read(readFileSync(a));
    const B = PNG.sync.read(readFileSync(w));
    const O = new PNG({ width: A.width + B.width, height: Math.max(A.height, B.height) });
    PNG.bitblt(A, O, 0, 0, A.width, A.height, 0, 0);
    PNG.bitblt(B, O, 0, 0, B.width, B.height, A.width, 0);
    writeFileSync(new URL('imgs-app-web.png', dir), PNG.sync.write(O));
  }
  return { app: true, web: !!w, msg: reach ? 'capturas en imagenes-web/ (app a la izquierda, web a la derecha): para mirar' : 'la página de referencia no responde en el puerto 4173: solo la captura de la app' };
}
// 0. la verificación: la cuenta en C++; la imagen del renderer propio (la base y cada parte) contra la del cuadro de
//    Skia, con el criterio de los bordes, en Mezclada, Toda extrema y Varios; vlclear igual a la base píxel a píxel;
//    vknock contra la base, 1 nivel como mucho (2 con 3 piezas); y las imágenes contra la web
async function check9(id) {
  const j = S.jobs[id];
  if (j && j.status === 'done') return j.res;
  log(`▶ ${id} (la cuenta y la imagen del renderer propio con cada parte contra la de Skia, vlclear, vknock y las imágenes contra la web)`);
  await ensureDevice();
  sh('rm', '-rf', PHONE_IMG9);
  const short = {};
  const r0 = await checkRun(new URL(`${id}.json`, DIR), ['only=cuenta'], 900);
  for (const c of r0.checks || []) short[c.what] = { ok: c.ok, bad: c.bad, maxDiff: c.maxDiff, n: c.checks || (c.results || []).length };
  if (!short.cuenta) short.cuenta = { ok: false, msg: r0.crash ? `no llegó: ${String(r0.crash).slice(0, 120)}` : 'no llegó' };
  const img = [];
  const miss = [];
  for (const f of ['mezclada', 'extrema', 'varios']) {
    const r = await checkRun(new URL(`${id}-imagen-${f}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${SK7}`, `iopts=${I9.join(',')}`, `dir=${PHONE_IMG9}`], 3600);
    const c = (r.checks || []).find((x) => x.what === 'imagen');
    if (!c) { miss.push(`${f}: ${r.crash ? String(r.crash).slice(0, 80) : 'no llegó'}`); continue; }
    for (const x of c.results.filter((y) => y.opt !== 'inc')) {
      const b = x.b || {};
      img.push({ feed: x.feed, opt: x.opt.replace(B9N, 'base'), at: x.at, ok: x.ok, diff: x.diff, over8Pct: x.over8Pct, maxDelta: x.maxDelta, blurPct: x.blurPct, blurMean: x.blurMean, over8NoBlurPct: x.over8NoBlurPct, vs: b.vs || null, calls: [x.callsA, x.callsB] });
    }
    log(`  imagen ${f}: ${c.ok ? 'ok' : `FALLA (${c.bad})`}`);
  }
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  adb(['pull', `${PHONE_IMG9}/.`, imgDir.pathname.replace(/^\/([A-Z]:)/, '$1')], 900000);
  // vlclear: ningún píxel cambia; vknock: 1 nivel como mucho, 2 si la capa tiene 3 piezas (acá no se sabe de qué capa es
  // cada píxel: con 2 niveles se anota cuántos píxeles pasan de 1, y el paso 3 dice si hay capas de 3 piezas)
  const same = [];
  for (const [o, lim] of [['vlclear', 0], ['vknock', 2]]) for (const f of ['mezclada', 'extrema', 'varios']) for (const at of [10, 45, 80]) {
    const a = new URL(`${f}-ui-${at}-${B9N}.png`, imgDir);
    const b = new URL(`${f}-ui-${at}-${B9N}.${o}.png`, imgDir);
    if (!existsSync(a) || !existsSync(b)) { same.push({ opt: o, feed: f, at, error: 'sin captura' }); continue; }
    const d = await pngDiff(a, b);
    same.push({ opt: o, feed: f, at, ...d, ok: !d.error && d.maxDelta <= lim });
  }
  let web = null;
  try { web = await webShots9(); } catch (e) { web = { app: false, web: false, msg: String(e && e.message).slice(0, 120) }; }
  const vsBad = img.filter((x) => x.vs && !x.vs.ok).length;
  short.imagen = { ok: !miss.length && img.length > 0 && img.every((x) => x.ok), bad: img.filter((x) => !x.ok).length, n: img.length, ...(miss.length ? { faltan: miss } : {}) };
  short.vs = { ok: vsBad === 0, bad: vsBad };
  for (const o of ['vlclear', 'vknock']) { const l = same.filter((x) => x.opt === o); short[o] = { ok: l.length > 0 && l.every((x) => x.ok), bad: l.filter((x) => !x.ok).length, n: l.length }; }
  short.web = web;
  S.jobs[id] = { status: 'done', res: short, img, same, at: stamp() };
  if (!S.order.includes(id)) S.order.push(id);
  save();
  log(`■ ${id}: ${JSON.stringify(short)}`);
  return short;
}
const ok9 = (c) => c && ['cuenta', 'imagen', 'vs', 'vlclear', 'vknock'].every((w) => c[w] && c[w].ok);
// el conteo de una corrida con todas sus clases (las 32 de antes, juntadas, y las de los bits nuevos, en hi)
// clases: 1 fuera de la tarjeta, 2 máscara en 0, 4 sale transparente, 8 calcula la tarjeta, 16 calcula el tono,
// 32 la fuente transparente, 64 calcula la tarjeta y da 1, 128 calcula una máscara, 256 calcula una máscara y da 1,
// 512 lee el atlas de un canal y da 1 (podría ser un color sólido), 1024 lee una capa
function cnt9(r) {
  const c = r && r.vkInfo && r.vkInfo.cnt;
  if (!c) return null;
  const [W, H] = (r.vkInfo.swap || '1080x2400').split('x').map(Number);
  const scr = W * H;
  return {
    frames: c.frames, scr, rows: c.slots.map((s) => {
      const n = s.key === 4294967295 ? { pass: '?', kind: 'otras', feat: 0, what: '(las que no entraron)' } : slotName(s.key);
      const hi = s.hi || [];
      const all = s.cls.reduce((a, v) => a + v, 0) / scr;
      const low = (pred) => s.cls.reduce((a, v, i) => a + (pred(i) ? v : 0), 0) / scr;
      const hiS = (pred) => hi.reduce((a, [q, v]) => a + (pred(q) ? v : 0), 0) / scr;
      // (hi solo trae las clases con medio píxel o más por cuadro: lo que falta es poco)
      return {
        ...n, key: s.key, all, out0: low((i) => i & 4), card0: low((i) => i & 1), mask0: low((i) => (i & 2) && !(i & 1)),
        src0: hiS((q) => (q & 32) && (q & 4) && !(q & 3)), cardOne: hiS((q) => q & 64), maskCalc: hiS((q) => q & 128), maskOne: hiS((q) => q & 256), a8One: hiS((q) => q & 512), layer: hiS((q) => q & 1024),
      };
    }),
  };
}
// el techo de vsplit (paso 1): lo que cuestan, con el modelo de costo de la octava (results/t8), las cuentas que no
// cambian el resultado: la tarjeta calculada donde da 1, las máscaras calculadas donde dan 1 y el atlas de un canal leído
// donde da 1 (un color sólido no lo lee)
function ceil9(fd) {
  let C = null;
  try {
    const S8 = JSON.parse(readFileSync(new URL('results/t8/state.json', ROOT), 'utf8'));
    const rs = [id8('extrema', 60, 'vcost'), id8('extrema', 60, 'vcost', '2')].map((id) => (S8.jobs[id] || {}).res).filter((r) => r && r.cost);
    if (rs.length) { C = {}; for (const r of rs) for (const x of r.cost) if (!C[x.name]) C[x.name] = x; }
  } catch { C = null; }
  const c = cnt9((S.jobs[id9(fd, 60, 'vk', 'conteo')] || {}).res);
  if (!C || !C.base || !c) return null;
  const base = C.base.msPerMFrag;
  const alu = (C.alu32 ? C.alu32.msPerMFrag : base) - base;
  const tex = (C.tex1 ? C.tex1.msPerMFrag : base) - base;
  const main = c.rows.filter((x) => x.pass === 'principal');
  const sum = (k) => main.reduce((a, x) => a + x[k], 0) * c.scr / 1e6;
  const card = sum('cardOne') * alu, mask = sum('maskOne') * (tex + alu / 2), a8 = sum('a8One') * tex;
  return { card, mask, a8, ms: card + mask + a8 };
}
const pass9 = (r, hz = 60) => { const f = fps7(r, 'vk'); const d = drop7(r, 'vk'); return f != null && f >= hz - 1 && d < 5; };
function report9() {
  const f = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const dl = (x, b, d = 2) => (x == null || b == null ? '' : ` (${x - b >= 0 ? '+' : ''}${(x - b).toFixed(d)})`);
  const res = (id) => (S.jobs[id] || {}).res;
  const out = ['# Novena prueba de rendimiento (resultados)', '',
    `Base: \`${VK9}\` (con los arreglos 1 y 3). Skia: \`${SK7}\`. fps: Skia, los de la app; el renderer propio, los de la pantalla. GPU (ms por cuadro): Skia, el slot 0 de las consultas de OpenGL; el renderer propio, las consultas de tiempo de Vulkan (media y p95). Todas las corridas con el cargador puesto.`, ''];
  const cj = S.jobs['t9-check'];
  out.push('## 0. Verificación', '', '```', JSON.stringify(cj ? cj.res : null), '```', '');
  if (cj && cj.img) {
    out.push('| Feed | Lugar | Opción | Aprueba | > 8 niveles | fuera de lo desenfocado | media en lo desenfocado | mayor diferencia | shader de vértices | llamadas (Skia → propio) |', '|---|---|---|---|---|---|---|---|---|---|');
    for (const x of cj.img) out.push(`| ${x.feed} | ${Math.round(x.at * 100)} % | ${x.opt} | ${x.ok ? 'sí' : '**no**'} | ${f(x.over8Pct, 3)} % | ${f(x.over8NoBlurPct, 3)} % | ${f(x.blurMean, 2)} | ${f(x.maxDelta, 0)} | ${x.vs ? `${x.vs.ok ? 'ok' : '**no**'} ${x.vs.maxRel != null ? x.vs.maxRel.toExponential(1) : ''}` : '—'} | ${f(x.calls[0], 0)} → ${f(x.calls[1], 0)} |`);
    out.push('', '`vlclear` (ningún píxel distinto) y `vknock` (1 nivel como mucho, 2 con capas de 3 piezas) contra la base, píxel a píxel:', '', '| Opción | Feed | Lugar | > 1 nivel | > 2 niveles | mayor diferencia | Aprueba |', '|---|---|---|---|---|---|---|');
    for (const x of cj.same || []) out.push(`| ${x.opt} | ${x.feed} | ${x.at} % | ${f(x.over1Pct, 4)} % | ${f(x.over2Pct, 4)} % | ${f(x.maxDelta, 0)} | ${x.ok ? 'sí' : `**no**${x.error ? ` (${x.error})` : ''}`} |`);
    out.push('', `Las imágenes contra la web (arreglo 1): ${cj.res.web ? cj.res.web.msg : '—'}.`, '');
  }
  const ran = S.order.filter((id) => id.startsWith('t9-') && id !== 't9-check').map((id) => [id, res(id)]).filter(([, r]) => r && r.bat);
  if (ran.length) {
    out.push('## Condiciones (cada corrida)', '', '| Corrida | batería antes | cargador | temperatura antes → después |', '|---|---|---|---|');
    for (const [id, r] of ran) out.push(`| ${id.slice(3)} | ${r.bat[0]} % | ${r.bat[1] ? 'sí' : 'no'} | ${r.before ? f(r.before.temp) : '—'} → ${f(r.temp)} °C |`);
    out.push('');
  }
  // 1. diagnósticos
  out.push('## 1. Diagnósticos', '');
  const info = (res(id9('extrema', 60, 'vk')) || {}).vkInfo;
  out.push(`- **Sombreado variable:** ${S.vrs9 ? `extensión ${S.vrs9.ext ? 'sí' : 'no'}, por llamada (pipeline) ${S.vrs9.pipeline ? 'sí' : 'no'}, por triángulo ${S.vrs9.primitive ? 'sí' : 'no'}, por imagen ${S.vrs9.attachment ? 'sí' : 'no'}; tamaños: ${(S.vrs9.rates || []).join(', ') || '—'}` : '(todavía no)'}.`);
  out.push(`- **Memoria (arreglo 3):** ${info && info.mem ? `con la base, ${JSON.stringify(info.mem)}` : '—'}; antes del arreglo (\`vmem0\`): ${(() => { const r = res(id9('extrema', 60, 'vmem0')); return r && r.vkInfo && r.vkInfo.mem ? JSON.stringify(r.vkInfo.mem) : '—'; })()}. Gráficos (dumpsys, máximo): base ${f((res(id9('extrema', 60, 'vk')) || {}).gfx, 0)} MB, vmem0 ${f((res(id9('extrema', 60, 'vmem0')) || {}).gfx, 0)} MB.`, '');
  out.push('### Los fragmentos que no pintan nada (pasada principal y capas, pantallas por cuadro)', '', 'Del conteo de la base (sin vhue, como en la octava): los que salen transparentes, y por qué: fuera de la tarjeta, con una máscara en 0 (dentro de la tarjeta) o con la fuente transparente (ni lo uno ni lo otro). Y las cuentas que no cambian el resultado: la tarjeta calculada donde da 1, las máscaras calculadas donde dan 1 y el atlas de un canal leído donde da 1.', '');
  out.push('| Feed | Pasada | todos | transparentes | fuera de la tarjeta | máscara en 0 | fuente transparente | tarjeta en 1 | máscaras calculadas | máscaras en 1 | atlas de un canal en 1 | capas leídas |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) {
    const c = cnt9(res(id9(fd, 60, 'vk', 'conteo')));
    if (!c) continue;
    for (const ps of ['principal', 'capas/baja']) {
      const R = c.rows.filter((x) => x.pass === ps);
      const s = (k) => R.reduce((a, x) => a + x[k], 0);
      out.push(`| ${fd} | ${ps} | ${f(s('all'), 2)} | ${f(s('out0'), 2)} | ${f(s('card0'), 2)} | ${f(s('mask0'), 2)} | ${f(s('src0'), 2)} | ${f(s('cardOne'), 2)} | ${f(s('maskCalc'), 2)} | ${f(s('maskOne'), 2)} | ${f(s('a8One'), 2)} | ${f(s('layer'), 2)} |`);
    }
  }
  out.push('', `**El techo de vsplit** (con el modelo de costo de la octava): ${FEEDS9.map((fd) => { const x = ceil9(fd); return x ? `${fd} ${f(x.ms, 2)} ms (tarjeta ${f(x.card, 2)}, máscaras ${f(x.mask, 2)}, atlas ${f(x.a8, 2)})` : `${fd} —`; }).join('; ')}. ${S.ceil9 ? (S.ceil9.run ? 'Llega a 0,5 ms: se mide vsplit.' : 'No llega a 0,5 ms: vsplit no se mide.') : ''}`, '');
  out.push('### El Fondo (pantallas por cuadro, de las corridas cronometradas de la base)', '', '| Feed | desenfocado | nítidas | texturas | textos | imágenes | a baja resolución | animado o con pasos |', '|---|---|---|---|---|---|---|---|');
  for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) {
    const r = res(id9(fd, 60, 'vk')) || res(id9(fd, 60, 'all'));
    const x = r && r.x9;
    if (!x) continue;
    out.push(`| ${fd} | ${f(x.fondoDesenf, 3)} | ${f(x.fondoNitidas, 3)} | ${f(x.fondoTexturas, 3)} | ${f(x.fondoTextos, 3)} | ${f(x.fondoImagenes, 3)} | ${f(x.fondoBaja, 3)} | ${f(x.fondoVivo, 3)} |`);
  }
  out.push('');
  // 2. Mezclada
  out.push('## 2. Mezclada: los cuadros perdidos después de las subidas (30 s con lanzamientos, 3 veces)', '', '| Corrida | fps | perdidos | perdidos al subir (scroll / lanzamientos) | programas creados por cuadro | ms creando programas por cuadro | cuadros después de crear programas | perdidos en esos cuadros |', '|---|---|---|---|---|---|---|---|');
  for (const n of ['vk', 'vocc', 'vmesh2', 'vfast', 'vwarm']) for (const k of ['m1', 'm2', 'm3']) {
    const r = res(id9('mezclada', 60, n, k));
    if (!r) continue;
    const x = r.x9 || {};
    out.push(`| ${n}${k ? ` (${k})` : ''} | ${f(fps7(r, 'vk'))} | ${f(drop7(r, 'vk'))} % | ${f(r.upLost, 0)} / ${f(r.upLostF, 0)} | ${f(x.programasNuevos, 3)} | ${f(x.programasMs, 3)} | ${f(x.progFrames, 0)} | ${f(x.progLost, 0)} |`);
  }
  out.push('', S.warm9 != null ? `Programas creados al pasar: ${S.warm9 ? 'sí, se pierden cuadros en los que se crean: se prueba vwarm (los programas de antes, al empezar, con la caché de pipelines)' : 'no se pierden cuadros por eso'}.` : '', '');
  // 3. cada parte
  out.push('## 3. Cada parte, sumada a la base (60 Hz, 10 s)', '', 'fps (perdidos) · GPU media / p95 [diferencia con la base] · pasadas (medias, ms) · CPU del hilo de render (media) · llamadas, tramos y programas por cuadro · memoria (PSS y gráficos, máximos, MB).', '');
  const row = (id, n, b) => {
    const r = res(id);
    if (!r) return null;
    if (r.crash) return `| ${id.slice(3)} | se cerró: ${r.crash} ||||||||||||`;
    const sk = n === 'skia';
    const g = gpu7(r, sk ? 'skia' : 'vk');
    const p = r.vk ? r.vk.pasadas : null;
    const x8 = r.x8 || {};
    return `| ${id.slice(3)} | ${f(fps7(r, sk ? 'skia' : 'vk'))} | ${f(drop7(r, sk ? 'skia' : 'vk'))} % | ${f(g[0], 2)}${!sk && b && n !== 'vk' ? ` [${dl(g[0], gpu7(b, 'vk')[0]).trim()}]` : ''} | ${f(g[1], 2)} | ${p ? f(p.principal[1], 2) : '—'} | ${p ? f(p.capas[1], 2) : '—'} | ${p ? f(p.baja[1], 2) : '—'} | ${f(cpu7(r, sk ? 'skia' : 'vk'), 2)} | ${r.vk ? f(r.vk.calls) : f((r.c4 || {}).calls)} | ${f(x8.items)} | ${f(x8.programs)} | ${f(r.pss, 0)} / ${f(r.gfx, 0)} |`;
  };
  const head = '| Corrida | fps | perdidos | GPU media | GPU p95 | principal | capas | baja | CPU | llamadas | tramos | programas | memoria |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|';
  for (const fd of FEEDS9) {
    const b = res(id9(fd, 60, 'vk'));
    out.push(`### ${fd}`, '', head);
    for (const [n, k] of [['skia', ''], ['vk', ''], ['vlclear', ''], ['vknock', ''], ['vrs', ''], ['skia', '2'], ['vdyn', ''], ['vdynfs', ''], ['vsplit', ''], ['skia', '3']]) { const l = row(id9(fd, 60, n, k), n, b); if (l) out.push(l); }
    out.push('');
    const extra = [];
    const X = (n) => { const r = res(id9(fd, 60, n)); return r && r.x9; };
    const xb = X('vk');
    if (xb) extra.push(`capas por cuadro (base): ${f(xb.capas, 1)}, de 2 piezas ${f(xb.capas2, 1)}, de 3 piezas ${f(xb.capas3, 1)}; páginas de capas ${f(xb.paginasCapas, 1)}, textura de baja resolución ${f(xb.bajaKB / 1024, 1)} MB`);
    if (X('vlclear')) extra.push(`vlclear: ${f(X('vlclear').lclearVueltas, 1)} vueltas sin cargar y ${f(X('vlclear').lclearConCarga, 1)} que tienen que cargar, por cuadro`);
    if (X('vknock')) extra.push(`vknock: ${f(X('vknock').knockCapas, 1)} capas reemplazadas (${f(X('vknock').knockPiezas, 1)} piezas) por cuadro`);
    for (const n of ['vdyn', 'vdynfs']) { const x = X(n); if (x) extra.push(`${n}: ${f(100 * x.dyn09 / Math.max(1e-9, x.dynCuadros), 0)} % de los cuadros a 0,9, ${f(x.dynCambios * x.frames, 0)} cambios en ${f(x.frames, 0)} cuadros; lo que tarda un cambio (ms): ${x.dynMs && x.dynMs.n ? `${f(x.dynMs.med, 2)} (mediana), ${f(x.dynMs.p95, 2)} (p95)` : '—'}`); }
    if (X('vsplit')) { const x = X('vsplit'); extra.push(`vsplit: ${f(x.splitCajas, 1)} cajas en ${f(x.splitPedazos, 1)} pedazos (${f(x.splitCentros, 1)} centros planos, ${f(x.splitAdentro, 1)} partes sin máscara, ${f(x.splitAfuera, 1)} enteras fuera del contenedor), ${f(x.splitPlanos, 3)} pantallas de centros planos, ${f(x.splitMs, 3)} ms de CPU por cuadro`); }
    if (extra.length) out.push(...extra.map((e) => `- ${e}`), '');
  }
  if (S.dyn9) out.push(`Para todas juntas, la resolución dinámica con ${S.dyn9 === 'vdyn' ? 'la pasada propia' : 'setFixedSize'}.`, '');
  if (S.warmBase9) out.push('Desde el paso 3, la base lleva `vwarm` (el arreglo de los cuadros perdidos de Mezclada, paso 2).', '');
  {
    const apart = Object.keys(S.jobs).filter((k) => k.startsWith('t9-') && k.includes('~vacia')).length;
    const marked = Object.keys(S.jobs).filter((k) => k.startsWith('t9-') && !k.includes('~') && S.jobs[k].vacios);
    out.push(`Posts vacíos: una corrida en la que más de ${VACIOS9} posts entran en pantalla sin nada armado no vale y se repite. Corridas apartadas por eso: ${apart}. Marcadas (no valieron en 3 intentos): ${marked.length ? marked.join(', ') : 'ninguna'}.`, '');
  }
  // 4. todas juntas
  out.push('## 4. Todas juntas (30 s, con lanzamientos)', '', `all: la base con \`${all9().join(', ')}\`.`, '', head);
  for (const hz of [60, 120]) for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) { const l = row(id9(fd, hz, 'all'), 'all', res(id9(fd, 60, 'vk'))); if (l) out.push(l.replace(`| ${fd}-${hz}-all`, `| ${fd} a ${hz} Hz`)); }
  out.push('');
  if (S.limits9) out.push('## 5. Barridos (todas juntas, 60 Hz)', '', '```', JSON.stringify(S.limits9, null, 1), '```', '');
  const mz = res(id9('mezclada', 60, 'all'));
  const ex = res(id9('extrema', 60, 'all'));
  const ex120 = res(id9('extrema', 120, 'all'));
  out.push('## Criterio', '', `A 60 Hz con todas juntas: Mezclada ${mz && !mz.crash ? `${f(fps7(mz, 'vk'))} fps, ${f(drop7(mz, 'vk'))} % perdidos` : '—'}; Toda extrema ${ex && !ex.crash ? `${f(fps7(ex, 'vk'))} fps, ${f(drop7(ex, 'vk'))} % perdidos` : '—'}. A 120 Hz, Toda extrema: ${ex120 && !ex120.crash ? `${f(fps7(ex120, 'vk'))} fps, ${f(drop7(ex120, 'vk'))} % perdidos` : '—'}. Verificación: ${ok9(cj && cj.res) ? 'aprobada' : 'no aprobada'}. ${pass9(mz) && pass9(ex) && ok9(cj && cj.res) ? '**Aprueba.**' : '**No aprueba.**'}`, '');
  writeFileSync(new URL('resumen-9.md', DIR), out.join('\n'));
  log('resumen en', new URL('resumen-9.md', DIR).pathname);
}
// p9sdp: deja la feed andando con las opciones, a 60 Hz, deslizando sin medir, hasta que se aprieta Enter (para las
// capturas a mano con Snapdragon Profiler; la app tiene que estar armada depurable: tools/t3/rebuild.sh sdp)
async function sdp9(feed, opts) {
  await ensureDevice();
  const o = opts ? opt9(opts) : opt9('vk');
  sh('am', 'force-stop', NEW.pkg);
  sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${NEW.scheme}://ver?feed=${feed}&mode=C&hz=60&cap=48&opt=${o}'`, NEW.pkg);
  const dbg = /debuggable/.test(sh('dumpsys', 'package', NEW.pkg).split('\n').find((l) => /flags=\[/.test(l)) || '');
  log(`andando: ${feed} con ${o} a 60 Hz, deslizando sin medir${dbg ? '' : ' (OJO: la app instalada no es depurable; para capturar con Snapdragon Profiler, tools/t3/rebuild.sh sdp)'}. Cuando termines de capturar, apretá Enter.`);
  const [Wd, Hd] = (sh('wm', 'size').match(/(\d+)x(\d+)/) || [0, 1080, 2400]).slice(1).map(Number);
  const dpi = +(sh('wm', 'density').match(/(\d+)\s*$/) || [0, 400])[1] / 160;
  let stop = false;
  process.stdin.resume();
  process.stdin.once('data', () => { stop = true; });
  await wait(6000);
  while (!stop) {
    await new Promise((r) => { const p = spawn(ADB, ['shell', 'app_process', '-cp', '/data/local/tmp/inject.dex', '/', 'Inject', 'scroll', '20', String(Math.round(800 * dpi)), String(Wd), String(Hd), '0.25'], { stdio: 'ignore', windowsHide: true }); p.on('exit', r); });
  }
  process.stdin.pause();
  log('captura terminada: cierro la app');
  sh('am', 'force-stop', NEW.pkg);
}

// ---------- décima prueba ("Décima prueba de rendimiento" en docs/tecnologia.md) ----------
// La base: la de la novena con vwarm, a resolución completa. Las opciones: vlowm (lo que se transforma en el Fondo, a
// baja resolución), vsclear (el desenfoque en vivo sin cargar memoria) y vscr (lo que queda fuera de la pantalla).
// Cada corrida trae su registro por cuadro (<id>.scroll.csv, <id>.fling.csv), que se resume acá (fr10).
const VK10 = `${VK9},vwarm`;
const FEEDS10 = ['extrema', 'varios', 'mezclada'];
const COMBOS10 = ['vk', 'vlowm', 'vlowm.vsclear'];
const opt10 = (name) => (name === 'skia' ? SK7 : name === 'vk' ? VK10 : `${VK10},${name.split('.').join(',')}`);
const id10 = (f, hz, name, k = '') => `t10-${f}-${hz}-${name}${k ? `-${k}` : ''}`;
const VACIOS10 = 2;
// el registro por cuadro de una corrida, resumido. Cada cuadro perdido se le cuenta al cuadro anterior (el que tardó), y
// su motivo sale de ese cuadro: GPU (ese cuadro o el anterior pasó el presupuesto en la GPU, o el hilo esperó a la GPU
// más de un cuarto del cuadro), CPU (el hilo trabajó más de 3/4 del cuadro en tiempo de CPU), sin núcleo (el trabajo, en
// tiempo de reloj y sin las esperas, pasa al de CPU en más de 0,3 cuadros) o pantalla (nada de lo anterior). Los
// perdidos en la pantalla salen de cuándo se mostró cada cuadro (VK_GOOGLE_display_timing), si el sistema lo informa;
// si no, los del hilo de render.
function frames10(file, hz) {
  if (!existsSync(file)) return null;
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  const head = lines.shift().split(',');
  const R = lines.map((l) => { const v = l.split(',').map(Number); const o = {}; head.forEach((h, k) => { o[h] = v[k]; }); return o; });
  const N = R.length;
  if (N < 10) return null;
  const per = 1000 / hz;
  // perdidos en la pantalla (por la presentación) y en el hilo
  const presOk = R.filter((r) => r.pres > 0).length / N > 0.8;
  const lostAt = new Array(N).fill(0);
  let lostScr = 0, lostThr = 0;
  for (let k = 1; k < N; k++) {
    lostThr += R[k].lost;
    if (presOk && R[k].pres > 0 && R[k - 1].pres > 0) {
      const l = Math.max(0, Math.round((R[k].pres - R[k - 1].pres) / 1e6 / per) - 1);
      lostScr += l;
      lostAt[k - 1] += l;
    } else if (!presOk) lostAt[k - 1] += R[k].lost;
  }
  if (!presOk) lostScr = null;
  // (scroll parejo) lo que se ve: el avance de cada cuadro por el tiempo que pasó en la pantalla, contra la mediana de 5
  const mov = { n: 0, quietos: 0, disparejos: 0, corto: 0, demora: 0 };
  {
    const T = (r) => (presOk ? r.pres : r.vsync) / 1e6;
    const V = R.map((r, k) => { const d = k ? T(r) - T(R[k - 1]) : 0; return d > 1 && d < 100 ? (r.y - R[k - 1].y) / d : null; });
    for (let k = 1; k < N; k++) {
      if (V[k] == null) continue;
      const d = T(R[k]) - T(R[k - 1]);
      if (d < 0.75 * per) mov.corto++;
      if (presOk && Math.abs((R[k].pres - R[k].vsync) - (R[k - 1].pres - R[k - 1].vsync)) > 4e6) mov.demora++;
      const W = V.slice(Math.max(1, k - 2), k + 3).filter((x) => x != null).sort((a, b) => a - b);
      const m = W[W.length >> 1];
      if (W.length < 5 || Math.abs(m) < 0.3) continue;
      mov.n++;
      if (R[k].y === R[k - 1].y) mov.quietos++;
      if (Math.abs(V[k] - m) > 0.25 * Math.abs(m)) mov.disparejos++;
    }
    const pc = (a, b) => (b ? +((100 * a) / b).toFixed(1) : null);
    const lat = R.filter((r) => r.pres > 0).map((r) => (r.pres - r.vsync) / 1e6).sort((a, b) => a - b);
    mov.pct = { quietos: pc(mov.quietos, mov.n), disparejos: pc(mov.disparejos, mov.n), corto: pc(mov.corto, N), demora: pc(mov.demora, N), latMed: lat.length ? +lat[lat.length >> 1].toFixed(1) : null };
  }
  const why = { gpu: 0, cpu: 0, sinNucleo: 0, pantalla: 0 };
  const whyOf = (p) => {
    const r = R[p], q = p > 0 ? R[p - 1] : null;
    if (r.gpu > per || (q && q.gpu > per) || r.esp_gpu > per / 4) return 'gpu';
    if (r.cpu > 0.75 * per) return 'cpu';
    if (r.reloj - r.esp_gpu - r.esp_buf - r.cpu > 0.3 * per) return 'sinNucleo';
    return 'pantalla';
  };
  const cross = {};
  const band = {};
  for (let p = 0; p < N; p++) {
    const r = R[p];
    const up = r.up_kb > 0 || (p > 0 && R[p - 1].up_kb > 0);
    const key = `${r.morph ? 'T' : '-'}${up ? 'S' : '-'}${r.busy > 0 || r.pump > 0 ? 'A' : '-'}${r.posts > 1 ? '2' : '1'}`;
    const c = (cross[key] = cross[key] || { n: 0, lost: 0, why: { gpu: 0, cpu: 0, sinNucleo: 0, pantalla: 0 } });
    c.n++;
    if (lostAt[p] > 0) {
      const w = whyOf(p);
      why[w] += lostAt[p];
      c.lost += lostAt[p];
      c.why[w] += lostAt[p];
      const b = Math.floor(r.y / 250) * 250;
      band[b] = (band[b] || 0) + lostAt[p];
    }
  }
  const mean = (arr, f) => { const v = arr.map(f).filter((x) => x != null && x >= 0 && !Number.isNaN(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const pct = (arr, f, q) => { const v = arr.map(f).filter((x) => x != null && x >= 0).sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(q * v.length))] : null; };
  const grp = (sel) => {
    const L = R.filter((r, p) => sel(r, p) && r.gpu >= 0);
    return {
      n: L.length, gpu: mean(L, (r) => r.gpu), p95: pct(L, (r) => r.gpu, 0.95), sub: mean(L, (r) => r.g_sub), suave: mean(L, (r) => r.g_suave), baja: mean(L, (r) => r.g_baja),
      capas: mean(L, (r) => r.g_capas), princ: mean(L, (r) => r.g_princ),
    };
  };
  const totLost = presOk ? lostScr : lostThr;
  return {
    frames: N, hz, presOk, lostScr, lostThr, lostPct: (100 * totLost) / (N + totLost), why, cross, band,
    morphPct: (100 * R.filter((r) => r.morph).length) / N, mfigs: mean(R.filter((r) => r.morph), (r) => r.mfigs),
    morphLostPct: (() => { let n = 0, l = 0; for (let p = 0; p < N; p++) if (R[p].morph) { n++; l += lostAt[p]; } return (100 * l) / Math.max(1, n + l); })(),
    restLostPct: (() => { let n = 0, l = 0; for (let p = 0; p < N; p++) if (!R[p].morph) { n++; l += lostAt[p]; } return (100 * l) / Math.max(1, n + l); })(),
    gT: grp((r) => r.morph), gN: grp((r) => !r.morph), gTL: grp((r, p) => r.morph && lostAt[p] > 0), gTO: grp((r, p) => r.morph && !lostAt[p]),
    gNL: grp((r, p) => !r.morph && lostAt[p] > 0), gAll: grp(() => true),
    cpu: {
      nodos: mean(R, (r) => r.nodos), grabar: mean(R, (r) => r.grabar), enviar: mean(R, (r) => r.enviar), presentar: mean(R, (r) => r.presentar),
      espGpu: mean(R, (r) => r.esp_gpu), espBuf: mean(R, (r) => r.esp_buf), reloj: mean(R, (r) => r.reloj), cpu: mean(R, (r) => r.cpu),
      trabajo: mean(R, (r) => r.nodos + r.grabar + r.enviar),
    },
    upKB: mean(R, (r) => r.up_kb), buildPct: (100 * R.filter((r) => r.busy > 0 || r.pump > 0).length) / N, posts2Pct: (100 * R.filter((r) => r.posts > 1).length) / N,
    // (paso 1) los cuadros con carga (subida o armado en curso) y los KB por segundo subidos
    loadPct: (100 * R.filter((r) => r.up_kb > 0 || r.busy > 0 || r.pump > 0).length) / N, upPct: (100 * R.filter((r) => r.up_kb > 0).length) / N,
    mov,
    kbps: R.reduce((a, r) => a + r.up_kb, 0) / Math.max(0.001, (R[N - 1].t - R[0].t) / 1000),
    upInMorphPct: (100 * R.filter((r) => r.morph).reduce((a, r) => a + r.up_kb, 0)) / Math.max(0.001, R.reduce((a, r) => a + r.up_kb, 0)),
  };
}
async function m10(f, hz, name, { secs = SECS, fling = 10, k = '' } = {}) {
  const id = id10(f, hz, name, k);
  const r = await measure(id, f, 'C', secs, { ...NEW, hz, opt: opt10(name), fling });
  const j = S.jobs[id];
  if (j && !j.fr && r && !r.crash) {
    j.fr = frames10(new URL(`${id}.scroll.csv`, DIR), hz);
    j.frF = frames10(new URL(`${id}.fling.csv`, DIR), hz);
    save();
  }
  return r;
}
const res10 = (id) => (S.jobs[id] || {}).res;
const fr10 = (id) => (S.jobs[id] || {}).fr;
const med = (a) => { const v = a.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
// la mediana de las 3 corridas de una combinación en una feed: fps y perdidos en la pantalla, posts vacíos, GPU, CPU
function comb10(f, name, hz = 60, ks = ['r1', 'r2', 'r3']) {
  const L = ks.map((k) => res10(id10(f, hz, name, k))).filter((r) => r && !r.crash);
  const F = ks.map((k) => fr10(id10(f, hz, name, k))).filter(Boolean);
  if (!L.length) return null;
  return {
    n: L.length, fps: med(L.map((r) => fps7(r, 'vk'))), drop: med(L.map((r) => drop7(r, 'vk'))), drops: L.map((r) => drop7(r, 'vk')),
    vac: med(L.map((r) => r.nodraft)), vacs: L.map((r) => r.nodraft), vacF: med(L.map((r) => r.nodraftF)),
    gpu: med(L.map((r) => (r.vk ? r.vk.gpu[1] : null))), gpus: L.map((r) => (r.vk ? r.vk.gpu[1] : null)), p95: med(L.map((r) => (r.vk ? r.vk.gpu[2] : null))),
    princ: med(L.map((r) => (r.vk ? r.vk.pasadas.principal[1] : null))), capas: med(L.map((r) => (r.vk ? r.vk.pasadas.capas[1] : null))),
    baja: med(L.map((r) => (r.vk ? r.vk.pasadas.baja[1] : null))), suave: med(L.map((r) => (r.vk ? r.vk.pasadas.suave[1] : null))),
    gT: med(F.map((x) => x.gT.gpu)), gN: med(F.map((x) => x.gN.gpu)), gTp95: med(F.map((x) => x.gT.p95)), gTprinc: med(F.map((x) => x.gT.princ)), gTbaja: med(F.map((x) => x.gT.baja)), gTsuave: med(F.map((x) => x.gT.suave)), gTcapas: med(F.map((x) => x.gT.capas)),
    lostT: med(F.map((x) => x.morphLostPct)), lostN: med(F.map((x) => x.restLostPct)),
    trabajo: med(F.map((x) => x.cpu.trabajo)), nodos: med(F.map((x) => x.cpu.nodos)), cpuThr: med(F.map((x) => x.cpu.cpu)),
    x9: L[0].x9 || null, pss: med(L.map((r) => r.pss)),
  };
}
const pass10 = (c) => !!c && c.drop != null && c.drop < 5 && c.vac != null && c.vac <= VACIOS10;
const passBoth10 = (name, ks) => pass10(comb10('extrema', name, 60, ks)) && pass10(comb10('mezclada', name, 60, ks));
const PHONE_IMG10 = '/sdcard/Android/data/com.soulnet.spike3/files/t10';
async function pngDiff0(a, b) {
  const { PNG } = await import('pngjs');
  const A = PNG.sync.read(readFileSync(a));
  const B = PNG.sync.read(readFileSync(b));
  if (A.width !== B.width || A.height !== B.height) return { error: 'tamaños distintos' };
  let n0 = 0, max = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    let d = 0;
    for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(A.data[i + c] - B.data[i + c]));
    if (d > 0) n0++;
    if (d > max) max = d;
  }
  return { distintos: n0, pct: (100 * n0) / (A.width * A.height), maxDelta: max };
}
// 0. la verificación: la cuenta; la base y cada opción contra Skia (criterio de los bordes) en los lugares de siempre;
//    vlowm contra la base a un cuarto, la mitad y tres cuartos de una transformación (media en lo desenfocado, 2 niveles
//    como mucho); vsclear y vscr, ningún píxel distinto de la base (vscr además con un post entrando por abajo, eb, y otro
//    saliendo por arriba, lt)
async function check10(id) {
  const j = S.jobs[id];
  if (j && j.status === 'done') return j.res;
  log(`▶ ${id} (la cuenta; la base, vlowm, vsclear y vscr contra Skia; vlowm contra la base en la transformación; vsclear y vscr contra la base)`);
  await ensureDevice();
  sh('rm', '-rf', PHONE_IMG10);
  const short = {};
  const r0 = await checkRun(new URL(`${id}.json`, DIR), ['only=cuenta'], 900);
  for (const c of r0.checks || []) short[c.what] = { ok: c.ok, bad: c.bad, maxDiff: c.maxDiff, n: c.checks || (c.results || []).length };
  if (!short.cuenta) short.cuenta = { ok: false, msg: r0.crash ? `no llegó: ${String(r0.crash).slice(0, 120)}` : 'no llegó' };
  const img = [];
  const miss = [];
  const OPTS = ['vlowm', 'vsclear', 'vscr'];
  for (const f of ['mezclada', 'extrema', 'varios']) {
    for (const [tag, ks, iopts] of [['lugares', '0.1,0.45,0.8', [B9N, ...OPTS.map((o) => `${B9N}.${o}`)]], ['transf', 'm25,m50,m75,eb,lt', [B9N, ...OPTS.map((o) => `${B9N}+${o}`)]]]) {
      const r = await checkRun(new URL(`${id}-imagen-${f}-${tag}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${SK7}`, `iopts=${iopts.join(',')}`, `dir=${PHONE_IMG10}`, `ks=${ks}`], 3600);
      const c = (r.checks || []).find((x) => x.what === 'imagen');
      if (!c) { miss.push(`${f} ${tag}: ${r.crash ? String(r.crash).slice(0, 80) : 'no llegó'}`); continue; }
      for (const x of c.results.filter((y) => y.opt !== 'inc')) {
        const b = x.b || {};
        img.push({ feed: f, tag, opt: x.opt.split(B9N).join('base'), at: x.at, ok: x.ok, diff: x.diff, over8Pct: x.over8Pct, maxDelta: x.maxDelta, blurPct: x.blurPct, blurMean: x.blurMean, over8NoBlurPct: x.over8NoBlurPct, vs: b.vs || null });
      }
      log(`  imagen ${f} ${tag}: ${c.ok ? 'ok' : `FALLA (${c.bad})`}`);
    }
  }
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  adb(['pull', `${PHONE_IMG10}/.`, imgDir.pathname.replace(/^\/([A-Z]:)/, '$1')], 900000);
  // vsclear y vscr contra la base, píxel a píxel (en los dos juegos de lugares)
  const same = [];
  for (const o of ['vsclear', 'vscr']) for (const f of ['mezclada', 'extrema', 'varios']) for (const at of ['10', '45', '80', 'm25', 'm50', 'm75', 'eb', 'lt']) {
    const sep = /^\d+$/.test(at) ? '.' : '+';
    const a = new URL(`${f}-ui-${at}-${B9N}.png`, imgDir);
    const b = new URL(`${f}-ui-${at}-${B9N}${sep}${o}.png`, imgDir);
    if (!existsSync(a) || !existsSync(b)) { same.push({ opt: o, feed: f, at, error: 'sin captura', ok: false }); continue; }
    const d = await pngDiff0(a, b);
    same.push({ opt: o, feed: f, at, ...d, ok: !d.error && d.distintos === 0 });
  }
  // vlowm contra la base en la transformación: la diferencia media en lo desenfocado (cmpSnaps), 2 niveles como mucho
  const lowm = img.filter((x) => x.tag === 'transf' && x.opt === 'base+vlowm' && /^m/.test(String(x.at)));
  const vsBad = img.filter((x) => x.vs && !x.vs.ok).length;
  const vsSkia = img.filter((x) => !x.opt.includes('+'));
  short.imagen = { ok: !miss.length && vsSkia.length > 0 && vsSkia.every((x) => x.ok), bad: vsSkia.filter((x) => !x.ok).length, n: vsSkia.length, ...(miss.length ? { faltan: miss } : {}) };
  short.vs = { ok: vsBad === 0, bad: vsBad };
  short.vlowm = { ok: lowm.length === 9 && lowm.every((x) => x.blurMean == null || x.blurMean <= 2), n: lowm.length, peor: Math.max(...lowm.map((x) => x.blurMean || 0)) };
  for (const o of ['vsclear', 'vscr']) { const l = same.filter((x) => x.opt === o); short[o] = { ok: l.length > 0 && l.every((x) => x.ok), bad: l.filter((x) => !x.ok).length, n: l.length }; }
  S.jobs[id] = { status: 'done', res: short, img, same, at: stamp() };
  if (!S.order.includes(id)) S.order.push(id);
  save();
  log(`■ ${id}: ${JSON.stringify(short)}`);
  return short;
}
// (no es del documento) "ningún píxel distinto" de vsclear y vscr contra la base se juzga con el ruido de la captura: dos
// capturas de la misma base ya difieren en hasta 40 píxeles de 1 nivel (casi siempre en la fila de arriba; ver p10ruido).
// Pasan si cada diferencia con la base es de 1 nivel como mucho y no tiene más píxeles que la mayor de la base consigo misma
function same10(o) {
  const cj = S.jobs['t10-check'];
  const R = S.ruido10;
  if (!cj || !cj.same || !R || !R.length) return null;
  const nMax = Math.max(...R.map((x) => x.distintos || 0)), dMax = Math.max(...R.map((x) => x.maxDelta || 0));
  const L = cj.same.filter((x) => x.opt === o);
  return { ok: L.length > 0 && L.every((x) => !x.error && x.distintos <= nMax && x.maxDelta <= dMax), n: L.length, distintos: L.filter((x) => x.distintos > 0).length, ruido: { pixeles: nMax, niveles: dMax } };
}
const ok10 = (c) => c && ['cuenta', 'imagen', 'vs', 'vlowm'].every((w) => c[w] && c[w].ok) && ['vsclear', 'vscr'].every((w) => (c[w] && c[w].ok) || (same10(w) || {}).ok);
// la mejor combinación del paso 2 (y la del 2b): la que aprueba en Mezclada y Toda extrema; entre las que aprueban (o, si
// ninguna, entre todas), la de menos cuadros perdidos en Toda extrema (mediana)
function best10(names, ks) {
  let b = null;
  for (const n of names) {
    const ex = comb10('extrema', n, 60, ks), mz = comb10('mezclada', n, 60, ks);
    if (!ex || !mz) continue;
    const ok = pass10(ex) && pass10(mz);
    const sc = [ok ? 0 : 1, ex.drop + mz.drop / 10];
    if (!b || sc[0] < b.sc[0] || (sc[0] === b.sc[0] && sc[1] < b.sc[1])) b = { n, sc, ok };
  }
  return b;
}
function report10() {
  const f = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const out = ['# Décima prueba de rendimiento (resultados)', '',
    `Base: \`${VK10}\` (con los arreglos 1 y 3, a resolución completa). fps y perdidos: los de la pantalla (SurfaceFlinger), en el scroll de 30 s; posts vacíos: los del scroll (entre paréntesis, los de los lanzamientos). GPU (ms por cuadro): consultas de tiempo de Vulkan. Todas las corridas con el cargador puesto y la batería por encima del 90 %.`, ''];
  const cj = S.jobs['t10-check'];
  out.push('## 0. Verificación', '', '```', JSON.stringify(cj ? cj.res : null), '```', '', `Con el ruido de la captura (la base contra sí misma): vsclear ${JSON.stringify(same10('vsclear'))}, vscr ${JSON.stringify(same10('vscr'))}.`, '');
  if (S.ruido10) out.push(`La base contra sí misma (tres capturas en los 8 lugares de las 3 feeds): ${S.ruido10.filter((x) => x.distintos > 0).length} de ${S.ruido10.length} pares con píxeles distintos: ${JSON.stringify(S.ruido10.filter((x) => x.distintos > 0).map((x) => [x.f, x.at, x.par, x.distintos, x.maxDelta]))}.`, '');
  if (cj && cj.img) {
    out.push('| Feed | Lugar | Opción | Aprueba | > 8 niveles | fuera de lo desenfocado | media en lo desenfocado | mayor diferencia | shader de vértices |', '|---|---|---|---|---|---|---|---|---|');
    for (const x of cj.img) out.push(`| ${x.feed} | ${typeof x.at === 'number' ? `${Math.round(x.at * 100)} %` : x.at} | ${x.opt} | ${x.ok ? 'sí' : '**no**'} | ${f(x.over8Pct, 3)} % | ${f(x.over8NoBlurPct, 3)} % | ${f(x.blurMean, 2)} | ${f(x.maxDelta, 0)} | ${x.vs ? (x.vs.ok ? 'ok' : '**no**') : '—'} |`);
    out.push('', '`vsclear` y `vscr` contra la base, píxel a píxel (ningún píxel distinto):', '', '| Opción | Feed | Lugar | píxeles distintos | mayor diferencia | Aprueba |', '|---|---|---|---|---|---|');
    for (const x of cj.same || []) out.push(`| ${x.opt} | ${x.feed} | ${x.at} | ${f(x.distintos, 0)} | ${f(x.maxDelta, 0)} | ${x.ok ? 'sí' : `**no**${x.error ? ` (${x.error})` : ''}`} |`);
    out.push('');
  }
  const ran = S.order.filter((id) => id.startsWith('t10-') && id !== 't10-check').map((id) => [id, res10(id)]).filter(([, r]) => r && r.bat);
  if (ran.length) {
    out.push('## Condiciones (cada corrida)', '', '| Corrida | batería antes | cargador | temperatura antes → después |', '|---|---|---|---|');
    for (const [id, r] of ran) out.push(`| ${id.slice(4)} | ${r.bat[0]} % | ${r.bat[1] ? 'sí' : 'no'} | ${r.before ? f(r.before.temp) : '—'} → ${f(r.temp)} °C |`);
    out.push('');
  }
  const head = '| Combinación | fps (mediana) | perdidos: mediana (las 3) | posts vacíos (lanzamientos) | GPU media (las 3) | GPU p95 | principal / capas / baja / suave | GPU en la transformación: media, p95 · principal / baja / suave | GPU fuera de ella | perdidos en la transformación / fuera | CPU del hilo: trabajo (nodos) · CPU real | Aprueba |\n|---|---|---|---|---|---|---|---|---|---|---|---|';
  const row = (fd, n, ks) => {
    const c = comb10(fd, n, 60, ks);
    if (!c) return null;
    return `| ${n === 'vk' ? 'base' : n} | ${f(c.fps)} | ${f(c.drop)} % (${c.drops.map((x) => f(x)).join(', ')}) | ${f(c.vac, 0)} (${f(c.vacF, 0)}) | ${f(c.gpu, 2)} (${c.gpus.map((x) => f(x, 2)).join(', ')}) | ${f(c.p95, 2)} | ${f(c.princ, 2)} / ${f(c.capas, 2)} / ${f(c.baja, 2)} / ${f(c.suave, 2)} | ${f(c.gT, 2)}, ${f(c.gTp95, 2)} · ${f(c.gTprinc, 2)} / ${f(c.gTbaja, 2)} / ${f(c.gTsuave, 2)} | ${f(c.gN, 2)} | ${f(c.lostT)} % / ${f(c.lostN)} % | ${f(c.trabajo, 2)} (${f(c.nodos, 2)}) · ${f(c.cpuThr, 2)} | ${pass10(c) ? 'sí' : 'no'} |`;
  };
  out.push('## 2. Los dos cambios (30 s con lanzamientos, 3 corridas intercaladas)', '');
  for (const fd of FEEDS10) {
    out.push(`### ${fd}`, '', head);
    for (const n of COMBOS10) { const l = row(fd, n); if (l) out.push(l); }
    out.push('');
  }
  if (S.best10) out.push(`Mejor combinación del paso 2: \`${S.best10.n}\` (${S.best10.ok ? 'aprueba' : 'no aprueba'}).`, '');
  if (S.best10) {
    out.push('## 2b. Lo que queda fuera de la pantalla (30 s con lanzamientos, 3 corridas intercaladas)', '');
    const b = S.best10.n;
    for (const fd of FEEDS10) {
      out.push(`### ${fd}`, '', head);
      for (const n of [b, `${b === 'vk' ? '' : `${b}.`}vscr`.replace(/^\./, '')]) { const l = row(fd, n, ['s1', 's2', 's3']); if (l) out.push(l); }
      out.push('');
    }
    if (S.final10) out.push(`Combinación elegida (pasos 2 y 2b): \`${S.final10}\`. ${S.vscrWhy10 || ''}`, '');
  }
  // el Fondo y lo que queda afuera, por feed (de la primera corrida de cada combinación)
  out.push('## El Fondo y lo que queda fuera de la pantalla (pantallas o cantidades por cuadro)', '', '| Feed | Combinación | desenfocado en total | a baja resolución | se transforma | se transforma y va a baja | tramos que no convienen | tramos a más de ¼ | elementos de los posts (afuera) | figuras del Fondo (afuera) | figuras que se transforman |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const fd of FEEDS10) for (const n of [...COMBOS10, ...(S.best10 ? [`${S.best10.n === 'vk' ? '' : `${S.best10.n}.`}vscr`.replace(/^\./, '')] : [])]) {
    const r = res10(id10(fd, 60, n, 'r1')) || res10(id10(fd, 60, n, 's1'));
    const x = r && r.x9;
    if (!x) continue;
    out.push(`| ${fd} | ${n === 'vk' ? 'base' : n} | ${f(x.fondoDesenfTotal, 2)} | ${f(x.fondoBaja, 2)} | ${f(x.fondoTransf, 2)} | ${f(x.fondoTransfBaja, 2)} | ${f(x.tramosNoConvienen, 2)} | ${f(x.tramosMasDe4, 2)} | ${f(x.postEls, 0)} (${f(x.postElsAfuera, 0)}) | ${f(x.fondoFigs, 1)} (${f(x.fondoFigsAfuera, 1)}) | ${f(x.fondoFigsTransf, 1)} |`);
  }
  out.push('');
  // la tabla cruzada y los motivos, sumando las corridas de cada combinación
  out.push('## Por qué se pierden los cuadros (registro por cuadro, scroll, sumando las corridas)', '', 'Clave: T se transforma el Fondo, S hubo subida (en ese cuadro o el anterior), A el armado en curso, 1 o 2 posts en pantalla (2: más de uno). Perdidos: los de la pantalla, si el sistema informa cuándo se mostró cada cuadro; si no, los del hilo de render.', '');
  const ids = S.order.filter((id) => /^t10-(extrema|varios|mezclada)-60-/.test(id) && fr10(id));
  const byC = {};
  for (const id of ids) { const k = id.replace(/-(r|s)\d$/, ''); (byC[k] = byC[k] || []).push(fr10(id)); }
  for (const [k, L] of Object.entries(byC)) {
    const cr = {};
    const why = { gpu: 0, cpu: 0, sinNucleo: 0, pantalla: 0 };
    for (const x of L) {
      for (const w of Object.keys(why)) why[w] += x.why[w];
      for (const [c, v] of Object.entries(x.cross)) { const o = (cr[c] = cr[c] || { n: 0, lost: 0 }); o.n += v.n; o.lost += v.lost; }
    }
    const tot = Object.values(why).reduce((a, b) => a + b, 0);
    out.push(`### ${k.slice(4)} (${L.length} corridas; mostrado según la pantalla: ${L.every((x) => x.presOk) ? 'sí' : 'no'})`, '', `Motivos: ${Object.entries(why).map(([w, v]) => `${w} ${v} (${f((100 * v) / Math.max(1, tot), 0)} %)`).join(', ')}.`, '', '| Clave | cuadros | perdidos | se pierde |', '|---|---|---|---|');
    for (const c of Object.keys(cr).sort()) out.push(`| ${c} | ${cr[c].n} | ${cr[c].lost} | ${f((100 * cr[c].lost) / Math.max(1, cr[c].n + cr[c].lost))} % |`);
    out.push('');
  }
  // los posts vacíos
  const vac = [];
  for (const id of S.order.filter((x) => x.startsWith('t10-'))) { const r = res10(id); if (r && r.vac10) for (const v of r.vac10) vac.push({ id: id.slice(4), ...v }); }
  if (vac.length) {
    out.push('## Los posts vacíos (scroll)', '', '| Corrida | post | al entrar (ms de la corrida, scroll) | esperó (ms) | su borrador / armado (ms) | empezó a armarse (ms antes de entrar) | era una mejora | cajas en los hilos / armado en JS / cola | se estaba armando |', '|---|---|---|---|---|---|---|---|---|');
    for (const v of vac) out.push(`| ${v.id} | ${v.i} | ${f(v.t, 0)}, ${f(v.y, 0)} | ${f(v.wait, 0)} | ${f(v.borrador, 0)} / ${f(v.armado, 0)} | ${v.empezo == null ? '—' : f(-v.empezo, 0)} | ${v.sube == null ? '—' : v.sube ? 'sí' : 'no'} | ${v.busy} / ${v.pump} / ${v.queue} | ${(v.armando || []).map((a) => `${a.i}${a.up ? ' (mejora)' : ''} desde hace ${a.desde} ms`).join('; ') || '—'} |`);
    out.push('');
  }
  // 3. los Ejemplos y 120 Hz
  if (S.final10) {
    out.push('## 3. La combinación elegida: los Ejemplos a 60 Hz y las cuatro feeds a 120 Hz (30 s)', '', '| Feed | Hz | fps | perdidos | posts vacíos | GPU media / p95 | principal / capas / baja | trabajo del hilo |', '|---|---|---|---|---|---|---|---|');
    for (const [fd, hz] of [['samples', 60], ['samples', 120], ['mezclada', 120], ['extrema', 120], ['varios', 120]]) {
      const r = res10(id10(fd, hz, S.final10, 'e'));
      if (!r) continue;
      const x = fr10(id10(fd, hz, S.final10, 'e'));
      out.push(`| ${fd} | ${hz} | ${r.crash ? `se cerró: ${r.crash}` : f(fps7(r, 'vk'))} | ${f(drop7(r, 'vk'))} % | ${f(r.nodraft, 0)} (${f(r.nodraftF, 0)}) | ${r.vk ? `${f(r.vk.gpu[1], 2)} / ${f(r.vk.gpu[2], 2)}` : '—'} | ${r.vk ? `${f(r.vk.pasadas.principal[1], 2)} / ${f(r.vk.pasadas.capas[1], 2)} / ${f(r.vk.pasadas.baja[1], 2)}` : '—'} | ${x ? f(x.cpu.trabajo, 2) : '—'} |`);
    }
    out.push('');
  }
  reportCausa10(out);
  const tx = Object.keys(S.jobs).filter((k) => k.startsWith('t10x-'));
  if (tx.length) {
    out.push('## Aparte: la elegida con otro tope del atlas (no es del documento)', '', '| Corrida | perdidos (SF) | posts vacíos (lanzamientos) | GPU media | KB/s subidos | memoria de la app (PSS, MB) |', '|---|---|---|---|---|---|');
    for (const id of tx.sort()) { const j = S.jobs[id]; const r = j.res; out.push(`| ${id.slice(5)} | ${r.sfDrop} % | ${r.nodraft} (${r.nodraftF}) | ${j.fr ? j.fr.gAll.gpu.toFixed(2) : '—'} | ${j.fr ? j.fr.kbps.toFixed(0) : '—'} | ${r.pss} |`); }
    out.push('');
  }
  if (S.limits10) out.push('## 4. Barridos (60 Hz)', '', '```', JSON.stringify(S.limits10, null, 1), '```', '');
  const pass = S.pass10;
  out.push('## Criterio', '', `Verificación: ${ok10(cj && cj.res) ? 'aprobada' : 'no aprobada'}. ${pass == null ? '' : pass ? `**Aprueba** con \`${pass}\`.` : '**No aprueba** ninguna combinación de los pasos 2 y 2b.'}`, '');
  writeFileSync(new URL('resumen-10.md', DIR), out.join('\n'));
  log('resumen en', new URL('resumen-10.md', DIR).pathname);
}
const P10 = {
  // ---------- décima prueba (unas 50 corridas de 30 s más la verificación; 3 a 4 horas sin los barridos) ----------
  async p10() {
    const c = await check10('t10-check');
    // (P10_SIGUE=1: sigue aunque la verificación no apruebe; el resumen la sigue dando por no aprobada)
    if (!ok10(c) && process.env.P10_SIGUE !== '1') { log('LA VERIFICACIÓN FALLÓ: paro', JSON.stringify(c)); report10(); return; }
    // (antes de medir, una corrida corta sin contar por feed con las tres opciones: los programas nuevos quedan en la caché
    //  de vwarm y no se crean en medio de una corrida)
    for (const fd of FEEDS10) await m10(fd, 60, 'vlowm.vsclear.vscr', { secs: 10, fling: 0, k: 'calentar' });
    // 2. la base, vlowm y vlowm con vsclear, intercaladas (el orden rota en cada vuelta)
    for (let r = 1; r <= 3; r++) {
      for (const fd of FEEDS10) {
        const L = COMBOS10.map((_, q) => COMBOS10[(q + r - 1) % COMBOS10.length]);
        for (const n of L) await m10(fd, 60, n, { k: `r${r}` });
      }
      report10();
    }
    if (!S.best10) { S.best10 = best10(COMBOS10, ['r1', 'r2', 'r3']); save(); log(`mejor del paso 2: ${JSON.stringify(S.best10)}`); }
    // 2b. la mejor, sin y con vscr (se corre siempre)
    const b = S.best10.n;
    const bv = b === 'vk' ? 'vscr' : `${b}.vscr`;
    for (let r = 1; r <= 3; r++) {
      for (const fd of FEEDS10) for (const n of r % 2 ? [b, bv] : [bv, b]) await m10(fd, 60, n, { k: `s${r}` });
      report10();
    }
    if (!S.final10) {
      // vscr se queda si baja la CPU del hilo de render (el trabajo de cada cuadro) en las tres feeds y la GPU no sube más
      // que la diferencia entre las corridas de la misma combinación
      const ks = ['s1', 's2', 's3'];
      let cpuDown = 0, gpuUp = 0;
      const det = [];
      for (const fd of FEEDS10) {
        const A = comb10(fd, b, 60, ks), B = comb10(fd, bv, 60, ks);
        if (!A || !B) continue;
        const noise = Math.max(...A.gpus) - Math.min(...A.gpus);
        if (B.trabajo < A.trabajo) cpuDown++;
        if (B.gpu - A.gpu > noise) gpuUp++;
        det.push(`${fd}: trabajo ${A.trabajo.toFixed(2)} → ${B.trabajo.toFixed(2)} ms, GPU ${A.gpu.toFixed(2)} → ${B.gpu.toFixed(2)} ms (ruido ${noise.toFixed(2)})`);
      }
      const keep = cpuDown === FEEDS10.length && gpuUp === 0;
      S.final10 = keep ? bv : b;
      S.vscrWhy10 = `vscr ${keep ? 'se queda' : 'no se queda'}: ${det.join('; ')}.`;
      const cands = [S.final10, b, bv, ...COMBOS10];
      S.pass10 = null;
      for (const n of cands) {
        const ks2 = n === b || n === bv ? ['s1', 's2', 's3'] : ['r1', 'r2', 'r3'];
        if (passBoth10(n, ks2) && ok10(c)) { S.pass10 = n; break; }
      }
      if (S.pass10 == null) S.pass10 = false;
      save();
      log(`elegida: ${S.final10}; ${S.vscrWhy10} Aprueba: ${S.pass10}`);
    }
    report10();
    // 3. los Ejemplos a 60 Hz y las cuatro feeds a 120 Hz, con la elegida
    await m10('samples', 60, S.final10, { k: 'e' });
    for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) await m10(fd, 120, S.final10, { k: 'e' });
    report10();
    // 4. barridos, solo si aprueba
    if (S.pass10) {
      S.limits10 = S.limits10 || {};
      for (const p of ['b', 'g', 'v']) {
        if (S.limits10[p]) continue;
        S.limits10[p] = await sweep('t10-60', p, 'C', { ...NEW, hz: 60, opt: opt10(S.pass10), fling: 10 }, { secs: SECS, target: 60 });
        save();
        report10();
      }
    } else log('no aprueba: los barridos no se corren y falta el paso 1 (la causa)');
    report10();
  },
  async p10check() { await check10('t10-check'); report10(); },
  // (no es del documento) la base contra sí misma: tres capturas de la base (vnada y votra no existen, se ignoran) en los
  // lugares de la verificación, para saber cuánto cambia una captura de otra sin ninguna opción
  async p10ruido() {
    const dirP = '/sdcard/Android/data/com.soulnet.spike3/files/t10r';
    sh('rm', '-rf', dirP);
    const ks = '0.1,0.45,0.8,m25,m50,m75,eb,lt';
    for (const f of ['mezclada', 'extrema', 'varios']) {
      await checkRun(new URL(`t10-ruido-${f}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${SK7}`, `iopts=${B9N},${B9N}.vnada,${B9N}.votra`, `dir=${dirP}`, `ks=${ks}`], 3600);
    }
    const out = new URL('imagenes-ruido/', DIR);
    mkdirSync(out, { recursive: true });
    adb(['pull', `${dirP}/.`, out.pathname.replace(/^\/([A-Z]:)/, '$1')], 900000);
    const L = [];
    for (const f of ['mezclada', 'extrema', 'varios']) for (const at of ['10', '45', '80', 'm25', 'm50', 'm75', 'eb', 'lt']) {
      const nm = (o) => new URL(`${f}-ui-${at}-${B9N}${o ? `.${o}` : ''}.png`, out);
      for (const [a, b] of [['', 'vnada'], ['', 'votra'], ['vnada', 'votra']]) {
        if (!existsSync(nm(a)) || !existsSync(nm(b))) { L.push({ f, at, par: `${a || 'base'}~${b}`, error: 'sin captura' }); continue; }
        L.push({ f, at, par: `${a || 'base'}~${b}`, ...(await pngDiff0(nm(a), nm(b))) });
      }
    }
    S.ruido10 = L;
    save();
    log(`ruido: ${L.filter((x) => x.distintos > 0).length} de ${L.length} pares con píxeles distintos; mayor ${Math.max(...L.map((x) => x.distintos || 0))} píxeles, ${Math.max(...L.map((x) => x.maxDelta || 0))} niveles`);
    log(JSON.stringify(L.filter((x) => x.distintos > 0 || x.error)));
  },
  async p10report() { report10(); },
  // node tools/t3/run3.mjs p10one <feed> <opciones con puntos> [segundos]: una corrida suelta (para probar)
  async p10one() {
    const fd = process.argv[3] || 'extrema', n = process.argv[4] || 'vk', secs = +(process.argv[5] || 10);
    await m10(fd, 60, n, { secs, fling: 0, k: `prueba${Date.now() % 100000}` });
    const id = S.order[S.order.length - 1];
    log(JSON.stringify({ res: res10(id), fr: fr10(id) }).slice(0, 4000));
  },
};

// ---------- décima prueba, paso 1: cuál es la causa ----------
// Con la mejor combinación de los pasos 2 y 2b, en Toda extrema, 30 s (el registro del scroll):
//   A como siempre; B con nomorph; C y D: ida y vuelta entre 3000 y 4450 dp de scroll, con lo de ahí ya armado y subido
//   (con y sin nomorph); E: C mientras el armado vuelve a armar esos posts y los sube a páginas que no se dibujan, a los
//   KB por segundo de A (upfake); F: A con el armado y las subidas en pausa mientras el Fondo se transforma, salvo un post
//   que va a entrar vacío (upwait). Todas con el mismo tope del atlas: el menor con el que C no carga nada.
//   Parado: en los dos lugares (3000–3500 y 3800–4450 dp), al 0, 25, 50 y 75 % de la transformación, con y sin
//   nomorph, 10 s en cada uno.
const RANGE10 = '3000,4450';
const PLACES10 = [3250, 4125];
const best10c = () => S.final10 || (S.best10 && S.best10.n) || 'vlowm';
async function mc10(id, extra, secs = SECS) {
  const r = await measure(id, 'extrema', 'C', secs, { ...NEW, hz: 60, opt: opt10(best10c()), fling: 10, cap: S.cap10c || 48, ...extra });
  const j = S.jobs[id];
  if (j && !j.fr && r && !r.crash) {
    j.fr = frames10(new URL(`${id}.scroll.csv`, DIR), 60);
    try {
      const full = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
      j.upfake = full.scroll && full.scroll.upfake ? full.scroll.upfake : null;
      j.prebuilt = (full.events || []).find((e) => e.what === 'prebuilt') || null;
      if (full.scroll && full.scroll.still) j.still = full.scroll.still.map((x) => ({ ...x, fr: frames10(new URL(`${id}.still-${x.k}.csv`, DIR), 60) }));
    } catch (e) { log('  (sin el JSON completo)', String(e)); }
    save();
  }
  return r;
}
// (no es del documento) C, D y E arman 1 post de cada lado (near1): con 3, los 9 posts no entran en ningún tope y en cada
// pasada del tramo se suelta uno y se vuelve a armar otro (ver el resumen)
const CASES10 = {
  A: {}, B: { dbg: 'nomorph' }, C: { range: RANGE10, dbg: 'near1' }, D: { range: RANGE10, dbg: 'nomorph,near1' },
};
function caseRow10(c, ks = ['1', '2', '3']) {
  const L = ks.map((k) => S.jobs[`t10c-${c}-${k}`]).filter((j) => j && j.res && !j.res.crash);
  const F = L.map((j) => j.fr).filter(Boolean);
  if (!L.length) return null;
  const why = { gpu: 0, cpu: 0, sinNucleo: 0, pantalla: 0 };
  for (const x of F) for (const w of Object.keys(why)) why[w] += x.why[w];
  return {
    n: L.length, drop: med(L.map((j) => drop7(j.res, 'vk'))), drops: L.map((j) => drop7(j.res, 'vk')), lost: med(F.map((x) => x.lostPct)),
    lostT: med(F.map((x) => x.morphLostPct)), lostN: med(F.map((x) => x.restLostPct)), morphPct: med(F.map((x) => x.morphPct)),
    gpu: med(F.map((x) => x.gAll.gpu)), gpus: F.map((x) => x.gAll.gpu), gT: med(F.map((x) => x.gT.gpu)), gN: med(F.map((x) => x.gN.gpu)),
    princ: med(F.map((x) => x.gAll.princ)), capas: med(F.map((x) => x.gAll.capas)),
    load: med(F.map((x) => x.loadPct)), up: med(F.map((x) => x.upPct)), kbps: med(F.map((x) => x.kbps)), trabajo: med(F.map((x) => x.cpu.trabajo)), upT: med(F.map((x) => x.upInMorphPct)),
    vac: med(L.map((j) => j.res.nodraft)), why, fake: L.map((j) => j.upfake).filter(Boolean),
  };
}
function reportCausa10(out) {
  const f = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  if (!Object.keys(S.jobs).some((k) => k.startsWith('t10c-'))) return;
  out.push('## 1. Cuál es la causa (Toda extrema, 30 s, el scroll; mediana de 3)', '', `Combinación: \`${best10c()}\`. Tope del atlas: ${S.cap10c || 48} MB (el menor con el que C no carga nada). Tramo de C, D y E: ${RANGE10} dp de scroll, ida y vuelta.`, '');
  if (S.capTry10) out.push(`Búsqueda del tope (C con 3 posts de cada lado, 10 s): ${S.capTry10.map((x) => `${x.cap} MB → ${f(x.load)} % de cuadros con carga (${f(x.up)} % con subida)`).join('; ')}.`, '');
  if (S.capNote10) out.push(S.capNote10, '');
  out.push('| Corrida | perdidos en la pantalla (SF): mediana (las 3) | perdidos (registro) | en la transformación / fuera | cuadros que transforman | GPU media (las 3) | GPU con / sin transformación | principal / capas | cuadros con carga / con subida | KB/s subidos (en la transformación) | trabajo del hilo | posts vacíos | motivos (suma de las 3) |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  const name = { A: 'A: con carga, con transformación', B: 'B: con carga, sin transformación', C: 'C: sin carga, con transformación', D: 'D: sin carga, sin transformación', E: 'E: C con carga falsa (upfake)', F: 'F: A con la carga en pausa (upwait)' };
  for (const c of ['A', 'B', 'C', 'D', 'E', 'F']) {
    const x = caseRow10(c);
    if (!x) continue;
    out.push(`| ${name[c]} | ${f(x.drop)} % (${x.drops.map((v) => f(v)).join(', ')}) | ${f(x.lost)} % | ${f(x.lostT)} % / ${f(x.lostN)} % | ${f(x.morphPct, 0)} % | ${f(x.gpu, 2)} (${x.gpus.map((v) => f(v, 2)).join(', ')}) | ${f(x.gT, 2)} / ${f(x.gN, 2)} | ${f(x.princ, 2)} / ${f(x.capas, 2)} | ${f(x.load)} % / ${f(x.up)} % | ${f(x.kbps, 0)} (${f(x.upT, 0)} %) | ${f(x.trabajo, 2)} | ${f(x.vac, 0)} | ${Object.entries(x.why).map(([w, v]) => `${w} ${v}`).join(', ')} |`);
  }
  out.push('');
  const fk = (caseRow10('E') || {}).fake;
  if (fk && fk.length) out.push(`Carga falsa de E (lo que logró): ${fk.map((x) => `${x.kbps} KB/s, ${x.builds} armados`).join('; ')}; pedido: ${f(S.kbps10c, 0)} KB/s (la mediana de A).`, '');
  // la tabla cruzada de A (sumando las 3)
  const cr = {};
  for (const k of ['1', '2', '3']) { const j = S.jobs[`t10c-A-${k}`]; if (j && j.fr) for (const [c, v] of Object.entries(j.fr.cross)) { const o = (cr[c] = cr[c] || { n: 0, lost: 0, why: { gpu: 0, cpu: 0, sinNucleo: 0, pantalla: 0 } }); o.n += v.n; o.lost += v.lost; for (const w of Object.keys(o.why)) o.why[w] += v.why[w]; } }
  if (Object.keys(cr).length) {
    out.push('Tabla cruzada de A (las 3 corridas): T se transforma el Fondo, S hubo subida, A el armado en curso, 1 o 2 posts en pantalla.', '', '| Clave | cuadros | perdidos | se pierde | motivos |', '|---|---|---|---|---|');
    for (const c of Object.keys(cr).sort()) out.push(`| ${c} | ${cr[c].n} | ${cr[c].lost} | ${f((100 * cr[c].lost) / Math.max(1, cr[c].n + cr[c].lost))} % | ${Object.entries(cr[c].why).filter(([, v]) => v).map(([w, v]) => `${w} ${v}`).join(', ') || '—'} |`);
    out.push('');
  }
  // parado
  const st = [['', 'con transformación'], ['nomorph', 'sin transformación (nomorph)']].map(([d, nm]) => [nm, (S.jobs[`t10c-parado${d ? `-${d}` : ''}`] || {}).still]).filter(([, v]) => v);
  if (st.length) {
    out.push('Parado (10 s en cada lugar, sin deslizar ni cargar):', '', '| Lugar | Momento | scroll (dp) | | GPU media | p95 | principal | baja | suave | capas | perdidos | cuadros que transforman | cuadros con carga |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const [nm, L] of st) for (const x of L) {
      const r = x.fr;
      const [tok, at] = String(x.at).split('@');
      out.push(`| ${at} | ${tok.slice(1)} % | ${x.y} | ${nm} | ${r ? f(r.gAll.gpu, 2) : '—'} | ${r ? f(r.gAll.p95, 2) : '—'} | ${r ? f(r.gAll.princ, 2) : '—'} | ${r ? f(r.gAll.baja, 2) : '—'} | ${r ? f(r.gAll.suave, 2) : '—'} | ${r ? f(r.gAll.capas, 2) : '—'} | ${r ? f(r.lostPct) : '—'} % | ${r ? f(r.morphPct, 0) : '—'} % | ${r ? f(r.loadPct) : '—'} % |`);
    }
    out.push('');
  }
}
// (para probar) un ejemplo corto de cada modo del paso 1
P10.p10ctest = async function p10ctest() {
  const T = Date.now() % 100000;
  S.cap10c = S.cap10c || 160;
  await mc10(`t10c-prueba-C-${T}`, { range: RANGE10 }, 10);
  await mc10(`t10c-prueba-E-${T}`, { range: RANGE10, upfake: 300 }, 10);
  await mc10(`t10c-prueba-F-${T}`, { opt: `${opt10(best10c())},upwait` }, 10);
  await mc10(`t10c-prueba-P-${T}`, { still: 'm0@3250,m50@3250', fling: 0 }, 5);
  for (const k of ['C', 'E', 'F', 'P']) {
    const j = S.jobs[`t10c-prueba-${k}-${T}`] || {};
    const fr = j.fr;
    log(k, JSON.stringify({ crash: j.res && j.res.crash, sfDrop: j.res && j.res.sfDrop, vac: j.res && j.res.nodraft, prebuilt: j.prebuilt, upfake: j.upfake,
      fr: fr && { n: fr.frames, lost: fr.lostPct, morph: fr.morphPct, load: fr.loadPct, up: fr.upPct, kbps: fr.kbps, gpu: fr.gAll.gpu, yMin: null },
      still: j.still && j.still.map((x) => ({ at: x.at, y: x.y, n: x.fr && x.fr.frames, morph: x.fr && x.fr.morphPct, gpu: x.fr && x.fr.gAll.gpu, load: x.fr && x.fr.loadPct })) }));
  }
  delete S.cap10c;
  save();
};
// (para probar) el tramo con el registro del armado
P10.p10diag = async function p10diag() {
  const id = `t10c-prueba-diag-${Date.now() % 100000}`;
  await mc10(id, { range: RANGE10, dbg: process.argv[4] || 'pumplog', cap: +(process.argv[3] || 160) }, 10);
  const full = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
  for (const e of (full.events || []).filter((x) => x.what === 'pump')) log(JSON.stringify(e).slice(0, 600));
};
// (no es del documento) la elegida con otro tope del atlas, en Mezclada y Varios (Toda extrema es A del paso 1)
P10.p10tope = async function p10tope() {
  const cap = +(process.argv[3] || 256);
  for (let r = 1; r <= 3; r++) for (const fd of ['mezclada', 'varios']) {
    const id = `t10x-${fd}-${cap}-${r}`;
    const res = await measure(id, fd, 'C', SECS, { ...NEW, hz: 60, opt: opt10(best10c()), fling: 10, cap });
    const j = S.jobs[id];
    if (j && !j.fr && res && !res.crash) { j.fr = frames10(new URL(`${id}.scroll.csv`, DIR), 60); save(); }
  }
  report10();
};
P10.p10causa = async function p10causa() {
  const b = best10c();
  log(`paso 1 con ${b}`);
  // el tope: el menor con el que C (10 s) no carga nada
  if (!S.cap10c) {
    S.capTry10 = S.capTry10 || [];
    for (const cap of [48, 96, 160, 256, 384]) {
      S.cap10c = cap;
      const id = `t10c-tope-${cap}`;
      await mc10(id, { range: RANGE10 }, 10);
      const fr = (S.jobs[id] || {}).fr;
      S.capTry10.push({ cap, load: fr ? fr.loadPct : null, up: fr ? fr.upPct : null });
      save();
      if (fr && fr.upPct < 0.5 && fr.loadPct < 2) break;
    }
    save();
    log(`tope: ${S.cap10c} MB ${JSON.stringify(S.capTry10)}`);
  }
  // A, B, C y D intercaladas (el orden rota en cada vuelta)
  const order = ['A', 'B', 'C', 'D'];
  for (let r = 1; r <= 3; r++) {
    for (let q = 0; q < 4; q++) { const c = order[(q + r - 1) % 4]; await mc10(`t10c-${c}-${r}`, CASES10[c]); }
    report10();
  }
  // E: C con la carga de A (los KB por segundo, mediana de las 3 corridas de A)
  if (!S.kbps10c) { S.kbps10c = Math.max(1, Math.round((caseRow10('A') || {}).kbps || 300)); save(); }
  for (let r = 1; r <= 3; r++) await mc10(`t10c-E-${r}`, { range: RANGE10, dbg: 'near1', upfake: S.kbps10c });
  report10();
  // F: A con upwait
  for (let r = 1; r <= 3; r++) await mc10(`t10c-F-${r}`, { opt: `${opt10(b)},upwait` });
  report10();
  // parado
  const toks = PLACES10.flatMap((p) => [0, 25, 50, 75].map((m) => `m${m}@${p}`)).join(',');
  await mc10('t10c-parado', { still: toks, fling: 0 }, 10);
  await mc10('t10c-parado-nomorph', { still: toks, fling: 0, dbg: 'nomorph' }, 10);
  report10();
};

// ---------- undécima prueba ("Undécima prueba de rendimiento" en docs/tecnologia.md) ----------
// La base: la elegida de la décima (VK10 con vlowm y vscr). Cada combinación tiene un nombre: old48 (el armado de la
// décima con 48 MB), a128 y a160 (arm2 con 128 o 160 MB), con .armnat y .nodraft agregados. Cada corrida trae el
// registro por cuadro (frames10) y lo del armado revisado (scroll.atlas.arm y fling.atlas.arm: contadores, desglose y
// cada post que entró en la pantalla).
// (norot: sin girar cajas en el atlas; una caja girada no se dibuja exactamente igual, ver results/t11/ESTADO.md)
const B11 = `${VK10},vlowm,vscr,norot`;
const FEEDS11 = ['extrema', 'mezclada', 'varios'];
const conf11 = (name) => {
  const [head, ...rest] = name.split('.');
  if (head === 'old48') return { opt: B11, cap: 48 };
  const cap = +head.slice(1);
  // (.rot: girando cajas, como en el diseño; norot no es del documento, y sin girar entran menos cajas)
  const base = rest.includes('rot') ? B11.replace(',norot', '') : B11;
  return { opt: [base, 'arm2', ...rest.filter((x) => x !== 'rot')].join(','), cap };
};
const id11 = (f, hz, name, k = '') => `t11-${f}-${hz}-${name}${k ? `-${k}` : ''}`;
const VACIOS11 = 2;
const INCOMPL11 = 2;
// lo del armado revisado de una fase, sin la lista de posts (que va aparte, en arm11)
function armShort(a) {
  if (!a || a.error) return a || null;
  const P = a.parts || {};
  const sum = (k) => ['draft', 'full', 'up'].reduce((x, t) => x + ((P[t] && P[t][k]) || 0), 0);
  return {
    entered: a.entered, empty: a.empty, notFull: a.notFull, reducedCenter: a.reducedCenter, offFullMs: a.offFullMs, centerOffFullMs: a.centerOffFullMs, whys: a.whys,
    redraws: sum('redraws'), redrawsRel: sum('redrawsRel'), redrawsBack: sum('redrawsBack'), redrawsArmed: sum('redraws') - sum('redrawsRel'), blurrier: a.blurrier, queueMaxMB: a.queueMaxMB, noRoom: (a.noRoom || []).length, released: sum('released'), rebuilt: sum('rebuilt'), freedNoRoom: sum('freedNoRoom'), noFit: sum('noFit'),
    mb: +(sum('mb')).toFixed(1), cpuMs: sum('cpuMs'), parts: P, box: a.box, workers: a.workers, opened: a.opened, classMiss: a.classMiss, layerMiss: a.layerMiss,
    pagesMax: a.pagesMax, occ: a.occ, prep: a.prep, pack: a.pack, chk: a.chk, reduced: a.reduced, levels: a.levels, deadDrop: a.deadDrop,
    // (los lanzamientos de verdad, de más de 2 dp/ms; donde frenó o donde lo cortó el dedo)
    flings: (a.flings || []).filter((x) => Math.abs(x.v) > 2).length,
    flingFull: (a.flings || []).filter((x) => Math.abs(x.v) > 2 && (x.end != null ? x.fullAtStop : x.cutY != null && x.fullAtCut)).length,
    flingEnded: (a.flings || []).filter((x) => Math.abs(x.v) > 2 && (x.end != null || x.cutY != null)).length,
    flingErr: (() => { const L = (a.flings || []).filter((x) => x.end != null); return L.length ? Math.round(L.reduce((s2, x) => s2 + Math.abs(x.pred - x.end), 0) / L.length) : null; })(),
  };
}
async function m11(f, hz, name, { secs = SECS, fling = 10, k = '' } = {}) {
  const id = id11(f, hz, name, k);
  const c = conf11(name);
  const r = await measure(id, f, 'C', secs, { ...NEW, hz, opt: c.opt, cap: c.cap, fling });
  const j = S.jobs[id];
  if (j && !j.fr && r && !r.crash) {
    j.fr = frames10(new URL(`${id}.scroll.csv`, DIR), hz);
    j.frF = frames10(new URL(`${id}.fling.csv`, DIR), hz);
    try {
      const raw = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
      const sa = raw.scroll && raw.scroll.atlas, fa = raw.fling && raw.fling.atlas;
      j.arm = armShort(sa && sa.arm);
      j.armF = armShort(fa && fa.arm);
      // (de las pruebas anteriores, para el armado de la décima: los posts vacíos con la cuenta del registro)
      j.vacS = raw.scroll && raw.scroll.frames10 && raw.scroll.frames10.vacios ? raw.scroll.frames10.vacios.length : null;
      j.vacF = raw.fling && raw.fling.frames10 && raw.fling.frames10.vacios ? raw.fling.frames10.vacios.length : null;
      j.old = sa && !sa.arm ? { evicted: sa.evicted, downscaled: sa.downscaled, builds: sa.builds, allocMBMax: sa.allocMBMax, pagesMax: sa.pagesMax, upgrades: sa.upgrades, fullMed: sa.fullMed, draftMed: sa.draftMed } : null;
      j.vkInfo = raw.scroll && raw.scroll.cpp && raw.scroll.cpp.vkInfo ? (typeof raw.scroll.cpp.vkInfo === 'string' ? JSON.parse(raw.scroll.cpp.vkInfo) : raw.scroll.cpp.vkInfo) : null;
    } catch (e) { j.armErr = String(e && e.message); }
    save();
  }
  return r;
}
const job11 = (id) => S.jobs[id] || {};
// la mediana de las 3 corridas de una combinación en una feed
function comb11(f, name, ks, hz = 60) {
  const J = ks.map((k) => job11(id11(f, hz, name, k))).filter((j) => j.res && !j.res.crash);
  if (!J.length) return null;
  const A = J.map((j) => j.arm || {});
  const AF = J.map((j) => j.armF || {});
  const M = (fn) => med(J.map(fn));
  const isArm = name !== 'old48';
  return {
    n: J.length, drop: M((j) => drop7(j.res, 'vk')), drops: J.map((j) => drop7(j.res, 'vk')),
    // posts vacíos en los arrastres: con arm2, del registro por post; con el de la décima, de la cuenta del registro
    vac: isArm ? med(A.map((a) => a.empty)) : M((j) => j.vacS), vacs: isArm ? A.map((a) => a.empty) : J.map((j) => j.vacS),
    vacF: isArm ? med(AF.map((a) => a.empty)) : M((j) => j.vacF),
    inc: isArm ? med(A.map((a) => a.notFull)) : null, incs: isArm ? A.map((a) => a.notFull) : null, incF: isArm ? med(AF.map((a) => a.notFull)) : null,
    redC: isArm ? med(A.map((a) => a.reducedCenter)) : null, redraws: isArm ? med(A.map((a) => a.redraws)) : null, redrawsRel: isArm ? med(A.map((a) => a.redrawsRel)) : null, redrawsArmed: isArm ? med(A.map((a) => a.redrawsArmed)) : null, redrawsBack: isArm ? med(A.map((a) => a.redrawsBack)) : null, blurrier: isArm ? med(A.map((a) => a.blurrier)) : null,
    off: isArm ? med(A.map((a) => a.offFullMs)) : null, coff: isArm ? med(A.map((a) => a.centerOffFullMs)) : null, entered: isArm ? med(A.map((a) => a.entered)) : null,
    gpu: M((j) => (j.res.vk ? j.res.vk.gpu[1] : null)), trabajo: med(J.map((j) => (j.fr ? j.fr.cpu.trabajo : null))), kbps: med(J.map((j) => (j.fr ? j.fr.kbps : null))),
    pss: M((j) => j.res.pss), gfx: M((j) => j.res.gfx), mb: isArm ? med(A.map((a) => a.mb)) : null, cpuMs: isArm ? med(A.map((a) => a.cpuMs)) : null,
    flingFull: isArm ? AF.reduce((x, a) => x + (a.flingFull || 0), 0) : null, flingEnded: isArm ? AF.reduce((x, a) => x + (a.flingEnded || 0), 0) : null,
    arms: A, armsF: AF, olds: J.map((j) => j.old),
  };
}
const pass11 = (c) => !!c && c.drop != null && c.drop < 5 && c.vac != null && c.vac <= VACIOS11 && c.inc != null && c.inc <= INCOMPL11 && c.redC === 0 && c.redrawsArmed === 0 && c.blurrier === 0;
const passBoth11 = (name, ks) => pass11(comb11('extrema', name, ks)) && pass11(comb11('mezclada', name, ks));
const PHONE_IMG11 = '/sdcard/Android/data/com.soulnet.spike3/files/t11';
// 0. la verificación: la imagen con arm2 (128 MB) contra el armado de la décima (con 256 MB, para que los posts que se
//    ven estén completos), en los 24 lugares de la décima, y la base contra sí misma (vnada: el ruido de la captura);
//    los huecos: 3 minutos de ida y vuelta en Toda extrema con 128 MB y las mismas capturas contra la feed recién
//    abierta; armnat: la malla y el centro opaco contra mesh.js en todas las cajas que se arman al recorrer las tres
//    feeds (con vocc, para que haya centros opacos)
async function check11(id) {
  const j = S.jobs[id];
  if (j && j.status === 'done') return j.res;
  log(`▶ ${id} (la imagen de arm2 contra el armado de la décima; los huecos; armnat contra mesh.js)`);
  await ensureDevice();
  sh('rm', '-rf', PHONE_IMG11);
  const short = {};
  const img = [];
  const miss = [];
  const KS = '0.1,0.45,0.8,m25,m50,m75,eb,lt';
  for (const f of ['mezclada', 'extrema', 'varios']) {
    const r = await checkRun(new URL(`${id}-imagen-${f}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${B11},vmem0,cap256,pad1`, `iopts=arm2.cap128,vnada`, `dir=${PHONE_IMG11}`, `ks=${KS}`, 'watch=900'], 3600);
    const c = (r.checks || []).find((x) => x.what === 'imagen');
    if (!c) { miss.push(`${f}: ${r.crash ? String(r.crash).slice(0, 80) : 'no llegó'}`); continue; }
    for (const x of c.results.filter((y) => y.opt !== 'inc')) img.push({ feed: f, opt: x.opt, at: x.at, diff: x.diff, maxDelta: x.maxDelta, levels: x.snap && x.snap.settled ? x.snap.settled.levels : null, settled: !!(x.snap && x.snap.settled && x.snap.settled.ok) });
    log(`  imagen ${f}: ${c.results.length} capturas`);
  }
  // los huecos
  {
    const r = await checkRun(new URL(`${id}-huecos.json`, DIR), ['img=1', 'only=img', 'feeds=extrema', 'imodes=ui', `base=${B11},vmem0,arm2,cap128`, 'iopts=churn', `dir=${PHONE_IMG11}`, `ks=${KS}`, 'watch=900'], 3600);
    const c = (r.checks || []).find((x) => x.what === 'imagen');
    if (!c) miss.push(`huecos: ${r.crash ? String(r.crash).slice(0, 80) : 'no llegó'}`);
    else for (const x of c.results.filter((y) => y.opt !== 'inc')) img.push({ feed: 'extrema', opt: 'huecos', at: x.at, diff: x.diff, maxDelta: x.maxDelta, levels: x.snap && x.snap.settled ? x.snap.settled.levels : null, settled: !!(x.snap && x.snap.settled && x.snap.settled.ok) });
  }
  // armnat
  {
    const r = await checkRun(new URL(`${id}-armnat.json`, DIR), ['only=armchk', 'feeds=mezclada,extrema,varios', `opts=${B11},arm2,armnat,armchk,vocc,cap160`, 'watch=900'], 3600);
    const c = (r.checks || []).find((x) => x.what === 'armnat');
    short.armnat = c ? { ok: c.ok, results: c.results } : { ok: false, msg: r.crash ? String(r.crash).slice(0, 120) : 'no llegó' };
  }
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  adb(['pull', `${PHONE_IMG11}/.`, imgDir.pathname.replace(/^\/([A-Z]:)/, '$1')], 900000);
  // el ruido: la base contra sí misma (vnada), y el de la décima (40 píxeles de 1 nivel)
  const noise = img.filter((x) => x.opt === 'vnada');
  const nPix = Math.max(40, ...noise.map((x) => x.diff || 0));
  const nLev = Math.max(1, ...noise.map((x) => x.maxDelta || 0));
  const judge = (L) => ({ ok: L.length > 0 && L.every((x) => x.diff != null && x.diff <= nPix && x.maxDelta <= nLev), n: L.length, bad: L.filter((x) => !(x.diff <= nPix && x.maxDelta <= nLev)).length, peor: L.length ? Math.max(...L.map((x) => x.diff || 0)) : null, niveles: L.length ? Math.max(...L.map((x) => x.maxDelta || 0)) : null });
  short.ruido = { pixeles: nPix, niveles: nLev };
  short.imagen = { ...judge(img.filter((x) => x.opt === 'arm2.cap128')), ...(miss.length ? { faltan: miss } : {}) };
  short.huecos = judge(img.filter((x) => x.opt === 'huecos'));
  S.jobs[id] = { status: 'done', res: short, img, at: stamp() };
  if (!S.order.includes(id)) S.order.push(id);
  save();
  log(`■ ${id}: ${JSON.stringify(short).slice(0, 1500)}`);
  return short;
}
const ok11 = (c) => !!c && c.imagen && c.imagen.ok && c.huecos && c.huecos.ok && c.armnat && c.armnat.ok;
// la mejor de una lista (con arm2): la que aprueba en las dos; entre las que aprueban (o todas), la de menos posts sin lo
// completo y vacíos en Toda extrema, y después menos cuadros perdidos
function best11(names, ks) {
  let b = null;
  for (const n of names) {
    const ex = comb11('extrema', n, ks), mz = comb11('mezclada', n, ks);
    if (!ex || !mz) continue;
    const ok = pass11(ex) && pass11(mz);
    const sc = [ok ? 0 : 1, (ex.vac || 0) + (ex.inc || 0) + (mz.vac || 0) + (mz.inc || 0), ex.drop + mz.drop];
    if (!b || sc[0] < b.sc[0] || (sc[0] === b.sc[0] && (sc[1] < b.sc[1] || (sc[1] === b.sc[1] && sc[2] < b.sc[2])))) b = { n, sc, ok };
  }
  return b;
}
function report11() {
  const f = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const out = ['# Undécima prueba de rendimiento (resultados)', '',
    `Base: \`${B11}\`, a 60 Hz. Cuadros perdidos: los de la pantalla, en el scroll de 30 s. Posts vacíos y sin lo completo: los que entraron así en los arrastres (con arm2, del registro por post del motor; con el armado de la décima, de la cuenta del registro); entre paréntesis, en los lanzamientos. Mediana de 3 corridas.`, ''];
  const cj = S.jobs['t11-check'];
  if (cj) {
    const c = cj.res;
    out.push('## 0. Verificación', '', `- **La imagen** (arm2 con 128 MB contra el armado de la décima con 256 MB, 24 lugares): ${c.imagen && c.imagen.ok ? 'aprueba' : 'NO aprueba'} (${c.imagen ? `${c.imagen.n} capturas, ${c.imagen.bad} fuera del ruido; la mayor, ${c.imagen.peor} píxeles de hasta ${c.imagen.niveles} niveles` : '—'}). Ruido (la base contra sí misma): ${c.ruido ? `${c.ruido.pixeles} píxeles, ${c.ruido.niveles} niveles` : '—'}.${c.imagen && c.imagen.faltan ? ` Faltan: ${c.imagen.faltan.join('; ')}.` : ''}`,
      `- **Los huecos** (3 minutos de ida y vuelta en Toda extrema con 128 MB): ${c.huecos && c.huecos.ok ? 'aprueba' : 'NO aprueba'} (${c.huecos ? `${c.huecos.n} capturas, ${c.huecos.bad} fuera del ruido; la mayor, ${c.huecos.peor} píxeles de hasta ${c.huecos.niveles} niveles` : '—'}).`,
      `- **armnat** (la malla y el centro opaco contra mesh.js): ${c.armnat && c.armnat.ok ? 'aprueba' : 'NO aprueba'}${c.armnat && c.armnat.results ? ` (${c.armnat.results.map((x) => `${x.feed}: ${x.boxes} cajas, ${x.bad} distintas, ${x.occ} con centro opaco, ${x.posts} posts`).join('; ')})` : c.armnat && c.armnat.msg ? ` (${c.armnat.msg})` : ''}.`, '');
    const bad = (cj.img || []).filter((x) => x.opt !== 'vnada' && x.diff > ((c.ruido && c.ruido.pixeles) || 40));
    if (bad.length) { out.push('| Feed | qué | lugar | píxeles distintos | niveles | niveles de los posts |', '|---|---|---|---|---|---|'); for (const x of bad) out.push(`| ${x.feed} | ${x.opt} | ${x.at} | ${x.diff} | ${x.maxDelta} | ${JSON.stringify(x.levels)} |`); out.push(''); }
  }
  const row = (fd, n, ks) => {
    const c = comb11(fd, n, ks);
    if (!c) return null;
    return `| ${fd} | ${n} | ${c.n} | ${f(c.drop)} % | ${f(c.vac, 0)} (${f(c.vacF, 0)}) | ${f(c.inc, 0)} (${f(c.incF, 0)}) | ${f(c.redC, 0)} | ${f(c.redrawsArmed, 0)} / ${f(c.redrawsRel, 0)} (${f(c.redrawsBack, 0)}) / ${f(c.blurrier, 0)} | ${f(c.off != null ? c.off / 1000 : null, 1)} / ${f(c.coff != null ? c.coff / 1000 : null, 1)} | ${c.flingEnded ? `${c.flingFull}/${c.flingEnded}` : '—'} | ${f(c.gpu, 2)} | ${f(c.trabajo, 2)} | ${f(c.mb, 0)} / ${f(c.kbps, 0)} | ${f(c.cpuMs != null ? c.cpuMs / 1000 : null, 1)} | ${f(c.pss, 0)} / ${f(c.gfx, 0)} | ${pass11(c) ? 'sí' : 'no'} |`;
  };
  const HEAD = ['| Feed | Combinación | corridas | perdidos | vacíos | sin lo completo | reducidos en el centro | dibujadas otra vez: sin soltarse / después de soltarse (al volver) / más borrosas | s sin lo completo (pantalla / centro) | lanzamientos: completo al frenar | GPU (ms) | trabajo del hilo de render (ms) | MB subidos / KB/s | CPU de armado (s) | memoria PSS / gráfica (MB) | cumple |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
  out.push('## 1. El armado (30 s con lanzamientos; mediana de 3)', '', ...HEAD);
  for (const fd of FEEDS11) for (const n of CONFS11) { const r = row(fd, n, ['r1', 'r2', 'r3']); if (r) out.push(r); }
  out.push('');
  // los motivos y los contadores (sumas de las 3 corridas)
  const detail = (title, list) => {
    out.push(`### ${title}`, '', '| Feed | Combinación | por qué no entró completo (arrastres; suma de 3) | partes soltadas / rearmadas / sin lugar | cajas (borrador / completo / mejora) | páginas (un canal / color) y ocupación | abrieron página / clase sin lugar con lugar en la otra / capas que faltaron | preparar un post (ms, med / p95) | ubicar (ms, med / p95 / máx) |', '|---|---|---|---|---|---|---|---|---|');
    for (const [fd, n, ks] of list) {
      const c = comb11(fd, n, ks);
      if (!c || n === 'old48') continue;
      const whys = {};
      for (const a of c.arms) for (const [k, v] of Object.entries(a.whys || {})) whys[k] = (whys[k] || 0) + v;
      const s2 = (k) => c.arms.reduce((x, a) => x + (a[k] || 0), 0);
      const pb = (t) => c.arms.reduce((x, a) => x + ((a.parts && a.parts[t] && a.parts[t].boxes) || 0), 0);
      const a0 = c.arms[0] || {};
      out.push(`| ${fd} | ${n} | ${Object.entries(whys).map(([k, v]) => `${k} ${v}`).join(', ') || '—'} | ${s2('released')} / ${s2('rebuilt')} / ${s2('noFit')} | ${pb('draft')} / ${pb('full')} / ${pb('up')} | ${a0.pagesMax ? `${a0.pagesMax.a8} / ${a0.pagesMax.rgba}` : '—'}; ${a0.occ ? `${f(100 * a0.occ.a8.occ, 0)} % / ${f(100 * a0.occ.rgba.occ, 0)} %` : '—'} | ${s2('opened')} / ${s2('classMiss')} / ${s2('layerMiss')} | ${a0.prep ? `${f(a0.prep.med, 0)} / ${f(a0.prep.p95, 0)}` : '—'} | ${a0.pack ? `${f(a0.pack.med, 1)} / ${f(a0.pack.p95, 1)} / ${f(a0.pack.max, 1)}` : '—'} |`);
    }
    out.push('');
  };
  detail('Detalle del paso 1', FEEDS11.flatMap((fd) => CONFS11.map((n) => [fd, n, ['r1', 'r2', 'r3']])));
  // el armado de la décima
  out.push('### El armado de la décima (old48): sueltos, reducidos y armados (mediana)', '', '| Feed | armados | sueltos | reducidos | rearmados | páginas | MB reservados |', '|---|---|---|---|---|---|---|');
  for (const fd of FEEDS11) { const c = comb11(fd, 'old48', ['r1', 'r2', 'r3']); if (!c) continue; const O = c.olds.filter(Boolean); out.push(`| ${fd} | ${f(med(O.map((o) => o.builds)), 0)} | ${f(med(O.map((o) => o.evicted)), 0)} | ${f(med(O.map((o) => o.downscaled)), 0)} | ${f(med(O.map((o) => o.upgrades)), 0)} | ${f(med(O.map((o) => o.pagesMax)), 0)} | ${f(med(O.map((o) => o.allocMBMax)), 0)} |`); }
  out.push('');
  // el desglose del armado
  const desg = (fd, n, ks) => {
    const c = comb11(fd, n, ks);
    if (!c || !c.arms.length) return;
    const a = c.arms[0];
    if (!a.box) return;
    const b = a.box;
    const g = (k) => (b[k] ? `${f(b[k].med, 2)} / ${f(b[k].p95, 1)}` : '—');
    out.push(`| ${fd} | ${n} | ${b.draw ? b.draw.n : 0} | ${g('draw')} | ${g('drawW')} | ${g('read')} | ${g('mesh')} | ${g('cut')} | ${g('wait')} | ${(a.workers || []).map((w) => `${f(w.busyPct, 0)} %`).join(' / ')} |`);
  };
  out.push('## El desglose del armado (primera corrida; ms por caja, mediana / p95)', '', '| Feed | Combinación | cajas | dibujar (CPU) | dibujar (reloj) | leer los píxeles | malla y centro | cortar y copiar | espera hasta el hilo de JS | hilos de armado ocupados |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const fd of FEEDS11) for (const n of CONFS11) desg(fd, n, ['r1', 'r2', 'r3']);
  for (const fd of ['extrema', 'mezclada']) for (const n of S.step2names11 || []) desg(fd, n, ['s1', 's2', 's3']);
  out.push('');
  if (S.best11) out.push(`Mejor tope del paso 1: **${S.best11.n}** (${S.best11.ok ? 'aprueba' : 'no aprueba'}).`, '');
  if (S.step2names11) {
    out.push('## 2. Lo nativo y el borrador (Toda extrema y Mezclada; mediana de 3)', '', ...HEAD);
    for (const fd of ['extrema', 'mezclada']) for (const n of S.step2names11) { const r = row(fd, n, ['s1', 's2', 's3']); if (r) out.push(r); }
    out.push('');
    detail('Detalle del paso 2', ['extrema', 'mezclada'].flatMap((fd) => S.step2names11.map((n) => [fd, n, ['s1', 's2', 's3']])));
  }
  if (S.final11) {
    out.push(`## 3. La mejor combinación (\`${S.final11}\`) a 120 Hz (30 s)`, '', '| Feed | fps | perdidos | vacíos | sin lo completo | GPU |', '|---|---|---|---|---|---|');
    for (const fd of ['samples', 'mezclada']) { const j = job11(id11(fd, 120, S.final11, 'e')); if (!j.res) continue; out.push(`| ${fd} | ${f(fps7(j.res, 'vk'))} | ${f(drop7(j.res, 'vk'))} % | ${j.arm ? j.arm.empty : '—'} | ${j.arm ? j.arm.notFull : '—'} | ${j.res.vk ? f(j.res.vk.gpu[1], 2) : '—'} |`); }
    out.push('');
  }
  if (S.limits11) out.push('## 4. Barridos (60 Hz)', '', '```', JSON.stringify(S.limits11, null, 1), '```', '');
  out.push('## Criterio', '', `Verificación: ${ok11(cj && cj.res) ? 'aprobada' : 'no aprobada'}. ${S.pass11 == null ? '' : S.pass11 ? `**Aprueba** con \`${S.pass11}\`.` : '**No aprueba** ninguna combinación con arm2.'}`, '');
  writeFileSync(new URL('resumen-11.md', DIR), out.join('\n'));
  log('resumen en', new URL('resumen-11.md', DIR).pathname);
}
const CONFS11 = ['old48', 'a128', 'a160'];
const P11 = {
  // ---------- undécima prueba (unas 50 corridas de 30 s más la verificación; 3 a 4 horas sin los barridos) ----------
  async p11() {
    // (antes de la verificación también: con el cargador y la batería arriba del 90 %; la espera revisa cada 2 minutos)
    await ensureDevice();
    await batteryGate();
    const c = await check11('t11-check');
    if (!ok11(c) && process.env.P11_SIGUE !== '1') { log('LA VERIFICACIÓN FALLÓ: paro', JSON.stringify(c).slice(0, 2000)); report11(); return; }
    // (una corrida corta sin contar por feed: los programas de la GPU quedan en la caché de vwarm)
    for (const fd of FEEDS11) await m11(fd, 60, 'a160', { secs: 10, fling: 0, k: 'calentar' });
    // 1. el armado: la décima con 48 MB, arm2 con 128 y con 160, intercaladas (el orden rota en cada vuelta)
    for (let r = 1; r <= 3; r++) {
      for (const fd of FEEDS11) {
        const L = CONFS11.map((_, q) => CONFS11[(q + r - 1) % CONFS11.length]);
        for (const n of L) await m11(fd, 60, n, { k: `r${r}` });
      }
      report11();
    }
    // el mejor tope: 128 si aprueba (menos memoria), si no 160 si aprueba; si ninguno, el que deja menos posts sin lo completo
    if (!S.best11) {
      const ks = ['r1', 'r2', 'r3'];
      const b128 = passBoth11('a128', ks), b160 = passBoth11('a160', ks);
      S.best11 = b128 ? { n: 'a128', ok: true } : b160 ? { n: 'a160', ok: true } : { ...best11(['a128', 'a160'], ks), ok: false };
      save();
      log(`mejor tope: ${JSON.stringify(S.best11)}`);
    }
    // 2. lo nativo y el borrador: arm2 y armnat intercaladas; después la mejor de las dos sin borrador (también intercalada)
    const b = S.best11.n;
    const nat = `${b}.armnat`;
    S.step2names11 = [b, nat];
    save();
    for (let r = 1; r <= 3; r++) {
      for (const fd of ['extrema', 'mezclada']) for (const n of r % 2 ? [b, nat] : [nat, b]) await m11(fd, 60, n, { k: `s${r}` });
      report11();
    }
    if (!S.bestNat11) {
      const ks = ['s1', 's2', 's3'];
      const x = best11([b, nat], ks);
      // (armnat se queda si baja la CPU de armado y no deja más posts sin lo completo)
      const ce = (n) => (comb11('extrema', n, ks) || {}).cpuMs, cm = (n) => (comb11('mezclada', n, ks) || {}).cpuMs;
      const natBetter = x && (x.n === nat || (ce(nat) < ce(b) && cm(nat) < cm(b) && x.sc[1] === (best11([nat], ks) || { sc: [] }).sc[1]));
      S.bestNat11 = natBetter ? nat : b;
      save();
      log(`la mejor de las dos: ${S.bestNat11}`);
    }
    const nd = `${S.bestNat11}.nodraft`;
    S.step2names11 = [b, nat, nd];
    save();
    for (let r = 1; r <= 3; r++) {
      for (const fd of ['extrema', 'mezclada']) await m11(fd, 60, nd, { k: `s${r}` });
      report11();
    }
    if (!S.final11) {
      const ks2 = ['s1', 's2', 's3'];
      const cands = [[S.bestNat11, ks2], [b, ['r1', 'r2', 'r3']], [nat, ks2], [nd, ks2], ['a128', ['r1', 'r2', 'r3']], ['a160', ['r1', 'r2', 'r3']]];
      S.pass11 = null;
      for (const [n, ks] of cands) if (passBoth11(n, ks) && ok11(c)) { S.pass11 = n; break; }
      if (S.pass11 == null) S.pass11 = false;
      S.final11 = S.pass11 || S.bestNat11;
      save();
      log(`elegida: ${S.final11}; aprueba: ${S.pass11}`);
    }
    report11();
    // 3. la mejor a 120 Hz: los Ejemplos y Mezclada
    for (const fd of ['samples', 'mezclada']) await m11(fd, 120, S.final11, { k: 'e' });
    report11();
    // 4. barridos, solo si aprueba
    if (S.pass11) {
      S.limits11 = S.limits11 || {};
      const cf = conf11(S.pass11);
      for (const p of ['b', 'g', 'v']) {
        if (S.limits11[p]) continue;
        S.limits11[p] = await sweep('t11-60', p, 'C', { ...NEW, hz: 60, opt: cf.opt, cap: cf.cap, fling: 10 }, { secs: SECS, target: 60 });
        save();
        report11();
      }
    } else log('no aprueba: los barridos no se corren');
    report11();
  },
  async p11check() { await check11('t11-check'); report11(); },
  async p11report() { report11(); },
  // (después de p11) con y sin giro de cajas, y sin borrador (en p11 la app se cerraba): 3 vueltas intercaladas, con la
  // misma app, para comparar entre sí
  async p11giro() {
    const N = ['a160.armnat', 'a160.armnat.rot', 'a160.armnat.nodraft'];
    await m11('extrema', 60, N[0], { secs: 10, fling: 0, k: 'calentar2' });
    for (let r = 1; r <= 3; r++) {
      for (const fd of ['extrema', 'mezclada']) for (const n of N.map((_, q) => N[(q + r - 1) % N.length])) {
        await m11(fd, 60, n, { k: `n${r}` });
        const j = job11(id11(fd, 60, n, `n${r}`)), a = j.arm || {};
        log(`  >> ${fd} ${n} n${r}: ${j.res && j.res.crash ? `se cerró: ${j.res.crash}` : `perdidos ${drop7(j.res, 'vk')} %, vacíos ${a.empty}, sin lo completo ${a.notFull} de ${a.entered}, reducidos ${a.reducedCenter}`}`);
      }
    }
  },
  // (después de p11giro) sin borrador es la mejor: lo que a p11 le midió a la otra. Con 128 MB y girando cajas, Varios,
  // 120 Hz y la imagen (con el mismo criterio y la misma base que check11)
  async p11nd() {
    const nd = 'a160.armnat.nodraft';
    const say = (fd, n, hz, k) => { const j = job11(id11(fd, hz, n, k)), a = j.arm || {}; log(`  >> ${fd} ${hz} Hz ${n} ${k}: ${j.res && j.res.crash ? `se cerró: ${j.res.crash}` : `perdidos ${drop7(j.res, 'vk')} %, vacíos ${a.empty}, sin lo completo ${a.notFull} de ${a.entered}, reducidos ${a.reducedCenter}`}`); };
    const N = ['a128.armnat.nodraft', 'a160.armnat.rot.nodraft'];
    for (let r = 1; r <= 3; r++) {
      for (const fd of ['extrema', 'mezclada']) for (const n of r % 2 ? N : [...N].reverse()) { await m11(fd, 60, n, { k: `n${r}` }); say(fd, n, 60, `n${r}`); }
      for (const n of r % 2 ? ['a160.armnat', nd] : [nd, 'a160.armnat']) { await m11('varios', 60, n, { k: `n${r}` }); say('varios', n, 60, `n${r}`); }
    }
    for (const fd of ['samples', 'mezclada']) { await m11(fd, 120, nd, { k: 'e' }); say(fd, nd, 120, 'e'); }
    if (!S.jobs['t11-check-nd']) {
      const img = [];
      for (const f of ['extrema', 'mezclada', 'varios']) {
        const r = await checkRun(new URL(`t11-check-nd-imagen-${f}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${B11},vmem0,cap256,pad1`, 'iopts=arm2.armnat.nodraft.cap160', `dir=${PHONE_IMG11}nd`, 'ks=0.1,0.45,0.8,m25,m50,m75,eb,lt', 'watch=900'], 3600);
        const c = (r.checks || []).find((x) => x.what === 'imagen');
        if (!c) { log(`  imagen ${f}: ${r.crash || 'no llegó'}`); continue; }
        for (const x of c.results.filter((y) => y.opt !== 'inc')) img.push({ feed: f, opt: x.opt, at: x.at, diff: x.diff, maxDelta: x.maxDelta, levels: x.snap && x.snap.settled ? x.snap.settled.levels : null });
      }
      if (img.length === 24) { S.jobs['t11-check-nd'] = { status: 'done', img, at: stamp() }; save(); }
      log(`  >> imagen sin borrador: ${img.length} capturas; la mayor, ${Math.max(...img.map((x) => x.diff))} píxeles, hasta ${Math.max(...img.map((x) => x.maxDelta))} niveles`);
    }
  },
  // node tools/t3/run3.mjs p11one <feed> <combinación> [segundos] [lanzamientos]: una corrida suelta (para probar)
  async p11one() {
    const fd = process.argv[3] || 'extrema', n = process.argv[4] || 'a160', secs = +(process.argv[5] || 10), fl = +(process.argv[6] || 0);
    const k = `prueba${Date.now() % 100000}`;
    await m11(fd, 60, n, { secs, fling: fl, k });
    const j = S.jobs[id11(fd, 60, n, k)];
    log(JSON.stringify({ res: j.res, arm: j.arm, armF: j.armF, fr: j.fr && { lostPct: j.fr.lostPct, why: j.fr.why } }).slice(0, 6000));
  },
};

// ================= duodécima prueba (docs/tecnologia.md, "Duodécima prueba de rendimiento") =================
// a2: el armado de la undécima (arm2, 160 MB, armnat, con borrador); a3: el atlas en mosaicos (arm3); .vin: sin lo de
// adentro que queda fuera de su contenedor. Cada corrida trae los tres gestos por separado: bajar (30 s), lanzamientos (los
// 10 de siempre y 10 que cambian de dirección) y subir y bajar en 5 lugares (ges=12, tools/t3/bench3.mjs).
const OPT12 = { a2: `${B11},arm2,armnat`, a3: `${B11},arm3` };
const opt12 = (name) => { const [h, ...r] = name.split('.'); return [OPT12[h], ...r].join(','); };
const id12 = (f, hz, name, k = '') => `t12-${f}-${hz}-${name}${k ? `-${k}` : ''}`;
const job12 = (id) => S.jobs[id] || {};
const FLING12 = 24;
function arm12(a) {
  const o = armShort(a);
  if (!o || a.error) return o;
  const g = a.gone || {};
  return { ...o, gones: (g.gones || []).length, goneList: (g.gones || []).slice(0, 20), downs: (g.downs || []).length, t12: a.t12 || null, vacios: (a.posts || []).filter((p) => !p.s && p.q === 99).slice(0, 20), flingN: (a.flings || []).length };
}
async function m12(f, hz, name, { secs = SECS, ges = true, k = '', dbg = '' } = {}) {
  const id = id12(f, hz, name, k);
  // (el conteo de píxeles por variante solo existe sin vhue)
  const opt = dbg ? opt12(name).replace(',vhue', '') : opt12(name);
  const r = await measure(id, f, 'C', secs, { ...NEW, hz, opt, cap: 160, fling: ges ? FLING12 : 0, ...(ges ? { ges: 12 } : {}), ...(dbg ? { dbg } : {}) });
  const j = S.jobs[id];
  if (j && !j.fr && r && !r.crash) {
    j.fr = frames10(new URL(`${id}.scroll.csv`, DIR), hz);
    try {
      const raw = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
      const at = (x) => arm12(x && x.atlas && x.atlas.arm);
      j.arm = at(raw.scroll);
      if (ges) {
        j.frF = frames10(new URL(`${id}.fling.csv`, DIR), hz);
        j.armF = at(raw.fling);
        j.ud = (raw.ud || []).map((x) => ({ k: x.k, settled: x.settled, error: x.error, fr: frames10(new URL(`${id}.ud-${x.k}.csv`, DIR), hz), arm: arm12(x.arm) }));
      }
      j.temp = [raw.before.batteryTemp, raw.after.batteryTemp, raw.before.battery];
    } catch (e) { j.armErr = String(e && e.message); }
    save();
  }
  const s = sum12(j);
  if (s) log(`  >> ${id}: ${JSON.stringify(s)}`);
  return r;
}
const lostOf = (fr) => (fr ? (fr.presOk ? fr.lostScr : fr.lostThr) : null);
// los tres gestos de una corrida
function sum12(j) {
  if (!j || !j.res || j.res.crash) return j && j.res ? { crash: j.res.crash } : null;
  const a = j.arm || {}, f = j.armF, u = j.ud;
  const o = { bajar: { drop: drop7(j.res, 'vk'), gone: a.gones, vac: a.empty, inc: a.notFull, ent: a.entered } };
  if (f) o.lanz = { drop: j.frF ? +j.frF.lostPct.toFixed(2) : null, gone: f.gones, vac: f.empty, inc: f.notFull, ent: f.entered };
  if (u && u.length) {
    const L = u.reduce((s, x) => s + (lostOf(x.fr) || 0), 0), N = u.reduce((s, x) => s + (x.fr ? x.fr.frames : 0), 0);
    const t = (k) => u.reduce((s, x) => s + ((x.arm && x.arm[k]) || 0), 0);
    o.ud = { drop: N ? +((100 * L) / (N + L)).toFixed(2) : null, gone: t('gones'), vac: t('empty'), inc: t('notFull'), ent: t('entered'), n: u.filter((x) => x.fr && x.arm && !x.arm.error).length, listos: u.filter((x) => x.settled).length };
  }
  return o;
}
const KS12 = ['r1', 'r2', 'r3'];
function comb12(f, name, ks = KS12, hz = 60) {
  const J = ks.map((k) => job12(id12(f, hz, name, k))).filter((j) => j.res && !j.res.crash);
  if (!J.length) return null;
  const Z = J.map(sum12);
  const g = (w) => { const L = Z.map((z) => z[w]).filter(Boolean); const m = (k) => med(L.map((x) => x[k])); return L.length ? { drop: m('drop'), drops: L.map((x) => x.drop), gone: L.reduce((s, x) => s + (x.gone || 0), 0), vac: m('vac'), vacs: L.map((x) => x.vac), inc: m('inc'), incs: L.map((x) => x.inc), ent: m('ent') } : null; };
  return { n: J.length, J, bajar: g('bajar'), ud: g('ud'), lanz: g('lanz') };
}
const pass12 = (c) => !!c && c.n === 3 && ['bajar', 'ud', 'lanz'].every((w) => c[w] && c[w].drop < 5 && c[w].gone === 0)
  && c.bajar.vac <= 2 && c.bajar.inc <= 2 && c.ud.vac === 0 && c.ud.inc === 0 && c.lanz.vac <= 2;
const PHONE_IMG12 = '/sdcard/Android/data/com.soulnet.spike3/files/t12';
const KS_IMG = '0.1,0.45,0.8,m25,m50,m75,eb,lt';
// 0. la verificación, de a partes (cada una queda guardada: si se corta, se retoma; `solo` corre una sola)
const CHK12 = {
  mezclada: { f: 'mezclada', base: `${B11},vmem0,cap256,pad1`, o: ['arm3', 'vnada'] },
  extrema: { f: 'extrema', base: `${B11},vmem0,cap256,pad1`, o: ['arm3', 'vnada'] },
  varios: { f: 'varios', base: `${B11},vmem0,cap256,pad1`, o: ['arm3', 'vnada'] },
  // (arm2: el control; no parte nada, solo cambia de lugar en la página)
  uniones: { f: 'uniones', base: `${B11},vmem0,cap256,pad1`, o: ['arm3', 'arm2.armnat.cap160'] },
  vidriera: { f: 'ventanas', base: `${B11},vmem0,arm3`, o: ['vin', 'vnada'] },
  vinextrema: { f: 'extrema', base: `${B11},vmem0,arm3`, o: ['vin', 'vnada'] },
  mosaicos: { f: 'extrema', base: `${B11},vmem0,arm3`, o: ['churn'] },
  capas: { f: 'capas', base: SK7, o: [`${B9N}.vlowm.vscr`, `${B9N}.vlowm.vscr.arm3`] },
};
async function check12(solo = null) {
  S.chk12 = S.chk12 || {};
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  for (const [name, c] of Object.entries(CHK12)) {
    if (solo ? !solo.includes(name) : S.chk12[name]) continue;
    log(`▶ verificación: ${name}`);
    await ensureDevice();
    const dir = `${PHONE_IMG12}-${name}`; // (la app crea un solo nivel de carpeta)
    sh('rm', '-rf', dir);
    const r = await checkRun(new URL(`t12-check-${name}.json`, DIR), ['img=1', 'only=img', `feeds=${c.f}`, 'imodes=ui', `base=${c.base}`, `iopts=${c.o.join(',')}`, `dir=${dir}`, `ks=${KS_IMG}`, 'watch=900'], 2400);
    const k = (r.checks || []).find((x) => x.what === 'imagen');
    if (!k) { S.chk12[name] = null; save(); log(`  ${name}: no llegó (${String(r.crash || JSON.stringify(r.checks)).slice(0, 300)})`); continue; }
    mkdirSync(new URL(`${name}/`, imgDir), { recursive: true });
    adb(["pull", `${dir}/.`, new URL(`${name}/`, imgDir).pathname.replace(/^\/([A-Z]:)/, '$1')], 300000);
    S.chk12[name] = k.results.filter((x) => x.opt !== 'inc').map((x) => ({ opt: x.opt.split(B9N).join('b9'), at: x.at, w: x.w, diff: x.diff, maxDelta: x.maxDelta, over8Pct: x.over8Pct, over8NoBlurPct: x.over8NoBlurPct, blurPct: x.blurPct, blurMean: x.blurMean, ok: x.ok, vs: x.b && x.b.vs ? { ok: x.b.vs.ok, verts: x.b.vs.verts } : null, listo: !!(x.snap && x.snap.settled && x.snap.settled.ok), niveles: x.snap && x.snap.settled ? x.snap.settled.levels : null, cmp: !!x.cmpOk, file: `${name}/${c.f}-ui-${typeof x.at === 'number' ? Math.round(x.at * 100) : x.at}-${x.opt}` }));
    save();
    log(`  ${name}: ${S.chk12[name].map((x) => `${x.opt}@${x.at} ${x.diff}/${x.maxDelta}${x.listo ? '' : ' (sin terminar)'}`).join(', ')}`);
  }
  if (solo ? solo.includes('malla') : !S.chk12.malla) {
    log('▶ verificación: la malla partida (cada caja de las tres feeds, contra mesh.js y contra la entera)');
    const r = await checkRun(new URL('t12-check-malla.json', DIR), ['only=armchk', 'feeds=mezclada,extrema,varios', `opts=${B11},arm3,armchk`, 'cap=160', 'watch=900'], 2400);
    const c = (r.checks || []).find((x) => x.what === 'armnat');
    S.chk12.malla = c ? { ok: c.ok, results: c.results } : null;
    save();
    log(`  malla: ${JSON.stringify(S.chk12.malla || r.crash).slice(0, 900)}`);
  }
  // cuántos píxeles difieren en más de 1 y de 3 niveles, y si las diferencias forman una recta: las de más de 1 nivel (lin) y
  // todas (lin1; con 1 nivel también salen las rayas de los patrones, por eso se comparan con las del control)
  const { lineas } = await import('../t12/lineas.mjs');
  const p = (x) => new URL(x, imgDir).pathname.replace(/^\/([A-Z]:)/, '$1');
  for (const name of ['uniones', 'mezclada', 'extrema', 'varios', 'mosaicos']) for (const x of S.chk12[name] || []) {
    if (x.opt === 'vnada' || x.mas3 != null) continue;
    const a = p(`${x.file.slice(0, -x.opt.length)}inc.png`), b = p(`${x.file}.png`);
    if (!existsSync(a) || !existsSync(b)) continue;
    const l2 = await lineas(a, b, 2);
    Object.assign(x, { mas1: l2.mas1, mas3: l2.mas3, lin: l2.lineas, lin1: name === 'uniones' ? (await lineas(a, b, 1)).lineas.length : null });
  }
  save();
  return judge12();
}
function judge12() {
  const C = S.chk12 || {};
  const PIX = 1080 * 2400;
  const o = {};
  const img = (names, opt) => { const L = names.flatMap((n) => (C[n] || []).filter((x) => x.opt === opt)); return L; };
  // El criterio del documento (ajustable): 3 niveles como mucho, en no más del 1 % de los píxeles. `literal` lo aplica a
  // todas las diferencias. `ok` cuenta para el 1 % las de más de 1 nivel: las de 1 nivel son el redondeo del filtrado al
  // cambiar de lugar en la página o de triángulo (arm2 también las tiene). En `uniones` se aceptan hasta 2 píxeles por captura
  // en el contorno de una figura girada
  const lim = (L, n, edge = 0) => {
    const bien = (x) => x.cmp && x.listo && x.mas3 != null && x.mas3 <= edge && x.mas1 <= 0.01 * PIX;
    return { ok: L.length === n && L.every(bien), literal: L.length === n && L.every((x) => x.cmp && x.listo && x.maxDelta <= 3 && x.diff <= 0.01 * PIX), n: L.length, mal: L.filter((x) => !bien(x)).length, niveles: Math.max(0, ...L.map((x) => x.maxDelta || 0)), pct: +Math.max(0, ...L.map((x) => (100 * (x.diff || 0)) / PIX)).toFixed(3), mas1: Math.max(0, ...L.map((x) => x.mas1 || 0)), mas3: L.reduce((s2, x) => s2 + (x.mas3 || 0), 0) };
  };
  o.imagen = lim(img(['mezclada', 'extrema', 'varios'], 'arm3'), 24);
  const U = img(['uniones'], 'arm3');
  const LL = img(['uniones', 'mezclada', 'extrema', 'varios'], 'arm3');
  const ctl = img(['uniones'], 'arm2.armnat.cap160');
  o.uniones = { ...lim(U, 8, 2), lineas: LL.reduce((s2, x) => s2 + (x.lin ? x.lin.length : 0), 0), miradas: LL.filter((x) => x.lin).length, lineas1: U.reduce((s2, x) => s2 + (x.lin1 || 0), 0), control: { ...lim(ctl, 8, 2), lineas1: ctl.reduce((s2, x) => s2 + (x.lin1 || 0), 0) } };
  o.uniones.ok = o.uniones.ok && o.uniones.lineas === 0 && o.uniones.miradas === LL.length;
  o.mosaicos = lim(img(['mosaicos'], 'churn'), 8);
  o.malla = C.malla ? { ok: C.malla.ok && C.malla.results.every((x) => x.cover > 0 && x.coverBad === 0), feeds: C.malla.results.map((x) => ({ feed: x.feed, boxes: x.boxes, bad: x.bad, cover: x.cover, coverBad: x.coverBad })) } : { ok: false };
  // el ruido: la base contra sí misma, en las mismas feeds
  const noise = img(['vidriera', 'vinextrema'], 'vnada');
  const nP = Math.max(40, ...noise.map((x) => x.diff || 0)), nL = Math.max(1, ...noise.map((x) => x.maxDelta || 0));
  const V = img(['vidriera', 'vinextrema'], 'vin');
  o.vin = { ok: V.length === 16 && V.every((x) => x.cmp && x.listo && x.diff <= nP && x.maxDelta <= nL), n: V.length, pixeles: Math.max(0, ...V.map((x) => x.diff || 0)), niveles: Math.max(0, ...V.map((x) => x.maxDelta || 0)), ruido: [nP, nL] };
  const K = (C.capas || []);
  o.capas = { ok: K.length === 16 && K.every((x) => x.ok), n: K.length, mal: K.filter((x) => !x.ok).length, over8: Math.max(0, ...K.map((x) => x.over8NoBlurPct || x.over8Pct || 0)) };
  // (vale el criterio del documento tal como está escrito; el flexible, agregado después de ver los datos, queda como dato)
  for (const k of ['imagen', 'uniones', 'mosaicos']) { o[k].flexible = o[k].ok; o[k].ok = o[k].literal && (k !== 'uniones' || (o[k].lineas === 0 && o[k].miradas > 0)); }
  o.ok = ['imagen', 'uniones', 'mosaicos', 'malla', 'vin', 'capas'].every((k) => o[k].ok);
  return o;
}
function report12() {
  const f = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const out = ['# Duodécima prueba de rendimiento (resultados)', '', `Base: \`${B11}\`, a 60 Hz, 160 MB. a2: el armado de la undécima; a3: el atlas en mosaicos. Mediana de 3 corridas (entre paréntesis, las tres). Las desapariciones son la suma de las 3.`, '',
    '## 0. Verificación', '', '```', JSON.stringify(judge12(), null, 1), '```', ''];
  const G = { bajar: 'bajar', ud: 'subir y bajar', lanz: 'lanzamientos' };
  const main = FEEDS11.flatMap((fd) => ['a2', 'a3'].map((n) => [fd, n, comb12(fd, n)])).filter((x) => x[2]);
  out.push('## 1. El armado, por gesto', '', '| Feed | Armado | Gesto | corridas | perdidos | desapariciones | vacíos | sin lo completo | de |', '|---|---|---|---|---|---|---|---|---|');
  for (const [fd, n, c] of main) for (const w of ['bajar', 'ud', 'lanz']) { const g = c[w]; if (g) out.push(`| ${fd} | ${n} | ${G[w]} | ${c.n} | ${f(g.drop, 2)} % (${g.drops.map((x) => f(x, 1)).join(' / ')}) | ${g.gone} | ${f(g.vac, 0)} (${g.vacs.join(' / ')}) | ${f(g.inc, 0)} (${g.incs.join(' / ')}) | ${f(g.ent, 0)} |`); }
  const MM = (J, fn) => med(J.map((j) => { try { return fn(j); } catch { return null; } }));
  const cost = (rows) => {
    out.push('', '| Feed | Armado | GPU media (ms) | subida | suave | baja | capas | principal | vértices/cuadro | trabajo del hilo de render (ms) | KB/s subidos | PSS / gráfica (MB) |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const [fd, n, c] of rows) { const P = (k) => f(MM(c.J, (j) => j.res.vk.pasadas[k][1]), 2); out.push(`| ${fd} | ${n} | ${f(MM(c.J, (j) => j.res.vk.gpu[1]), 2)} | ${P('subida')} | ${P('suave')} | ${P('baja')} | ${P('capas')} | ${P('principal')} | ${f(MM(c.J, (j) => j.res.x9.indices), 0)} | ${f(MM(c.J, (j) => j.fr.cpu.trabajo), 2)} | ${f(MM(c.J, (j) => j.fr.kbps), 0)} | ${f(MM(c.J, (j) => j.res.pss), 0)} / ${f(MM(c.J, (j) => j.res.gfx), 0)} |`); }
  };
  out.push('', '### La GPU por pasada (al bajar, medias)');
  cost(main);
  out.push('', '### El armado y los contadores (al bajar; máximos y sumas de las 3 corridas)', '', '| Feed | Armado | quiso soltar algo que se ve | faltó lugar / bloque | mosaicos libres, mínimo (un canal / color) | asignar (ms, med / p95 / máx) | plantilla (ms) | preparar (ms) | avisos tarde | hilos: ocupados / trabajando | CPU de armado (s) | pedazos (transparentes) |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [fd, n, c] of main) {
    const A = c.J.flatMap((j) => [j.arm, j.armF, ...(j.ud || []).map((x) => x.arm)]).filter((a) => a && !a.error);
    const T = A.map((a) => a.t12).filter(Boolean);
    const B = c.J.map((j) => j.arm).filter(Boolean);
    const s = (k) => (T.length ? T.reduce((q, t) => q + t[k], 0) : null);
    const wk = B.flatMap((a) => a.workers || []);
    out.push(`| ${fd} | ${n} | ${f(s('visTry'), 0)} | ${T.length ? `${s('noTiles')} / ${s('noBlock')}` : f(A.reduce((q, a) => q + a.noFit, 0), 0)} | ${T.length ? `${Math.min(...T.map((t) => t.freeMin.a8))} / ${Math.min(...T.map((t) => t.freeMin.rgba))} de ${T[0].total.a8} / ${T[0].total.rgba}` : '—'} | ${f(med(B.map((a) => a.pack.med)), 0)} / ${f(med(B.map((a) => a.pack.p95)), 0)} / ${f(Math.max(...B.map((a) => a.pack.max || 0)), 0)} | ${T.length ? f(med(B.map((a) => a.t12.tpl.med)), 0) : '—'} | ${f(med(B.map((a) => a.prep.med)), 0)} | ${T.length ? `${s('late')} de ${s('notices')} (máx ${Math.max(...T.map((t) => t.lateMax))} ms)` : '—'} | ${f(med(wk.map((w) => w.busyPct)), 0)} % / ${f(med(wk.map((w) => w.workPct)), 0)} % | ${f(med(B.map((a) => a.cpuMs)) / 1000, 1)} | ${T.length ? `${s('pcs')} (${s('pcsEmpty')})` : '—'} |`);
  }
  // 2. vin
  const vr = ['ventanas', 'extrema'].flatMap((fd) => ['a3', 'a3.vin'].map((n) => [fd, n, comb12(fd, n, ['v1', 'v2', 'v3'])])).filter((x) => x[2]);
  if (vr.length) {
    out.push('', '## 2. Lo de adentro que queda fuera de su contenedor (al bajar; mediana de 3)');
    cost(vr);
    out.push('', '| Feed | Armado | perdidos | cajas probadas / descartadas por cuadro | pedazos probados / descartados | CPU de probarlos (ms) | píxeles con la máscara en 0 (pantallas; % de la pasada principal) |', '|---|---|---|---|---|---|---|');
    for (const [fd, n, c] of vr) {
      const X = (k) => MM(c.J, (j) => j.res.x9[k]);
      const cn = cnt9((job12(id12(fd, 60, n, 'conteo')) || {}).res);
      const main2 = cn ? cn.rows.filter((r) => r.pass === 'principal') : [];
      const all = main2.reduce((a, r) => a + r.all, 0), m0 = main2.reduce((a, r) => a + r.mask0, 0);
      out.push(`| ${fd} | ${n} | ${f(c.bajar.drop, 2)} % | ${f(X('vinCajas'), 1)} / ${f(X('vinCajasAfuera'), 1)} | ${f(X('vinPedazos'), 1)} / ${f(X('vinPedazosAfuera'), 1)} | ${f(X('vinMs'), 3)} | ${cn ? `${f(m0, 2)} (${f((100 * m0) / all, 1)} % de ${f(all, 2)})` : '—'} |`);
    }
  }
  const hz = ['samples', 'mezclada'].map((fd) => [fd, job12(id12(fd, 120, S.elegida12 || 'a3', 'e'))]).filter(([, j]) => j.res);
  if (hz.length) {
    out.push('', `## 3. A 120 Hz (\`${S.elegida12 || 'a3'}\`, 30 s)`, '', '| Feed | fps | perdidos | vacíos | sin lo completo | GPU |', '|---|---|---|---|---|---|');
    for (const [fd, j] of hz) out.push(`| ${fd} | ${j.res.crash || f(fps7(j.res, 'vk'))} | ${f(drop7(j.res, 'vk'))} % | ${j.arm ? j.arm.empty : '—'} | ${j.arm ? j.arm.notFull : '—'} | ${j.res.vk ? f(j.res.vk.gpu[1], 2) : '—'} |`);
  }
  if (S.limits12) out.push('', '## 4. Barridos (60 Hz)', '', '```', JSON.stringify(S.limits12, null, 1), '```');
  const ran = S.order.filter((id) => id.startsWith('t12-') && !/prueba|calentar/.test(id)).map((id) => [id, job12(id)]);
  out.push('', '## Condiciones', '', '| Corrida | batería | temperatura antes → después (°C) | cierre |', '|---|---|---|---|');
  for (const [id, j] of ran) out.push(`| ${id} | ${j.temp ? j.temp[2] : '—'} % | ${j.temp ? `${j.temp[0]} → ${j.temp[1]}` : '—'} | ${(j.res && j.res.crash) || ''} |`);
  out.push('', '## Criterio', '', ...FEEDS11.map((fd) => `- ${fd}: ${pass12(comb12(fd, 'a3')) ? 'cumple' : 'no cumple'}`), `- verificación: ${judge12().ok ? 'aprueba' : 'no aprueba'}`, '');
  writeFileSync(new URL('resumen-12.md', DIR), out.join('\n'));
}
const P12 = {
  async p12check() { log(JSON.stringify(await check12(process.argv[3] ? process.argv[3].split(',') : null))); report12(); },
  async p12report() { report12(); },
  // node tools/t3/run3.mjs p12one <feed> <a2|a3|a3.vin> [segundos] [gestos: 1|0] [dbg]
  async p12one() {
    const k = `prueba${Date.now() % 100000}`;
    await m12(process.argv[3] || 'extrema', 60, process.argv[4] || 'a3', { secs: +(process.argv[5] || 10), ges: process.argv[6] !== '0', k, dbg: process.argv[7] || '' });
  },
  async p12() {
    await ensureDevice();
    await batteryGate();
    const c = await check12();
    log(`verificación: ${JSON.stringify(c)}`);
    report12();
    // (P12_SIGUE=1, a pedido: mide aunque la verificación no apruebe; el resumen la sigue dando por no aprobada)
    if (!c.ok && process.env.P12_SIGUE !== '1') { log('LA VERIFICACIÓN FALLÓ: paro'); return; }
    if (!c.ok) log('la verificación no aprobó; sigo por P12_SIGUE=1');
    // (una corrida corta sin contar por feed: los programas de la GPU quedan en la caché de vwarm)
    for (const fd of [...FEEDS11, 'ventanas']) await m12(fd, 60, 'a3', { secs: 10, ges: false, k: 'calentar' });
    // 1. el armado, intercaladas
    for (let r = 1; r <= 3; r++) {
      for (const fd of FEEDS11) for (const n of r % 2 ? ['a2', 'a3'] : ['a3', 'a2']) await m12(fd, 60, n, { k: `r${r}` });
      report12();
    }
    S.pass12 = c.ok && FEEDS11.every((fd) => pass12(comb12(fd, 'a3')));
    save();
    log(`paso 1: ${S.pass12 ? 'APRUEBA' : 'no aprueba'}`);
    // 2. lo de adentro
    for (let r = 1; r <= 3; r++) for (const fd of ['ventanas', 'extrema']) for (const n of r % 2 ? ['a3', 'a3.vin'] : ['a3.vin', 'a3']) await m12(fd, 60, n, { ges: false, k: `v${r}` });
    // (el conteo de los píxeles con la máscara en 0: no se cronometra)
    for (const fd of ['ventanas', 'extrema']) for (const n of ['a3', 'a3.vin']) await m12(fd, 60, n, { secs: 10, ges: false, k: 'conteo', dbg: 'vkd8192' });
    report12();
    // 3. 120 Hz
    S.elegida12 = 'a3';
    for (const fd of ['samples', 'mezclada']) await m12(fd, 120, 'a3', { ges: false, k: 'e' });
    report12();
    // 4. barridos, solo si aprueba
    if (S.pass12) {
      S.limits12 = S.limits12 || {};
      for (const p of ['b', 'g', 'v']) {
        if (S.limits12[p]) continue;
        S.limits12[p] = await sweep('t12-60', p, 'C', { ...NEW, hz: 60, opt: opt12('a3'), cap: 160, fling: 10 }, { secs: SECS, target: 60 });
        save();
        report12();
      }
    } else log('no aprueba: los barridos no se corren');
    report12();
  },
};

// ================= decimotercera prueba (docs/tecnologia.md, "Decimotercera prueba de rendimiento") =================
// La base es la de la duodécima (arm3 con vin, 160 MB). Los nombres: `base` o las opciones separadas por puntos
// (armlote, armlote.armhora.vplaca, …). Los tres gestos son los de la duodécima; con ges 'lanz', solo los lanzamientos.
const B13 = `${B11},arm3,vin`;
const LOTE13 = 'armlote', TODO13 = 'armlote.armhora.vplaca';
const COMB13 = ['base', LOTE13, TODO13];
const NAME13 = { base: 'base', [LOTE13]: 'lotes', [TODO13]: 'lotes + hora + placa' };
const opt13 = (name) => [B13, ...name.split('.').filter((x) => x !== 'base')].join(',');
const id13 = (f, hz, name, k = '') => `t13-${f}-${hz}-${name}${k ? `-${k}` : ''}`;
const arm13 = (a) => { const o = arm12(a); return o && !a.error ? { ...o, t13: a.t13 || null } : o; };
async function m13(f, hz, name, { secs = SECS, ges = 'todos', k = '', video = '' } = {}) {
  const id = id13(f, hz, name, k);
  const G = ges === 'todos' ? { ges: 12, fling: FLING12 } : ges === 'lanz' ? { ges: 12, ud: 0, fling: FLING12 } : { fling: 0 };
  const r = await measure(id, f, 'C', secs, { ...NEW, hz, opt: opt13(name), cap: 160, ...G, ...(video ? { video } : {}) });
  const j = S.jobs[id];
  if (j && !j.fr && r && !r.crash) {
    j.fr = frames10(new URL(`${id}.scroll.csv`, DIR), hz);
    j.parejo = true; // (con el scroll parejo y la figura que desaparecía corregida)
    try {
      const raw = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
      const at = (x) => arm13(x && x.atlas && x.atlas.arm);
      j.arm = at(raw.scroll);
      j.mhz = raw.sys && raw.sys.scroll ? raw.sys.scroll.gpuMHz || null : null;
      if (ges !== 'no') {
        j.frF = frames10(new URL(`${id}.fling.csv`, DIR), hz);
        j.armF = at(raw.fling);
        j.ud = (raw.ud || []).map((x) => ({ k: x.k, settled: x.settled, error: x.error, fr: frames10(new URL(`${id}.ud-${x.k}.csv`, DIR), hz), arm: arm13(x.arm) }));
      }
      j.temp = [raw.before.batteryTemp, raw.after.batteryTemp, raw.before.battery];
      if (raw.video) j.video = raw.video;
    } catch (e) { j.armErr = String(e && e.message); }
    save();
  }
  const s = sum13(j);
  if (s) log(`  >> ${id}: ${JSON.stringify(s)}`);
  if (j && j.fr) log(`     parejo: bajar ${JSON.stringify((j.fr.mov || {}).pct)} lanz ${JSON.stringify(((j.frF || {}).mov || {}).pct)}`);
  return r;
}
// los tres gestos de una corrida: lo de la duodécima más lo que se vio cada post sin su borrador (del motor)
function sum13(j) {
  const o = sum12(j);
  if (!o || o.crash) return o;
  const add = (g, L) => { if (!g) return; const T = L.map((a) => a && a.t13).filter(Boolean); g.nd = T.length ? Math.max(...T.map((t) => t.ndMax)) : null; g.nd100 = T.length ? T.reduce((s, t) => s + t.nd100, 0) : null; };
  add(o.bajar, [j.arm]);
  add(o.lanz, [j.armF]);
  add(o.ud, (j.ud || []).map((x) => x.arm));
  return o;
}
const KS13 = ['r1', 'r2', 'r3'];
function comb13(f, name, ks = KS13, hz = 60) {
  const J = ks.map((k) => S.jobs[id13(f, hz, name, k)] || {}).filter((j) => j.res && !j.res.crash);
  if (!J.length) return null;
  const Z = J.map(sum13);
  const g = (w) => {
    const L = Z.map((z) => z[w]).filter(Boolean);
    if (!L.length) return null;
    const m = (k) => med(L.map((x) => x[k])), l = (k) => L.map((x) => x[k]);
    return { n: L.length, drop: m('drop'), drops: l('drop'), gone: L.reduce((s, x) => s + (x.gone || 0), 0), goneOk: L.every((x) => x.gone != null), vac: m('vac'), vacs: l('vac'), inc: m('inc'), incs: l('inc'), sin: med(L.map((x) => (x.inc == null ? null : x.inc + x.vac))), ent: m('ent'), nd: m('nd'), nds: l('nd'), nd100: m('nd100') };
  };
  return { n: J.length, J, bajar: g('bajar'), ud: g('ud'), lanz: g('lanz') };
}
// lo que no cumple una combinación en una feed (vacío: cumple todo)
function why13(c) {
  if (!c || c.n < 3) return ['faltan corridas'];
  const o = [];
  for (const [w, n] of [['bajar', 'al bajar'], ['ud', 'al subir y bajar'], ['lanz', 'en los lanzamientos']]) {
    const g = c[w];
    if (!g || g.n < 3) { o.push(`${n}: sin datos`); continue; }
    if (!(g.drop < 5)) o.push(`${n}: ${g.drop} % de cuadros perdidos`);
    if (g.gone || !g.goneOk) o.push(`${n}: ${g.goneOk ? `${g.gone} desapariciones` : 'sin el registro de desapariciones'}`);
    if (w !== 'ud' && !(g.nd != null && g.nd <= 100)) o.push(`${n}: un post ${g.nd == null ? '(sin dato)' : `${Math.round(g.nd)} ms`} sin su borrador`);
  }
  // (un post que entra vacío también entra sin lo completo)
  if (c.bajar && !(c.bajar.sin <= 2)) o.push(`al bajar: ${c.bajar.sin} entran sin lo completo`);
  if (c.ud && !(c.ud.vac === 0 && c.ud.inc === 0)) o.push(`al subir y bajar: ${c.ud.vac} vacíos y ${c.ud.inc} sin lo completo`);
  return o;
}
const okComb13 = (name) => FEEDS11.every((fd) => why13(comb13(fd, name)).length === 0);
// la mejor combinación del paso 1: la que menos cosas no cumple y, si empatan, la que menos tiempo deja un post sin borrador
// (la suma de los máximos al bajar y en los lanzamientos de las tres feeds)
function best13() {
  const L = COMB13.map((n) => {
    const C = FEEDS11.map((fd) => comb13(fd, n));
    return { n, bad: C.reduce((s, c) => s + why13(c).length, 0), nd: C.reduce((s, c) => s + (c && c.bajar && c.bajar.nd != null ? c.bajar.nd : 1e6) + (c && c.lanz && c.lanz.nd != null ? c.lanz.nd : 1e6), 0) };
  });
  L.sort((a, b) => a.bad - b.bad || a.nd - b.nd);
  return L[0].n;
}
const N_SAMPLES13 = JSON.parse(readFileSync(new URL('src/data/samples.json', ROOT), 'utf8')).length;
const PHONE_IMG13 = '/sdcard/Android/data/com.soulnet.spike3/files/t13';
const VM13 = `${B13},vmem0`;
const DEC13 = `${B11},vmem0,cap256,pad1`; // (el armado de la décima, sin girar cajas)
// (vnada: la base contra sí misma, el ruido de la captura; vnada:vkd131072: la base con las capas en otro lugar de su
// página, el redondeo de cambiar de lugar, que es lo que hacen vlfit y vlhalf)
const LUGAR13 = 'vnada:vkd131072';
const UNO13 = ['armlote', 'vlfit', 'vlhalf', 'vf16', 'vnada', LUGAR13, 'lugares'];
// (lugares: la base con todas las cajas en otros mosaicos, el control de armlote, que cambia el orden en que se reparten)
const CHK13 = {
  mezclada: { f: 'mezclada', base: DEC13, o: [`arm3.vin.${TODO13}`] },
  extrema: { f: 'extrema', base: DEC13, o: [`arm3.vin.${TODO13}`] },
  varios: { f: 'varios', base: DEC13, o: [`arm3.vin.${TODO13}`] },
  uniones: { f: 'uniones', base: DEC13, o: [`arm3.vin.${TODO13}`] },
  mosaicos: { f: 'extrema', base: VM13, o: [`${TODO13}.churn`] },
  'una-mezclada': { f: 'mezclada', base: VM13, o: UNO13 },
  'una-extrema': { f: 'extrema', base: VM13, o: UNO13 },
  'una-varios': { f: 'varios', base: VM13, o: UNO13 },
  capas: { f: 'capas', base: VM13, o: ['vlfit', 'vlhalf', 'vnada', LUGAR13] },
  // (para mirar: cada post de ejemplo y su placa; de a 8 lugares, que es lo que entra en las capturas guardadas)
  ...Object.fromEntries(Array.from({ length: Math.ceil(N_SAMPLES13 / 8) }, (_, b) => [`placas${b + 1}`, { f: 'samples', base: VM13, o: ['vplaca.placatodo'], ks: Array.from({ length: Math.min(8, N_SAMPLES13 - 8 * b) }, (_x, k) => `p${8 * b + k}`).join(','), ver: true }])),
};
async function check13(solo = null) {
  S.chk13 = S.chk13 || {};
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  const { lineas } = await import('../t12/lineas.mjs');
  const p = (x) => new URL(x, imgDir).pathname.replace(/^\/([A-Z]:)/, '$1');
  for (const [name, c] of Object.entries(CHK13)) {
    if (solo ? !solo.includes(name) : S.chk13[name]) continue;
    // (P13_OPTS=opción,opción: solo esas, sin tocar lo ya hecho de las demás)
    const only = process.env.P13_OPTS ? process.env.P13_OPTS.split(',').filter((x) => c.o.includes(x)) : c.o;
    const old = process.env.P13_OPTS ? (S.chk13[name] || []).filter((x) => !only.includes(x.opt)) : [];
    log(`▶ verificación: ${name}`);
    await ensureDevice();
    const dir = `${PHONE_IMG13}-${name}`;
    sh('rm', '-rf', dir);
    const r = await checkRun(new URL(`t13-check-${name}.json`, DIR), ['img=1', 'only=img', `feeds=${c.f}`, 'imodes=ui', `base=${c.base}`, `iopts=${only.join(',')}`, `dir=${dir}`, `ks=${c.ks || KS_IMG}`, 'cap=160', 'watch=900'], 3000);
    const k = (r.checks || []).find((x) => x.what === 'imagen');
    if (!k) { S.chk13[name] = null; save(); log(`  ${name}: no llegó (${String(r.crash || JSON.stringify(r.checks)).slice(0, 300)})`); continue; }
    mkdirSync(new URL(`${name}/`, imgDir), { recursive: true });
    adb(['pull', `${dir}/.`, p(`${name}/`)], 300000);
    S.chk13[name] = [...old, ...k.results.filter((x) => x.opt !== 'inc').map((x) => ({
      opt: x.opt, at: x.at, w: x.w, h: x.h, diff: x.diff, maxDelta: x.maxDelta, cmp: !!x.cmpOk, listo: !!(x.snap && x.snap.settled && x.snap.settled.ok), vs: x.b && x.b.vs ? x.b.vs.ok : null,
      placas: x.snap && x.snap.placas != null ? x.snap.placas : null, half: x.snap && x.snap.half ? x.snap.half : null,
      file: `${name}/${c.f}-ui-${typeof x.at === 'number' ? Math.round(x.at * 100) : x.at}-${x.opt}`,
    }))];
    save();
    log(`  ${name}: ${S.chk13[name].map((x) => `${x.opt}@${x.at} ${x.diff}/${x.maxDelta}${x.listo ? '' : ' (sin terminar)'}`).join(', ')}`);
  }
  for (const [name, L] of Object.entries(S.chk13)) for (const x of L || []) {
    if (CHK13[name].ver || x.opt === 'vnada' || x.mas3 != null) continue;
    const a = p(`${x.file.slice(0, -x.opt.length)}inc.png`), b = p(`${x.file}.png`);
    if (!existsSync(a) || !existsSync(b)) continue;
    const l = await lineas(a, b, 2);
    Object.assign(x, { mas1: l.mas1, mas3: l.mas3, lin: l.lineas.length });
  }
  save();
  return judge13();
}
function judge13() {
  const C = S.chk13 || {};
  const get = (names, opt) => names.flatMap((n) => (C[n] || []).filter((x) => x.opt === opt));
  const mx = (L, f) => Math.max(0, ...L.map((x) => f(x) || 0));
  // el criterio nuevo, en cada captura: como mucho el 0,1 % de los píxeles con más de 1 nivel, como mucho 10 con más de 3 y
  // ninguna recta entre los de más de 1
  const img = (L, n) => {
    const bien = (x) => x.cmp && x.listo && x.mas3 != null && x.mas1 <= 0.001 * x.w * x.h && x.mas3 <= 10 && x.lin === 0;
    return { ok: L.length === n && L.every(bien), n: L.length, de: n, mal: L.filter((x) => !bien(x)).map((x) => x.file), mas1: mx(L, (x) => x.mas1), mas3: mx(L, (x) => x.mas3), rectas: L.reduce((s, x) => s + (x.lin || 0), 0), niveles: mx(L, (x) => x.maxDelta) };
  };
  const T3 = ['una-mezclada', 'una-extrema', 'una-varios'];
  // el ruido: la base contra sí misma, en la misma feed
  // (`solo`: contra la captura repetida nada más; el ruido con el que se decide incluye, para las que mueven las capas de
  // página, el control con las capas corridas)
  const same = (names, opt, n, mueve = 'lugares') => {
    const L = names.flatMap((nm) => { const z = get([nm], 'vnada'), z2 = get([nm], mueve), zz = [...z, ...z2]; const p0 = mx(zz, (x) => x.diff), l0 = mx(zz, (x) => x.maxDelta), p1 = mx(z, (x) => x.diff), l1 = mx(z, (x) => x.maxDelta); return get([nm], opt).map((x) => ({ ...x, solo: x.diff <= p1 && x.maxDelta <= l1, bien: z.length === 8 && z2.length === 8 && x.cmp && x.listo && x.diff <= p0 && x.maxDelta <= l0, ruido: [p0, l0] })); });
    return { ok: L.length === n && L.every((x) => x.bien), n: L.length, de: n, mal: L.filter((x) => !x.bien).map((x) => `${x.file} ${x.diff}/${x.maxDelta} (ruido ${x.ruido.join('/')})`), malContraRepetir: L.filter((x) => !x.solo).length, pixeles: mx(L, (x) => x.diff), niveles: mx(L, (x) => x.maxDelta) };
  };
  const o = {};
  o.imagen = img(get(['mezclada', 'extrema', 'varios'], `arm3.vin.${TODO13}`), 24);
  o.uniones = img(get(['uniones'], `arm3.vin.${TODO13}`), 8);
  o.mosaicos = img(get(['mosaicos'], `${TODO13}.churn`), 8);
  o.armlote = same(T3, 'armlote', 24);
  const P = [...get(['mezclada', 'extrema', 'varios', 'uniones'], `arm3.vin.${TODO13}`), ...get(['mosaicos'], `${TODO13}.churn`)];
  o.vplaca = { ok: P.length === 40 && P.every((x) => x.placas === 0), n: P.length, placas: P.reduce((s, x) => s + (x.placas || 0), 0) };
  o.vlfit = same([...T3, 'capas'], 'vlfit', 32, 'vnada-vkd131072');
  const H = get([...T3, 'capas'], 'vlhalf');
  const hs = (k) => H.reduce((s, x) => s + ((x.half && x.half[k]) || 0), 0);
  o.vlhalf = { ...same([...T3, 'capas'], 'vlhalf', 32, 'vnada-vkd131072'), pintadas: hs('pintadas'), copiadas: hs('copiadas'), fueraDeTurno: hs('fueraDeTurno'), distintas: hs('distintas'), sinCubrir: hs('sinCubrir'), noEnteras: hs('noEnteras'), noEntran: hs('noEntran') };
  // (sin ninguna copiada no se verificó nada)
  o.vlhalf.ok = o.vlhalf.ok && H.every((x) => x.half) && o.vlhalf.copiadas > 0 && !o.vlhalf.distintas && !o.vlhalf.sinCubrir && !o.vlhalf.noEnteras;
  o.vf16 = img(get(T3, 'vf16'), 24);
  o.ok = ['imagen', 'uniones', 'mosaicos', 'armlote', 'vplaca', 'vlfit', 'vlhalf', 'vf16'].every((k) => o[k].ok);
  return o;
}
async function report13() {
  const f = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const nm = (n) => NAME13[n] || n.split('.').join(' + ');
  const MM = (J, fn) => med(J.map((j) => { try { return fn(j); } catch { return null; } }));
  const out = ['# Decimotercera prueba de rendimiento (resultados)', '', `Base: \`${B13}\`, 160 MB. Mediana de 3 corridas (entre paréntesis, las tres). Las desapariciones son la suma de las 3.`, '',
    '## 0. Verificación', '', '```', JSON.stringify(judge13(), null, 1), '```', '', `Para mirar: cada post de ejemplo (\`-inc.png\`) y su placa (\`-vplaca.placatodo.png\`), en \`imagenes/placas*/\`.`, ''];
  const G = { bajar: 'bajar', ud: 'subir y bajar', lanz: 'lanzamientos' };
  const main = FEEDS11.flatMap((fd) => COMB13.map((n) => [fd, n, comb13(fd, n)])).filter((x) => x[2]);
  const two = ['extrema', 'varios'].map((fd) => [fd, `${TODO13}.prepya`, comb13(fd, `${TODO13}.prepya`, ['p1'])]).filter((x) => x[2]);
  out.push('## 1 y 2. El armado, por gesto (60 Hz)', '', '| Feed | Armado | Gesto | corridas | perdidos | desapariciones | más tiempo sin su borrador (ms) | posts > 100 ms | vacíos | sin lo completo | de |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [fd, n, c] of [...main, ...two]) for (const w of ['bajar', 'ud', 'lanz']) { const g = c[w]; if (g && (w === 'lanz' || !n.includes('prepya'))) out.push(`| ${fd} | ${nm(n)} | ${G[w]} | ${g.n} | ${f(g.drop, 2)} % (${g.drops.map((x) => f(x, 1)).join(' / ')}) | ${g.gone} | ${f(g.nd, 0)} (${g.nds.map((x) => f(x, 0)).join(' / ')}) | ${f(g.nd100, 0)} | ${f(g.vac, 0)} (${g.vacs.join(' / ')}) | ${f(g.inc, 0)} (${g.incs.join(' / ')}) | ${f(g.ent, 0)} |`); }
  const pick = (c, w) => c.J.map((j) => (w === 'lanz' ? j.armF : j.arm)).map((a) => a && a.t13).filter(Boolean);
  out.push('', '### El hilo de JS y los lotes (mediana de las corridas)', '', '| Feed | Armado | Gesto | CPU por caja (ms): elegir / mandar / recibir | por viaje | cajas / viajes | borrador (ms, med / p95) | borradores por s en un lanzamiento | lotes (borrador / completo) | cajas por lote (media / máx) | cortados (soltado / pausado) |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [fd, n, c] of [...main, ...two]) for (const w of ['bajar', 'lanz']) {
    const T = pick(c, w);
    if (!T.length || (w === 'bajar' && n.includes('prepya'))) continue;
    const m = (fn, d = 2) => f(med(T.map((t) => { try { return fn(t); } catch { return null; } })), d);
    out.push(`| ${fd} | ${nm(n)} | ${G[w]} | ${m((t) => t.js.pickBox, 3)} / ${m((t) => t.js.sendBox, 3)} / ${m((t) => t.js.recvBox, 3)} | ${m((t) => t.js.pickTrip)} / ${m((t) => t.js.sendTrip)} / ${m((t) => t.js.recvTrip)} | ${m((t) => t.js.boxes, 0)} / ${m((t) => t.js.trips, 0)} | ${m((t) => t.draftMs.med, 0)} / ${m((t) => t.draftMs.p95, 0)} | ${m((t) => t.fling.porSegundo, 1)} | ${m((t) => t.lots.draft, 0)} / ${m((t) => t.lots.full, 0)} | ${m((t) => t.lots.boxes.mean, 1)} / ${m((t) => t.lots.boxes.max, 0)} | ${m((t) => t.lots.cutDead, 0)} / ${m((t) => t.lots.cutHold, 0)} |`);
  }
  const X = (j, w, k) => { const x = w === 'lanz' ? j.res.x9f : j.res.x9; const fr = w === 'lanz' ? j.frF : j.fr; return x && x[k] != null && fr ? x[k] * fr.frames : null; };
  out.push('', '### La hora de llegada y la placa (mediana de las corridas)', '', '| Feed | Armado | Gesto | salteados | volvieron a la lista | pasaron de largo | habrían llegado | error de la hora de entrada (ms, mitad / p95) | error de la hora del borrador (ms) | placas × ms | cuadros sin el Fondo de algún post |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [fd, n, c] of [...main, ...two].filter((x) => x[1].includes('armhora'))) for (const w of ['bajar', 'lanz']) {
    const T = pick(c, w);
    if (!T.length || (w === 'bajar' && n.includes('prepya'))) continue;
    const m = (fn, d = 0) => f(med(T.map((t) => { try { return fn(t); } catch { return null; } })), d);
    out.push(`| ${fd} | ${nm(n)} | ${G[w]} | ${m((t) => t.skip.n)} | ${m((t) => t.skip.back)} | ${m((t) => t.skip.gone)} | ${m((t) => t.skip.would)} | ${m((t) => t.eta.enter.abs)} / ${m((t) => t.eta.enter.abs95)} | ${m((t) => t.eta.ready.abs)} / ${m((t) => t.eta.ready.abs95)} | ${f(MM(c.J, (j) => { const x = X(j, w, 'placas'); return x == null ? null : (x * 1000) / 60; }), 0)} | ${f(MM(c.J, (j) => X(j, w, 'fondoFalta')), 0)} |`);
  }
  // los posts que más se vieron sin su borrador, y por qué
  const worst = main.flatMap(([fd, n, c]) => ['bajar', 'lanz'].flatMap((w) => pick(c, w).flatMap((t) => t.nd.filter((x) => x.nd > 100).map((x) => ({ fd, n, w, ...x }))))).sort((a, b) => b.nd - a.nd).slice(0, 25);
  if (worst.length) out.push('', '### Los que más se vieron sin su borrador', '', '| Feed | Armado | Gesto | post | ms sin borrador | se empezó a preparar (ms antes de entrar) | borrador listo (ms después de entrar) | preparar (ms) |', '|---|---|---|---|---|---|---|---|', ...worst.map((x) => `| ${x.fd} | ${nm(x.n)} | ${G[x.w]} | ${x.i} | ${f(x.nd, 0)} | ${f(x.win, 0)} | ${f(x.draft, 0)} | ${f(x.prep, 0)} |`));
  // 3 y 4. la GPU
  const gpu = (rows, base) => {
    out.push('', '| Feed | Opción | corridas | GPU media (ms) | contra la base | capas (ms) | contra la base | principal (ms) | perdidos | pantallas de capas reservadas / pintadas | capas pintadas / copiadas | fuera de turno (por emparejar) | no entraron | sin cubrir / corrida no entera | páginas | CPU de elegir las capas (ms) | GPU (MHz) |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const [fd, n, c] of rows) {
      const g = (cc) => MM(cc.J, (j) => j.res.vk.gpu[1]), P = (cc, k) => MM(cc.J, (j) => j.res.vk.pasadas[k][1]), x = (k) => MM(c.J, (j) => j.res.x9[k]);
      const b = rows.find((r) => r[0] === fd && r[1] === base);
      const d = (fn) => (b && n !== base && fn(c) != null && fn(b[2]) != null ? `${fn(c) - fn(b[2]) >= 0 ? '+' : ''}${f(fn(c) - fn(b[2]), 2)}` : '—');
      out.push(`| ${fd} | ${n === base ? 'nada' : n.slice(base.length + 1).split('.').join(' + ')} | ${c.n} | ${f(g(c), 2)} | ${d(g)} | ${f(P(c, 'capas'), 2)} | ${d((q) => P(q, 'capas'))} | ${f(P(c, 'principal'), 2)} | ${f(c.bajar && c.bajar.drop, 2)} % | ${f(x('capasReserva'), 2)} / ${f(x('capasPintadas'), 2)} | ${f(x('capasN'), 1)} / ${f(x('capasCopiadas'), 1)} | ${f(x('capasFueraDeTurno'), 2)} (${f(x('capasEmparejar'), 2)}) | ${f(x('capasNoEntran'), 3)} | ${f(x('capasSinCubrir'), 3)} / ${f(x('capasCorridaNoEntera'), 3)} | ${f(x('paginasUsadas'), 1)} | ${f(x('capasMs'), 3)} | ${f(MM(c.J, (j) => j.mhz.med), 0)} |`);
    }
  };
  const b = S.best13;
  if (b) {
    const R3 = ['extrema', 'mezclada'].flatMap((fd) => GPU60(b).map((n) => [fd, n, comb13(fd, n, ['g1', 'g2', 'g3'])])).filter((x) => x[2]);
    const cost = (S.jobs['t13-costo'] || {}).res;
    if (cost && cost.cost) {
      const L = COST13.map((k) => cost.cost.find((x) => x.name === k)).filter(Boolean);
      out.push('', '## 3. La GPU a 60 Hz (al bajar)', '', '### El modelo de costo', '', '| Configuración | ms por millón de fragmentos |', '|---|---|', ...L.map((x) => `| ${x.name} | ${f(x.msPerMFrag, 3)} |`), '', '(`m`: `mediump`; `h`: `float16_t`)');
    }
    try {
      const { table } = await import('../t13/spv.mjs');
      const info = R3.concat(main).flatMap((r) => r[2].J).map((j) => j.res.vkInfo && j.res.vkInfo.f16).filter(Boolean);
      const f16 = info.find((x) => x.usa) || info[0];
      out.push('', '### Las conversiones entre 16 y 32 bits de cada variante (del SPIR-V)', '', `Dispositivo: ${f16 ? `shaderFloat16 ${f16.shaderFloat16 ? 'sí' : 'no'}, storageInputOutput16 ${f16.storageInputOutput16 ? 'sí (se usan las variantes h1i)' : 'no (se usan las h1h)'}` : '—'}`, '', '| Variante | a 16 | a 32 | cuentas en 16 | en 32 |', '|---|---|---|---|---|', ...table().map((x) => `| ${x.n} | ${x.a16} | ${x.a32} | ${x.op16} | ${x.op32} |`));
    } catch (e) { out.push('', `(sin la tabla de conversiones: ${e.message})`); }
    if (R3.length) gpu(R3, b);
    const R4 = ['extrema', 'mezclada'].flatMap((fd) => GPU120(b).map((n) => [fd, n, comb13(fd, n, ['h1', 'h2', 'h3'], 120)])).filter((x) => x[2]);
    const sm = comb13('samples', `${b}.vlfit.vlhalf.vf16`, ['h1'], 120);
    if (R4.length || sm) { out.push('', '## 4. La GPU a 120 Hz (al bajar)'); gpu([...R4, ...(sm ? [['samples', `${b}.vlfit.vlhalf.vf16`, sm]] : [])], b); }
  }
  const vids = S.order.map((id) => [id, S.jobs[id]]).filter(([id, j]) => /-video$/.test(id) && j && j.video);
  if (vids.length) out.push('', '## 5. Videos, para mirar', '', ...vids.map(([id]) => `- \`${id}.mp4\``));
  if (S.limits13) out.push('', '## 6. Barridos (60 Hz)', '', '```', JSON.stringify(S.limits13, null, 1), '```');
  const ran = S.order.filter((id) => id.startsWith('t13-') && !/prueba|calentar/.test(id)).map((id) => [id, S.jobs[id] || {}]);
  out.push('', '## Condiciones', '', '| Corrida | batería | temperatura antes → después (°C) | cierre |', '|---|---|---|---|');
  for (const [id, j] of ran) out.push(`| ${id} | ${j.temp ? j.temp[2] : '—'} % | ${j.temp ? `${j.temp[0]} → ${j.temp[1]}` : '—'} | ${(j.res && j.res.crash) || ''} |`);
  out.push('', '## Criterio', '', '| Armado | Feed | |', '|---|---|---|');
  for (const n of COMB13) for (const fd of FEEDS11) { const w = why13(comb13(fd, n)); out.push(`| ${nm(n)} | ${fd} | ${w.length ? `no cumple: ${w.join('; ')}` : 'cumple'} |`); }
  const v = judge13().ok;
  out.push('', `- verificación: ${v ? 'aprueba' : 'no aprueba'}`, `- la prueba: ${v && COMB13.some(okComb13) ? 'APRUEBA' : 'no aprueba'}`, '');
  writeFileSync(new URL('resumen-13.md', DIR), out.join('\n'));
}
const GPU60 = (b) => [b, `${b}.vlfit`, `${b}.vf16`];
const GPU120 = (b) => [b, `${b}.vlfit`, `${b}.vlhalf`, `${b}.vf16`, `${b}.vlfit.vlhalf.vf16`];
const COST13 = ['base', 'alu32', 'alu32m', 'alu32h', 'tex1', 'tex1alu32', 'tex1alu32m', 'tex1alu32h'];
// intercaladas: cada vuelta empieza por otra, para que ninguna caiga siempre en el mismo lugar
const turn = (L, r) => L.map((_, k) => L[(k + r - 1) % L.length]);
const P13 = {
  // node tools/t3/run3.mjs p13check [parte,parte]: solo la verificación (las partes, en CHK13)
  async p13check() { log(JSON.stringify(await check13(process.argv[3] ? process.argv[3].split(',') : null))); await report13(); },
  async p13report() { await report13(); },
  // node tools/t3/run3.mjs p13one <feed> <combinación> [segundos] [gestos: todos|lanz|no] [hz]: una corrida suelta
  async p13one() {
    await m13(process.argv[3] || 'varios', +(process.argv[7] || 60), process.argv[4] || TODO13, { secs: +(process.argv[5] || 10), ges: process.argv[6] || 'todos', k: `prueba${Date.now() % 100000}` });
  },
  async p13() {
    await ensureDevice();
    await batteryGate();
    // 0. la verificación
    const c = await check13();
    log(`verificación: ${JSON.stringify(c)}`);
    await report13();
    // (P13_SIGUE=1, a pedido: mide aunque la verificación no apruebe; el resumen la sigue dando por no aprobada)
    if (!c.ok && process.env.P13_SIGUE !== '1') { log('LA VERIFICACIÓN FALLÓ: paro'); return; }
    if (!c.ok) log('la verificación no aprobó; sigo por P13_SIGUE=1');
    // (una corrida corta sin contar por feed: los programas de la GPU quedan en la caché de vwarm)
    for (const fd of FEEDS11) await m13(fd, 60, TODO13, { secs: 10, ges: 'no', k: 'calentar' });
    // 1. los lanzamientos
    for (let r = 1; r <= 3; r++) {
      for (const fd of FEEDS11) for (const n of turn(COMB13, r)) await m13(fd, 60, n, { k: `r${r}` });
      await report13();
    }
    S.best13 = best13();
    S.pass13 = COMB13.filter(okComb13);
    save();
    log(`paso 1: ${S.pass13.length ? `APRUEBA con ${S.pass13.join(', ')}` : 'no aprueba'}; la mejor, ${S.best13}`);
    // 2. el techo de preparar antes
    for (const fd of ['extrema', 'varios']) await m13(fd, 60, `${TODO13}.prepya`, { secs: 5, ges: 'lanz', k: 'p1' });
    await report13();
    // 3. la GPU a 60 Hz
    await measure('t13-costo', 'extrema', 'C', 90, { ...NEW, hz: 60, opt: `${B13},vcost`, cap: 160, fling: 0 });
    const b = S.best13;
    for (const n of GPU60(b).slice(1)) await m13('extrema', 60, n, { secs: 10, ges: 'no', k: 'calentar' });
    for (let r = 1; r <= 3; r++) for (const fd of ['extrema', 'mezclada']) for (const n of turn(GPU60(b), r)) await m13(fd, 60, n, { ges: 'no', k: `g${r}` });
    await report13();
    // 4. a 120 Hz
    for (let r = 1; r <= 3; r++) {
      for (const fd of ['extrema', 'mezclada']) for (const n of turn(GPU120(b), r)) await m13(fd, 120, n, { ges: 'no', k: `h${r}` });
      await report13();
    }
    await m13('samples', 120, `${b}.vlfit.vlhalf.vf16`, { ges: 'no', k: 'h1' });
    await report13();
    // 5. los videos (corridas aparte: grabar la pantalla también cuesta, sus tiempos no cuentan)
    await PHASES.p13video();
    // 6. barridos, solo si aprueba
    if (S.pass13.length) {
      S.limits13 = S.limits13 || {};
      for (const p of ['b', 'g', 'v']) {
        if (S.limits13[p]) continue;
        S.limits13[p] = await sweep('t13-60', p, 'C', { ...NEW, hz: 60, opt: opt13(b), cap: 160, fling: 10 }, { secs: SECS, target: 60 });
        save();
        await report13();
      }
    } else log('no aprueba: los barridos no se corren');
    await report13();
  },
  async p13video() {
    const sinPlaca = 'armlote.armhora';
    for (const fd of ['varios', 'mezclada']) for (const n of [sinPlaca, TODO13]) await m13(fd, 60, n, { secs: 5, ges: 'lanz', k: 'video', video: 'fling' });
    const b = S.best13 || TODO13;
    for (const fd of ['extrema', 'capas']) for (const n of [b, `${b}.vlhalf`]) await m13(fd, 120, n, { secs: 20, ges: 'no', k: 'video', video: 'scroll' });
    await report13();
  },
};

// ================= decimocuarta prueba (docs/tecnologia.md, "Decimocuarta prueba de rendimiento") =================
// La base: arm3 con vin, armlote, vplaca y vlfit, 160 MB. `dos`: con prepguarda y prepantes; `tres`: además, prepcpp.
// El gesto "nuevos y vistos" (nv) va en las feeds de 60 posts; los tres gestos de la decimotercera y la imagen, en las de 30.
const B14 = `${B13},armlote,vplaca,vlfit`;
const OPT14 = { base: '', dos: 'prepguarda,prepantes', tres: 'prepguarda,prepantes,prepcpp' };
const NAME14 = { base: 'base', dos: 'las dos', tres: 'las tres' };
// (n.vlhalf: con otra opción encima)
const opt14 = (n) => { const [h, ...r] = n.split('.'); return [B14, OPT14[h], ...r].filter(Boolean).join(','); };
const nm14 = (n) => { const [h, ...r] = n.split('.'); return [NAME14[h], ...r].join(' + '); };
const id14 = (f, hz, n, k) => `t14-${f}-${hz}-${n}-${k}`;
const arm14 = (a) => { const o = arm13(a); return o && !a.error ? { ...o, t14: a.t14 || null, nds: (a.posts || []).filter((p) => p.nd > 0).map((p) => ({ i: p.i, nd: p.nd, win: p.win, draft: p.draft, prep: p.prep, ready: p.ready, adv: p.adv })) } : o; };
async function nv14(f, hz, n, { k = 'r1', video = '', smp = null } = {}) {
  const id = id14(f, hz, n, k);
  const r = await measure(id, f === 'samples' ? f : `${f}60`, 'C', 0, { ...NEW, hz, opt: opt14(n), cap: 160, nv: 1, fling: 0, ...(video ? { video: 1 } : {}), ...(smp != null ? { smp } : {}) });
  const j = S.jobs[id];
  if (j && !j.nv && r && !r.crash) {
    try {
      const raw = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
      j.nv = {};
      for (const [w, tag] of [['nuevos', 'nvb'], ['vistos', 'nvs']]) {
        const x = raw.nv[w];
        j.nv[w] = { gms: x.gms, llego: x.llego, fr: frames10(new URL(`${id}.${tag}.csv`, DIR), hz), arm: arm14(x.atlas && x.atlas.arm), error: x.error };
      }
      j.antes = raw.nv.antes;
      j.temp = [raw.before.batteryTemp, raw.after.batteryTemp, raw.before.battery];
      if (raw.video) j.video = raw.video;
    } catch (e) { j.armErr = String(e && e.message); }
    save();
  }
  if (j && j.nv) for (const w of ['nuevos', 'vistos']) log(`  >> ${id} ${w}: ${JSON.stringify(sum14(j, w))}`); else log(`  !! ${id}: ${(j && j.armErr) || (r && r.crash) || 'sin datos'}`);
  return r;
}
function sum14(j, w) {
  const x = j && j.nv && j.nv[w];
  if (!x || !x.fr || !x.arm || x.arm.error) return null;
  const a = x.arm, T = a.t14 || {};
  return {
    nd: Math.round(a.t13.ndMax), nd100: a.t13.nd100, ndSum: a.t13.ndSum, drop: +x.fr.lostPct.toFixed(2), gone: a.gones, vac: a.empty, ent: a.entered, llego: x.llego, s: +(x.gms / 1000).toFixed(1),
    prep: (T.list || []).length, usados: T.reused, listos: T.preparados, demoras: T.late, demoraMax: T.lateMax, borrador: a.t13.draftMs.med, borrador95: a.t13.draftMs.p95,
  };
}
// (los tres gestos de la decimotercera, en las feeds de 30)
async function g14(f, n, k = 'g1') {
  const id = id14(f, 60, n, k);
  const r = await measure(id, f, 'C', SECS, { ...NEW, hz: 60, opt: opt14(n), cap: 160, ges: 12, fling: FLING12 });
  const j = S.jobs[id];
  if (j && !j.fr && r && !r.crash) {
    j.fr = frames10(new URL(`${id}.scroll.csv`, DIR), 60);
    try {
      const raw = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
      const at = (x) => arm14(x && x.atlas && x.atlas.arm);
      j.arm = at(raw.scroll);
      j.frF = frames10(new URL(`${id}.fling.csv`, DIR), 60);
      j.armF = at(raw.fling);
      j.ud = (raw.ud || []).map((x) => ({ k: x.k, settled: x.settled, error: x.error, fr: frames10(new URL(`${id}.ud-${x.k}.csv`, DIR), 60), arm: arm14(x.arm) }));
      j.temp = [raw.before.batteryTemp, raw.after.batteryTemp, raw.before.battery];
    } catch (e) { j.armErr = String(e && e.message); }
    save();
  }
  log(`  >> ${id}: ${JSON.stringify(sum13(j))}`);
  return r;
}
// ---------- la verificación ----------
const VM14 = `${B14},vmem0`;
const PHONE_IMG14 = '/sdcard/Android/data/com.soulnet.spike3/files/t14';
const CHK14 = {
  // (después de bajar y volver: churn, 60 s de ida y vuelta)
  dos: { f: 'varios', base: VM14, o: [`${OPT14.dos.split(',').join('.')}.churn`] },
  // (los 24 lugares de siempre, contra la preparación en JavaScript)
  tres: { f: 'mezclada,extrema,varios', base: `${VM14},${OPT14.dos}`, o: ['prepcpp'] },
};
// los números de prepcpp (src/render/check14.js): todos los posts de las cuatro feeds y 80 al azar, cada caja y de a dos
async function num14() {
  if (S.num14 && S.num14.ok) return;
  log('▶ verificación: los números de prepcpp');
  await ensureDevice();
  const r = await checkRun(new URL('t14-check-num.json', DIR), ['only=num14', `opts=${VM14},${OPT14.tres}`, 'cap=160', 'watch=900'], 2400);
  const k = (r.checks || []).find((x) => x.what === 'num14' || x.what === 'error');
  S.num14 = k ? { ok: !!k.ok, msg: k.msg, results: k.results } : { ok: false, msg: String(r.crash || 'no llegó') };
  save();
  log(`  números: ${JSON.stringify(S.num14).slice(0, 3000)}`);
}
async function check14(names) {
  S.chk14 = S.chk14 || {};
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  const { lineas } = await import('../t12/lineas.mjs');
  const p = (x) => new URL(x, imgDir).pathname.replace(/^\/([A-Z]:)/, '$1');
  for (const name of names) {
    if (S.chk14[name]) continue;
    const c = CHK14[name];
    log(`▶ verificación: ${name}`);
    await ensureDevice();
    const dir = `${PHONE_IMG14}-${name}`;
    sh('rm', '-rf', dir);
    const r = await checkRun(new URL(`t14-check-${name}.json`, DIR), ['img=1', 'only=img', `feeds=${c.f}`, 'imodes=ui', `base=${c.base}`, `iopts=${c.o.join(',')}`, `dir=${dir}`, `ks=${KS_IMG}`, 'cap=160', 'watch=900', 'churn=60'], 3000);
    const k = (r.checks || []).find((x) => x.what === 'imagen');
    if (!k) { log(`  ${name}: no llegó (${String(r.crash || JSON.stringify(r.checks)).slice(0, 300)})`); continue; }
    mkdirSync(new URL(`${name}/`, imgDir), { recursive: true });
    adb(['pull', `${dir}/.`, p(`${name}/`)], 300000);
    const L = k.results.filter((x) => x.opt !== 'inc').map((x) => ({ opt: x.opt, at: x.at, w: x.w, h: x.h, diff: x.diff, maxDelta: x.maxDelta, cmp: !!x.cmpOk, listo: !!(x.snap && x.snap.settled && x.snap.settled.ok), feed: x.feed, file: `${name}/${x.feed || c.f}-ui-${typeof x.at === 'number' ? Math.round(x.at * 100) : x.at}-${x.opt}` }));
    for (const x of L) {
      const a = p(`${x.file.slice(0, -x.opt.length)}inc.png`), b = p(`${x.file}.png`);
      if (!existsSync(a) || !existsSync(b)) continue;
      const l = await lineas(a, b, 2);
      Object.assign(x, { mas1: l.mas1, mas3: l.mas3, lin: l.lineas.length });
    }
    S.chk14[name] = L;
    save();
    log(`  ${name}: ${L.map((x) => `${x.feed || c.f} ${x.at} ${x.diff}/${x.maxDelta} (>1: ${x.mas1}, >3: ${x.mas3}, rectas ${x.lin})${x.listo ? '' : ' (sin terminar)'}`).join(', ')}`);
  }
}
const img14 = (names) => {
  const L = names.flatMap((n) => (S.chk14 || {})[n] || []), de = names.reduce((q, n) => q + 8 * CHK14[n].f.split(',').length, 0);
  const bien = (x) => x.cmp && x.listo && x.mas3 != null && x.mas1 <= 0.001 * x.w * x.h && x.mas3 <= 10 && x.lin === 0;
  const mx = (f) => Math.max(0, ...L.map((x) => f(x) || 0));
  return { ok: L.length === de && L.every(bien), n: L.length, de, mal: L.filter((x) => !bien(x)).map((x) => x.file), mas1: mx((x) => x.mas1), mas3: mx((x) => x.mas3), rectas: L.reduce((q, x) => q + (x.lin || 0), 0), niveles: mx((x) => x.maxDelta) };
};
// ---------- los barridos (paso 7; la búsqueda, en tools/t14/barrido.mjs) ----------
// Una corrida: 30 s deslizando y 10 lanzamientos, como en los barridos anteriores, con las tres y sin el cargador.
const idB14 = (p, n, k) => `t14-barrido-${p}${n}-${k}`;
async function punto14(p, n, k) {
  const id = idB14(p, n, k);
  const r = await measure(id, `${p}${n}`, 'C', SECS, { ...NEW, hz: 60, opt: opt14('tres'), cap: 160, fling: 10 });
  const j = S.jobs[id];
  // un corte de la conexión no es un colapso: se borra el punto y se para (al volver a correr la fase, sigue desde acá)
  if (/adb|sin archivo/.test(r.crash || '')) { delete S.jobs[id]; S.order = S.order.filter((x) => x !== id); save(); throw new Error(`${id}: ${r.crash}`); }
  if (r.crash) { log(`  >> ${id}: ${r.crash}`); return { crash: r.crash }; }
  if (!j.b14) {
    const raw = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
    const fS = frames10(new URL(`${id}.scroll.csv`, DIR), 60), fF = frames10(new URL(`${id}.fling.csv`, DIR), 60);
    const aS = arm14(raw.scroll.atlas && raw.scroll.atlas.arm), aF = arm14(raw.fling && raw.fling.atlas && raw.fling.atlas.arm);
    // sin estos datos no se puede juzgar: se para en lugar de darlo por bueno
    if (!fS || !fF || !aS || !aF || !aS.t13 || !aF.t13) { delete S.jobs[id]; S.order = S.order.filter((x) => x !== id); save(); throw new Error(`${id}: faltan datos (cuadros ${!!fS}/${!!fF}, armado ${!!(aS && aS.t13)}/${!!(aF && aF.t13)})`); }
    j.b14 = {
      ui: r.ui, drop: r.drop, dropS: +fS.lostPct.toFixed(2), dropF: +fF.lostPct.toFixed(2), nd: Math.round(aS.t13.ndMax), ndF: Math.round(aF.t13.ndMax), gone: aS.gones + aF.gones,
      vac: aS.empty + aF.empty, inc: aS.notFull, incF: aF.notFull, ent: aS.entered, entF: aF.entered, gpu: r.vk ? r.vk.gpu[1] : null, pss: r.pss, noFit: aS.parts && aS.parts.draft ? aS.parts.draft.noFit : null,
    };
    j.temp = [raw.before.batteryTemp, raw.after.batteryTemp, raw.before.battery];
    save();
  }
  log(`  >> ${id}: ${JSON.stringify(j.b14)}`);
  return j.b14;
}
const FEEDB14 = { b: 'elementos chicos', g: 'elementos grandes', v: 'varios posts en pantalla' };
function tablaB14() {
  const L = S.limits14 || {}, x = (l) => (!l ? '—' : l[0] == null ? `menos de ${l[1]}` : l[1] == null ? `${l[0]} o más (no se buscó más arriba)` : `${l[0]} (con ${l[1]} ya no)`);
  const f = (z, d = 0) => (typeof z === 'number' ? z.toFixed(d) : '—');
  const out = ['', '## Barridos (60 Hz, las tres, sin el cargador)', '', 'Elementos por post, cada uno con 4 animaciones. **Cuadro:** menos del 5 % perdidos al deslizar, el criterio de los barridos anteriores. **Todo:** además, menos del 5 % en los lanzamientos, ningún post más de 100 ms sin su borrador y ninguna desaparición. **Colapso:** menos de 30 fps, o un post más de 10 s sin su borrador.', '', '| Feed | Cuadro | Todo | Hasta el colapso |', '|---|---|---|---|', ...Object.keys(FEEDB14).map((p) => `| ${FEEDB14[p]} | ${x(L[p] && L[p].cuadro)} | ${x(L[p] && L[p].todo)} | ${x(L[p] && L[p].colapso)} |`)];
  const J = S.order.map((id) => ({ m: /^t14-barrido-([bgv])(\d+)-(\d)$/.exec(id), j: S.jobs[id] })).filter((q) => q.m && q.j).sort((a, b) => a.m[1].localeCompare(b.m[1]) || a.m[2] - b.m[2] || a.m[3] - b.m[3]);
  out.push('', '| Feed | elementos | corrida | fps | perdidos al deslizar (hilo / pantalla) | en los lanzamientos | sin borrador, máx. (deslizar / lanzamientos, ms) | desapariciones | sin lo completo (deslizar / lanzamientos) | GPU media (ms) | PSS (MB) |', '|---|---|---|---|---|---|---|---|---|---|---|', ...J.map(({ m, j }) => { const b = j.b14; return b ? `| ${FEEDB14[m[1]]} | ${m[2]} | ${m[3]} | ${f(b.ui, 1)} | ${f(b.drop, 1)} / ${f(b.dropS, 1)} % | ${f(b.dropF, 1)} % | ${b.nd} / ${b.ndF} | ${b.gone} | ${b.inc} de ${b.ent} / ${b.incF} de ${b.entF} | ${f(b.gpu, 1)} | ${f(b.pss)} |` : `| ${FEEDB14[m[1]]} | ${m[2]} | ${m[3]} | ${(j.res && j.res.crash) || 'sin datos'} | | | | | | | |`; }));
  return out;
}
// ---------- el resumen ----------
const BIG14 = 2000000; // kHz: los núcleos grandes del Moto g84 (6 y 7) llegan a 2208000; los chicos, a 1804800
let CPUS14 = null;
const big14 = (k) => { if (!CPUS14) { CPUS14 = S.cpus14 || sh('cat', '/sys/devices/system/cpu/cpu*/cpufreq/cpuinfo_max_freq').trim().split(/\s+/).map(Number); S.cpus14 = CPUS14; } return CPUS14[k] > BIG14; };
function runs14(f, hz, n, ks) { return ks.map((k) => S.jobs[id14(f, hz, n, k)]).filter((j) => j && j.nv && sum14(j, 'nuevos')); }
// en Varios, la mediana de las corridas; en las otras dos feeds, la única
const med14 = (f, n, ks, w, k) => med(runs14(f, 60, n, ks).map((j) => sum14(j, w)[k]));
const KSVA = ['r1', 'r2', 'r3', 'r4'];
// lo que no cumple una combinación (vacío: aprueba)
const KSS = ['s1', 's2', 's3']; // la repetición, sin el cargador (p14c)
function why14(n, KSV = KSVA, G = 'g1') {
  const out = [];
  if (!(n === 'dos' ? img14(['dos']).ok : S.num14 && S.num14.ok && img14(['tres']).ok)) out.push('la verificación');
  for (const f of ['varios', 'extrema', 'mezclada']) {
    const R = runs14(f, 60, n, KSV);
    if (R.length < (f === 'varios' ? 3 : 1)) { out.push(`${f}: faltan corridas`); continue; }
    for (const w of ['nuevos', 'vistos']) {
      const nd = med14(f, n, KSV, w, 'nd'), drop = med14(f, n, KSV, w, 'drop'), gone = R.reduce((q, j) => q + sum14(j, w).gone, 0);
      if (!(nd <= 100)) out.push(`${f}, ${w}: ${nd} ms sin su borrador`);
      if (!(drop < 5)) out.push(`${f}, ${w}: ${drop} % de cuadros perdidos`);
      if (gone) out.push(`${f}, ${w}: ${gone} desapariciones`);
    }
  }
  for (const f of ['varios', 'extrema']) {
    const j = S.jobs[id14(f, 60, n, G)], q = j && j.fr ? sum13(j) : null;
    if (!q || !q.bajar || !q.ud || !q.lanz) { out.push(`${f}: faltan los tres gestos`); continue; }
    for (const [w, t] of [['bajar', 'al bajar'], ['ud', 'al subir y bajar'], ['lanz', 'en los lanzamientos']]) {
      if (!(q[w].drop < 5)) out.push(`${f}, ${t}: ${q[w].drop} % de cuadros perdidos`);
      if (q[w].gone) out.push(`${f}, ${t}: ${q[w].gone} desapariciones`);
    }
    if (!(q.bajar.nd <= 100)) out.push(`${f}, al bajar: ${Math.round(q.bajar.nd)} ms sin su borrador`);
    if (q.bajar.vac + q.bajar.inc > 2) out.push(`${f}, al bajar: ${q.bajar.vac} vacíos y ${q.bajar.inc} sin lo completo`);
    if (q.ud.vac || q.ud.inc) out.push(`${f}, al subir y bajar: ${q.ud.vac} vacíos y ${q.ud.inc} incompletos`);
  }
  return out;
}
// la mejor: la que deja menos tiempo sin borrador en Varios (el peor de los dos gestos, mediana de las corridas)
function pick14() {
  const KSV = KSVA;
  const v = (n) => Math.max(med14('varios', n, KSV, 'nuevos', 'nd'), med14('varios', n, KSV, 'vistos', 'nd'));
  return v('tres') <= v('dos') ? 'tres' : 'dos';
}
function report14() {
  const f = (x, d = 0) => (x == null || Number.isNaN(x) ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const out = ['# Decimocuarta prueba de rendimiento (resultados)', '', `Base: \`${B14}\`, 160 MB. Nuevos: al bajar; ya vistos: al volver a subir.`, '', '## Verificación', '', '```', JSON.stringify(Object.fromEntries(Object.keys(S.chk14 || {}).map((k) => [k, img14([k])])), null, 1), JSON.stringify(S.num14 || null, null, 1), '```', '', '## Aprueba', '', ...['dos', 'tres'].map((n) => { const w = why14(n); return `- ${NAME14[n]}: ${w.length ? `no (${w.join('; ')})` : 'sí'}`; }), `- la mejor: ${S.best14 ? NAME14[S.best14] : '—'}`, `- repetición sin el cargador, las tres: ${why14('tres', KSS, 'g2').join('; ') || 'sí'}`, '',
    '## Nuevos y vistos', '', '| Feed | Hz | Armado | corrida | posts | más tiempo sin su borrador (ms) | a más de 100 ms | suma (ms) | vacíos | de | perdidos | desapariciones | preparaciones | ya preparados al entrar | demoras > 50 ms (máx) | borrador (ms, med / p95) | lanzamientos (s) |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
  const J = S.order.filter((id) => S.jobs[id] && S.jobs[id].nv && !/prueba|calentar/.test(id)).map((id) => { const m = /^t14-(\w+)-(\d+)-(.+)-(\w+)$/.exec(id); return { id, f: m[1], hz: +m[2], n: m[3], k: m[4], j: S.jobs[id] }; });
  for (const x of J) for (const w of ['nuevos', 'vistos']) { const q = sum14(x.j, w); if (q) out.push(`| ${x.f} | ${x.hz} | ${nm14(x.n)} | ${x.k} | ${w} | ${q.nd} | ${q.nd100} | ${q.ndSum} | ${q.vac} | ${q.ent} | ${f(q.drop, 2)} % | ${q.gone} | ${q.prep} | ${q.listos} | ${q.demoras} (${q.demoraMax}) | ${f(q.borrador)} / ${f(q.borrador95)} | ${q.s}${q.llego ? '' : ' (no llegó)'} |`); }
  out.push('', '## Lo que cuesta preparar un post (CPU, ms, media)', '', '| Feed | Hz | Armado | hilo | núcleo | posts | textos | elementos | programa | Fondo | plantillas | mandar | total | de reloj | leer el JSON | en el hilo de JS | en la cola |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  const P = {};
  for (const x of J) for (const w of ['nuevos', 'vistos']) for (const p of ((x.j.nv[w].arm || {}).t14 || {}).list || []) {
    const nuc = p.k[0] < 0 ? '—' : big14(p.k[0]) && big14(p.k[1]) ? 'grande' : !big14(p.k[0]) && !big14(p.k[1]) ? 'chico' : 'los dos';
    for (const q of [nuc, 'todos']) { const th = p.th === 'js' ? 'JS' : 'armado (C++)', key = [x.f, x.hz, x.n, th, q].join('|'); (P[key] = P[key] || []).push(p); }
  }
  const mean = (L, k) => { const v = L.map((p) => p[k]).filter((z) => typeof z === 'number'); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  for (const [k, L] of Object.entries(P)) { const [fd, hz, n, th, q] = k.split('|'); out.push(`| ${fd} | ${hz} | ${nm14(n)} | ${th} | ${q} | ${L.length} | ${['txt', 'el', 'prog', 'fondo', 'tpl', 'send', 'c', 'w', 'json', 'js', 'wait'].map((z) => f(mean(L, z), 1)).join(' | ')} |`); }
  out.push('', '## El hilo de JS (CPU, ms por gesto)', '', '| Feed | Hz | Armado | corrida | posts | preparar | elegir | mandar | recibir | posts publicados | por post |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const x of J) for (const w of ['nuevos', 'vistos']) { const a = x.j.nv[w].arm; if (!a || !a.t13) continue; const q = a.t13.js, pr = (a.t14.list || []).reduce((z, p) => z + (p.th === 'js' ? p.c : p.js || 0), 0), nP = a.t13.draftMs.n; out.push(`| ${x.f} | ${x.hz} | ${nm14(x.n)} | ${x.k} | ${w} | ${f(pr)} | ${f(q.pick)} | ${f(q.send)} | ${f(q.recv)} | ${nP} | ${f((pr + q.pick + q.send + q.recv) / nP, 1)} |`); }
  const worst = J.flatMap((x) => ['nuevos', 'vistos'].flatMap((w) => ((x.j.nv[w].arm || {}).nds || []).filter((p) => p.nd > 100).map((p) => ({ x, w, ...p })))).sort((a, b) => b.nd - a.nd).slice(0, 40);
  if (worst.length) out.push('', '## Los que más se vieron sin su borrador', '', '| Feed | Hz | Armado | corrida | posts | post | ms sin borrador | se empezó a armar (ms antes de entrar) | ya preparado (ms antes de entrar) | borrador listo (ms después) | preparar (ms) |', '|---|---|---|---|---|---|---|---|---|---|---|', ...worst.map((p) => `| ${p.x.f} | ${p.x.hz} | ${nm14(p.x.n)} | ${p.x.k} | ${p.w} | ${p.i} | ${f(p.nd)} | ${f(p.win)} | ${f(p.ready)} | ${f(p.draft)} | ${f(p.prep)} |`));
  const G = S.order.filter((id) => /-g\d+$/.test(id) && S.jobs[id].fr);
  if (G.length) out.push('', '## Que nada empeore: los tres gestos (60 Hz, 30 posts)', '', '| Corrida | Gesto | perdidos | desapariciones | más tiempo sin su borrador (ms) | a más de 100 ms | vacíos | sin lo completo | de |', '|---|---|---|---|---|---|---|---|---|', ...G.flatMap((id) => { const q = sum13(S.jobs[id]); return [['bajar', 'bajar'], ['ud', 'subir y bajar'], ['lanz', 'lanzamientos']].map(([w, t]) => { const g = q[w]; return g ? `| ${id} | ${t} | ${f(g.drop, 2)} % | ${g.gone} | ${f(g.nd)} | ${f(g.nd100)} | ${g.vac} | ${g.inc} | ${g.ent} |` : ''; }).filter(Boolean); }));
  const R = J.filter((x) => x.j.res && x.j.res.vk);
  if (R.length) out.push('', '## La GPU y la memoria (al bajar)', '', '| Corrida | GPU media (ms) | trabajo del hilo de render (ms) | PSS (MB) | no avanzan / disparejos |', '|---|---|---|---|---|', ...R.map((x) => `| ${x.id} | ${f(x.j.res.vk.gpu[1], 2)} | ${f(x.j.nv.nuevos.fr.cpu.trabajo, 2)} | ${f(x.j.res.pss)} | ${f(x.j.nv.nuevos.fr.mov.pct.quietos, 1)} / ${f(x.j.nv.nuevos.fr.mov.pct.disparejos, 1)} % |`));
  out.push('', '## Condiciones', '', '| Corrida | batería | temperatura antes → después (°C) | cierre |', '|---|---|---|---|');
  for (const id of S.order.filter((z) => !/prueba|calentar/.test(z))) { const j = S.jobs[id]; out.push(`| ${id} | ${j.temp ? j.temp[2] : '—'} % | ${j.temp ? `${j.temp[0]} → ${j.temp[1]}` : '—'} | ${(j.res && j.res.crash) || ''} |`); }
  if (S.limits14) out.push(...tablaB14());
  out.push('');
  writeFileSync(new URL('resumen-14.md', DIR), out.join('\n'));
}
const P14 = {
  async p14report() { report14(); },
  async p14check() { await check14(process.argv[3].split(',')); report14(); },
  // node tools/t3/run3.mjs p14one <feed> <base|dos|tres> [hz]: una corrida suelta
  async p14one() { await nv14(process.argv[3] || 'varios', +(process.argv[5] || 60), process.argv[4] || 'dos', { k: `prueba${Date.now() % 100000}` }); },
  // la primera tanda, sin C++
  async p14a() {
    await ensureDevice();
    await batteryGate();
    await check14(['dos']);
    const v = img14(['dos']);
    log(`verificación: ${JSON.stringify(v)}`);
    report14();
    if (!v.ok) { log('LA VERIFICACIÓN FALLÓ: paro'); return; }
    await nv14('varios', 60, 'dos', { k: 'calentar' });
    await nv14('varios', 60, 'base', { k: 'r1' });
    for (const k of ['r1', 'r2', 'r3']) await nv14('varios', 60, 'dos', { k });
    report14();
  },
  // diagnóstico: Varios con el muestreo de memoria e hilos del corredor (con) y sin él (sin), alternadas; no cuenta
  async p14smp() { for (let i = 1; i <= 3; i++) for (const s of i % 2 ? ['con', 'sin'] : ['sin', 'con']) await nv14('varios', 60, 'tres', { k: `prueba${s}${i}`, ...(s === 'sin' ? { smp: 0 } : {}) }); },
  async p14frec() { for (const i of (process.argv[3] || '1,2').split(',')) await nv14('varios', 60, 'tres', { k: `pruebaf${i}`, smp: 0 }); },
  async p14num() { delete S.num14; await num14(); report14(); },
  // la segunda tanda, con prepcpp
  // (después de la decimoquinta) lo quieto, junto: los números y las cajas de C++ contra JavaScript, con cada variante
  async pjunta() {
    await ensureDevice();
    for (const v of (process.env.JUNTA || 'nada,merge').split(',')) {
      const r = await checkRun(new URL(`junta-num-${v}.json`, DIR), ['only=num14', `opts=${VM14},${OPT14.tres}${v === 'nada' ? '' : `,${v}`}`, `feeds=${process.env.JUNTA_F || 'samples,mezclada'}`, 'cap=160', 'watch=900'], 2400);
      const k = (r.checks || []).find((x) => x.what === 'num14' || x.what === 'error');
      log(`${v}: ${JSON.stringify(k ? { ok: k.ok, msg: k.msg, results: (k.results || []).map((x) => ({ feed: x.feed, ok: x.ok, posts: x.posts, els: x.els, juntos: x.juntos, juntosMov: x.juntosMov, juntas: x.juntas, mosaicos: x.mosaicos, nums: x.nums, max: x.max, badPosts: x.badPosts, bad: (x.bad || []).slice(0, 3), boxes: x.boxes, boxesBad: x.boxesBad, boxMax: x.boxMax, boxList: (x.boxList || []).slice(0, 3), parBad: x.parBad, ctlBad: x.ctlBad })) } : { msg: String(r.crash || 'no llegó') })}`);
    }
  },
  async p14b() {
    await ensureDevice();
    await batteryGate();
    // 2. la verificación
    await num14();
    report14();
    if (!S.num14.ok) { log('LOS NÚMEROS DE prepcpp FALLARON: paro'); return; }
    await check14(['tres']);
    const v = img14(['tres']);
    log(`verificación: ${JSON.stringify(v)}`);
    report14();
    if (!v.ok) { log('LA VERIFICACIÓN FALLÓ: paro'); return; }
    // 3. Varios
    await nv14('varios', 60, 'tres', { k: 'calentar' });
    await nv14('varios', 60, 'tres', { k: 'r1' });
    await nv14('varios', 60, 'dos', { k: 'r4' });
    for (const k of ['r2', 'r3']) await nv14('varios', 60, 'tres', { k });
    S.best14 = pick14();
    save();
    log(`la mejor: ${S.best14}`);
    report14();
    // 4. Toda extrema y Mezclada
    const b = S.best14;
    for (const f of ['extrema', 'mezclada']) await nv14(f, 60, b, { k: 'r1' });
    report14();
    // 5. que nada empeore
    for (const f of ['varios', 'extrema']) await g14(f, b);
    report14();
    // 6. la entrada a 120 Hz
    for (const f of ['mezclada', 'samples']) await nv14(f, 120, `${b}.vlhalf`, { k: 'r1' });
    S.pass14 = !why14(b).length;
    save();
    log(`${S.pass14 ? 'APRUEBA' : 'no aprueba'} con ${NAME14[b]}: ${why14(b).join('; ')}`);
    report14();
    // 7. los barridos, solo si aprueba
    if (!S.pass14) { log('no aprueba: los barridos no se corren'); return; }
    S.limits14 = S.limits14 || {};
    for (const p of ['b', 'g', 'v']) {
      if (S.limits14[p]) continue;
      S.limits14[p] = await sweep('t14-60', p, 'C', { ...NEW, hz: 60, opt: opt14(b), cap: 160, fling: 10 }, { secs: SECS, target: 60 });
      save();
    }
    report14();
  },
  // la repetición de los pasos 3 a 5, sin el cargador y con las otras apps cerradas (la pidió el usuario): mismo orden, claves propias
  async p14c() {
    await ensureDevice();
    await batteryGate();
    await nv14('varios', 60, 'tres', { k: 'calentar2' });
    await nv14('varios', 60, 'tres', { k: 's1' });
    await nv14('varios', 60, 'dos', { k: 's1' });
    for (const k of ['s2', 's3']) await nv14('varios', 60, 'tres', { k });
    report14();
    for (const f of ['extrema', 'mezclada']) await nv14(f, 60, 'tres', { k: 's1' });
    report14();
    for (const f of ['varios', 'extrema']) await g14(f, 'tres', 'g2');
    const w = why14('tres', KSS, 'g2');
    log(`repetición: ${w.length ? `no aprueba: ${w.join('; ')}` : 'APRUEBA'}`);
    report14();
  },
  // dos corridas más de Toda extrema, para decidir por la mediana de las tres (s1 es la de p14c, la que falló); el calentamiento no cuenta
  async p14d() {
    await ensureDevice();
    await batteryGate();
    await nv14('varios', 60, 'tres', { k: 'calentar3' });
    for (const k of ['s2', 's3']) await nv14('extrema', 60, 'tres', { k });
    const w = why14('tres', KSS, 'g2');
    log(`repetición, con la mediana de Toda extrema: ${w.length ? `no aprueba: ${w.join('; ')}` : 'APRUEBA'}`);
    report14();
  },
  // 7. los barridos. Se puede cortar y volver a correr: sigue desde el último punto medido
  async p14e() {
    const w = why14('tres', KSS, 'g2');
    if (w.length) { log(`no aprueba (${w.join('; ')}): los barridos no se corren`); return; }
    const { barrido } = await import('../t14/barrido.mjs');
    await ensureDevice();
    await batteryGate();
    await nv14('varios', 60, 'tres', { k: 'calentar4' });
    S.limits14 = S.limits14 || {};
    for (const p of ['b', 'g', 'v']) {
      if (S.limits14[p]) continue;
      const r = await barrido((n, k) => punto14(p, n, k), { aviso: (q) => log(`  ${p}${q.n} (${q.corridas}): cuadro ${q.cuadro ? 'sí' : 'no'}, todo ${q.todo ? 'sí' : 'no'}${q.colapso ? `, colapso (${q.colapso})` : ''}`) });
      S.limits14[p] = r;
      save();
      log(`LÍMITES ${p}: cuadro ${JSON.stringify(r.cuadro)}, todo ${JSON.stringify(r.todo)}, colapso ${JSON.stringify(r.colapso)}`);
      report14();
    }
  },
  // (adopción del renderer propio) la app sin el renderer ni los armados viejos contra la de antes: la cuenta y los números,
  // las 24 capturas de `tres` contra las que hizo la app de antes (results/t14/imagenes/tres/…-prepcpp.png) y, aparte, una
  // corrida de nuevos y vistos por feed (p14g)
  async p14f() {
    S.adop = S.adop || {};
    if (!S.adop.cuenta) {
      log('▶ adopción: la cuenta');
      const r = await checkRun(new URL('t14-adop-cuenta.json', DIR), ['only=cuenta', 'watch=300'], 600);
      S.adop.cuenta = (r.checks || []).map((x) => ({ what: x.what, ok: x.ok, bad: x.bad, maxDiff: x.maxDiff, checks: x.checks, msg: x.msg })); save();
    }
    log(`  cuenta: ${JSON.stringify(S.adop.cuenta).slice(0, 600)}`);
    if (!S.adop.num || !S.adop.num.ok) {
      log('▶ adopción: los números de la preparación');
      const r = await checkRun(new URL('t14-adop-num.json', DIR), ['only=num14', `opts=${VM14},${OPT14.tres}`, 'watch=900'], 2400);
      const k = (r.checks || []).find((x) => x.what === 'num14' || x.what === 'error');
      S.adop.num = k ? { ok: !!k.ok, msg: k.msg, results: k.results } : { ok: false, msg: String(r.crash || 'no llegó') }; save();
    }
    log(`  números: ${JSON.stringify(S.adop.num).slice(0, 1500)}`);
    if (!S.adop.img) {
      const { lineas } = await import('../t12/lineas.mjs');
      const imgDir = new URL('imagenes/adop/', DIR);
      mkdirSync(imgDir, { recursive: true });
      const q = (u) => u.pathname.replace(/^\/([A-Z]:)/, '$1');
      const dir = `${PHONE_IMG14}-adop`;
      sh('rm', '-rf', dir);
      log('▶ adopción: la imagen contra la de la app de antes');
      const r = await checkRun(new URL('t14-adop-imagen.json', DIR), ['img=1', 'only=img', 'feeds=mezclada,extrema,varios', `base=${VM14},${OPT14.tres}`, 'iopts=vnada', `dir=${dir}`, `ks=${KS_IMG}`, 'watch=900'], 3000);
      const k = (r.checks || []).find((x) => x.what === 'imagen');
      if (!k) throw new Error(`sin capturas: ${String(r.crash || JSON.stringify(r.checks)).slice(0, 300)}`);
      adb(['pull', `${dir}/.`, q(imgDir)], 300000);
      const L = [];
      for (const f of ['mezclada', 'extrema', 'varios']) for (const at of KS_IMG.split(',')) {
        const n = `${f}-ui-${/^0\./.test(at) ? Math.round(100 * at) : at}`;
        const a = q(new URL(`imagenes/tres/${n}-prepcpp.png`, DIR)), b = q(new URL(`${n}-inc.png`, imgDir)), b2 = q(new URL(`${n}-vnada.png`, imgDir));
        if (!existsSync(a) || !existsSync(b)) { L.push({ n, falta: [existsSync(a), existsSync(b)] }); continue; }
        const l = await lineas(a, b, 2), l2 = existsSync(b2) ? await lineas(b, b2, 2) : null;
        L.push({ n, mas1: l.mas1, mas3: l.mas3, max: l.max, lin: l.lineas.length, ruido: l2 && [l2.mas1, l2.mas3], ok: l.mas1 <= 0.001 * 1080 * 2400 && l.mas3 <= 10 && !l.lineas.length });
      }
      S.adop.img = L; save();
    }
    for (const x of S.adop.img) log(`  imagen ${JSON.stringify(x)}`);
    log(`>> adopción: ${S.adop.img.filter((x) => x.ok).length} de ${S.adop.img.length} capturas iguales`);
  },
  async p14g() {
    for (const f of (process.argv[3] || 'varios,extrema,mezclada').split(',')) {
      const id = id14(f, 60, 'tres', process.argv[4] || 'adop1');
      if (!(S.jobs[id] && S.jobs[id].nv)) await nv14(f, 60, 'tres', { k: process.argv[4] || 'adop1' });
    }
  },
  async p14() { await P14.p14a(); if (img14(['dos']).ok) await P14.p14b(); },
};

// ================= decimoquinta prueba (docs/tecnologia.md, "Decimoquinta prueba de rendimiento") =================
// La base es la que aprobó la decimocuarta, a 120 Hz y con vlhalf (que queda para los posts a 120). Todo desenchufado,
// salvo la verificación, que es de imagen y no mide tiempos.
//   node tools/t3/run3.mjs p15check [feed,feed]   la verificación
//   node tools/t3/run3.mjs p15                    todo (si la verificación ya está, la saltea)
const B15 = 'tres.vlhalf';
const NAME15 = { 120: 'todo a 120', r90: 'todo a 90', r80: 'todo a 80', r60: 'todo a 60', auto: 'automático', rap: 'automático + vrapido', adpf: 'automático + vadpf' };
const OPT15 = { 120: '', r90: '.vritmo90', r80: '.vritmo80', r60: '.vritmo60', auto: '.vritmo', rap: '.vritmo.vrapido', adpf: '.vritmo.vadpf' };
const opt15 = (n) => opt14(B15 + (OPT15[n] ?? `.${n}`));  // (en p15one, también opciones sueltas: vritmo60.vkd524288)
const id15 = (f, n, k) => `t15-${f}-${n}-${k}`;
// el ritmo de los posts, del registro por cuadro (la columna `ritmos`: post:ritmo|post:ritmo)
function rit15(file, hz = 120) {
  if (!existsSync(file)) return null;
  const L = readFileSync(file, 'utf8').trim().split('\n');
  const H = L.shift().split(',');
  const c = Object.fromEntries(H.map((h, k) => [h, k]));
  if (c.ritmos == null) return null;
  const R = L.map((l) => l.split(','));
  const N = R.length;
  const num = (k) => R.map((r) => +r[c[k]]).filter((x) => !Number.isNaN(x) && x >= 0);
  const avg = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
  const q = (v, p) => { const w = [...v].sort((a, b) => a - b); return w.length ? w[Math.min(w.length - 1, Math.floor(p * w.length))] : null; };
  const sum = (k) => num(k).reduce((a, b) => a + b, 0);
  const t = {};
  let n = 0, min = 999;
  for (const r of R) for (const x of (r[c.ritmos] || '').split('|').filter(Boolean)) { const h = +x.split(':')[1]; t[h] = (t[h] || 0) + 1; n++; min = Math.min(min, h); }
  const pct = Object.fromEntries([120, 90, 80, 60].map((h) => [h, n ? +((100 * (t[h] || 0)) / n).toFixed(1) : null]));
  const g = num('gpu');
  return {
    n: N, pct, min: n ? min : null, gpu: avg(g), med: q(g, 0.5), p95: q(g, 0.95), pintar: avg(num('g_pintar')), princ: avg(num('g_princ')), capas: avg(num('g_capas')), ritMs: avg(num('rit_ms')),
    enteras: sum('enteras') / N, noEntran: sum('noentran'), cambiosS: (sum('cambios') / N) * hz, errores: sum('errores'), texturas: avg(num('texturas')), trabajo: avg(num('trabajo')),
  };
}
async function m15(f, n, { ges = false, k = 'r1', secs = SECS, trace = false } = {}) {
  const id = id15(f, n, k);
  const base = new URL(id, DIR).pathname.replace(/^\/([A-Z]:)/, '$1');
  const r = await measure(id, f, 'C', secs, { ...NEW, hz: 120, opt: opt15(n), cap: 160, ...(ges ? { ges: 12, ud: 0, fling: FLING12 } : { fling: 0 }), ...(trace ? { trace: base } : {}), ...(process.env.P15_DBG ? { dbg: process.env.P15_DBG } : {}) });
  const j = S.jobs[id];
  if (j && !j.fr && r && !r.crash) {
    j.fr = frames10(new URL(`${id}.scroll.csv`, DIR), 120);
    j.rit = rit15(new URL(`${id}.scroll.csv`, DIR));
    try {
      const raw = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
      j.arm = arm14(raw.scroll && raw.scroll.atlas && raw.scroll.atlas.arm);
      if (ges) {
        j.frF = frames10(new URL(`${id}.fling.csv`, DIR), 120);
        j.ritF = rit15(new URL(`${id}.fling.csv`, DIR));
        j.armF = arm14(raw.fling && raw.fling.atlas && raw.fling.atlas.arm);
      }
      j.mhz = raw.sys && raw.sys.scroll ? raw.sys.scroll.gpuMHz || null : null;
      j.temp = [raw.before.batteryTemp, raw.after.batteryTemp, raw.before.battery, raw.after.battery];
    } catch (e) { j.armErr = String(e && e.message); }
    if (trace) j.traceSum = traceSummary(id);
    save();
  }
  log(`  >> ${id}: ${JSON.stringify({ bajar: g15(j, 'bajar'), lanz: g15(j, 'lanz') })}`);
  return r;
}
// un gesto de una corrida
function g15(j, w) {
  const fr = j && (w === 'lanz' ? j.frF : j.fr), rt = j && (w === 'lanz' ? j.ritF : j.rit), a = j && (w === 'lanz' ? j.armF : j.arm);
  if (!fr) return null;
  return {
    drop: +fr.lostPct.toFixed(2), gpu: rt ? +rt.gpu.toFixed(2) : null, p95: rt && +rt.p95.toFixed(2), pintar: rt && rt.pintar != null ? +rt.pintar.toFixed(2) : null, princ: rt && +rt.princ.toFixed(2),
    pct: rt && rt.pct, min: rt && rt.min, cambiosS: rt && +rt.cambiosS.toFixed(2), noEntran: rt && rt.noEntran, errores: rt && rt.errores, texturas: rt && rt.texturas != null ? +rt.texturas.toFixed(1) : null, enteras: rt && +rt.enteras.toFixed(3),
    why: fr.why, gone: a ? a.gones : null, vac: a ? a.empty : null, nd: a && a.t13 ? Math.round(a.t13.ndMax) : null, nd100: a && a.t13 ? a.t13.nd100 : null,
  };
}
// ---------- la verificación ----------
const PHONE_IMG15 = '/sdcard/Android/data/com.soulnet.spike3/files/t15';
const OP15 = ['vritmo90', 'vritmo80', 'vritmo60', 'vritmo'];
const FD15 = process.env.P15_FD ? process.env.P15_FD.split(',') : ['mezclada', 'extrema', 'varios', 'capas'];
async function check15(solo = null) {
  S.chk15 = S.chk15 || {};
  const imgDir = new URL('imagenes/', DIR);
  mkdirSync(imgDir, { recursive: true });
  const { lineas } = await import('../t12/lineas.mjs');
  const p = (x) => new URL(x, imgDir).pathname.replace(/^\/([A-Z]:)/, '$1');
  for (const f of FD15) {
    if (solo ? !solo.includes(f) : S.chk15[f]) continue;
    log(`▶ verificación: ${f}`);
    await ensureDevice();
    const dir = `${PHONE_IMG15}-${f}`;
    sh('rm', '-rf', dir);
    const r = await checkRun(new URL(`t15-check-${f}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${VM14},${OPT14.tres}`, `iopts=${process.env.P15_OPTS || [...OP15, 'vnada'].join(',')}`, `dir=${dir}`, `ks=${process.env.P15_KS || KS_IMG}`, 'cap=160', 'watch=900'], 3000);
    const k = (r.checks || []).find((x) => x.what === 'imagen');
    if (!k) { log(`  ${f}: no llegó (${String(r.crash || JSON.stringify(r.checks)).slice(0, 300)})`); continue; }
    mkdirSync(new URL(`${f}/`, imgDir), { recursive: true });
    adb(['pull', `${dir}/.`, p(`${f}/`)], 300000);
    const L = k.results.filter((x) => x.opt !== 'inc').map((x) => ({
      opt: x.opt, at: x.at, w: x.w, h: x.h, diff: x.diff, maxDelta: x.maxDelta, cmp: !!x.cmpOk, listo: !!(x.snap && x.snap.settled && x.snap.settled.ok), rit: (x.snap && x.snap.rit) || null,
      file: `${f}/${f}-ui-${typeof x.at === 'number' ? Math.round(x.at * 100) : x.at}-${x.opt}`,
    }));
    for (const x of L) {
      const a = p(`${x.file.slice(0, -x.opt.length)}inc.png`), b = p(`${x.file}.png`);
      if (!existsSync(a) || !existsSync(b)) continue;
      const l = await lineas(a, b, 2);
      Object.assign(x, { mas1: l.mas1, mas3: l.mas3, lin: l.lineas.length });
    }
    S.chk15[f] = L;
    save();
    log(`  ${f}: ${L.map((x) => `${x.opt}@${x.at} >1 ${x.mas1} >3 ${x.mas3} rectas ${x.lin}${x.listo ? '' : ' (sin terminar)'}${x.rit ? ` ${JSON.stringify(x.rit)}` : ''}`).join('\n    ')}`);
  }
  return judge15();
}
function judge15() {
  const C = S.chk15 || {};
  const n = (process.env.P15_KS || KS_IMG).split(',').length * FD15.length;
  const o = {};
  // la imagen, con el criterio de la decimotercera: como mucho el 0,1 % de los píxeles con más de 1 nivel, 10 con más de 3 y ninguna recta
  const bien = (x) => x.cmp && x.listo && x.mas3 != null && x.mas1 <= 0.001 * x.w * x.h && x.mas3 <= 10 && x.lin === 0;
  const mx = (L, f) => Math.max(0, ...L.map((x) => f(x) || 0));
  const all = FD15.flatMap((f) => C[f] || []);
  for (const op of [...OP15, 'vnada']) {
    const L = all.filter((x) => x.opt === op);
    o[op] = { ok: L.length === n && L.every(bien), n: L.length, de: n, mal: L.filter((x) => !bien(x)).map((x) => `${x.file} >1:${x.mas1} >3:${x.mas3} rectas:${x.lin}`), mas1: mx(L, (x) => x.mas1), mas3: mx(L, (x) => x.mas3), rectas: L.reduce((q, x) => q + (x.lin || 0), 0) };
  }
  const R = all.filter((x) => OP15.includes(x.opt));
  const t = (k) => R.reduce((q, x) => q + ((x.rit && x.rit[k]) || 0), 0);
  o.deslizar = { n: R.length, conDatos: R.filter((x) => x.rit).length, pasos: t('pasos'), pintadas: t('pintadas'), copiadas: t('copiadas'), sostenidas: t('sostenidas'), enteras: t('enteras'), distintas: t('distintas'), sinCubrir: t('sinCubrir'), incompletas: t('incompletas'), noEntran: t('noEntran') };
  // (sin ninguna copia sostenida no se verificó nada)
  o.deslizar.ok = R.length === n * OP15.length && R.every((x) => x.rit) && o.deslizar.sostenidas > 0 && !o.deslizar.distintas && !o.deslizar.sinCubrir && !o.deslizar.incompletas;
  const cb = (x) => x.rit && x.rit.cambio && x.rit.cambio.masDe1 <= 0.1 && x.rit.cambio.masDe3 <= 10;
  o.cambiar = { ok: R.length === n * OP15.length && R.every(cb), mal: R.filter((x) => !cb(x)).map((x) => `${x.file} ${JSON.stringify(x.rit && x.rit.cambio)}`), masDe1Pct: mx(R, (x) => x.rit && x.rit.cambio.masDe1), masDe3: mx(R, (x) => x.rit && x.rit.cambio.masDe3) };
  o.ok = [...OP15, 'deslizar', 'cambiar'].every((k) => o[k].ok);
  return o;
}
// ---------- el resumen ----------
const K15 = (f) => (['extrema', 'mezclada'].includes(f) ? ['r1', 'r2', 'r3'] : ['r1']);
function why15(n = 'auto') {
  const o = [];
  for (const [f, nm] of [['mezclada', 'Mezclada'], ['samples', 'los Ejemplos'], ['extrema', 'Toda extrema']]) {
    const J = K15(f).map((k) => S.jobs[id15(f, n, k)]).filter((j) => j && j.fr);
    if (J.length < K15(f).length) { o.push(`${nm}: faltan corridas`); continue; }
    for (const [w, t] of [['bajar', 'al bajar'], ['lanz', 'en los lanzamientos']]) {
      const G = J.map((j) => g15(j, w)).filter(Boolean);
      if (G.length < J.length) { o.push(`${nm} ${t}: sin datos`); continue; }
      const d = med(G.map((g) => g.drop));
      if (!(d < 5)) o.push(`${nm} ${t}: ${d} % de cuadros perdidos`);
      if (f !== 'extrema') { const p = med(G.map((g) => (g.pct ? g.pct[120] : 0))); if (!(p >= 90)) o.push(`${nm} ${t}: ${p} % del tiempo a 120`); }
      else if (!G.every((g) => g.min >= 60)) o.push(`${nm} ${t}: un post por debajo de 60`);
      const gone = G.reduce((q, g) => q + (g.gone || 0), 0);
      if (gone || G.some((g) => g.gone == null)) o.push(`${nm} ${t}: ${gone} desapariciones`);
    }
  }
  return o;
}
function report15() {
  const f = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
  const FN = { extrema: 'Toda extrema', mezclada: 'Mezclada', varios: 'Varios', samples: 'Ejemplos' };
  const v = judge15();
  const out = ['# Decimoquinta prueba de rendimiento (resultados)', '', `Base: \`${opt14(B15)}\`, 160 MB, 120 Hz.`, '', '## 0. Verificación', '', '```', JSON.stringify(v, null, 1), '```', ''];
  const rows = S.order.filter((id) => id.startsWith('t15-') && S.jobs[id] && S.jobs[id].fr && !/calentar|prueba/.test(id));
  out.push('## Las corridas', '', '| Corrida | gesto | perdidos | GPU media / p95 (ms) | pintar los posts | principal (con las copias) | % del tiempo a 120 / 90 / 80 / 60 | cambios por s | texturas | enteras por cuadro | no entraron | errores | por qué se perdieron (GPU / CPU / sin núcleo / pantalla) | desapariciones | más tiempo sin borrador (ms) | posts > 100 ms |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const id of rows) for (const w of ['bajar', 'lanz']) {
    const g = g15(S.jobs[id], w);
    if (!g) continue;
    const [, fd, n, k] = id.split('-');
    out.push(`| ${FN[fd] || fd}, ${NAME15[n]} (${k}) | ${w === 'lanz' ? 'lanzamientos' : 'bajar'} | ${f(g.drop, 2)} % | ${f(g.gpu, 2)} / ${f(g.p95, 2)} | ${f(g.pintar, 2)} | ${f(g.princ, 2)} | ${g.pct ? [120, 90, 80, 60].map((h) => f(g.pct[h])).join(' / ') : '—'} | ${f(g.cambiosS, 2)} | ${f(g.texturas)} | ${f(g.enteras, 3)} | ${g.noEntran ?? '—'} | ${g.errores ?? '—'} | ${['gpu', 'cpu', 'sinNucleo', 'pantalla'].map((x) => g.why[x]).join(' / ')} | ${g.gone ?? '—'} | ${g.nd ?? '—'} | ${g.nd100 ?? '—'} |`);
  }
  const md = S.jobs[id15('mezclada', 'auto', 'traza')];
  if (md && md.traceSum) {
    out.push('', '## 4. La traza de Mezclada', '', `| Hilo | CPU ms en ${md.traceSum.span} s | % | en núcleos grandes | MHz medios |`, '|---|---|---|---|---|', ...md.traceSum.threads.slice(0, 12).map((h) => `| ${h.name} | ${h.ms} | ${h.pct}% | ${h.bigPct}% | ${h.mhz ?? '—'} |`));
    out.push('', '| Sección | Hilo | cantidad | mediana ms | p95 ms |', '|---|---|---|---|---|', ...md.traceSum.sn.map((x) => `| ${x.name} | ${x.thread} | ${x.n} | ${x.med} | ${x.p95} |`));
  }
  if (S.vello15) out.push('', '## 5. El filtro de Vello', '', '```', JSON.stringify(S.vello15, null, 1), '```');
  out.push('', '## Condiciones', '', '| Corrida | batería (%) | temperatura (°C) | cierre |', '|---|---|---|---|');
  for (const id of S.order.filter((x) => x.startsWith('t15-'))) { const j = S.jobs[id] || {}; out.push(`| ${id} | ${j.temp ? `${j.temp[2]} → ${j.temp[3]}` : '—'} | ${j.temp ? `${j.temp[0]} → ${j.temp[1]}` : '—'} | ${(j.res && j.res.crash) || ''} |`); }
  const w = why15();
  out.push('', '## Criterio', '', `- verificación: ${v.ok ? 'aprueba' : 'no aprueba'}`, `- medición: ${w.length ? `no cumple: ${w.join('; ')}` : 'cumple'}`, `- la prueba: ${v.ok && !w.length ? 'APRUEBA' : 'no aprueba'}`, '');
  writeFileSync(new URL('resumen-15.md', DIR), out.join('\n'));
}
const P15 = {
  async p15report() { report15(); },
  async p15check() { log(JSON.stringify(await check15(process.argv[3] ? process.argv[3].split(',') : null))); report15(); },
  // node tools/t3/run3.mjs p15one <feed> <variante> [segundos] [lanz]: una corrida suelta, que no cuenta
  async p15one() { await m15(process.argv[3] || 'extrema', process.argv[4] || 'r60', { secs: +(process.argv[5] || 10), ges: process.argv[6] === 'lanz', k: `prueba${Date.now() % 100000}` }); },
  async p15() {
    const c = await check15();
    if (!c.ok) { log(`LA VERIFICACIÓN FALLÓ: paro ${JSON.stringify(c)}`); report15(); return; }
    await P15.p15m();
  },
  // 5. el filtro de Vello: el renderer propio (vcost), Vello con su lectura más barata y con la de siempre, y el propio otra vez
  async p15v() {
    await ensureDevice();
    await batteryGate();
    const bat = () => { const b = String(sh('dumpsys', 'battery')); return { nivel: +(b.match(/level: (\d+)/) || [])[1], temp: +(b.match(/temperature: (\d+)/) || [])[1] / 10 }; };
    const V = { antes: bat(), propio: [], vello: [] };
    const propio = async (k) => {
      const r = await measure(`t15-filtro-${k}`, 'extrema', 'C', 20, { ...NEW, hz: 60, opt: `${opt15('120')},vcost`, dbg: 'vkd8388608', cap: 160, fling: 0 });
      V.propio.push(((r && r.cost) || []).filter((x) => String(x.name).startsWith('filtro')));
      sh('am', 'force-stop', 'com.soulnet.spike3');
      await wait(5000);
    };
    await propio(`a${Date.now() % 100000}`);
    for (const m of ['simple', '']) V.vello.push({ lectura: m || 'suave', r: String(adb(['shell', `/data/local/tmp/vello-filtro 60 ${m} 2>&1`], 240000)).split('\n').filter((l) => l.startsWith('{"name"')).map((l) => { try { return JSON.parse(l); } catch { return l; } }) });
    await propio(`b${Date.now() % 100000}`);
    V.despues = bat();
    S.vello15 = V; save(); report15();
    log(JSON.stringify(V));
  },
  async p15m() {
    await ensureDevice();
    await batteryGate();
    // (los programas de la GPU, en la caché de vwarm: no cuentan)
    for (const f of ['extrema', 'mezclada']) await m15(f, 'auto', { secs: 10, k: 'calentar' });
    // 1. la curva
    for (const n of ['120', 'r90', 'r80', 'r60']) await m15('extrema', n);
    for (const n of ['120', 'r60']) await m15('varios', n);
    report15();
    // 2. el ritmo automático
    for (const k of ['r1', 'r2', 'r3']) for (const f of ['extrema', 'mezclada']) await m15(f, 'auto', { ges: true, k });
    for (const f of ['varios', 'samples']) await m15(f, 'auto', { ges: true });
    report15();
    const w = why15();
    log(`paso 2: ${w.length ? `no cumple: ${w.join('; ')}` : 'cumple'}`);
    // 3. vrapido, solo si Toda extrema no cumple
    if (w.some((x) => x.startsWith('Toda extrema'))) for (const f of ['extrema', 'varios']) await m15(f, 'rap', { ges: true });
    // 4. los picos de Mezclada
    await m15('mezclada', 'auto', { k: 'traza', trace: true });
    await m15('mezclada', 'adpf');
    report15();
  },
};

// ================= decimosexta prueba (docs/tecnologia.md, "Decimosexta prueba de rendimiento") =================
// La base es la de la decimoquinta con todo a 120 Hz, más lo quieto junto (merge). Cada corrida tiene los dos gestos: primero
// quieta en 6 lugares (3 con un post en el centro y 3 entre dos, 4 s en cada uno, con las animaciones desde la misma hora) y
// después 15 s bajando. Las comparaciones van de a pares, 4 por comparación, alternando cuál va primero. Desenchufado.
//   node tools/t3/run3.mjs p16num y p16check [feed,feed] [partes|desv]   la verificación (mallas e imagen; no mide tiempos)
//   node tools/t3/run3.mjs p16                    todo lo que se mide (se puede cortar y retomar)
//   node tools/t3/run3.mjs p16report              el resumen
const B16 = `${opt14('tres.vlhalf')},merge`;
const PLACES16 = 'p4,q4,p11,q11,p18,q18';
const O16 = { m250: 'vmesh250', m1000: 'vmesh1000', m4000: 'vmesh4000', nuc: 'vnucleo', fon: 'vfondoc', desv: 'vdesv' };
const N16 = { base: 'base', m250: 'vmesh3 a 250', m1000: 'vmesh3 a 1000', m4000: 'vmesh3 a 4000', nuc: 'vnucleo', fon: 'vfondoc', desv: 'vdesv' };
const nm16 = (n) => n.split('.').map((x) => N16[x] || x).join(' + ');
const opt16 = (n) => [B16, ...n.split('.').map((x) => O16[x]).filter(Boolean)].join(',');
const FN16 = { extrema: 'Toda extrema', varios: 'Varios', mezclada: 'Mezclada', samples: 'Ejemplos' };
// las medias por cuadro de un registro
function csv16(file) {
  if (!existsSync(file)) return null;
  const L = readFileSync(file, 'utf8').trim().split('\n');
  const H = L.shift().split(',');
  if (L.length < 10) return null;
  const R = L.map((l) => l.split(','));
  const o = { n: R.length };
  for (const k of ['gpu', 'g_princ', 'cpu', 'frag', 'verts', 'pedazos', 'indices', 'nucleos', 'ms_nucleo', 'fondo_posts', 'fondo_rec', 'ms_fondo', 'desv_area', 'desv_posts', 'desv_no', 'solapadas', 'ms_desv']) {
    const c = H.indexOf(k);
    const v = c < 0 ? [] : R.map((r) => +r[c]).filter((x) => x >= 0);
    o[k] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }
  return o;
}
const avg16 = (L) => { const o = {}; for (const k of Object.keys(L[0] || {})) { const v = L.map((x) => x[k]).filter((x) => x != null); o[k] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; } return o; };
async function m16(f, n, k, { ges = false, cuenta = false } = {}) {
  const id = `t16-${f}-${n}-${k}`;
  const r = await measure(id, f, 'C', cuenta ? 8 : 15, {
    ...NEW, hz: 120, opt: opt16(n), cap: 160, ...(ges ? { ges: 12, ud: 0, fling: FLING12 } : { fling: 0, still: PLACES16, stillsecs: cuenta ? 2 : 4, bajar: 1, reloj: 1 }), ...(cuenta ? { dbg: 'vkd268435456' } : {}),
  });
  const j = S.jobs[id];
  if (j && !j.r16 && r && !r.crash) {
    try {
      const raw = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
      const cs = (t) => csv16(new URL(`${id}.${t}.csv`, DIR));
      const P = ges ? [] : PLACES16.split(',').map((_, q) => cs(`still-${q}`));
      if (P.some((x) => !x)) throw new Error('falta un lugar quieto');
      const x = { bajar: cs('scroll'), drop: frames10(new URL(`${id}.scroll.csv`, DIR), 120), quieto: P.length ? avg16(P) : null, centro: P.length ? avg16(P.filter((_, q) => q % 2 === 0)) : null, entre: P.length ? avg16(P.filter((_, q) => q % 2)) : null, lugares: P.map((p) => +p.gpu.toFixed(3)) };
      x.drop = x.drop ? +x.drop.lostPct.toFixed(2) : null;
      if (ges) { x.lanz = cs('fling'); const d = frames10(new URL(`${id}.fling.csv`, DIR), 120); x.dropF = d ? +d.lostPct.toFixed(2) : null; }
      const arm = arm14(raw.scroll && raw.scroll.atlas && raw.scroll.atlas.arm), armF = ges ? arm14(raw.fling && raw.fling.atlas && raw.fling.atlas.arm) : null;
      x.gone = (arm ? arm.gones || 0 : 0) + (armF ? armF.gones || 0 : 0);
      j.r16 = x;
      j.temp = [raw.before.batteryTemp, raw.after.batteryTemp, raw.before.battery, raw.after.battery];
    } catch (e) { j.armErr = String(e && e.message); }
    save();
  }
  const x = j && j.r16;
  log(`  >> ${id}: ${x ? JSON.stringify({ quieto: x.quieto && +x.quieto.gpu.toFixed(3), bajar: x.bajar && +x.bajar.gpu.toFixed(3), lanz: x.lanz && +x.lanz.gpu.toFixed(3), perdidos: x.drop, perdidosLanz: x.dropF, lugares: x.lugares }) : (j && j.armErr) || (r && r.crash)}`);
  return x;
}
// 4 pares de b contra a en una feed
async function par16(paso, f, a, b) {
  for (let k = 1; k <= 4; k++) for (const n of k % 2 ? [a, b] : [b, a]) await m16(f, n, `${paso}${n === a ? 'a' : 'b'}-${b.replace(/\./g, '_')}-${k}`);
  report16();
  return dif16(paso, f, a, b);
}
function dif16(paso, f, a, b) {
  const J = (n, l, k) => { const j = S.jobs[`t16-${f}-${n}-${paso}${l}-${b.replace(/\./g, '_')}-${k}`]; return j && j.r16; };
  const P = [1, 2, 3, 4].map((k) => [J(a, 'a', k), J(b, 'b', k)]).filter((x) => x[0] && x[1]);
  if (!P.length) return null;
  const o = { f, a, b, n: P.length };
  for (const w of ['quieto', 'centro', 'entre', 'bajar']) {
    const d = P.map(([x, y]) => +(y[w].gpu - x[w].gpu).toFixed(3));
    o[w] = { a: +med(P.map((x) => x[0][w].gpu)).toFixed(2), b: +med(P.map((x) => x[1][w].gpu)).toFixed(2), d, med: +med(d).toFixed(3), baja: d.filter((x) => x < 0).length };
  }
  o.drop = [med(P.map((x) => x[0].drop)), med(P.map((x) => x[1].drop))];
  const cpu = (w) => P.map((x) => x[1][w]);
  o.cpu = Object.fromEntries(['ms_nucleo', 'ms_fondo', 'ms_desv'].map((k) => [k, +med(cpu('bajar').map((x) => x[k])).toFixed(3)]));
  o.trabajo = +med(P.map(([x, y]) => y.bajar.cpu - x.bajar.cpu)).toFixed(3);
  return o;
}
// baja en 3 de 4 pares, con una mediana de 0,1 ms o más, en un gesto
const baja16 = (d) => !!d && d.n === 4 && ['quieto', 'bajar'].some((w) => d[w].baja >= 3 && d[w].med <= -0.1);
const sube16 = (d) => !d || d.n < 4 || ['quieto', 'bajar'].some((w) => d[w].med > 0.1);
// ---------- la verificación ----------
const FD16 = ['extrema', 'varios', 'mezclada', 'capas'];
const PHONE_IMG16 = '/sdcard/Android/data/com.soulnet.spike3/files/t16';
const IOP16 = ['vnada', 'vmesh250', 'vmesh1000', 'vmesh4000', 'vnucleo', 'vfondoc', 'vmesh1000.vnucleo.vfondoc'];
async function num16(solo) {
  S.num16 = S.num16 || {};
  // (cada feed, con la app recién abierta)
  for (const f of ['samples', 'mezclada60', 'extrema60', 'varios60', '-']) {
    if (solo ? !solo.includes(f) : S.num16[f] && S.num16[f].ok) continue;
    log(`▶ verificación: las mallas y prepcpp, ${f === '-' ? 'posts al azar' : f}`);
    const r = await checkRun(new URL(`t16-check-num-${f}.json`, DIR), ['only=num14', `opts=${B16},vmem0,vmesh1000,vnucleo,vfondoc`, `feeds=${f}`, `azar=${f === '-' ? 80 : 0}`, 'cap=160', 'watch=900'], 2400);
    const k = (r.checks || []).find((x) => x.what === 'num14' || x.what === 'error');
    S.num16[f] = k ? { ok: !!k.ok, msg: k.msg, results: k.results } : { ok: false, msg: String(r.crash || 'no llegó') };
    save();
    log(`  ${f}: ${S.num16[f].ok ? 'ok' : 'FALLA'} ${JSON.stringify((S.num16[f].results || []).map((x) => ({ feed: x.feed, malos: x.badPosts, cajas: x.boxes, cajasMal: x.boxesBad, bad: x.bad.slice(0, 3), mallas: x.mallas })))} ${S.num16[f].msg || ''}`);
  }
}
const pth16 = (x) => new URL(x, new URL('imagenes/', DIR)).pathname.replace(/^\/([A-Z]:)/, '$1');
async function img16(f, tag, base, opts) {
  await ensureDevice();
  const dir = `${PHONE_IMG16}-${f}-${tag}`;
  sh('rm', '-rf', dir);
  const r = await checkRun(new URL(`t16-check-${f}-${tag}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${base}`, `iopts=${opts.join(',')}`, `dir=${dir}`, `ks=${process.env.P16_KS || KS_IMG}`, 'cap=160', 'watch=900'], 3000);
  const k = (r.checks || []).find((x) => x.what === 'imagen');
  if (!k) { log(`  ${f} ${tag}: no llegó (${String(r.crash || JSON.stringify(r.checks)).slice(0, 300)})`); return null; }
  mkdirSync(new URL(`imagenes/${f}-${tag}/`, DIR), { recursive: true });
  adb(['pull', `${dir}/.`, pth16(`${f}-${tag}/`)], 300000);
  return k.results.map((x) => ({ opt: x.opt, at: x.at, w: x.w, h: x.h, cmp: !!x.cmpOk, listo: !!(x.snap && x.snap.settled && x.snap.settled.ok), p16: (x.snap && x.snap.p16) || null, file: `${f}-${tag}/${f}-ui-${typeof x.at === 'number' ? Math.round(x.at * 100) : x.at}-${x.opt}` }));
}
// vdesv contra la referencia: aparte, las filas de los posts desvanecidos, las de los que no, y las celdas donde se pisan dos
async function desv16(a, b, p) {
  const { PNG } = await import('pngjs');
  const A = PNG.sync.read(readFileSync(a)), B = PNG.sync.read(readFileSync(b));
  const { width: W, height: H } = A;
  const over = new Set(p.solape.map(([x, y]) => `${Math.floor(x / 32)},${Math.floor(y / 32)}`));
  const o = { px: W * H, desv: 0, desv3: 0, desvMax: 0, nitido: 0, nit1: 0, nit3: 0, nitMax: 0, solape: 0, sol3: 0, solMax: 0 };
  for (let y = 0; y < H; y++) {
    const ps = p.posts.filter(([t, q]) => y >= t && y < q);
    const nit = ps.length > 0 && ps.every((q) => q[2] >= 0.999);
    for (let x = 0; x < W; x++) {
      const i = 4 * (y * W + x);
      const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2]));
      if (over.size && over.has(`${x >> 5},${y >> 5}`)) { o.solape++; if (d > 3) o.sol3++; o.solMax = Math.max(o.solMax, d); } else if (nit) { o.nitido++; if (d > 1) o.nit1++; if (d > 3) o.nit3++; o.nitMax = Math.max(o.nitMax, d); } else { o.desv++; if (d > 3) o.desv3++; o.desvMax = Math.max(o.desvMax, d); }
    }
  }
  return o;
}
// (donde el Fondo no entra entero a baja resolución, vdesv deja el desvanecido de hoy: ahí la imagen tiene que ser la de la base)
const hoy16 = (f, Q, lineas) => Promise.all(Q.filter((x) => x.opt === 'vdesv' && x.p16 && x.p16.desvNo > 0).map(async (x) => {
  const l = await lineas(pth16(`${x.file.slice(0, -x.opt.length)}inc.png`.replace(`${f}-desv/`, `${f}-partes/`)), pth16(`${x.file}.png`), 2);
  x.hoy = { mas1: l.mas1, mas3: l.mas3 };
}));
async function check16(solo) {
  S.chk16 = S.chk16 || {};
  const { lineas } = await import('../t12/lineas.mjs');
  for (const f of FD16) {
    if (solo && !solo.includes(f)) continue;
    if (process.argv[4] !== 'desv' && (solo || !S.chk16[f])) {
      log(`▶ verificación de la imagen: ${f}`);
      const L = await img16(f, 'partes', `${B16},vmem0`, IOP16);
      if (L) {
        // (las comparaciones de una feed, de a 4 a la vez)
        const Q = L.filter((x) => x.opt !== 'inc');
        await Promise.all([0, 1, 2, 3].map(async (w) => { for (let q = w; q < Q.length; q += 4) { const x = Q[q]; const l = await lineas(pth16(`${x.file.slice(0, -x.opt.length)}inc.png`), pth16(`${x.file}.png`), 2); Object.assign(x, { mas1: l.mas1, mas3: l.mas3, max: l.max, lin: l.lineas.length }); } }));
        S.chk16[f] = Q;
        save();
        log(`  ${f}: ${Q.map((x) => `${x.opt}@${x.at} >1 ${x.mas1} >3 ${x.mas3} rectas ${x.lin}${x.listo ? '' : ' (sin terminar)'} ${x.p16 ? `núcleos ${x.p16.nucleos} fondo ${x.p16.fondo}` : ''}`).join('\n    ')}`);
      }
    }
    if (process.argv[4] !== 'partes' && (solo || !S.chk16[`${f}-desv`])) {
      const L = await img16(f, 'desv', `${B16},vmem0,vdesvref`, ['vnada', 'vdesv']);
      if (L) {
        const inc = L.filter((x) => x.opt === 'inc');
        const Q = L.filter((x) => x.opt !== 'inc');
        for (const x of Q) {
          const v = Q.find((y) => y.opt === 'vdesv' && y.at === x.at), r = inc.find((y) => y.at === x.at);
          Object.assign(x, await desv16(pth16(`${x.file.slice(0, -x.opt.length)}inc.png`), pth16(`${x.file}.png`), { solape: v && v.p16 ? v.p16.solape : [], posts: (v && v.p16 && v.p16.posts) || (r && r.p16 && r.p16.posts) || [] }));
        }
        await hoy16(f, Q, lineas);
        S.chk16[`${f}-desv`] = Q;
        save();
        log(`  ${f}, desvanecido: ${Q.map((x) => `${x.opt}@${x.at} desvanecido >3 ${x.desv3}/${x.desv} (máx ${x.desvMax}) nítido >1 ${x.nit1} >3 ${x.nit3}/${x.nitido} solapadas ${x.solape} (>3 ${x.sol3}) ${x.p16 ? `posts ${x.p16.desvPosts} no ${x.p16.desvNo}` : ''}`).join('\n    ')}`);
      }
    }
  }
  return judge16();
}
function judge16() {
  const C = S.chk16 || {}, o = {};
  const n = (process.env.P16_KS || KS_IMG).split(',').length * FD16.length;
  const mx = (L, f) => Math.max(0, ...L.map((x) => f(x) || 0));
  const bien = (x) => x.cmp && x.listo && x.mas3 != null && x.mas1 <= 0.001 * x.w * x.h && x.mas3 <= 10 && x.lin === 0;
  const all = FD16.flatMap((f) => C[f] || []);
  for (const op of IOP16) {
    const L = all.filter((x) => x.opt === op);
    o[op] = { ok: L.length === n && L.every(bien), n: L.length, de: n, mal: L.filter((x) => !bien(x)).map((x) => `${x.file} >1:${x.mas1} >3:${x.mas3} rectas:${x.lin}`), mas1: mx(L, (x) => x.mas1), mas3: mx(L, (x) => x.mas3) };
  }
  // (que la parte haya hecho algo en Toda extrema: si no, no se verificó nada)
  const hizo = (op, k) => (C.extrema || []).filter((x) => x.opt === op && x.p16 && x.p16[k] > 0).length;
  if (!hizo('vnucleo', 'nucleos')) o.vnucleo.ok = false;
  if (!hizo('vfondoc', 'fondo')) o.vfondoc.ok = false;
  o.hizo = { vnucleo: hizo('vnucleo', 'nucleos'), vfondoc: hizo('vfondoc', 'fondo') };
  const D = FD16.flatMap((f) => C[`${f}-desv`] || []);
  const bd = (x) => x.cmp && x.listo && x.hoy ? x.hoy.mas1 <= 0.001 * x.px && x.hoy.mas3 <= 10 : x.cmp && x.listo && x.desv3 <= 0.005 * Math.max(1, x.desv) && x.nit1 <= 0.001 * x.px && x.nit3 <= 10;
  for (const op of ['vnada', 'vdesv']) {
    const L = D.filter((x) => x.opt === op);
    o[`desv_${op}`] = { ok: L.length === n && L.every(bd), n: L.length, de: n, mal: L.filter((x) => !bd(x)).map((x) => `${x.file} desv>3:${((100 * x.desv3) / Math.max(1, x.desv)).toFixed(2)}% nít>1:${x.nit1} >3:${x.nit3}`), comoHoy: L.filter((x) => x.hoy).length, hoy1: mx(L, (x) => x.hoy && x.hoy.mas1), desv3Pct: +mx(L.filter((x) => !x.hoy), (x) => (100 * x.desv3) / Math.max(1, x.desv)).toFixed(3), solapadas: L.reduce((q, x) => q + x.solape, 0), solape3: L.reduce((q, x) => q + x.sol3, 0), posts: L.reduce((q, x) => q + (x.p16 ? x.p16.desvPosts : 0), 0), no: L.reduce((q, x) => q + (x.p16 ? x.p16.desvNo : 0), 0) };
  }
  if (!o.desv_vdesv.posts) o.desv_vdesv.ok = false;
  const N = Object.values(S.num16 || {});
  o.mallas = { ok: N.length === 5 && N.every((x) => x.ok), n: N.reduce((a, x) => a + (x.results || []).reduce((q, y) => q + y.mallas.n, 0), 0) };
  o.pasan = { malla: o.mallas.ok && o.vmesh250.ok && o.vmesh1000.ok && o.vmesh4000.ok, nuc: o.mallas.ok && o.vnucleo.ok, fon: o.mallas.ok && o.vfondoc.ok, desv: o.desv_vdesv.ok };
  return o;
}
// ---------- el resumen ----------
function report16() {
  const f = (x, d = 2) => (x == null || Number.isNaN(x) ? '—' : x.toFixed(d));
  const out = ['# Decimosexta prueba de rendimiento (resultados)', '', `Base: \`${B16}\`, 160 MB, 120 Hz.`, '', '## 0. Verificación', '', '```', JSON.stringify(judge16(), null, 1), '```', '', '## Comparaciones', '', 'GPU media por cuadro (ms), mediana de 4 corridas, y la mediana de las 4 diferencias (entre paréntesis, en cuántos pares baja).', '', '| Paso | Feed | Se compara | contra | quieto: antes → después | diferencia | con un post en el centro | entre dos | bajando: antes → después | diferencia | perdidos al bajar | CPU: núcleo / Fondo / desvanecido (ms) | CPU del cuadro |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
  const seen = new Set();
  for (const id of S.order) {
    const m = /^t16-(\w+?)-([\w.]+)-(\d)b-(\w+)-\d$/.exec(id);
    if (!m) continue;
    const [, fd, b, paso, t] = m;
    const a = (S.pares16 || {})[`${paso}-${fd}-${t}`];
    if (!a || seen.has(paso + fd + t)) continue;
    seen.add(paso + fd + t);
    const d = dif16(paso, fd, a, b);
    if (!d) continue;
    const g = (w) => `${f(d[w].med, 3)} (${d[w].baja}/${d.n})`;
    out.push(`| ${paso} | ${FN16[fd]} | ${nm16(b)} | ${nm16(a)} | ${f(d.quieto.a)} → ${f(d.quieto.b)} | ${g('quieto')} | ${g('centro')} | ${g('entre')} | ${f(d.bajar.a)} → ${f(d.bajar.b)} | ${g('bajar')} | ${f(d.drop[0], 1)} → ${f(d.drop[1], 1)} % | ${f(d.cpu.ms_nucleo, 3)} / ${f(d.cpu.ms_fondo, 3)} / ${f(d.cpu.ms_desv, 3)} | ${f(d.trabajo, 3)} |`);
  }
  out.push('', '## Lo que se pinta (corridas de conteo; no se comparan sus tiempos)', '', '| Feed | Variante | gesto | fragmentos (M) | vértices | pedazos | índices | mallas interiores | posts con el Fondo recortado | Fondo recortado (pantallas) | repintado por vdesv (pantallas) | posts con vdesv | sin poder | celdas solapadas |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const id of S.order.filter((x) => /-cuenta$/.test(x))) {
    const j = S.jobs[id];
    if (!j || !j.r16) continue;
    const [, fd, n] = id.split('-');
    for (const w of ['centro', 'entre', 'bajar']) { const x = j.r16[w]; out.push(`| ${FN16[fd]} | ${nm16(n)} | ${w} | ${f(x.frag)} | ${f(x.verts, 0)} | ${f(x.pedazos, 0)} | ${f(x.indices, 0)} | ${f(x.nucleos, 1)} | ${f(x.fondo_posts, 1)} | ${f(x.fondo_rec, 3)} | ${f(x.desv_area, 3)} | ${f(x.desv_posts, 1)} | ${f(x.desv_no, 1)} | ${f(x.solapadas, 1)} |`); }
  }
  out.push('', '## 5. Sin empeorar', '', '| Feed | Variante | GPU al bajar | perdidos al bajar | GPU en los lanzamientos | perdidos en los lanzamientos | desapariciones |', '|---|---|---|---|---|---|---|');
  for (const id of S.order.filter((x) => /-5-?\w*$/.test(x))) { const j = S.jobs[id]; if (!j || !j.r16) continue; const [, fd, n] = id.split('-'), x = j.r16; out.push(`| ${FN16[fd]} | ${nm16(n)} | ${f(x.bajar && x.bajar.gpu)} | ${f(x.drop)} % | ${f(x.lanz && x.lanz.gpu)} | ${f(x.dropF)} % | ${x.gone} |`); }
  out.push('', '## Decisiones', '', '```', JSON.stringify(S.dec16 || {}, null, 1), '```', '', '## Condiciones', '', '| Corrida | batería (%) | temperatura (°C) | cierre |', '|---|---|---|---|');
  for (const id of S.order.filter((x) => x.startsWith('t16-'))) { const j = S.jobs[id] || {}; out.push(`| ${id} | ${j.temp ? `${j.temp[2]} → ${j.temp[3]}` : '—'} | ${j.temp ? `${j.temp[0]} → ${j.temp[1]}` : '—'} | ${(j.res && j.res.crash) || j.armErr || ''} |`); }
  writeFileSync(new URL('resumen-16.md', DIR), out.join('\n'));
}
const cmp16 = async (paso, f, a, b) => { S.pares16 = S.pares16 || {}; S.pares16[`${paso}-${f}-${b.replace(/\./g, '_')}`] = a; const d = await par16(paso, f, a, b); log(`paso ${paso}, ${f}, ${b} contra ${a}: ${JSON.stringify(d)}`); return d; };
const P16 = {
  async p16report() { report16(); },
  async p16juicio() {
    const { lineas } = await import('../t12/lineas.mjs');
    for (const f of FD16) if (S.chk16[`${f}-desv`]) await hoy16(f, S.chk16[`${f}-desv`], lineas);
    save();
    log(JSON.stringify(judge16()));
    report16();
  },
  async p16num() { await num16(process.argv[3] ? process.argv[3].split(',') : null); report16(); },
  async p16check() { log(JSON.stringify(await check16(process.argv[3] ? process.argv[3].split(',') : null))); report16(); },
  // node tools/t3/run3.mjs p16def [feeds]: la imagen de lo que se adoptó (vmesh250 y vfondoc juntas) contra la base
  async p16def() {
    const { lineas } = await import('../t12/lineas.mjs');
    S.def16 = S.def16 || {};
    for (const f of process.argv[3] ? process.argv[3].split(',') : FD16) {
      const L = await img16(f, 'defecto', `${B16},vmem0`, ['vnada', 'vmesh250.vfondoc']);
      if (!L) continue;
      const Q = L.filter((x) => x.opt !== 'inc');
      for (const x of Q) { const l = await lineas(pth16(`${x.file.slice(0, -x.opt.length)}inc.png`), pth16(`${x.file}.png`), 2); Object.assign(x, { mas1: l.mas1, mas3: l.mas3, lin: l.lineas.length }); }
      S.def16[f] = Q;
      save();
      log(`  ${f}: ${Q.map((x) => `${x.opt}@${x.at} >1 ${x.mas1} >3 ${x.mas3} rectas ${x.lin}${x.listo ? '' : ' (sin terminar)'} fondo ${x.p16 ? x.p16.fondo : '-'}`).join('\n    ')}`);
    }
  },
  // node tools/t3/run3.mjs p16one <feed> <variante> [cuenta]: una corrida suelta, que no cuenta
  async p16one() { await m16(process.argv[3] || 'extrema', process.argv[4] || 'base', `prueba${Date.now() % 100000}`, { cuenta: process.argv[5] === 'cuenta' }); },
  async p16() {
    const V = judge16().pasan;
    if (!Object.values(V).some(Boolean)) { log(`LA VERIFICACIÓN FALLÓ: paro ${JSON.stringify(judge16())}`); report16(); return; }
    await batteryGate();
    const D = (S.dec16 = S.dec16 || {});
    D.verificacion = V;
    for (const f of ['extrema', 'varios']) await m16(f, [V.malla ? 'm1000' : '', V.nuc ? 'nuc' : '', V.fon ? 'fon' : '', V.desv ? 'desv' : ''].filter(Boolean).join('.'), 'calentar', { cuenta: true });
    // 1. el umbral
    if (V.malla) {
      const R = [];
      for (const n of ['m250', 'm1000', 'm4000']) R.push([n, await cmp16('1', 'extrema', 'base', n)]);
      R.sort((x, y) => x[1].quieto.med + x[1].bajar.med - y[1].quieto.med - y[1].bajar.med);
      D.umbral = baja16(R[0][1]) ? R[0][0] : null;
      D.umbralMejor = R[0][0];
    }
    // 2. lo tapado
    const T = [];
    for (const n of ['nuc', 'fon']) if (V[n]) { const E = await cmp16('2', 'extrema', 'base', n), W = await cmp16('2', 'varios', 'base', n); T.push([n, E, W, (baja16(E) || baja16(W)) && !sube16(E) && !sube16(W)]); }
    T.sort((x, y) => x[1].quieto.med + x[1].bajar.med - y[1].quieto.med - y[1].bajar.med);
    const ok2 = T.find((x) => x[3]);
    D.tapado = ok2 ? ok2[0] : null;
    save();
    // 3. las dos juntas (si alguna de las dos no baja sola, va igual la mejor de cada una: la prueba lo pide así)
    const j3 = [V.malla ? D.umbralMejor : null, T.length ? (ok2 || T[0])[0] : null].filter(Boolean).join('.');
    D.juntas = j3;
    if (j3.includes('.')) for (const f of ['extrema', 'varios']) await cmp16('3', f, 'base', j3);
    // 4. el desvanecido
    const b4 = j3 || 'base';
    if (V.desv) {
      const E = await cmp16('4', 'extrema', b4, b4 === 'base' ? 'desv' : `${b4}.desv`), W = await cmp16('4', 'varios', b4, b4 === 'base' ? 'desv' : `${b4}.desv`);
      D.desv = (baja16(E) || baja16(W)) && !sube16(E) && !sube16(W);
    }
    save();
    // lo que se pinta
    for (const f of ['extrema', 'varios']) for (const n of ['base', ...(V.malla ? ['m250', 'm1000', 'm4000'] : []), ...(V.nuc ? ['nuc'] : []), ...(V.fon ? ['fon'] : []), ...(j3.includes('.') ? [j3] : []), ...(V.desv ? [b4 === 'base' ? 'desv' : `${b4}.desv`] : [])]) await m16(f, n, 'cuenta', { cuenta: true });
    report16();
    // 5. lo que baja la GPU, contra la base
    D.queda = [D.umbral, D.tapado, D.desv ? 'desv' : null].filter(Boolean).join('.') || null;
    save();
    log(`queda: ${D.queda || 'nada'}`);
    if (D.queda) for (const f of ['mezclada', 'samples', 'extrema', 'varios']) for (const v of ['base', D.queda]) await m16(f, v, '5', { ges: true });
    report16();
  },
  // 5. sin empeorar: lo que queda contra la base, una corrida de cada una (node tools/t3/run3.mjs p16fin <variante>)
  async p16fin() {
    const n = process.argv[3];
    if (!n) { log('falta la variante que queda'); return; }
    await batteryGate();
    for (const f of ['mezclada', 'samples', 'extrema', 'varios']) for (const v of ['base', n]) await m16(f, v, '5', { ges: true });
    report16();
  },
};

// ---------- decimoséptima prueba ("Decimoséptima prueba de rendimiento" en docs/tecnologia.md) ----------
//   node tools/t3/run3.mjs p17check [feed,feed]   0. la verificación de la imagen (no mide tiempos)
//   node tools/t3/run3.mjs p17                    todo lo que se mide, desenchufado (se puede cortar y retomar)
//   node tools/t3/run3.mjs p17one <feed> <variante> [hz] [graba|recorre|traza]   una corrida suelta, que no cuenta
//   node tools/t3/run3.mjs p17report              el resumen
const B17 = `${B16},vmesh250,vfondoc`;
const O17 = { base: '', pasos: 'vpasos', quieto: 'vquieto', dos: 'vpasos,vquieto', rec: '' }; // (rec: la base con vrecorre)
const N17 = { base: 'base', pasos: 'vpasos', quieto: 'vquieto', dos: 'vpasos + vquieto', rec: 'vrecorre' };
const nm17 = (n) => n.split('.').map((x) => N17[x] || x).join(' + ');
const opt17 = (n) => [B17, ...n.split('.').map((x) => O17[x]).filter(Boolean)].join(',');
const FD17 = ['extrema', 'varios'];
const QUIETOS17 = 'q4,q11';
const id17 = (f, n, k) => `t17-${f}-${n}-${k}`;
const pth17 = (x) => new URL(x, DIR).pathname.replace(/^\/([A-Z]:)/, '$1');
// El recorrido grabado de cada feed: el del primer scroll normal. Queda en el celular; si no está (la app se desinstaló), se
// vuelve a mandar
async function recorrido17(f) {
  const own = new URL(`recorrido-${f}.csv`, DIR), remote = `/sdcard/Android/data/com.soulnet.spike3/files/recorrido-${f}.csv`;
  if (!existsSync(own)) return false;
  await ensureDevice();
  // (siempre el mismo: una corrida suelta con graba lo pisa en el celular)
  adb(['push', pth17(`recorrido-${f}.csv`), remote], 60000);
  return /^\d/.test(sh('head', '-c', '20', remote).trim());
}
// una corrida: con quieta, antes 4 s en 2 lugares entre dos posts; hz; graba: guarda el recorrido; traza: 5 s de Perfetto
async function m17(f, n, k, { hz = 120, quieta = false, graba = false, traza = false, corta = false } = {}) {
  const id = id17(f, n, k), rec = n.split('.').includes('rec');
  const own = new URL(`recorrido-${f}.csv`, DIR);
  if (rec && !(S.jobs[id] && S.jobs[id].status === 'done') && !(await recorrido17(f))) { log(`  ${id}: falta el recorrido de ${f}`); return null; }
  const r = await measure(id, f, 'C', traza ? 10 : corta ? 8 : 15, {
    ...NEW, hz, opt: opt17(n), cap: 160, fling: 0, ...(quieta ? { still: QUIETOS17, stillsecs: 4, bajar: 1, reloj: 1 } : {}), ...(graba ? { graba: 1 } : {}), ...(rec ? { recorre: 1 } : {}), ...(traza ? { traza: 1 } : {}),
  });
  const j = S.jobs[id];
  if (j && !j.r17 && r && !r.crash) {
    try {
      const raw = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
      if (graba && !existsSync(own)) { const a = new URL(`${id}.recorrido.csv`, DIR); if (existsSync(a)) copyFileSync(a, own); }
      const ev = (w) => (raw.events || []).find((e) => e.what === w);
      if (rec && !(ev('recorre') && ev('recorre').n > 100)) throw new Error('no se reprodujo el recorrido');
      const C = await import('../t17/cuadros.mjs');
      const x = { bajar: C.cuadros(new URL(`${id}.scroll.csv`, DIR), hz) };
      if (!x.bajar) throw new Error('sin el registro por cuadro');
      const d = frames10(new URL(`${id}.scroll.csv`, DIR), hz);
      x.drop = d ? +d.lostPct.toFixed(2) : null;
      x.quieta = quieta ? QUIETOS17.split(',').map((_, q) => C.cuadros(new URL(`${id}.still-${q}.csv`, DIR), hz)) : null;
      if (x.quieta && x.quieta.some((q) => !q)) throw new Error('falta un lugar quieto');
      x.y = rango17(id);
      x.ventanas = raw.ventanas || null;
      j.r17 = x;
      j.hz = hz;
      j.temp = [raw.before.batteryTemp, raw.after.batteryTemp, raw.before.battery, raw.after.battery];
    } catch (e) { j.armErr = String(e && e.message); }
    save();
  }
  const x = j && j.r17;
  log(`  >> ${id}: ${x ? JSON.stringify({ gpu: r3(x.bajar.gpu), conTransf: r3(x.bajar.gpuM), suave: r3(x.bajar.suaveM), perdidos: x.drop, sobra: r3(x.bajar.sobra.ms), tramos: x.bajar.sobra.tramos, y: x.y, ...(x.quieta ? { quieta: x.quieta.map((q) => [r3(q.gpu), r3(q.conDesenf)]) } : {}) }) : (j && j.armErr) || (r && r.crash)}`);
  return x;
}
const r3 = (x) => (x == null || Number.isNaN(x) ? null : +x.toFixed(3));
// de dónde a dónde fue el scroll (dp), para ver que el recorrido sea el mismo
function rango17(id) {
  const L = readFileSync(new URL(`${id}.scroll.csv`, DIR), 'utf8').trim().split('\n');
  const c = L[0].split(',').indexOf('y');
  const Y = L.slice(1).map((l) => +l.split(',')[c]);
  let rec = 0;
  for (let k = 1; k < Y.length; k++) rec += Math.abs(Y[k] - Y[k - 1]);
  return [Math.round(Y[0]), Math.round(Y[Y.length - 1]), Math.round(rec)];
}
const J17 = (f, n, k) => { const j = S.jobs[id17(f, n, k)]; return (j && j.r17) || null; };
// los pares de b contra a (el segundo, al revés)
async function par17(paso, f, a, b, n, o = {}) {
  for (let k = 1; k <= n; k++) for (const v of k % 2 ? [a, b] : [b, a]) await m17(f, v, `${paso}-${k}`, { ...o, graba: paso === 1 && k === 1 && v === a });
  report17();
  return dif17(paso, f, a, b, n);
}
function dif17(paso, f, a, b, n) {
  const P = Array.from({ length: n }, (_, k) => [J17(f, a, `${paso}-${k + 1}`), J17(f, b, `${paso}-${k + 1}`)]).filter((x) => x[0] && x[1]);
  if (!P.length) return null;
  const col = (g) => { const A = P.map((x) => g(x[0])), B = P.map((x) => g(x[1])); const d = A.map((v, k) => (v == null || B[k] == null ? null : r3(B[k] - v))); const L = d.filter((x) => x != null); return { a: A.map(r3), b: B.map(r3), d, med: L.length ? r3(med(L)) : null }; };
  return {
    f, a, b, n: P.length, de: n,
    sobra: col((x) => x.bajar.sobra.ms), tramos: P.map((x) => [x[0].bajar.sobra.tramos, x[1].bajar.sobra.tramos]), drop: col((x) => x.drop), gpu: col((x) => x.bajar.gpu), gpuM: col((x) => x.bajar.gpuM), suaveM: col((x) => x.bajar.suaveM),
    quietaGpu: P.every((x) => x[0].quieta && x[1].quieta) ? col((x) => x.quieta.reduce((q, y) => q + y.gpu, 0) / x.quieta.length) : null,
    quietaDes: P.every((x) => x[0].quieta && x[1].quieta) ? col((x) => Math.max(...x.quieta.map((y) => y.conDesenf))) : null,
  };
}
// ---------- 0. la verificación ----------
// 8 lugares a mitad de una transformación, repartidos por la feed (mNN@Y: la más cercana a Y dp, al NN %)
const KS17 = {
  extrema: 'm50@1000,m25@4500,m35@8000,m50@11500,m60@15000,m75@18500,m45@22000,m55@25500',
  varios: 'm50@800,m25@2400,m35@4200,m50@6000,m60@7800,m75@9600,m45@11400,m55@12800',
  // (en las dos de arriba las figuras que se transforman tapan la pantalla entera: "nada afuera" se comprueba en estas, donde son pocas)
  mezclada: 'm50@1000,m25@3300,m35@5600,m50@7900,m60@10200,m75@12500,m45@14800,m55@17100',
  samples: 'm50@500,m35@1500,m50@2500,m60@3500,m45@4500,m55@5500,m50@6500,m40@7500',
};
const TODAS17 = Object.keys(KS17);
const IOP17 = ['vnada', 'vquieto', 'vpasos', 'vpasos.vquieto'];
// las imágenes de una feed que ya se bajaron, medidas (k: la feed, o <feed>-rep)
async function medir17(k) {
  // (las zonas de las figuras que se transforman: las que da la captura con la opción; vnada no las tiene y usa las de vpasos)
  const { PNG } = await import('pngjs');
  const { zonas } = await import('../t17/zonas.mjs');
  for (const x of S.chk17[k]) {
    const z = x.p17 || (S.chk17[k].find((y) => y.at === x.at && y.opt === 'vpasos') || {}).p17;
    try {
      const [A, B] = ['inc', x.opt].map((o) => PNG.sync.read(readFileSync(new URL(`imagenes/${k}/${x.file}-${o}.png`, DIR))));
      Object.assign(x, zonas(A.data, B.data, A.width, A.height, (z && z.figs) || []));
    } catch (e) { x.cmp = false; x.err = String(e && e.message); }
  }
}
async function check17(solo) {
  S.chk17 = S.chk17 || {};
  // (P17_KS: otros lugares, para repetir algo; queda aparte, en <feed>-rep, y no cuenta)
  const ks = process.env.P17_KS, tag = ks ? '-rep' : '';
  for (const f of TODAS17) {
    if (solo ? !solo.includes(f) : S.chk17[f]) continue;
    log(`▶ verificación de la imagen: ${f}${tag}`);
    await ensureDevice();
    const dir = `/sdcard/Android/data/com.soulnet.spike3/files/t17-${f}${tag}`;
    sh('rm', '-rf', dir);
    const r = await checkRun(new URL(`t17-check-${f}${tag}.json`, DIR), ['img=1', 'only=img', `feeds=${f}`, 'imodes=ui', `base=${B17},vmem0`, `iopts=${IOP17.join(',')}`, `dir=${dir}`, `ks=${ks || KS17[f]}`, 'mismo=1', 'cap=160', 'watch=900'], 3000);
    const k = (r.checks || []).find((x) => x.what === 'imagen');
    if (!k) { log(`  ${f}: no llegó (${String(r.crash || JSON.stringify(r.checks)).slice(0, 300)})`); continue; }
    // (que la app haya usado de verdad mismo=1: las capturas del modo de siempre llevan sameLevels)
    if (k.results.some((x) => 'sameLevels' in x)) { log(`  ${f}: la app no usó mismo=1, no vale`); continue; }
    mkdirSync(new URL(`imagenes/${f}${tag}/`, DIR), { recursive: true });
    adb(['pull', `${dir}/.`, pth17(`imagenes/${f}${tag}/`)], 300000);
    S.chk17[f + tag] = k.results.filter((x) => x.opt !== 'inc').map((x) => ({ opt: x.opt, at: x.at, cmp: !!x.cmpOk, listo: !!(x.snap && x.snap.settled && x.snap.settled.ok), dif: x.diff, max: x.maxDelta, file: `${f}-ui-${x.at}`, p17: (x.b && x.b.p17) || (x.snap && x.snap.p17) || null }));
    await medir17(f + tag);
    save();
    log(`  ${f}: ${S.chk17[f + tag].map((x) => `${x.opt}@${x.at} distintos ${x.dif} (máx ${x.max}) zona ${r3(x.zonaPct)} %, media ${r3(x.media)}, afuera ${x.fuera} (máx ${x.fueraMax})${x.err ? ` ${x.err}` : ''}${x.listo ? '' : ' (sin terminar)'} ${JSON.stringify(x.p17 && { ...x.p17, figs: x.p17.figs.length })}`).join('\n    ')}`);
  }
  report17();
  return judge17();
}
function judge17() {
  const C = S.chk17 || {}, o = {};
  const n = TODAS17.reduce((a, f) => a + KS17[f].split(',').length, 0);
  const all = TODAS17.flatMap((f) => (C[f] || []).map((x) => ({ f, ...x })));
  // (la base contra sí misma también tiene que dar igual: el atlas es el mismo, mismo=1)
  const cero = (x) => x.cmp && x.listo && x.dif === 0;
  // (un lugar en el que la base no dio igual contra sí misma no sirve para comparar: vale lo de repetirlo, <feed>-rep, 3 veces
  // o más, y tienen que dar 0 todas, las de la base y las de la opción)
  const repes = (x, op) => (C[`${x.f}-rep`] || []).filter((y) => y.at === x.at && y.opt === op);
  const repOk = (x) => ['vnada', x.opt].every((op) => { const L = repes(x, op); return L.length >= 3 && L.every(cero); });
  const igual = (x) => cero(x) || (!cero(all.find((y) => y.f === x.f && y.at === x.at && y.opt === 'vnada')) && repOk(x));
  const suave = (x) => x.cmp && x.listo && x.p17 && (x.zonaPct > 0 || !x.p17.pasos) && x.media <= 2 && x.fuera === 0;
  const bien = { vnada: igual, vquieto: igual, vpasos: suave, 'vpasos.vquieto': suave };
  for (const op of IOP17) {
    const L = all.filter((x) => x.opt === op), mal = L.filter((x) => !bien[op](x));
    o[op] = { ok: L.length === n && !mal.length, n: L.length, de: n, mediaMax: Math.max(0, ...L.map((x) => r3(x.media) || 0)), fuera: Math.max(0, ...L.map((x) => x.fuera || 0)), distintos: Math.max(0, ...L.map((x) => x.dif || 0)), mal: mal.map((x) => `${x.f}@${x.at}`) };
  }
  // (y que cada parte haya hecho algo en cada feed: figuras con pasos, y figuras en vivo que no se volvieron a desenfocar)
  const hizo = (op, g) => FD17.every((f) => all.some((x) => x.f === f && x.opt === op && x.p17 && g(x.p17)));
  // (y que haya habido pantalla afuera de lo que se transforma con pasos en algún lugar)
  o.vpasos.conAfuera = all.filter((x) => x.opt === 'vpasos' && x.p17 && x.p17.pasos > 0 && x.zonaPct < 95).length;
  o.vpasos.hizo = o.vpasos.conAfuera > 0 && hizo('vpasos', (p) => p.pasos > 0);
  o.vquieto.hizo = hizo('vquieto', (p) => p.vivas > 0 && p.desenf === 0);
  if (!o.vpasos.hizo) o.vpasos.ok = false;
  if (!o.vquieto.hizo) o.vquieto.ok = false;
  o.pasan = { pasos: o.vnada.ok && o.vpasos.ok, quieto: o.vnada.ok && o.vquieto.ok, juntas: o.vnada.ok && o['vpasos.vquieto'].ok };
  return o;
}
// ---------- las decisiones ("Cómo leerlo") ----------
const v17 = (P) => (P.pasos && P.quieto && P.juntas ? 'dos' : P.pasos ? 'pasos' : P.quieto ? 'quieto' : null);
function dec17() {
  const V = judge17().pasan, o = { verificacion: V };
  const E = dif17(1, 'extrema', 'base', 'rec', 2), W = dif17(1, 'varios', 'base', 'rec', 1);
  if (E && E.n === 2 && E.sobra.b.every((x) => x != null) && E.sobra.d.every((x) => x != null)) {
    const q = Math.max(...E.sobra.b);
    // (baja: en los dos pares y por 0,3 ms o más; el ruido entre dos corridas iguales anda por 0,1)
    const baja = E.sobra.d.every((x) => x <= -0.3);
    o.recorre = { sobra: q, varios: W && W.sobra.b[0], baja, lee: !baja ? 'no baja: no son las vistas' : q < 0.5 ? 'eran las vistas' : 'las vistas son una parte', sirve: baja };
  }
  const n = v17(V);
  if (n) {
    const A = dif17(2, 'extrema', 'base', n, 3), B = dif17(2, 'varios', 'base', n, 1);
    if (A && A.n === 3) {
      const X = [1, 2, 3].map((k) => J17('extrema', n, `2-${k}`));
      const baja = A.gpuM.d.every((x) => x != null && x <= -0.2), pierde = A.drop.med > 0.5 || (B && B.drop.med > 0.5);
      // (los cuadros que arman pasos: cuánto tardan sobre los de al lado y sobre los cuadros con transformación de la base. El
      // documento no dice cuánto es un pico: el primer umbral, 1 ms sobre los de al lado, miraba solo Toda extrema, y en Varios
      // da 1,02. Van los números, y lo decide quien lee)
      X.push(J17('varios', n, '2-1'));
      const Y = [1, 2, 3].map((k) => J17('extrema', 'base', `2-${k}`)).concat(J17('varios', 'base', '2-1'));
      const pico = X.map((x, k) => (x && Y[k] ? { sobreLosDeAlLado: r3(x.bajar.arma.gpu - x.bajar.arma.cerca), sobreLaBase: r3(x.bajar.arma.gpu - Y[k].bajar.gpuM) } : null));
      if (n !== 'quieto') o.pasos = { d: A.gpuM.d, varios: B && B.gpuM.d[0], perdidos: A.drop.d, baja, pierde: !!pierde, pico, queda: baja && !pierde };
      if (n !== 'pasos' && A.quietaDes) { const c = Math.max(...A.quietaDes.b, ...(B && B.quietaDes ? B.quietaDes.b : [])); o.quieto = { conDesenfoque: c, queda: c < 5 }; }
    }
  }
  const T = [o.pasos && o.pasos.queda && o.quieto && o.quieto.queda ? 'dos' : o.pasos && o.pasos.queda ? 'pasos' : o.quieto && o.quieto.queda ? 'quieto' : '', o.recorre && o.recorre.sirve ? 'rec' : ''].filter(Boolean).join('.');
  o.junto = T || 'base';
  const N = FD17.map((f) => J17(f, o.junto, '3-90'));
  if (N.every(Boolean)) o.a90 = { perdidos: N.map((x) => x.drop), hz: N.map((x) => r3(x.bajar.hzReal)), cumple: N.every((x) => x.drop < 5) };
  return o;
}
// ---------- el resumen ----------
function report17() {
  const f = (x, d = 2) => (x == null || Number.isNaN(x) ? '—' : x.toFixed(d));
  const out = ['# Decimoséptima prueba de rendimiento (resultados)', '', `Base: \`${B17}\`, 160 MB, 120 Hz.`, '', '## 0. Verificación', '', '```', JSON.stringify(judge17(), null, 1), '```', ''];
  const L = S.order.filter((x) => x.startsWith('t17-') && !/-prueba/.test(x) && S.jobs[x] && S.jobs[x].r17).map((id) => { const [, fd, n, ...k] = id.split('-'); return { id, fd, n, k: k.join('-'), x: S.jobs[id].r17, j: S.jobs[id] }; });
  out.push('## Las corridas, al bajar', '', 'GPU media por cuadro (ms). Lo que sobra: el tiempo entre cuadros menos la GPU, en los tramos de 24 cuadros con la GPU por encima de un cuadro.', '', '| Paso | Feed | Variante | Hz pedidos / reales | GPU | con transformación | desenfoque (con transf.) | figuras en vivo / desenfocadas / con pasos | lo que sobra (tramos) | perdidos | CPU | scroll (dp): de → a, recorrido |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const { fd, n, k, x, j } of L) { const b = x.bajar; out.push(`| ${k} | ${FN16[fd]} | ${nm17(n)} | ${j.hz} / ${f(b.hzReal, 0)} | ${f(b.gpu)} | ${f(b.gpuM)} | ${f(b.suaveM)} | ${f(b.vivas, 1)} / ${f(b.desenf, 1)} / ${f(b.pasos, 1)} | ${f(b.sobra.ms)} (${b.sobra.tramos}) | ${f(x.drop, 1)} % | ${f(b.cpu)} | ${x.y[0]} → ${x.y[1]}, ${x.y[2]} |`); }
  out.push('', '## Quieta entre dos posts', '', '| Paso | Feed | Variante | GPU | cuadros en los que se desenfoca algo |', '|---|---|---|---|---|');
  for (const { fd, n, k, x } of L) if (x.quieta) out.push(`| ${k} | ${FN16[fd]} | ${nm17(n)} | ${x.quieta.map((q) => f(q.gpu)).join(' / ')} | ${x.quieta.map((q) => `${f(q.conDesenf, 1)} %`).join(' / ')} |`);
  out.push('', '## Armar los pasos, al bajar', '', '| Paso | Feed | cuadros que arman | pasos | GPU de esos cuadros (p95) | GPU de los de al lado | por encima de un cuadro | CPU: media / máxima (ms) |', '|---|---|---|---|---|---|---|---|');
  for (const { fd, k, x } of L) { const a = x.bajar.arma; if (a.n) out.push(`| ${k} | ${FN16[fd]} | ${a.n} | ${a.pasos} | ${f(a.gpu)} (${f(a.p95)}) | ${f(a.cerca)} | ${f(a.sobrePer, 0)} % | ${f(a.ms, 3)} / ${f(a.msMax, 3)} |`); }
  const V = L.filter((q) => q.x.ventanas);
  if (V.length) {
    out.push('', '## Las trazas: qué ventanas dibujan', '');
    for (const { fd, n, x } of V) { const v = x.ventanas; out.push(`### ${FN16[fd]}, ${nm17(n)}`, '', v.error ? `No se pudo leer: ${v.error}` : `${v.secs} s; SurfaceFlinger compuso ${v.pantallaPorS} por segundo.`, '', '| Capa | proceso | cuadros por segundo |', '|---|---|---|', ...(v.capas || []).slice(0, 10).map((c) => `| \`${c.capa}\` | ${c.pid} | ${c.porS} |`), '', (v.gpuPorUid || []).length ? `GPU por uid: ${v.gpuPorUid.map((u) => `${u.uid}: ${u.pct} %`).join(', ')}` : 'El celular no da el trabajo de la GPU por proceso.', ''); }
  }
  out.push('', '## Decisiones', '', '```', JSON.stringify(dec17(), null, 1), '```', '', '## Condiciones', '', '| Corrida | batería (%) | temperatura (°C) | cierre |', '|---|---|---|---|');
  for (const id of S.order.filter((x) => x.startsWith('t17-'))) { const j = S.jobs[id] || {}; out.push(`| ${id} | ${j.temp ? `${j.temp[2]} → ${j.temp[3]}` : '—'} | ${j.temp ? `${j.temp[0]} → ${j.temp[1]}` : '—'} | ${(j.res && j.res.crash) || j.armErr || ''} |`); }
  writeFileSync(new URL('resumen-17.md', DIR), out.join('\n'));
}
const P17 = {
  async p17report() { report17(); },
  // (vuelve a medir las imágenes que ya están y a juzgar)
  async p17juicio() { for (const k of Object.keys(S.chk17 || {})) await medir17(k); save(); log(JSON.stringify(judge17())); report17(); },
  async p17check() { log(JSON.stringify(await check17(process.argv[3] ? process.argv[3].split(',') : null))); },
  async p17one() {
    const [f = 'extrema', n = 'base', hz = '120', que = ''] = process.argv.slice(3);
    await m17(f, n, `prueba${Date.now() % 100000}`, { hz: +hz, quieta: !que, graba: que === 'graba', traza: que === 'traza' });
  },
  async p17() {
    // 0. (si una parte falla, queda afuera y lo demás sigue)
    const V = (await check17()).pasan;
    log(`verificación: ${JSON.stringify(V)}`);
    await batteryGate();
    // (los programas de la GPU creados antes de medir: una corrida corta de cada una, que no cuenta)
    const n = v17(V);
    for (const f of FD17) for (const v of ['base', n].filter(Boolean)) await m17(f, v, 'prueba-calentar', { corta: true });
    // 1. el tiempo de más: el scroll normal contra vrecorre, y una traza de cada uno
    for (const [f, k] of [['extrema', 2], ['varios', 1]]) log(`paso 1, ${f}: ${JSON.stringify(await par17(1, f, 'base', 'rec', k))}`);
    for (const v of ['base', 'rec']) await m17('extrema', v, 'traza', { traza: true });
    // 2. los pasos, contra la base
    if (n) for (const [f, k] of [['extrema', 3], ['varios', 1]]) log(`paso 2, ${f}: ${JSON.stringify(await par17(2, f, 'base', n, k, { quieta: true }))}`);
    // 3. lo que sirvió, junto, a 120 y a 90, y la base a 90
    const D = dec17();
    log(`decisiones: ${JSON.stringify(D)}`);
    S.hay90 = /fps=(90\b|89\.9)/.test(sh('dumpsys', 'display'));
    save();
    if (!S.hay90) log('el celular no tiene el modo de 90 Hz: se saltea');
    for (const f of FD17) {
      await m17(f, D.junto, '3-120');
      if (S.hay90) { if (D.junto !== 'base') await m17(f, 'base', '3-90', { hz: 90 }); await m17(f, D.junto, '3-90', { hz: 90 }); }
    }
    report17();
    log(`decisiones: ${JSON.stringify(dec17())}`);
  },
};

// ---------- decimoctava prueba ("Decimoctava prueba de rendimiento" en docs/tecnologia.md) ----------
//   node tools/t18/banco.mjs …                    los cambios de a uno, en el banco (ver tools/t18)
//   node tools/t3/run3.mjs p18banco [feeds]       el banco: sus dos controles y todo junto contra la base (con el cargador vale)
//   node tools/t3/run3.mjs p18check [feeds]       la imagen de todo junto contra la base, en los 8 lugares de las 5 feeds
//   node tools/t3/run3.mjs p18one <feed> <variante> [hz] [ges|traza|corta]   una corrida suelta, que no cuenta (con el cargador vale)
//   node tools/t3/run3.mjs p18                    todo junto: 3 pares contra la base en cada feed y 3 con vrecorre (desenchufado)
//   node tools/t3/run3.mjs p18b                   sin empeorar: Mezclada, Ejemplos y los lanzamientos de cada feed
//   node tools/t3/run3.mjs p18c                   plan B: 90 Hz con vlhalf, al bajar y en los lanzamientos
//   node tools/t3/run3.mjs p18num                 (agregado) la preparación en C++ contra la de JavaScript, en el celular
//   node tools/t3/run3.mjs p18d                   (agregado) sin vlhalf: las capas pintadas en todos los cuadros, a 120 y a 90 Hz
//   node tools/t3/run3.mjs p18report              el resumen
// Una variante: base, o todo (lo que queda de la prueba); con .rec, la lista quieta (vrecorre); con .entera, sin vlhalf (las
// capas, pintadas en todos los cuadros)
const B18 = `${B17},vpasos,vquieto`;
const T18 = process.env.T18 || 'x18-4029904595143168,j18-fp';
// (a 90 Hz, con vlhalf también: X_HALF90)
const T18_90 = T18.replace(/x18-(\d+)/, (_, x) => `x18-${BigInt(x) | 2097152n}`);
// (la base, como quedó en la decimoséptima prueba: también con su error, publicar en el acto)
const opt18 = (n, hz = 120) => [n.split('.').includes('entera') ? B18.split(',').filter((x) => x !== 'vlhalf').join(',') : B18, n.split('.').includes('todo') ? (hz === 90 ? T18_90 : T18) : 'directo', n.split('.').includes('mov') ? 'vlmov' : '', n.split('.').includes('dem') ? 'demlanz' : ''].filter(Boolean).join(',');
const nm18 = (n) => n.split('.').map((x) => ({ base: 'base', todo: 'todo junto', rec: 'vrecorre', entera: 'sin vlhalf' })[x] || x).join(' + ');
const id18 = (f, n, k) => `${PHASE.startsWith('p19') ? 't19' : 't18'}-${f}-${n}-${k}`;
const FD18 = ['extrema', 'varios'];
async function recorrido18(f) {
  const own = new URL(`recorrido-${f}.csv`, DIR), viejo = new URL(`../../t17/recorrido-${f}.csv`, DIR), remote = `/sdcard/Android/data/com.soulnet.spike3/files/recorrido-${f}.csv`;
  // (el mismo recorrido que en la decimoséptima: los números se comparan)
  if (!existsSync(own) && existsSync(viejo)) copyFileSync(viejo, own);
  if (!existsSync(own)) return false;
  await ensureDevice();
  adb(['push', pth17(`recorrido-${f}.csv`), remote], 60000);
  return /^\d/.test(sh('head', '-c', '20', remote).trim());
}
async function m18(f, n, k, { hz = 120, ges = false, traza = false, corta = false, smp = null } = {}) {
  const id = id18(f, n, k), rec = n.split('.').includes('rec');
  if (rec && !(S.jobs[id] && S.jobs[id].status === 'done') && !(await recorrido18(f))) { log(`  ${id}: falta el recorrido de ${f}`); return null; }
  const r = await measure(id, f, 'C', traza ? 10 : corta ? 8 : 15, {
    ...NEW, hz, opt: opt18(n, hz), cap: 160, ...(ges ? { ges: 12, ud: 0, fling: FLING12 } : { fling: 0 }), ...(rec ? { recorre: 1 } : {}), ...(traza ? { traza: 1 } : {}), ...(smp != null ? { smp } : {}),
  });
  const j = S.jobs[id];
  if (j && !j.r18 && r && !r.crash) {
    try {
      const raw = JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
      const ev = (w) => (raw.events || []).find((e) => e.what === w);
      if (rec && !(ev('recorre') && ev('recorre').n > 100)) throw new Error('no se reprodujo el recorrido');
      const C = await import('../t17/cuadros.mjs');
      const uno = (t) => {
        const a = new URL(`${id}.${t}.csv`, DIR), c = C.cuadros(a, hz), d = frames10(a, hz);
        return c ? { ...c, drop: d ? +d.lostPct.toFixed(2) : null } : null;
      };
      const x = { bajar: uno('scroll'), lanz: ges ? uno('fling') : null };
      if (!x.bajar || (ges && !x.lanz)) throw new Error('sin el registro por cuadro');
      // (con X_VERT, ningún cuadro puede haber ido por el camino de antes)
      // (con el atlas en una sola textura, un cuadro dibujado por el camino viejo se ve roto)
      if (n.split('.').includes('todo'))
        for (const w of ['scroll', 'fling']) {
          const vk = raw[w] && raw[w].cpp && raw[w].cpp.vk;
          if (!vk) continue;
          const x9 = vk.x9 || {};
          if (vk.indirectPerFrame > 0 || x9.viejos > 0) throw new Error(`${w}: cuadros por el camino viejo: ${x9.viejos} (opciones ${x9.viejosOpciones}, Fondo ${x9.viejosFondo}, tramos ${x9.viejosTramos}, fuentes ${x9.viejosFuentes}, no entró ${x9.viejosLleno})`);
        }
      // (SpikeVk18D.h) cada pedazo que se dibuja, con sus píxeles ya en el atlas: [pedazos sin los suyos, en cuántos cuadros, copias encima
      // de otra del mismo cuadro]. Con X_COLA, ninguno
      x.dueno = {};
      for (const w of ['scroll', 'fling']) {
        const x9 = raw[w] && raw[w].cpp && raw[w].cpp.vk && raw[w].cpp.vk.x9;
        if (x9 && x9.duenoMal != null) x.dueno[w] = [x9.duenoMal, x9.duenoCuadros, x9.duenoPisa];
      }
      if (n.split('.').includes('todo') && (BigInt((/x18-(\d+)/.exec(T18) || [0, 0])[1]) & (1n << 49n)) && Object.values(x.dueno).some((q) => q[0] > 0))
        throw new Error(`cajas dibujadas sin sus píxeles: ${JSON.stringify(x.dueno)}`);
      const arm = arm14(raw.scroll && raw.scroll.atlas && raw.scroll.atlas.arm), armF = ges ? arm14(raw.fling && raw.fling.atlas && raw.fling.atlas.arm) : null;
      x.gone = (arm ? arm.gones || 0 : 0) + (armF ? armF.gones || 0 : 0);
      x.y = rango17(id);
      x.ventanas = raw.ventanas || null;
      j.r18 = x; j.hz = hz; j.opt = opt18(n, hz);
      j.temp = [raw.before.batteryTemp, raw.after.batteryTemp, raw.before.battery, raw.after.battery];
    } catch (e) { j.armErr = String(e && e.message); }
    save();
  }
  const x = j && j.r18, c = (q) => q && { gpu: r3(q.gpu), cpu: r3(q.cpu), perdidos: q.drop, sobra: r3(q.sobra.ms) };
  log(`  >> ${id}: ${x ? JSON.stringify({ bajar: c(x.bajar), lanz: c(x.lanz), sinArmar: x.gone, dueno: x.dueno, y: x.y }) : (j && j.armErr) || 'sin resultado'}`);
  return x;
}
const J18 = (f, n, k) => { const j = S.jobs[id18(f, n, k)]; return (j && j.r18) || null; };
const med18 = (L) => { const s = L.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[(s.length - 1) >> 1] : null; };
function dec18() {
  const o = {};
  for (const f of FD18) {
    const P = [1, 2, 3].map((k) => [J18(f, 'base', k), J18(f, 'todo', k)]).filter((x) => x[0] && x[1]), R = [1, 2, 3].map((k) => J18(f, 'todo.rec', k)).filter(Boolean), N = [1, 2, 3].map((k) => J18(f, 'todo', `90-${k}`)).filter(Boolean);
    o[f] = {
      pares: P.length, gpu: P.map((x) => [r3(x[0].bajar.gpu), r3(x[1].bajar.gpu)]), cpu: P.map((x) => [r3(x[0].bajar.cpu), r3(x[1].bajar.cpu)]), perdidos: P.map((x) => [x[0].bajar.drop, x[1].bajar.drop]),
      recorre: R.map((x) => x.bajar.drop), recorreGpu: R.map((x) => r3(x.bajar.gpu)), recorreMed: med18(R.map((x) => x.bajar.drop)),
      a90: N.map((x) => [x.bajar.drop, x.lanz && x.lanz.drop]), a90Med: N.length ? [med18(N.map((x) => x.bajar.drop)), med18(N.map((x) => x.lanz && x.lanz.drop))] : null,
    };
  }
  const M = FD18.map((f) => o[f].recorreMed);
  if (M.every((x) => x != null)) o.lee = M.every((x) => x < 5) ? 'aprueba' : M.every((x) => x < 8) ? 'no aprueba, cerca: menos del 8 %' : 'no aprueba';
  return o;
}
function report18() {
  const f = (x, d = 2) => (x == null || Number.isNaN(x) ? '—' : x.toFixed(d));
  const out = ['# Decimoctava prueba de rendimiento: las corridas de scroll', '', `Base: \`${B18}\`. Todo junto: \`${T18}\`. 160 MB.`, '', '| Corrida | Hz | GPU al bajar | CPU | perdidos | sobra | GPU en los lanzamientos | perdidos | posts sin armar | batería | temperatura |', '|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const id of S.order.filter((x) => x.startsWith('t18-') && S.jobs[x] && S.jobs[x].r18)) { const j = S.jobs[id], x = j.r18, b = x.bajar, l = x.lanz; out.push(`| ${id} | ${j.hz} | ${f(b.gpu)} | ${f(b.cpu)} | ${f(b.drop, 1)} % | ${f(b.sobra.ms)} | ${l ? f(l.gpu) : '—'} | ${l ? `${f(l.drop, 1)} %` : '—'} | ${x.gone} | ${j.temp[2]} → ${j.temp[3]} | ${j.temp[0]} → ${j.temp[1]} |`); }
  out.push('', '```', JSON.stringify(dec18(), null, 1), '```');
  writeFileSync(new URL('resumen-18.md', DIR), out.join('\n'));
}
// (las variantes de las corridas, como las escribe el banco)
// (con el atlas armado como siempre, X_PLANO no se puede: en su lugar, la copia en una sola textura, X_R8)
const v18 = (t) => t.split(',').map((x) => x.replace(/^x18-(\d+)$/, (_, n) => { const b = BigInt(n); return `x:${b & 2048n ? (b & ~2048n) | 64n : b}`; }).replace(/^j18-/, 'j:')).join('+');
const node18 = (...a) => { const r = spawnSync(process.execPath, a, { encoding: 'utf8', cwd: fileURLToPath(new URL('../../', import.meta.url)), windowsHide: true, maxBuffer: 1 << 28 }); for (const l of `${r.stdout || ''}${r.stderr || ''}`.split('\n')) if (l.trim()) log(`  ${l.slice(0, 400)}`); return r.status; };
const ARMAF = 'base=+x18-1048576';
const P18 = {
  async p18report() { report18(); log(JSON.stringify(dec18())); },
  async p18banco() {
    const f = process.argv[3] || FD18.join(',');
    // (los controles: la base contra ella misma, que tiene que dar casi 0, y una lectura de textura de más por píxel, que se tiene que ver siempre)
    node18('tools/t18/banco.mjs', f, 'v=base,x:0,j:mas1', 'n=24', 'rondas=2', 'guarda=final-controles');
    // (ARMAF: la feed se arma también con las mallas finas, X_ARMAF; la base no las usa)
    node18('tools/t18/banco.mjs', f, `v=base,${v18(T18)}`, 'n=40', 'rondas=2', ARMAF, 'guarda=final-todo');
  },
  async p18check() {
    // (en la misma apertura, contra una copia del atlas; y el camino real, contra la base de otra apertura)
    const r = node18('tools/t18/imagen.mjs', process.argv[3] || 'todas', `v=${v18(T18)}`, ARMAF, 'guarda=final-imagen');
    const q = node18('tools/t18/real.mjs', process.argv[3] || 'todas', T18), o = process.argv[3] ? 0 : node18('tools/t18/real.mjs', 'otras', T18);
    log(r === 0 && q === 0 && o === 0 ? 'imagen: aprueba' : `imagen: NO aprueba (copia ${r}, real ${q}, otras ${o})`);
  },
  // (agregado) la preparación en C++ contra la de JavaScript, con las mallas finas (src/render/check14.js), en el celular
  async p18num() {
    const r = await checkRun(new URL('num18.json', DIR), ['only=num14', `opts=${VM14},${OPT14.tres}`, 'cap=160', 'watch=900'], 2400);
    const k = (r.checks || []).find((x) => x.what === 'num14' || x.what === 'error');
    log(`  números: ${JSON.stringify(k ? { ok: !!k.ok, msg: k.msg, results: k.results } : { ok: false, msg: String(r.crash || 'no llegó') }).slice(0, 3000)}`);
  },
  async p18one() {
    const [f = 'extrema', n = 'todo', hz = '120', que = ''] = process.argv.slice(3);
    await m18(f, n, `prueba${Date.now() % 100000}`, { hz: +hz, ges: que === 'ges', traza: que === 'traza', corta: que === 'corta' });
    sh('am', 'force-stop', 'com.soulnet.spike3'); // (el atlas queda en una textura 2D: el banco lo espera como siempre)
  },
  async p18() {
    await batteryGate();
    // (los programas de la GPU, creados antes de medir: una corrida corta de cada una, que no cuenta)
    for (const f of FD18) for (const v of ['base', 'todo']) await m18(f, v, 'prueba-calentar', { corta: true });
    for (let k = 1; k <= 3; k++) for (const f of FD18) { for (const v of k % 2 ? ['base', 'todo'] : ['todo', 'base']) await m18(f, v, k); await m18(f, 'todo.rec', k); report18(); }
    log(`decisiones: ${JSON.stringify(dec18())}`);
  },
  async p18b() {
    await batteryGate();
    for (const f of ['mezclada', 'samples', ...FD18]) for (const v of ['base', 'todo']) await m18(f, v, 'ges', { ges: true });
    report18();
  },
  async p18c() {
    await batteryGate();
    for (let k = 1; k <= 3; k++) for (const f of FD18) await m18(f, 'todo', `90-${k}`, { hz: 90, ges: true });
    report18();
    log(`decisiones: ${JSON.stringify(dec18())}`);
  },
  // (agregado: con lo que bajó la GPU, ¿hace falta vlhalf? todo junto, con las capas pintadas en todos los cuadros)
  async p18d() {
    await batteryGate();
    for (let k = 1; k <= 3; k++) for (const f of FD18) await m18(f, 'todo.entera', `120-${k}`, { ges: true });
    for (const f of FD18) await m18(f, 'todo.entera', '90-1', { hz: 90, ges: true });
    report18();
  },
};
// ---------- "Los cuadros que quedan al deslizar rápido" (docs/tecnologia.md) ----------
//   node tools/t3/run3.mjs p19                    todo, desenchufado (se puede cortar y retomar); las cuentas: python tools/t19/tablas.py
//   node tools/t3/run3.mjs p19one <feed> <variante> [ges]   una suelta, que no cuenta
// todo.entera: como abre hoy la app; con .mov, vlmov; con .dem, demlanz. Bajar y 20 lanzamientos, a 120 Hz, con smp=0
const V19 = ['todo.entera', 'todo.entera.mov', 'todo.entera.mov.dem'];
const P19 = {
  async p19() {
    await batteryGate();
    for (const f of FD18) for (const v of V19) await m18(f, v, 'prueba-calentar', { corta: true, smp: 0 });
    // (cada vuelta empieza por otra variante)
    for (let k = 1; k <= 3; k++) for (const f of FD18) for (let q = 0; q < 3; q++) await m18(f, V19[(q + k - 1) % 3], k, { ges: true, smp: 0 });
    for (const f of ['mezclada', 'samples']) for (const v of [V19[0], V19[2]]) await m18(f, v, 1, { ges: true, smp: 0 });
  },
  async p19one() {
    const [f = 'extrema', n = V19[2], que = '', smp = '0'] = process.argv.slice(3);
    await m18(f, n, `prueba${Date.now() % 100000}`, { ges: que === 'ges', smp: +smp });
  },
};
const PHASES = {
  ...P19,
  ...P10,
  ...P11,
  ...P12,
  ...P13,
  ...P14,
  ...P15,
  ...P16,
  ...P18,
  ...P17,
  // ---------- novena prueba (unas 70 corridas más la verificación; 5 a 6 horas sin los barridos) ----------
  async p9() {
    const c = await check9('t9-check');
    // (P9_SIGUE=1: sigue aunque la verificación no apruebe; el resumen la sigue dando por no aprobada)
    if (!ok9(c) && process.env.P9_SIGUE !== '1') { log('LA VERIFICACIÓN FALLÓ: paro', JSON.stringify(c)); report9(); return; }
    if (!ok9(c)) log('la verificación no aprobó; sigo por P9_SIGUE=1');
    // 1. diagnósticos: el conteo de la base (no se cronometra), la base cronometrada (el Fondo, la memoria y si el celular
    //    tiene sombreado variable) y la memoria como antes del arreglo 3
    for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) await m9(fd, 60, 'vk', { cnt: true });
    for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) await m9(fd, 60, 'vk');
    await m9('extrema', 60, 'vmem0');
    if (!S.vrs9) { const i = (S.jobs[id9('extrema', 60, 'vk')].res || {}).vkInfo; S.vrs9 = (i && i.vrs) || { ext: false, pipeline: false }; save(); log(`sombreado variable: ${JSON.stringify(S.vrs9)}`); }
    if (!S.ceil9) { const x = FEEDS9.map((fd) => ceil9(fd)); S.ceil9 = { ms: x.map((y) => (y ? y.ms : null)), run: x.some((y) => y && y.ms >= 0.5) }; save(); log(`techo de vsplit: ${JSON.stringify(S.ceil9)}`); }
    report9();
    // 2. Mezclada: los cuadros perdidos después de las subidas, con la base y con las partes de la octava que no entran
    // (m1 a m3: la de 10 s del paso 1 ya se llama t9-mezclada-60-vk)
    for (const n of ['vk', 'vocc', 'vmesh2', 'vfast']) for (const k of ['m1', 'm2', 'm3']) await m9('mezclada', 60, n, { secs: SECS, fling: 10, k });
    if (S.warm9 == null) {
      const L = ['vk', 'vocc', 'vmesh2', 'vfast'].flatMap((n) => ['m1', 'm2', 'm3'].map((k) => (S.jobs[id9('mezclada', 60, n, k)] || {}).res)).filter((r) => r && r.x9);
      S.warm9 = L.some((r) => r.x9.progLost > 0);
      save();
    }
    if (S.warm9) for (const k of ['m1', 'm2', 'm3']) await m9('mezclada', 60, 'vwarm', { secs: SECS, fling: 10, k });
    report9();
    // 3. cada parte, con Skia al principio, en el medio y al final
    for (const fd of FEEDS9) {
      await m9(fd, 60, 'skia');
      await m9(fd, 60, 'vlclear');
      if (!SKIP9.includes('vknock')) await m9(fd, 60, 'vknock');
      if (S.vrs9.pipeline) await m9(fd, 60, 'vrs');
      await m9(fd, 60, 'skia', { k: '2' });
      await m9(fd, 60, 'vdyn');
      await m9(fd, 60, 'vdynfs');
      if (S.ceil9.run) await m9(fd, 60, 'vsplit');
      await m9(fd, 60, 'skia', { k: '3' });
      report9();
    }
    if (!S.dyn9) {
      const fp = (n) => FEEDS9.reduce((a, fd) => a + (fps7((S.jobs[id9(fd, 60, n)] || {}).res, 'vk') ?? 0), 0);
      S.dyn9 = fp('vdynfs') > fp('vdyn') ? 'vdynfs' : 'vdyn';
      save();
    }
    if (!S.parts9) { S.parts9 = pick9(); save(); log(`todas juntas: ${all9().join(', ') || '(solo la base)'}`); }
    // (P9_UNTIL=3: para después del paso 3)
    if (process.env.P9_UNTIL === '3') { log('paro después del paso 3 (P9_UNTIL=3)'); report9(); return; }
    // 4. todas juntas, a 60 y a 120 Hz
    for (const hz of [60, 120]) for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) await m9(fd, hz, 'all', { secs: SECS, fling: 10 });
    report9();
    // 5. barridos a 60 Hz, solo si Toda extrema llega a 60 fps con menos del 5 % de cuadros perdidos
    if (pass9(S.jobs[id9('extrema', 60, 'all')].res)) {
      S.limits9 = S.limits9 || {};
      for (const p of ['b', 'g', 'v']) {
        if (S.limits9[p]) continue;
        S.limits9[p] = await sweep('t9-60', p, 'C', { ...NEW, hz: 60, opt: opt9('all'), fling: 10 }, { secs: SECS, target: 60 });
        save();
        report9();
      }
    } else log('barridos salteados: Toda extrema no llegó a 60 fps');
    report9();
  },
  async p9check() { await check9('t9-check'); report9(); },
  async p9web() { log(JSON.stringify(await webShots9())); },
  async p9report() { report9(); },
  // node tools/t3/run3.mjs p9sdp <feed> [opciones separadas por puntos, sobre la base; sin opciones, la base]
  async p9sdp() { await sdp9(process.argv[3] || 'extrema', process.argv[4] || ''); },
  // ---------- octava prueba (unas 60 corridas más la verificación; 4 a 5 horas sin los barridos) ----------
  async p8() {
    const c = await check8('t8-check');
    if (!ok8(c)) { log('LA VERIFICACIÓN FALLÓ: paro', JSON.stringify(c)); report8(); return; }
    // 1. el modelo de costo (una corrida: lo mide a los 4 s, con el atlas armado, y después sigue)
    await m8('extrema', 60, 'vcost', { secs: 20 });
    await m8('extrema', 60, 'vcost', { secs: 60, k: '2' });
    report8();
    // 2 y 3. el conteo de la base y con vocc (no se cronometran), y la base cronometrada
    for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) { await m8(fd, 60, 'vk', { cnt: true }); await m8(fd, 60, 'vocc', { cnt: true }); }
    for (const fd of FEEDS8) await m8(fd, 60, 'vk');
    report8();
    // 2. las 5 variantes que más pintan, con el shader plano de a una
    for (const fd of FEEDS8) for (const x of top8(fd)) await m8(fd, 60, `vflat${x.key}`);
    report8();
    // 5. cada parte, con Skia al principio, en el medio y al final
    for (const fd of FEEDS8) {
      await m8(fd, 60, 'skia');
      for (const [p] of PARTS8.slice(0, 3)) await m8(fd, 60, p);
      await m8(fd, 60, 'skia', { k: '2' });
      for (const [p] of PARTS8.slice(3)) await m8(fd, 60, p);
      await m8(fd, 60, 'skia', { k: '3' });
      report8();
    }
    // 6. todas juntas, a 60 y a 120 Hz
    for (const hz of [60, 120]) for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) await m8(fd, hz, 'all', { secs: SECS, fling: 10 });
    report8();
    // 7. barridos, solo si Toda extrema llega a 60 fps con menos del 5 % de cuadros perdidos
    if (pass8(S.jobs[id8('extrema', 60, 'all')].res)) {
      S.limits8 = S.limits8 || {};
      for (const hz of [60, 120]) for (const p of ['b', 'g', 'v']) {
        const k = `${p}-${hz}`;
        if (S.limits8[k]) continue;
        S.limits8[k] = await sweep(`t8-${hz}`, p, 'C', { ...NEW, hz, opt: opt8('all'), fling: 10 }, { secs: SECS, target: hz });
        save();
        report8();
      }
    } else log('barridos salteados: Toda extrema no llegó a 60 fps');
    report8();
  },
  async p8cost() { await m8('extrema', 60, 'vcost', { secs: 60, k: '2' }); report8(); },
  // (fuera del documento) las tres que bajan, juntas, a 60 y a 120 Hz
  async p8tres() {
    for (const hz of [60, 120]) for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) await m8(fd, hz, TRES8, { secs: SECS, fling: 10 });
    report8();
  },
  // (después de la prueba) el piso de la GPU con las tres juntas (el shader plano en la pasada principal, sin vhue, como
  // en la séptima prueba), y Mezclada y los Ejemplos repetidos con las tres juntas y con todas
  async p8piso() {
    for (const fd of FEEDS8) {
      await m8(fd, 60, 'vk', { k: 'sinhue', nohue: true });
      await m8(fd, 60, 'vk', { k: 'plano', nohue: true, dbg: 'vkd1' });
      await m8(fd, 60, TRES8, { k: 'sinhue', nohue: true });
      await m8(fd, 60, TRES8, { k: 'plano', nohue: true, dbg: 'vkd1' });
    }
    for (const r of ['r2', 'r3']) for (const fd of ['samples', 'mezclada']) await m8(fd, 60, TRES8, { secs: SECS, fling: 10, k: r });
    for (const fd of ['samples', 'mezclada']) await m8(fd, 60, 'all', { secs: SECS, fling: 10, k: 'r2' });
  },
  async p8check() { await check8('t8-check'); report8(); },
  async p8report() { report8(); },
  // ---------- prueba rápida: por qué cuesta la GPU del renderer propio ----------
  async p7q() {
    const c = await check7q('q7-check');
    if (!ok7q(c)) { log('LA VERIFICACIÓN FALLÓ: paro', JSON.stringify(c)); report7q(); return; }
    // 1 y 2. el conteo (no se cronometra): la base, vcard y vcardg
    for (const fd of FEEDS7Q) for (const n of ['vk', 'vcard', 'vcardg']) await m7q(fd, n, { cnt: true });
    // vcardg se usa solo si el área fuera de la tarjeta pasa del 10 % del área de los posts (en alguna de las dos feeds)
    if (!S.card7q) {
      const pct = FEEDS7Q.map((fd) => {
        const c = cnt7q(S.jobs[id7q(fd, 'vk', 'conteo')].res);
        if (!c) return 0;
        const P = c.rows.filter((x) => x.kind === 'posts' && x.pass !== 'R8');
        const all = P.reduce((a, x) => a + x.all, 0);
        return all ? (100 * P.reduce((a, x) => a + x.card0, 0)) / all : 0;
      });
      S.card7q = { pct, opt: pct.some((x) => x > 10) ? 'vcardg' : 'vcard' };
      save();
      log(`fuera de la tarjeta: ${pct.map((x) => x.toFixed(1)).join(' y ')} % del área de los posts: ${S.card7q.opt}`);
    }
    report7q();
    // 3. cada cambio, intercalado con Skia
    for (const fd of FEEDS7Q) {
      await m7q(fd, 'skia');
      await m7q(fd, 'vk');
      await m7q(fd, 'vhue');
      await m7q(fd, 'skia', { k: '2' });
      await m7q(fd, 'vhueb');
      await m7q(fd, 'vcard');
      if (S.card7q.opt === 'vcardg') await m7q(fd, 'vcardg');
      report7q();
    }
    // la forma de vhue que queda: la de menos GPU media en las dos feeds juntas
    if (!S.best7q) {
      const g = (n) => FEEDS7Q.reduce((a, fd) => a + (gpu7(S.jobs[id7q(fd, n)].res, 'vk')[0] ?? 1e9), 0);
      S.best7q = g('vhueb') < g('vhue') ? 'vhueb' : 'vhue';
      save();
      log(`vhue: queda ${S.best7q} (${g('vhue').toFixed(2)} contra ${g('vhueb').toFixed(2)} ms)`);
    }
    // 3 (juntos) y 4 (todo junto, con vlow)
    for (const fd of FEEDS7Q) {
      await m7q(fd, `${S.best7q}.${S.card7q.opt}`);
      await m7q(fd, `${S.best7q}.${S.card7q.opt}.vlow`);
      await m7q(fd, 'skia', { k: '3' });
    }
    report7q();
  },
  async p7qreport() { report7q(); },
  // ---------- séptima prueba ----------
  async p7() {
    const c = await check7('t7-check');
    if (!ok7(c)) { log('LA VERIFICACIÓN FALLÓ: paro', JSON.stringify(c)); report7(); return; }
    // 1 y 2. la línea de base (Skia) y la base del renderer propio, a 60 y a 120 Hz (12 corridas)
    for (const hz of [60, 120]) for (const fd of ['mezclada', 'extrema', 'varios']) { await m7(fd, hz, 'skia'); await m7(fd, hz, 'vk'); }
    report7();
    // 3. cada parte de la GPU, a 120 Hz (10 corridas)
    for (const fd of ['extrema', 'varios']) for (const [p] of PARTS7) await m7(fd, 120, p);
    report7();
    // 4. todas juntas (8 corridas)
    for (const hz of [60, 120]) for (const fd of ['samples', 'mezclada', 'extrema', 'varios']) await m7(fd, hz, 'vall', { ft: fd === 'extrema' && hz === 120 });
    report7();
    // 5. la traza
    const tid = id7('extrema', 120, 'vall', true);
    await m7('extrema', 120, 'vall', { trace: true });
    if (S.jobs[tid] && !S.jobs[tid].traceSum) { S.jobs[tid].traceSum = traceSummary(tid); save(); }
    if (S.jobs[tid] && !S.jobs[tid].estados) { S.jobs[tid].estados = estados(tid); save(); }
    report7();
    // 6. barridos con todas juntas, a 60 y a 120 Hz
    S.limits7 = S.limits7 || {};
    for (const hz of [60, 120]) for (const p of ['b', 'g', 'v']) {
      const k = `${p}-${hz}`;
      if (S.limits7[k]) continue;
      S.limits7[k] = await sweep(`t7-${hz}`, p, 'C', { ...NEW, hz, opt: ALL7, fling: 10 }, { secs: SECS, target: hz });
      save();
      report7();
    }
    report7();
  },
  async p7check() { await check7('t7-check'); report7(); },
  async p7report() { report7(); },
  // ---------- sexta prueba (unas 27 corridas más la verificación; 2 a 2,5 horas sin los barridos) ----------
  async p6() {
    const c = await check6('t6-check');
    if (!ok6(c)) { log('LA VERIFICACIÓN FALLÓ: paro', JSON.stringify(c)); report6(); return; }
    // 1. cada cambio: Toda extrema y Varios, sin y con el hilo propio (20 corridas)
    for (const fd of ['extrema', 'varios']) for (const mode of ['ui', 'hilo']) {
      for (const v of T6VAR) await m6(fd, mode, v, { ft: fd === 'varios' && mode === 'ui' && v === 'six' });
      report6();
    }
    // 2. que no empeore: los Ejemplos y Mezclada, sin el hilo propio, con inc y con los tres (4 corridas)
    for (const fd of ['samples', 'mezclada']) for (const v of ['', 'six']) await m6(fd, 'ui', v);
    report6();
    // 3. dos trazas de Toda extrema con los tres
    for (const mode of ['hilo', 'ui']) {
      const id = id6('extrema', mode, 'six', true);
      await m6('extrema', mode, 'six', { trace: true });
      if (S.jobs[id] && !S.jobs[id].traceSum) { S.jobs[id].traceSum = traceSummary(id); save(); }
      if (S.jobs[id] && !S.jobs[id].estados) { S.jobs[id].estados = estados(id); save(); }
    }
    report6();
    // 4. barridos, solo si Toda extrema llega a 60 fps
    if (pass6(S.jobs[id6('extrema', 'ui', 'six')].res)) {
      S.limits6 = S.limits6 || {};
      for (const p of ['b', 'g', 'v']) { S.limits6[p] = await sweep('t6', p, 'C', { ...NEW, hz: 60, opt: o6('ui', 'six'), fling: 10 }, { secs: SECS }); save(); report6(); }
    } else log('barridos salteados: Toda extrema no llegó a 60 fps');
    report6();
  },
  async p6report() { report6(); },
  // ---------- quinta prueba (unas 33 corridas; 2 a 3 horas) ----------
  // 0. la verificación (se tocó SpikeFeed.h); 1. qué hay en cada cuadro (Toda extrema, Varios y Mezclada, sin y con el
  // hilo propio); 2. apagando uno por vez y todos juntos (Toda extrema y Varios); 3. dos trazas de Toda extrema
  async p5() {
    const c = await check4('t5-check');
    if (!c || c.crash || Object.values(c).some((x) => x && x.ok === false)) { log('LA VERIFICACIÓN FALLÓ: paro', JSON.stringify(c)); report5(); return; }
    for (const fd of ['extrema', 'varios', 'mezclada']) for (const mode of ['ui', 'hilo']) await m5(fd, mode);
    report5();
    for (const fd of ['extrema', 'varios']) for (const mode of ['ui', 'hilo']) {
      for (const d of [...T5OFF, T5ALL]) await m5(fd, mode, d);
      report5();
    }
    for (const mode of ['hilo', 'ui']) {
      const id = id5('extrema', mode, '', true);
      await m5('extrema', mode, '', true);
      if (S.jobs[id] && !S.jobs[id].traceSum) { S.jobs[id].traceSum = traceSummary(id); save(); }
      if (S.jobs[id] && !S.jobs[id].estados) { S.jobs[id].estados = estados(id); save(); }
    }
    report5();
  },
  async p5report() {
    for (const mode of ['hilo', 'ui']) {
      const id = id5('extrema', mode, '', true);
      if (S.jobs[id] && !S.jobs[id].traceSum) { S.jobs[id].traceSum = traceSummary(id); save(); }
      if (S.jobs[id] && !S.jobs[id].estados) { S.jobs[id].estados = estados(id); save(); }
    }
    report5();
  },
  // 0-5: la verificación, cada variante (Mezclada, Toda extrema y Varios, a 60 y a 120 Hz) y los Ejemplos; después
  // el desfase y el barrido con la mejor (la de más fps en Mezclada y Toda extrema a 60 Hz)
  async p4b() {
    const c = await check4('b-check');
    if (!c || c.crash || Object.values(c).some((x) => x && x.ok === false)) { log('LA VERIFICACIÓN FALLÓ: paro', JSON.stringify(c)); reportB(); return; }
    for (const hz of [60, 120]) for (const f of ['mezclada', 'extrema', 'varios']) { for (const [n] of IMPROV4B) await m4b(f, hz, n); reportB(); }
    S.bestB = bestB(); save();
    log('mejor variante:', S.bestB);
    for (const hz of [60, 120]) for (const n of ['base4', S.bestB]) await m4b('samples', hz, n);
    for (const hz of [60, 120]) for (const n of ['low', 'thread']) await m4b('mezclada', hz, n, ',mark');
    reportB();
    const o = IMPROV4B.find((x) => x[0] === S.bestB)[1];
    for (const p of ['b', 'g', 'v']) await sweep('b', p, 'C', { ...NEW, opt: o, fling: 10 }, { secs: SECS });
    // salteado a pedido: for (const p of ['b', 'g', 'v']) await sweep('b-120', p, 'C', { ...NEW, hz: 120, opt: o, fling: 10 }, { target: 120, secs: SECS });
    reportB();
  },
  async p4breport() { reportB(); },
  // ---------- prueba rápida (unos 30 minutos, 14 corridas) ----------
  async p4q() {
    // 0. la cuenta en C++ y el reordenamiento: si falla, los números no valdrían
    const c = await check4('q-check');
    const bad = !c || c.crash || Object.values(c).some((x) => x && x.ok === false);
    if (bad) { log('LA VERIFICACIÓN FALLÓ: paro', JSON.stringify(c)); quickReport(); return; }
    // 1. cuánto bajó cada cosa, en los dos casos más lejos del criterio
    for (const [f, hz] of [['extrema', 60], ['mezclada', 120]]) for (const n of ['base4', 'inc', 'all4']) await mq(f, hz, n);
    // 2. qué parte del cuadro: sacando una cosa por vez
    for (const d of QDBG) await mq('extrema', 60, 'all4', d);
    // 3. trazas (atrace y Perfetto, 10 s cada una, durante el scroll)
    for (const [f, hz] of [['extrema', 60], ['mezclada', 120]]) {
      const id = `q-${f}-${hz}-all4-traza`;
      await mq(f, hz, 'all4', '', true);
      if (S.jobs[id] && !S.jobs[id].traceSum) { S.jobs[id].traceSum = traceSummary(id); save(); }
    }
    quickReport();
  },
  async p4qreport() { for (const id of QTRACES) if (S.jobs[id] && !S.jobs[id].traceSum) { S.jobs[id].traceSum = traceSummary(id); save(); } quickReport(); },
  // ---------- cuarta prueba ----------
  // 0. Que la cuenta en C++ dé lo mismo que la de JS y que reordenar no cambie la imagen
  async p4check() {
    await check4('p4-check');
  },
  // 1-5. Cada parte, en el orden del documento, en Mezclada, Toda extrema y Varios a la vez, a 60 y a 120 Hz; más los
  //      Ejemplos (el criterio de 120 Hz) sin y con todas
  async p4() {
    for (const hz of [60, 120]) for (const f of ['mezclada', 'extrema', 'varios']) for (const [n] of IMPROV4) await m4(f, hz, n);
    for (const hz of [60, 120]) for (const n of ['base4', 'all4']) await m4('samples', hz, n);
  },
  // El desfase entre lo dibujado y las vistas: con la marca dibujada y la vista pegada a cada post (para una grabación
  // de la pantalla), sin y con el hilo propio
  async p4mark() {
    for (const hz of [60, 120]) for (const n of ['inc', 'all4']) await m4('mezclada', hz, n, ',mark');
  },
  // Barrido con todas las partes: los nuevos límites de 60 y 120 fps y de colapso
  async p4sweep() {
    for (const p of ['b', 'g', 'v']) await sweep('p4', p, 'C', { ...NEW, opt: ALL4, fling: 10 }, { secs: SECS });
    for (const p of ['b', 'g', 'v']) await sweep('p4-120', p, 'C', { ...NEW, hz: 120, opt: ALL4, fling: 10 }, { target: 120, secs: SECS });
  },
  async p4auto() {
    await PHASES.p4check();
    await PHASES.p4();
    await PHASES.p4mark();
    await PHASES.p4sweep();
  },
  // ---------- tercera prueba ----------
  // 2. Cada mejora por separado, a 60 y 120 Hz, en Mezclada, Toda extrema y Varios a la vez (más Ejemplos a 120 Hz).
  //    Primero lo que más dice (sin mejoras, todas y todas con resolución dinámica), después cada una.
  async p2() {
    for (const [f, hz] of [['mezclada', 60], ['extrema', 60], ['mezclada', 120], ['samples', 120], ['varios', 60], ['extrema', 120], ['varios', 120]]) {
      for (const n of ['base', 'all', 'stage', 'dyn', 'dynst']) await m2(f, hz, n);
    }
    for (const [f, hz] of [['varios', 120], ['extrema', 120], ['mezclada', 120], ['extrema', 60], ['varios', 60]]) for (const n of ['bs-ub4', 'bs-ub8', 'allst-ub4']) await m2(f, hz, n);
    const BS = ['buildst', 'bs-low', 'bs-mesh', 'bs-merge', 'bs-shader', 'bs-ub4', 'bs-ub8', 'allst-ub4'];
    for (const hz of [60, 120]) for (const f of ['mezclada', 'extrema', 'varios']) for (const n of BS) await m2(f, hz, n);
    for (const hz of [60, 120]) for (const f of ['mezclada', 'extrema', 'varios']) for (const [n] of IMPROV) if (!BS.includes(n)) await m2(f, hz, n);
    for (const n of ['base', 'all']) await m2('samples', 60, n);
  },
  // 3. Barrido con todas las mejoras (a 60 Hz)
  async p3() {
    for (const p of ['b', 'g', 'v']) await sweep('p3', p, 'C', { ...NEW, opt: 'all', fling: 10 }, { secs: SECS });
  },
  // 3 bis. El mismo barrido con stage (la subida sin frenar el hilo de UI) y 4 ms por cuadro para subir
  async p3st() {
    for (const p of ['b', 'g', 'v']) await sweep('p3st', p, 'C', { ...NEW, opt: 'all,stage,ub4', fling: 10 }, { secs: SECS });
  },
  // (b38 se fue al fondo en p3st: Android pasó la app a segundo plano; se repite con los de arriba)
  async p3stb() {
    for (const n of [38, 40, 44]) await measure(`p3st-b${n}r`, `b${n}`, 'C', SECS, { ...NEW, opt: 'all,stage,ub4', fling: 10 });
  },
  // 1 (corta). La segunda prueba con la app de entonces: A, B y C en las cuatro feeds
  async p1lite() {
    for (const f of ['samples', 'mezclada', 'extrema', 'varios']) for (const v of ['A', 'B', 'C']) await measure(`p1-${f}-${v}`, f, v, SECS, { ...OLD, fling: 10 });
  },
  async auto() {
    await PHASES.p2();
    await PHASES.p1lite();
    await PHASES.p3();
    await PHASES.p1();
  },
  // 1. La segunda prueba sin el error (el cuadro se graba una vez), con la app de la segunda prueba: serie A/B/C,
  //    topes, diagnósticos y los tres barridos con bisección, más la GPU contra la CPU en cada límite.
  async p1() {
    for (const f of ['samples', 'mezclada', 'extrema', 'varios']) for (const v of ['A', 'B', 'C']) await measure(`p1-${f}-${v}`, f, v, 60, OLD);
    for (const c of [32, 64]) for (const f of ['mezclada', 'extrema', 'varios']) await measure(`p1-${f}-C-cap${c}`, f, 'C', 60, { ...OLD, cap: c });
    for (const d of ['tiny', 'nofondo', 'noposts', 'nomorph', 'focuslayer', 'tworec']) await measure(`p1-mezclada-C-${d}`, 'mezclada', 'C', 30, { ...OLD, dbg: d });
    for (const d of ['tiny', 'nofondo', 'noposts']) await measure(`p1-extrema-C-${d}`, 'extrema', 'C', 30, { ...OLD, dbg: d });
    const lim = {};
    for (const p of ['b', 'g', 'v']) lim[p] = await sweep('p1', p, 'C', OLD, { extra: p !== 'v' });
    for (const p of ['b', 'g', 'v']) {
      for (const n of [lim[p].ok[1], lim[p].collapse && lim[p].collapse[1]].filter(Boolean)) {
        await measure(`p1-lim-${p}${n}`, `${p}${n}`, 'C', 30, OLD);
        await measure(`p1-lim-${p}${n}-tiny`, `${p}${n}`, 'C', 30, { ...OLD, dbg: 'tiny' });
      }
    }
  },
};

const phase = PHASE;
log(`=== fase ${phase} ===`);
process.on('uncaughtException', (e) => { log('ERROR', e.stack || e); });
if (!/report$|juicio$/.test(phase)) await ensureDevice(); // (las que solo leen lo medido no necesitan el celular)
await PHASES[phase]();
log(`=== fin de ${phase} ===`);
process.exit(0);
