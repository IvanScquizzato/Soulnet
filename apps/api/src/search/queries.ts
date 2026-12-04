// Las consultas de la búsqueda (docs/busqueda.md, "Implementación"). Cada una devuelve una página de ids con sus claves de
// orden; los datos completos los busca search.service.ts.
import { BY_FOLLOWED, MY_STYLES, searchTerms, traitGroups, wantsAll, filterOf } from '@soulnet/model';
import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { DAY, HOUR } from '../feed/config.js';
import { popularitySql, ts } from '../feed/queries.js';
import { SEARCH } from './config.js';

type Db = Pick<PrismaClient, '$queryRaw' | '$executeRaw'>;
type Sql = Prisma.Sql;

// Una búsqueda limpia (cleanSearch() de @soulnet/model).
export type Search = {
  tab: 'posts' | 'perfiles' | 'estilos';
  q: string;
  f: Record<string, string[] | undefined>;
  modo: Record<string, string | undefined>;
  desde: string | null;
  hasta: string | null;
  like: string | null;
  orden: string;
  vista: 'feed' | 'grilla';
};

// Las versiones parecidas a la de "Parecido a", con cuánto se parecen.
export type SimilarTo = { ids: string[]; similar: number[]; styleId: string; postId: string | null };

export type Query = {
  s: Search;
  me?: string;
  now: number; // el mismo en todas las páginas de una búsqueda: la popularidad depende de la edad
  like: SimilarTo | null;
  after: { keys: number[]; id: string } | null; // el último de la página anterior
  take: number;
};

export type Hit = { id: string; keys: number[] };

const { empty, join, sql } = Prisma;
const num = (n: number) => sql`${n}::float8`;
const all = (list: Sql[]) => (list.length ? join(list, ' AND ') : sql`true`);
const any = (list: Sql[]) => sql`(${join(list, ' OR ')})`;

// ---------- el texto ----------

type Term = { words: string[]; phrase: boolean };
const termsOf = (q: string) => searchTerms(q) as Term[];
const plain = (t: Term) => sql`soulnet_plano(${t.words.join(' ')})`;

// Lo buscado, para un tsvector: cada palabra, quizá a medio escribir, y cada frase, exacta. Con algo que la base no
// reconoce como palabra queda en NULL: no coincide nada.
const tsquery = (terms: Term[]) =>
  sql`(${join(terms.map((t) => (t.phrase ? sql`phraseto_tsquery('simple', nullif(${plain(t)}, ''))` : sql`to_tsquery('simple', replace(nullif(${plain(t)}, ''), ' ', ' <-> ') || ':*')`)), ' && ')})`;

// Lo mismo en un nombre (con sus trigramas): que alguna de sus palabras empiece así. `name` es texto simple.
const inName = (name: Sql, t: Term) =>
  t.phrase
    ? sql`((' ' || soulnet_plano(${name})) LIKE '% ' || nullif(${plain(t)}, '') || '%' AND (' ' || soulnet_plano(${name}) || ' ') LIKE '% ' || ${plain(t)} || ' %')`
    : sql`(' ' || soulnet_plano(${name})) LIKE '% ' || nullif(${plain(t)}, '') || '%'`;

const alike = (name: Sql, terms: Term[]) => sql`coalesce(similarity(soulnet_plano(${name}), soulnet_plano(${terms.flatMap((t) => t.words).join(' ')})), 0)::float8`;
const boost = (weight: number, n: Sql) => sql`(1 + ${num(weight)} * ln(1 + ${n}::float8))`;

// ---------- filtros ----------

// De estética: los rasgos de una versión (alias v). De cada grupo alcanza con uno.
function looks(s: Search): Sql[] {
  const groups = traitGroups(s) as string[][];
  const must = groups.filter((g) => g.length === 1).flat();
  return [
    ...(must.length ? [sql`v."traits" @> ${must}::text[]`] : []),
    ...groups.filter((g) => g.length > 1).map((g) => sql`v."traits" && ${g}::text[]`),
  ];
}

// Las opciones elegidas de un filtro, con "Cualquiera" o "Todas".
function options(s: Search, id: string, of: Record<string, Sql>): Sql[] {
  const list = (s.f[id] ?? []).map((o) => of[o]).filter(Boolean);
  if (!list.length) return [];
  return wantsAll(s, filterOf(s.tab, id)) ? list : [any(list)];
}

