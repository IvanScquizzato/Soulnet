import { describe, it, expect } from 'vitest';
import { clean, cleanRuns, cleanAssets, cleanLayer, userFonts, keepFonts, DEF } from './clean.js';
import { STYLE_VERSION, MAX_LEN, fontStack, fontSize } from './constants.js';
import { PRESETS, PALS, withPalette, palOn, surprise } from './presets.js';
import { insertAt, applyRange, applyFont, dropStyle, styleAt } from './runs.js';

const KEYS = Object.keys(DEF).sort();
const png = 'data:image/png;base64,iVBORw0KGgo=';

describe('clean(): entradas inválidas', () => {
  for (const bad of [undefined, null, 42, 'hola', true, [], [1, 2]]) {
    it(`devuelve el estilo por defecto para ${JSON.stringify(bad)}`, () => {
      const s = clean(bad);
      expect(Object.keys(s).sort()).toEqual(KEYS);
      expect(s.font).toBe('inter');
      expect(s.layers.length).toBeGreaterThan(0);
      expect(s.version).toBe(STYLE_VERSION);
    });
  }

  it('descarta claves desconocidas (y nunca acepta CSS libre)', () => {
    const s = clean({ css: 'body{color:red}', html: '<b>x</b>', onclick: 'alert(1)', font: 'inter' });
    expect(s).not.toHaveProperty('css');
    expect(s).not.toHaveProperty('html');
    expect(s).not.toHaveProperty('onclick');
    expect(Object.keys(s).sort()).toEqual(KEYS);
  });

  it('valida enums', () => {
    const s = clean({ font: 'comic sans', align: 'justify', textFx: 'blink', borderStyle: 'groove', borderLayer: 'x', shadow: 'neon' });
    expect(s.font).toBe(DEF.font);
    expect(s.align).toBe(DEF.align);
    expect(s.textFx).toBe(DEF.textFx);
    expect(s.borderStyle).toBe(DEF.borderStyle);
    expect(s.borderLayer).toBe(DEF.borderLayer);
    expect(s.shadow).toBe(DEF.shadow);
  });

  it('acota números fuera de rango y descarta los que no son números', () => {
    const s = clean({ size: 400, tracking: -9, leading: 0, border: 99, radius: -3, pad: 1000, tilt: 45 });
    expect(s).toMatchObject({ size: 40, tracking: -0.05, leading: 1, border: 8, radius: 0, pad: 48, tilt: 4 });
    const t = clean({ size: '20', pad: NaN, tilt: Infinity });
    expect(t).toMatchObject({ size: DEF.size, pad: DEF.pad, tilt: DEF.tilt });
  });

  it('exige colores hex #rrggbb', () => {
    for (const bad of ['red', '#fff', 'rgb(0,0,0)', '#12345g', '#1234567', 123, 'url(x)']) {
      expect(clean({ accent: bad }).accent).toBe(DEF.accent);
    }
    expect(clean({ accent: '#ABCDEF' }).accent).toBe('#abcdef');
  });

  it('booleanos solo si son booleanos', () => {
    expect(clean({ bold: 'true', italic: 1 })).toMatchObject({ bold: false, italic: false });
    expect(clean({ bold: true }).bold).toBe(true);
  });

  it('es idempotente', () => {
    for (const [, p] of PRESETS) expect(clean(p)).toEqual(p);
  });
});

