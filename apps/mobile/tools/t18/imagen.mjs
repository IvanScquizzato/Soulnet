// Decimoctava prueba: la verificación de la imagen de cada cambio (que=imagen, SpikeVk18Img.h). En 8 lugares de cada feed y a
// varias horas, con el mismo atlas armado, cada variante contra la base (la base también contra sí misma: tiene que dar 0).
//   (mov=8,6.67,0.00833: en movimiento, esos cuadros seguidos deslizando, comparados de a uno; entera=1: sin vlhalf)
//   (contra=<variante>: con qué se compara, si no es la base. Con vlhalf en movimiento, dbg:134217728 en las dos deja fijo el
//   turno de cada capa: si no, cada una pinta otras en cada cuadro)
//   node tools/t18/imagen.mjs <feeds|todas> v=x:64+j:r8,x:256 [dt=0,1.3,2.9] [ks=…] [ref=nombre] [png=1] [base=+…] [guarda=archivo]
// Criterio (el del atlas en mosaicos): como mucho el 0,1 % de los píxeles con más de 1 nivel y 10 píxeles con más de 3.
import { pedir, BASE, LUGARES, tomar, soltar } from './banco.mjs';
import { writeFileSync } from 'node:fs';
const [feeds, ...kv] = process.argv.slice(2), a = Object.fromEntries(kv.map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]));
export const TODAS = ['extrema', 'varios', 'mezclada', 'samples', 'capas', 'recortes'];
const L = { ...LUGARES, capas: 'p0,p2,q3,p4,p6,q7,p8,p10' };
await tomar();
let mal = 0;
try {
  const todo = {};
  for (const f of feeds === 'todas' ? TODAS : feeds.split(',')) {
    const t0 = Date.now(), ks = a.ks || L[f];
    const pide = ['que=imagen', `v=${a.contra || 'base'},${a.v || ''}`, `dt=${a.dt || '0,1.3,2.9'}`, ...(a.ref ? [`ref=${a.ref}-${f}-@`] : []), ...(a.png ? [`png=${f}-@`] : []), ...(a.mov ? [`mov=${a.mov}`] : []), ...(a.contra ? [`contra=${a.contra}`] : [])].join(';');
    const B = a.entera ? BASE.split(',').filter((x) => x !== 'vlhalf').join(',') : BASE;
    const r = await pedir(f, pide, { ks, base: a.base ? (a.base.startsWith('+') ? `${B},${a.base.slice(1)}` : a.base) : B });
    todo[f] = r;
    const V = r.lugares[0].r[0].vars || [], px = r.lugares[0].r[0].w * r.lugares[0].r[0].h;
    const err = r.lugares.flatMap((l) => l.r.filter((x) => !x.ok).map((x) => `${l.at}: ${x.err}`));
    if (err.length || r.lugares.some((l) => !l.settled.ok)) { mal++; console.log(`!! ${f}`, [...new Set(err)].join(' | ').slice(0, 400), r.lugares.filter((l) => !l.settled.ok).map((l) => l.at).join(',')); }
    for (let v = a.ref ? -1 : 0; v < V.length; v++) {
      const F = r.lugares.flatMap((l) => l.r.flatMap((x) => (x.filas || []).filter((q) => q[0] === v).map((q) => ({ at: l.at, k: q[1], n1: q[2], n2: q[3], n4: q[4], n9: q[5], max: q[6], suma: q[7], caja: q.slice(8, 12), fig: q.slice(12) }))));
      if (!F.length) continue;
      const peor = (g) => Math.max(...F.map(g)), falla = F.filter((x) => x.n2 / px > 0.001 || x.n4 > 10);
      if (falla.length || (v === 0 && peor((x) => x.n2))) mal++;
      console.log(`${f.padEnd(9)} ${(v < 0 ? 'ref' : V[v]).padEnd(28)} ${falla.length ? 'NO ' : 'ok '} ${F.length} fotos: distintos ${(100 * peor((x) => x.n1) / px).toFixed(3)} %, >1 ${peor((x) => x.n2)} px, >3 ${peor((x) => x.n4)} px, >8 ${peor((x) => x.n9)} px, máx ${peor((x) => x.max)}${falla.length ? `  | ${falla.slice(0, 4).map((x) => `${x.at}/${x.k}: >1 ${x.n2} >3 ${x.n4} caja ${x.caja.join(',')}`).join('; ')}` : ''}`);
    }
    console.log(`  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  if (a.guarda) writeFileSync(`C:/sn/apps/mobile/results/t18/${a.guarda}.json`, JSON.stringify(todo));
} finally { soltar(); }
console.log(mal ? `FALLA (${mal})` : 'PASA');
process.exitCode = mal ? 1 : 0;
