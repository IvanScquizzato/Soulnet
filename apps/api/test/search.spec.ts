// La búsqueda (docs/busqueda.md): qué encuentra cada pestaña, los filtros, el orden, las páginas y las sugerencias.
import { SAMPLE, clean } from '@soulnet/model';
import { FeedJobs } from '../src/feed/jobs.js';
import { SEARCH } from '../src/search/config.js';
import { SearchMemory } from '../src/search/memory.js';
import { boost, mostSimilar, postRelevance, styleRelevance, userRelevance } from '../src/search/score.js';
import { SearchLimit } from '../src/search/search.controller.js';
import { searchOf } from '../src/search/text.js';
import { lookOf, refreshVectors } from '../src/style-vectors.js';
import { as, Ctx, makeApp, newPost, newStyle, reset, user, withCookie } from './helpers.js';

let c: Ctx;
beforeAll(async () => { c = await makeApp(); });
afterAll(() => c.app.close());
beforeEach(() => reset(c));

type Params = Record<string, string | number>;
const url = (tab: string, p: Params = {}) => `/search/${tab}?` + new URLSearchParams(Object.entries(p).map(([k, v]): [string, string] => [k, String(v)]));
async function search(tab: 'posts' | 'users' | 'styles' | 'suggest', p: Params = {}, me?: string) {
  const r = await as(c, me).get(url(tab, p));
  expect([r.status, r.body.message]).toEqual([200, undefined]);
  return r.body;
}
const text = (t: string) => ({ text: [{ t, s: 'base' }] });
const texts = async (p: Params, me?: string) => (await search('posts', p, me)).items.map((x: any) => x.text.map((r: any) => r.t).join('')) as string[];
const names = async (p: Params, me?: string) => (await search('users', p, me)).items.map((x: any) => x.username) as string[];
const styles = async (p: Params, me?: string) => (await search('styles', p, me)).items.map((x: any) => x.style.name) as string[];

// un estilo con un post que lo usa
async function styled(me: string, name: string, data: object, t = name) {
  const s = await newStyle(c, me, { name, data });
  const p = await newPost(c, me, s.versions[0].id, text(t));
  return { style: s.id, version: s.versions[0].id, post: p.id as string, key: p.styleVersion as string };
}
async function addVersion(me: string, style: string, data: object, name?: string) {
  const r = await as(c, me).post(`/styles/${style}/versions`, { data, name, basedOn: 1 });
  expect([r.status, r.body.message]).toEqual([201, undefined]);
  return r.body as { id: string; number: number };
}
const publish = async (me: string, style: string, n: number) => expect((await as(c, me).post(`/styles/${style}/versions/${n}/publish`)).status).toBeLessThan(300);
const save = (userId: string, styleId: string) => c.db.savedStyle.create({ data: { userId, styleId } });
const fig = (color: string, o: object = {}) => ({ kind: 'fig', color, ...o });
const card = (color: string, o: object = {}) => ({ accent: color, layers: [fig(color)], ...o });

describe('texto de los posts', () => {
  it('sin acentos ni mayúsculas, con todas las palabras y la última a medio escribir; entre comillas, la frase', async () => {
    const a = await user(c, 'ana');
    const s = await styled(a, 'Uno', {}, 'El ATARDECÉR de ayer, rojo');
    await newPost(c, a, s.version, text('una catarata roja'));
    await newPost(c, a, s.version, text('el cielo rojo de ayer'));
    expect(await texts({ q: 'atar' })).toEqual(['El ATARDECÉR de ayer, rojo']);
    expect(await texts({ q: 'ayér atardecer' })).toEqual(['El ATARDECÉR de ayer, rojo']);
    expect(await texts({ q: 'ayer catarata' })).toEqual([]);
    expect((await texts({ q: 'rojo' })).sort()).toEqual(['El ATARDECÉR de ayer, rojo', 'el cielo rojo de ayer']);
    expect(await texts({ q: '"cielo rojo"' })).toEqual(['el cielo rojo de ayer']);
    expect(await texts({ q: '"rojo cielo"' })).toEqual([]);
    // los signos no son palabras, ni operadores de la consulta
    expect(await texts({ q: "¿? & | ! ' ) :*" })).toEqual([]);
    expect(await texts({ q: "rojo & ' ! (cielo):*" })).toEqual(['el cielo rojo de ayer']);
  });

  it('busca en los fragmentos juntos, y `match` cae sobre las palabras', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    await newPost(c, a, s.versions[0].id, { text: [{ t: '🌅 Atar', s: 'base' }, { t: 'decéres', s: 't1' }, { t: ' y más ATARDECER', s: 'base' }] });
    const { items } = await search('posts', { q: 'atarde' });
    expect(items).toHaveLength(1);
    const t = '🌅 Atardecéres y más ATARDECER';
    expect(items[0].match.map(([x, y]: [number, number]) => t.slice(x, y))).toEqual(['Atardecéres', 'ATARDECER']);
    expect((await search('posts')).items[0].match).toEqual([]);
  });
});

