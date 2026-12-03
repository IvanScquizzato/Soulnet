// Versiones de perfil, la bio con estilos y el nombre visible (docs/editor-de-perfil.md).
import { as, Ctx, makeApp, newPost, newStyle, png, reset, styleData, upload, user } from './helpers.js';
import { refreshVectors } from '../src/style-vectors.js';

let c: Ctx;
beforeAll(async () => { c = await makeApp(); });
afterAll(async () => { await c.app.close(); });
beforeEach(async () => { await reset(c); });

const profileData = (extra: object = {}) => styleData({ type: 'profile', layout: 'big', ...extra });
const addProfile = async (me: string, style: string, basedOn = 1, extra: object = {}) =>
  (await as(c, me).post(`/styles/${style}/versions`, { basedOn, data: profileData(), ...extra })).body;

describe('versiones de perfil', () => {
  it('comparten la numeración y se basan en una de post (y al revés)', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const v2 = await addProfile(a, s.id, 1, { name: 'Nube' });
    expect(v2).toMatchObject({ number: 2, type: 'profile', name: 'Nube', isPublic: false, basedOnId: s.versions[0].id, postCount: 0, profileCount: 0 });
    expect(v2.data).toMatchObject({ type: 'profile', layout: 'big' });
    expect(v2.data).not.toHaveProperty('galRatio');
    const v3 = (await as(c, a).post(`/styles/${s.id}/versions`, { basedOn: 2, data: styleData() })).body;
    expect(v3).toMatchObject({ number: 3, type: 'post', basedOnId: v2.id });
    const g = (await as(c, a).get(`/styles/${s.id}`)).body;
    expect(g.versions.map((v: any) => v.type)).toEqual(['post', 'profile', 'post']);
  });

  it('la muestra del estilo es la última versión de post; si solo tiene de perfil, la última', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    await addProfile(a, s.id);
    expect((await as(c, a).get(`/styles/${s.id}`)).body.latest).toMatchObject({ number: 1, type: 'post' });
    const p = (await as(c, a).post('/styles', { name: 'Solo perfil', data: profileData() })).body;
    expect(p.latest).toMatchObject({ number: 1, type: 'profile' });
  });

  it('no tienen vector estético, tampoco al recalcular', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const v = await addProfile(a, s.id);
    await refreshVectors(c.db as any);
    expect(await c.db.styleVersion.findUniqueOrThrow({ where: { id: v.id }, select: { vector: true, vectorVersion: true } })).toEqual({ vector: [], vectorVersion: 0 });
  });

  it('el tipo no cambia nunca (también en la base)', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    await expect(c.db.styleVersion.update({ where: { id: s.versions[0].id }, data: { type: 'profile' } })).rejects.toThrow(/no se puede modificar/);
  });

  it('un post no usa una versión de perfil', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const v = await addProfile(a, s.id);
    expect((await as(c, a).post('/posts', { styleVersionId: v.id, text: [{ t: 'Hola', s: 'base' }] })).status).toBe(400);
    // y sigue siendo privada
    expect((await c.db.styleVersion.findUniqueOrThrow({ where: { id: v.id } })).isPublic).toBe(false);
  });
});

