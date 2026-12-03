// Las feeds y los puntos de los posts (docs/feed.md), de punta a punta.
import { VECTOR_SIZE, VECTOR_VERSION } from '@soulnet/model';
import pg from 'pg';
import { DAY, HOUR, MINUTE } from '../src/feed/config.js';
import { FeedJobs } from '../src/feed/jobs.js';
import { FeedMemory } from '../src/feed/memory.js';
import { refreshVectors, vectorOf } from '../src/style-vectors.js';
import { clean } from '@soulnet/model';
import { as, Ctx, makeApp, newPost, newStyle, reset, styleData, user } from './helpers.js';

let c: Ctx;
beforeAll(async () => { c = await makeApp(); });
afterAll(async () => { await c.app.close(); });
beforeEach(async () => { await reset(c); });

const job = () => c.app.get(FeedJobs).run();
const points = async (id: string) => {
  await job();
  return (await c.db.post.findUniqueOrThrow({ where: { id } })).points;
};
const ids = (r: { body: any }) => r.body.items.map((p: any) => p.id) as string[];

// Un usuario directo en la base (sin sesión), con un estilo y su versión pública.
let n = 0;
async function author(data: object = {}) {
  const name = `autor${++n}`;
  const u = await c.db.user.create({ data: { username: name, displayName: name, feed: { create: {} }, account: { create: { email: `${name}@soulnet.test` } } } });
  return { id: u.id, name, version: await version(u.id, data) };
}
async function version(owner: string, data: object = {}) {
  const d = clean(styleData(data));
  const s = await c.db.style.create({
    data: { name: 'x', originalAuthorId: owner, versions: { create: { number: 1, authorId: owner, data: d, ...vectorOf(d), isPublic: true, publishedAt: new Date() } } },
    include: { versions: true },
  });
  return s.versions[0].id;
}
const post = async (a: { id: string; version: string }, ageMs = HOUR, extra: object = {}) =>
  (await c.db.post.create({ data: { authorId: a.id, styleVersionId: a.version, text: [{ t: 'x', s: 'base' }], publishedAt: new Date(Date.now() - ageMs), ...extra } })).id;
// muchos posts, cada uno de un autor y con un estilo propios
const FONTS = ['inter', 'fraunces', 'vt323', 'bungee', 'caveat', 'pixel'];
async function crowd(k: number, ageMs: number) {
  const out: string[] = [];
  for (let i = 0; i < k; i++) out.push(await post(await author({ font: FONTS[i % FONTS.length], border: i % 9, radius: (i * 7) % 40 }), ageMs + i * MINUTE));
  return out;
}

describe('puntos de un post', () => {
  it('suma cada interacción con su peso, sin las del autor', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    const v = s.versions[0].id;
    const p = await newPost(c, a, v);
    expect(await points(p.id)).toBe(0);
    for (const u of [a, b]) {
      await as(c, u).put(`/posts/${p.id}/like`);
      await newPost(c, u, v, { replyToId: p.id });
      await newPost(c, u, v, { quoteId: p.id });
    }
    expect(await points(p.id)).toBe(1 + 2 + 2);
    await as(c, b).put(`/me/styles/${s.id}`).send({ fromPostId: p.id });
    expect(await points(p.id)).toBe(5 + 8);
    await newPost(c, b, v);
    expect(await points(p.id)).toBe(13 + 12);
  });

  it('el mismo usuario cuenta una vez por tipo; lo borrado no cuenta', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    const v = s.versions[0].id;
    const p = await newPost(c, a, v);
    await as(c, b).put(`/me/styles/${s.id}`).send({ fromPostId: p.id });
    const own = [await newPost(c, b, v), await newPost(c, b, v)];
    expect(await points(p.id)).toBe(8 + 12);
    // una respuesta con ese estilo también cuenta como usarlo (y no se suma dos veces)
    const replies = [await newPost(c, b, v, { replyToId: p.id }), await newPost(c, b, v, { replyToId: p.id })];
    const quotes = [await newPost(c, b, v, { quoteId: p.id }), await newPost(c, b, v, { quoteId: p.id })];
    expect(await points(p.id)).toBe(20 + 2 + 2);
    await as(c, b).del(`/posts/${replies[0].id}`);
    expect(await points(p.id)).toBe(24);
    await as(c, b).del(`/posts/${replies[1].id}`);
    for (const q of quotes) await as(c, b).del(`/posts/${q.id}`);
    expect(await points(p.id)).toBe(20);
    for (const q of own) await as(c, b).del(`/posts/${q.id}`);
    expect(await points(p.id)).toBe(8);
    // dejar de tener el estilo resta
    await as(c, b).del(`/me/styles/${s.id}`);
    expect(await points(p.id)).toBe(0);
  });

  it('los posts de más de 30 días conservan el último valor', async () => {
    const a = await author();
    const old = await post(a, 31 * DAY, { points: 7 });
    const recent = await post(a, 29 * DAY, { points: 7 });
    expect(await points(old)).toBe(7);
    expect(await points(recent)).toBe(0);
  });
});