describe('clean(): elementos (layers)', () => {
  it('layers vacía o inválida deja al menos un elemento', () => {
    expect(clean({ layers: [] }).layers).toHaveLength(1);
    expect(clean({ layers: [null, 3, 'x', []] }).layers).toHaveLength(1);
    expect(clean({ layers: [] }).layers[0]).toMatchObject({ kind: 'fig', space: 'post' });
  });

  it('space inválido va a Post', () => {
    expect(clean({ layers: [{ kind: 'color', space: 'cielo' }] }).layers[0].space).toBe('post');
  });

  it('kind inválido pasa a ser figura', () => {
    expect(clean({ layers: [{ kind: 'video' }] }).layers[0].kind).toBe('fig');
  });

  it('acota posiciones según la ubicación', () => {
    const [f, a, p] = clean({ layers: [
      { space: 'feed', x: -5, y: 9 },
      { space: 'around', x: -5, y: 9 },
      { space: 'post', x: 1.5, y: -0.5 },
    ] }).layers;
    expect([f.x, f.y]).toEqual([0, 1]);
    expect([a.x, a.y]).toEqual([-1, 2]);
    expect([p.x, p.y]).toEqual([1, 0]);
    const ar = clean({ layers: [{ space: 'around', x: 1.4, y: -0.3 }] }).layers[0];
    expect([ar.x, ar.y]).toEqual([1.4, -0.3]);
  });

  it('acota tamaño y transición', () => {
    const l = clean({ layers: [{ w: 0, h: 99, soft: 5 }] }).layers[0];
    expect([l.w, l.h, l.soft]).toEqual([0.02, 3, 1]);
  });

  it('front solo vale en Alrededor', () => {
    const [a, p] = clean({ layers: [{ space: 'around', front: true }, { space: 'post', front: true }] }).layers;
    expect(a.front).toBe(true);
    expect(p).not.toHaveProperty('front');
    expect(clean({ layers: [{ space: 'around', front: 'si' }] }).layers[0]).not.toHaveProperty('front');
  });

  it('ordena la lista por ubicación: Fondo, Alrededor, Post (respetando el orden de cada grupo)', () => {
    const ls = clean({ layers: [
      { space: 'post', color: '#000001' }, { space: 'feed', color: '#000002' }, { space: 'around', color: '#000003' },
      { space: 'post', color: '#000004' }, { space: 'feed', color: '#000005' },
    ] }).layers;
    expect(ls.map((l) => l.space)).toEqual(['feed', 'feed', 'around', 'post', 'post']);
    expect(ls.map((l) => l.color)).toEqual(['#000002', '#000005', '#000003', '#000001', '#000004']);
  });

  it('texturas con patrón inválido pasan a puntos', () => {
    const l = clean({ layers: [{ kind: 'tex', tex: 'plaid', alpha: 5, scale: 1, color: 'blue' }] }).layers[0];
    expect(l).toMatchObject({ kind: 'tex', tex: 'dots', alpha: 0.8, scale: 6, color: '#000000' });
  });

  it('campos de texto: quita caracteres de control (menos el salto de línea) y corta en 200', () => {
    const l = clean({ layers: [{ kind: 'text', text: 'a\u0000b\nc\u0007d\te', shape: 'circle', soft: 0.5 }] }).layers[0];
    expect(l.text).toBe('ab\ncde');
    expect(l.shape).toBe('rect');
    expect(l.soft).toBe(0);
    expect(clean({ layers: [{ kind: 'text', text: 'x'.repeat(500) }] }).layers[0].text).toHaveLength(200);
    expect(clean({ layers: [{ kind: 'text', text: 42 }] }).layers[0].text).toBe('');
  });

  it('ts inválido vuelve a base; align inválido a centro', () => {
    const l = clean({ layers: [{ kind: 'text', ts: 'titulo', align: 'justify' }] }).layers[0];
    expect(l.ts).toBe('base');
    expect(l.align).toBe('center');
    expect(clean({ layers: [{ kind: 'text', ts: 't12' }] }).layers[0].ts).toBe('t12');
  });

  it('src inválido queda vacío; fit inválido a cubrir', () => {
    for (const bad of ['http://x.com/a.png', png, 'a', 'a1234567', 7]) {
      expect(clean({ layers: [{ kind: 'image', src: bad }] }).layers[0].src).toBe('');
    }
    const l = clean({ layers: [{ kind: 'image', src: 'a3', fit: 'stretch' }] }).layers[0];
    expect(l).toMatchObject({ src: 'a3', fit: 'cover' });
  });

  it('cleanLayer descarta claves extra', () => {
    const l = cleanLayer({ kind: 'color', style: 'x', onClick: 'y', tex: 'dots' });
    expect(Object.keys(l).sort()).toEqual(['color', 'h', 'kind', 'shape', 'soft', 'space', 'w', 'x', 'y']);
  });
});

