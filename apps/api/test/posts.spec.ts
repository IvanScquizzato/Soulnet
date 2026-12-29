// Posts, galería, respuestas, me gusta y borrado.
import { as, Ctx, makeApp, newPost, newStyle, png, reset, upload, user } from './helpers.js';

let c: Ctx;
beforeAll(async () => { c = await makeApp(); });
afterAll(async () => { await c.app.close(); });
beforeEach(async () => { await reset(c); });

async function setup() {
  const a = await user(c, 'ana');
  const b = await user(c, 'beto');
  const s = await newStyle(c, a);
  return { a, b, s, v: s.versions[0].id };
}

describe('publicar', () => {
  it('el texto pasa por cleanRuns() y el post trae su versión de estilo', async () => {
    const { a, v } = await setup();
    const r = await as(c, a).post('/posts', { styleVersionId: v, text: [{ t: 'Ho\u0007la', s: 'base' }, { t: ' mundo', s: 'base' }, { t: '!', s: '<b>' }] });
    expect(r.status).toBe(201);
    const p = r.body.post;
    expect(p.text).toEqual([{ t: 'Hola mundo!', s: 'base' }]);
    // el post lleva solo la clave de su versión; la versión viene aparte, en `versions`
    expect(p.styleVersion).toMatch(/^[0-9a-z]+$/);
    expect(p.style).toBeUndefined();
    expect(r.body.versions[p.styleVersion]).toMatchObject({ key: p.styleVersion, id: v, number: 1 });
    expect(r.body.versions[p.styleVersion].data.font).toBe('vt323');
    expect(p).toMatchObject({ deleted: false, likeCount: 0, likedByMe: false, replyCount: 0, gallery: null });
  });

  it('un fragmento puede tener su propia fuente, si existe en el catálogo', async () => {
    const { a, v } = await setup();
    const p = await newPost(c, a, v, { text: [{ t: 'uno ', s: 'base', f: 'inter' }, { t: 'dos', s: 'base', f: 'no-existe' }] });
    expect(p.text).toEqual([{ t: 'uno ', s: 'base', f: 'inter' }, { t: 'dos', s: 'base' }]);
  });

  it('necesita texto y una versión que el usuario pueda ver', async () => {
    const { a, b, v } = await setup();
    expect((await as(c, a).post('/posts', { styleVersionId: v, text: [] })).status).toBe(400);
    expect((await as(c, a).post('/posts', { styleVersionId: v, text: 'hola' })).status).toBe(400);
    // la versión 1 de ana todavía es privada: beto no la puede usar
    expect((await as(c, b).post('/posts', { styleVersionId: v, text: [{ t: 'x', s: 'base' }] })).status).toBe(400);
    await newPost(c, a, v); // ahora es pública
    expect((await as(c, b).post('/posts', { styleVersionId: v, text: [{ t: 'x', s: 'base' }] })).status).toBe(201);
  });
});

describe('galería', () => {
  it('guarda la galería limpia con sus archivos y la devuelve con URLs', async () => {
    const { a, v } = await setup();
    const i1 = await upload(c, a, 'image', 'image/jpeg', png(), { width: 800, height: 1000 });
    const v1 = await upload(c, a, 'video', 'video/mp4', png(), { width: 1080, height: 1920, duration: 12.5 });
    const p = await newPost(c, a, v, {
      text: [{ t: 'Uno\nDos', s: 'base' }],
      gallery: { at: 7, items: [{ id: 'm1', type: 'image', ar: 0.8 }, { id: 'm2', type: 'video', ar: 0.5625, dur: 99 }, { id: 'x', type: 'image', ar: 1 }] },
      media: { m1: i1, m2: v1 },
    });
    expect(p.gallery.at).toBe(2); // acotado a la cantidad de párrafos
    expect(p.gallery.items).toEqual([
      { id: 'm1', type: 'image', ar: 0.8, file: i1 },
      { id: 'm2', type: 'video', ar: 0.5625, dur: 12.5, file: v1 },
    ]);
  });

  it('cada elemento necesita su archivo, listo y del tipo correcto', async () => {
    const { a, v } = await setup();
    const img = await upload(c, a, 'image', 'image/png', png(), { width: 1, height: 1 });
    const gallery = { at: 0, items: [{ id: 'm1', type: 'video', ar: 1 }] };
    const post = (media: object) => as(c, a).post('/posts', { styleVersionId: v, text: [{ t: 'x', s: 'base' }], gallery, media });
    expect((await post({})).status).toBe(400);
    expect((await post({ m1: 'no-existe' })).status).toBe(400);
    expect((await post({ m1: img })).status).toBe(400);
  });

  it('guarda hasta 16 elementos', async () => {
    const { a, v } = await setup();
    const img = await upload(c, a, 'image', 'image/png', png(), { width: 1, height: 1 });
    const items = Array.from({ length: 20 }, (_, i) => ({ id: `m${i + 1}`, type: 'image', ar: 1 }));
    const media = Object.fromEntries(items.map((it) => [it.id, img]));
    const p = await newPost(c, a, v, { gallery: { at: 0, items }, media });
    expect(p.gallery.items).toHaveLength(16);
  });
});

