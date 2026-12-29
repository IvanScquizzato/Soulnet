// "Para vos" con cuenta, por lotes, y sin cuenta, por instantáneas (docs/feed.md).
import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { inSpan, metric, pastSpan } from '../telemetry.js';
import { postSelect } from '../views.js';
import { Candidates } from './candidates.js';
import { FEED } from './config.js';
import { Ranker } from './ranker.js';
import { sourcesOf } from './rank.js';

type Row = Prisma.PostGetPayload<{ select: ReturnType<typeof postSelect> }>;
export type FeedPage = { posts: Row[]; next: string | null };
// La última feed de un usuario: sus lotes, del primero al último.
type Last = { firstBatch: number; batch: number; updatedAt: Date };

// El cursor: <lote>:<posición> o, sin cuenta, <instantánea>:<posición>:<huellas>. Uno mal formado es como no mandarlo.
// Las huellas son las de los posts de esa página (4 letras cada una): si la instantánea ya no existe, se sigue con la
// actual sin repetirlos.
const MARK = 4;
const mark = (id: string) => createHash('sha1').update(id).digest('base64url').slice(0, MARK);
export function parseCursor(s: string | undefined) {
  const m = /^(\d{1,9}):(\d{1,9})(?::([\w-]*))?$/.exec(s ?? '');
  return m ? { list: Number(m[1]), position: Number(m[2]), marks: new Set(m[3]?.match(new RegExp(`.{${MARK}}`, 'g')) ?? []) } : null;
}

const listed = { deletedAt: null, replyToId: null } satisfies Prisma.PostWhereInput;

@Injectable()
export class FeedService {
  // lotes que se están armando ahora: dos pedidos a la vez del mismo usuario esperan el mismo
  private readonly building = new Map<string, Promise<Last | null>>();
  private snapping: Promise<number | null> | null = null;

  constructor(private readonly db: PrismaService, private readonly candidates: Candidates, private readonly ranker: Ranker) {}

  // ---------- con cuenta ----------

  async forYou(me: string, cursor: string | undefined, limit: number): Promise<FeedPage> {
    const c = parseCursor(cursor);
    const last = c && (await this.last(me));
    // un cursor de la última feed sigue con sus otros lotes; uno de una feed anterior, solo con el suyo
    const inLast = !!c && !!last && c.list >= last.firstBatch && c.list <= last.batch;
    const page = c ? await this.page(me, c.list, c.position, inLast ? last.batch : c.list, limit) : null;
    if (page) return page;
    // sin cursor va la feed entera; si se terminó, solo el lote que sigue
    const f = await this.batch(me, !!c, inLast);
    return (f && (await this.page(me, c ? f.batch : f.firstBatch, -1, f.batch, limit))) || { posts: [], next: null };
  }

  private last(me: string): Promise<Last | null> {
    return this.db.feed.findUnique({ where: { userId: me }, select: { firstBatch: true, batch: true, updatedAt: true } });
  }

  // Una página, desde una posición de un lote y hasta el lote `to`; null si no queda nada. Sus posts quedan mostrados. Los
  // que se borraron después se saltean.
  private async page(me: string, batch: number, after: number, to: number, limit: number): Promise<FeedPage | null> {
    const rows = await this.db.feedEntry.findMany({
      where: { feedId: me, post: listed, OR: [{ batch, position: { gt: after } }, { batch: { gt: batch, lte: to } }] },
      orderBy: [{ batch: 'asc' }, { position: 'asc' }],
      take: limit,
      select: { batch: true, position: true, post: { select: postSelect(me) } },
    });
    if (!rows.length) return null;
    await this.db.feedEntry.updateMany({
      where: { feedId: me, shownAt: null, OR: rows.map((r) => ({ batch: r.batch, position: r.position })) },
      data: { shownAt: new Date() },
    });
    const end = rows[rows.length - 1];
    return { posts: rows.map((r) => r.post), next: `${end.batch}:${end.position}` };
  }

