// Decimoctava prueba: la imagen del camino REAL. imagen.mjs compara dentro de la misma apertura de la app, con una copia del
// atlas en una sola textura; la app de verdad arma el atlas así desde el principio (X_PLANO). Por eso acá la feed se abre dos
// veces: con las opciones de siempre, para guardar la base, y con las del camino real, para compararla con lo guardado, en los
// mismos lugares y a las mismas horas. Un cuadro que vuelva al camino viejo también hace fallar la verificación.
//   node tools/t18/real.mjs <feeds|todas> <x18>[,j18-fp] [ks=…] [dt=…] [png=1]
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ADB = 'C:/Android/sdk/platform-tools/adb.exe', PKG = 'com.soulnet.spike3', TEL = `/sdcard/Android/data/${PKG}/files/img18`;
const TODAS = ['extrema', 'varios', 'mezclada', 'samples', 'capas', 'recortes'];
// (otras feeds, con contenido que las de la prueba no tienen: cajas partidas y giradas, lo que se junta, ventanas, fotos y los barridos)
const KS = { uniones: 'p1,q4,p8', juntos: 'p2,q7,p12', ventanas: 'p1,q6,p10', imgs: 'p0,p1', b320: 'p2,q6', b160: 'p3,q9', g80: 'p2,q7', v80: 'p4,q9', vg40: 'p5,q11' };
const [feeds, var18, ...kv] = process.argv.slice(2), a = Object.fromEntries(kv.map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]));
const sh = (...c) => spawnSync(ADB, ['shell', ...c], { encoding: 'utf8', windowsHide: true });
const cierra = () => { sh('am', 'force-stop', PKG); spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},800)']); };
const corre = (...c) => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./imagen.mjs', import.meta.url)), ...c], { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 });
  return { ok: r.status === 0, t: `${r.stdout || ''}${r.stderr || ''}`.split(/\r?\n/).filter((l) => l.trim() && !/^(PASA|FALLA)|Warning/.test(l)) };
};
const V = `x18-${String(var18).replace(/^x18-/, '').split(',')[0]},${String(var18).split(',')[1] || 'j18-fp'}`;
let mal = 0;
for (const f of feeds === 'todas' ? TODAS : feeds === 'otras' ? Object.keys(KS) : feeds.split(',')) {
  const R = `real-${f}-${process.pid}`, k = a.ks || KS[f], x = [...(k ? [`ks=${k}`] : []), ...(a.dt ? [`dt=${a.dt}`] : [])];
  cierra();
  const g = corre(f, 'v=', `ref=${R}`, ...x);
  cierra();
  const c = corre(f, 'v=', `ref=${R}`, `base=+${V}`, ...(a.png ? ['png=1'] : []), ...x);
  cierra();
  sh(`rm -f ${TEL}/${R}-*`);
  const l = c.t.filter((y) => /\bref\b|!!/.test(y)), ok = g.ok && c.ok && l.some((y) => / ref +ok /.test(y));
  if (!ok) mal++;
  console.log(`${ok ? 'pasa ' : 'FALLA'} ${(l.length ? l : [...g.t, ...c.t]).join('\n      ').slice(0, 700)}`);
}
console.log(mal ? `CAMINO REAL: FALLA (${mal})` : 'CAMINO REAL: PASA');
process.exitCode = mal ? 1 : 0;
