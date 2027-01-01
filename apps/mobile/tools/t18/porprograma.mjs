// Decimoctava prueba: cuánto tarda cada programa: el cuadro con los píxeles de ese programa apagados, contra el entero.
//   node tools/t18/porprograma.mjs <feed> <mapa.json (de mapa.py)> <guarda> [n=24] [ks=…]
import { readFileSync, writeFileSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { pedir, cuentas, BASE } from './banco.mjs';
const [feed, mapa, guarda, ...kv] = process.argv.slice(2), a = Object.fromEntries(kv.map((x) => x.split('=')));
const M = JSON.parse(readFileSync(mapa, 'utf8'))[feed], LOCK = 'C:/sn/tmp/t18/celular.lock';
// (un programa es el mismo con y sin profundidad: clases 0 y 4)
const G = new Map();
for (const [pas, L] of Object.entries(M)) for (const x of L) {
  const c = x.k % 16, g = `${pas === 'principal' ? 'principal' : c === 3 ? 'suave' : 'aparte'}|${(x.k - c) / 16}`;
  const z = G.get(g) || { nombre: x.nombre, pas, ks: new Set(), fs: 0 };
  z.fs += x.fs; if (z.pas !== pas) z.pas += '+' + pas; z.ks.add(x.k); if (pas === 'principal') { z.ks.add(x.k - c); z.ks.add(x.k - c + 4); }
  G.set(g, z);
}
const L = [...G.values()].sort((p, q) => q.fs - p.fs);
const J = a.j, X = a.x ? `x:${a.x}+` : '', apaga = (x) => (J ? `${X}j:${J}!${x}` : `j:nada@${x}`), NADA = J ? `${X}j:${J}!0` : 'j:nada';
const v = ['base', ...L.map((x) => apaga([...x.ks].join('_'))), NADA].join(',');
for (;;) { try { closeSync(openSync(LOCK, 'wx')); break; } catch { await new Promise((r) => setTimeout(r, 400)); } }
try {
  const r = await pedir(feed, `que=banco;v=${v};n=${a.n || 24};saca=6;rondas=1`, { ks: a.ks, base: J ? `${BASE},x18-${a.x},j18-${J}` : BASE, limite: 900 });
  const C = cuentas(r), ids = Object.keys(C.vars), sal = L.map((x, i) => ({ nombre: x.nombre, pas: x.pas, fs: x.fs, ms: -C.vars[ids[i]].gpu.d, capas: -C.vars[ids[i]].capas.d, principal: -C.vars[ids[i]].principal.d, baja: -C.vars[ids[i]].baja.d }));
  const t = C.vars[NADA].gpu.d;
  console.log(`${feed}: base ${C.base.gpu.toFixed(2)} ms; todos los píxeles ${(-t).toFixed(2)} ms; la suma de los programas ${sal.reduce((q, x) => q + x.ms, 0).toFixed(2)}`);
  for (const x of sal.sort((p, q) => q.ms - p.ms)) console.log(`  ${x.pas.padEnd(14)} ${x.nombre.padEnd(42)} ${x.ms.toFixed(3)} ms`);
  writeFileSync(`C:/sn/apps/mobile/results/t18/${guarda}.json`, JSON.stringify({ base: C.base, todo: -t, sal, r }));
} finally { try { unlinkSync(LOCK); } catch { /* */ } }
