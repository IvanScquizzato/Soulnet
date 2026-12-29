// Estilos con versiones.
import { as, Ctx, makeApp, newPost, newStyle, png, reset, styleData, upload, user } from './helpers.js';

let c: Ctx;
beforeAll(async () => { c = await makeApp(); });
afterAll(async () => { await c.app.close(); });
beforeEach(async () => { await reset(c); });

describe('crear un estilo', () => {
  it('crea la versión 1, privada, con su creador como autor original y guardado', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    expect(s).toMatchObject({ name: 'Mi estilo', savedCount: 1, savedByMe: true, originalAuthor: { id: a } });
    expect(s.versions).toHaveLength(1);
    expect(s.versions[0]).toMatchObject({ number: 1, isPublic: false, author: { id: a }, basedOnId: null });
    expect((await as(c, a).get('/me/styles')).body.items.map((x: any) => x.style.id)).toEqual([s.id]);
  });

  it('los datos pasan por clean(): sin claves extra, con rangos y valores por defecto', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a, { data: styleData({ size: 999, hack: '<script>', border: -3, accent: 'red' }) });
    const v = (await as(c, a).get(`/styles/${s.id}/versions/1`)).body;
    expect(v.data.size).toBe(40);
    expect(v.data.border).toBe(0);
    expect(v.data.hack).toBeUndefined();
    expect(v.data.accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(v.data.font).toBe('vt323');
    expect(Array.isArray(v.data.layers) && v.data.layers.length).toBeGreaterThan(0);
    expect(v.data.version).toBeDefined();
  });

  it('acepta una fuente agregada por un usuario, guardada o no; una que no existe queda en su valor por defecto', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const file = await upload(c, a, 'font', 'font/woff2', png(32));
    const f = (await as(c, a).post('/fonts', { name: 'Mía', family: 'Mia', fileId: file })).body.id;
    const gone = 'c' + 'z'.repeat(24);
    const data = styleData({ font: f, nameFont: gone, textStyles: [{ id: 't1', name: 'Uno', font: f }, { id: 't2', name: 'Dos', font: gone }] });
    const s = await newStyle(c, b, { data });
    const v = (await as(c, b).get(`/styles/${s.id}/versions/1`)).body;
    expect(v.data).toMatchObject({ font: f, nameFont: 'base' });
    expect(v.data.textStyles.map((t: any) => t.font)).toEqual([f, 'base']);
    const p = await as(c, b).post(`/styles/${s.id}/versions`, { basedOn: 1, data: { type: 'profile', font: gone, tabFont: f } });
    expect(p.body.data).toMatchObject({ type: 'profile', font: 'inter', tabFont: f });
  });

  it('guarda solo las imágenes que usan sus elementos, y tienen que ser imágenes listas', async () => {
    const a = await user(c, 'ana');
    const img = await upload(c, a, 'image', 'image/png', png(), { width: 4, height: 4 });
    const layers = [{ kind: 'image', space: 'post', src: 'a1', x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
    const s = await newStyle(c, a, { data: styleData({ layers }), images: { a1: img, a2: img, malo: img } });
    const v = (await as(c, a).get(`/styles/${s.id}/versions/1`)).body;
    expect(v.images).toEqual({ a1: img });
    expect(Object.keys(v.files)).toEqual([img]);
    const r = await as(c, a).post('/styles', { name: 'x', data: styleData({ layers }), images: { a1: 'no-existe' } });
    expect(r.status).toBe(400);
    const vid = await upload(c, a, 'video', 'video/mp4', png(), { width: 2, height: 2, duration: 1 });
    expect((await as(c, a).post('/styles', { name: 'x', data: styleData({ layers }), images: { a1: vid } })).status).toBe(400);
  });
});