describe('de qué post vino un estilo', () => {
  const saved = (userId: string, styleId: string) => c.db.savedStyle.findUniqueOrThrow({ where: { userId_styleId: { userId, styleId } } });
  const from = async (id: string) => (await c.db.post.findUniqueOrThrow({ where: { id } })).styleFromId;

  it('desdePost queda vacío si el post es propio, si no usa ese estilo, si está borrado, si se guarda desde otro lugar o si ya se tenía', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    const other = await newStyle(c, a);
    const p = await newPost(c, a, s.versions[0].id);
    const q = await newPost(c, a, other.versions[0].id);
    const gone = await newPost(c, a, s.versions[0].id);
    const mine = await newPost(c, b, s.versions[0].id);
    await as(c, a).del(`/posts/${gone.id}`);
    for (const body of [undefined, {}, { fromPostId: 'nada' }, { fromPostId: q.id }, { fromPostId: gone.id }, { fromPostId: mine.id }]) {
      const r = as(c, b).put(`/me/styles/${s.id}`);
      expect((await (body ? r.send(body) : r)).status).toBe(204);
      expect((await saved(b, s.id)).fromPostId).toBeNull();
      // ya lo tiene: guardarlo otra vez desde un post no cambia nada
      await as(c, b).put(`/me/styles/${s.id}`).send({ fromPostId: p.id });
      expect((await saved(b, s.id)).fromPostId).toBeNull();
      await as(c, b).del(`/me/styles/${s.id}`);
    }
    await as(c, b).put(`/me/styles/${s.id}`).send({ fromPostId: p.id });
    expect((await saved(b, s.id)).fromPostId).toBe(p.id);
  });

  it('estiloDesde se copia al publicar, también días después y con una versión nueva del mismo estilo', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    const own = await newStyle(c, b);
    const p = await newPost(c, a, s.versions[0].id);
    expect(await from(p.id)).toBeNull();
    // sin tenerlo guardado desde un post, vacío
    expect(await from((await newPost(c, b, s.versions[0].id)).id)).toBeNull();
    await as(c, b).put(`/me/styles/${s.id}`).send({ fromPostId: p.id });
    await c.db.savedStyle.update({ where: { userId_styleId: { userId: b, styleId: s.id } }, data: { savedAt: new Date(Date.now() - 5 * DAY) } });
    expect(await from((await newPost(c, b, s.versions[0].id)).id)).toBe(p.id);
    expect(await from((await newPost(c, b, s.versions[0].id, { replyToId: p.id })).id)).toBe(p.id);
    const v2 = await as(c, b).post(`/styles/${s.id}/versions`, { basedOn: 1, data: styleData({ font: 'bungee' }) });
    expect(await from((await newPost(c, b, v2.body.id)).id)).toBe(p.id);
    expect(await from((await newPost(c, b, own.versions[0].id)).id)).toBeNull();
  });
});

