import { describe, expect, it } from 'vitest';
import { SAMPLE, VECTOR_GROUPS, VECTOR_SIZE, clean, styleVector } from './index.js';

const groups = (v) => {
  let i = 0;
  return VECTOR_GROUPS.map((n) => v.slice(i, (i += n)));
};
const len = (g) => Math.hypot(...g);
const cos = (a, b) => a.reduce((t, x, i) => t + x * b[i], 0) / (len(a) * len(b));
const GRAY = { accent: '#808080', layers: [{ kind: 'fig', color: '#222222' }] };

const styles = {
  'por defecto': {},
  'de cualquier cosa': null,
  'con una fuente agregada': { font: 'cmx2ae33t000hacvedgp939p0' },
  'solo grises': GRAY,
  negro: { accent: '#000000', layers: [{ kind: 'fig', color: '#000000' }] },
  'sin figuras ni texturas': { layers: [{ kind: 'text', text: 'hola' }, { kind: 'image', src: 'a1' }] },
  'extremos': { size: 999, tracking: -9, border: 99, radius: 99, pad: -1, tilt: -4, layers: Array.from({ length: 60 }, () => ({ kind: 'tex', tex: 'grain', w: 3, h: 3, soft: 1, anims: [{ fx: 'spin' }, { fx: 'blink', by: 'both' }] })) },
  ...Object.fromEntries(SAMPLE.filter(Boolean).map((p) => [p.name, p.s])),
};

describe('styleVector', () => {
  it.each(Object.entries(styles))('%s: números entre 0 y 1, y cada grupo con largo 1 o en ceros', (_, raw) => {
    const v = styleVector(clean(raw));
    expect(v).toHaveLength(VECTOR_SIZE);
    expect(v.every((x) => Number.isFinite(x) && x >= 0 && x <= 1)).toBe(true);
    for (const g of groups(v)) {
      const l = len(g);
      if (g.some((x) => x)) expect(l).toBeCloseTo(1, 10);
      else expect(l).toBe(0);
    }
  });

  it('el mismo estilo da siempre el mismo vector', () => {
    for (const raw of Object.values(styles)) expect(styleVector(clean(raw))).toEqual(styleVector(clean(clean(raw))));
  });

  it('sin animaciones, el grupo de movimiento queda en ceros', () => {
    const still = groups(styleVector(clean(GRAY)))[3];
    expect(still.every((x) => x === 0)).toBe(true);
    const moving = groups(styleVector(clean({ layers: [{ kind: 'fig', anims: [{ fx: 'float', by: 'scroll' }] }] })))[3];
    expect(len(moving)).toBeCloseTo(1, 10);
  });

  it('los grises no cuentan como tono, y un color pesa según su área', () => {
    const [light, sat, ...hues] = groups(styleVector(clean(GRAY)))[1];
    expect(light).toBeGreaterThan(0);
    expect([sat, ...hues]).toEqual([0, 0, 0, 0, 0, 0, 0]);
    // mucho rojo y poco azul: el sector del rojo (el primero) pesa más que el del azul (el quinto)
    const c = groups(styleVector(clean({ accent: '#808080', layers: [{ kind: 'fig', color: '#ff0000', w: 1, h: 1 }, { kind: 'fig', color: '#0000ff', w: 0.2, h: 0.2 }] })))[1];
    expect(c[2]).toBeGreaterThan(c[6] * 10);
    expect(c[6]).toBeGreaterThan(0);
  });

  it('las imágenes y la galería no cuentan', () => {
    const a = clean({ layers: [{ kind: 'image', src: 'a1' }] });
    const b = clean({ layers: [{ kind: 'image', src: 'a2', fit: 'contain' }], galShape: 'heart', galRadius: 3, galWide: true });
    expect(styleVector(a)).toEqual(styleVector(b));
  });

  it('un estilo se parece más a una variante suya que a otro distinto', () => {
    const [a, b] = SAMPLE.filter(Boolean).map((p) => clean(p.s));
    const va = styleVector(a);
    expect(cos(va, styleVector(clean({ ...a, accent: '#12a46f' })))).toBeGreaterThan(cos(va, styleVector(b)));
  });
});
