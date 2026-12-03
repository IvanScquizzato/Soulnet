import { describe, it, expect } from 'vitest';
import { clean, cleanRuns, DEF, DEF_PROFILE, PROFILE_ONLY, POST_ONLY } from './clean.js';
import { MAX_BIO } from './constants.js';
import { postToProfile, profileToPost, asType } from './profile.js';
import { autoOn, followLook, profileContrast, tabColors } from './color.js';
import { PRESETS, PALS, look, palOn, presetWith, surprise, withPalette } from './presets.js';
import { resolveKeep } from './keep.js';

const P = (o = {}) => clean({ type: 'profile', ...o });
const fig = (id, space, o = {}) => ({ kind: 'fig', id, space, color: '#112233', x: 0.5, y: 0.5, w: 0.5, h: 0.5, ...o });
const keys = (o) => Object.keys(o).sort();

describe('clean(): tipo de estilo', () => {
  it('un `type` inválido o ausente da post', () => {
    for (const type of [undefined, null, 'perfil', 1, {}]) expect(clean({ type }).type).toBe('post');
    expect(clean(null).type).toBe('post');
    expect(P().type).toBe('profile');
  });
  it('las claves de perfil en un estilo de post se quitan', () => {
    const s = clean({ layout: 'big', nameTs: 't1', avSize: 80, tabGap: 4, followColor: '#ff0000' });
    expect(keys(s)).toEqual(keys(DEF));
    for (const k of Object.keys(PROFILE_ONLY)) expect(s).not.toHaveProperty(k);
  });
  it('la galería y nameFont en uno de perfil se quitan', () => {
    const s = P({ nameFont: 'caveat', galRadius: 3, galWide: true });
    expect(keys(s)).toEqual(keys(DEF_PROFILE));
    for (const k of POST_ONLY) expect(s).not.toHaveProperty(k);
  });
  it('limpiar dos veces da lo mismo', () => {
    const s = P({ layout: 'center', layers: [fig('e1', 'tabs'), fig('e2', 'post')] });
    expect(clean(s)).toEqual(s);
    expect(clean(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});

describe('clean(): elementos dentro de las pestañas', () => {
  it('en un post, `space: "tabs"` se quita con lo que tiene dentro', () => {
    const s = clean({ layers: [fig('e1', 'post'), fig('e2', 'tabs'), fig('e3', 'post', { in: 'e2' }), fig('e4', 'post', { in: 'e3' })] });
    expect(s.layers.map((l) => l.id)).toEqual(['e1']);
  });
  it('si no queda ninguno, queda un rectángulo', () => {
    expect(clean({ layers: [fig('e7', 'tabs')] }).layers).toMatchObject([{ kind: 'fig', space: 'post', shape: 'rect', w: 1, h: 1 }]);
  });
  it('en un perfil van últimos, con posiciones de 0 a 1 y sin `front`; lo de adentro hereda la ubicación', () => {
    const s = P({ layers: [fig('e1', 'tabs', { x: 2, y: -1, front: true }), fig('e2', 'post', { in: 'e1' }), fig('e3', 'around'), fig('e4', 'feed')] });
    expect(s.layers.map((l) => [l.id, l.space])).toEqual([['e4', 'feed'], ['e3', 'around'], ['e1', 'tabs'], ['e2', 'tabs']]);
    expect(s.layers[2]).toMatchObject({ x: 1, y: 0 });
    expect(s.layers[2]).not.toHaveProperty('front');
  });
  it('sin elementos, hay un rectángulo en la tarjeta y otro en las pestañas; una lista vacía deja al menos uno', () => {
    const at = (sp) => P().layers.filter((l) => l.space === sp).length;
    expect([at('post'), at('tabs')]).toEqual([1, 1]);
    expect(P({ layers: [] }).layers).toHaveLength(1);
  });
});

describe('clean(): claves de perfil', () => {
  it('enums inválidos', () => {
    const bad = { layout: 'x', avShape: 'blob', followShape: 1, tabFont: 'Comic Sans', tabMark: 'x', tabBorderStyle: 'x', tabBorderLayer: 'x', tabShadow: 'x', nameTs: 'titulo', tabBold: 'si', tabUpper: 1 };
    const s = P(bad);
    for (const k of Object.keys(bad)) expect(s[k], k).toBe(DEF_PROFILE[k]);
    expect(P({ tabFont: 'base' }).tabFont).toBe('base');
    expect(P({ tabFont: 'vt323' }).tabFont).toBe('vt323');
    expect(P({ nameTs: 't99' }).nameTs).toBe('t99'); // no existe: se ve como Base
  });
  it('números fuera de rango', () => {
    const hi = P({ avSize: 999, avRing: 99, tabGap: 99, tabBorder: 99, tabRadius: 99, tabMarkRadius: 99, tabTilt: 99 });
    expect(hi).toMatchObject({ avSize: 120, avRing: 6, tabGap: 32, tabBorder: 8, tabRadius: 26, tabMarkRadius: 22, tabTilt: 4 });
    const lo = P({ avSize: 1, avRing: -1, tabGap: -1, tabBorder: -1, tabRadius: -1, tabMarkRadius: -1, tabTilt: -99 });
    expect(lo).toMatchObject({ avSize: 40, avRing: 0, tabGap: 0, tabBorder: 0, tabRadius: 0, tabMarkRadius: 0, tabTilt: -4 });
    expect(P({ avSize: NaN, tabGap: '4' })).toMatchObject({ avSize: 64, tabGap: 12 });
  });
  it('colores: un hex o su palabra', () => {
    const bad = P({ followColor: 'text', followText: 'accent', tabMarkColor: 'auto', tabOn: 'accent', tabOff: 'auto', avRingColor: 'red', tabBorderColor: 'accent' });
    expect(bad).toMatchObject({ followColor: 'accent', followText: 'auto', tabMarkColor: 'accent', tabOn: 'auto', tabOff: 'text', avRingColor: 'accent', tabBorderColor: '#1b1d1c' });
    expect(P({ followColor: '#FF00AA', tabMarkColor: 'text', tabOn: '#000000' })).toMatchObject({ followColor: '#ff00aa', tabMarkColor: 'text', tabOn: '#000000' });
  });
});

describe('bio', () => {
  it('hasta 300 caracteres', () => {
    const r = cleanRuns([{ t: 'a'.repeat(200), s: 'base' }, { t: 'b'.repeat(200), s: 't1' }], MAX_BIO);
    expect(r.map((x) => x.t.length)).toEqual([200, 100]);
  });
  it('conserva estilos que no existen (se ven como Base) y descarta los mal formados', () => {
    expect(cleanRuns([{ t: 'a', s: 't9' }, { t: 'b', s: 'x' }], MAX_BIO)).toEqual([{ t: 'a', s: 't9' }, { t: 'b', s: 'base' }]);
  });
});

describe('convertir entre post y perfil', () => {
  const post = clean({
    font: 'fraunces', nameFont: 'caveat', galRadius: 3, border: 4, text: '#101010', accent: '#cc0044',
    layers: [fig('e1', 'feed'), fig('e2', 'around', { front: true, anims: [{ fx: 'float' }] }), { ...fig('e3', 'post'), kind: 'tex' }, fig('e4', 'post', { color: '#abcdef' }), fig('e5', 'post', { in: 'e4' })],
  });
  it('de post a perfil', () => {
    const p = postToProfile(post);
    expect(p).toMatchObject({ type: 'profile', layout: 'side', avShape: 'circle', avSize: 64, avRing: 0, followShape: 'pill', followColor: 'accent', tabMark: 'fill', tabFont: 'app' });
    expect(p.layers.slice(0, -1)).toEqual(post.layers);
    expect(p.layers.at(-1)).toMatchObject({ kind: 'fig', space: 'tabs', shape: 'rect', color: '#abcdef', w: 1, h: 1 });
    expect(p.textStyles.find((t) => t.id === p.nameTs)).toEqual({ id: 't3', name: 'Nombre', font: 'caveat', scale: 1.4, color: 'accent', bold: true, italic: false, upper: false, tracking: 0, fx: 'base' });
    expect(clean(p)).toEqual(p);
  });
  it('reusa un estilo de texto idéntico salvo el nombre', () => {
    const s = clean({ ...post, textStyles: [{ id: 't5', name: 'Firma', font: 'caveat', scale: 1.4, color: 'accent', bold: true }] });
    const p = postToProfile(s);
    expect(p.nameTs).toBe('t5');
    expect(p.textStyles).toEqual(s.textStyles);
  });
  it('de perfil a post: se descarta lo de las pestañas y nameFont sale del estilo del nombre', () => {
    const p = P({
      nameTs: 't1', textStyles: [{ id: 't1', name: 'N', font: 'vt323' }],
      layers: [fig('e1', 'post'), fig('e2', 'tabs'), fig('e3', 'tabs', { in: 'e2' })],
    });
    const s = profileToPost(p);
    expect(s).toMatchObject({ type: 'post', nameFont: 'vt323', galRadius: DEF.galRadius });
    expect(s.layers.map((l) => l.id)).toEqual(['e1']);
    expect(profileToPost(P({ nameTs: 'base' })).nameFont).toBe('base');
    expect(profileToPost(P({ nameTs: 't77' })).nameFont).toBe('base');
  });
  it('ida y vuelta conserva lo compartido', () => {
    const back = profileToPost(postToProfile(post));
    const { textStyles, ...rest } = back;
    const { textStyles: ts, galRadius, ...orig } = post;
    expect(rest).toEqual({ ...orig, galRadius: DEF.galRadius });
    expect(textStyles.slice(0, ts.length)).toEqual(ts);
  });
  it('un estilo del tipo pedido no cambia', () => {
    const p = postToProfile(post);
    expect(asType(post, 'post')).toBe(post);
    expect(asType(p, 'profile')).toBe(p);
  });
  it('todos los estilos completos se convierten a un perfil válido', () => {
    for (const [n, s] of PRESETS) {
      const p = postToProfile(s);
      expect(clean(p), n).toEqual(p);
      const mine = presetWith(p, [], []);
      expect(mine.textStyles.some((t) => t.id === mine.nameTs), n).toBe(true);
      expect(look(clean(mine)), n).toBe(look(p));
    }
  });
});

describe('colores del perfil', () => {
  it('Automático da blanco o casi negro', () => {
    expect(autoOn('#000000')).toBe('#ffffff');
    expect(autoOn('#ffe600')).not.toBe('#ffffff');
  });
  it('"Siguiendo" se ve al revés que "Seguir"', () => {
    const s = P({ accent: '#112233' });
    expect(followLook(s)).toMatchObject({ outline: false, color: '#112233', text: '#ffffff' });
    expect(followLook(s, true)).toMatchObject({ outline: true, text: '#112233' });
    expect(followLook(P({ followShape: 'outline' }), true).outline).toBe(false);
  });
  it('el rótulo elegido, según el indicador', () => {
    const s = { accent: '#ff0000', text: '#222222' };
    expect(tabColors(P({ ...s, tabMark: 'underline' })).on).toBe('#222222');
    expect(tabColors(P({ ...s, tabMark: 'none' })).on).toBe('#ff0000');
    expect(tabColors(P({ ...s, tabMark: 'none', tabOn: '#00ff00' })).on).toBe('#00ff00');
  });
  it('el contraste mira la bio, el nombre, los rótulos y el botón', () => {
    const ok = P({ text: '#000000', accent: '#1a1a8a' });
    expect(profileContrast(ok)).toBeGreaterThan(4.5);
    expect(profileContrast(P({ ...ok, tabOff: '#ffffff' }))).toBeLessThan(1.5);
    expect(profileContrast(P({ ...ok, followText: '#1a1a8a' }))).toBeLessThan(1.1);
    const ts = [{ id: 't1', name: 'x', color: '#ffffff' }];
    expect(profileContrast(P({ ...ok, textStyles: ts, nameTs: 't1' }))).toBeLessThan(1.1);
    expect(profileContrast(P({ ...ok, textStyles: ts }), [{ t: 'a', s: 't1' }])).toBeLessThan(1.1);
  });
});

describe('paletas y Sorpréndeme en un perfil', () => {
  it('la primera figura de la tarjeta y la de las pestañas llevan el color principal', () => {
    const s = P({ layers: [fig('e1', 'feed'), fig('e2', 'post'), fig('e3', 'post'), fig('e4', 'tabs'), fig('e5', 'tabs')] });
    const [, pal] = PALS[1];
    const r = withPalette(s, pal);
    expect(r.layers.map((l) => l.color)).toEqual(['#112233', pal.bg1, pal.bg2, pal.bg1, pal.bg2]);
    expect(palOn(r, pal)).toBe(true);
  });
  it('Sorpréndeme da un perfil válido y conserva lo de Fondo y Alrededor, los textos y las imágenes', () => {
    const s = P({ layers: [fig('e1', 'feed'), fig('e2', 'around'), fig('e3', 'post'), { kind: 'text', id: 'e4', space: 'tabs', text: 'hola', w: 0.2, h: 0.5 }, fig('e5', 'tabs')] });
    for (let i = 0; i < 40; i++) {
      const r = clean(surprise(s));
      expect(r.type).toBe('profile');
      expect(r.layers.slice(0, 2)).toEqual(s.layers.slice(0, 2));
      expect(r.layers.find((l) => l.kind === 'text')).toMatchObject({ id: 'e4', space: 'tabs' });
      expect(r.layers.some((l) => l.space === 'tabs' && l.kind === 'fig')).toBe(true);
    }
  });
});

describe('mantener la forma en las pestañas', () => {
  it('la referencia es la barra', () => {
    const s = P({ layers: [fig('e1', 'tabs', { keep: true, h: 0.1 })] });
    const r = resolveKeep(s, { W: 366, H: 200 }, null, { W: 366, H: 52 });
    expect(r.s.layers[0].h).toBeCloseTo((0.1 * 366) / 52);
  });
});
