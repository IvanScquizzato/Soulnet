// Tests de la galería: cleanGallery() (contenido) y las claves gal* del estilo.
import { describe, it, expect } from 'vitest';
import { clean, cleanGallery, parasOf, DEF } from './clean.js';
import { GAL_MAX } from './constants.js';
import { galPos, splitRuns, paraAt } from './runs.js';
import { PRESETS, PALS, withPalette, surprise, SAMPLE } from './presets.js';

const runs = [{ t: 'uno\ndos', s: 'base' }, { t: '\ntres', s: 't1' }]; // 3 párrafos
const img = (id, extra = {}) => ({ id, type: 'image', ar: 0.8, ...extra });
const vid = (id, extra = {}) => ({ id, type: 'video', ar: 16 / 9, dur: 12, ...extra });

describe('cleanGallery(): entradas inválidas', () => {
  for (const bad of [undefined, null, 42, 'hola', true, [], [img('m1')], { at: 1 }, { at: 1, items: 'm1' }, { items: {} }]) {
    it(`devuelve null para ${JSON.stringify(bad)}`, () => {
      expect(cleanGallery(bad, runs)).toBeNull();
    });
  }

  it('una lista vacía (o sin nada válido) es null', () => {
    expect(cleanGallery({ at: 0, items: [] }, runs)).toBeNull();
    expect(cleanGallery({ at: 0, items: [null, 1, 'x', { id: 'zz', type: 'image' }] }, runs)).toBeNull();
  });
});

describe('cleanGallery(): items', () => {
  it('se queda con los primeros 16', () => {
    const items = Array.from({ length: 20 }, (_, i) => img('m' + (i + 1)));
    const g = cleanGallery({ at: 0, items }, runs);
    expect(g.items).toHaveLength(GAL_MAX);
    expect(g.items[15].id).toBe('m16');
  });

  it('descarta ids mal formados o repetidos', () => {
    const g = cleanGallery({ at: 0, items: [img('m1'), img('m1'), img('a1'), img('m'), img('m1234567'), img(' m2'), img('m2')] }, runs);
    expect(g.items.map((x) => x.id)).toEqual(['m1', 'm2']);
  });

  it('descarta tipos inválidos', () => {
    const g = cleanGallery({ at: 0, items: [{ id: 'm1', type: 'audio' }, { id: 'm2' }, img('m3')] }, runs);
    expect(g.items.map((x) => x.id)).toEqual(['m3']);
  });

  it('acota la proporción y la duración, y no deja duración en las imágenes', () => {
    const g = cleanGallery({ at: 0, items: [img('m1', { ar: 99, dur: 30 }), img('m2', { ar: 0.01 }), img('m3', { ar: 'x' }), vid('m4', { dur: 500 }), vid('m5', { dur: -3 }), vid('m6', { dur: NaN })] }, runs);
    expect(g.items[0]).toEqual({ id: 'm1', type: 'image', ar: 5 });
    expect(g.items[1].ar).toBe(0.2);
    expect(g.items[2].ar).toBe(1);
    expect(g.items[3].dur).toBe(60);
    expect(g.items[4].dur).toBe(0);
    expect(g.items[5].dur).toBe(0);
  });

  it('descarta claves extra', () => {
    const g = cleanGallery({ at: 0, x: 1, items: [{ ...img('m1'), src: 'javascript:alert(1)', css: 'x' }] }, runs);
    expect(Object.keys(g).sort()).toEqual(['at', 'items']);
    expect(Object.keys(g.items[0]).sort()).toEqual(['ar', 'id', 'type']);
  });
});