describe('posts', () => {
  it('nunca los borrados; las respuestas, solo con Tipo', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await styled(a, 'Uno', {}, 'post');
    await newPost(c, b, s.version, { ...text('respuesta'), replyToId: s.post });
    const gone = await newPost(c, a, s.version, text('borrado'));
    await as(c, a).del(`/posts/${gone.id}`);
    expect(await texts({})).toEqual(['post']);
    const r = await search('posts', { tipo: 'respuestas' });
    expect(r.items.map((x: any) => [x.text[0].t, x.replyTo.author.username])).toEqual([['respuesta', 'ana']]);
    expect((await texts({ tipo: 'todo' })).sort()).toEqual(['post', 'respuesta']);
  });

  it('de quién, de las cuentas que sigo, de un estilo y de mis estilos', async () => {
    const [a, b, d] = [await user(c, 'ana'), await user(c, 'beto'), await user(c, 'dora')];
    const s1 = await styled(a, 'Uno', {}, 'de ana');
    const s2 = await styled(b, 'Dos', {}, 'de beto');
    await newPost(c, d, s1.version, text('de dora'));
    const v2 = await addVersion(a, s1.style, { font: 'pixel' });
    await newPost(c, a, v2.id, text('de ana v2'));
    await as(c, d).put('/users/beto/follow');
    expect((await texts({ de: 'beto,dora' })).sort()).toEqual(['de beto', 'de dora']);
    expect(await texts({ de: 'nadie' })).toEqual([]);
    expect(await texts({ de: 'cuentas-que-sigo' }, d)).toEqual(['de beto']);
    expect((await texts({ estilo: s1.style })).sort()).toEqual(['de ana', 'de ana v2', 'de dora']);
    expect(await texts({ estilo: `${s1.style}.2` })).toEqual(['de ana v2']);
    expect((await texts({ estilo: 'mis-creados' }, a)).sort()).toEqual(['de ana', 'de ana v2', 'de dora']);
    expect(await texts({ estilo: 'mis-creados' }, b)).toEqual(['de beto']);
    expect(await texts({ estilo: s2.style, de: 'ana' })).toEqual([]);
  });

  it('qué tiene: fotos, videos, cita o solo texto', async () => {
    const a = await user(c, 'ana');
    const s = await styled(a, 'Uno', {}, 'texto');
    const post = (t: string, kinds: string[], quoteId?: string) => {
      const gallery = kinds.length ? { at: 0, items: kinds.map((type, i) => ({ id: `m${i + 1}`, type, ar: 1 })) } : undefined;
      return c.db.post.create({ data: { authorId: a, styleVersionId: s.version, quoteId, ...text(t), gallery, ...searchOf(text(t).text, gallery) } });
    };
    await post('fotos', ['image']);
    await post('videos', ['video']);
    await post('las dos', ['image', 'video']);
    await post('cita', [], s.post);
    const has = async (tiene: string, o: Params = {}) => (await texts({ tiene, ...o })).sort();
    expect(await has('fotos')).toEqual(['fotos', 'las dos']);
    expect(await has('videos')).toEqual(['las dos', 'videos']);
    expect(await has('cita')).toEqual(['cita']);
    expect(await has('texto')).toEqual(['texto']);
    expect(await has('fotos,videos')).toEqual(['fotos', 'las dos', 'videos']);
    expect(await has('fotos,videos', { tieneModo: 'todas' })).toEqual(['las dos']);
  });

  it('por cómo se ven: los colores, todos juntos; los demás, cualquiera', async () => {
    const a = await user(c, 'ana');
    await styled(a, 'rojo', card('#e5484d', { font: 'inter' }));
    await styled(a, 'rojo y negro', { accent: '#e5484d', font: 'pixel', layers: [fig('#e5484d', { w: 0.6, h: 1 }), fig('#000000', { w: 0.5, h: 1 })] });
    await styled(a, 'azul', card('#3e63dd', { font: 'fraunces', border: 2, borderStyle: 'dashed' }));
    expect((await texts({ colores: 'rojo' })).sort()).toEqual(['rojo', 'rojo y negro']);
    expect(await texts({ colores: 'rojo,negro' })).toEqual(['rojo y negro']);
    expect((await texts({ colores: 'negro,azul', coloresModo: 'cualquiera' })).sort()).toEqual(['azul', 'rojo y negro']);
    expect((await texts({ fuente: 'pixel,fraunces' })).sort()).toEqual(['azul', 'rojo y negro']);
    expect(await texts({ fuente: 'pixel,fraunces', fuenteModo: 'todas' })).toEqual([]);
    expect(await texts({ fuente: 'pixel,fraunces', colores: 'azul' })).toEqual(['azul']);
    expect(await texts({ marco: 'borde' })).toEqual(['azul']);
    expect(await texts({ marco: 'borde,borde-dotted', marcoModo: 'todas' })).toEqual([]);
    expect(await texts({ marco: 'borde-dashed,borde-dotted' })).toEqual(['azul']);
  });

  it('por fecha', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const at = (t: string, d: Date) => c.db.post.create({ data: { authorId: a, styleVersionId: s.versions[0].id, publishedAt: d, ...text(t), ...searchOf(text(t).text) } });
    const ago = (h: number) => new Date(Date.now() - h * 3_600_000);
    await at('hoy', ago(1));
    await at('hace 3 días', ago(72));
    await at('hace 2 meses', ago(24 * 60));
    await at('2020', new Date('2020-05-10T23:30:00Z'));
    expect(await texts({ fecha: '24h' })).toEqual(['hoy']);
    expect(await texts({ fecha: '7d', orden: 'recientes' })).toEqual(['hoy', 'hace 3 días']);
    expect(await texts({ fecha: '1a', orden: 'recientes' })).toEqual(['hoy', 'hace 3 días', 'hace 2 meses']);
    expect(await texts({ fecha: 'rango', desde: '2020-05-10', hasta: '2020-05-10' })).toEqual(['2020']);
    expect(await texts({ fecha: 'rango', desde: '2020-05-11', hasta: '2020-06-10' })).toEqual([]);
    expect(await texts({ fecha: 'rango', desde: '2020-06-10', hasta: '2020-05-01' })).toEqual(['2020']);
  });

  it('el orden: destacados, recientes y relevantes, que es el mismo que da la función', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const rows: [string, number, number][] = [['sol sol sol', 0, 1], ['sol', 40, 50], ['sol y sol', 3, 5], ['el sol', 0, 2]];
    for (const [t, points, hours] of rows)
      await c.db.post.create({ data: { authorId: a, styleVersionId: s.versions[0].id, points, publishedAt: new Date(Date.now() - hours * 3_600_000), ...text(t), ...searchOf(text(t).text) } });
    expect(await texts({ q: 'sol', orden: 'recientes' })).toEqual(['sol sol sol', 'el sol', 'sol y sol', 'sol']);
    // (1 + P)^0.8 / (horas + 2)^1.5
    expect(await texts({})).toEqual(['sol sol sol', 'sol y sol', 'el sol', 'sol']);
    const ranks = await c.db.$queryRaw<{ t: string; r: number; p: number }[]>`SELECT "plainText" t, ts_rank_cd("search", to_tsquery('simple', 'sol:*'))::float8 r, "points" p FROM "Post"`;
    expect(ranks.every((x) => x.r > 0)).toBe(true);
    expect(await texts({ q: 'sol' })).toEqual(ranks.sort((x, y) => postRelevance(y.r, y.p) - postRelevance(x.r, x.p)).map((x) => x.t));
  });

  it('buscar no cambia qué se mostró en la feed', async () => {
    const [a, b] = [await user(c, 'ana'), await user(c, 'beto')];
    await styled(a, 'Uno', {});
    await search('posts', {}, b);
    expect(await c.db.feedEntry.count()).toBe(0);
    await as(c, b).get('/feed');
    const before = await c.db.feedEntry.findMany();
    expect(before).toHaveLength(1);
    await search('posts', { q: 'uno' }, b);
    expect(await c.db.feedEntry.findMany()).toEqual(before);
  });
});

