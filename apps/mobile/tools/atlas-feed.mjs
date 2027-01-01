// Cuánto pide cada post de una feed, sin el celular: cajas, mosaicos del atlas y a qué escala entra lo completo. Corre la misma
// preparación en JavaScript con la que se compara la de C++ (prep.js, atlas.js y arm3.js).
//   node --import ./tools/skia-pc.mjs tools/atlas-feed.mjs exhibicion,extrema [ancho] [alto] [dpr]
import { readFileSync } from 'node:fs';
import { Skia } from '@shopify/react-native-skia';
import { prepPost, prepFondo } from '../src/render/prep.js';
import { OPTS, buildFondo, buildProgram } from '../src/render/atlas.js';
import { Builder3 } from '../src/render/arm3.js';
import { feed } from '../src/data/gen.js';

const [ids = 'exhibicion', vw = 360, vh = 800, dpr = 3] = process.argv.slice(2).map((x, i) => (i ? +x : x));
// lo adoptado (ADOPTADAS y FIJAS, de App.js)
const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');
for (const k of ['FIJAS', 'ADOPTADAS']) for (const [, n] of new RegExp(`const ${k} = \\[(.*?)\\]`, 's').exec(app)[1].matchAll(/'(\w+)'/g)) OPTS[n] = true;
OPTS.vmesh3 = 250;
// las mismas tipografías que la app, con el id del modelo como nombre de familia
const fonts = Skia.TypefaceFontProvider.Make();
const ff = readFileSync(new URL('../src/render/fontfiles.js', import.meta.url), 'utf8');
for (const [, id, l] of ff.matchAll(/^ {2}(\w+): \[(.*)\],$/gm)) {
  for (const [, f] of l.matchAll(/require\('([^']+)'\)/g)) fonts.registerFont(Skia.Typeface.MakeFreeTypeFaceFromData(Skia.Data.fromBytes(new Uint8Array(readFileSync(new URL(f, new URL('../src/render/', import.meta.url)))))), id);
}
const TOT = { a8: 1024, rgba: 384 }; // 16 páginas de un canal y 6 a color, de 64 mosaicos
for (const id of ids.split(',')) {
  const rows = feed(id).map((post) => {
    const P = prepPost(post, vw - 36, fonts, { atlas: true });
    const G = buildProgram(P, dpr);
    const fondo = buildFondo(prepFondo(post.s, post.assets, { W: vw, H: vh }, fonts), vw, vh, dpr, G);
    const X = Builder3.prototype.prep.call({ env: { prepare: () => ({ P, G, fondo, cost: null }), lote: false }, id: 0, nPrep: 0, A: { total: TOT }, cpu: () => 0 }, 0);
    const t = (q) => X.tplD.tiles[q] + X.tplF.tiles[q];
    const cuenta = (l) => l.reduce((a, f) => a + 1 + cuenta(f.kids || []), 0);
    return { post: post.name, elementos: post.s.layers.length, alto: Math.round(P.H), cajas: G.sprites.length, ops: G.ops.length / 8, fondo: cuenta(fondo), 'a8 borr.': X.tplD.tiles.a8, 'a8 compl.': X.tplF.tiles.a8, 'color borr.': X.tplD.tiles.rgba, 'color compl.': X.tplF.tiles.rgba, escala: [1, 0.75, 0.5, 0.35][X.level], '% a8': Math.round(100 * t('a8') / TOT.a8), '% color': Math.round(100 * t('rgba') / TOT.rgba) };
  });
  console.log(id);
  console.table(rows.length > 12 ? rows.slice(0, 6) : rows);
  const max = (k) => Math.max(...rows.map((r) => r[k]));
  console.log(`máximos: ${max('cajas')} cajas, ${max('ops')} operaciones, ${max('fondo')} elementos de Fondo, ${max('% a8')} % de un canal, ${max('% color')} % a color; reducidos: ${rows.filter((r) => r.escala < 1).length} de ${rows.length}`);
}
