// Decimoctava prueba: el banco. La misma escena quieta con varias variantes intercaladas (SpikeVk18.h), en 8 lugares de cada
// feed, y la diferencia de cada variante contra la base con su intervalo del 95 %.
//   node tools/t18/banco.mjs <feeds> v=base,j:juego,x:1 [ks=…] [n=40] [saca=8] [rondas=3] [vivo=1] [half=0] [base=…] [hz=120] [guarda=archivo] [que=banco|mapa|codigo]
// El celular lo usa uno por vez (tmp/t18/celular.lock). La app queda abierta: con la misma feed, el atlas no se arma de nuevo.
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, openSync, closeSync, unlinkSync, mkdirSync } from 'node:fs';
const ADB = 'C:/Android/sdk/platform-tools/adb.exe', PKG = 'com.soulnet.spike3', TEL = `/sdcard/Android/data/${PKG}/files`, LOCK = 'C:/sn/tmp/t18/celular.lock';
const sh = (c, o = {}) => execFileSync(ADB, ['shell', c], { encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true, ...o });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// lo adoptado al empezar la prueba, con vlhalf (la base de 120 Hz)
export const BASE = 'vhue,vlow,vcardc,vsmall,vlaymesh,vwarm,vlowm,vscr,vin,armlote,vplaca,vlfit,vmesh250,vfondoc,vpasos,vquieto,merge,prepguarda,prepantes,prepcpp,vlhalf';
// 8 lugares por feed: 3 posts en el centro, 2 entre dos y 3 a mitad de la transformación
export const LUGARES = { extrema: 'p2,m50@4500,q5,p7,m35@11500,q9,p11,m60@18500', varios: 'p3,m50@2400,q8,p14,m35@6000,q20,p26,m60@9600', mezclada: 'p2,m50@3300,q5,p7,m35@7900,q9,p11,m60@14800', samples: 'p0,m50@1500,q1,p2,m35@3500,q3,p4,m60@5500,q4,p5,q5', recortes: 'p0,q0,p1,q2,p3,q4,p5,q6,p7,q8,p9,q10' };
const med = (x) => { const s = [...x].sort((a, b) => a - b), n = s.length; return n ? (n & 1 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
const mean = (x) => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length);
export async function tomar() {
  const t0 = Date.now();
  for (;;) {
    try { const f = openSync(LOCK, 'wx'); writeFileSync(f, String(process.pid)); closeSync(f); return; } catch { /* lo tiene otro */ }
    // (el de un proceso que ya no existe, porque lo cortaron, no vale)
    let p = 0;
    try { p = +readFileSync(LOCK, 'utf8'); } catch { /* */ }
    let vive = p > 0;
    if (vive) try { process.kill(p, 0); } catch { vive = false; }
    if (!vive && Date.now() - t0 > 3000) { try { unlinkSync(LOCK); } catch { /* */ } continue; }
    if (Date.now() - t0 > 900e3) throw new Error('el celular está ocupado');
    await wait(1000);
  }
}
export const soltar = () => { try { unlinkSync(LOCK); } catch { /* */ } };
// (el atlas en una sola textura, X_PLANO, se decide al abrir la app: adentro del banco va su copia, X_R8. Con X_PLANO en una
// variante, sus cuadros salen por el camino viejo)
export const copia = (s) => s.replace(/\bx:(\d+)/g, (_, n) => { const b = BigInt(n); return `x:${b & 2048n ? (b & ~2048n) | 64n : b}`; });
export async function pedir(feed, pide0, o = {}) {
  const pide = copia(pide0);
  const id = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`, out = `${TEL}/banco18.json`;
  const q = { id, feed, ks: o.ks || LUGARES[feed], pide, base: o.base || BASE, hz: o.hz || 120, out, ...(o.dbg ? { dbg: o.dbg } : {}) };
  const url = 'soulnetspike3://banco?' + Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  sh(`rm -f ${out}; am start -a android.intent.action.VIEW -d '${url}' ${PKG}`);
  const lim = Date.now() + (o.limite || 580) * 1000;
  for (;;) {
    await wait(700);
    let t = '';
    try { t = sh(`cat ${out} 2>/dev/null || pidof ${PKG} || echo CERRADA`); } catch { /* */ }
    if (t.startsWith('{')) { try { const r = JSON.parse(t); if (r.id === id && r.fin) return r; } catch { /* todavía se escribe */ } }
    if (/CERRADA/.test(t)) throw new Error('la app se cerró');
    if (Date.now() > lim) throw new Error('sin respuesta del banco');
  }
}
// por variante y columna: la diferencia de cada bloque doble con las dos bases que lo rodean; el promedio de los lugares, con
// el error de cada uno
export function cuentas(res) {
  const cols = ['gpu', 'suave', 'baja', 'capas', 'principal', 'periodo', 'cpu'], V = res.lugares[0].r[0].vars, o = { base: {}, vars: {} };
  const lug = res.lugares.map((l) => l.r.filter((x) => x.bloques));
  cols.forEach((c, ci) => {
    o.base[c] = mean(lug.map((R) => med(R.flatMap((r) => r.bloques.filter((b) => b[0] === 0).map((b) => b[1 + ci])))));
    V.slice(1).forEach((v, vi) => {
      const porLugar = lug.map((R) => {
        const d = [];
        for (const r of R) for (let k = 1; k + 2 < r.bloques.length; k++) {
          const B = r.bloques;
          if (B[k][0] === vi + 1 && B[k + 1][0] === vi + 1 && B[k - 1][0] === 0 && B[k + 2][0] === 0) d.push((B[k][1 + ci] + B[k + 1][1 + ci] - B[k - 1][1 + ci] - B[k + 2][1 + ci]) / 2);
        }
        const m = mean(d), s2 = d.length > 1 ? d.reduce((a, x) => a + (x - m) ** 2, 0) / (d.length - 1) / d.length : NaN;
        return { m, s2 };
      });
      const m = mean(porLugar.map((x) => x.m)), e = 1.96 * Math.sqrt(porLugar.reduce((a, x) => a + (x.s2 || 0), 0)) / porLugar.length;
      (o.vars[v] = o.vars[v] || {})[c] = { d: m, e, porLugar: porLugar.map((x) => +x.m.toFixed(3)) };
    });
  });
  return o;
}
const f3 = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(3);
export function mostrar(feed, C) {
  const b = C.base;
  console.log(`\n${feed}: base ${b.gpu.toFixed(2)} ms (suave ${b.suave.toFixed(2)}, baja ${b.baja.toFixed(2)}, capas ${b.capas.toFixed(2)}, principal ${b.principal.toFixed(2)}), período ${b.periodo.toFixed(2)}, CPU ${b.cpu.toFixed(2)}`);
  for (const [v, x] of Object.entries(C.vars)) console.log(`  ${v.padEnd(26)} GPU ${f3(x.gpu.d)} ± ${x.gpu.e.toFixed(3)}  período ${f3(x.periodo.d)} ± ${x.periodo.e.toFixed(3)}  capas ${f3(x.capas.d)}  principal ${f3(x.principal.d)}  baja ${f3(x.baja.d)}  suave ${f3(x.suave.d)}  CPU ${f3(x.cpu.d)} | ${x.gpu.porLugar.map(f3).join(' ')}`);
}
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/t18/banco.mjs')) {
  const [feeds, ...kv] = process.argv.slice(2), a = Object.fromEntries(kv.map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]));
  await tomar();
  try {
    const todo = {};
    for (const f of feeds.split(',')) {
      const que = a.que || 'banco';
      const pide = [`que=${que}`, ...['v', 'n', 'saca', 'rondas', 'vivo', 'j'].filter((k) => a[k] != null).map((k) => `${k}=${a[k]}`)].join(';');
      const t0 = Date.now(), r = await pedir(f, pide, { ks: a.ks, base: a.base ? (a.base.startsWith('+') ? `${BASE},${a.base.slice(1)}` : a.base) : (a.half === '0' ? BASE.replace(',vlhalf', '') : BASE), hz: a.hz, dbg: a.dbg });
      const mal = r.lugares.filter((l) => !l.settled.ok || l.r.some((x) => !x.ok));
      if (mal.length) process.exitCode = 1;
      if (mal.length) console.log('!!', JSON.stringify(mal.map((l) => [l.at, l.settled.ok, l.r.map((x) => x.err)])));
      todo[f] = r;
      if (que === 'banco' && r.lugares[0].r[0].vars) { r.cuentas = cuentas(r); mostrar(f, r.cuentas); } else console.log(f, que, r.lugares.length, 'lugares');
      console.log(`  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
    if (a.guarda) { mkdirSync('C:/sn/apps/mobile/results/t18', { recursive: true }); writeFileSync(`C:/sn/apps/mobile/results/t18/${a.guarda}.json`, JSON.stringify(todo)); }
  } finally { soltar(); }
}