describe('páginas', () => {
  it('no repiten ni saltean, también con empates, y llegan hasta 500', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const publishedAt = new Date(Date.now() - 1000);
    await c.db.post.createMany({ data: Array.from({ length: 520 }, (_, i) => ({ authorId: a, styleVersionId: s.versions[0].id, publishedAt, text: [], plainText: `sol ${i}` })) });
    for (const p of [{}, { orden: 'recientes' }, { q: 'sol' }, { vista: 'grilla' }] as Params[]) {
      c.app.get(SearchLimit).searches.clear();
      const ids: string[] = [];
      let cursor = '';
      for (let n = 0; n < 40; n++) {
        const r = await search('posts', { ...p, ...(cursor ? { cursor } : {}) });
        expect(r.items.length).toBeLessThanOrEqual(p.vista ? 24 : 20);
        ids.push(...r.items.map((x: any) => x.id));
        if (!r.next) break;
        cursor = r.next;
      }
      expect([p, ids.length, new Set(ids).size]).toEqual([p, 500, 500]);
    }
  });

  it('un cursor mal formado es como no mandarlo', async () => {
    const a = await user(c, 'ana');
    await styled(a, 'Uno', {});
    for (const cursor of ['x', 'W10', Buffer.from('[1,2,"a","b"]').toString('base64url'), 'a'.repeat(900)]) expect(await texts({ cursor })).toEqual(['Uno']);
  });

  it('un parámetro raro no da error', async () => {
    for (const u of ['?q[a]=1&colores[]=x', '?q=a&q=b', '?colores=__proto__&fuente=constructor', '?orden=x&like=%00&de=%27%3B--', '?q=%00a', '?like=zzzzzzz', '?like=post:noexiste1', '?estilo=noexiste1.99999'])
      for (const t of ['posts', 'users', 'styles', 'suggest']) expect([t, u, (await as(c).get(`/search/${t}${u}`)).status]).toEqual([t, u, 200]);
  });
});

