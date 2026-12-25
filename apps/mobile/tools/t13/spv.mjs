// Decimotercera prueba, vf16: cuántas conversiones entre 16 y 32 bits quedan en cada variante del shader de píxeles, y
// cuántas cuentas se hacen en cada precisión. Lee el SPIR-V ya optimizado de native/skia/SpikeVkShaders.h.
//   node tools/t13/spv.mjs            la tabla
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ARITH = new Set([126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 12]);
export function readSpv(path = fileURLToPath(new URL('../../native/skia/SpikeVkShaders.h', import.meta.url))) {
  const out = {};
  for (const m of readFileSync(path, 'utf8').matchAll(/uint32_t SPV_(\w+)\[\] = \{([^}]*)\}/g)) out[m[1]] = (m[2].match(/0x[0-9a-f]{8}/g) || []).map(Number);
  return out;
}
export function countSpv(w) {
  const width = new Map(); // tipo (o su componente) -> bits
  const type = new Map(); // id -> tipo
  const r = { a16: 0, a32: 0, op16: 0, op32: 0 };
  for (let i = 5; i < w.length;) {
    const n = w[i] >>> 16;
    const op = w[i] & 0xffff;
    if (!n) throw new Error('SPIR-V mal formado');
    if (op === 22) width.set(w[i + 1], w[i + 2]);
    else if ((op === 23 || op === 24) && width.has(w[i + 2])) width.set(w[i + 1], width.get(w[i + 2]));
    else if (op === 115) { if (width.get(w[i + 1]) === 16) r.a16++; else r.a32++; }
    else if (ARITH.has(op) && width.has(w[i + 1])) { if (width.get(w[i + 1]) === 16) r.op16++; else r.op32++; }
    type.set(w[i + 2], w[i + 1]);
    i += n;
  }
  return r;
}
export function table() {
  const s = readSpv();
  return Object.keys(s).filter((k) => /^(main_h1[hi]?_|maind_h1[hi]?_|cost_n1f0p[02]_).*frag$/.test(k)).sort().map((k) => ({ n: k, ...countSpv(s[k]) }));
}
if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].replace(/\//g, '\\').toLowerCase()) console.table(table());