  // La feed que toca: la última, si su último lote se armó hace menos de 2 minutos y no es la que se acaba de terminar
  // (`done`); si no, con un lote nuevo. Null si no hay ningún post para mostrar.
  // Con `more` (se pidió con cursor), el lote nuevo sigue a la última feed y trae solo posts nuevos: quien está deslizando
  // acaba de ver los demás, y la feed no terminaría nunca. Si no, empieza otra feed (ver `build`).
  private batch(me: string, more: boolean, done: boolean) {
    return inSpan('soulnet.feed.lote', async (span) => {
      const f = await this.last(me);
      const reuse = !!f && f.batch > 0 && !done && Date.now() - f.updatedAt.getTime() < FEED.reuseBatch;
      span.setAttribute('reutilizado', reuse);
      metric.batch(reuse);
      if (reuse) return f;
      const key = more ? `${me}:sigue` : me;
      let job = this.building.get(key);
      if (!job) {
        job = this.build(me, f, more, (n) => span.setAttributes(n)).finally(() => this.building.delete(key));
        this.building.set(key, job);
      }
      return job;
    });
  }

  // Arma un lote nuevo. Si empieza una feed (`more` en false), después de los posts nuevos vuelve la última, en el mismo
  // orden; si no hay ninguno nuevo, vuelve la última tal como está, sin armar nada.
  private async build(me: string, last: Last | null, more: boolean, report: (n: { candidatos: number; posts: number; repetidos: number }) => void): Promise<Last | null> {
    const now = Date.now();
    const r = await this.compute(me, FEED.batchSize, now);
    const { candidates } = r;
    const before = last && (more || r.picked.length < FEED.batchSize) ? await this.postsOf(me, last) : new Set<string>();
    // el que sigue a la última feed no repite nada de ella, aunque lo haya visto hace más de 24 h
    const picked = more ? r.picked.filter((p) => !before.has(p.id)) : r.picked;
    if (!picked.length) {
      report({ candidatos: candidates, posts: 0, repetidos: 0 });
      return more ? null : last;
    }
    for (const p of picked) before.delete(p.id);
    const posts = [...picked, ...(more ? [] : Array.from(before, (id) => ({ id, sources: [] })))].slice(0, FEED.batchSize);
    report({ candidatos: candidates, posts: posts.length, repetidos: posts.length - picked.length });
    return this.step('guardar', () =>
      this.db.$transaction(async (tx) => {
        const select = { firstBatch: true, batch: true, updatedAt: true };
        const updatedAt = new Date(now);
        let f: Last = await tx.feed.upsert({
          where: { userId: me },
          create: { userId: me, batch: 1, firstBatch: 1, updatedAt },
          update: { batch: { increment: 1 }, updatedAt },
          select,
        });
        if (!more) f = await tx.feed.update({ where: { userId: me }, data: { firstBatch: f.batch }, select });
        await tx.feedEntry.createMany({ data: posts.map((p, position) => ({ feedId: me, batch: f.batch, position, postId: p.id, sources: p.sources, createdAt: updatedAt })) });
        return f;
      }),
    );
  }

  // Los posts de la última feed, en su orden.
  private async postsOf(me: string, last: Last) {
    const rows = await this.db.feedEntry.findMany({
      where: { feedId: me, batch: { gte: last.firstBatch, lte: last.batch }, post: listed },
      orderBy: [{ batch: 'asc' }, { position: 'asc' }],
      select: { postId: true },
    });
    return new Set(rows.map((r) => r.postId));
  }

  // ---------- el cálculo ----------