describe('clean(): migración de estilos viejos', () => {
  it('bg (lista) va a Post y feedBg a Fondo', () => {
    const s = clean({ bg: [{ shape: 'rect', color: '#111111' }], feedBg: [{ color: '#222222' }] });
    expect(s.layers.map((l) => [l.space, l.color])).toEqual([['feed', '#222222'], ['post', '#111111']]);
  });

  it('bg1 sólido y bg1/bg2 degradado', () => {
    const solid = clean({ bg1: '#abcdef' }).layers.filter((l) => l.space === 'post');
    expect(solid).toHaveLength(1);
    expect(solid[0].color).toBe('#abcdef');
    const grad = clean({ bgType: 'gradient', bg1: '#ffffff', bg2: '#000000', angle: 90 }).layers.filter((l) => l.space === 'post');
    expect(grad).toHaveLength(2);
    expect(grad[1]).toMatchObject({ shape: 'circle', color: '#000000' });
    expect(grad[1].x).toBeCloseTo(1);
  });

  it('textura global pasa a ser un rectángulo que cubre todo el post', () => {
    const s = clean({ bg1: '#ffffff', tex: 'grid', texColor: '#ff0000', texAlpha: 0.3, texScale: 20 });
    const t = s.layers.find((l) => l.kind === 'tex');
    expect(t).toMatchObject({ space: 'post', tex: 'grid', color: '#ff0000', alpha: 0.3, scale: 20, x: 0.5, y: 0.5, w: 1, h: 1, shape: 'rect' });
    expect(clean({ tex: 'nope' }).layers.some((l) => l.kind === 'tex')).toBe(false);
  });

  it('las claves viejas no quedan en el estilo', () => {
    const s = clean({ bg: [], feedBg: [], bg1: '#ffffff', bg2: '#000000', tex: 'dots', texColor: '#000000' });
    for (const k of ['bg', 'feedBg', 'bg1', 'bg2', 'bgType', 'angle', 'tex', 'texColor', 'texAlpha', 'texScale', 'around']) {
      expect(s).not.toHaveProperty(k);
    }
  });

  it('layers gana sobre las claves viejas', () => {
    const s = clean({ layers: [{ color: '#123456' }], bg1: '#ffffff' });
    expect(s.layers).toHaveLength(1);
    expect(s.layers[0].color).toBe('#123456');
  });
});

describe('clean(): estilos de texto', () => {
  it('acepta muchos estilos (sin límite)', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ id: 't' + (i + 1), name: 'E' + i }));
    expect(clean({ textStyles: many }).textStyles).toHaveLength(50);
  });

  it('descarta ids inválidos o repetidos', () => {
    const ts = clean({ textStyles: [{ id: 't1' }, { id: 't1' }, { id: 'x1' }, { id: 't1234567' }, { id: 5 }, null, { id: 't2' }] }).textStyles;
    expect(ts.map((t) => t.id)).toEqual(['t1', 't2']);
  });

  it('quita caracteres de control del nombre y lo corta en 18', () => {
    const [a, b, c] = clean({ textStyles: [
      { id: 't1', name: 'Tí\u0000tu\nlo' }, { id: 't2', name: 'x'.repeat(40) }, { id: 't3', name: '\u0001\u0002' },
    ] }).textStyles;
    expect(a.name).toBe('Título');
    expect(b.name).toHaveLength(18);
    expect(c.name).toBe('Estilo');
  });

  it('valida herencia y rangos', () => {
    const [t] = clean({ textStyles: [{ id: 't1', font: 'papyrus', scale: 9, color: 'red', fx: 'x', tracking: 2, bold: 'yes' }] }).textStyles;
    expect(t).toMatchObject({ font: 'base', scale: 2.5, color: 'text', fx: 'base', tracking: 0.3, bold: false });
    const [u] = clean({ textStyles: [{ id: 't1', color: 'accent', font: 'vt323', fx: 'glow' }] }).textStyles;
    expect(u).toMatchObject({ color: 'accent', font: 'vt323', fx: 'glow' });
  });

  it('sin textStyles usa los de por defecto; una lista vacía queda vacía', () => {
    expect(clean({}).textStyles).toEqual(DEF.textStyles);
    expect(clean({ textStyles: [] }).textStyles).toEqual([]);
  });
});