describe('sin sesión', () => {
  it('los filtros que dependen de quién mira dan 401 no_session; lo demás, no', async () => {
    const a = await user(c, 'ana');
    for (const [t, p] of [['posts', { de: 'cuentas-que-sigo' }], ['posts', { estilo: 'mis-creados' }], ['users', { relacion: 'sigo' }], ['styles', { mios: 'tengo' }]] as const) {
      const r = await as(c).get(url(t, p));
      expect([r.status, r.body.code]).toEqual([401, 'no_session']);
      await search(t, p, a);
      await search(t);
    }
  });

  it('hasta 60 búsquedas por minuto por IP, y cada IP aparte', async () => {
    const x = withCookie(c, undefined, '9.9.9.1');
    for (let i = 0; i < SEARCH.requestsPerMinute; i++) await x.get('/search/users');
    const r = await x.get('/search/posts');
    expect([r.status, r.body.code]).toEqual([429, 'too_many']);
    expect((await x.get('/search/suggest?q=a')).status).toBe(200);
    expect((await withCookie(c, undefined, '9.9.9.2').get('/search/posts')).status).toBe(200);
  });
});

describe('perfiles', () => {
  it('por @usuario, nombre visible y bio, con el @usuario exacto primero', async () => {
    const [a, , d] = [await user(c, 'luna'), await user(c, 'sofi_luna'), await user(c, 'dora')];
    await as(c, d).patch('/me', { displayName: 'Dóra Pérez', bio: [{ t: 'Miro la ', s: 'base' }, { t: 'lu', s: 't1' }, { t: 'na llena', s: 'base' }] });
    await as(c, a).put('/users/sofi_luna/follow');
    await as(c, d).put('/users/sofi_luna/follow');
    expect(await names({ q: '@luna' })).toEqual(['luna', 'sofi_luna', 'dora']);
    expect(await names({ q: 'sofi lun' })).toEqual(['sofi_luna']);
    expect(await names({ q: 'PEREZ dora' })).toEqual(['dora']);
    expect(await names({ q: 'ora' })).toEqual([]);
    expect(await names({ q: '"luna llena"' })).toEqual(['dora']);
    expect(await names({ q: '"dora perez"' })).toEqual(['dora']);
    expect(await names({ q: '"dora per"' })).toEqual([]);
    expect((await names({}))[0]).toBe('sofi_luna');
    const x = (await search('users', { q: 'sofi' }, a)).items[0];
    expect(x).toMatchObject({ username: 'sofi_luna', followerCount: 2, followedByMe: true, profileVersion: null });
    expect(JSON.stringify(x)).not.toContain('@soulnet.test');
  });

  it('relación, seguidores, quiénes crean estilos y los que tienen un perfil con estilo', async () => {
    const [a, b, d] = [await user(c, 'ana'), await user(c, 'beto'), await user(c, 'dora')];
    await as(c, a).put('/users/beto/follow');
    await as(c, d).put('/users/ana/follow');
    expect(await names({ relacion: 'sigo' }, a)).toEqual(['beto']);
    expect(await names({ relacion: 'no-sigo' }, a)).toEqual(['dora']);
    expect(await names({ relacion: 'me-siguen' }, a)).toEqual(['dora']);
    expect(await names({ orden: 'recientes' })).toEqual(['dora', 'beto', 'ana']);

    const s = await styled(a, 'Uno', {});
    expect(await names({ crea: 'si' })).toEqual([]); // solo lo usa ella
    await newPost(c, b, s.version);
    expect(await names({ crea: 'si' })).toEqual(['ana']);

    const pv = await addVersion(a, s.style, { type: 'profile', layout: 'big', font: 'pixel' });
    expect(await names({ puesto: 'estilo' })).toEqual([]);
    await as(c, a).patch('/me', { profileVersionId: pv.id });
    expect(await names({ puesto: 'estilo' })).toEqual(['ana']);
    expect((await names({ puesto: 'vidrio' })).sort()).toEqual(['beto', 'dora']);
    expect(await names({ perfil: 'tarjeta-big', fuente: 'pixel' })).toEqual(['ana']);
    expect(await names({ perfil: 'tarjeta-side' })).toEqual([]);
    expect(await names({ estilo: s.style })).toEqual(['ana']);
    const r = await search('users', { puesto: 'estilo' });
    expect(Object.keys(r.versions)).toEqual([r.items[0].profileVersion]);

    for (let i = 0; i < 11; i++) {
      const f = await c.db.user.create({ data: { username: `fan${i}`, displayName: 'x', account: { create: { email: `fan${i}@x.test` } } } });
      await c.db.follow.create({ data: { followerId: f.id, followedId: d } });
    }
    expect(await names({ seguidores: '10' })).toEqual(['dora']);
    expect((await names({}))[0]).toBe('dora');
  });

  it('la relevancia de la base es la de la función', async () => {
    const [a, , d] = [await user(c, 'luz'), await user(c, 'luzbelita'), await user(c, 'carla')];
    await as(c, d).patch('/me', { displayName: 'Luz', bio: [{ t: 'luz y luz', s: 'base' }] });
    await as(c, a).put('/users/luzbelita/follow');
    const rows = await c.db.$queryRaw<{ username: string; a: number; b: number; bio: number; n: number }[]>`
      SELECT "username", similarity(soulnet_plano("username"), 'luz')::float8 a, similarity(soulnet_plano("displayName"), 'luz')::float8 b,
        ts_rank_cd("bioSearch", to_tsquery('simple', 'luz:*'))::float8 bio, (SELECT count(*) FROM "Follow" f WHERE f."followedId" = u."id")::float8 n FROM "User" u`;
    const score = (r: (typeof rows)[0]) => (r.username === 'luz' ? 100 : 0) + userRelevance({ username: r.a, name: r.b, bio: r.bio, followers: r.n });
    expect(await names({ q: 'luz' })).toEqual(rows.sort((x, y) => score(y) - score(x)).map((r) => r.username));
  });
});