const AGO: Record<string, number> = { '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY, '1a': 365 * DAY };

// Las fechas son días en UTC, los dos incluidos.
function dates(s: Search, now: number, at: Sql): Sql[] {
  const o = s.f.fecha?.[0];
  if (!o) return [];
  if (AGO[o]) return [sql`${at} > ${ts(now - AGO[o])}`];
  return [
    ...(s.desde ? [sql`${at} >= ${ts(Date.parse(s.desde + 'T00:00:00Z'))}`] : []),
    ...(s.hasta ? [sql`${at} < ${ts(Date.parse(s.hasta + 'T00:00:00Z') + 24 * HOUR)}`] : []),
  ];
}

// Un estilo, con todas sus versiones o una sola (`<id>.<número>`).
function styleIs(o: string): Sql {
  const [id, n] = o.split('.');
  return n ? sql`(v."styleId" = ${id} AND v."number" = ${Number(n)})` : sql`v."styleId" = ${id}`;
}

// las versiones parecidas, como tabla (la versión, cuánto se parece)
const similarTable = (l: SimilarTo) => sql`unnest(${l.ids}::text[], ${l.similar}::float8[]) AS l(version, sim)`;

// ---------- orden y páginas ----------

// Una clave de orden, siempre de mayor a menor. Las fechas se comparan como fechas, para usar sus índices.
type Key = { sql: Sql; date?: boolean };
const keyValue = (k: Key) => (k.date ? sql`(extract(epoch FROM ${k.sql}) * 1000)::float8` : sql`(${k.sql})::float8`);

const columns = (keys: Key[]) => sql`ARRAY[${join(keys.map(keyValue), ', ')}] AS keys`;
const orderBy = (keys: Key[], id: Sql) => sql`ORDER BY ${join(keys.map((k) => sql`${k.sql} DESC`), ', ')}, ${id} DESC`;
const afterLast = (keys: Key[], id: Sql, a: Query['after']): Sql[] =>
  a && a.keys.length === keys.length
    ? [sql`(${join(keys.map((k) => k.sql), ', ')}, ${id}) < (${join(keys.map((k, i) => (k.date ? ts(a.keys[i]) : num(a.keys[i]))), ', ')}, ${a.id})`]
    : [];

// ---------- posts ----------

export function findPosts(db: Db, { s, me, now, like, after, take }: Query) {
  const terms = termsOf(s.q);
  const type = s.f.tipo?.[0];
  const by = s.f.de ?? [];
  const style = s.f.estilo?.[0];
  const noGallery = sql`(NOT p."hasPhotos" AND NOT p."hasVideos")`;
  const popular: Key = { sql: popularitySql(now) };
  const recent: Key = { sql: sql`p."publishedAt"`, date: true };
  const relevance = sql`ts_rank_cd(p."search", ${terms.length ? tsquery(terms) : sql`NULL`})::float8 * ${boost(SEARCH.postPoints, sql`p."points"`)}`;
  const keys: Key[] =
    s.orden === 'relevantes' ? [{ sql: relevance }]
    : s.orden === 'parecidos' && like ? [{ sql: sql`l.sim` }, popular]
    : s.orden === 'recientes' ? [recent]
    : [popular];
  const id = sql`p."id"`;
  return db.$queryRaw<(Hit & { text: string })[]>`
    SELECT ${id}, p."plainText" AS text, ${columns(keys)}
    FROM "Post" p JOIN "StyleVersion" v ON v."id" = p."styleVersionId" JOIN "Style" s ON s."id" = v."styleId" JOIN "User" u ON u."id" = p."authorId"
      ${like ? sql`JOIN ${similarTable(like)} ON l.version = p."styleVersionId"` : empty}
    WHERE ${all([
      sql`p."deletedAt" IS NULL`,
      sql`p."publishedAt" <= ${ts(now)}`,
      ...(type === 'todo' ? [] : [type === 'respuestas' ? sql`p."replyToId" IS NOT NULL` : sql`p."replyToId" IS NULL`]),
      ...(terms.length ? [sql`p."search" @@ ${tsquery(terms)}`] : []),
      ...options(s, 'tiene', {
        fotos: sql`p."hasPhotos"`,
        videos: sql`p."hasVideos"`,
        cita: sql`p."quoteId" IS NOT NULL`,
        texto: sql`(${noGallery} AND p."quoteId" IS NULL)`,
      }),
      ...(by.includes(BY_FOLLOWED) ? [sql`EXISTS (SELECT 1 FROM "Follow" f WHERE f."followerId" = ${me} AND f."followedId" = p."authorId")`]
        : by.length ? [sql`u."username" = ANY(${by}::text[])`] : []),
      ...(style === MY_STYLES ? [sql`(s."originalAuthorId" = ${me} OR v."authorId" = ${me})`] : style ? [styleIs(style)] : []),
      ...dates(s, now, sql`p."publishedAt"`),
      ...looks(s),
      ...(like?.postId ? [sql`p."id" <> ${like.postId}`] : []),
      ...afterLast(keys, id, after),
    ])}
    ${orderBy(keys, id)} LIMIT ${take}`;
}

// ---------- perfiles ----------

const followers = sql`(SELECT count(*) FROM "Follow" f WHERE f."followedId" = u."id")`;
const follows = (a: Sql, b: Sql) => sql`EXISTS (SELECT 1 FROM "Follow" f WHERE f."followerId" = ${a} AND f."followedId" = ${b})`;

export function findUsers(db: Db, { s, me, now, after, take }: Query) {
  const terms = termsOf(s.q);
  const rel = s.f.relacion?.[0];
  const worn = s.f.puesto?.[0];
  const min = s.f.seguidores?.[0];
  const exact = s.q.replace(/^@+/, '').trim().toLowerCase();
  const name = [sql`u."username"`, sql`u."displayName"`];
  const relevance = sql`(greatest(${alike(name[0], terms)}, ${alike(name[1], terms)}) + ${num(SEARCH.bio)} * coalesce(ts_rank_cd(u."bioSearch", ${terms.length ? tsquery(terms) : sql`NULL`}), 0)::float8) * ${boost(SEARCH.followers, followers)}`;
  const keys: Key[] =
    s.orden === 'relevantes' ? [{ sql: sql`(u."username" = ${exact})::int::float8` }, { sql: relevance }]
    : s.orden === 'recientes' ? [{ sql: sql`u."createdAt"`, date: true }]
    : [{ sql: sql`${followers}::float8` }];
  const id = sql`u."id"`;
  return db.$queryRaw<Hit[]>`
    SELECT ${id}, ${columns(keys)}
    FROM "User" u LEFT JOIN "StyleVersion" v ON v."id" = u."profileVersionId"
    WHERE ${all([
      sql`u."createdAt" <= ${ts(now)}`,
      ...terms.map((t) => any([...name.map((n) => inName(n, t)), sql`u."bioSearch" @@ ${tsquery([t])}`])),
      ...(rel === 'sigo' ? [follows(sql`${me}`, id)] : rel === 'no-sigo' ? [sql`u."id" <> ${me}`, sql`NOT ${follows(sql`${me}`, id)}`] : rel === 'me-siguen' ? [follows(id, sql`${me}`)] : []),
      ...(worn ? [worn === 'estilo' ? sql`u."profileVersionId" IS NOT NULL` : sql`u."profileVersionId" IS NULL`] : []),
      ...(min ? [sql`${followers} > ${Number(min)}`] : []),
      // autor original de algún estilo que usa al menos otro usuario en un post
      ...(s.f.crea ? [sql`EXISTS (
        SELECT 1 FROM "Style" cs JOIN "StyleVersion" cv ON cv."styleId" = cs."id" JOIN "Post" cp ON cp."styleVersionId" = cv."id"
        WHERE cs."originalAuthorId" = u."id" AND cp."authorId" <> u."id" AND cp."deletedAt" IS NULL)`] : []),
      ...(s.f.estilo ? [styleIs(s.f.estilo[0])] : []),
      ...looks(s),
      ...afterLast(keys, id, after),
    ])}
    ${orderBy(keys, id)} LIMIT ${take}`;
}

// ---------- estilos ----------

// Cuántos posts no borrados usan una versión y, si es de perfil, cuántos perfiles.
const uses = (version: Sql) => sql`((SELECT count(*) FROM "Post" x WHERE x."styleVersionId" = ${version} AND x."deletedAt" IS NULL) + (SELECT count(*) FROM "User" x WHERE x."profileVersionId" = ${version}))`;
// las versiones que puede ver quien mira (alias v)
const visible = (me?: string) => (me ? sql`(v."isPublic" OR v."authorId" = ${me})` : sql`v."isPublic"`);
// cuándo se hizo pública; las privadas propias, cuándo se creó
const versionDate = sql`coalesce(v."publishedAt", v."createdAt")`;

export type StyleHit = Hit & { versionId: string };

// Un estilo aparece si alguna de sus versiones visibles cumple a la vez todos los filtros que son de una versión (los de
// estética, el tipo y la fecha). `versionId`: la que coincide; si son varias, la más usada y, si empatan, la más nueva.
export function findStyles(db: Db, { s, me, now, like, after, take }: Query) {
  const terms = termsOf(s.q);
  const type = s.f.tipo?.[0];
  const by = s.f.de ?? [];
  const min = s.f.guardado?.[0];
  const saves = sql`(SELECT count(*) FROM "SavedStyle" x WHERE x."styleId" = s."id")`;
  const has = sql`EXISTS (SELECT 1 FROM "SavedStyle" x WHERE x."styleId" = s."id" AND x."userId" = ${me})`;
  const ofStyle = sql`SELECT 1 FROM "StyleVersion" v WHERE v."styleId" = s."id" AND ${visible(me)}`;
  const best = sql`greatest(${alike(sql`s."name"`, terms)}, (SELECT max(${alike(sql`v."name"`, terms)}) FROM "StyleVersion" v WHERE v."styleId" = s."id" AND ${visible(me)}))`;
  const keys: Key[] =
    s.orden === 'relevantes' ? [{ sql: sql`${best} * ${boost(SEARCH.saves, saves)}` }]
    : s.orden === 'parecidos' && like ? [{ sql: sql`g.sim` }, { sql: sql`${saves}::float8` }]
    : s.orden === 'recientes' ? [{ sql: sql`g.at`, date: true }]
    : s.orden === 'usados' ? [{ sql: sql`(SELECT count(*) FROM "Post" x JOIN "StyleVersion" v ON v."id" = x."styleVersionId" WHERE v."styleId" = s."id" AND x."deletedAt" IS NULL)::float8` }]
    : [{ sql: sql`${saves}::float8` }];
  const id = sql`s."id"`;
  return db.$queryRaw<StyleHit[]>`
    WITH m AS (
      SELECT v."id", v."styleId", v."number", ${versionDate} AS at, ${like ? sql`l.sim` : sql`0::float8`} AS sim
      FROM "StyleVersion" v ${like ? sql`JOIN ${similarTable(like)} ON l.version = v."id"` : empty}
      WHERE ${all([
        visible(me),
        sql`v."createdAt" <= ${ts(now)}`,
        ...(type ? [sql`v."type" = ${type === 'perfil' ? 'profile' : 'post'}::"VersionType"`] : []),
        ...dates(s, now, versionDate),
        ...looks(s),
        ...(like ? [sql`v."styleId" <> ${like.styleId}`] : []),
      ])}
    ),
    g AS (SELECT "styleId", max(at) AS at, max(sim) AS sim FROM m GROUP BY 1),
    page AS MATERIALIZED (
      SELECT ${id}, ${columns(keys)}, row_number() OVER (${orderBy(keys, id)}) AS n
      FROM g JOIN "Style" s ON s."id" = g."styleId" ${by.length ? sql`JOIN "User" u ON u."id" = s."originalAuthorId"` : empty}
      WHERE ${all([
        ...terms.map((t) => any([inName(sql`s."name"`, t), sql`EXISTS (${ofStyle} AND ${inName(sql`v."name"`, t)})`])),
        ...(by.length ? [sql`u."username" = ANY(${by}::text[])`] : []),
        ...options(s, 'mios', {
          creados: sql`(s."originalAuthorId" = ${me} OR EXISTS (SELECT 1 FROM "StyleVersion" v WHERE v."styleId" = s."id" AND v."authorId" = ${me}))`,
          tengo: has,
          'no-tengo': sql`NOT ${has}`,
        }),
        ...(min ? [sql`${saves} > ${Number(min)}`] : []),
        ...afterLast(keys, id, after),
      ])}
      ${orderBy(keys, id)} LIMIT ${take}
    )
    SELECT page."id", page.keys, (SELECT m."id" FROM m WHERE m."styleId" = page."id" ORDER BY ${uses(sql`m."id"`)} DESC, m.at DESC, m."number" DESC LIMIT 1) AS "versionId"
    FROM page ORDER BY page.n`;
}

// ---------- sugerencias ----------

const starts = (name: Sql, q: string) => sql`(' ' || soulnet_plano(${name})) LIKE ' ' || nullif(soulnet_plano(${q}), '') || '%'`;

// Los perfiles cuyo @usuario o nombre visible empieza con lo escrito, del más seguido al menos.
export const suggestUsers = (db: Db, q: string) => db.$queryRaw<{ id: string }[]>`
  SELECT u."id" FROM "User" u WHERE ${starts(sql`u."username"`, q)} OR ${starts(sql`u."displayName"`, q)}
  ORDER BY (u."username" = ${q.replace(/^@+/, '').trim().toLowerCase()}) DESC, ${followers} DESC, u."id" LIMIT ${SEARCH.suggestions}`;

// Los estilos cuyo nombre empieza con lo escrito, del más guardado al menos, con su versión visible más usada.
export const suggestStyles = (db: Db, q: string, me?: string) => db.$queryRaw<{ id: string; versionId: string }[]>`
  SELECT s."id", b."id" AS "versionId" FROM "Style" s
  JOIN LATERAL (SELECT v."id" FROM "StyleVersion" v WHERE v."styleId" = s."id" AND ${visible(me)} ORDER BY ${uses(sql`v."id"`)} DESC, v."number" DESC LIMIT 1) b ON true
  WHERE ${starts(sql`s."name"`, q)}
  ORDER BY (SELECT count(*) FROM "SavedStyle" x WHERE x."styleId" = s."id") DESC, s."id" LIMIT ${SEARCH.suggestions}`;

// ---------- muestras ----------

// El post no borrado con más puntos de cada versión que tenga posts publicados desde `since` (los puntos de los más
// viejos ya no cambian) o cuya muestra se borró. Devuelve cuántas cambiaron.
export const recalcSamples = (db: Db, since: number) => db.$executeRaw`
  WITH w AS (
    SELECT DISTINCT "styleVersionId" AS id FROM "Post" WHERE "publishedAt" > ${ts(since)}
    UNION
    SELECT v."id" FROM "StyleVersion" v JOIN "Post" p ON p."id" = v."sampleId" WHERE p."deletedAt" IS NOT NULL
  ),
  b AS (
    SELECT w.id, (SELECT p."id" FROM "Post" p WHERE p."styleVersionId" = w.id AND p."deletedAt" IS NULL ORDER BY p."points" DESC, p."publishedAt" DESC, p."id" DESC LIMIT 1) AS post FROM w
  )
  UPDATE "StyleVersion" v SET "sampleId" = b.post FROM b WHERE v."id" = b.id AND v."sampleId" IS DISTINCT FROM b.post`;

// Lo mismo, para unas pocas versiones y sin guardarlo.
export const samplesOf = (db: Db, versionIds: string[]) => db.$queryRaw<{ id: string; postId: string }[]>`
  SELECT DISTINCT ON (p."styleVersionId") p."styleVersionId" AS id, p."id" AS "postId" FROM "Post" p
  WHERE p."styleVersionId" = ANY(${versionIds}::text[]) AND p."deletedAt" IS NULL
  ORDER BY p."styleVersionId", p."points" DESC, p."publishedAt" DESC, p."id" DESC`;

// De cada versión de perfil, el usuario con más seguidores que la tiene puesta.
export const wearersOf = (db: Db, versionIds: string[]) => db.$queryRaw<{ id: string; userId: string }[]>`
  SELECT DISTINCT ON (u."profileVersionId") u."profileVersionId" AS id, u."id" AS "userId" FROM "User" u
  WHERE u."profileVersionId" = ANY(${versionIds}::text[])
  ORDER BY u."profileVersionId", ${followers} DESC, u."createdAt", u."id"`;