describe('respuestas', () => {
  it('una respuesta es un post que apunta a otro; se puede responder a respuestas', async () => {
    const { a, b, v } = await setup();
    const p = await newPost(c, a, v);
    const r1 = await newPost(c, b, v, { replyToId: p.id });
    const r2 = await newPost(c, a, v, { replyToId: r1.id });
    expect(r1.replyToId).toBe(p.id);
    expect((await as(c).get(`/posts/${p.id}`)).body.post.replyCount).toBe(1);
    expect((await as(c).get(`/posts/${p.id}/replies`)).body.items.map((x: any) => x.id)).toEqual([r1.id]);
    expect((await as(c).get(`/posts/${r1.id}/replies`)).body.items.map((x: any) => x.id)).toEqual([r2.id]);
    expect((await as(c, a).post('/posts', { styleVersionId: v, text: [{ t: 'x', s: 'base' }], replyToId: 'nada' })).status).toBe(400);
    // las respuestas no cuentan como posts del perfil
    expect((await as(c).get('/users/ana/posts')).body.items.map((x: any) => x.id)).toEqual([p.id]);
  });
});

describe('me gusta', () => {
  it('es único por usuario y post, con fecha', async () => {
    const { a, b, v } = await setup();
    const p = await newPost(c, a, v);
    expect((await as(c, b).put(`/posts/${p.id}/like`)).status).toBe(204);
    expect((await as(c, b).put(`/posts/${p.id}/like`)).status).toBe(204);
    const g = await as(c, b).get(`/posts/${p.id}`);
    expect(g.body.post).toMatchObject({ likeCount: 1, likedByMe: true });
    const l = (await as(c).get(`/posts/${p.id}/likes`)).body.items;
    expect(l).toHaveLength(1);
    expect(l[0].user.id).toBe(b);
    expect(l[0].at).toBeTruthy();
    expect((await as(c, b).del(`/posts/${p.id}/like`)).status).toBe(204);
    expect((await as(c, b).get(`/posts/${p.id}`)).body.post.likeCount).toBe(0);
  });
});

describe('borrar', () => {
  it('solo el autor borra; el post queda marcado, conserva sus datos y sus respuestas', async () => {
    const { a, b, v } = await setup();
    const p = await newPost(c, a, v);
    const r = await newPost(c, b, v, { replyToId: p.id });
    await as(c, b).put(`/posts/${p.id}/like`);
    expect((await as(c, b).del(`/posts/${p.id}`)).status).toBe(403);
    expect((await as(c, a).del(`/posts/${p.id}`)).status).toBe(204);

    const g = (await as(c).get(`/posts/${p.id}`)).body.post;
    expect(g).toMatchObject({ id: p.id, deleted: true, replyCount: 1 });
    expect(g.deletedAt).toBeTruthy();
    expect(g.text).toBeUndefined();
    expect(g.styleVersion).toBeUndefined();
    // los datos siguen en la base, también los me gusta
    const row = await c.db.post.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.text).toEqual([{ t: 'Hola', s: 'base' }]);
    expect(await c.db.like.count({ where: { postId: p.id } })).toBe(1);
    // las respuestas siguen apuntando a él
    expect((await as(c).get(`/posts/${p.id}/replies`)).body.items.map((x: any) => x.id)).toEqual([r.id]);
    expect((await as(c, b).put(`/posts/${p.id}/like`)).status).toBe(410);
    // nunca se borra de verdad
    await expect(c.db.post.delete({ where: { id: p.id } })).rejects.toThrow();
  });
});