describe('estilos', () => {
  it('los filtros de estética los tiene que cumplir todos una misma versión', async () => {
    const a = await user(c, 'ana');
    const s = await styled(a, 'Dos versiones', card('#e5484d', { font: 'inter' }));
    const v2 = await addVersion(a, s.style, card('#3e63dd', { font: 'pixel' }));
    await publish(a, s.style, v2.number);
    expect(await styles({ colores: 'rojo', fuente: 'inter' })).toEqual(['Dos versiones']);
    expect(await styles({ colores: 'rojo', fuente: 'pixel' })).toEqual([]);
    const of = async (p: Params) => (await search('styles', p)).items[0].number;
    expect(await of({ colores: 'azul' })).toBe(2);
    expect(await of({ colores: 'rojo' })).toBe(1);
    expect(await of({})).toBe(1); // la más usada
    await as(c, a).del(`/posts/${s.post}`);
    expect(await of({})).toBe(2); // empatan: la más nueva
  });

  it('las versiones privadas ajenas no aparecen ni hacen aparecer su estilo', async () => {
    const [a, b] = [await user(c, 'ana'), await user(c, 'beto')];
    await newStyle(c, a, { name: 'Secreto', data: { font: 'pixel' } });
    const s = await styled(a, 'Público', { font: 'inter' });
    await addVersion(a, s.style, { font: 'pixel' }, 'Borrador oculto');
    for (const me of [undefined, b]) {
      expect(await styles({}, me)).toEqual(['Público']);
      expect(await styles({ fuente: 'pixel' }, me)).toEqual([]);
      expect(await styles({ q: 'borrador' }, me)).toEqual([]);
      expect(await styles({ q: 'secreto' }, me)).toEqual([]);
      expect((await search('suggest', { q: 'sec' }, me)).styles).toEqual([]);
    }
    expect((await styles({ fuente: 'pixel' }, a)).sort()).toEqual(['Público', 'Secreto']);
    expect(await styles({ q: 'borrador ocu' }, a)).toEqual(['Público']);
    expect((await search('styles', { q: 'secreto' }, a)).items[0]).toMatchObject({ isPublic: false, number: 1, sample: null, style: { author: { username: 'ana' }, saves: 1 } });
  });

  it('tipo, de quién, los míos y cuántos lo guardaron', async () => {
    const [a, b] = [await user(c, 'ana'), await user(c, 'beto')];
    const s1 = await styled(a, 'Uno', {});
    await styled(b, 'Dos', {});
    const pv = await addVersion(a, s1.style, { type: 'profile' });
    await as(c, a).patch('/me', { profileVersionId: pv.id });
    await save(b, s1.style);
    expect(await styles({ tipo: 'perfil' })).toEqual(['Uno']);
    expect((await styles({ tipo: 'post' })).sort()).toEqual(['Dos', 'Uno']);
    expect(await styles({ de: 'beto' })).toEqual(['Dos']);
    expect(await styles({ mios: 'creados' }, a)).toEqual(['Uno']);
    expect(await styles({ mios: 'no-tengo' }, a)).toEqual(['Dos']);
    expect((await styles({ mios: 'tengo' }, b)).sort()).toEqual(['Dos', 'Uno']);
    expect((await styles({ mios: 'creados,no-tengo' }, a)).sort()).toEqual(['Dos', 'Uno']);
    expect(await styles({ mios: 'creados,no-tengo', miosModo: 'todas' }, a)).toEqual([]);
    expect(await styles({ guardado: '10' })).toEqual([]);
    expect((await search('styles', { tipo: 'perfil' })).items[0]).toMatchObject({ profiles: 1, sample: null, sampleUser: { username: 'ana' } });
  });

  it('el orden: más guardados, más usados y recientes; y la relevancia es la de la función', async () => {
    const [a, b] = [await user(c, 'ana'), await user(c, 'beto')];
    const s1 = await styled(a, 'Noche', {});
    const s2 = await styled(a, 'Noche de verano', {});
    await newPost(c, a, s1.version);
    expect(await styles({ orden: 'usados' })).toEqual(['Noche', 'Noche de verano']);
    expect(await styles({ orden: 'recientes' })).toEqual(['Noche de verano', 'Noche']);
    await save(b, s2.style);
    expect(await styles({})).toEqual(['Noche de verano', 'Noche']);
    const rows = await c.db.$queryRaw<{ name: string; s: number; n: number }[]>`SELECT "name", similarity(soulnet_plano("name"), 'noche')::float8 s, (SELECT count(*) FROM "SavedStyle" x WHERE x."styleId" = st."id")::float8 n FROM "Style" st`;
    expect(await styles({ q: 'noche' })).toEqual(rows.sort((x, y) => styleRelevance([y.s], y.n) - styleRelevance([x.s], x.n)).map((r) => r.name));
    expect(await styles({ q: 'noche ver' })).toEqual(['Noche de verano']);
  });

  it('la muestra es el post con más puntos; si se borra, se recalcula al servir', async () => {
    const [a, b] = [await user(c, 'ana'), await user(c, 'beto')];
    const s = await styled(a, 'Uno', {}, 'primero');
    const p2 = await newPost(c, a, s.version, text('con me gusta'));
    await as(c, b).put(`/posts/${p2.id}/like`);
    const sample = async () => (await search('styles')).items[0].sample;
    const stored = async () => (await c.db.styleVersion.findUniqueOrThrow({ where: { id: s.version } })).sampleId;
    expect(await sample()).not.toBeNull(); // todavía sin el proceso programado
    await c.app.get(FeedJobs).run();
    expect(await stored()).toBe(p2.id);
    expect(await sample()).toMatchObject({ id: p2.id, author: { username: 'ana' } });
    await as(c, a).del(`/posts/${p2.id}`);
    expect((await sample()).id).toBe(s.post);
    await c.app.get(FeedJobs).run();
    expect(await stored()).toBe(s.post);
    await as(c, a).del(`/posts/${s.post}`);
    expect(await sample()).toBeNull();
    await c.app.get(FeedJobs).run();
    expect(await stored()).toBeNull();
  });

  it('las versiones de los resultados viajan una vez, y las conocidas no', async () => {
    const a = await user(c, 'ana');
    const s = await styled(a, 'Uno', {});
    const r = await as(c).get('/search/styles');
    expect(Object.keys(r.body.versions)).toEqual([s.key]);
    expect(r.body.files).toEqual({});
    for (const t of ['styles', 'posts', 'suggest?q=uno']) expect((await as(c).get(`/search/${t}`).set('X-Known-Versions', s.key)).body.versions).toEqual({});
  });
});

