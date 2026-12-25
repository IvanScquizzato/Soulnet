// Genera la imagen de prueba de los elementos imagen (PNG de 128 × 128: degradado con anillos) como data URL, y (novena
// prueba, arreglo 1) una de 512 × 512 con líneas finas, para ver cómo se suaviza una imagen achicada.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const W = 128;
const H = 128;
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 4 + 1)] = 0;
  for (let x = 0; x < W; x++) {
    const o = y * (W * 4 + 1) + 1 + x * 4;
    const d = Math.hypot(x - 64, y - 64);
    const ring = Math.sin(d / 5) > 0.3;
    raw[o] = ring ? 255 : 40 + x;
    raw[o + 1] = ring ? 210 : 30 + y;
    raw[o + 2] = ring ? 60 : 200 - x / 2;
    raw[o + 3] = 255;
  }
}
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
// la de 512 × 512: anillos de 2 px (blanco y azul oscuro) sobre un degradado, y una grilla de líneas de 1 px
const W2 = 512;
const raw2 = Buffer.alloc((W2 * 4 + 1) * W2);
for (let y = 0; y < W2; y++) {
  raw2[y * (W2 * 4 + 1)] = 0;
  for (let x = 0; x < W2; x++) {
    const o = y * (W2 * 4 + 1) + 1 + x * 4;
    const d = Math.hypot(x - 256, y - 256);
    const ring = Math.floor(d / 2) % 2 === 0 && d < 200;
    const grid = x % 8 === 0 || y % 8 === 0;
    raw2[o] = ring ? 250 : grid ? 20 : 255 - x / 4;
    raw2[o + 1] = ring ? 250 : grid ? 20 : 120 + y / 4;
    raw2[o + 2] = ring ? 250 : grid ? 90 : 60;
    raw2[o + 3] = 255;
  }
}
ihdr.writeUInt32BE(W2, 0); ihdr.writeUInt32BE(W2, 4);
const png2 = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw2, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
writeFileSync(new URL('../src/data/img.js', import.meta.url), `// Imagen de prueba de los elementos imagen (generada por tools/make-png.mjs).\nexport const TEST_PNG = 'data:image/png;base64,${png.toString('base64')}';\n// (novena prueba, arreglo 1) la de 512 × 512 con líneas finas\nexport const FINE_PNG = 'data:image/png;base64,${png2.toString('base64')}';\n`);
console.log('png bytes', png.length, png2.length);
