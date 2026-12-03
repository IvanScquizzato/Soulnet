// Versiones de estilo que se mandan una sola vez: X-Known-Versions, `versions` y GET /versions/:key.
import request from 'supertest';
import { as, Ctx, ORIGIN, makeApp, newPost, newStyle, reset, styleData, user } from './helpers.js';

let c: Ctx;
beforeAll(async () => { c = await makeApp(); });
afterAll(async () => { await c.app.close(); });
beforeEach(async () => { await reset(c); });

const KNOWN = 'X-Known-Versions';

// Dos usuarios, cada uno con un estilo, y la clave de la versión 1 de cada uno (ya pública, con un post).
async function setup() {
  const a = await user(c, 'ana');
  const b = await user(c, 'beto');
  const sa = await newStyle(c, a);
  const sb = await newStyle(c, b, { data: styleData({ font: 'inter' }) });
  const pa = await newPost(c, a, sa.versions[0].id);
  const pb = await newPost(c, b, sb.versions[0].id);
  return { a, b, sa, sb, pa, pb, ka: pa.styleVersion as string, kb: pb.styleVersion as string };
}

describe('versions en las respuestas', () => {
  it('sin X-Known-Versions vienen todas las que usan los posts, una sola vez cada una', async () => {
    const { a, sa, ka, kb } = await setup();
    await newPost(c, a, sa.versions[0].id); // otro post con la misma versión
    const r = await as(c).get('/users/ana/posts');
    expect(r.body.items).toHaveLength(2);
    expect(r.body.items.every((p: any) => p.styleVersion === ka)).toBe(true);
    expect(Object.keys(r.body.versions)).toEqual([ka]);
    // solo lo que no cambia nunca
    expect(Object.keys(r.body.versions[ka]).sort()).toEqual(['data', 'id', 'images', 'key', 'name', 'number', 'styleId', 'type']);
    expect(r.body.versions[ka]).toMatchObject({ key: ka, id: sa.versions[0].id, styleId: sa.id, number: 1, name: null, images: {} });
    expect(ka).not.toBe(kb);
  });

  it('con todas conocidas, versions es {}; con algunas, vienen solo las que faltan', async () => {
    const { pa, ka, kb } = await setup();
    const p = (await as(c).get('/users/beto/posts').set(KNOWN, kb)).body;
    expect(p.versions).toEqual({});
    expect(p.items[0].styleVersion).toBe(kb);
    const single = (await as(c).get(`/posts/${pa.id}`).set(KNOWN, `${kb},${ka}`)).body;
    expect(single.versions).toEqual({});
    expect(single.post.styleVersion).toBe(ka);
  });

  it('ignora sin error las claves mal formadas y las que pasan de 200', async () => {
    const { ka } = await setup();
    const bad = (await as(c).get('/users/ana/posts').set(KNOWN, 'ZZ, -1,<b>,,0,' + 'x'.repeat(50))).body;
    expect(Object.keys(bad.versions)).toEqual([ka]);
    // la clave conocida está en el lugar 201: no cuenta
    const many = Array.from({ length: 200 }, (_, i) => (100000 + i).toString(36));
    const r = await as(c).get('/users/ana/posts').set(KNOWN, [...many, ka].join(','));
    expect(r.status).toBe(200);
    expect(Object.keys(r.body.versions)).toEqual([ka]);
    // en los primeros 200, sí
    expect((await as(c).get('/users/ana/posts').set(KNOWN, [ka, ...many].join(','))).body.versions).toEqual({});
  });

  it('cuentan también la versión de la cita y la del post respondido', async () => {
    const { a, sa, pb, ka, kb } = await setup();
    // ana cita a beto: el post de ana usa ka y la cita usa kb
    const q = await as(c, a).post('/posts', { styleVersionId: sa.versions[0].id, text: [{ t: 'x', s: 'base' }], quoteId: pb.id });
    expect(q.body.post.quote.styleVersion).toBe(kb);
    expect(Object.keys(q.body.versions).sort()).toEqual([ka, kb].sort());
    expect(Object.keys((await as(c).get(`/posts/${q.body.post.id}`).set(KNOWN, ka)).body.versions)).toEqual([kb]);
    // las respuestas de ana en su perfil llevan el post al que responden (de beto)
    await newPost(c, a, sa.versions[0].id, { replyToId: pb.id });
    const rs = (await as(c).get('/users/ana/replies').set(KNOWN, ka)).body;
    expect(rs.items[0].replyTo.styleVersion).toBe(kb);
    expect(Object.keys(rs.versions)).toEqual([kb]);
  });

  it('un post borrado no lleva versión ni la suma', async () => {
    const { a, pa } = await setup();
    await as(c, a).del(`/posts/${pa.id}`);
    const r = (await as(c).get(`/posts/${pa.id}`)).body;
    expect(r.post.deleted).toBe(true);
    expect(r.post.styleVersion).toBeUndefined();
    expect(r.versions).toEqual({});
    expect((await as(c).get('/users/ana/posts')).body.versions).toEqual({});
  });

  it('vale en la feed, en "Siguiendo" y en las respuestas de un post', async () => {
    const { a, b, sb, pa, kb } = await setup();
    await as(c, a).put('/users/beto/follow');
    expect(Object.keys((await as(c, a).get('/feed/following')).body.versions)).toEqual([kb]);
    expect(Object.keys((await as(c, a).get('/feed')).body.versions)).toEqual([kb]); // el post de beto
    expect((await as(c, a).get('/feed').set(KNOWN, kb)).body.versions).toEqual({});
    await newPost(c, b, sb.versions[0].id, { replyToId: pa.id });
    const r = (await as(c).get(`/posts/${pa.id}/replies`)).body;
    expect(Object.keys(r.versions)).toEqual([kb]);
    expect((await as(c).get(`/posts/${pa.id}/replies`).set(KNOWN, kb)).body.versions).toEqual({});
  });

  it('CORS permite el encabezado', async () => {
    const pre = await request(c.app.getHttpServer())
      .options('/feed')
      .set('Origin', ORIGIN)
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'x-known-versions');
    expect(pre.headers['access-control-allow-headers']).toMatch(/X-Known-Versions/i);
  });
});

