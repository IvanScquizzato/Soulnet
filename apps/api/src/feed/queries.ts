// Las consultas de las feeds (docs/feed.md): los puntos, los candidatos de cada fuente y lo que se sabe de quien mira.
import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { FEED } from './config.js';
import type { Source } from './rank.js';

type Db = Pick<PrismaClient, '$queryRaw' | '$executeRaw'>;

// Las fechas se guardan en UTC, sin zona: así la comparación no depende de la zona horaria de la conexión.
export const ts = (d: Date | number) => Prisma.sql`${new Date(d).toISOString().slice(0, -1)}::timestamp`;
const W = FEED.weights;
const w = (n: number) => Prisma.sql`${n}::float8`;

// ---------- puntos de un post ----------

// Recalcula los puntos de los posts publicados desde `since`. El autor no cuenta, y cada usuario cuenta una vez por tipo
// de interacción. Devuelve cuántos cambiaron.
export const recalcPoints = (db: Db, since: number) => db.$executeRaw`
  WITH p AS (SELECT "id", "authorId" FROM "Post" WHERE "publishedAt" > ${ts(since)}),
  i AS (
    SELECT p."id", count(*) * ${w(W.like)} AS pts
      FROM "Like" x JOIN p ON p."id" = x."postId" AND p."authorId" <> x."userId" GROUP BY 1
    UNION ALL
    SELECT p."id", count(DISTINCT x."authorId") * ${w(W.reply)}
      FROM "Post" x JOIN p ON p."id" = x."replyToId" AND p."authorId" <> x."authorId" WHERE x."deletedAt" IS NULL GROUP BY 1
    UNION ALL
    SELECT p."id", count(DISTINCT x."authorId") * ${w(W.quote)}
      FROM "Post" x JOIN p ON p."id" = x."quoteId" AND p."authorId" <> x."authorId" WHERE x."deletedAt" IS NULL GROUP BY 1
    UNION ALL
    SELECT p."id", count(*) * ${w(W.saveStyle)}
      FROM "SavedStyle" x JOIN p ON p."id" = x."fromPostId" AND p."authorId" <> x."userId" GROUP BY 1
    UNION ALL
    SELECT p."id", count(DISTINCT x."authorId") * ${w(W.useStyle)}
      FROM "Post" x JOIN p ON p."id" = x."styleFromId" AND p."authorId" <> x."authorId" WHERE x."deletedAt" IS NULL GROUP BY 1
  ),
  t AS (SELECT p."id", coalesce(sum(i.pts), 0) AS pts FROM p LEFT JOIN i USING ("id") GROUP BY 1)
  UPDATE "Post" SET "points" = t.pts FROM t WHERE "Post"."id" = t."id" AND "Post"."points" <> t.pts`;

// ---------- quien mira ----------

export type Interaction = { authorId: string; versionId: string; weight: number; at: Date };

// Los posts de otros con los que interactuó desde `since`, una fila por tipo de interacción, con su peso.
export const interactionsOf = (db: Db, me: string, since: number) => db.$queryRaw<Interaction[]>`
  SELECT p."authorId", p."styleVersionId" AS "versionId", i.weight, i.at
  FROM (
    SELECT "postId" AS id, ${w(W.like)} AS weight, "createdAt" AS at FROM "Like" WHERE "userId" = ${me}
    UNION ALL
    SELECT "replyToId", ${w(W.reply)}, max("publishedAt") FROM "Post" WHERE "authorId" = ${me} AND "replyToId" IS NOT NULL AND "deletedAt" IS NULL GROUP BY 1
    UNION ALL
    SELECT "quoteId", ${w(W.quote)}, max("publishedAt") FROM "Post" WHERE "authorId" = ${me} AND "quoteId" IS NOT NULL AND "deletedAt" IS NULL GROUP BY 1
    UNION ALL
    SELECT "fromPostId", ${w(W.saveStyle)}, "savedAt" FROM "SavedStyle" WHERE "userId" = ${me} AND "fromPostId" IS NOT NULL
    UNION ALL
    SELECT "styleFromId", ${w(W.useStyle)}, max("publishedAt") FROM "Post" WHERE "authorId" = ${me} AND "styleFromId" IS NOT NULL AND "deletedAt" IS NULL GROUP BY 1
  ) i JOIN "Post" p ON p."id" = i.id
  WHERE i.at > ${ts(since)} AND p."authorId" <> ${me}`;

// ---------- candidatos ----------