describe('cleanRuns(): fuente propia de un fragmento (f)', () => {
  it('conserva una fuente bien formada y descarta las mal formadas', () => {
    expect(cleanRuns([{ t: 'a', s: 'base', f: 'mono' }])).toEqual([{ t: 'a', s: 'base', f: 'mono' }]);
    expect(cleanRuns([{ t: 'a', s: 't1', f: 'cmx2abc_9-Z' }])).toEqual([{ t: 'a', s: 't1', f: 'cmx2abc_9-Z' }]);
    expect(cleanRuns([{ t: 'a', s: 'base', f: '<b>' }])).toEqual([{ t: 'a', s: 'base' }]);
    expect(cleanRuns([{ t: 'a', s: 'base', f: 'x'.repeat(41) }])).toEqual([{ t: 'a', s: 'base' }]);
    expect(cleanRuns([{ t: 'a', s: 'base', f: 3 }])).toEqual([{ t: 'a', s: 'base' }]);
  });
  it('une fragmentos contiguos solo si tienen el mismo estilo y la misma fuente', () => {
    expect(cleanRuns([{ t: 'a', s: 'base', f: 'mono' }, { t: 'b', s: 'base', f: 'mono' }, { t: 'c', s: 'base' }]))
      .toEqual([{ t: 'ab', s: 'base', f: 'mono' }, { t: 'c', s: 'base' }]);
  });
  it('applyFont cambia la fuente sin cambiar el estilo de texto; null la quita', () => {
    const r = applyFont([{ t: 'hola', s: 't1' }], 1, 3, 'mono');
    expect(r).toEqual([{ t: 'h', s: 't1' }, { t: 'ol', s: 't1', f: 'mono' }, { t: 'a', s: 't1' }]);
    expect(applyFont(r, 0, 4, null)).toEqual([{ t: 'hola', s: 't1' }]);
    expect(styleAt(r, 2)).toBe('t1@mono');
  });
  it('aplicar un estilo de texto quita la fuente propia; eliminar el estilo la conserva', () => {
    const r = [{ t: 'ab', s: 't1', f: 'mono' }];
    expect(applyRange(r, 0, 2, 't2')).toEqual([{ t: 'ab', s: 't2' }]);
    expect(dropStyle(r, 't1')).toEqual([{ t: 'ab', s: 'base', f: 'mono' }]);
  });
});

