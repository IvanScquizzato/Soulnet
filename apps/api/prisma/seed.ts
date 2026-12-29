// Datos de ejemplo para desarrollo (npm run db:seed): los posts de ejemplo del prototipo (Lucía, Martina, Rami,
// Sofía, Ámbar y Tomás) como usuarios con su cuenta (<usuario>@soulnet.test), su estilo, su post, algunos
// seguimientos, me gusta y una respuesta.
// Se puede correr más de una vez: lo que ya existe no se duplica.
// Las feeds no se llenan acá: se arman solas (docs/feed.md).
// La galería de Sofía no se carga: en el prototipo son SVG generados, y el servidor acepta JPEG, PNG, WebP o GIF.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { FONTS, SAMPLE, clean, cleanRuns, postToProfile } from '@soulnet/model';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { searchOf } from '../src/search/text.js';
import { lookOf } from '../src/style-vectors.js';

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

type Run = { t: string; s: string };
type Sample = { preset: string; name: string; handle: string; runs: unknown; s: unknown };

const PROFILES = [
  { style: { layout: 'side', avShape: 'hex', avSize: 72, tabMark: 'underline', tabFont: 'base' }, bio: [{ t: 'escribo código de noche y ', s: 'base' }, { t: 'lo borro de día', s: 't2' }, { t: '.', s: 'base' }] },
  { style: { layout: 'big', avShape: 'rect', avSize: 96, avRing: 4, followShape: 'rect', tabUpper: true, tabBold: true, tabMarkRadius: 0, tabRadius: 0 }, bio: [{ t: 'hago fanzines con fotocopias y poco presupuesto. si te gusta lo prolijo, seguí de largo.', s: 'base' }] },
];

async function main() {
  for (const [id, name] of FONTS as unknown as [string, string][]) {
    await db.font.upsert({ where: { id }, create: { id, name, family: name }, update: {} });
  }

  const samples = (SAMPLE as (Sample | null)[]).filter((x): x is Sample => !!x);
  const users: { id: string; post: string }[] = [];
  let minutes = samples.length * 90;
  for (const p of samples) {
    const username = p.handle.replace(/^@/, '').replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    let u = await db.user.findUnique({ where: { username } });
    if (!u) {
      const email = `${username}@soulnet.test`;
      const account = await db.account.upsert({ where: { email }, create: { email, emailVerified: true, name: p.name }, update: {} });
      u = await db.user.create({ data: { accountId: account.id, username, displayName: p.name, feed: { create: {} } } });
    }
    let post = await db.post.findFirst({ where: { authorId: u.id, replyToId: null, quoteId: null } });
    if (!post) {
      const at = new Date(Date.now() - (minutes -= 90) * 60_000 - 90 * 60_000);
      const data = clean(p.s);
      const style = await db.style.create({
        data: {
          name: p.preset,
          originalAuthorId: u.id,
          createdAt: at,
          savedBy: { create: { userId: u.id } },
          versions: { create: { number: 1, authorId: u.id, data, ...lookOf(data), isPublic: true, publishedAt: at, createdAt: at } },
        },
        include: { versions: true },
      });
      const text = (cleanRuns(p.runs) ?? []) as Run[];
      post = await db.post.create({
        data: { authorId: u.id, styleVersionId: style.versions[0].id, text, publishedAt: at, ...searchOf(text) },
      });
    }
    users.push({ id: u.id, post: post.id });
  }

  // dos perfiles con su versión de perfil (docs/editor-de-perfil.md): la de su post, convertida, con algunos cambios
  for (const [i, look] of PROFILES.entries()) {
    const u = users[i * 2];
    if (!u) continue;
    const v = await db.post.findUniqueOrThrow({ where: { id: u.post }, select: { styleVersion: { select: { id: true, styleId: true, data: true } } } });
    const { styleId, id, data: post } = v.styleVersion;
    if (await db.styleVersion.findFirst({ where: { type: 'profile', authorId: u.id } })) continue;
    const last = await db.styleVersion.aggregate({ where: { styleId }, _max: { number: true } });
    const data = clean({ ...postToProfile(clean(post)), ...look.style });
    const pv = await db.styleVersion.create({
      data: {
        styleId, number: last._max.number! + 1, type: 'profile', authorId: u.id, basedOnId: id, isPublic: true, publishedAt: new Date(),
        data, ...lookOf(data),
      },
    });
    await db.user.update({ where: { id: u.id }, data: { profileVersionId: pv.id, bio: cleanRuns(look.bio) ?? [] } });
  }

  // cada uno sigue al siguiente y le da me gusta a los posts de los demás (salvo a uno)
  for (let i = 0; i < users.length; i++) {
    const a = users[i];
    const b = users[(i + 1) % users.length];
    await db.follow.upsert({
      where: { followerId_followedId: { followerId: a.id, followedId: b.id } },
      create: { followerId: a.id, followedId: b.id },
      update: {},
    });
    for (let j = 0; j < users.length; j++) {
      if (j === i || j === (i + 2) % users.length) continue;
      await db.like.upsert({
        where: { userId_postId: { userId: a.id, postId: users[j].post } },
        create: { userId: a.id, postId: users[j].post },
        update: {},
      });
    }
  }

  // una respuesta: Martina le contesta a Lucía con su propio estilo
  const [lu, martu] = users;
  if (lu && martu && !(await db.post.findFirst({ where: { replyToId: lu.post } }))) {
    const v = await db.post.findUniqueOrThrow({ where: { id: martu.post }, select: { styleVersionId: true } });
    const text = [{ t: 'eso es sospechoso. revisá los tests.', s: 'base' }];
    await db.post.create({
      data: { authorId: martu.id, replyToId: lu.post, styleVersionId: v.styleVersionId, text, ...searchOf(text) },
    });
  }

  // una cita: el tercero cita el post del primero, con su propio estilo
  const third = users[2];
  if (lu && third && !(await db.post.findFirst({ where: { quoteId: lu.post } }))) {
    const v = await db.post.findUniqueOrThrow({ where: { id: third.post }, select: { styleVersionId: true } });
    const text = [{ t: 'esto lo tienen que ver todos', s: 'base' }];
    await db.post.create({
      data: { authorId: third.id, quoteId: lu.post, styleVersionId: v.styleVersionId, text, ...searchOf(text) },
    });
  }

  console.log(`Listo: ${users.length} usuarios de ejemplo con sus estilos y posts.`);
  for (const u of await db.user.findMany({ orderBy: { createdAt: 'asc' }, select: { username: true, account: { select: { email: true } } } }))
    console.log(`  @${u.username.padEnd(16)} ${u.account.email}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
