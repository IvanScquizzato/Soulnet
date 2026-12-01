// Tests de clean() para figuras, formas, elementos dentro de otros, grupos con herencia y animaciones.
import { describe, it, expect } from 'vitest';
import { clean, TSDEF } from './clean.js';
import { PRESETS, presetWith, surprise } from './presets.js';
import { samplePts, NPTS, inside } from './shapes.js';
import { absBox } from './tree.js';
import { resolveKeep, storedH } from './keep.js';

const ids = (s) => s.layers.map((l) => l.id);
const get = (s, id) => s.layers.find((l) => l.id === id);

describe('clean(): figuras, formas e ids', () => {
  it('migra kind "color" (y sin kind) a figura', () => {
    const s = clean({ layers: [{ kind: 'color', color: '#ff0000' }, { color: '#00ff00' }] });
    expect(s.layers.map((l) => l.kind)).toEqual(['fig', 'fig']);
    expect(s.layers[0].color).toBe('#ff0000');
  });

  it('acepta las ocho formas y descarta las inválidas', () => {
    for (const sh of ['rect', 'circle', 'tri', 'diamond', 'pent', 'hex', 'star', 'heart']) {
      expect(clean({ layers: [{ shape: sh }] }).layers[0].shape).toBe(sh);
    }
    expect(clean({ layers: [{ shape: 'octagon' }] }).layers[0].shape).toBe('rect');
    expect(clean({ layers: [{ kind: 'text', shape: 'star', soft: 0.5 }] }).layers[0]).toMatchObject({ shape: 'rect', soft: 0 });
  });

  it('asigna ids a los que faltan, están mal formados o se repiten', () => {
    const s = clean({ layers: [{ id: 'e3' }, {}, { id: 'e3' }, { id: 'x9' }, { id: 'e1234567' }] });
    const list = ids(s);
    expect(new Set(list).size).toBe(5);
    expect(list.every((id) => /^e\d{1,6}$/.test(id))).toBe(true);
    expect(list).toContain('e3');
  });

  it('es estable: limpiar dos veces da lo mismo (todos los estilos completos)', () => {
    for (const [, p] of PRESETS) expect(clean(p)).toEqual(p);
  });

  it('toda forma se describe con 64 puntos dentro de su caja', () => {
    for (const sh of ['rect', 'circle', 'tri', 'diamond', 'pent', 'hex', 'star', 'heart']) {
      const p = samplePts(sh);
      expect(p).toHaveLength(NPTS);
      expect(p.every(([x, y]) => x >= -1e-6 && x <= 1 + 1e-6 && y >= -1e-6 && y <= 1 + 1e-6)).toBe(true);
    }
  });

  it('el toque cuenta el núcleo de la forma', () => {
    const star = { shape: 'star', x: 0.5, y: 0.5, w: 1, h: 1 };
    expect(inside(star, 0.5, 0.5)).toBe(true);
    expect(inside(star, 0.05, 0.05)).toBe(false);
    expect(inside({ shape: 'tri', x: 0.5, y: 0.5, w: 1, h: 1 }, 0.1, 0.1)).toBe(false);
  });
});

