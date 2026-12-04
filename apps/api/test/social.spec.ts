// Usuarios, seguimientos, fuentes y archivos.
import { as, Ctx, makeApp, newPost, newStyle, png, reset, upload, user } from './helpers.js';

let c: Ctx;
beforeAll(async () => { c = await makeApp(); });
afterAll(async () => { await c.app.close(); });
beforeEach(async () => { await reset(c); });

describe('usuarios', () => {
  it('edita el perfil, con avatar solo de imágenes listas', async () => {
    const id = await user(c, 'sofia');
    const img = await upload(c, id, 'image', 'image/png', png(), { width: 10, height: 10 });
    const r = await as(c, id).patch('/me', { bio: [{ t: 'hola', s: 'base' }], avatarId: img });
    expect(r.status).toBe(200);
    expect(r.body.bio).toEqual([{ t: 'hola', s: 'base' }]);
    expect(r.body.avatar).toBe(img);
    expect(r.body.files[img].url).toMatch(/^http:\/\/localhost:9000\/soulnet-test\/images\//);
    expect((await as(c, id).patch('/me', { avatarId: 'nada' })).status).toBe(400);
  });
});

describe('seguimientos', () => {
  it('seguir es único por seguidor y seguido, y se puede dejar de seguir', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    expect((await as(c, a).put('/users/beto/follow')).status).toBe(204);
    expect((await as(c, a).put('/users/beto/follow')).status).toBe(204);
    let p = await as(c, a).get('/users/beto');
    expect(p.body.followerCount).toBe(1);
    expect(p.body.followedByMe).toBe(true);
    expect((await as(c).get('/users/ana/following')).body.items.map((x: any) => x.user.id)).toEqual([b]);
    expect((await as(c, a).del('/users/beto/follow')).status).toBe(204);
    p = await as(c, a).get('/users/beto');
    expect(p.body.followerCount).toBe(0);
  });

  it('nadie se sigue a sí mismo (también en la base)', async () => {
    const a = await user(c, 'ana');
    expect((await as(c, a).put('/users/ana/follow')).status).toBe(400);
    await expect(c.db.follow.create({ data: { followerId: a, followedId: a } })).rejects.toThrow();
  });
});

describe('fuentes', () => {
  it('el catálogo trae las 13 familias del modelo', async () => {
    const r = await as(c).get('/fonts');
    expect(r.body.items).toHaveLength(13);
    expect(r.body.items.find((f: any) => f.id === 'vt323')).toMatchObject({ name: 'VT323', file: null });
    expect(r.body.files).toEqual({});
  });

  it('un usuario agrega una fuente (sin quedar registrado como autor) y guarda otras', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const file = await upload(c, a, 'font', 'font/woff2', png(32));
    const r = await as(c, a).post('/fonts', { name: 'Mía', family: 'Mi Fuente', fileId: file });
    expect(r.status).toBe(201);
    expect(r.body.file).toBe(file);
    expect(Object.keys(r.body.files)).toEqual([file]);
    expect(Object.keys(await c.db.font.findUniqueOrThrow({ where: { id: r.body.id } }))).not.toContain('authorId');
    expect((await as(c).get('/fonts')).body.items).toHaveLength(14);
    expect((await as(c, a).get('/me/fonts')).body.items.map((f: any) => f.id)).toEqual([r.body.id]);

    expect((await as(c, b).put(`/me/fonts/${r.body.id}`)).status).toBe(204);
    expect((await as(c, b).put('/me/fonts/caveat')).status).toBe(204);
    expect((await as(c, b).get('/me/fonts')).body.items.map((f: any) => f.id).sort()).toEqual(['caveat', r.body.id].sort());
    expect((await as(c, b).del('/me/fonts/caveat')).status).toBe(204);
    expect((await as(c, b).get('/me/fonts')).body.items).toHaveLength(1);
  });

  it('una fuente necesita un archivo de fuente', async () => {
    const a = await user(c, 'ana');
    const img = await upload(c, a, 'image', 'image/png', png(), { width: 1, height: 1 });
    expect((await as(c, a).post('/fonts', { name: 'X', family: 'X', fileId: img })).status).toBe(400);
    expect((await as(c, a).post('/fonts', { name: 'X', family: 'X"; }', fileId: img })).status).toBe(400);
  });
});