describe('GET /versions/:key', () => {
  it('devuelve la parte cacheable; las públicas con Cache-Control immutable', async () => {
    const { sa, ka } = await setup();
    const r = await as(c).get(`/versions/${ka}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ key: ka, id: sa.versions[0].id, styleId: sa.id, number: 1 });
    expect(r.body.data.font).toBe('vt323');
    expect(r.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('una privada solo la ve su autor (private); ajena, inexistente o mal formada dan el mismo 404', async () => {
    const { a, b, sa } = await setup();
    const nv = await as(c, a).post(`/styles/${sa.id}/versions`, { basedOn: 1, data: styleData({ size: 30 }) });
    const row = await c.db.styleVersion.findUniqueOrThrow({ where: { id: nv.body.id }, select: { key: true } });
    const key = row.key.toString(36);
    const mine = await as(c, a).get(`/versions/${key}`);
    expect(mine.status).toBe(200);
    expect(mine.body.data.size).toBe(30);
    expect(mine.headers['cache-control']).toBe('private');

    const other = await as(c, b).get(`/versions/${key}`);
    const anon = await as(c).get(`/versions/${key}`);
    const none = await as(c, b).get(`/versions/${(row.key + 1000).toString(36)}`);
    const bad = await as(c, b).get('/versions/NO-ES');
    for (const r of [other, anon, none, bad]) {
      expect(r.status).toBe(404);
      expect(r.body).toEqual(other.body);
    }
  });

  it('la clave no cambia nunca (en la base)', async () => {
    const { sa } = await setup();
    await expect(c.db.styleVersion.update({ where: { id: sa.versions[0].id }, data: { key: 999999 } })).rejects.toThrow(/no se puede modificar/);
  });
});
