// Exporta los estilos de exhibición (SHOWCASE de packages/model: Solarpunk, Espacial…) a src/data/exhibicion.js.
//   node tools/export-exhibicion.mjs <ruta de packages/model/src/showcase.js>
// La ruta hace falta mientras esos estilos no estén en el modelo de esta rama (están en app-react).
// Sale una función y no un JSON: son 640 KB, y así se arman recién al abrir la feed, sin sumarle nada al arranque de la app.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { SHOWCASE } = await import(process.argv[2] ? pathToFileURL(resolve(process.argv[2])).href : '@soulnet/model/showcase');
const out = SHOWCASE.map((p) => ({
  name: p.name, handle: p.handle, time: p.time, likes: p.likes || 0, comments: p.comments || 0,
  runs: p.runs, s: p.s, gallery: p.gallery || null, media: p.media || null, assets: p.assets || null,
}));
writeFileSync(new URL('../src/data/exhibicion.js', import.meta.url),
  `// Los estilos de exhibición. Generado: no editar a mano (node tools/export-exhibicion.mjs).\nexport default () => ${JSON.stringify(out)};\n`);
console.log(SHOWCASE.map((p) => `${p.preset}: ${p.s.layers.length} elementos`).join('\n'));
