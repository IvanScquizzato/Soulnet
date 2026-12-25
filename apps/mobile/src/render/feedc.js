// Cuarta prueba ("Menos trabajo en el hilo de UI", docs/tecnologia.md): el programa de un post tal como lo lee el cuadro
// en C++ (native/skia/SpikeFeed.h, readProg). Es el mismo de atlas.js (buildProgram + buildFondo); lo único que se
// arma acá es el Fondo empaquetado (fondoC): sin las imágenes y los párrafos (C++ no los dibuja en vivo), con el tipo y
// las animaciones en números y una clave de compatibilidad para la transformación de un Fondo en otro (fondoc.js,
// compatible: el mismo tipo y la misma textura, imagen o texto y fuente).

import { SHAPEK } from '@soulnet/model';

const KIND = { fig: 0, tex: 1, image: 2, text: 3, group: 4 };
const FX = { float: 0, sway: 1, orbit: 2, pulse: 3, stretch: 4, rock: 5, spin: 6, blink: 7, rainbow: 8 };
const BY = { time: 0, scroll: 1, both: 2 };
// (la forma se compara; y con vsoft, la del rectángulo, 0, y la del óvalo, 1, se desenfocan con su fórmula en el shader)
// (decimocuarta prueba: con números fijos, para que valga lo mismo un Fondo preparado en C++)
const SHAPES = { rect: 0, circle: 1 };
for (const k of SHAPEK) if (SHAPES[k] === undefined) SHAPES[k] = Object.keys(SHAPES).length;
export const shapeCode = (s) => {
  const k = s || 'rect';
  if (SHAPES[k] === undefined) SHAPES[k] = Object.keys(SHAPES).length;
  return SHAPES[k];
};

export function packAnims(list) {
  if (!list || !list.length) return null;
  const out = new Float64Array(list.length * 5); // (en double: con t grande, una duración en float corre la fase)
  list.forEach((a, i) => {
    out[i * 5] = FX[a.fx] ?? 0;
    out[i * 5 + 1] = BY[a.by] ?? 0;
    out[i * 5 + 2] = a.amt;
    out[i * 5 + 3] = a.per;
    out[i * 5 + 4] = a.cyc;
  });
  return out;
}

const flatPts = (pts) => {
  if (!pts) return null;
  const out = new Float32Array(pts.length * 2);
  pts.forEach(([u, v], i) => { out[2 * i] = u; out[2 * i + 1] = v; });
  return out;
};

function ckOf(f) {
  if (f.k === 'tex') return 'x:' + f.tex;
  if (f.k === 'image') return 'i:' + (f.src || '');
  if (f.k === 'text') return 't:' + (f.font || '') + '\u0001' + f.text;
  return '';
}

// un elemento del Fondo (de buildFondo) para C++
export function packFEl(f) {
  return {
    k: KIND[f.k] ?? 0,
    ck: ckOf(f),
    shape: shapeCode(f.shape),
    x: f.x, y: f.y, w: f.w, h: f.h, soft: f.soft || 0, op: f.op ?? 1, RW: f.RW, RH: f.RH,
    bw: f.bw || 0, bh: f.bh || 0, alpha: f.alpha ?? 1, size: f.size || 0,
    rgb: f.rgbCol || [255, 255, 255],
    sp: f.sp === undefined || f.sp === null ? -1 : f.sp,
    tri: !!f.tri, blurEl: !!f.blurEl,
    kclip: f.kclip || null,
    anims: packAnims(f.anims),
    pts: flatPts(f.pts),
    kids: f.kids.map(packFEl),
  };
}

// el programa entero (el que arma App.js, useAtlasBuilder)
export function packProg(prog) {
  return {
    gen: prog.gen, level: prog.level || 0, W: prog.W, H: prog.H, tilt: prog.tilt || 0, ovTop: prog.ovTop, ovBottom: prog.ovBottom,
    N: prog.N, A: prog.A, ops: prog.ops, SPR: prog.SPR, MS: prog.MS, objs: prog.objs, opaque: prog.opaque || null,
    fondoC: prog.fondo.map(packFEl),
    // (undécima prueba) la calidad de cada caja (0 final, 1 borrador, 2 + nivel reducida)
    Q: prog.Q || null,
    // (duodécima prueba, arm3) la parte del atlas de cada caja (sus pedazos los tiene C++, ver finishPcs)
    B: prog.B || null,
  };
}