describe('parecidos', () => {
  const samples = (SAMPLE as any[]).filter(Boolean);

  it('en Estilos, del más parecido al menos y sin el estilo mismo; en Posts, sin el post mismo', async () => {
    const a = await user(c, 'ana');
    const s = await styled(a, 'Original', samples[0].s);
    const twin = await styled(a, 'Gemelo', { ...samples[0].s, pad: (samples[0].s.pad ?? 24) - 2 });
    for (const [i, x] of samples.slice(1).entries()) await styled(a, `Otro ${i}`, x.s);
    const own = await addVersion(a, s.style, samples[0].s);
    await publish(a, s.style, own.number);
    const found = await styles({ like: s.key });
    expect(found[0]).toBe('Gemelo');
    expect(found).not.toContain('Original');

    const p = await texts({ like: s.key });
    expect(p.slice(0, 2)).toEqual(['Original', 'Gemelo']);
    const byPost = await texts({ like: `post:${s.post}` });
    expect(byPost[0]).toBe('Gemelo');
    expect(byPost).not.toContain('Original');
    // con otro orden, filtra igual
    expect((await texts({ like: s.key, orden: 'recientes' })).sort()).toEqual([...p].sort());

    // lo que se publicó después entra con el proceso programado
    await styled(a, 'Trillizo', samples[0].s);
    expect(await styles({ like: twin.key })).not.toContain('Trillizo');
    await c.app.get(FeedJobs).run();
    expect(await styles({ like: twin.key })).toContain('Trillizo');
  });

  it('una privada ajena, un post borrado o algo que no existe no traen nada', async () => {
    const [a, b] = [await user(c, 'ana'), await user(c, 'beto')];
    const s = await styled(a, 'Uno', samples[0].s);
    await newStyle(c, a, { name: 'Privado', data: samples[0].s });
    const key = (await c.db.styleVersion.findFirstOrThrow({ where: { isPublic: false } })).key.toString(36);
    expect(await texts({ like: key }, a)).toEqual(['Uno']);
    expect(await texts({ like: key }, b)).toEqual([]);
    expect(await texts({ like: 'zzzz' })).toEqual([]);
    await as(c, a).del(`/posts/${s.post}`);
    expect(await texts({ like: `post:${s.post}` })).toEqual([]);
  });

  it('mostSimilar: hasta `max`, con parecido de al menos `min`, en orden', () => {
    const vectors = { data: Float32Array.from([1, 0, 0.6, 0.8, 0, 1, 0.8, 0.6]), size: 2 };
    const target = Float32Array.from([1, 0]);
    const r = mostSimilar({ vectors, n: 4, target }, { max: 3, min: 0.5 });
    expect([...r.rows]).toEqual([0, 3, 1]);
    expect(r.similar[1]).toBeCloseTo(0.8);
    expect([...mostSimilar({ vectors, n: 2, target }, { max: 1, min: 0 }).rows]).toEqual([0]);
    expect(boost(0.3, 0)).toBe(1);
  });

  it('la memoria trae solo las públicas de post, sin repetir', async () => {
    const a = await user(c, 'ana');
    await styled(a, 'Uno', {});
    await newStyle(c, a, { name: 'Privado' });
    const m = c.app.get(SearchMemory);
    expect((await m.get()).ids).toHaveLength(1);
    await styled(a, 'Dos', {});
    await m.refresh();
    expect((await m.refresh()).ids).toHaveLength(2);
  });
});

