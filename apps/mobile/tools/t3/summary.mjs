// Resumen de la tercera prueba (results/t3/state.json) en tablas de Markdown.
// Marca las corridas en las que los posts casi no llegaron al atlas (relleno del Fondo desde el atlas < 6 pantallas por cuadro en
// feeds pesadas): ahí el cuadro es sobre todo el Fondo en vivo y no mide la mejora.
import { readFileSync } from 'node:fs';

const S = JSON.parse(readFileSync(new URL('../../results/t3/state.json', import.meta.url), 'utf8'));
const rows = [];
for (const [id, j] of Object.entries(S.jobs)) {
  if (j.status !== 'done' || !j.res) continue;
  const m = id.match(/^(p\d)-([a-z]+)-(\d+)-(.+)$/);
  if (!m) continue;
  rows.push({ ...j.res, realHz: j.res.hz, id, phase: m[1], feed: m[2], hz: +m[3], opt: m[4] });
}

const heavy = (r) => r.feed === 'extrema' || r.feed === 'varios';
const valid = (r) => !(heavy(r) && r.fill && r.fill[0] < 6);
const f = (x, d = 1) => (x == null ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
const out = [];
for (const hz of [60, 120]) {
  for (const feed of ['samples', 'mezclada', 'extrema', 'varios']) {
    const rs = rows.filter((r) => r.phase === 'p2' && r.hz === hz && r.feed === feed);
    if (!rs.length) continue;
    out.push(`\n### ${feed} a ${hz} Hz\n`);
    out.push('| Corrida | fps | Perdidos | GPU med (p95) | GPU baja | Graba | Reproduce (CPU) | Relleno Fondo / posts | Perdidos al subir | Sin borrador | Borrador / completo | Atlas |');
    out.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const r of rs) {
      if (r.crash) { out.push(`| ${r.opt} | se cerró | | | | | | | | | | |`); continue; }
      const p95 = r.gpu && r.gpu[1] > 1000 ? '(descartado)' : r.gpu ? `(${f(r.gpu[1])})` : '';
      out.push(`| ${r.opt} | ${f(r.ui)} | ${f(r.drop)}% | ${r.gpu ? f(r.gpu[0], 2) : '—'} ${p95} | ${f(r.gpuLow, 2)} | ${f(r.rec, 2)} | ${f(r.cpuRender, 2)} | ${r.fill ? `${f(r.fill[0])} / ${f(r.fill[1])}` : '—'} | ${f(r.upLost, 0)} | ${f(r.nodraft, 0)} | ${f(r.draft, 0)} / ${f(r.full, 0)} ms | ${valid(r) ? 'sí' : '**no**'} |`);
    }
  }
}
const others = rows.filter((r) => r.phase !== 'p2');
if (others.length) {
  out.push('\n### Otras\n');
  out.push('| Corrida | fps | Perdidos | GPU med | Graba | Reproduce |');
  out.push('|---|---|---|---|---|---|');
  for (const r of others) out.push(`| ${r.id} | ${r.crash ? 'se cerró' : f(r.ui)} | ${f(r.drop)}% | ${r.gpu ? f(r.gpu[0], 2) : '—'} | ${f(r.rec, 2)} | ${f(r.cpuRender, 2)} |`);
}
console.log(out.join('\n'));