// Lo que hace falta de cada post para puntuarlo y ordenarlo.
export type PostRow = {
  id: string;
  authorId: string;
  publishedAt: Date;
  points: number;
  versionId: string;
  styleId: string;
  versionAuthorId: string;
  styleAuthorId: string;
};

const COLUMNS = Prisma.sql`p."id", p."authorId", p."publishedAt", p."points", v."id" AS "versionId", v."styleId", v."authorId" AS "versionAuthorId", s."originalAuthorId" AS "styleAuthorId"`;
const TABLES = Prisma.sql`"Post" p JOIN "StyleVersion" v ON v."id" = p."styleVersionId" JOIN "Style" s ON s."id" = v."styleId"`;
// ninguna feed tiene respuestas ni borrados
const LISTED = Prisma.sql`p."replyToId" IS NULL AND p."deletedAt" IS NULL`;
const RECENT = Prisma.sql`p."publishedAt" DESC, p."id" DESC`;

export const popularitySql = (now: number) => {
  const { gain, delay, decay } = FEED.popularity;
  return Prisma.sql`power(1 + p."points", ${w(gain)}) / power(greatest(0, extract(epoch FROM ${ts(now)} - p."publishedAt")::float8 / 3600) + ${w(delay)}, ${w(decay)})`;
};

export type Scope = {
  now: number;
  since: number | null; // publicados desde entonces (null: todos)
  viewer: { id: string; hideSince: number } | null; // sin los propios ni los que se le mostraron desde `hideSince`
};

const where = (c: Scope) => Prisma.sql`${LISTED}
  AND p."publishedAt" <= ${ts(c.now)}
  ${c.since === null ? Prisma.empty : Prisma.sql`AND p."publishedAt" > ${ts(c.since)}`}
  ${c.viewer === null ? Prisma.empty : Prisma.sql`AND p."authorId" <> ${c.viewer.id}
  AND NOT EXISTS (SELECT 1 FROM "FeedEntry" e WHERE e."feedId" = ${c.viewer.id} AND e."shownAt" > ${ts(c.viewer.hideSince)} AND e."postId" = p."id")`}`;

type Query = (db: Db, c: Scope) => Promise<PostRow[]>;

// Cada fuente que sale de una consulta (la otra, Estética parecida, se busca en memoria: rank.ts).
export const SOURCE_QUERIES: Record<Exclude<Source, 'similar'>, Query> = {
  following: (db, c) =>
    !c.viewer ? Promise.resolve([]) : db.$queryRaw<PostRow[]>`
      SELECT ${COLUMNS} FROM ${TABLES} JOIN "Follow" f ON f."followedId" = p."authorId" AND f."followerId" = ${c.viewer.id}
      WHERE ${where(c)} ORDER BY ${RECENT} LIMIT ${FEED.sources.following}`,
  yourStyles: (db, c) =>
    !c.viewer ? Promise.resolve([]) : db.$queryRaw<PostRow[]>`
      SELECT ${COLUMNS} FROM ${TABLES}
      WHERE ${where(c)} AND (s."originalAuthorId" = ${c.viewer.id} OR v."authorId" = ${c.viewer.id})
      ORDER BY ${RECENT} LIMIT ${FEED.sources.yourStyles}`,
  popular: (db, c) => db.$queryRaw<PostRow[]>`
    SELECT ${COLUMNS} FROM ${TABLES} WHERE ${where(c)}
    ORDER BY ${popularitySql(c.now)} DESC, ${RECENT} LIMIT ${c.viewer ? FEED.sources.popular : FEED.global.candidates}`,
  fresh: (db, c) => db.$queryRaw<PostRow[]>`
    SELECT ${COLUMNS} FROM ${TABLES}
    WHERE ${where({ ...c, since: c.now - FEED.fresh.within })} AND p."points" < ${w(FEED.fresh.maxPoints)}
    ORDER BY ${RECENT} LIMIT ${FEED.sources.fresh}`,
};

// Los posts que se tienen en memoria: todos los de la primera ventana y, si son menos que `memoryPosts`, los más recientes
// hasta completar. Del más nuevo al más viejo.
export const memoryPosts = (db: Db, now: number) => db.$queryRaw<PostRow[]>`
  SELECT ${COLUMNS} FROM ${TABLES} WHERE ${LISTED} ORDER BY ${RECENT}
  LIMIT greatest(${FEED.memoryPosts}::bigint, (SELECT count(*) FROM "Post" p WHERE ${LISTED} AND p."publishedAt" > ${ts(now - (FEED.windows[0] ?? 0))}))`;
