import { feed, FEEDS } from '../src/data/gen.js';
for (const id of Object.keys(FEEDS)) {
  const f = feed(id);
  const n = f.map((p) => p.s.layers.length);
  const an = f.map((p) => p.s.layers.reduce((a, l) => a + (l.anims ? l.anims.length : 0), 0));
  const deep = f[0].s.layers.filter((l) => l.in).length;
  console.log(id, 'posts', f.length, 'elementos', Math.min(...n), '-', Math.max(...n), 'anims max', Math.max(...an), 'adentro', deep, 'chars', f[0].runs.reduce((a, r) => a + r.t.length, 0));
}
const a = JSON.stringify(feed('extrema')); const b = JSON.stringify(feed('extrema')); console.log('determinista', a === b);