describe('vector estético', () => {
  it('se guarda al crear cada versión; las que no lo tienen se calculan después', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    await as(c, a).post(`/styles/${s.id}/versions`, { basedOn: 1, data: styleData({ font: 'bungee' }) });
    const rows = await c.db.styleVersion.findMany({ orderBy: { number: 'asc' } });
    for (const r of rows) expect([r.vector.length, r.vectorVersion]).toEqual([VECTOR_SIZE, VECTOR_VERSION]);
    expect(rows[0].vector).not.toEqual(rows[1].vector);
    // una versión de antes de la migración
    await c.db.styleVersion.update({ where: { id: rows[0].id }, data: { vector: [], vectorVersion: 0 } });
    expect(await refreshVectors(c.db)).toBe(1);
    expect((await c.db.styleVersion.findUniqueOrThrow({ where: { id: rows[0].id } })).vector).toEqual(rows[0].vector);
    expect(await refreshVectors(c.db)).toBe(0);
  });
});

describe('"Para vos" con cuenta', () => {
  it('sin respuestas, borrados ni posts propios, por páginas', async () => {
    const me = await user(c, 'ana');
    const a = await author();
    const mine = { id: me, version: await version(me) };
    const ok = [await post(a, 1 * HOUR), await post(await author(), 2 * HOUR), await post(await author(), 3 * HOUR)];
    await post(mine);
    await post(a, HOUR, { replyToId: ok[0] });
    await post(a, HOUR, { deletedAt: new Date() });
    const r1 = await as(c, me).get('/feed?limit=2');
    const r2 = await as(c, me).get(`/feed?limit=2&cursor=${r1.body.next}`);
    expect(r1.body.next).toBe('1:1');
    expect([...ids(r1), ...ids(r2)].sort()).toEqual([...ok].sort());
    // el lote se terminó y no queda ningún candidato
    const r3 = await as(c, me).get(`/feed?cursor=${r2.body.next}`);
    expect(r3.body).toMatchObject({ items: [], next: null });
  });

  it('un post que se borra después de armado el lote se saltea', async () => {
    const me = await user(c, 'ana');
    const all = await crowd(4, HOUR);
    const r1 = await as(c, me).get('/feed?limit=1');
    const rest = all.filter((x) => x !== ids(r1)[0]);
    await c.db.post.update({ where: { id: rest[0] }, data: { deletedAt: new Date() } });
    const r2 = await as(c, me).get(`/feed?cursor=${r1.body.next}`);
    expect(ids(r2).sort()).toEqual(rest.slice(1).sort());
  });

  it('guarda de dónde vino cada post, y solo lo servido queda mostrado', async () => {
    const me = await user(c, 'ana');
    const a = await author();
    const b = await author({ font: 'bungee' });
    await c.db.follow.create({ data: { followerId: me, followedId: a.id } });
    const pa = await post(a, 50 * HOUR);
    const pb = await post({ ...b, version: await version(me) }, HOUR);
    const r = await as(c, me).get('/feed?limit=1');
    expect(ids(r)).toEqual([pb]); // usa un estilo suyo
    const rows = await c.db.feedEntry.findMany({ where: { feedId: me }, orderBy: { position: 'asc' } });
    expect(rows.map((x) => [x.postId, x.sources, !!x.shownAt])).toEqual([[pb, ['yourStyles', 'popular', 'fresh'], true], [pa, ['following', 'popular'], false]]);
  });

  it('un post con un estilo tuyo sube, también si es una versión tuya del estilo de otro', async () => {
    const me = await user(c, 'ana');
    const others = await crowd(6, HOUR);
    const b = await author({ font: 'unbounded' });
    const mine = await post({ ...b, version: await version(me, { font: 'comic' }) }, 2 * HOUR);
    const d = clean(styleData({ font: 'pacifico' }));
    const v2 = await c.db.styleVersion.create({
      data: { styleId: (await c.db.styleVersion.findUniqueOrThrow({ where: { id: b.version } })).styleId, number: 2, authorId: me, data: d, ...vectorOf(d), isPublic: true, publishedAt: new Date() },
    });
    const mine2 = await post({ ...(await author()), version: v2.id }, 2 * HOUR);
    const got = ids(await as(c, me).get('/feed'));
    expect(got).toHaveLength(others.length + 2);
    expect(got.slice(0, 2).sort()).toEqual([mine, mine2].sort());
  });

  it('un GET sin cursor antes de 2 minutos sirve el mismo lote; después, uno nuevo con lo mostrado en 72 h recién al final', async () => {
    const me = await user(c, 'ana');
    const all = await crowd(30, HOUR);
    const r1 = ids(await as(c, me).get('/feed?limit=5'));
    await post(await author(), 0);
    expect(ids(await as(c, me).get('/feed?limit=5'))).toEqual(r1);
    expect(await c.db.feed.findUniqueOrThrow({ where: { userId: me } })).toMatchObject({ batch: 1 });
    await c.db.feed.update({ where: { userId: me }, data: { updatedAt: new Date(Date.now() - 2 * MINUTE - 1) } });
    const r2 = await as(c, me).get('/feed?limit=50');
    expect(r2.body.next).toMatch(/^2:/);
    expect(ids(r2)).toHaveLength(all.length + 1);
    expect(ids(r2).slice(-5)).toEqual(r1);
    // a las 72 h vuelven a poder aparecer
    await c.db.feedEntry.updateMany({ data: { shownAt: new Date(Date.now() - 73 * HOUR) } });
    await c.db.feed.update({ where: { userId: me }, data: { updatedAt: new Date(0) } });
    expect(ids(await as(c, me).get('/feed?limit=50'))).toHaveLength(all.length + 1);
  });

  it('dos pedidos a la vez comparten el lote', async () => {
    const me = await user(c, 'ana');
    await crowd(5, HOUR);
    const [x, y] = await Promise.all([as(c, me).get('/feed'), as(c, me).get('/feed')]);
    expect(ids(x)).toEqual(ids(y));
    expect((await c.db.feed.findUniqueOrThrow({ where: { userId: me } })).batch).toBe(1);
  });

  it('cuando un lote se termina, sigue otro con lo que no se mostró', async () => {
    const me = await user(c, 'ana');
    const first = await crowd(3, HOUR);
    const r1 = await as(c, me).get('/feed');
    expect(ids(r1).sort()).toEqual([...first].sort());
    const fresh = await post(await author(), 0);
    const r2 = await as(c, me).get(`/feed?cursor=${r1.body.next}`);
    expect(ids(r2)).toEqual([fresh]);
    expect(r2.body.next).toBe('2:0');
  });

  it('la ventana se amplía cuando hay pocos posts, y con menos de 20 se aceptan los mostrados hace más de 24 h', async () => {
    const me = await user(c, 'ana');
    const a = await author();
    const all = [await post(a, 3 * DAY), await post(await author(), 20 * DAY), await post(await author(), 90 * DAY)];
    const r = await as(c, me).get('/feed');
    expect(ids(r).sort()).toEqual([...all].sort());
    const again = async (shownAgo: number) => {
      await c.db.feedEntry.updateMany({ data: { shownAt: new Date(Date.now() - shownAgo) } });
      await c.db.feed.update({ where: { userId: me }, data: { updatedAt: new Date(0) } });
      await as(c, me).get('/feed');
      // sin candidatos vuelve la última feed, sin armar otro lote
      return (await c.db.feed.findUniqueOrThrow({ where: { userId: me } })).batch;
    };
    expect(await again(23 * HOUR)).toBe(1);
    expect(await again(25 * HOUR)).toBe(2);
    expect(await c.db.feedEntry.count({ where: { feedId: me, batch: 2, sources: { isEmpty: false } } })).toBe(3);
  });

  describe('cuando no quedan posts nuevos', () => {
    const expire = (me: string) => c.db.feed.update({ where: { userId: me }, data: { updatedAt: new Date(0) } });

    it('vuelve la última feed, en el mismo orden y sin armar otro lote', async () => {
      const me = await user(c, 'ana');
      await crowd(6, HOUR);
      const r1 = await as(c, me).get('/feed?limit=3');
      const order = [...ids(r1), ...ids(await as(c, me).get(`/feed?limit=3&cursor=${r1.body.next}`))];
      for (let i = 0; i < 2; i++) {
        await expire(me);
        const r = await as(c, me).get('/feed?limit=2');
        expect(ids(r)).toEqual(order.slice(0, 2));
        expect(ids(await as(c, me).get(`/feed?cursor=${r.body.next}`))).toEqual(order.slice(2));
      }
      expect(await c.db.feed.findUniqueOrThrow({ where: { userId: me } })).toMatchObject({ firstBatch: 1, batch: 1 });
    });

    it('si la última feed tuvo varios lotes, vuelve entera', async () => {
      const me = await user(c, 'ana');
      await crowd(3, HOUR);
      const r1 = await as(c, me).get('/feed');
      await post(await author(), 0);
      const r2 = await as(c, me).get(`/feed?cursor=${r1.body.next}`);
      const order = [...ids(r1), ...ids(r2)];
      expect(order).toHaveLength(4);
      // también antes de los 2 minutos
      expect(ids(await as(c, me).get('/feed'))).toEqual(order);
      await expire(me);
      const r = await as(c, me).get('/feed?limit=2');
      expect(ids(r)).toEqual(order.slice(0, 2));
      const end = await as(c, me).get(`/feed?cursor=${r.body.next}`);
      expect(ids(end)).toEqual(order.slice(2));
      expect((await as(c, me).get(`/feed?cursor=${end.body.next}`)).body).toMatchObject({ items: [], next: null });
    });

    it('si hay pocos nuevos van primero, y sigue la última feed, sin fuentes', async () => {
      const me = await user(c, 'ana');
      await crowd(3, HOUR);
      const seen = ids(await as(c, me).get('/feed'));
      const fresh = await post(await author(), 0);
      await expire(me);
      expect(ids(await as(c, me).get('/feed'))).toEqual([fresh, ...seen]);
      const rows = await c.db.feedEntry.findMany({ where: { feedId: me, batch: 2 }, orderBy: { position: 'asc' } });
      expect(rows.map((r) => r.sources.length > 0)).toEqual([true, false, false, false]);
      // y esa pasa a ser la última
      await expire(me);
      expect(ids(await as(c, me).get('/feed'))).toEqual([fresh, ...seen]);
    });

    it('al deslizar hasta el final la feed termina, también la repetida', async () => {
      const me = await user(c, 'ana');
      await crowd(3, HOUR);
      for (let i = 0; i < 2; i++) {
        const r = await as(c, me).get('/feed');
        expect(ids(r)).toHaveLength(3);
        expect((await as(c, me).get(`/feed?cursor=${r.body.next}`)).body).toMatchObject({ items: [], next: null });
        await expire(me);
      }
    });

    it('lo que sigue al deslizar no repite la última feed, aunque se haya visto hace más de 24 h', async () => {
      const me = await user(c, 'ana');
      await crowd(3, HOUR);
      const r = await as(c, me).get('/feed');
      await c.db.feedEntry.updateMany({ data: { shownAt: new Date(Date.now() - 25 * HOUR) } });
      await expire(me);
      expect((await as(c, me).get(`/feed?cursor=${r.body.next}`)).body).toMatchObject({ items: [], next: null });
      const fresh = await post(await author(), 0);
      expect(ids(await as(c, me).get(`/feed?cursor=${r.body.next}`))).toEqual([fresh]);
      expect(ids(await as(c, me).get('/feed'))).toEqual([...ids(r), fresh]);
    });

    it('no vuelven los borrados, ninguno sale dos veces y cada usuario tiene la suya', async () => {
      const me = await user(c, 'ana');
      const other = await user(c, 'beto');
      const all = await crowd(4, HOUR);
      const mine = ids(await as(c, me).get('/feed'));
      await as(c, other).get('/feed?limit=1');
      await c.db.post.update({ where: { id: all[0] }, data: { deletedAt: new Date() } });
      await expire(me);
      expect(ids(await as(c, me).get('/feed'))).toEqual(mine.filter((x) => x !== all[0]));
      await expire(other);
      expect(ids(await as(c, other).get('/feed')).sort()).toEqual(all.slice(1).sort());
    });

    it('el lote completado no pasa de su tamaño', async () => {
      const me = await user(c, 'ana');
      const a = await author();
      await c.db.post.createMany({ data: Array.from({ length: 210 }, (_, i) => ({ authorId: a.id, styleVersionId: a.version, text: [], publishedAt: new Date(Date.now() - DAY - i * MINUTE) })) });
      await as(c, me).get('/feed');
      await c.db.feedEntry.updateMany({ data: { shownAt: new Date() } });
      await expire(me);
      await as(c, me).get('/feed');
      const rows = await c.db.feedEntry.findMany({ where: { feedId: me, batch: 2 }, orderBy: { position: 'asc' } });
      expect(rows).toHaveLength(200);
      expect(new Set(rows.map((r) => r.postId)).size).toBe(200);
      expect(rows.findIndex((r) => !r.sources.length)).toBe(10);
    });
  });

  it('con 200 candidatos o más, la ventana es de 7 días', async () => {
    const me = await user(c, 'ana');
    const a = await author();
    await c.db.post.createMany({ data: Array.from({ length: 200 }, (_, i) => ({ authorId: a.id, styleVersionId: a.version, text: [], publishedAt: new Date(Date.now() - 3 * DAY - i * MINUTE) })) });
    const old = await post(await author(), 8 * DAY);
    await as(c, me).get('/feed');
    const rows = await c.db.feedEntry.findMany({ where: { feedId: me } });
    expect(rows).toHaveLength(200);
    expect(rows.some((r) => r.postId === old)).toBe(false);
  });

  it('con 5 interacciones tiene un gusto: Estética parecida trae posts de la memoria, sin los mostrados', async () => {
    const me = await user(c, 'ana');
    const liked = await crowd(5, 40 * DAY);
    await c.db.like.createMany({ data: liked.slice(0, 4).map((postId) => ({ userId: me, postId })) });
    await crowd(3, HOUR);
    await as(c, me).get('/feed');
    const similar = async () => (await c.db.feedEntry.findMany({ where: { feedId: me, sources: { has: 'similar' } } })).length;
    expect(await similar()).toBe(0);
    await c.db.like.create({ data: { userId: me, postId: liked[4] } });
    await c.db.feedEntry.deleteMany();
    await c.db.feed.update({ where: { userId: me }, data: { updatedAt: new Date(0) } });
    await c.app.get(FeedMemory).refresh();
    await as(c, me).get('/feed');
    expect(await similar()).toBe(8);
  });

  it('un cursor mal formado es como no mandarlo', async () => {
    const me = await user(c, 'ana');
    await crowd(3, HOUR);
    const r = ids(await as(c, me).get('/feed'));
    for (const x of ['x', '1', '1:', '-1:2', '1:2:%3Cb%3E', 'cmabc']) expect(ids(await as(c, me).get(`/feed?cursor=${x}`))).toEqual(r);
    // el de un lote que ya no existe sigue con el que toca
    expect(ids(await as(c, me).get('/feed?cursor=999:5'))).toEqual(r);
  });

  it('el límite es de 30 pedidos por minuto por usuario', async () => {
    const me = await user(c, 'ana');
    const other = await user(c, 'beto');
    for (let i = 0; i < 30; i++) expect((await as(c, me).get('/feed')).status).toBe(200);
    const r = await as(c, me).get('/feed');
    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({ code: 'too_many' });
    expect(r.body.retryAfter).toBeGreaterThan(0);
    expect((await as(c, other).get('/feed')).status).toBe(200);
    expect((await as(c).get('/feed')).status).toBe(200);
    expect((await as(c, me).get('/feed/following')).status).toBe(200);
  });
});

