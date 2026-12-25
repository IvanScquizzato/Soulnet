import { readFileSync } from 'fs';
import pkg from 'pngjs'; const { PNG } = pkg;
const dir = 'results/t10/imagenes/';
const B = 'vk.vhue.vlow.vcardc.vsmall.vlaymesh';
const rd = (f) => PNG.sync.read(readFileSync(dir + f));
const cmp = (a, b) => { const A = rd(a), C = rd(b); const px = []; for (let i = 0; i < A.data.length; i += 4) { let d = 0; for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(A.data[i + c] - C.data[i + c])); if (d) px.push([(i / 4) % A.width, Math.floor(i / 4 / A.width), d]); } return px; };
for (const [f, at] of [['extrema', 'm75'], ['varios', '80'], ['varios', 'm50'], ['varios', 'lt']]) {
  const s = /^\d+$/.test(at) ? '.' : '+';
  const base = `${f}-ui-${at}-${B}.png`, cl = `${f}-ui-${at}-${B}${s}vsclear.png`, sc = `${f}-ui-${at}-${B}${s}vscr.png`, lm = `${f}-ui-${at}-${B}${s}vlowm.png`;
  const a = cmp(base, cl), b = cmp(base, sc), c = cmp(cl, sc);
  console.log(f, at, 'base~vsclear', a.length, JSON.stringify(a.slice(0, 4)), '| base~vscr', b.length, JSON.stringify(b.slice(0, 4)), '| vsclear~vscr', c.length);
}