describe('clean(): elementos dentro de otros', () => {
  it('quita `in` que apunta a algo que no existe o a sí mismo', () => {
    const s = clean({ layers: [{ id: 'e1', in: 'e9' }, { id: 'e2', in: 'e2' }] });
    expect(s.layers.every((l) => !('in' in l))).toBe(true);
  });

  it('rompe los ciclos de `in`', () => {
    const s = clean({ layers: [{ id: 'e1', in: 'e2' }, { id: 'e2', in: 'e3' }, { id: 'e3', in: 'e1' }] });
    for (const l of s.layers) {
      let p = l;
      for (let n = 0; p.in && n < 10; n++) p = get(s, p.in);
      expect(p.in).toBeUndefined();
    }
  });

  it('admite hasta 3 niveles y corta lo que pasa de ahí', () => {
    const s = clean({ layers: [{ id: 'e1' }, { id: 'e2', in: 'e1' }, { id: 'e3', in: 'e2' }, { id: 'e4', in: 'e3' }, { id: 'e5', in: 'e4' }] });
    expect(get(s, 'e4').in).toBe('e3');
    expect(get(s, 'e5').in).toBeUndefined();
  });

  it('lo de adentro hereda la ubicación del contenedor y pierde `front`', () => {
    const s = clean({ layers: [{ id: 'e1', space: 'around', front: true }, { id: 'e2', in: 'e1', space: 'feed', front: true }, { id: 'e3', in: 'e2', space: 'post' }] });
    expect(get(s, 'e2').space).toBe('around');
    expect(get(s, 'e3').space).toBe('around');
    expect(get(s, 'e1').front).toBe(true);
    expect(get(s, 'e2')).not.toHaveProperty('front');
  });

  it('acota la posición de lo de adentro a 0–1, y a −1–2 dentro de un grupo', () => {
    const s = clean({ layers: [
      { id: 'e1', kind: 'fig' }, { id: 'e2', in: 'e1', x: 1.8, y: -0.5 },
      { id: 'e3', kind: 'group' }, { id: 'e4', in: 'e3', x: 1.8, y: -0.5 }, { id: 'e5', in: 'e3', x: 9, y: -9 },
    ] });
    expect(get(s, 'e2')).toMatchObject({ x: 1, y: 0 });
    expect(get(s, 'e4')).toMatchObject({ x: 1.8, y: -0.5 });
    expect(get(s, 'e5')).toMatchObject({ x: 2, y: -1 });
  });

  it('ordena por ubicación y deja cada elemento seguido de lo que tiene dentro', () => {
    const s = clean({ layers: [
      { id: 'e5', in: 'e1' }, { id: 'e1', space: 'post' }, { id: 'e2', space: 'feed' }, { id: 'e6', in: 'e5' },
      { id: 'e3', space: 'around' }, { id: 'e7', in: 'e2' }, { id: 'e4', space: 'post' },
    ] });
    expect(ids(s)).toEqual(['e2', 'e7', 'e3', 'e1', 'e5', 'e6', 'e4']);
  });

  it('cualquier tipo puede ser contenedor', () => {
    const s = clean({ layers: [
      { id: 'e1', kind: 'text', text: 'hola' }, { id: 'e2', kind: 'tex', in: 'e1' },
      { id: 'e3', kind: 'image' }, { id: 'e4', in: 'e3' },
    ] });
    expect(get(s, 'e2').in).toBe('e1');
    expect(get(s, 'e4').in).toBe('e3');
  });

  it('la caja en pantalla de lo de adentro se mide sobre la del contenedor', () => {
    const s = clean({ layers: [{ id: 'e1', x: 0.5, y: 0.5, w: 0.5, h: 0.4 }, { id: 'e2', in: 'e1', x: 0, y: 1, w: 0.5, h: 0.5 }] });
    const b = absBox(s, get(s, 'e2'));
    expect(b.x).toBeCloseTo(0.25);
    expect(b.y).toBeCloseTo(0.7);
    expect(b.w).toBeCloseTo(0.25);
    expect(b.h).toBeCloseTo(0.2);
  });
});

