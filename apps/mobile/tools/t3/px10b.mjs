import { readFileSync } from 'fs';
import pkg from 'pngjs'; const { PNG } = pkg;
const d = 'results/t10/imagenes-ruido/', B = 'vk.vhue.vlow.vcardc.vsmall.vlaymesh';
const A = PNG.sync.read(readFileSync(`${d}varios-ui-80-${B}.png`)), C = PNG.sync.read(readFileSync(`${d}varios-ui-80-${B}.vnada.png`));
const rows = {}; for (let i = 0; i < A.data.length; i += 4) { let x = 0; for (let c = 0; c < 4; c++) x = Math.max(x, Math.abs(A.data[i + c] - C.data[i + c])); if (x) { const y = Math.floor(i / 4 / A.width); rows[y] = (rows[y] || 0) + 1; } }
console.log(A.width, A.height, JSON.stringify(rows));