describe('archivos', () => {
  it('sube directo al almacenamiento con URL firmada (con Cache-Control) y se baja con la URL que viaja en files', async () => {
    const a = await user(c, 'ana');
    const bytes = Buffer.from('hola mundo');
    const id = await upload(c, a, 'image', 'image/webp', bytes, { width: 3, height: 2 });
    const f = await c.db.file.findUniqueOrThrow({ where: { id } });
    expect(f).toMatchObject({ status: 'ready', width: 3, height: 2, key: `images/${id}` });
    await as(c, a).patch('/me', { avatarId: id });
    const r = await as(c).get('/users/ana');
    const got = await fetch(r.body.files[id].url);
    expect(Buffer.from(await got.arrayBuffer()).toString()).toBe('hola mundo');
    expect(got.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    // la redirección de antes ya no existe
    expect((await as(c).get(`/files/${id}`)).status).toBe(404);
  });

  it('rechaza tipos no aceptados, archivos muy pesados y videos de más de 60 s', async () => {
    const a = await user(c, 'ana');
    expect((await as(c, a).post('/files', { kind: 'image', mime: 'image/svg+xml', size: 10 })).status).toBe(400);
    expect((await as(c, a).post('/files', { kind: 'video', mime: 'video/mp4', size: 100e6 + 1 })).status).toBe(400);
    expect((await as(c, a).post('/files', { kind: 'image', mime: 'image/png', size: 9e6 })).status).toBe(400);
    await expect(upload(c, a, 'video', 'video/mp4', png(), { width: 2, height: 2, duration: 61 })).rejects.toThrow(/60 s/);
    const ok = await upload(c, a, 'video', 'video/mp4', png(), { width: 2, height: 2, duration: 60.2 });
    expect((await c.db.file.findUniqueOrThrow({ where: { id: ok } })).duration).toBe(60);
  });

  it('no se confirma un archivo que no se subió o que no coincide', async () => {
    const a = await user(c, 'ana');
    const r = await as(c, a).post('/files', { kind: 'image', mime: 'image/png', size: 10 });
    const id = r.body.file.id;
    expect((await as(c, a).post(`/files/${id}/complete`, { width: 1, height: 1 })).status).toBe(400);
    // la URL firmada no acepta otro tamaño
    const put = await fetch(r.body.upload.url, { method: 'PUT', headers: r.body.upload.headers, body: new Uint8Array(png(11)) });
    expect(put.ok).toBe(false);
    expect((await as(c).post('/files/urls', { ids: [id] })).body.files).toEqual({});
  });
});

describe('perfil: respuestas, me gusta y estilos', () => {
  it('lista las respuestas, los posts que le gustaron y los estilos guardados de un usuario', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    const p = await newPost(c, a, s.versions[0].id);
    const r = await newPost(c, b, s.versions[0].id, { replyToId: p.id });
    const rs = (await as(c).get('/users/beto/replies')).body.items;
    expect(rs.map((x: any) => x.id)).toEqual([r.id]);
    // cada respuesta trae el post al que responde
    expect(rs[0].replyTo).toMatchObject({ id: p.id, author: { username: 'ana' }, deleted: false });
    expect((await as(c).get('/users/ana/replies')).body.items).toEqual([]);

    await as(c, b).put(`/posts/${p.id}/like`);
    await as(c, b).put(`/posts/${r.id}/like`);
    const l1 = await as(c).get('/users/beto/likes?limit=1');
    expect(l1.body.items.map((x: any) => x.id)).toEqual([r.id]);
    const l2 = await as(c).get(`/users/beto/likes?limit=1&cursor=${l1.body.next}`);
    expect(l2.body.items.map((x: any) => x.id)).toEqual([p.id]);
    expect(l2.body.next).toBeNull();

    // ana tiene su estilo guardado; la versión ya es pública (publicó un post con ella)
    const st = (await as(c).get('/users/ana/styles')).body.items;
    expect(st.map((x: any) => x.id)).toEqual([s.id]);
    expect(st[0].latest).toMatchObject({ number: 1, postCount: 2, styleName: 'Mi estilo' });
    expect(st[0].latest.data.font).toBe('vt323');
  });

  it('no muestra estilos sin ninguna versión visible para quien pregunta', async () => {
    await user(c, 'ana');
    const a = (await as(c).get('/users/ana')).body.id;
    await newStyle(c, a); // versión 1 privada
    expect((await as(c).get('/users/ana/styles')).body.items).toEqual([]);
    expect((await as(c, a).get('/users/ana/styles')).body.items).toHaveLength(1);
  });
});