describe('cleanGallery(): lugar en el texto', () => {
  it('cuenta los párrafos del texto', () => {
    expect(parasOf(runs)).toBe(3);
    expect(parasOf([])).toBe(1);
    expect(parasOf('a\n\nb')).toBe(3);
  });

  it('acota `at` a 0 y a la cantidad de párrafos', () => {
    expect(cleanGallery({ at: -2, items: [img('m1')] }, runs).at).toBe(0);
    expect(cleanGallery({ at: 9, items: [img('m1')] }, runs).at).toBe(3);
    expect(cleanGallery({ at: 2, items: [img('m1')] }, runs).at).toBe(2);
  });

  it('redondea un `at` no entero y, si falta o no es número, la pone abajo', () => {
    expect(cleanGallery({ at: 1.4, items: [img('m1')] }, runs).at).toBe(1);
    expect(cleanGallery({ at: '1', items: [img('m1')] }, runs).at).toBe(3);
    expect(cleanGallery({ items: [img('m1')] }, runs).at).toBe(3);
    expect(cleanGallery({ at: Infinity, items: [img('m1')] }, runs).at).toBe(3);
  });

  it('si desaparecen párrafos, queda después del último', () => {
    expect(cleanGallery({ at: 3, items: [img('m1')] }, [{ t: 'solo uno', s: 'base' }]).at).toBe(1);
  });

  it('galPos(): el carácter donde va la galería', () => {
    // 'uno\ndos\ntres'
    expect(galPos(runs, 0)).toBe(0);
    expect(galPos(runs, 1)).toBe(4);
    expect(galPos(runs, 2)).toBe(8);
    expect(galPos(runs, 3)).toBe(12);
  });

  it('splitRuns() y paraAt()', () => {
    const [a, b] = splitRuns(runs, 8);
    expect(a).toEqual([{ t: 'uno\ndos', s: 'base' }, { t: '\n', s: 't1' }]);
    expect(b).toEqual([{ t: 'tres', s: 't1' }]);
    expect(paraAt(runs, 0)).toBe(1);
    expect(paraAt(runs, 5)).toBe(2);
    expect(paraAt(runs, 12)).toBe(3);
  });
});

describe('clean(): estilo de la galería', () => {
  it('valores por defecto', () => {
    const s = clean({});
    expect([s.galShape, s.galRadius, s.galRatio, s.galFit, s.galWide, s.galDots]).toEqual(['rect', 12, 'orig', 'cover', false, 'dots']);
  });

  it('valida los enums', () => {
    const s = clean({ galShape: 'blob', galRatio: '21:9', galFit: 'fill', galDots: 'bars' });
    expect([s.galShape, s.galRatio, s.galFit, s.galDots]).toEqual(['rect', 'orig', 'cover', 'dots']);
    const t = clean({ galShape: 'heart', galRatio: '9:16', galFit: 'contain', galDots: 'count' });
    expect([t.galShape, t.galRatio, t.galFit, t.galDots]).toEqual(['heart', '9:16', 'contain', 'count']);
  });

  it('acota las esquinas y exige un boolean en galWide', () => {
    expect(clean({ galRadius: 99 }).galRadius).toBe(40);
    expect(clean({ galRadius: -5 }).galRadius).toBe(0);
    expect(clean({ galRadius: '20' }).galRadius).toBe(DEF.galRadius);
    expect(clean({ galWide: 'true' }).galWide).toBe(false);
    expect(clean({ galWide: 1 }).galWide).toBe(false);
    expect(clean({ galWide: true }).galWide).toBe(true);
  });

  it('las paletas y Sorpréndeme no cambian el estilo de la galería', () => {
    const s = clean({ galShape: 'star', galRadius: 30, galRatio: '1:1', galFit: 'contain', galWide: true, galDots: 'none' });
    const keys = ['galShape', 'galRadius', 'galRatio', 'galFit', 'galWide', 'galDots'];
    const pick = (o) => keys.map((k) => o[k]);
    expect(pick(clean(withPalette(s, PALS[1][1])))).toEqual(pick(s));
    for (let i = 0; i < 20; i++) expect(pick(clean(surprise(s)))).toEqual(pick(s));
  });

  it('los estilos completos traen valores de galería acordes', () => {
    const by = Object.fromEntries(PRESETS);
    expect(by.Brutal.galRadius).toBe(0);
    expect(by.Brutal.galWide).toBe(true);
    expect(by.Chicle.galRadius).toBeGreaterThanOrEqual(30);
  });

  it('Sofía, el post de ejemplo Y2K, tiene una galería de tres imágenes entre sus dos párrafos', () => {
    const sofi = SAMPLE.find((p) => p && p.preset === 'Y2K');
    const g = cleanGallery(sofi.gallery, sofi.runs);
    expect(g.items).toHaveLength(3);
    expect(g.at).toBe(1);
    expect(parasOf(sofi.runs)).toBe(2);
  });
});
