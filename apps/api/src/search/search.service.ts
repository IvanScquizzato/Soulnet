// Buscar posts, perfiles y estilos (docs/busqueda.md). Las consultas están en queries.ts; acá, las páginas, los parecidos y
// los datos completos de cada resultado.
// Datos personales: un span dice cuántos filtros hay y si hay texto, nunca el texto ni los @usuarios.
import { Injectable } from '@nestjs/common';
import { VECTOR_VERSION, countFilters, matchRanges, searchTerms } from '@soulnet/model';
import type { Span } from '@opentelemetry/api';
import { Ranker } from '../feed/ranker.js';
import { unit } from '../feed/rank.js';
import { PrismaService } from '../prisma.service.js';
import { inSpan, metric, pastSpan } from '../telemetry.js';
import { parseKey, versionsFor } from '../versions.js';
import { postSelect, postView, profileSelect, profileView, userSelect, userView, visibleTo } from '../views.js';
import { SEARCH } from './config.js';
import { SearchMemory } from './memory.js';
import { type Hit, type Query, type Search, type SimilarTo, findPosts, findStyles, findUsers, samplesOf, suggestStyles, suggestUsers, wearersOf } from './queries.js';

type Cursor = { n: number; now: number; keys: number[]; id: string };

// El cursor: cuántos resultados van, el momento en que empezó la búsqueda y la clave de orden y el id del último. Es
// opaco; uno mal formado es como no mandarlo.
export const writeCursor = (c: Cursor) => Buffer.from(JSON.stringify([c.n, c.now, c.id, ...c.keys])).toString('base64url');
export function readCursor(raw: unknown): Cursor | null {
  if (typeof raw !== 'string' || raw.length > 400) return null;
  try {
    const [n, now, id, ...keys] = JSON.parse(Buffer.from(raw, 'base64url').toString()) as unknown[];
    const ok = Number.isInteger(n) && (n as number) > 0 && Number.isInteger(now) && Math.abs(now as number) < 8e15 && typeof id === 'string' && id.length <= 40 && keys.length > 0 && keys.length < 4 && keys.every((k) => Number.isFinite(k));
    return ok ? { n: n as number, now: now as number, id: id as string, keys: keys as number[] } : null;
  } catch {
    return null;
  }
}

const inOrder = <T extends { id: string }>(ids: string[], rows: T[]) => {
  const by = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => by.get(id)).filter((r): r is T => !!r);
};

@Injectable()
export class SearchService {
  constructor(private readonly db: PrismaService, private readonly ranker: Ranker, private readonly memory: SearchMemory) {}

  posts(s: Search, cursor: string | undefined, me?: string) {
    return this.search('posts', s, cursor, me, findPosts, async (hits) => {
      const replies = !!s.f.tipo;
      const rows = await this.db.post.findMany({
        where: { id: { in: hits.map((h) => h.id) }, deletedAt: null },
        // una respuesta va con el post al que responde, como en el perfil
        select: { ...postSelect(me), replyTo: replies ? { select: postSelect(me) } : false },
      });
      const text = new Map(hits.map((h) => [h.id, h.text]));
      const items = inOrder(hits.map((h) => h.id), rows).map((p) => {
        const to = (p as { replyTo?: Parameters<typeof postView>[0] | null }).replyTo;
        return { ...postView(p), ...(replies && p.replyToId ? { replyTo: to ? postView(to) : null } : {}), match: s.q ? (matchRanges(text.get(p.id) ?? '', s.q) as [number, number][]) : [] };
      });
      return { items, uses: items };
    });
  }

  users(s: Search, cursor: string | undefined, me?: string) {
    return this.search('perfiles', s, cursor, me, findUsers, async (hits) => {
      const ids = hits.map((h) => h.id);
      const items = inOrder(ids, await this.db.user.findMany({ where: { id: { in: ids } }, select: profileSelect(me) })).map(profileView);
      return { items, uses: items.map((u) => ({ styleVersion: u.profileVersion ?? undefined })) };
    });
  }