describe('clean(): grupos y herencia', () => {
  it('un grupo guarda color, forma, transición y estilo de texto', () => {
    const g = clean({ layers: [{ kind: 'group', color: '#FF0000', shape: 'star', soft: 0.3, ts: 't2', text: 'x', tex: 'dots' }] }).layers[0];
    expect(g).toMatchObject({ kind: 'group', color: '#ff0000', shape: 'star', soft: 0.3, ts: 't2' });
    expect(g).not.toHaveProperty('text');
    expect(g).not.toHaveProperty('tex');
  });

  it('`inh` solo conserva las propiedades que valen para el tipo', () => {
    const s = clean({ layers: [
      { id: 'e1', kind: 'group' },
      { id: 'e2', kind: 'image', in: 'e1', inh: ['color', 'shape', 'soft', 'ts', 'x'] },
      { id: 'e3', kind: 'text', in: 'e1', inh: ['color', 'ts'] },
      { id: 'e4', kind: 'fig', in: 'e1', inh: 'color' },
    ] });
    expect(get(s, 'e2').inh).toEqual(['shape', 'soft']);
    expect(get(s, 'e3').inh).toEqual(['ts']);
    expect(get(s, 'e4')).not.toHaveProperty('inh');
  });

  it('quita `inh` si no hay un grupo arriba', () => {
    const s = clean({ layers: [{ id: 'e1', kind: 'fig' }, { id: 'e2', in: 'e1', inh: ['color'] }, { id: 'e3', inh: ['color'] }] });
    expect(get(s, 'e2')).not.toHaveProperty('inh');
    expect(get(s, 'e3')).not.toHaveProperty('inh');
  });

  it('lo heredado copia el valor del grupo más cercano, también a través de otros contenedores', () => {
    const s = clean({ layers: [
      { id: 'e1', kind: 'group', color: '#111111', shape: 'heart', soft: 0.4, ts: 't1' },
      { id: 'e2', kind: 'fig', in: 'e1', color: '#ffffff' },
      { id: 'e3', kind: 'tex', in: 'e2', color: '#ffffff', shape: 'rect', inh: ['color', 'shape'] },
      { id: 'e4', kind: 'text', in: 'e1', ts: 'base', inh: ['ts'] },
    ] });
    expect(get(s, 'e3')).toMatchObject({ color: '#111111', shape: 'heart' });
    expect(get(s, 'e2').color).toBe('#ffffff');
    expect(get(s, 'e4').ts).toBe('t1');
  });

  it('un grupo dentro de otro puede tomar sus propiedades y pasarlas hacia adentro', () => {
    const s = clean({ layers: [
      { id: 'e1', kind: 'group', color: '#123456' },
      { id: 'e2', kind: 'group', in: 'e1', color: '#ffffff', inh: ['color'] },
      { id: 'e3', kind: 'fig', in: 'e2', color: '#000000', inh: ['color'] },
    ] });
    expect(get(s, 'e2').color).toBe('#123456');
    expect(get(s, 'e3').color).toBe('#123456');
  });
});

describe('clean(): animaciones', () => {
  it('`anims` que no es lista o está vacía no se guarda', () => {
    expect(clean({ layers: [{ anims: 'float' }] }).layers[0]).not.toHaveProperty('anims');
    expect(clean({ layers: [{ anims: [] }] }).layers[0]).not.toHaveProperty('anims');
  });

  it('se queda con 4 como máximo', () => {
    const a = Array.from({ length: 7 }, () => ({ fx: 'spin' }));
    expect(clean({ layers: [{ anims: a }] }).layers[0].anims).toHaveLength(4);
  });

  it('valida fx y by, y acota los números', () => {
    const [a] = clean({ layers: [{ anims: [{ fx: 'explode', by: 'mouse', amt: 5, per: 0, cyc: 99, css: 'x' }] }] }).layers[0].anims;
    expect(a).toEqual({ fx: 'float', by: 'time', amt: 1, per: 0.5, cyc: 4 });
    const [b] = clean({ layers: [{ anims: [{ fx: 'rainbow', by: 'both', amt: 'x', per: 99, cyc: -1 }] }] }).layers[0].anims;
    expect(b).toEqual({ fx: 'rainbow', by: 'both', amt: 0.5, per: 20, cyc: 0.1 });
  });

  it('descarta animaciones que no son objetos', () => {
    expect(clean({ layers: [{ anims: [null, 3, 'spin', { fx: 'pulse' }] }] }).layers[0].anims)
      .toEqual([{ fx: 'pulse', by: 'time', amt: 0.5, per: 3, cyc: 0.5 }]);
  });
});

