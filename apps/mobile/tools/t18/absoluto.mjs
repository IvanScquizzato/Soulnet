// Los tiempos absolutos (mediana por lugar) de cada variante, de uno o más archivos del banco. absoluto.mjs <archivo sin .json>… [col=1|7]
import fs from 'node:fs';
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const A = process.argv.slice(2).filter((x) => !x.includes('='));
const T = {};
for (const n of A) {
  const j = JSON.parse(fs.readFileSync(new URL('../../results/t18/' + n + '.json', import.meta.url), 'utf8'));
  for (const [f, X] of Object.entries(j)) for (const l of X.lugares) for (const r of l.r) {
    if (n === A[0] && l === X.lugares[0] && r === l.r[0]) console.log('columnas:', r.col.join(' '));
    for (const b of r.bloques) (((T[f] ??= {})[n + ' ' + r.vars[b[0]]] ??= {})[l.at] ??= []).push(b);
  }
}
for (const f of Object.keys(T)) {
  for (const c of [1, 7]) {
    console.log(f, c === 1 ? 'GPU' : 'CPU');
    for (const v of Object.keys(T[f])) {
      const m = Object.values(T[f][v]).map((bs) => med(bs.map((b) => b[c])));
      console.log('  ' + v.padEnd(38), (m.reduce((a, b) => a + b, 0) / m.length).toFixed(3), '|', m.map((x) => x.toFixed(2)).join(' '));
    }
  }
}