  styles(s: Search, cursor: string | undefined, me?: string) {
    return this.search('estilos', s, cursor, me, findStyles, async (hits) => {
      const rows = await this.db.styleVersion.findMany({
        where: { id: { in: hits.map((h) => h.versionId) } },
        select: {
          id: true, key: true, type: true, number: true, isPublic: true, styleId: true,
          sample: { select: { id: true, deletedAt: true } },
          style: { select: { name: true, originalAuthor: { select: userSelect }, _count: { select: { savedBy: true } } } },
          _count: { select: { profiles: true } },
        },
      });
      const versions = inOrder(hits.map((h) => h.versionId), rows);
      const samples = await this.samples(versions, me);
      const items = versions.map((v) => ({
        style: { id: v.styleId, name: v.style.name, author: userView(v.style.originalAuthor), saves: v.style._count.savedBy },
        version: v.key.toString(36),
        number: v.number,
        isPublic: v.isPublic, // una privada solo la ve su autor
        profiles: v._count.profiles,
        // el post de la muestra o, en una versión de perfil, el perfil; si nadie la usa, ninguno
        sample: samples.posts.get(v.id) ?? null,
        sampleUser: samples.users.get(v.id) ?? null,
      }));
      return { items, uses: items.flatMap((x) => [{ styleVersion: x.version }, x.sample, x.sampleUser && { styleVersion: x.sampleUser.profileVersion ?? undefined }]) };
    });
  }

  // El post con más puntos de cada versión de post (el que guardó el proceso programado, si no se borró) y el perfil con
  // más seguidores de cada una de perfil.
  private async samples(versions: { id: string; type: string; sample: { id: string; deletedAt: Date | null } | null }[], me?: string) {
    const post = versions.filter((v) => v.type === 'post');
    const ready = new Map(post.filter((v) => v.sample && !v.sample.deletedAt).map((v) => [v.id, v.sample!.id]));
    const missing = post.filter((v) => !ready.has(v.id)).map((v) => v.id);
    const profile = versions.filter((v) => v.type === 'profile').map((v) => v.id);
    const [found, worn] = await Promise.all([missing.length ? samplesOf(this.db, missing) : [], profile.length ? wearersOf(this.db, profile) : []]);
    for (const r of found) ready.set(r.id, r.postId);
    const [posts, users] = await Promise.all([
      ready.size ? this.db.post.findMany({ where: { id: { in: [...ready.values()] }, deletedAt: null }, select: postSelect(me) }) : [],
      worn.length ? this.db.user.findMany({ where: { id: { in: worn.map((w) => w.userId) } }, select: profileSelect(me) }) : [],
    ]);
    const pick = <T extends { id: string }, V>(of: Iterable<[string, string]>, rows: T[], view: (r: T) => V) => {
      const by = new Map(rows.map((r) => [r.id, r]));
      return new Map([...of].flatMap(([v, id]) => { const r = by.get(id); return r ? [[v, view(r)] as [string, V]] : []; }));
    };
    return { posts: pick(ready, posts, postView), users: pick(worn.map((w): [string, string] => [w.id, w.userId]), users, profileView) };
  }

  suggest(q: string, me?: string) {
    return inSpan('soulnet.search.suggest', async (span) => {
      if (!searchTerms(q).length) return { users: [], styles: [], uses: [] };
      const [u, st] = await Promise.all([suggestUsers(this.db, q), suggestStyles(this.db, q, me)]);
      const [users, versions] = await Promise.all([
        this.db.user.findMany({ where: { id: { in: u.map((x) => x.id) } }, select: profileSelect(me) }),
        this.db.styleVersion.findMany({ where: { id: { in: st.map((x) => x.versionId) } }, select: { id: true, key: true, styleId: true, style: { select: { name: true, originalAuthor: { select: userSelect } } } } }),
      ]);
      const r = {
        users: inOrder(u.map((x) => x.id), users).map(profileView),
        styles: inOrder(st.map((x) => x.versionId), versions).map((v) => ({ id: v.styleId, name: v.style.name, author: userView(v.style.originalAuthor), version: v.key.toString(36) })),
      };
      span.setAttributes({ perfiles: r.users.length, estilos: r.styles.length });
      return { ...r, uses: [...r.users.map((x) => ({ styleVersion: x.profileVersion ?? undefined })), ...r.styles.map((x) => ({ styleVersion: x.version }))] };
    });
  }