describe('cleanRuns()', () => {
  it('rechaza lo que no es lista', () => {
    expect(cleanRuns('hola')).toBeNull();
    expect(cleanRuns(null)).toBeNull();
  });

  it('quita caracteres de control salvo el salto de línea', () => {
    expect(cleanRuns([{ t: 'a\u0000b\nc\td​', s: 'base' }])).toEqual([{ t: 'ab\ncd', s: 'base' }]);
  });

  it('une fragmentos contiguos con el mismo estilo y descarta vacíos', () => {
    expect(cleanRuns([{ t: 'a', s: 'base' }, { t: '', s: 't1' }, { t: 'b', s: 'base' }, { t: 'c', s: 't1' }]))
      .toEqual([{ t: 'ab', s: 'base' }, { t: 'c', s: 't1' }]);
  });

  it('estilos inválidos vuelven a base', () => {
    expect(cleanRuns([{ t: 'x', s: '<b>' }, { t: 'y', s: 7 }])).toEqual([{ t: 'xy', s: 'base' }]);
  });

  it('descarta entradas inválidas', () => {
    expect(cleanRuns([null, 3, { t: 5 }, { s: 'base' }, { t: 'ok' }])).toEqual([{ t: 'ok', s: 'base' }]);
  });

  it('corta en 600 caracteres en total', () => {
    const r = cleanRuns([{ t: 'a'.repeat(400), s: 'base' }, { t: 'b'.repeat(400), s: 't1' }, { t: 'c', s: 'base' }]);
    expect(r.reduce((n, x) => n + x.t.length, 0)).toBe(MAX_LEN);
    expect(r[1].t).toHaveLength(200);
    expect(r).toHaveLength(2);
  });

  it('nunca guarda HTML como formato: el texto queda literal', () => {
    expect(cleanRuns([{ t: '<b>hola</b>', s: 'base' }])).toEqual([{ t: '<b>hola</b>', s: 'base' }]);
  });
});

describe('cleanAssets()', () => {
  it('acepta data URLs de imagen válidos', () => {
    expect(cleanAssets({ a1: png })).toEqual({ a1: png });
  });
  it('descarta ids, tipos y data URLs inválidos', () => {
    const out = cleanAssets({
      a2: 'data:image/svg+xml;base64,PHN2Zz4=',
      a3: 'data:text/html;base64,PGI+',
      a4: 'javascript:alert(1)',
      a5: 'data:image/png;base64,abc def',
      b1: png,
      a6: 5,
    });
    expect(out).toEqual({});
  });
  it('descarta imágenes demasiado grandes', () => {
    const big = 'data:image/png;base64,' + 'A'.repeat(4e6);
    expect(cleanAssets({ a1: big })).toEqual({});
  });
  it('entrada inválida da un mapa vacío', () => {
    expect(cleanAssets(null)).toEqual({});
    expect(cleanAssets([png])).toEqual({});
  });
});

describe('paletas, Sorpréndeme y texto', () => {
  it('una paleta pinta el primer color del post con el principal y no toca el Fondo ni los textos', () => {
    const s = clean({ layers: [
      { space: 'feed', color: '#111111' }, { space: 'around', color: '#222222' },
      { space: 'post', color: '#333333' }, { space: 'post', color: '#444444' },
      { space: 'post', kind: 'tex', color: '#555555' }, { space: 'post', kind: 'text', text: 'x' },
    ] });
    const p = PALS[1][1];
    const t = clean(withPalette(s, p));
    expect(t.layers.map((l) => l.color)).toEqual(['#111111', p.bg2, p.bg1, p.bg2, p.texColor, undefined]);
    expect(palOn(t, p)).toBe(true);
  });

  it('Sorpréndeme da un estilo válido y conserva textos, imágenes, Fondo y estilos de texto', () => {
    const s = clean({ layers: [
      { space: 'feed', color: '#111111' }, { space: 'post', kind: 'text', text: 'hola' }, { space: 'post', kind: 'image', src: 'a1' },
    ] });
    for (let i = 0; i < 30; i++) {
      const t = clean(surprise(s));
      expect(clean(t)).toEqual(t);
      expect(t.layers.find((l) => l.kind === 'text').text).toBe('hola');
      expect(t.layers.some((l) => l.kind === 'image' && l.src === 'a1')).toBe(true);
      expect(t.layers[0]).toMatchObject({ space: 'feed', color: '#111111' });
      expect(t.textStyles).toEqual(s.textStyles);
    }
  });

  it('insertar, aplicar y eliminar estilos sobre el texto', () => {
    let r = [{ t: 'hola mundo', s: 'base' }];
    r = applyRange(r, 5, 10, 't1');
    expect(r).toEqual([{ t: 'hola ', s: 'base' }, { t: 'mundo', s: 't1' }]);
    expect(styleAt(r, 10)).toBe('t1');
    r = insertAt(r, 10, 10, '!', 't1').runs;
    expect(r[1].t).toBe('mundo!');
    expect(dropStyle(r, 't1')).toEqual([{ t: 'hola mundo!', s: 'base' }]);
    expect(insertAt([{ t: 'a'.repeat(600), s: 'base' }], 600, 600, 'xyz', 'base').n).toBe(0);
  });
});