  // Junta los candidatos y los ordena en un hilo aparte, con un span (y, en los lotes, una métrica) por paso.
  private async compute(me: string | null, size: number, now: number) {
    const g = await this.step('candidatos', async (span) => {
      const r = await this.candidates.gather(me, size, now);
      span.setAttribute('ventana_dias', r.windowDays);
      for (const [k, n] of Object.entries(r.perSource)) span.setAttribute(`fuente.${k}`, n);
      return r;
    }, !!me);
    if (!g.query.candidates.n) return { picked: [], candidates: 0 };
    const r = await this.ranker.run(g.query);
    // los relojes de los hilos pueden diferir en algo menos de un milisegundo
    const started = Math.max(r.queuedAt, r.startedAt);
    pastSpan('soulnet.feed.espera_hilo', r.queuedAt, started);
    pastSpan('soulnet.feed.calculo', started, Math.max(started, r.endedAt), {
      puntaje_ms: r.scoreMs, reordenamiento_ms: r.orderMs, candidatos: r.candidates, 'fuente.similar': r.similar,
    });
    if (me) {
      metric.batchStep('espera_hilo', started - r.queuedAt);
      metric.batchStep('calculo', r.endedAt - started);
    }
    return { picked: Array.from(r.picked, (p, i) => ({ id: g.postId(p), sources: sourcesOf(r.sources[i]) })), candidates: r.candidates };
  }

  private async step<T>(name: 'candidatos' | 'guardar', f: Parameters<typeof inSpan<T>>[1], measure = true) {
    const t = performance.now();
    const r = await inSpan(`soulnet.feed.${name}`, f);
    if (measure) metric.batchStep(name, performance.now() - t);
    return r;
  }

  // ---------- sin cuenta ----------

  async global(cursor: string | undefined, limit: number): Promise<FeedPage> {
    const c = parseCursor(cursor);
    const same = c && (await this.db.globalFeed.findUnique({ where: { id: c.list }, select: { id: true } }));
    const id = same ? same.id : await this.currentGlobal();
    if (id === null) return { posts: [], next: null };
    // con una instantánea que ya no existe, se sigue en la actual desde el mismo lugar, sin repetir la página anterior
    const skip = c && !same ? c.marks : new Set<string>();
    const rows = (
      await this.db.globalFeedEntry.findMany({
        where: { feedId: id, position: { gt: c ? c.position : -1 }, post: listed },
        orderBy: { position: 'asc' },
        take: limit + skip.size + 1,
        select: { position: true, post: { select: postSelect() } },
      })
    ).filter((r) => !skip.has(mark(r.post.id)));
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return {
      posts: items.map((r) => r.post),
      next: rows.length > limit ? `${id}:${last.position}:${items.map((r) => mark(r.post.id)).join('')}` : null,
    };
  }

  // La última instantánea. Si todavía no hay ninguna (la base recién creada), se arma en el momento.
  private async currentGlobal() {
    const last = await this.db.globalFeed.findFirst({ orderBy: { id: 'desc' }, select: { id: true } });
    return last ? last.id : (this.snapping ??= this.snapshot().finally(() => { this.snapping = null; }));
  }

  // Arma una instantánea nueva (el proceso programado, cada 5 minutos). Sin posts no guarda ninguna.
  async snapshot(now = Date.now()): Promise<number | null> {
    const { picked } = await this.compute(null, FEED.global.size, now);
    if (!picked.length) return null;
    const f = await this.db.globalFeed.create({
      data: { createdAt: new Date(now), entries: { createMany: { data: picked.map((p, position) => ({ position, postId: p.id })) } } },
      select: { id: true },
    });
    return f.id;
  }

  // Borra los lotes de más de 7 días y las instantáneas de más de una hora (siempre queda la última).
  async cleanup(now = Date.now()) {
    const last = await this.db.globalFeed.findFirst({ orderBy: { id: 'desc' }, select: { id: true } });
    await this.db.feedEntry.deleteMany({ where: { createdAt: { lt: new Date(now - FEED.keepEntries) } } });
    await this.db.globalFeed.deleteMany({ where: { createdAt: { lt: new Date(now - FEED.global.keep) }, id: { not: last?.id ?? 0 } } });
  }
}
