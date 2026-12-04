import { describe, expect, it } from 'vitest';
import { SEARCH_TABS, TRAITS, cleanSearch, countFilters, defaultOrder, filtersOf, isEmptySearch, matchRanges, needsMe, ordersOf, searchParams, searchTerms, styleTraits, clean, traitGroups } from './index.js';

const round = (s) => cleanSearch(Object.fromEntries(new URLSearchParams(searchParams(s))));

describe('cleanSearch', () => {
  it('de cualquier cosa sale una búsqueda vacía', () => {
    for (const x of [null, undefined, 3, 'a', [], { q: 4, colores: {}, tab: 'x', like: ['a b'], orden: 'x', nada: '1', __proto__: { q: 'a' } }]) {
      const s = cleanSearch(x);
      expect(s.tab).toBe('posts');
      expect(s.f).toEqual({});
      expect(s.like).toBeNull();
    }
    expect(isEmptySearch(cleanSearch({}))).toBe(true);
  });

  it('descarta opciones desconocidas y repetidas', () => {
    const s = cleanSearch({ colores: 'rojo,nada,rojo,azul,<b>', fuente: 'comic sans', luz: 'clara,oscura', forma: ['star', 'heart'] });
    expect(s.f).toEqual({ colores: ['rojo', 'azul'], luz: ['clara'], forma: ['star', 'heart'] });
    expect(countFilters(s)).toBe(3);
  });

  it('el texto: hasta 100 caracteres y 8 palabras, sin caracteres de control', () => {
    expect(cleanSearch({ q: 'a'.repeat(300) }).q).toHaveLength(100);
    expect(cleanSearch({ q: 'uno dos tres cuatro cinco seis siete ocho nueve diez' }).q).toBe('uno dos tres cuatro cinco seis siete ocho');
    expect(cleanSearch({ q: '  hola\n\t\u0000 que   tal ' }).q).toBe('hola que tal');
  });

  it('hasta 20 opciones por filtro y 5 @usuarios', () => {
    const marco = filtersOf('posts').find((d) => d.id === 'marco').options.map((o) => o[0]);
    const perfil = filtersOf('perfiles').find((d) => d.id === 'perfil').options.map((o) => o[0]);
    expect(perfil.length + marco.length).toBeGreaterThan(20);
    for (const [tab, k, all] of [['posts', 'marco', marco], ['perfiles', 'perfil', perfil]]) expect(cleanSearch({ tab, [k]: [...all, ...all].join(',') }).f[k].length).toBe(Math.min(20, all.length));
    expect(cleanSearch({ de: 'ana,@Bea,carla,dora,elsa,flor,g!,a' }).f.de).toEqual(['ana', 'bea', 'carla', 'dora', 'elsa']);
    expect(cleanSearch({ de: 'ana,cuentas-que-sigo' }).f.de).toEqual(['cuentas-que-sigo']);
  });

  it('las fechas: válidas, y al revés se dan vuelta', () => {
    const f = (o) => cleanSearch({ fecha: 'rango', ...o });
    expect(f({ desde: '2026-05-02', hasta: '2026-01-31' })).toMatchObject({ desde: '2026-01-31', hasta: '2026-05-02', f: { fecha: ['rango'] } });
    expect(f({ desde: '2026-02-31', hasta: 'ayer' })).toMatchObject({ desde: null, hasta: null, f: {} });
    expect(f({ desde: '2026-02-01' })).toMatchObject({ desde: '2026-02-01', hasta: null });
    expect(cleanSearch({ fecha: '7d', desde: '2026-02-01' })).toMatchObject({ desde: null, f: { fecha: ['7d'] } });
  });

  it('el modo: los colores arrancan en Todas y los demás en Cualquiera', () => {
    const s = cleanSearch({ colores: 'rojo,negro', fuente: 'inter,pixel' });
    expect(s.modo).toEqual({});
    expect(traitGroups(s)).toEqual([['color:rojo'], ['color:negro'], ['fuente:inter', 'fuente:pixel']]);
    const t = cleanSearch({ colores: 'rojo,negro', coloresModo: 'cualquiera', fuente: 'inter,pixel', fuenteModo: 'todas', luzModo: 'todas', formaModo: 'x', forma: 'star' });
    expect(t.modo).toEqual({ colores: 'cualquiera', fuente: 'todas' });
    expect(traitGroups(t)).toEqual([['color:rojo', 'color:negro'], ['fuente:inter'], ['fuente:pixel'], ['forma:star']]);
  });

  it('un orden que no vale pasa al de siempre', () => {
    expect(cleanSearch({ orden: 'relevantes' }).orden).toBe('destacados');
    expect(cleanSearch({ orden: 'parecidos' }).orden).toBe('destacados');
    expect(cleanSearch({ orden: 'guardados', q: 'a' }).orden).toBe('relevantes');
    expect(cleanSearch({ q: 'a', orden: 'recientes' }).orden).toBe('recientes');
    expect(cleanSearch({ q: 'a', like: '2f' }).orden).toBe('parecidos');
    expect(cleanSearch({ tab: 'perfiles', like: '2f', orden: 'parecidos' })).toMatchObject({ orden: 'seguidos', like: null });
    expect(cleanSearch({ tab: 'estilos' }).orden).toBe('guardados');
    expect(ordersOf(cleanSearch({ q: 'a' })).map((o) => o[0])).toEqual(['relevantes', 'destacados', 'recientes']);
  });

  it('lo que depende de quién mira', () => {
    for (const x of [{ de: 'cuentas-que-sigo' }, { estilo: 'mis-creados' }, { tab: 'perfiles', relacion: 'sigo' }, { tab: 'estilos', mios: 'no-tengo' }]) expect(needsMe(cleanSearch(x))).toBe(true);
    for (const x of [{}, { de: 'ana' }, { estilo: 'cabc12345' }, { tab: 'estilos', tipo: 'post' }]) expect(needsMe(cleanSearch(x))).toBe(false);
  });

  it('escribir la ruta y volver a leerla da la misma búsqueda', () => {
    const all = {
      q: 'el "sol de la" tarde', like: 'post:cabcdefgh1', orden: 'recientes', vista: 'grilla', fecha: 'rango', desde: '2026-01-01', hasta: '2026-02-01', de: 'ana,bea', estilo: 'cabc12345.3',
      coloresModo: 'cualquiera', fuenteModo: 'todas', tipo: 'todo', tiene: 'fotos,cita', tieneModo: 'todas', relacion: 'sigo', puesto: 'vidrio', crea: 'si', seguidores: '100', mios: 'creados', guardado: '10',
    };
    for (const [tab] of SEARCH_TABS) {
      const looks = Object.fromEntries(filtersOf(tab).filter((d) => d.look).map((d) => [d.id, d.options.slice(0, 2).map((o) => o[0]).join(',')]));
      for (const x of [{ tab }, { tab, ...all }, { tab, ...looks, ...all }, { tab, ...looks }]) {
        const s = cleanSearch(x);
        expect(round(s)).toEqual(s);
        expect(s.orden === defaultOrder(s) || searchParams(s).orden === s.orden).toBe(true);
      }
    }
  });

  it('cada filtro de estética busca rasgos que styleTraits() puede dar', () => {
    // los rasgos de muchos estilos armados con todas las opciones
    const seen = new Set();
    const looks = [...new Set(SEARCH_TABS.flatMap(([t]) => filtersOf(t).filter((d) => d.look)))];
    const want = looks.flatMap((d) => d.options.flatMap((o) => d.look(o[0])));
    const opt = (k) => looks.find((d) => d.id === k).options.map((o) => o[0]);
    const add = (o) => styleTraits(clean(o)).forEach((t) => seen.add(t));
    for (const c of looks.find((d) => d.id === 'colores').options) add({ accent: c[2], layers: [{ kind: 'fig', color: c[2] }] });
    for (const font of opt('fuente')) add({ font });
    for (const textFx of opt('efecto')) add({ textFx });
    for (const shape of opt('forma')) add({ layers: [{ kind: 'fig', shape }], type: 'profile', avShape: shape });
    for (const fx of opt('movimiento').slice(2, 11)) add({ layers: [{ kind: 'fig', anims: [{ fx, by: 'both' }] }] });
    for (const tex of opt('textura')) add({ layers: [{ kind: 'tex', tex }] });
    for (const b of ['solid', 'dashed', 'dotted', 'double']) add({ border: 2, borderStyle: b, tilt: 1 });
    for (const shadow of ['soft', 'hard', 'glow']) add({ shadow });
    for (const radius of [0, 10, 30]) add({ radius });
    for (const layout of ['side', 'center', 'big']) add({ type: 'profile', layout });
    for (const followShape of ['pill', 'rect', 'outline']) add({ type: 'profile', followShape });
    for (const tabMark of ['fill', 'underline', 'outline', 'none']) add({ type: 'profile', tabMark });
    add({ layers: [{ id: 'e1', kind: 'text', text: 'a' }, { id: 'e2', kind: 'fig', in: 'e1' }, { kind: 'image', src: 'a1' }, { kind: 'group' }, { kind: 'fig', space: 'feed' }, { kind: 'fig', space: 'around' }] });
    expect(want.filter((t) => !seen.has(t))).toEqual([]);
    expect(TRAITS.colorMin).toBe(0.15);
  });
});