describe('clean(): tipografía del nombre (nameFont)', () => {
  it('por defecto es "base"', () => {
    expect(clean(null).nameFont).toBe('base');
    expect(clean({}).nameFont).toBe('base');
  });
  it('acepta "base" o una de las familias', () => {
    expect(clean({ nameFont: 'caveat' }).nameFont).toBe('caveat');
    expect(clean({ nameFont: 'base' }).nameFont).toBe('base');
  });
  it('descarta valores inválidos', () => {
    expect(clean({ nameFont: 'Comic Sans' }).nameFont).toBe('base');
    expect(clean({ nameFont: 3 }).nameFont).toBe('base');
    expect(clean({ nameFont: '#ffffff' }).nameFont).toBe('base');
  });
});

describe('fuentes agregadas por usuarios', () => {
  const U = 'cmx2ae33t000hacvedgp939p0';
  const V = 'cmx2ae33t000hacvedgp939p1';
  const all = { font: U, nameFont: U, textStyles: [{ id: 't1', name: 'a', font: V }, { id: 't2', name: 'b', font: 'caveat' }] };
  it('valen en Base, en el nombre, en los estilos de texto y en las pestañas', () => {
    const s = clean(all);
    expect(s).toMatchObject({ font: U, nameFont: U });
    expect(s.textStyles.map((t) => t.font)).toEqual([V, 'caveat']);
    expect(clean({ type: 'profile', tabFont: U }).tabFont).toBe(U);
    expect(clean(s)).toEqual(s);
  });
  it('un id mal formado se descarta', () => {
    for (const f of ['papyrus', 'C' + U.slice(1), U + "';}", U + '\n', 'c123', 'c' + 'a'.repeat(40), '__proto__', 'constructor', {}, [U]]) {
      const s = clean({ font: f, nameFont: f, textStyles: [{ id: 't1', font: f }] });
      expect([s.font, s.nameFont, s.textStyles[0].font]).toEqual(['inter', 'base', 'base']);
      expect(clean({ type: 'profile', tabFont: f }).tabFont).toBe('app');
    }
  });
  it('su pila CSS sale del id; lo desconocido se ve en Inter', () => {
    expect(fontStack(U)).toBe(`'f-${U}',system-ui,sans-serif`);
    expect(fontStack('constructor')).toBe(fontStack('inter'));
    expect(fontSize(U)).toBe(fontSize('inter'));
  });
  it('userFonts las junta sin repetir; keepFonts saca las que no existen', () => {
    const s = clean(all);
    expect(userFonts(s)).toEqual([U, V]);
    expect(userFonts(clean(null))).toEqual([]);
    expect(keepFonts(s, new Set([U, V]))).toBe(s);
    const x = keepFonts(s, new Set([V]));
    expect([x.font, x.nameFont, ...x.textStyles.map((t) => t.font)]).toEqual(['inter', 'base', V, 'caveat']);
    const p = keepFonts(clean({ type: 'profile', tabFont: U, textStyles: [{ id: 't1', font: V }] }), new Set());
    expect([p.type, p.tabFont, p.textStyles[0].font]).toEqual(['profile', 'app', 'base']);
  });
});
