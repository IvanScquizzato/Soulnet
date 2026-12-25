// La transformación del Fondo de un post al siguiente, sobre lo que arma buildFondo (atlas.js). El cuadro la calcula en C++
// (native/skia/SpikeFeed.h, morphList); esta es la referencia en JavaScript, con la que la compara check4.js.
const lerp = (a, b, t) => {
  'worklet';
  return a + (b - a) * t;
};
const compatible = (a, b) => {
  'worklet';
  return a.k === b.k && (a.k === 'fig' || a.k === 'group' || (a.k === 'tex' && a.tex === b.tex) || (a.k === 'image' && a.img === b.img) || (a.k === 'text' && a.text === b.text && a.font === b.font));
};
// los de un post con su avance (sets: [{ list, p, w }])
export function withPC(F, p) {
  'worklet';
  const out = [];
  for (let i = 0; i < F.length; i++) {
    const a = F[i];
    out.push({ ...a, sets: [{ list: a.anims, p, w: 1 }], kids: withPC(a.kids, p) });
  }
  return out;
}
const hex2 = (c) => {
  'worklet';
  const h = (v) => {
    const s = Math.round(v).toString(16);
    return s.length < 2 ? '0' + s : s;
  };
  return '#' + h(c[0]) + h(c[1]) + h(c[2]);
};
// la transformación de un Fondo en otro (draw.js, morph), con el color en números y qué cambia de forma (geo)
export function morphC(A, Bl, t) {
  'worklet';
  const out = [];
  const n = Math.max(A.length, Bl.length);
  for (let i = 0; i < n; i++) {
    const a = A[i];
    const b = Bl[i];
    if (a && b && compatible(a, b)) {
      const sets = [];
      for (let k = 0; k < a.sets.length; k++) sets.push({ list: a.sets[k].list, p: a.sets[k].p, w: a.sets[k].w * (1 - t) });
      for (let k = 0; k < b.sets.length; k++) sets.push({ list: b.sets[k].list, p: b.sets[k].p, w: b.sets[k].w * t });
      const o = {
        ...a, x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t), soft: lerp(a.soft, b.soft, t),
        op: lerp(a.op, b.op, t), kids: morphC(a.kids, b.kids, t), sets,
      };
      o.geo = a.w !== b.w || a.h !== b.h || a.soft !== b.soft || a.shape !== b.shape || (a.k === 'text' && a.size !== b.size);
      if (a.pts !== b.pts) {
        const pts = [];
        for (let k = 0; k < a.pts.length; k++) pts.push([lerp(a.pts[k][0], b.pts[k][0], t), lerp(a.pts[k][1], b.pts[k][1], t)]);
        o.pts = pts;
      }
      if (a.rgbCol && b.rgbCol) {
        o.rgbCol = [lerp(a.rgbCol[0], b.rgbCol[0], t), lerp(a.rgbCol[1], b.rgbCol[1], t), lerp(a.rgbCol[2], b.rgbCol[2], t)];
        if (a.color && b.color && a.color !== b.color) o.color = hex2(o.rgbCol);
      }
      if (a.k === 'tex') o.alphaK = lerp(a.alpha, b.alpha, t) / a.alpha;
      if (a.k === 'text') o.sizeK = lerp(a.size, b.size, t) / a.size;
      // (la caja del atlas de a sirve mientras no cambie la forma)
      if (o.geo) { o.bw = (o.w + (a.k === 'text' ? 0 : o.soft)) * a.RW; o.bh = (o.h + (a.k === 'text' ? 0 : o.soft)) * a.RH; }
      out.push(o);
    } else {
      if (a) out.push({ ...a, op: a.op * (1 - t) });
      if (b) out.push({ ...b, op: b.op * t });
    }
  }
  return out;
}
