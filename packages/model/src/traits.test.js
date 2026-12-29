import { describe, expect, it } from 'vitest';
import { SAMPLE, clean, colorName, styleTraits } from './index.js';

const fig = (color, o = {}) => ({ kind: 'fig', color, ...o });
const traits = (raw) => styleTraits(clean(raw));
// un acento gris: pesa 0.25 de neutro
const G = '#808080';

describe('styleTraits', () => {
  it('el mismo estilo da siempre los mismos rasgos, sin repetir', () => {
    for (const p of SAMPLE.filter(Boolean)) {
      const a = traits(p.s);
      expect(a).toEqual(styleTraits(clean(clean(p.s))));
      expect(new Set(a).size).toBe(a.length);
      expect(a.every((t) => /^[a-z0-9-]+(:[a-z0-9-]+)?$/.test(t))).toBe(true);
    }
    expect(traits(null)).toContain('tipo:post');
  });

  it('los 11 colores, por tono, y los neutros por luminosidad', () => {
    const is = { '#e5484d': 'rojo', '#ff0033': 'rojo', '#f2811d': 'naranja', '#f5d90a': 'amarillo', '#46a758': 'verde', '#12b5c9': 'cian', '#3e63dd': 'azul', '#8e4ec6': 'violeta', '#e93d82': 'rosa', '#f5f5f5': 'blanco', '#8b8d98': 'gris', '#0b0b0e': 'negro' };
    for (const [hex, n] of Object.entries(is)) expect([hex, colorName(hex)]).toEqual([hex, n]);
  });

  it('un color cuenta desde el 15% del total', () => {
    // el acento pesa 0.25 y la figura grande 1: hacen falta 0.2206 para el 15% del total
    const has = (w) => traits({ accent: G, layers: [fig('#ffffff', { w: 1, h: 1 }), fig('#e5484d', { w, h: 1 })] }).includes('color:rojo');
    expect(has(0.23)).toBe(true);
    expect(has(0.21)).toBe(false);
    // dos rojos distintos se suman
    expect(traits({ accent: G, layers: [fig('#ffffff', { w: 1, h: 1 }), fig('#e5484d', { w: 0.12, h: 1 }), fig('#d00000', { w: 0.12, h: 1 })] })).toContain('color:rojo');
  });

  it('la luz es la de la tarjeta, y sin nada dentro no hay', () => {
    expect(traits({ layers: [fig('#ffffff'), fig('#000000', { space: 'feed' })] })).toContain('luz:clara');
    expect(traits({ layers: [fig('#101010'), fig('#ffffff', { space: 'feed' })] })).toContain('luz:oscura');
    expect(traits({ layers: [fig('#ffffff', { space: 'feed' })] }).filter((t) => t.startsWith('luz:'))).toEqual([]);
  });

  it('colorido y apagado', () => {
    expect(traits({ accent: '#ff0000', layers: [fig('#0000ff')] })).toContain('colorido');
    expect(traits({ accent: G, layers: [fig('#222222')] })).toContain('apagado');
  });

  it('tipografías y efectos de Base, del nombre y de los estilos de texto', () => {
    const t = traits({ font: 'fraunces', nameFont: 'pixel', textFx: 'none', textStyles: [{ id: 't1', name: 'a', font: 'bungee', fx: 'glow' }, { id: 't2', name: 'b', font: 'base', fx: 'base' }] });
    expect(t.filter((x) => x.startsWith('fuente:')).sort()).toEqual(['fuente:bungee', 'fuente:fraunces', 'fuente:pixel']);
    expect(t.filter((x) => x.startsWith('efecto:'))).toEqual(['efecto:glow']);
    // las que agregan los usuarios no suman: se busca solo por las 13
    expect(traits({ font: 'cmx2ae33t000hacvedgp939p0' }).filter((x) => x.startsWith('fuente:'))).toEqual([]);
  });

  it('elementos, formas, texturas, ubicación y letras rellenas', () => {
    const t = traits({
      layers: [
        { id: 'e1', kind: 'text', text: 'hola', space: 'post' },
        { id: 'e2', kind: 'tex', tex: 'dots', shape: 'star', in: 'e1' },
        fig('#ff0000', { id: 'e3', space: 'around', shape: 'heart' }),
        fig('#ff0000', { id: 'e4', space: 'feed', shape: 'rect' }),
      ],
    });
    for (const x of ['letras-rellenas', 'elemento:text', 'elemento:tex', 'elemento:fig', 'textura:dots', 'forma:star', 'forma:heart', 'lugar:fondo', 'lugar:alrededor']) expect(t).toContain(x);
    expect(traits({ layers: [fig('#ff0000', { id: 'e1' }), fig('#00ff00', { id: 'e2', in: 'e1' })] })).not.toContain('letras-rellenas');
  });

  it('sin animaciones es quieto; `both` suma los dos', () => {
    const still = traits({ layers: [fig('#ff0000')] });
    expect(still).toContain('quieto');
    expect(still.some((x) => x.startsWith('anim'))).toBe(false);
    const t = traits({ layers: [fig('#ff0000', { anims: [{ fx: 'spin', by: 'both' }] })] });
    for (const x of ['animado', 'anim:spin', 'anim-por:time', 'anim-por:scroll']) expect(t).toContain(x);
    expect(t).not.toContain('quieto');
  });

  it('marco', () => {
    expect(traits({ border: 2, borderStyle: 'dashed', shadow: 'hard', tilt: -2, radius: 0 })).toEqual(expect.arrayContaining(['borde:dashed', 'sombra:hard', 'inclinado', 'esquinas:rectas']));
    const t = traits({ border: 0, borderStyle: 'dashed', shadow: 'none', tilt: 0, radius: 16 });
    expect(t).toContain('esquinas:redondeadas');
    expect(t.some((x) => /^(borde|sombra|inclinado)/.test(x))).toBe(false);
    expect(traits({ radius: 17 })).toContain('esquinas:muy-redondeadas');
  });

  it('un estilo de perfil suma los suyos', () => {
    const t = traits({ type: 'profile', layout: 'big', avShape: 'hex', followShape: 'rect', tabMark: 'underline', tabFont: 'caveat' });
    expect(t).toEqual(expect.arrayContaining(['tipo:perfil', 'tarjeta:big', 'avatar:hex', 'seguir:rect', 'pestanas:underline', 'fuente:caveat']));
    expect(traits({ type: 'profile', tabFont: 'app' }).filter((x) => x.startsWith('fuente:'))).toEqual(['fuente:inter']);
    expect(traits({}).some((x) => /^(tarjeta|avatar|seguir|pestanas):/.test(x))).toBe(false);
  });
});
