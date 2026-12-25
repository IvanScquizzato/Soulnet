// Arma las tablas (markdown) y los gráficos de fps y memoria según la cantidad de elementos (SVG) a partir de results/*.json.
//   node tools/report.mjs results/app-....json [results/web-....json] > results/report.md
// Las corridas con TAG o cap distinto se distinguen por el nombre del archivo (columna "Corrida").
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const files = process.argv.slice(2);
const app = [];
const web = [];
for (const f of files) {
  const j = JSON.parse(readFileSync(f, 'utf8'));
  const cap = /-cap(\d+)/.exec(f);
  for (const r of j.results) {
    if (r.ev === 'result') { if (cap && !r.capRun) r.capRun = +cap[1]; app.push(r); } else web.push(r);
  }
}
const NAMES = { samples: 'Ejemplos', mezclada: 'Mezclada', extrema: 'Toda extrema', varios: 'Varios a la vez' };
const name = (f) => NAMES[f] || (/^b(\d+)$/.test(f) ? `Barrido ${f.slice(1)}` : /^g(\d+)$/.test(f) ? `Grandes ${f.slice(1)}` : /^v(\d+)$/.test(f) ? `Varios ${f.slice(1)}` : /^vg(\d+)$/.test(f) ? `Varios grandes ${f.slice(1)}` : f);
const n = (x, d = 1) => (x == null ? '—' : (+x).toFixed(d));
const thr = (sys) => (sys && sys.threads ? sys.threads.slice(0, 3).map((t) => `${t.n} ${t.avg}%`).join(', ') : '—');
const capOf = (r) => (r.mode === 'C' ? ` (${(r.scroll && r.scroll.atlas && r.scroll.atlas.capMB) || r.capRun || 48} MB)` : '');

const out = [];
out.push('| Feed | Var. | UI fps (scroll) | Perdidos | Peor cuadro | JS fps | UI fps (lanzamientos) | Perdidos | Grabar (ms/cuadro) | Aparece (mediana / p95) | Memoria máx. (PSS / gráficos) | Hilos más ocupados (scroll) |');
out.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of app) {
  if (r.crash) { out.push(`| ${name(r.feed)} | ${r.mode}${capOf(r)} | no terminó (${r.crash}) |||||||||| |`); continue; }
  const s = r.scroll;
  const f = r.fling;
  const sys = r.sys && r.sys.scroll;
  // en C "aparece" es la espera desde que el post entra en pantalla hasta que se dibuja completo
  const ap = r.mode === 'C' && s.atlas ? `${n(s.atlas.waitMed, 0)} / ${n(s.atlas.waitP95, 0)} ms` : `${n(s.appearMed, 0)} / ${n(s.appearP95, 0)} ms`;
  out.push(`| ${name(r.feed)} | ${r.mode}${capOf(r)} | ${n(s.uiFps)} | ${n(s.droppedPct)} % | ${n(s.worstMs, 0)} ms | ${n(s.jsFps)} | ${n(f.uiFps)} | ${n(f.droppedPct)} % | ${n(s.drawMsPerFrame, 2)} | ${ap} | ${sys ? `${n(sys.pssMaxMB, 0)} / ${n(sys.gfxMaxMB, 0)} MB` : '—'} | ${thr(sys)} |`);
}

const cs = app.filter((r) => r.mode === 'C' && !r.crash && r.scroll.atlas);
if (cs.length) {
  out.push('');
  out.push('| Feed (C) | Tope | Atlas por post: cajas / empaquetado (mediana, máx.) | Páginas (máx.) | Atlas total (máx.) | Ocupación | Armado por post (mediana / p95) | Trabajo JS por post | Subida a la GPU (mediana / p95) | Entraron / esperaron | Espera (p95 / máx.) | Reducidos / soltados | Escala mín. | Llamadas / vértices por cuadro | Fondo transformándose |');
  out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of cs) {
    const a = r.scroll.atlas;
    const af = r.fling.atlas || {};
    const morph = a.morphFrames ? `${n(a.morphFps, 0)} fps, ${n(a.morphDroppedPct)} % perdidos, ${n(a.morphDrawMs, 2)} ms` : '—';
    out.push(`| ${name(r.feed)} | ${a.capMB} MB | ${n(a.boxMBMed)} / ${n(a.packedMBMed)} MB (${n(a.boxMBMax)} / ${n(a.packedMBMax)}) | ${a.pagesMax} | ${n(a.allocMBMax, 0)} MB | ${n(a.occupancy, 0)} % | ${n(a.buildMed, 0)} / ${n(a.buildP95, 0)} ms | ${n(a.busyMed, 0)} ms | ${n(a.uploadMed)} / ${n(a.uploadP95)} ms | ${a.enter + (af.enter || 0)} / ${a.waited + (af.waited || 0)} | ${n(a.waitP95, 0)} / ${n(Math.max(a.waitMax || 0, af.waitMax || 0), 0)} ms | ${a.downscaled + (af.downscaled || 0)} / ${a.evicted + (af.evicted || 0)} | ${n(Math.min(a.minScale, af.minScale == null ? 1 : af.minScale), 2)} | ${a.callsPerFrame} / ${a.vertsPerFrame} | ${morph} |`);
  }
}

if (web.length) {
  out.push('');
  out.push('| Feed (web, Chrome) | fps (scroll) | Perdidos | Peor cuadro | fps (lanzamientos) | Perdidos | Memoria máx. (PSS) |');
  out.push('|---|---|---|---|---|---|---|');
  for (const r of web) {
    const sys = r.sys && r.sys.scroll;
    out.push(`| ${name(r.feed)} | ${n(r.scroll.fps)} | ${n(r.scroll.droppedPct)} % | ${n(r.scroll.worstMs, 0)} ms | ${n(r.fling.fps)} | ${n(r.fling.droppedPct)} % | ${sys ? n(sys.pssMaxMB, 0) + ' MB' : '—'} |`);
  }
}
console.log(out.join('\n'));

