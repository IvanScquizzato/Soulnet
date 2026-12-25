// Exporta los posts de ejemplo del prototipo (Lucía, Martina, Rami, Sofía, Ámbar y Tomás) a JSON.
import { writeFileSync } from 'node:fs';
import { SAMPLE } from '@soulnet/model';

const out = SAMPLE.filter(Boolean).map((p) => ({
  name: p.name, handle: p.handle, time: p.time, likes: p.likes || 0, comments: p.comments || 0,
  runs: p.runs, s: p.s, gallery: p.gallery || null, media: p.media || null, assets: p.assets || null,
}));
writeFileSync(new URL('../src/data/samples.json', import.meta.url), JSON.stringify(out));
console.log(out.map((p) => `${p.name}: ${p.s.layers.length} elementos`).join('\n'));