describe('"Para vos" sin cuenta', () => {
  it('es igual para todos, por popularidad, y no cambia mientras se desliza', async () => {
    const all = await crowd(12, 3 * HOUR);
    await c.db.post.update({ where: { id: all[11] }, data: { points: 500 } });
    const r1 = await as(c).get('/feed?limit=5');
    expect(ids(r1)[0]).toBe(all[11]);
    expect(ids(await as(c).get('/feed?limit=5'))).toEqual(ids(r1));
    // sale otra instantánea: quien ya estaba deslizando sigue en la suya
    const late = await post(await author(), 0);
    await job();
    const r2 = await as(c).get(`/feed?limit=20&cursor=${r1.body.next}`);
    expect([...ids(r1), ...ids(r2)].sort()).toEqual([...all].sort());
    expect(r2.body.next).toBeNull();
    expect(ids(await as(c).get('/feed?limit=50'))).toContain(late);
    expect(await c.db.globalFeed.count()).toBe(2);
  });

  it('con una instantánea vencida sigue con la actual, sin saltos ni repetir la página anterior', async () => {
    const all = await crowd(20, 3 * HOUR);
    const r1 = await as(c).get('/feed?limit=5');
    await c.db.globalFeed.updateMany({ data: { createdAt: new Date(Date.now() - HOUR - MINUTE) } });
    // lo que ya se vio baja: sin cuidado, se repetiría en la página siguiente
    const seen = ids(r1);
    await c.db.post.updateMany({ where: { id: { notIn: seen } }, data: { publishedAt: new Date(Date.now() - 2 * HOUR) } });
    await c.db.post.updateMany({ where: { id: { in: seen } }, data: { publishedAt: new Date(Date.now() - 4 * HOUR) } });
    await job();
    expect(await c.db.globalFeed.count()).toBe(1);
    const now = ids(await as(c).get('/feed?limit=50'));
    const r2 = await as(c).get(`/feed?limit=50&cursor=${r1.body.next}`);
    expect(r2.status).toBe(200);
    expect(ids(r2)).toEqual(now.slice(5).filter((x) => !seen.includes(x)));
    expect(now.slice(5).some((x) => seen.includes(x))).toBe(true);
    expect(all).toHaveLength(20);
  });

  it('sin respuestas ni borrados, también los que se borran después', async () => {
    const a = await author();
    const p = await post(a);
    const q = await post(await author(), 2 * HOUR);
    await post(a, HOUR, { replyToId: p });
    expect(ids(await as(c).get('/feed')).sort()).toEqual([p, q].sort());
    await c.db.post.update({ where: { id: p }, data: { deletedAt: new Date() } });
    expect(ids(await as(c).get('/feed'))).toEqual([q]);
  });
});