describe('sugerencias', () => {
  it('hasta 3 de cada tipo, por prefijo', async () => {
    const ids: string[] = [];
    for (const n of ['sol_uno', 'sol_dos', 'sol_tres', 'sol_cuatro', 'parasol']) ids.push(await user(c, n));
    await as(c, ids[0]).put('/users/sol_cuatro/follow');
    await as(c, ids[4]).patch('/me', { displayName: 'Sólo yo' });
    const s = await styled(ids[0], 'Sol de noche', {});
    for (const n of ['Sol', 'Sólido', 'Sol y sombra', 'Girasol']) await styled(ids[0], n, {});
    const r = await search('suggest', { q: '@sol' });
    expect(r.users).toHaveLength(3);
    expect(r.users[0].username).toBe('sol_cuatro');
    expect(r.styles).toHaveLength(3);
    expect(r.styles.every((x: any) => /^s[oó]l/i.test(x.name) && r.versions[x.version])).toBe(true);
    const one = await search('suggest', { q: 'sol de n' });
    expect(one.styles).toMatchObject([{ id: s.style, name: 'Sol de noche', author: { username: 'sol_uno' }, version: s.key }]);
    expect((await search('suggest', { q: 'sólo' })).users.map((u: any) => u.username)).toEqual(['parasol']);
    expect(await search('suggest', { q: '' })).toMatchObject({ users: [], styles: [] });
  });
});

describe('los rasgos', () => {
  it('se calculan al crear la versión, y el script recalcula los de otra fórmula', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a, { data: card('#e5484d') });
    const p = await addVersion(a, s.id, { type: 'profile', layout: 'big' });
    const of = (id: string) => c.db.styleVersion.findUniqueOrThrow({ where: { id } });
    expect((await of(s.versions[0].id)).traits).toEqual(expect.arrayContaining(['tipo:post', 'color:rojo']));
    expect(await of(p.id)).toMatchObject({ vector: [], traits: expect.arrayContaining(['tipo:perfil', 'tarjeta:big']) });
    await c.db.styleVersion.updateMany({ data: { traits: [], traitsVersion: 0 } });
    expect(await refreshVectors(c.db)).toBe(2);
    expect((await of(p.id)).traits).toEqual(lookOf(clean({ type: 'profile', layout: 'big' })).traits);
    expect(await refreshVectors(c.db)).toBe(0);
  });
});
