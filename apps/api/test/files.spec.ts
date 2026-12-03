// Archivos: URLs firmadas que viajan con los datos (mapa `files`) y POST /files/urls.
import { DOWNLOAD_TTL_S, windowStart } from '../src/storage.service.js';
import { as, Ctx, makeApp, newPost, newStyle, png, reset, styleData, upload, user } from './helpers.js';

let c: Ctx;
beforeAll(async () => { c = await makeApp(); });
afterAll(async () => { await c.app.close(); });
beforeEach(async () => { await reset(c); });

const img = (me: string, n = 64) => upload(c, me, 'image', 'image/png', png(n), { width: 2, height: 2 });
const gallery = (file: string) => ({ gallery: { at: 0, items: [{ id: 'm1', type: 'image', ar: 1 }] }, media: { m1: file } });
const layers = [{ kind: 'image', space: 'post', src: 'a1', x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];

describe('files en las respuestas', () => {
  it('dentro de una franja, la misma URL; vence al comienzo de la franja + 24 h', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const f = await img(a);
    const p = await newPost(c, a, s.versions[0].id, gallery(f));
    const before = Date.now();
    const r1 = (await as(c).get(`/posts/${p.id}`)).body;
    const r2 = (await as(c, a).get('/users/ana/posts')).body;
    expect(r1.post.gallery.items[0].file).toBe(f);
    expect(r1.files[f].url).toBe(r2.files[f].url);
    expect(r1.files[f].url).toContain('X-Amz-Signature=');
    expect(r1.files[f].expiresAt).toBe(new Date(windowStart(before).getTime() + DOWNLOAD_TTL_S * 1000).toISOString());
    // la franja empieza a las 0 o a las 12 UTC
    expect([0, 12]).toContain(windowStart(before).getUTCHours());
    expect(windowStart(before).getUTCMinutes()).toBe(0);
  });

  it('un archivo que aparece en varios posts va una sola vez, con los avatares de sus autores', async () => {
    const a = await user(c, 'ana');
    const av = await img(a, 10);
    await as(c, a).patch('/me', { avatarId: av });
    const s = await newStyle(c, a);
    const f = await img(a);
    await newPost(c, a, s.versions[0].id, gallery(f));
    await newPost(c, a, s.versions[0].id, gallery(f));
    const r = (await as(c).get('/users/ana/posts')).body;
    expect(r.items.every((p: any) => p.author.avatar === av)).toBe(true);
    expect(Object.keys(r.files).sort()).toEqual([av, f].sort());
  });

  it('los archivos de las versiones que el cliente ya tiene también vienen', async () => {
    const a = await user(c, 'ana');
    const deco = await img(a);
    const s = await newStyle(c, a, { data: styleData({ layers }), images: { a1: deco } });
    const p = await newPost(c, a, s.versions[0].id);
    const cold = (await as(c).get(`/posts/${p.id}`)).body;
    expect(cold.versions[p.styleVersion].images).toEqual({ a1: deco });
    expect(Object.keys(cold.files)).toEqual([deco]);
    const warm = (await as(c).get(`/posts/${p.id}`).set('X-Known-Versions', p.styleVersion)).body;
    expect(warm.versions).toEqual({});
    expect(Object.keys(warm.files)).toEqual([deco]);
    // GET /versions/:key también trae las URLs de sus imágenes
    expect(Object.keys((await as(c).get(`/versions/${p.styleVersion}`)).body.files)).toEqual([deco]);
  });

  it('un post borrado no trae los archivos de su galería', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const p = await newPost(c, a, s.versions[0].id, gallery(await img(a)));
    await as(c, a).del(`/posts/${p.id}`);
    const r = (await as(c, a).get(`/posts/${p.id}`)).body;
    expect(r.files ?? {}).toEqual({});
  });
});

describe('POST /files/urls', () => {
  it('firma solo lo que quien pide puede ver, sin error por lo demás', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    await newPost(c, a, s.versions[0].id); // la versión 1 pasa a ser pública
    // una imagen de una versión privada de ana
    const deco = await img(a);
    const nv = await as(c, a).post(`/styles/${s.id}/versions`, { basedOn: 1, data: styleData({ layers }), images: { a1: deco } });
    expect(nv.status).toBe(201);
    // una foto de un post borrado
    const gone = await img(a);
    const pg = await newPost(c, a, s.versions[0].id, gallery(gone));
    await as(c, a).del(`/posts/${pg.id}`);
    // una foto de un post visible, un avatar y una fuente
    const shown = await img(a);
    await newPost(c, a, s.versions[0].id, gallery(shown));
    const av = await img(b);
    await as(c, b).patch('/me', { avatarId: av });
    const font = await upload(c, a, 'font', 'font/woff2', png(32));
    await as(c, a).post('/fonts', { name: 'Mía', family: 'Mia', fileId: font });
    // un archivo que no terminó de subirse
    const pending = (await as(c, a).post('/files', { kind: 'image', mime: 'image/png', size: 10 })).body.file.id;

    const ids = [deco, gone, shown, av, font, pending, 'no-existe'];
    const asB = await as(c, b).post('/files/urls', { ids });
    expect(asB.status).toBe(200);
    expect(Object.keys(asB.body.files).sort()).toEqual([shown, av, font].sort());
    expect(asB.body.files[shown]).toMatchObject({ url: expect.stringContaining('X-Amz-Signature='), expiresAt: expect.any(String) });
    // el autor ve su versión privada, pero tampoco las fotos de su post borrado
    expect(Object.keys((await as(c, a).post('/files/urls', { ids })).body.files).sort()).toEqual([deco, shown, av, font].sort());
    // anónimo: lo público
    expect(Object.keys((await as(c).post('/files/urls', { ids })).body.files).sort()).toEqual([shown, av, font].sort());
  });

  it('un archivo que está en un post borrado y en otro visible se sigue firmando', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const f = await img(a);
    const p1 = await newPost(c, a, s.versions[0].id, gallery(f));
    await newPost(c, a, s.versions[0].id, gallery(f));
    await as(c, a).del(`/posts/${p1.id}`);
    expect(Object.keys((await as(c).post('/files/urls', { ids: [f] })).body.files)).toEqual([f]);
  });

  it('acepta hasta 100 ids', async () => {
    const ids = Array.from({ length: 100 }, (_, i) => `x${i}`);
    expect((await as(c).post('/files/urls', { ids })).status).toBe(200);
    expect((await as(c).post('/files/urls', { ids: [...ids, 'x100'] })).status).toBe(400);
    expect((await as(c).post('/files/urls', { ids: [] })).body).toEqual({ files: {} });
  });
});