  versionsFor(known: Set<number>, uses: unknown[]) {
    return versionsFor(this.db, known, uses);
  }

  // ---------- común a las tres ----------

  // Una página: hasta 500 resultados por búsqueda. `uses`: lo que nombra versiones de estilo, para mandarlas (versions.ts).
  private search<H extends Hit, T>(
    tab: Search['tab'], s: Search, raw: string | undefined, me: string | undefined,
    find: (db: PrismaService, q: Query) => Promise<H[]>,
    view: (hits: H[]) => Promise<{ items: T[]; uses: unknown[] }>,
  ) {
    const start = performance.now();
    return inSpan(`soulnet.search.${tab === 'perfiles' ? 'users' : tab === 'estilos' ? 'styles' : 'posts'}`, async (span) => {
      span.setAttributes({ filtros: countFilters(s), texto: !!s.q, orden: s.orden, parecidos: !!s.like, resultados: 0 });
      const c = readCursor(raw);
      const now = c?.now ?? Date.now();
      const seen = c?.n ?? 0;
      const size = Math.min(tab === 'estilos' || s.vista === 'grilla' ? SEARCH.gridSize : SEARCH.pageSize, SEARCH.maxResults - seen);
      const like = s.like ? await this.similar(s.like, span, me) : null;
      // un texto sin ninguna palabra (solo signos) o un "Parecido a" que no se puede ver no coinciden con nada
      const none = size <= 0 || (!!s.q && !searchTerms(s.q).length) || (!!s.like && !like);
      const hits = none ? [] : await find(this.db, { s, me, now, like, after: c && { keys: c.keys, id: c.id }, take: size + 1 });
      const page = hits.slice(0, size);
      const r = page.length ? await view(page) : { items: [], uses: [] };
      const last = page[page.length - 1];
      const more = hits.length > size && seen + size < SEARCH.maxResults;
      span.setAttribute('resultados', r.items.length);
      metric.search(tab, s.orden, performance.now() - start);
      return { ...r, next: more ? writeCursor({ n: seen + size, now, keys: last.keys, id: last.id }) : null };
    });
  }

  // Las versiones públicas más parecidas a la de "Parecido a" (la clave de una versión de post que quien mira puede ver, o
  // `post:<id>`). Null si no existe o no la puede ver.
  private async similar(like: string, span: Span, me?: string): Promise<SimilarTo | null> {
    const postId = like.startsWith('post:') ? like.slice(5) : null;
    const key = postId ? null : parseKey(like);
    if (!postId && key === null) return null;
    const v = await this.db.styleVersion.findFirst({
      where: { type: 'post', ...visibleTo(me), ...(postId ? { posts: { some: { id: postId, deletedAt: null } } } : { key: key! }) },
      select: { styleId: true, vector: true, vectorVersion: true },
    });
    if (!v) return null;
    const none = { ids: [], similar: [], styleId: v.styleId, postId };
    const m = await this.memory.get();
    if (v.vectorVersion !== VECTOR_VERSION || !m.vectors.count) return none;
    const target = new Float32Array(unit(v.vector));
    const r = await this.ranker.similar({ vectors: { data: m.vectors.data, size: m.vectors.size }, n: m.ids.length, target });
    // los relojes de los hilos pueden diferir en algo menos de un milisegundo
    const started = Math.max(r.queuedAt, r.startedAt);
    pastSpan('soulnet.search.espera_hilo', r.queuedAt, started);
    pastSpan('soulnet.search.calculo', started, Math.max(started, r.endedAt), { versiones: m.ids.length, parecidas: r.rows.length });
    span.setAttribute('parecidas', r.rows.length);
    return { ...none, ids: Array.from(r.rows, (i) => m.ids[i]), similar: Array.from(r.similar) };
  }
}
