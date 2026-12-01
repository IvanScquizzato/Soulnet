// Datos de ejemplo para desarrollo (npm run db:seed): los posts de ejemplo del prototipo (Lucía, Martina, Rami,
// Sofía, Ámbar y Tomás) como usuarios con su estilo, su post, algunos seguimientos, me gusta y una respuesta.
// Se puede correr más de una vez: lo que ya existe no se duplica.
// TODO(producto): el algoritmo de la feed está pendiente; acá cada feed se llena con todos los posts, del más nuevo
// al más viejo, solo para poder probar la API.
// La galería de Sofía no se carga: en el prototipo son SVG generados, y el servidor acepta JPEG, PNG, WebP o GIF.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { FONTS, SAMPLE, clean, cleanRuns } from '@soulnet/model';
import { PrismaClient } from '../src/generated/prisma/client.js';

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

type Sample = { preset: string; name: string; handle: string; runs: unknown; s: unknown };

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
    if (!u) u = await db.user.create({ data: { username, displayName: p.name, feed: { create: {} } } });
    let post = await db.post.findFirst({ where: { authorId: u.id, replyToId: null, quoteId: null } });
    if (!post) {
      const at = new Date(Date.now() - (minutes -= 90) * 60_000 - 90 * 60_000);
      const style = await db.style.create({
        data: {
          name: p.preset,
          originalAuthorId: u.id,
          createdAt: at,
          savedBy: { create: { userId: u.id } },
          versions: { create: { number: 1, authorId: u.id, data: clean(p.s), isPublic: true, publishedAt: at, createdAt: at } },
        },
        include: { versions: true },
      });
      post = await db.post.create({
        data: { authorId: u.id, styleVersionId: style.versions[0].id, text: cleanRuns(p.runs) ?? [], publishedAt: at },
      });
    }
    users.push({ id: u.id, post: post.id });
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
    await db.post.create({
      data: { authorId: martu.id, replyToId: lu.post, styleVersionId: v.styleVersionId, text: [{ t: 'eso es sospechoso. revisá los tests.', s: 'base' }] },
    });
  }

  // una cita: el tercero cita el post del primero, con su propio estilo
  const third = users[2];
  if (lu && third && !(await db.post.findFirst({ where: { quoteId: lu.post } }))) {
    const v = await db.post.findUniqueOrThrow({ where: { id: third.post }, select: { styleVersionId: true } });
    await db.post.create({
      data: { authorId: third.id, quoteId: lu.post, styleVersionId: v.styleVersionId, text: [{ t: 'esto lo tienen que ver todos', s: 'base' }] },
    });
  }

  // TODO(producto): reemplazar por el algoritmo de la feed cuando esté definido
  const posts = await db.post.findMany({ where: { replyToId: null, deletedAt: null }, orderBy: { publishedAt: 'desc' }, select: { id: true } });
  for (const u of await db.user.findMany({ select: { id: true } })) {
    await db.feed.upsert({ where: { userId: u.id }, create: { userId: u.id }, update: {} });
    await db.feedEntry.deleteMany({ where: { feedId: u.id } });
    await db.feedEntry.createMany({ data: posts.map((p, i) => ({ feedId: u.id, postId: p.id, position: i })) });
  }

  console.log(`Listo: ${users.length} usuarios de ejemplo con sus estilos y posts.`);
  for (const u of await db.user.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true, username: true } }))
    console.log(`  ${u.username.padEnd(16)} X-User-Id: ${u.id}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