describe('el texto buscado', () => {
  it('palabras y frases', () => {
    expect(searchTerms('Él «cielo Rojo» "a" ¡@sofi_luna!')).toEqual([
      { words: ['el'], phrase: false }, { words: ['cielo', 'rojo'], phrase: true }, { words: ['a'], phrase: true },
      { words: ['sofi'], phrase: false }, { words: ['luna'], phrase: false },
    ]);
    expect(searchTerms('"sin cerrar')).toEqual([{ words: ['sin'], phrase: false }, { words: ['cerrar'], phrase: false }]);
    expect(searchTerms('¿? 🌙')).toEqual([]);
  });

  it('los rangos caen sobre las palabras, con acentos, mayúsculas y la última a medio escribir', () => {
    const cut = (t, q) => matchRanges(t, q).map(([a, b]) => t.slice(a, b));
    expect(cut('El ATARDECÉR de ayer, atardeceres 🌅 y catarata', 'atar')).toEqual(['ATARDECÉR', 'atardeceres']);
    expect(cut('Canción 🎵 de CANCIÓN', 'cancion')).toEqual(['Canción', 'CANCIÓN']);
    expect(cut('El cielo, rojo. Cielo muy rojo', '"cielo rojo"')).toEqual(['cielo, rojo']);
    expect(cut('cielo rojos', '"cielo rojo"')).toEqual([]);
    expect(cut('œuvre straße', 'oeuvre strasse')).toEqual(['œuvre', 'straße']);
    expect(matchRanges('uno dos', '')).toEqual([]);
  });
});