describe('la versión de perfil puesta', () => {
  it('al ponerla pasa a ser pública y viaja con el perfil, una sola vez', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const img = await upload(c, a, 'image', 'image/png', png(), { width: 10, height: 10 });
    const s = await newStyle(c, a);
    expect((await as(c, b).get('/users/ana')).body).toMatchObject({ profileVersion: null, versions: {} });
    const v = await addProfile(a, s.id, 1, { data: profileData({ layers: [{ kind: 'image', src: 'a1' }] }), images: { a1: img } });
    const r = await as(c, a).patch('/me', { profileVersionId: v.id });
    expect(r.status).toBe(200);
    const key = r.body.profileVersion;
    expect(r.body.versions[key]).toMatchObject({ key, id: v.id, number: 2, type: 'profile', images: { a1: img } });
    expect(r.body.files[img].url).toBeTruthy();

    const g = (await as(c, b).get('/users/ana')).body;
    expect(g.profileVersion).toBe(key);
    expect(g.versions[key].data.layout).toBe('big');
    const warm = (await as(c, b).get('/users/ana').set('X-Known-Versions', key)).body;
    expect(warm.versions).toEqual({});
    expect(warm.files[img].url).toBeTruthy(); // las URLs vencen: también viajan las de las versiones conocidas

    const vs = (await as(c, b).get(`/styles/${s.id}`)).body.versions;
    expect(vs.map((x: any) => [x.number, x.type, x.isPublic, x.profileCount])).toEqual([[2, 'profile', true, 1]]);
    expect((await as(c, a).get('/me')).body.user.profileVersion).toBe(key);
    expect((await as(c, b).post('/files/urls', { ids: [img] })).body.files[img]).toBeTruthy();
  });

  it('se puede usar la de otro (pública), no una privada ajena, ni una de post, ni una que no existe', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    const v = await addProfile(a, s.id);
    for (const id of [v.id, 'nada']) expect((await as(c, b).patch('/me', { profileVersionId: id })).status).toBe(400);
    expect((await as(c, a).patch('/me', { profileVersionId: s.versions[0].id })).status).toBe(400);
    expect((await c.db.styleVersion.findUniqueOrThrow({ where: { id: s.versions[0].id } })).isPublic).toBe(false);
    await as(c, a).post(`/styles/${s.id}/versions/2/publish`);
    expect((await as(c, b).patch('/me', { profileVersionId: v.id })).status).toBe(200);
    // null la saca: vuelve el aspecto de la aplicación
    expect((await as(c, b).patch('/me', { profileVersionId: null })).body.profileVersion).toBe(null);
  });

  it('guardar el contenido no cambia la versión puesta; en los posts no viaja', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const v = await addProfile(a, s.id);
    const key = (await as(c, a).patch('/me', { profileVersionId: v.id })).body.profileVersion;
    expect((await as(c, a).patch('/me', { displayName: 'Ana P.' })).body).toMatchObject({ displayName: 'Ana P.', profileVersion: key });
    const p = await newPost(c, a, s.versions[0].id);
    expect(p.author).not.toHaveProperty('profileVersion');
  });

  it('guardar el estilo desde un perfil deja `desdePost` vacío', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    const v = await addProfile(a, s.id);
    await as(c, a).patch('/me', { profileVersionId: v.id });
    expect((await as(c, b).put(`/me/styles/${s.id}`)).status).toBe(204);
    expect((await c.db.savedStyle.findUniqueOrThrow({ where: { userId_styleId: { userId: b, styleId: s.id } } })).fromPostId).toBe(null);
  });
});

describe('contenido del perfil', () => {
  it('la bio pasa por cleanRuns(): hasta 300 caracteres y sin fuentes que no existen', async () => {
    const a = await user(c, 'ana');
    const r = await as(c, a).patch('/me', { bio: [{ t: 'a'.repeat(290), s: 't1', f: 'nada' }, { t: 'b'.repeat(50), s: 't77', f: 'vt323' }, { t: 'x', s: 'base', html: '<b>' }] });
    expect(r.body.bio).toEqual([{ t: 'a'.repeat(290), s: 't1' }, { t: 'b'.repeat(10), s: 't77', f: 'vt323' }]);
    expect((await as(c, a).patch('/me', { bio: [{ t: ' \n ', s: 'base' }] })).body.bio).toEqual([]);
    expect((await as(c, a).patch('/me', { bio: 'texto plano' })).status).toBe(400);
  });

  it('un nombre visible vacío es el @usuario; de más de 50 caracteres, no', async () => {
    const a = await user(c, 'ana');
    expect((await as(c, a).patch('/me', { displayName: '  ' })).body.displayName).toBe('ana');
    expect((await as(c, a).patch('/me', { displayName: 'x'.repeat(51) })).status).toBe(400);
  });

  it('el avatar se puede quitar', async () => {
    const a = await user(c, 'ana');
    const img = await upload(c, a, 'image', 'image/png', png(), { width: 10, height: 10 });
    await as(c, a).patch('/me', { avatarId: img });
    expect((await as(c, a).patch('/me', { avatarId: null })).body.avatar).toBe(null);
  });
});