// ---------- gráficos: fps y memoria según los elementos del post ----------
// series: [prefijo de la feed, variante, color, nombre]
const SERIES = [
  ['b', 'A', '#2a6fdb', 'A: todo en cada cuadro', true],
  ['b', 'B', '#d9480f', 'B: lo quieto en imágenes', true],
  ['b', 'C', '#2b8a3e', 'C: atlas, chicos', false],
  ['g', 'C', '#862e9c', 'C: atlas, grandes', false],
  ['v', 'C', '#0b7285', 'C: atlas, 3–4 a la vez', false],
];
const pts = (pre, m, get) => app
  .filter((r) => r.mode === m && new RegExp(`^${pre}\\d+$`).test(r.feed) && !(r.capRun && r.capRun !== 48))
  .map((r) => ({ x: +r.feed.slice(pre.length), r }))
  .sort((a, b) => a.x - b.x)
  .map(({ x, r }) => ({ x, crash: !!r.crash, y: r.crash ? null : get(r) }));

function chart(file, title, yLabel, yMax, ticks, get, line) {
  const all = SERIES.map((s) => ({ s, p: pts(s[0], s[1], get) })).filter((q) => q.p.length);
  if (!all.length) return;
  const xmax = Math.max(320, ...all.flatMap((q) => q.p.map((p) => p.x)));
  const W = 720;
  const H = 400;
  const L = 60;
  const B = 50;
  const T = 30;
  const Rm = 170;
  const px = (x) => L + ((Math.log2(x) - Math.log2(5)) / (Math.log2(xmax) - Math.log2(5))) * (W - L - Rm);
  const py = (y) => T + (1 - Math.min(y, yMax) / yMax) * (H - T - B);
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif" font-size="12">`;
  svg += `<rect width="${W}" height="${H}" fill="#fff"/>`;
  svg += `<text x="${L}" y="18" fill="#222" font-weight="600">${title}</text>`;
  for (const y of ticks) {
    const ref = y === line;
    svg += `<line x1="${L}" x2="${W - Rm}" y1="${py(y)}" y2="${py(y)}" stroke="${ref ? '#999' : '#e6e6e6'}" ${ref ? 'stroke-dasharray="4 3"' : ''}/>`;
    svg += `<text x="${L - 8}" y="${py(y) + 4}" text-anchor="end" fill="#555">${y}</text>`;
  }
  const xs = [];
  for (let x = 5; x <= xmax; x *= 2) xs.push(x);
  for (const x of xs) svg += `<text x="${px(x)}" y="${H - B + 18}" text-anchor="middle" fill="#555">${x}</text>`;
  svg += `<text x="${(L + W - Rm) / 2}" y="${H - 10}" text-anchor="middle" fill="#333">elementos por post (Extremo, todos animados; escala logarítmica)</text>`;
  svg += `<text x="16" y="${(T + H - B) / 2}" text-anchor="middle" fill="#333" transform="rotate(-90 16 ${(T + H - B) / 2})">${yLabel}</text>`;
  let ly = T + 8;
  for (const { s, p } of all) {
    const [, , col, label, first] = s;
    const ok = p.filter((q) => !q.crash);
    const dash = first ? 'stroke-dasharray="6 4"' : '';
    if (ok.length) svg += `<polyline fill="none" stroke="${col}" stroke-width="2.5" ${dash} points="${ok.map((q) => px(q.x) + ',' + py(q.y)).join(' ')}"/>`;
    for (const q of ok) svg += `<circle cx="${px(q.x)}" cy="${py(q.y)}" r="3.5" fill="${col}"/>`;
    for (const q of p.filter((z) => z.crash)) svg += `<text x="${px(q.x)}" y="${py(0) - 6}" text-anchor="middle" fill="${col}" font-size="16" font-weight="700">×</text>`;
    svg += `<line x1="${W - Rm + 10}" x2="${W - Rm + 30}" y1="${ly}" y2="${ly}" stroke="${col}" stroke-width="2.5" ${dash}/><text x="${W - Rm + 36}" y="${ly + 4}" fill="${col}">${label}</text>`;
    ly += 18;
  }
  svg += `<text x="${W - Rm + 10}" y="${ly + 8}" fill="#777" font-size="11">punteadas: primera prueba</text>`;
  svg += `<text x="${W - Rm + 10}" y="${ly + 24}" fill="#777" font-size="11">× : se cerró o no respondió</text>`;
  svg += '</svg>';
  mkdirSync(new URL('../results/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../results/${file}`, import.meta.url), svg);
}
chart('fps-elementos.svg', 'fps del hilo de UI al deslizar, según los elementos del post', 'fps del hilo de UI (scroll)', 60, [0, 15, 30, 45, 60], (r) => r.scroll.uiFps, 60);
const memMax = Math.max(400, ...app.filter((r) => !r.crash && r.sys && r.sys.scroll).map((r) => r.sys.scroll.pssMaxMB));
const step = memMax > 1200 ? 400 : 200;
const top = Math.ceil(memMax / step) * step;
const mt = [];
for (let y = 0; y <= top; y += step) mt.push(y);
chart('memoria-elementos.svg', 'Memoria de la app al deslizar (PSS máx.), según los elementos del post', 'memoria (MB)', top, mt, (r) => r.sys.scroll.pssMaxMB, null);