describe('versiones privadas y públicas', () => {
  it('una versión privada solo la ve su autor; al publicarla la ven todos', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    expect((await as(c, b).get(`/styles/${s.id}`)).status).toBe(404);
    expect((await as(c).get(`/styles/${s.id}/versions/1`)).status).toBe(404);
    expect((await as(c, b).post(`/styles/${s.id}/versions/1/publish`)).status).toBe(404);
    const p = await as(c, a).post(`/styles/${s.id}/versions/1/publish`);
    expect(p.body).toMatchObject({ isPublic: true });
    expect(p.body.publishedAt).toBeTruthy();
    expect((await as(c, b).get(`/styles/${s.id}`)).body.versions).toHaveLength(1);
    expect((await as(c).get(`/styles/${s.id}/versions/1`)).status).toBe(200);
  });

  it('publicar un post con una versión privada propia la hace pública', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    await newPost(c, a, s.versions[0].id);
    expect((await c.db.styleVersion.findUniqueOrThrow({ where: { id: s.versions[0].id } })).isPublic).toBe(true);
  });

  it('solo el autor de una versión la hace pública', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    await as(c, a).post(`/styles/${s.id}/versions/1/publish`);
    await as(c, b).put(`/me/styles/${s.id}`);
    const v2 = await as(c, b).post(`/styles/${s.id}/versions`, { basedOn: 1, data: styleData() });
    expect((await as(c, a).post(`/styles/${s.id}/versions/2/publish`)).status).toBe(404); // ni siquiera la ve
    expect((await as(c, b).post(`/styles/${s.id}/versions/2/publish`)).status).toBe(201);
    expect((await as(c, a).post(`/styles/${s.id}/versions/2/publish`)).status).toBe(403);
    expect(v2.status).toBe(201);
  });
});

describe('modificar un estilo', () => {
  it('cualquiera que lo tenga guardado crea una versión nueva del mismo estilo, basada en otra', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    await as(c, a).post(`/styles/${s.id}/versions/1/publish`);
    // sin tenerlo guardado no se puede
    expect((await as(c, b).post(`/styles/${s.id}/versions`, { basedOn: 1, data: styleData() })).status).toBe(403);
    // copiar el estilo es guardarlo: no se crea otro
    expect((await as(c, b).put(`/me/styles/${s.id}`)).status).toBe(204);
    expect(await c.db.style.count()).toBe(1);
    expect((await as(c, b).get(`/styles/${s.id}`)).body.savedCount).toBe(2);

    const r = await as(c, b).post(`/styles/${s.id}/versions`, { basedOn: 1, data: styleData({ size: 30 }), name: 'Más grande' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ number: 2, name: 'Más grande', isPublic: false, author: { id: b }, basedOnId: s.versions[0].id });
    expect(r.body.data.size).toBe(30);
    // el autor original sigue siendo el mismo; la versión 2 es privada de beto
    const st = (await as(c, a).get(`/styles/${s.id}`)).body;
    expect(st.originalAuthor.id).toBe(a);
    expect(st.versions.map((v: any) => v.number)).toEqual([1]);
    expect((await as(c, b).get(`/styles/${s.id}`)).body.versions.map((v: any) => v.number)).toEqual([1, 2]);
    // no se puede basar en una versión que no se ve
    expect((await as(c, a).post(`/styles/${s.id}/versions`, { basedOn: 2, data: styleData() })).status).toBe(404);
    // los números siguen
    expect((await as(c, a).post(`/styles/${s.id}/versions`, { basedOn: 1, data: styleData() })).body.number).toBe(3);
  });

  it('dejar de tener un estilo no lo elimina (tampoco para el autor)', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const p = await newPost(c, a, s.versions[0].id);
    expect((await as(c, a).del(`/me/styles/${s.id}`)).status).toBe(204);
    expect((await as(c, a).get('/me/styles')).body.items).toEqual([]);
    const st = (await as(c, a).get(`/styles/${s.id}`)).body;
    expect(st.savedCount).toBe(0);
    const g = (await as(c).get(`/posts/${p.id}`)).body;
    expect(g.versions[g.post.styleVersion].styleId).toBe(s.id);
  });

  it('una versión no se modifica ni se borra nunca, y una pública no vuelve a ser privada (en la base)', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const id = s.versions[0].id;
    await expect(c.db.styleVersion.update({ where: { id }, data: { data: { size: 12 } } })).rejects.toThrow(/no se puede modificar/);
    await expect(c.db.styleVersion.update({ where: { id }, data: { name: 'otro' } })).rejects.toThrow();
    await c.db.styleVersion.update({ where: { id }, data: { isPublic: true, publishedAt: new Date() } });
    await expect(c.db.styleVersion.update({ where: { id }, data: { isPublic: false } })).rejects.toThrow(/no vuelve a ser privada/);
    await expect(c.db.styleVersion.delete({ where: { id } })).rejects.toThrow();
    await expect(c.db.style.delete({ where: { id: s.id } })).rejects.toThrow();
  });

  it('se sabe qué posts usa cada versión', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const p1 = await newPost(c, a, s.versions[0].id);
    const p2 = await newPost(c, a, s.versions[0].id);
    const r = await as(c).get(`/styles/${s.id}/versions/1/posts`);
    expect(r.body.items.map((p: any) => p.id).sort()).toEqual([p1.id, p2.id].sort());
  });
});
