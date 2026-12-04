// Junta los candidatos de un lote (docs/feed.md, "Para vos", paso 1) y arma el pedido para el hilo de cálculo.
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { FEED } from './config.js';
import { FeedMemory, Snapshot } from './memory.js';
import { Interaction, PostRow, SOURCE_QUERIES, Scope, interactionsOf } from './queries.js';
import { BatchQuery, SOURCE, Source, Viewer } from './rank.js';

type Queried = Exclude<Source, 'similar'>;

export type Gathered = {
  query: BatchQuery;
  windowDays: number; // 0: todos los posts
  perSource: Record<Queried, number>;
  // el id del post que devuelve el cálculo (BatchResult.picked)
  postId: (picked: number) => string;
};

// El gusto y la afinidad con cada autor, a partir de sus interacciones de los últimos 90 días.
export function viewerOf(snap: Snapshot, me: string, follows: string[], list: Interaction[], now: number): Viewer {
  const versions = new Map<string, number>();
  const authors = new Map<string, number>();
  for (const i of list) {
    versions.set(i.versionId, (versions.get(i.versionId) ?? 0) + i.weight);
    if (i.at.getTime() > now - FEED.affinity.window) authors.set(i.authorId, (authors.get(i.authorId) ?? 0) + i.weight);
  }
  const taste = list.length >= FEED.taste.minInteractions ? [...versions] : [];
  const affinity = [...authors];
  return {
    id: snap.id(me),
    follows: Int32Array.from(follows, (f) => snap.id(f)),
    affinity: {
      author: Int32Array.from(affinity, ([a]) => snap.id(a)),
      value: Float64Array.from(affinity, ([, p]) => Math.min(1, p / FEED.affinity.full)),
    },
    taste: { version: Int32Array.from(taste, ([v]) => snap.vectors.row(v)), weight: Float64Array.from(taste, ([, p]) => p) },
  };
}

@Injectable()
export class Candidates {
  constructor(private readonly db: PrismaService, private readonly memory: FeedMemory) {}

  // `me`: con cuenta. Sin cuenta, los de la feed global (solo Populares y Nuevos).
  async gather(me: string | null, size: number, now: number): Promise<Gathered> {
    const [snap, found, about] = await Promise.all([this.memory.get(), this.find(me, now), me ? this.about(me, now) : null]);
    const { merged, scope, perSource } = found;
    const rows = [...merged.values()];
    await snap.need([...rows.map((r) => r.row.versionId), ...(about?.interactions.map((i) => i.versionId) ?? [])]);

    const viewer = me && about ? viewerOf(snap, me, about.follows, about.interactions, now) : null;
    let pool: BatchQuery['pool'] = null;
    if (me && viewer?.taste.version.length) {
      const n = snap.posts.n;
      const skip = new Uint8Array(n);
      const candidate = new Int32Array(n).fill(-1);
      for (const id of await this.shown(me, scope.viewer!.hideSince)) {
        const i = snap.index.get(id);
        if (i !== undefined) skip[i] = 1;
      }
      rows.forEach((r, k) => {
        const i = snap.index.get(r.row.id);
        if (i !== undefined) candidate[i] = k;
      });
      pool = { ...snap.posts, skip, candidate, since: scope.since ?? 0 };
    }
    const candidates = { ...snap.pack(rows.map((r) => r.row)), sources: Uint8Array.from(rows, (r) => r.bits) };
    return {
      query: { now, size, candidates, vectors: { data: snap.vectors.data, size: snap.vectors.size }, viewer, pool },
      windowDays: scope.since === null ? 0 : Math.round((now - scope.since) / 86_400_000),
      perSource,
      postId: (p) => (p >= 0 ? rows[p].row.id : snap.rows[-1 - p].id),
    };
  }

  // Las fuentes que salen de la base. Si hay pocos candidatos, la ventana se amplía; si ni con todos los posts alcanza, se
  // aceptan también los mostrados hace más de 24 h. (Estética parecida no cambia esta cuenta: mientras hay menos candidatos
  // que el máximo de Populares, Populares ya trae todos los que hay.)
  private async find(me: string | null, now: number) {
    const steps = [
      ...FEED.windows.map((w, i) => ({ window: w, hide: FEED.hideShown, enough: i < FEED.windows.length - 1 ? FEED.minCandidates : FEED.fewCandidates })),
      ...(me ? [{ window: null, hide: FEED.hideShownFew, enough: 0 }] : []),
    ];
    for (let i = 0; ; i++) {
      const s = steps[i];
      const scope: Scope = { now, since: s.window === null ? null : now - s.window, viewer: me ? { id: me, hideSince: now - s.hide } : null };
      const r = await this.query(scope);
      if (r.merged.size >= s.enough || i === steps.length - 1) return { ...r, scope };
    }
  }

  // Un post puede venir de varias fuentes: queda una vez, con todas.
  private async query(scope: Scope) {
    const names = Object.keys(SOURCE_QUERIES) as Queried[];
    const lists = await Promise.all(names.map((k) => SOURCE_QUERIES[k](this.db, scope)));
    const merged = new Map<string, { row: PostRow; bits: number }>();
    lists.forEach((rows, i) => {
      for (const row of rows) {
        const m = merged.get(row.id);
        if (m) m.bits |= SOURCE[names[i]];
        else merged.set(row.id, { row, bits: SOURCE[names[i]] });
      }
    });
    return { merged, perSource: Object.fromEntries(names.map((k, i) => [k, lists[i].length])) as Record<Queried, number> };
  }

  private async about(me: string, now: number) {
    const [interactions, follows] = await Promise.all([
      interactionsOf(this.db, me, now - FEED.taste.window),
      this.db.follow.findMany({ where: { followerId: me }, select: { followedId: true } }),
    ]);
    return { interactions, follows: follows.map((f) => f.followedId) };
  }

  private async shown(me: string, since: number) {
    const rows = await this.db.feedEntry.findMany({ where: { feedId: me, shownAt: { gt: new Date(since) } }, select: { postId: true } });
    return rows.map((r) => r.postId);
  }
}