describe('proceso programado', () => {
  it('borra los lotes de más de 7 días y las instantáneas de más de una hora, y deja siempre la última', async () => {
    const me = await user(c, 'ana');
    await crowd(3, HOUR);
    await as(c, me).get('/feed');
    await c.db.feedEntry.updateMany({ where: { position: 0 }, data: { createdAt: new Date(Date.now() - 7 * DAY - MINUTE) } });
    await job();
    expect(await c.db.feedEntry.count()).toBe(2);
    await c.db.globalFeed.updateMany({ data: { createdAt: new Date(Date.now() - DAY) } });
    await c.db.post.updateMany({ data: { deletedAt: new Date() } }); // no hay con qué armar otra
    await job();
    expect(await c.db.globalFeed.count()).toBe(1);
  });

  it('con el lock tomado por otra instancia, no toca la base', async () => {
    const p = await post(await author(), HOUR, { points: 3 });
    const other = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await other.connect();
    await other.query('SELECT pg_advisory_lock(7630001)');
    await job();
    expect((await c.db.post.findUniqueOrThrow({ where: { id: p } })).points).toBe(3);
    expect(await c.db.globalFeed.count()).toBe(0);
    await other.end();
    expect(await points(p)).toBe(0);
    expect(await c.db.globalFeed.count()).toBe(1);
  });
});

describe('"Siguiendo"', () => {
  it('cronológica, solo de quienes sigo, sin respuestas ni borrados', async () => {
    const me = await user(c, 'ana');
    const b = await author();
    await c.db.follow.create({ data: { followerId: me, followedId: b.id } });
    const old = await post(b, 60 * DAY, { points: 999 });
    const mid = await post(b, 2 * HOUR);
    const last = await post(b, HOUR);
    await post(await author()); // de alguien que no sigo
    await post(b, HOUR, { replyToId: old });
    await post(b, HOUR, { deletedAt: new Date() });
    const r1 = await as(c, me).get('/feed/following?limit=1');
    expect(ids(r1)).toEqual([last]);
    // el cursor sigue valiendo aunque ese post se borre
    await c.db.post.update({ where: { id: last }, data: { deletedAt: new Date() } });
    const r2 = await as(c, me).get(`/feed/following?limit=5&cursor=${r1.body.next}`);
    expect(ids(r2)).toEqual([mid, old]);
    expect(r2.body.next).toBeNull();
  });
});