describe('citas', () => {
  it('un post cita a otro: se sirve con el citado (su versión de estilo, su texto y su galería)', async () => {
    const { a, b, v } = await setup();
    const img = await upload(c, a, 'image', 'image/png', png(), { width: 2, height: 1 });
    const p = await newPost(c, a, v, { text: [{ t: 'Uno\nDos', s: 'base' }], gallery: { at: 1, items: [{ id: 'm1', type: 'image', ar: 2 }] }, media: { m1: img } });
    const r = await as(c, b).post('/posts', { styleVersionId: v, text: [{ t: 'mirá esto', s: 'base' }], quoteId: p.id });
    const q = r.body.post;
    expect(q.quoteId).toBe(p.id);
    expect(q.quote).toMatchObject({ id: p.id, deleted: false, text: [{ t: 'Uno\nDos', s: 'base' }], quotesUser: null, styleVersion: p.styleVersion });
    expect(r.body.versions[p.styleVersion]).toMatchObject({ id: v });
    expect(r.body.versions[p.styleVersion].data.font).toBe('vt323');
    expect(q.quote.gallery.items[0].file).toBe(img);
    expect(Object.keys(r.body.files)).toEqual([img]);
    // un post que cita no es una respuesta: no cuenta como respuesta y aparece en el perfil
    expect((await as(c).get(`/posts/${p.id}`)).body.post).toMatchObject({ replyCount: 0, quoteCount: 1 });
    expect((await as(c).get('/users/beto/posts')).body.items.map((x: any) => x.id)).toEqual([q.id]);
    // un post que no cita no trae cita
    expect(p.quoteId).toBeNull();
    expect(p.quote).toBeUndefined();
  });

  it('se puede citar una respuesta y un post propio', async () => {
    const { a, b, v } = await setup();
    const p = await newPost(c, a, v);
    const r = await newPost(c, b, v, { replyToId: p.id });
    expect((await newPost(c, a, v, { quoteId: r.id })).quote.id).toBe(r.id);
    expect((await newPost(c, a, v, { quoteId: p.id })).quote.id).toBe(p.id);
  });

  it('no se puede citar un post que no existe, que está borrado o que se publicó después', async () => {
    const { a, b, v } = await setup();
    const quote = (quoteId: string) => as(c, b).post('/posts', { styleVersionId: v, text: [{ t: 'x', s: 'base' }], quoteId });
    await newPost(c, a, v); // la versión pasa a ser pública
    expect((await quote('no-existe')).status).toBe(400);

    const gone = await newPost(c, a, v);
    await as(c, a).del(`/posts/${gone.id}`);
    expect((await quote(gone.id)).status).toBe(400);

    const later = await newPost(c, a, v);
    await c.db.post.update({ where: { id: later.id }, data: { publishedAt: new Date(Date.now() + 60_000) } });
    expect((await quote(later.id)).status).toBe(400);
  });

  it('un post no se puede citar a sí mismo', async () => {
    const { a, v } = await setup();
    const p = await newPost(c, a, v);
    await expect(c.db.post.update({ where: { id: p.id }, data: { quoteId: p.id } })).rejects.toThrow();
  });

  it('la cantidad de citas no cuenta los posts borrados', async () => {
    const { a, b, v } = await setup();
    const p = await newPost(c, a, v);
    const q1 = await newPost(c, b, v, { quoteId: p.id });
    await newPost(c, a, v, { quoteId: p.id });
    expect((await as(c).get(`/posts/${p.id}`)).body.post.quoteCount).toBe(2);
    await as(c, b).del(`/posts/${q1.id}`);
    expect((await as(c).get(`/posts/${p.id}`)).body.post.quoteCount).toBe(1);
    // el post borrado no muestra nada, tampoco su cita
    const g = (await as(c).get(`/posts/${q1.id}`)).body.post;
    expect(g.deleted).toBe(true);
    expect(g.quote).toBeUndefined();
  });

  it('si el citado se borra después, la cita se conserva y muestra que fue borrado', async () => {
    const { a, b, v } = await setup();
    const p = await newPost(c, a, v);
    const q = await newPost(c, b, v, { quoteId: p.id });
    await as(c, a).del(`/posts/${p.id}`);
    const g = (await as(c).get(`/posts/${q.id}`)).body.post;
    expect(g.quoteId).toBe(p.id);
    expect(g.quote).toMatchObject({ id: p.id, deleted: true });
    expect(g.quote.text).toBeUndefined();
    // y ya no se puede citar
    expect((await as(c, b).post('/posts', { styleVersionId: v, text: [{ t: 'x', s: 'base' }], quoteId: p.id })).status).toBe(400);
  });

  it('si el citado cita a otro post, de ese otro solo viene el @usuario', async () => {
    const { a, b, v } = await setup();
    const p1 = await newPost(c, a, v);
    const p2 = await newPost(c, b, v, { quoteId: p1.id });
    const p3 = await newPost(c, a, v, { quoteId: p2.id });
    expect(p3.quote).toMatchObject({ id: p2.id, quoteId: p1.id, quotesUser: 'ana' });
    expect(p3.quote.quote).toBeUndefined();
  });
});
