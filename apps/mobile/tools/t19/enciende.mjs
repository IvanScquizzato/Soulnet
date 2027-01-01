// vlmov: el cuadro en que se enciende y el que se apaga ("Los cuadros que quedan al deslizar rápido", en docs/tecnologia.md).
// En cada lugar, 8 cuadros seguidos deslizando rápido, con vlmov encendida del 3 al 6. Los de antes y los de después tienen que
// ser los de sin vlhalf, y también el 3, que pinta todo; los del 4 al 6, los de vlhalf siempre encendida, que copian las mismas
// capas. (vkDbg 2^27 deja fijo el turno de cada capa.) El criterio, el del atlas en mosaicos (tools/t18/imagen.mjs).
//   node tools/t19/enciende.mjs [feeds|todas] [dy=14] [x=<bits>] [png=1]
import { pedir, BASE, LUGARES, tomar, soltar } from '../t18/banco.mjs';
const A = process.argv.slice(2), a = Object.fromEntries(A.filter((x) => x.includes('=')).map((x) => x.split('=')));
const f0 = A.find((x) => !x.includes('=')) || 'todas', feeds = f0 === 'todas' ? ['extrema', 'varios', 'mezclada', 'samples', 'capas'] : f0.split(',');
const L = { ...LUGARES, capas: 'p0,p2,q3,p4,p6,q7,p8,p10' };
const X = `x:${a.x || '4029904595143168'}+j:fp+dbg:134217728`, B = `${BASE.replace(',vlhalf', '')},x18-1048576`;
let mal = 0;
await tomar();
try {
  for (const f of feeds) for (const dy of (a.dy || '14,-14').split(',')) {
    const R = {};
    for (const [que, half] of [['sin', 0], ['con', 1]]) {
      const C = `${X}+half:${half}`;
      R[que] = await pedir(f, [`que=imagen`, `v=${C},${X}+half:0+des:3-6`, 'dt=0,1.3', `mov=8,${dy},0.00833`, `contra=${C}`, ...(a.png ? [`png=${f}-${que}-@`] : [])].join(';'), { ks: L[f], base: B });
    }
    const px = R.sin.lugares[0].r[0].w * R.sin.lugares[0].r[0].h, tot = { sin: [0, 0, 0, 0], con: [0, 0, 0, 0] }, F = [];
    let turnos = 0, ruido = 0, copian = 0;
    for (const que of ['sin', 'con']) for (const l of R[que].lugares) for (const r of l.r) {
      if (!r.ok || !l.settled.ok) F.push(`${l.at}: ${r.err || 'sin armar'}`);
      for (const q of r.filas || []) {
        const k = q[1] % 100, mio = que === 'con' ? k >= 4 && k <= 6 : k <= 3 || k >= 7;
        // (que se encienda de verdad: en esos cuadros, distinta de sin vlhalf)
        if (que === 'sin' && q[0] === 1 && k >= 4 && k <= 6 && q[16] > 0) copian++;
        if (!mio) continue;
        // (v 0 es la referencia contra ella misma: el ruido de la GPU, unas decenas de píxeles con 1 o 2 niveles)
        const no = q[3] / px > 0.001 || q[4] > 10;
        if (q[0] === 0) ruido = Math.max(ruido, q[3]);
        if (q[0] === 1) { const t = tot[que]; t[0]++; t[1] = Math.max(t[1], q[3]); t[2] = Math.max(t[2], q[4]); t[3] = Math.max(t[3], q[6]); if (que === 'con') turnos += q[16]; }
        if (no) F.push(`${que} ${l.at}/${q[1]} v${q[0]}: >1 ${q[3]}, >3 ${q[4]}`);
      }
    }
    // (si con vlhalf siempre encendida se copian capas y con vlmov no, son capas en otro turno; los Ejemplos no tienen ninguna que copiar)
    if (turnos) F.push(`encendida, ${turnos} capas en otro turno`);
    if (!tot.sin[0] || !tot.con[0]) F.push('sin fotos');
    if (F.length) mal++;
    const t = (x) => `${x[0]} fotos, >1 ${x[1]} px, >3 ${x[2]} px, máx ${x[3]}`;
    console.log(`${F.length ? 'FALLA' : 'pasa '} ${f} dy ${dy} | apagada y al cambiar: ${t(tot.sin)} | encendida: ${t(tot.con)}, capas en otro turno ${turnos}, cuadros con capas copiadas ${copian}${copian ? '' : ' (no hay ninguna que copiar)'} | ruido de la referencia ${ruido} px${F.length ? `\n      ${F.slice(0, 6).join('; ')}` : ''}`);
  }
} finally { soltar(); }
console.log(mal ? `FALLA (${mal})` : 'PASA');
process.exitCode = mal ? 1 : 0;