describe('estilos completos y Sorpréndeme con elementos anidados', () => {
  it('al aplicar un estilo completo agrega los estilos de texto que usan sus campos de texto, sin tocar los tuyos', () => {
    const ps = PRESETS.find((p) => p[0] === 'Terminal')[1];
    const mine = clean({ textStyles: [{ ...TSDEF, id: 't1', name: 'Etiqueta' }] }).textStyles;
    const out = clean(presetWith(ps, mine, []));
    expect(out.textStyles[0]).toEqual(mine[0]);
    const added = out.textStyles[1];
    expect(added.name).toBe('Etiqueta 2');
    expect(out.layers.find((l) => l.kind === 'text').ts).toBe(added.id);
  });

  it('reusa un estilo de texto idéntico salvo el nombre', () => {
    const ps = PRESETS.find((p) => p[0] === 'Terminal')[1];
    const same = { ...ps.textStyles[0], id: 't7', name: 'Otro' };
    const out = clean(presetWith(ps, [same], []));
    expect(out.textStyles).toHaveLength(1);
    expect(out.layers.find((l) => l.kind === 'text').ts).toBe('t7');
  });

  it('Sorpréndeme conserva textos (con lo de adentro) y suelta los que quedaban sin contenedor, en su lugar', () => {
    const s = clean({ layers: [
      { id: 'e1', space: 'post', x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
      { id: 'e2', kind: 'text', in: 'e1', text: 'hola', x: 0, y: 0, w: 1, h: 0.5 },
      { id: 'e3', kind: 'tex', in: 'e2' },
    ] });
    for (let i = 0; i < 20; i++) {
      const t = clean(surprise(s));
      const tx = t.layers.find((l) => l.kind === 'text');
      expect(tx).toMatchObject({ text: 'hola', x: 0.25, y: 0.25, w: 0.5, h: 0.25 });
      expect(tx).not.toHaveProperty('in');
      expect(t.layers.some((l) => l.kind === 'tex' && l.in === tx.id)).toBe(true);
    }
  });
});

describe('keep: elementos que mantienen su forma', () => {
  const base = (o) => clean({ layers: [{ id: 'e1', kind: 'fig', space: 'post', shape: 'circle', x: 0.5, y: 0.5, w: 0.4, h: 0.2, color: '#ff0000', ...o }] });
  it('clean() guarda keep solo si es true', () => {
    expect(base({ keep: true }).layers[0].keep).toBe(true);
    expect(base({ keep: 'sí' }).layers[0].keep).toBeUndefined();
    expect(base({}).layers[0].keep).toBeUndefined();
  });
  it('resolveKeep pasa el alto (en fracciones del ancho) a fracciones del alto de la referencia', () => {
    const s = base({ keep: true });
    // post de 400 × 200: alto 0.2 del ancho = 80 px = 0.4 del alto
    expect(resolveKeep(s, { W: 400, H: 200 }).s.layers[0].h).toBeCloseTo(0.4);
    // si el post se alarga al doble, el elemento sigue midiendo 80 px de alto
    expect(resolveKeep(s, { W: 400, H: 400 }).s.layers[0].h).toBeCloseTo(0.2);
    // sin keep no cambia
    expect(resolveKeep(base({}), { W: 400, H: 200 }).s.layers[0].h).toBe(0.2);
    expect(storedH(s.layers[0], 0.4, { W: 400, H: 200 })).toBeCloseTo(0.2);
  });
  it('lo de adentro usa como referencia la caja ya resuelta de su contenedor', () => {
    const s = clean({ layers: [
      { id: 'e1', kind: 'group', space: 'post', keep: true, x: 0.5, y: 0.5, w: 0.5, h: 0.25 },
      { id: 'e2', kind: 'fig', in: 'e1', keep: true, shape: 'circle', x: 0.5, y: 0.5, w: 0.5, h: 0.25, color: '#00ff00' },
    ] });
    const { s: r, ref } = resolveKeep(s, { W: 400, H: 200 });
    // el grupo: 200 × 100 px; el círculo: 100 px de ancho y 50 px de alto = la mitad del alto del grupo
    expect(r.layers[0].h).toBeCloseTo(0.5);
    expect(ref.get('e2')).toEqual({ W: 200, H: 100 });
    expect(r.layers[1].h).toBeCloseTo(0.5);
  });
});
